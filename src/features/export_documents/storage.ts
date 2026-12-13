// CI/PL 브라우저 저장 (Claude, 11/30). 명세 1장: 서버 저장은 이번 범위 밖, 지금은 localStorage.
// 수출신고서 탭도 load_store()로 같은 값을 읽는다.
// PR #11 리뷰 반영: 초안 목록은 따로 저장하고, 저장·삭제할 때마다 저장소에서 다시 읽어 고친다.
// (먼저 열어 둔 다른 탭이 예전 초안 목록으로 덮어쓰지 않게)
import { is_country_code } from "./countries";
import { ORIGIN, blank_bank, fresh_doc, fresh_store, incoterm_code, terms_place_of } from "./defaults";
import type { AccessoryEntry, Bank, BankAccount, CiplDoc, CiplStore, Draft } from "./types";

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
  // 예전 기본값의 [등록번호] 같은 자리표시는 빈 칸으로 바꾼다 (12/01)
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
  doc.buyer_from = is_country_code(raw?.buyer_from) ? raw.buyer_from : null;
  doc.no_accessories_ok = raw?.no_accessories_ok === true;
  doc.review_on = raw?.review_on === true;   // 예전 저장값은 표시 끔 (PI 반영·[누락 확인] 후 켜짐)
  doc.restore_missing = Array.isArray(raw?.restore_missing) && raw.restore_missing.length ? raw.restore_missing : null;
  doc.currency = typeof raw?.currency === "string" && raw.currency ? raw.currency : base.currency;   // 예전 저장값은 USD
  // 단가: 빈 문자열·숫자가 아닌 값은 미입력(null). 예전에는 Number("") = 0이라 무상(F.O.C)으로 바뀌었다 (PR #64 3차 ⑥). 음수는 그대로 두고 저장 막힘으로 알린다
  const price_of = (v: unknown) => (v == null || (typeof v === "string" && !v.trim()) || !Number.isFinite(Number(v)) ? null : Number(v));
  doc.items = Object.fromEntries(Object.entries(raw?.items && typeof raw.items === "object" ? raw.items : {}).map(([code, e]) => {
    const x = (e ?? {}) as Record<string, unknown>;
    return [code, { ...x, ...("price" in x ? { price: price_of(x.price) } : {}) }];
  })) as CiplDoc["items"];
  // 부속물품은 수량·단가만 남긴다. 예전 저장값의 박스 번호·직접 넣은 N.W·G.W와 박스(Case) 목록은 버리고 CTN 값으로 다시 계산한다 (12/07)
  const acc_raw = raw?.accessories && typeof raw.accessories === "object" ? raw.accessories : {};
  doc.accessories = Object.fromEntries(Object.entries(acc_raw).map(([id, e]) => {
    const x = (e ?? {}) as Partial<AccessoryEntry>;
    return [id, { qty: Number(x.qty) || 0, price: price_of(x.price) }];
  }));
  delete (doc as Partial<Record<string, unknown>>).cases;
  // 부속물품 박스 번호별 줄 (12/12). 예전 저장값(acc_boxes 혼합 박스 수)에는 없음 → 빈 목록 (물품마다 CTN No. 빈 줄로 보임)
  // 수량은 반올림하지 않는다(소수·음수는 저장 막힘으로 알림, PR #64 3차 ⑥)
  const ac: unknown[] = Array.isArray(raw?.acc_cartons) ? raw.acc_cartons : [];
  doc.acc_cartons = ac.flatMap((r) => {
    const x = (r ?? {}) as Partial<Record<string, unknown>>;
    const q = Number(x.qty);
    return typeof x.id === "string" && x.id ? [{ id: x.id, ctn: typeof x.ctn === "string" ? x.ctn : "", qty: Number.isFinite(q) ? q : 0 }] : [];
  });
  // 예전 혼합 박스 수는 박스 번호 줄이 아직 없을 때만 남긴다 (번호를 다시 배정하라는 저장 막힘 안내에 씀, PR #64 3차 ⑥)
  const old_boxes = Number((raw as { acc_boxes?: unknown; acc_boxes_legacy?: unknown } | null | undefined)?.acc_boxes ?? (raw as { acc_boxes_legacy?: unknown } | null | undefined)?.acc_boxes_legacy);
  doc.acc_boxes_legacy = !doc.acc_cartons.length && Number.isFinite(old_boxes) && old_boxes > 0 ? old_boxes : null;
  delete (doc as Partial<Record<string, unknown>>).acc_boxes;
  // 팔레트 선적 (12/11): 예전 저장값에는 없음 → 끔. 숫자는 0보다 큰 값만
  const pr = (raw?.pallet ?? {}) as Partial<Record<string, unknown>>;
  const pos = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  doc.pallet = { on: pr.on === true, l: pos(pr.l), w: pos(pr.w), h: pos(pr.h), kg: pos(pr.kg) };
  // FTA 문안: 협정 이름과 켤 때의 품목·원산지 범위가 함께 있어야 켠 것으로 본다 (범위가 없는 저장본은 다시 확인, #39 7차 재확인 2)
  doc.fta_decl_for = typeof raw?.fta_decl_for === "string" && raw.fta_decl_for ? raw.fta_decl_for : null;
  doc.fta_decl_scope = doc.fta_decl_for && typeof raw?.fta_decl_scope === "string" ? raw.fta_decl_scope : null;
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

/**
 * 이 브라우저 탭의 작업 상태 (PR #64 3차 ⑦). "new": 처음 열림 → 빈 송장으로 시작, "blank": 빈 송장으로 시작했고 아직 아무것도 고치지 않음,
 * "working": 이 탭에서 고쳐 자동 저장함(또는 최신 내용을 불러옴). sessionStorage를 못 쓰면 "working"(비우지 않음).
 * 예전에는 새 탭이 비운 값을 바로 자동 저장해, 다른 창의 작업 중 값이 지워지고 그 창을 새로고침하면 작업이 사라졌다.
 * 이제 새 탭은 고치기 전까지 저장하지 않는다(같은 탭에서 수출신고서로 가도 "blank"라 빈 송장으로 본다)
 */
function tab_state(): "new" | "blank" | "working" {
  try {
    const v = window.sessionStorage.getItem(SESSION_KEY);
    if (v === "blank") return "blank";
    if (v) return "working";
    window.sessionStorage.setItem(SESSION_KEY, "blank");
    return "new";
  } catch {
    return "working";
  }
}
/** 이 탭이 고친 값을 저장했거나 최신 내용을 불러옴 → 이후에는 저장값을 그대로 읽는다 */
function mark_tab_working() {
  try { window.sessionStorage.setItem(SESSION_KEY, "1"); } catch { /* sessionStorage를 못 쓰면 원래 비우지 않음 */ }
}

/** 새 서류: 수출자 정보와 은행 정보(선택한 등록 계좌)만 남기고 나머지는 기본값 */
function keep_company_only(doc: CiplDoc): CiplDoc {
  return { ...fresh_doc(), shipper: { ...doc.shipper }, bank: { ...doc.bank }, bank_id: doc.bank_id };
}

/**
 * 작업 중 값(자동 저장)의 주인 (2026-12-10 저장 권한 공지: 자동 저장·임시 저장은 로그인한 본인만 이어서 작업).
 * 로그인 확인 중이면 null(아직 읽지 않는다). 연결 설정이 없는 개발 환경은 "local", 로그아웃·확인 오류는 "guest", 로그인하면 사용자 ID
 */
export function store_owner_of(status: "unconfigured" | "loading" | "ready" | "error", user_id: string | null): string | null {
  if (status === "loading") return null;
  if (status === "unconfigured") return "local";
  return user_id ?? "guest";
}

/** 저장값의 주인. 주인 표시가 없는 예전 저장값은 연결 설정이 없던 때의 값("local")으로 본다 */
const owner_of_saved = (saved: { owner?: unknown }) => (typeof saved.owner === "string" && saved.owner ? saved.owner : "local");

/**
 * 계정별 작업 값 자리 (#48 415ee43 검토 5: 같은 탭에서 A → B → A로 바꾸면 A의 바이어가 빈칸).
 * STORE_KEY에는 이 브라우저에서 마지막으로 작업한 값(수출자·은행 공통 정보의 출처, 다른 탭·수출신고서 탭 알림용)을,
 * 이 자리에는 계정마다 자기 작업 값을 따로 둔다
 */
export const owner_store_key = (owner: string) => `${STORE_KEY}:${owner}`;

type SavedStore = Partial<CiplStore> & { drafts?: Draft[]; owner?: string; saved_ms?: number };

/** latest: 다른 창이 바꾼 최신 내용을 이 탭에 불러온다([최신 내용 불러오기]) → 빈 송장으로 시작한 탭도 저장값을 읽는다 */
export function load_store(owner = "local", opts: { latest?: boolean } = {}): CiplStore {
  const base = fresh_store();
  if (typeof window === "undefined") return base;
  const latest = read_json<SavedStore>(STORE_KEY);
  if (opts.latest) mark_tab_working();
  const first = tab_state() !== "working";
  let saved = latest;
  // 다른 계정이 마지막으로 작업했으면 이 계정 자리의 값을 이어 쓰고, 수출자·은행 정보만 마지막 작업 값(공통)으로 맞춘다
  if (latest && owner_of_saved(latest) !== owner) {
    const mine = read_json<SavedStore>(owner_store_key(owner));
    const company = normalize_doc(latest.doc);
    saved = mine && owner_of_saved(mine) === owner
      ? { ...mine, doc: { ...normalize_doc(mine.doc), shipper: company.shipper, bank: company.bank, bank_id: company.bank_id } }
      : null;
    // 이 계정 값이 없으면: 바이어·품목·기록은 보이지 않고 수출자·은행 정보만 이어 쓴다 (저장은 담당자가 고칠 때 이 계정 이름으로)
    if (!saved) return { ...base, doc: with_default_bank(keep_company_only(company)) };
  }
  if (!saved) return { ...base, doc: with_default_bank(base.doc) };
  // 예전 형식(초안이 같은 저장값 안에 있던 것)은 초안 저장소로 옮긴다. 옮기지 못하면(저장 공간 부족) 예전 자리에 그대로 둔다
  if (Array.isArray(saved.drafts) && saved.drafts.length && read_json<Draft[]>(DRAFTS_KEY) == null) {
    write_drafts(saved.drafts);
  }
  const store: CiplStore = {
    // 빨간 누락 표시는 화면을 열 때마다 끈다. 이번에 PI를 반영하거나 [누락 확인]을 누르면 켜진다 (12/07 요청: PI 올리기 전에는 빨간 표시 없음)
    doc: { ...normalize_doc(saved.doc), review_on: false },
    view: saved.view === "PL" ? "PL" : "CI",
    fold: { ...base.fold, ...(saved.fold ?? {}) },
    log: Array.isArray(saved.log) ? saved.log.slice(0, LOG_LIMIT) : [],
  };
  if (!first) return store;
  // 비운 값은 저장하지 않는다 (다른 창의 작업 중 값을 덮지 않게). 이 탭에서 처음 고칠 때 저장된다(save_store)
  return { ...store, doc: with_default_bank(keep_company_only(store.doc)) };
}

/** 저장 실패(용량·사생활 보호 모드)는 화면 입력을 지키려고 조용히 넘긴다. 결과는 true/false로 알림. owner = store_owner_of(…) */
export function save_store(store: CiplStore, owner = "local"): boolean {
  // saved_ms: 저장 순서. 계정 자리와 공통 자리 중 어느 쪽이 더 새 값인지 가린다 (둘 중 한쪽 쓰기만 실패할 수 있음)
  const saved_ms = Math.max(Date.now(), (read_json<SavedStore>(STORE_KEY)?.saved_ms ?? 0) + 1);
  const own = { ...store, owner, log: store.log.slice(0, LOG_LIMIT), saved_ms };
  // 1) 계정별 자리 먼저 (다른 계정이 이 브라우저를 쓴 뒤 돌아와도 이어 쓰게). 실패하면 false → 화면이 알린다 (#48 75a6202 재검토 6: 실패해도 true였음)
  let ok = true;
  try { window.localStorage.setItem(owner_store_key(owner), JSON.stringify(own)); } catch { ok = false; }
  let moved = true;
  try {
    // 2) 공통 자리를 다른 계정 값 위에 덮기 전에, 그 값이 그 계정 자리보다 새 값이면 그 계정 자리로 옮겨 둔다
    //    - 그 계정 자리가 없음: 계정별 자리가 생기기 전 판이 공통 자리에만 남긴 값 (#48 75a6202 재검토 6)
    //    - 공통 자리가 더 새 값(saved_ms): 계정 자리 쓰기만 실패해 옛 값이 남은 경우 (#48 11ad282 이후 점검: A가 옛 바이어로 돌아감)
    //    반대로 공통 자리 쓰기만 실패했으면 계정 자리가 더 새 값이라 옮기지 않는다 (옛 공통 값으로 덮지 않게)
    const latest = read_json<SavedStore>(STORE_KEY);
    if (latest && owner_of_saved(latest) !== owner) {
      const key = owner_store_key(owner_of_saved(latest));
      const slot = read_json<SavedStore>(key);
      const newer = !slot || (typeof latest.saved_ms === "number" && latest.saved_ms > (typeof slot.saved_ms === "number" ? slot.saved_ms : 0));
      if (newer) {
        const { drafts: _legacy, ...prev } = latest;
        void _legacy;
        window.localStorage.setItem(key, JSON.stringify({ ...prev, owner: owner_of_saved(latest) }));
      }
    }
  } catch { ok = false; moved = false; }
  // 다른 계정 값을 옮기지 못했으면(저장 공간 부족 등) 공통 자리를 덮지 않는다. 덮으면 그 계정 값이 사라진다 (#48 11ad282 재확인 2)
  if (!moved) return false;
  if (ok) mark_tab_working();
  try {
    // 3) 공통 자리(마지막 작업 값). 예전 형식 초안을 아직 초안 저장소로 옮기지 못했으면 지우지 않고 같이 다시 적는다
    const legacy = read_json<Draft[]>(DRAFTS_KEY) == null ? read_json<{ drafts?: Draft[] }>(STORE_KEY)?.drafts : undefined;
    window.localStorage.setItem(STORE_KEY, JSON.stringify({ ...own, ...(Array.isArray(legacy) && legacy.length ? { drafts: legacy } : {}) }));
  } catch { ok = false; }
  return ok;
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
/** 저장소의 초안 목록 그대로 (정리 전). 초안 저장소가 아직 없으면 예전 자리(저장값 안)의 초안을 읽는다 */
/** 초안 소유자 값: 로그인한 사람의 이메일, 없으면 "이 브라우저" (CI/PL 목록과 HOME이 같은 기준으로 거른다, #39 3차 리뷰) */
export const draft_owner = (email?: string | null) => (typeof email === "string" && email.trim()) || "이 브라우저";

export function raw_drafts(): unknown[] {
  if (typeof window === "undefined") return [];
  const list = read_json<unknown[]>(DRAFTS_KEY) ?? read_json<{ drafts?: unknown[] }>(STORE_KEY)?.drafts ?? null;
  return Array.isArray(list) ? list : [];
}

/**
 * 저장된 초안 1건을 화면에서 쓸 수 있게 정리한다. 형식이 깨져 열 수 없으면 null (12/07 HOME 연결: 초안 하나가 깨져도
 * 목록 전체·임시 저장·삭제가 오류로 멈추지 않게, 그 초안만 뺀다)
 */
export function parse_draft(d: unknown): Draft | null {
  if (typeof d !== "object" || d === null || Array.isArray(d)) return null;
  const w = d as Partial<Draft>;
  if (typeof w.id !== "string" || !w.id) return null;
  try {
    return { ...w, doc: normalize_doc(w.doc) } as Draft;
  } catch {
    return null;
  }
}

const load_drafts_of = (list: unknown[]) => list.flatMap((d) => { const w = parse_draft(d); return w ? [w] : []; });

export function load_drafts(): Draft[] {
  return load_drafts_of(raw_drafts());
}

function write_drafts(list: unknown[]): boolean {
  try {
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

const id_of = (d: unknown) => (typeof d === "object" && d !== null ? (d as { id?: unknown }).id : undefined);

/** 같은 id가 있으면 바꾸고, 없으면 맨 앞에 넣는다. 항상 저장소의 최신 목록을 기준으로 고치고, 열 수 없는(깨진) 초안도 지우지 않고 그대로 둔다 */
export function upsert_draft(draft: Draft): { ok: boolean; drafts: Draft[] } {
  const now = raw_drafts();
  const list = now.some((d) => id_of(d) === draft.id) ? now.map((d) => (id_of(d) === draft.id ? draft : d)) : [draft, ...now];
  return { ok: write_drafts(list), drafts: load_drafts_of(list) };
}

export function remove_draft(id: string): { ok: boolean; drafts: Draft[] } {
  const list = raw_drafts().filter((d) => id_of(d) !== id);
  return { ok: write_drafts(list), drafts: load_drafts_of(list) };
}
