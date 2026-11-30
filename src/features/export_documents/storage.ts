// CI/PL 브라우저 저장 (Claude, 11/30). 명세 1장: 서버 저장은 이번 범위 밖, 지금은 localStorage.
// 수출신고서 탭도 load_store()로 같은 값을 읽는다.
import { fresh_doc, fresh_store } from "./defaults";
import type { CiplDoc, CiplStore } from "./types";

export const STORE_KEY = "eyum_export_documents_v1";
const LOG_LIMIT = 60;

/** 예전 저장값·초안에 빠진 칸이 있어도 기본값으로 채운다 */
export function normalize_doc(raw: Partial<CiplDoc> | null | undefined): CiplDoc {
  const base = fresh_doc();
  const doc = { ...base, ...(raw ?? {}) } as CiplDoc;
  doc.buyer = { ...base.buyer, ...(raw?.buyer ?? {}) };
  doc.shipper = { ...base.shipper, ...(raw?.shipper ?? {}) };
  doc.bank = { ...base.bank, ...(raw?.bank ?? {}) };
  doc.items = { ...(raw?.items ?? {}) };
  doc.accessories = { ...(raw?.accessories ?? {}) };
  doc.cases = Array.isArray(raw?.cases) && raw.cases.length ? raw.cases.map((c) => ({ no: Number(c.no) || 1, type: String(c.type ?? "") })) : base.cases;
  return doc;
}

export function load_store(): CiplStore {
  const base = fresh_store();
  if (typeof window === "undefined") return base;
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORE_KEY) ?? "null") as Partial<CiplStore> | null;
    if (!saved) return base;
    return {
      doc: normalize_doc(saved.doc),
      view: saved.view === "PL" ? "PL" : "CI",
      fold: { ...base.fold, ...(saved.fold ?? {}) },
      drafts: Array.isArray(saved.drafts) ? saved.drafts.map((d) => ({ ...d, doc: normalize_doc(d.doc) })) : [],
      log: Array.isArray(saved.log) ? saved.log.slice(0, LOG_LIMIT) : [],
    };
  } catch {
    return base;
  }
}

/** 저장 실패(용량·사생활 보호 모드)는 화면 입력을 지키려고 조용히 넘긴다. 결과는 true/false로 알림 */
export function save_store(store: CiplStore): boolean {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify({ ...store, log: store.log.slice(0, LOG_LIMIT) }));
    return true;
  } catch {
    return false;
  }
}
