// 검토 결과 보관함(2026-12-10)의 검색·국가 필터·정렬. 화면(review_history.tsx)과 회귀 시험(tests/regulations_history_box_test.mts)이 같은 함수를 쓴다.
//   - 검색: 보이는 이력 제목(title_of: 직접 붙인 제목, 없으면 ‘제품명 · 수출국명 · 저장일’)과 제품명에 검색어가 들어 있으면 남긴다.
//     대소문자를 가리지 않고, 앞뒤·연속 공백은 한 칸으로 본다.
//   - 국가: ''(모든 국가) · 'sg' · 'fr'. 검색과 함께 적용한다.
//   - 정렬: 저장 일시 최신순(new, 기본) · 오래된순(old). 저장 일시가 같으면 서버 목록 순서(최신순)를 따르고 오래된순은 그 반대다.
import { countries } from "@/lib/workspace_navigation";
import type { ResultSummary } from "./storage";
import { title_of } from "./result_title";

export type BoxCountry = "" | (typeof countries)[number]["code"];
export type BoxFilter = { query: string; country: BoxCountry; sort: "new" | "old" };
export const box_default: BoxFilter = { query: "", country: "", sort: "new" };

export const box_texts = {
  name: "검토 결과 보관함",
  search: "제목·제품명 검색",
  all_countries: "모든 국가",
  sort_new: "저장일 최신순",
  sort_old: "저장일 오래된순",
  empty: "아직 저장한 검토 결과가 없어요. ③ 체크리스트에서 ‘검토 결과 저장’을 누르면 여기에 남아요.",
  no_match: "검색 조건에 맞는 결과가 없어요.",
  reset: "조건 초기화",
  // 건수: 조건이 없으면 ‘전체 N건’, 있으면 ‘검색 결과 N건 (전체 M건)’
  count: (shown: number, total: number, filtered: boolean) => (filtered ? `검색 결과 ${shown}건 (전체 ${total}건)` : `전체 ${total}건`),
};

const fold = (text: string) => text.replace(/\s+/g, " ").trim().toLocaleLowerCase("ko-KR");

export const box_filtered = (filter: BoxFilter) => Boolean(fold(filter.query) || filter.country);

export function box_items(items: ResultSummary[], filter: BoxFilter) {
  const query = fold(filter.query);
  const order = new Map(items.map((item, index) => [item.id, index]));
  return items
    .filter((item) => !filter.country || item.country === filter.country)
    .filter((item) => !query || fold(title_of(item)).includes(query) || fold(item.product_name).includes(query))
    .sort((a, b) => {
      const by_time = b.saved_at.localeCompare(a.saved_at) || order.get(a.id)! - order.get(b.id)!;
      return filter.sort === "new" ? by_time : -by_time;
    });
}

// 목록 아래 빈 안내: 저장한 결과가 아예 없음 / 조건에 맞는 결과가 없음 / 보일 것이 있음(null)
export function box_empty(total: number, shown: number) {
  if (total === 0) return { kind: "empty" as const, text: box_texts.empty };
  if (shown === 0) return { kind: "no_match" as const, text: box_texts.no_match };
  return null;
}
