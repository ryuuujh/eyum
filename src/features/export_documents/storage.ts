// CI/PL 브라우저 저장 (Claude, 11/30). 명세 1장: 서버 저장은 이번 범위 밖, 지금은 localStorage.
// 수출신고서 탭도 load_store()로 같은 값을 읽는다.
// PR #11 리뷰 반영: 초안 목록은 따로 저장하고, 저장·삭제할 때마다 저장소에서 다시 읽어 고친다.
// (먼저 열어 둔 다른 탭이 예전 초안 목록으로 덮어쓰지 않게)
import { ORIGIN, blank_bank, fresh_doc, fresh_store, incoterm_code, terms_place_of } from "./defaults";
import type { Bank, BankAccount, CiplDoc, CiplStore, Draft } from "./types";

export const STORE_KEY = "eyum_export_documents_v1";
export const DRAFTS_KEY = "eyum_export_documents_drafts_v1";
const LOG_LIMIT = 60;

/** 예전 저장값·초안에 빠진 칸이 있어도 기본값으로 채운다 */
export function normalize_doc(raw: Partial<CiplDoc> | null | undefined): CiplDoc {
  const base = fresh_doc();
  const doc = { ...base, ...(raw ?? {}) } as CiplDoc;
  doc.buyer = { ...base.buyer, ...(raw?.buyer ?? {}) };
  doc.shipper = { ...base.shipper, ...(raw?.shipper ?? {}) };
  // 12/05: CI·PL Tel을 하나로 합침. 예전 저장값의 PL Tel은 버리고 Tel 하나를 CI·PL 모두에 쓴다
  delete (doc.shipper as Partial<Record<string, string>>).pl_tel;
  // 예전 기본값의 [등록번호] 같은 자리표시는 빈 칸으로 바꾼다 (화면에는 회색 예시가 보임, 12/01)
  for (const k of Object.keys(doc.shipper) as (keyof CiplDoc["shipper"])[]) if (/^\s*\[.*\]\s*$/.test(doc.shipper[k])) doc.shipper[k] = "";
  doc.bank = { ...base.bank, ...(raw?.bank ?? {}) };
  // Terms of delivery는 인코텀즈 코드만 저장 (예전 "FOB BUSAN"은 "FOB"로, 장소는 서류에 찍을 때 Port of Loading 등에서 붙임, 12/07)
  // 예전 값에 지정 장소가 있으면("DAP LYON") 코드와 함께 legacy_terms에 남겨, 그 코드의 장소 칸 값과 다르면 저장 전에 확인하게 한다 (#36 2·3차 리뷰)
  const old_terms = String(doc.incoterms ?? "");
  doc.incoterms = incoterm_code(old_terms);
  const old_place = doc.incoterms ? terms_place_of(old_terms, doc.incoterms) : "";
  const tp = (raw as { terms_place?: unknown } | null | undefined)?.terms_place;   // 2차 리뷰 판(머지 전)의 장소만 저장한 값
  doc.legacy_terms = typeof raw?.legacy_terms === "string" ? raw.legacy_terms
    : typeof tp === "string" ? (tp && doc.incoterms ? `${doc.incoterms} ${tp}` : "")
    : old_place ? `${doc.incoterms} ${old_place}` : "";
  delete (doc as Partial<Record<string, unknown>>).terms_place;
  doc.origin = ORIGIN;
  // 예전 저장값은 나눈 기록이 없다 → 이미 나눈 주소가 있으면 지금 한 줄을 나눈 것으로 본다 (불러오자마자 막히지 않게)
  doc.addr_split_from = typeof raw?.addr_split_from === "string" ? raw.addr_split_from : doc.buyer.line1.trim() ? doc.addr_raw.trim() : "";   // 원산지는 KOREA 고정 (예전 저장값·초안의 빈 칸이나 다른 값도 KOREA로, 12/07)
  doc.bank_id = typeof raw?.bank_id === "string" ? raw.bank_id : null;
  doc.buyer_from = raw?.buyer_from === "sg" || raw?.buyer_from === "fr" ? raw.buyer_from : null;
  doc.no_accessories_ok = raw?.no_accessories_ok === true;
  doc.restore_missing = Array.isArray(raw?.restore_missing) && raw.restore_missing.length ? raw.restore_missing : null;
  doc.currency = typeof raw?.currency === "string" && raw.currency ? raw.currency : base.currency;   // 예전 저장값은 USD
  doc.items = { ...(raw?.items ?? {}) };
  doc.accessories = { ...(raw?.accessories ?? {}) };
  doc.cases = Array.isArray(raw?.cases) && raw.cases.length ? raw.cases.map((c) => ({ no: Number(c.no) || 1, type: String(c.type ?? "") })) : base.cases;
  return doc;
}

const read_json = <T,>(key: string): T | null => {
  try { return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
};

/** 새 송장(저장값 없음)에만 1순위 등록 계좌를 채운다. 기존 송장은 은행 칸이 비어 있어도 채우지 않는다 (PR #14 리뷰). 읽기만, 저장은 담당자가 고칠 때 */
function with_default_bank(doc: CiplDoc): CiplDoc {
  const first = load_banks()[0];
  if (!first || doc.bank_id !== null || Object.values(doc.bank).some((v) => v.trim())) return doc;
  return { ...doc, bank: bank_of(first), bank_id: first.id };
}

// 12/05 요청: PI를 올리기 전에는 바이어·품목 등 서류 칸이 비어 있어야 한다. 수출자 정보·은행 정보만 이어 쓴다.
// 브라우저 탭을 새로 열 때 한 번 비운다. 같은 탭 안의 새로고침·탭 이동(CI/PL ↔ 수출신고서)에서는 작업 중인 값을 유지한다.
const SESSION_KEY = "eyum_export_documents_session_v1";

/** 이 브라우저 탭에서 CI/PL 저장값을 처음 읽는가. 처음이면 표시를 남긴다. sessionStorage를 못 쓰면 비우지 않는다 */
function first_open_in_tab(): boolean {
  try {
    if (window.sessionStorage.getItem(SESSION_KEY)) return false;
    window.sessionStorage.setItem(SESSION_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

/** 새 서류: 수출자 정보와 은행 정보(선택한 등록 계좌)만 남기고 나머지는 기본값 */
function keep_company_only(doc: CiplDoc): CiplDoc {
  return { ...fresh_doc(), shipper: { ...doc.shipper }, bank: { ...doc.bank }, bank_id: doc.bank_id };
}

export function load_store(): CiplStore {
  const base = fresh_store();
  if (typeof window === "undefined") return base;
  const saved = read_json<Partial<CiplStore> & { drafts?: Draft[] }>(STORE_KEY);
  const first = first_open_in_tab();
  if (!saved) return { ...base, doc: with_default_bank(base.doc) };
  // 예전 형식(초안이 같은 저장값 안에 있던 것)은 초안 저장소로 옮긴다. 옮기지 못하면(저장 공간 부족) 예전 자리에 그대로 둔다
  if (Array.isArray(saved.drafts) && saved.drafts.length && read_json<Draft[]>(DRAFTS_KEY) == null) {
    write_drafts(saved.drafts);
  }
  const store: CiplStore = {
    doc: normalize_doc(saved.doc),
    view: saved.view === "PL" ? "PL" : "CI",
    fold: { ...base.fold, ...(saved.fold ?? {}) },
    log: Array.isArray(saved.log) ? saved.log.slice(0, LOG_LIMIT) : [],
  };
  if (!first) return store;
  // 비운 값을 바로 저장해 둔다. 같은 탭에서 수출신고서 탭으로 가도 예전 바이어·품목이 다시 보이지 않게
  const cleared = { ...store, doc: with_default_bank(keep_company_only(store.doc)) };
  save_store(cleared);
  return cleared;
}

/** 저장 실패(용량·사생활 보호 모드)는 화면 입력을 지키려고 조용히 넘긴다. 결과는 true/false로 알림 */
export function save_store(store: CiplStore): boolean {
  try {
    // 예전 형식 초안을 아직 초안 저장소로 옮기지 못했으면 지우지 않고 같이 다시 적는다
    const legacy = read_json<Draft[]>(DRAFTS_KEY) == null ? read_json<{ drafts?: Draft[] }>(STORE_KEY)?.drafts : undefined;
    const body = { ...store, log: store.log.slice(0, LOG_LIMIT), ...(Array.isArray(legacy) && legacy.length ? { drafts: legacy } : {}) };
    window.localStorage.setItem(STORE_KEY, JSON.stringify(body));
    return true;
  } catch {
    return false;
  }
}

// ---------- 등록 계좌 ----------
// 회사 공통 정보라 서류(STORE_KEY)와 따로 둔다. DB 연결 후 회사 정보 표로 옮긴다 (명세 4장 저장 항목).
export const BANKS_KEY = "eyum_export_documents_banks_v1";

export function load_banks(): BankAccount[] {
  if (typeof window === "undefined") return [];
  const list = read_json<BankAccount[]>(BANKS_KEY);
  return Array.isArray(list)
    ? list.filter((a) => a && typeof a.id === "string").map((a) => ({ ...blank_bank(), ...a, label: String(a.label ?? "") }))
    : [];
}

export function save_banks(list: BankAccount[]): boolean {
  try {
    window.localStorage.setItem(BANKS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** 등록 계좌에서 서류에 들어갈 6칸만 복사 */
export const bank_of = (a: BankAccount): Bank => ({ bank: a.bank, branch: a.branch, addr: a.addr, name: a.name, no: a.no, swift: a.swift });

// ---------- 초안 ----------
export function load_drafts(): Draft[] {
  if (typeof window === "undefined") return [];
  // 초안 저장소가 아직 없으면 예전 자리(저장값 안)의 초안을 읽는다
  const list = read_json<Draft[]>(DRAFTS_KEY) ?? read_json<{ drafts?: Draft[] }>(STORE_KEY)?.drafts ?? null;
  return Array.isArray(list) ? list.map((d) => ({ ...d, doc: normalize_doc(d.doc) })) : [];
}

function write_drafts(list: Draft[]): boolean {
  try {
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** 같은 id가 있으면 바꾸고, 없으면 맨 앞에 넣는다. 항상 저장소의 최신 목록을 기준으로 고친다 */
export function upsert_draft(draft: Draft): { ok: boolean; drafts: Draft[] } {
  const now = load_drafts();
  const drafts = now.some((d) => d.id === draft.id) ? now.map((d) => (d.id === draft.id ? draft : d)) : [draft, ...now];
  return { ok: write_drafts(drafts), drafts };
}

export function remove_draft(id: string): { ok: boolean; drafts: Draft[] } {
  const drafts = load_drafts().filter((d) => d.id !== id);
  return { ok: write_drafts(drafts), drafts };
}
