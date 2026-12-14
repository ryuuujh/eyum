// 원재료 원산지 확인서 (Claude, 12/09). 제품별로 한 장 — 수출국·거래와 상관없어 CI/PL이 아니라 제품 정보에서 만든다.
// 서식·발급자 항목은 기업이 쓰던 확인서와 같고, 상품명과 원재료 원산지 확인 내역만 제품마다 다르다 (명세 origin_statement_spec.md).
// 제품 관리 데이터는 읽기만 한다. 이 파일은 화면·서버 어디서나 쓰는 순수 함수만 둔다.
import type { Ingredient, ProductComponent } from "@/features/products/types";

/** pending: 제품 관리에서 그 구성품 원재료가 아직 확인 전이면 상태 이름 (예: "확인 필요"). 화면에만 표시, 인쇄 전 경고 (#39 6차 리뷰 D) */
export type OriginRow = { id: string; name: string; origin: string; pending?: string };
export type OriginIssuer = { company: string; ceo: string; reg: string; addr: string; tel: string; email: string };
/** 제품별로 브라우저에 저장하는 편집 내용. base = 처음 채울 때의 제품 정보 원재료 (바뀌었는지 알리는 용도) */
export type OriginSaved = { title: string; food_type: string; rows: OriginRow[]; base: string };

export const ISSUER_KEY = "eyum_origin_statement_issuer_v1";
export const SAVED_KEY = "eyum_origin_statement_v1";

export const ISSUER_FIELDS: [keyof OriginIssuer, string][] = [
  ["company", "업체명"], ["ceo", "대표자"], ["reg", "사업자등록번호"], ["addr", "주소"], ["tel", "연락처"], ["email", "이메일"],
];

/** 상호는 수출신고서 탭과 같은 고정값. 사업자등록번호·연락처·이메일은 CI/PL 수출자 정보에서, 대표자·국문 주소는 처음 한 번 입력
 *  (회사 정보는 공개 저장소라 코드에 넣지 않는다, 12/09) */
export const blank_issuer = (): OriginIssuer => ({ company: "혜윰", ceo: "", reg: "", addr: "", tel: "", email: "" });

export const origin_statement_href = (code: string) => `/export_documents/origin_statement/${encodeURIComponent(code)}`;

/** 상품명: 컵또떡(Cup-Totteok) 모양. 영문명이 없으면 한글명만 */
export function product_title(name_ko: string, name_en: string | null | undefined) {
  const ko = name_ko.trim();
  const en = (name_en ?? "").trim();
  return en && en !== ko ? `${ko}(${en})` : ko;
}

/**
 * 제품 정보 > 구성품 > 원재료(표시 순서)를 확인서 줄로.
 * - 구성품 순서(sort_order) → 원재료 표시 순서(seq). 하위 원료는 위 원재료 줄 뒤에 "원료 ○○ 원산지: ○○산"으로 붙인다
 *   (예: 떡 — 국산 / 원료 쌀 원산지: 미국산)
 * - 여러 구성품에 같은 원재료·같은 원산지가 있으면 한 줄만 (예: 떡과 소스에 모두 들어간 소금 국산)
 * - 원산지가 비어 있어도 줄은 넣고, 화면에서 채우거나 지우게 한다
 * - pending: 구성품 id → 원재료 확인 상태 이름 (확인됨·해당 없음이 아닌 구성품만). 그 구성품 줄에 붙인다.
 *   같은 줄이 확인된 구성품에도 있으면 확인된 쪽을 따른다
 */
export function origin_rows(components: Pick<ProductComponent, "component" | "sort_order">[], ingredients: Ingredient[], pending: ReadonlyMap<string, string> = new Map()): OriginRow[] {
  const out: OriginRow[] = [];
  const seen = new Map<string, OriginRow>();
  const by_seq = (a: Ingredient, b: Ingredient) => a.seq - b.seq;
  for (const c of [...components].sort((a, b) => a.sort_order - b.sort_order)) {
    const mine = ingredients.filter((i) => i.component_id === c.component.id);
    const wait = pending.get(c.component.id);
    for (const top of mine.filter((i) => !i.parent_id).sort(by_seq)) {
      const kids = mine.filter((i) => i.parent_id === top.id).sort(by_seq)
        .filter((k) => (k.origin ?? "").trim())
        .map((k) => `원료 ${k.name.trim()} 원산지: ${k.origin!.trim()}`);
      const origin = [(top.origin ?? "").trim(), ...kids].filter(Boolean).join(" / ");
      const name = top.name.trim();
      const key = `${name}\u0000${origin}`;
      if (!name) continue;
      const prev = seen.get(key);
      if (prev) { if (!wait) delete prev.pending; continue; }
      const row: OriginRow = { id: top.id, name, origin, ...(wait ? { pending: wait } : {}) };
      seen.set(key, row);
      out.push(row);
    }
  }
  return out;
}

/** 제품 정보 원재료가 바뀌었는지 비교하는 값 (이름·원산지·확인 상태) */
export const rows_signature = (rows: Pick<OriginRow, "name" | "origin" | "pending">[]) => rows.map((r) => `${r.name}:${r.origin}${r.pending ? `?${r.pending}` : ""}`).join("|");

/** 인쇄 전 경고할 줄: 제품 관리에서 확인 전인 원산지 (막지는 않음) */
export const pending_rows = (rows: OriginRow[]) => rows.filter((r) => r.pending && (r.name.trim() || r.origin.trim()));

/**
 * 저장한 확인서를 다시 열었을 때, 저장 뒤 제품 관리에서 확인 전으로 바뀐 원재료 (#39 7차 재확인 4).
 * 지금 제품 정보(base)에서 확인 전인 줄 중, 확인서에 같은 원재료(같은 id 또는 같은 이름)가 있고 그 줄에는 확인 전 표시가 없는 것.
 * 담당자 편집은 그대로 두고 인쇄 직전에 한 번 더 묻는 데만 쓴다. 제품 정보로 다시 채우면 표시가 줄에 들어가 여기서는 빠진다
 */
export function stale_pending(doc_rows: OriginRow[], base_rows: OriginRow[]): OriginRow[] {
  const key = (v: string) => v.trim();
  return pending_rows(base_rows).filter((b) => doc_rows.some((r) => !r.pending && (r.id === b.id || (key(r.name) && key(r.name) === key(b.name)))));
}

/** 2026년 4월 10일 */
export function korean_date(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일` : "";
}

/** 오늘 (이 컴퓨터 시간 기준) YYYY-MM-DD */
export function today_iso(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** 인쇄 전에 채워야 할 것. 비어 있으면 인쇄 가능 */
export function statement_missing(issuer: OriginIssuer, title: string, food_type: string, rows: OriginRow[], date_iso: string): string[] {
  const out: string[] = [];
  for (const [k, label] of ISSUER_FIELDS) if (!issuer[k].trim()) out.push(`발급자 ${label}`);
  if (!title.trim()) out.push("상품명");
  if (!food_type.trim()) out.push("제품유형");
  if (!korean_date(date_iso)) out.push("발급일");
  const kept = rows.filter((r) => r.name.trim() || r.origin.trim());
  if (!kept.length) out.push("원재료 원산지 확인 내역 (1줄 이상)");
  for (const r of kept) {
    if (!r.name.trim()) out.push(`원재료 이름 (원산지 "${r.origin.trim()}" 줄)`);
    else if (!r.origin.trim()) out.push(`${r.name.trim()} 원산지`);
  }
  return out;
}
