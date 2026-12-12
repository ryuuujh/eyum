// 조리방법 · 주의 문구를 화면에 줄로 나눠 보여 주는 규칙 (product_info.tsx에서 옮김, 12/12)
/** 12/11 채채: 조리방법 · 주의 문구는 '1. … 2. …'처럼 한 줄에 하나씩.
 * 줄바꿈이 있으면 그 줄대로, 한 줄이면 적힌 번호(1. 2) ①)로, 번호도 없으면 문장 끝(. ! ? 다.)으로 나눈다. 앞 번호는 떼고 다시 붙인다.
 * 12/12 PR #60 리뷰: 줄 앞 '-'는 뒤에 빈칸이 있을 때만 글머리표다. 바로 숫자 · 글자가 붙으면 부호라 그대로 둔다 ('-18℃ 이하 보관') */
export function split_steps(text: string): string[] {
  const t = text.replace(/\r/g, '').trim();
  let parts = t.split(/\n+/);
  if (parts.length < 2) parts = t.split(/\s+(?=(?:\d{1,2}[.)](?!\d)|[①-⑳])\s*)/);
  if (parts.length < 2) parts = t.split(/(?<=[.!?。]|다\.)\s+(?=\S)/);
  return parts.map((x) => x.replace(/^\s*(?:\d{1,2}[.)](?!\d)|[①-⑳]|[•·]|[-–—](?=\s))\s*/, '').trim()).filter(Boolean);
}
