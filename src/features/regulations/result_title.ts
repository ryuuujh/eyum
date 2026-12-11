// ‘검토 결과 저장’의 이력 제목(2026-12-09). 화면(regulation_review.tsx·review_history.tsx)과 회귀 시험이 같은 함수를 쓴다.
//   - 기본 제목: ‘제품명 · 수출국명 · 저장일(YYYY-MM-DD)’. 저장일은 저장 창을 연 날의 사용자 기기 날짜(현지 시각)다.
//   - 사용자가 고친 제목은 앞뒤 공백을 빼고 연속 공백을 한 칸으로 줄여 저장한다. 비었거나 너무 길면 저장하지 않는다(자르지 않는다).
//   - 길이는 정리한 값의 유니코드 코드 포인트 수다(DB char_length와 같음, ‘🍡’ 1자). 입력칸 글자 수 안내와 제출 검증이 같은 함수를 쓴다.
//   - 기본 제목이 result_title_max자를 넘으면 제품명만 줄이고 끝에 ‘…’(1자)을 붙인다. 국가명·구분자·날짜는 그대로 둔다(2026-12-09 후속).
//   - 제목 칸이 생기기 전에 저장한 이력(title 없음)은 같은 형식으로 저장 시각의 날짜를 넣어 보인다(저장값은 바꾸지 않는다).
import { countries } from "@/lib/workspace_navigation";

export const result_title_max = 120;

const pad = (value: number) => String(value).padStart(2, "0");
// 폭 없는 공백·조합 제어 문자뿐인 값은 빈 제목이다. 실제 글자와 같이 쓰인 결합자와 이모지 변형 선택자는 보존한다.
const has_title_text = (text: string) => /[^\s\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(text);
// 기기 현지 날짜(YYYY-MM-DD). toISOString은 UTC라 한국 오전 9시 전에는 전날이 되므로 쓰지 않는다.
export function local_date(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// 제목 정리: 줄바꿈·탭 등 제어 문자를 공백으로 바꾸고, 연속 공백을 한 칸으로 줄이고, 앞뒤 공백을 뺀다(길이 제한은 보지 않음).
export function normalize_result_title(text: string) {
  if (!has_title_text(text)) return "";
  return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}
// 정리한 제목의 글자 수(코드 포인트). 입력칸 안내와 clean_result_title이 같은 값을 쓴다.
export function result_title_length(text: string) {
  return [...normalize_result_title(text)].length;
}

export function default_result_title(product_name: string, country_name: string, date: Date) {
  const product = normalize_result_title(product_name);
  const tail = normalize_result_title(`${country_name} · ${local_date(date)}`);
  if (!product) return tail;
  const room = result_title_max - [...tail].length - [..." · "].length;
  const chars = [...product];
  // 넘치면 제품명 앞부분 + ‘…’. 자른 끝의 공백은 빼서 정리 규칙(연속 공백 없음)을 그대로 만족한다.
  const name = chars.length <= room ? product : room > 1 ? `${chars.slice(0, room - 1).join("").trimEnd()}…` : "…";
  return `${name} · ${tail}`;
}

// 저장할 제목. 비었거나(공백만 포함) result_title_max자를 넘으면 null(자르지 않는다).
export function clean_result_title(text: string): string | null {
  const value = normalize_result_title(text);
  return value && [...value].length <= result_title_max ? value : null;
}

// 목록·상세·PDF에서 제목이 없거나 보이는 글자가 없는 예전 이력은 기본 형식으로 보인다.
export function title_of(summary: { title?: string | null; product_name: string; country: string; saved_at: string }) {
  if (summary.title && has_title_text(summary.title)) return summary.title;
  const date = new Date(summary.saved_at);
  const name = countries.find((item) => item.code === summary.country)?.name ?? summary.country;
  return Number.isNaN(date.getTime()) ? `${summary.product_name} · ${name}` : default_result_title(summary.product_name, name, date);
}
