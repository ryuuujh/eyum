import { hs_country_notice } from "./hs6";
import type { SgHsLookup, SgHsRow } from "./sg_hs_lookup";

// 싱가포르 HS 카드에 보여줄 상태. 조회 대기 · 자료 없음 · 요청 실패 · 후보 0개 · 후보 목록을 서로 다른 문구로 구분한다.
export type SgHsView =
  | { kind: "waiting"; title: string; note: string }
  | { kind: "loading"; title: string }
  | { kind: "request_failed"; title: string; note: string }
  | { kind: "unavailable"; title: string; note: string }
  | { kind: "empty" | "list"; title: string; note: string; hs6: string; candidates: SgHsRow[];
      source: { name: string; url: string; file_name: string; checked_on: string } };

export function format_sg_code(code: string) {
  return `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6, 8)}`;
}

export function sg_hs_view(hs6: string | null, lookup: SgHsLookup | "loading" | "request_failed"): SgHsView {
  if (!hs6) {
    return { kind: "waiting", title: "조회 대기", note: hs_country_notice.sg };
  }
  if (lookup === "loading") return { kind: "loading", title: "싱가포르 8자리 후보를 찾는 중입니다." };
  if (lookup === "request_failed") {
    return { kind: "request_failed", title: "후보 조회 요청이 실패했습니다", note: "잠시 후 다시 시도하세요. 후보가 없다는 뜻이 아닙니다." };
  }
  if (lookup.status === "unavailable") {
    if (lookup.reason === "database_unavailable") {
      return { kind: "unavailable", title: "후보 자료를 읽을 수 없습니다", note: "팀 DB의 싱가포르 HS 자료를 확인해 주세요." };
    }
    return { kind: "unavailable", title: "후보 자료를 읽을 수 없습니다",
      note: lookup.reason === "file_missing"
        ? "로컬 ‘HS codes only’ 자료(private_data/sg_hs/sg_hs_codes.json)가 없습니다. 후보가 없다는 뜻이 아닙니다."
        : "로컬 ‘HS codes only’ 자료의 형식이 올바르지 않습니다. 후보가 없다는 뜻이 아닙니다." };
  }
  const source = { name: lookup.source_name, url: lookup.source_url, file_name: lookup.file_name, checked_on: lookup.checked_on };
  const count = lookup.candidates.length;
  return {
    kind: count ? "list" : "empty", title: `후보 ${count}개`, hs6, candidates: lookup.candidates, source,
    note: count
      ? `HS ${hs6}로 시작하는 싱가포르 8자리 코드입니다. 제품에 맞는 코드는 품명과 대조해 확정하세요.`
      : `자료에서 HS ${hs6}로 시작하는 싱가포르 8자리 코드를 찾지 못했습니다.`,
  };
}

// 후보 목록 패널(① 카드 아래, 카드 전체 너비)을 둘 수 있는지와 그 열쇠. 후보가 2개 이상인 목록일 때만 패널을 둔다
// (HS 미등록·조회 중·실패·후보 0개면 null → 패널을 만들지 않는다. 후보 1개는 오른쪽 요약 칸에 바로 보인다).
// 열쇠에 제품·국가·HS를 넣어, 펼친 목록이 다른 제품·국가·HS로 따라가지 않게 한다.
export function sg_hs_list_key(country: string, product_code: string, view: SgHsView): string | null {
  if (country !== "sg" || view.kind !== "list" || view.candidates.length < 2) return null;
  return `${country}:${product_code}:${view.hs6}`;
}

export type SgHsListState = { key: string | null; open: boolean };
// 지금 패널이 열려 있는지: 펼칠 때의 열쇠와 지금 열쇠가 같고, 이 제품이 화면에 보이며(shown) ① 단계일 때만.
export function sg_hs_list_open(state: SgHsListState, key: string | null, shown: boolean) {
  return shown && key !== null && state.open && state.key === key;
}
