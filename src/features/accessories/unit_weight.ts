// 부속물품 개당 순중량(g) 입력 규칙 (12/13). 화면 · 서버 저장 · DB 함수(20261213000100)가 같은 규칙을 쓴다.
// 아는 모양만 받는다: 숫자 1~7자리, 소수점 아래 3자리까지, 0보다 큼. 그 밖(단위 글자 · 범위 · 어림 · 부호 · 지수 · NaN 등)은 저장하지 않는다
export const UNIT_WEIGHT_PATTERN = /^(?:\d{1,7}(?:\.\d{1,3})?|\.\d{1,3})$/;
export const UNIT_WEIGHT_ISSUE = '개당 순중량은 0보다 큰 숫자만 입력 (예: 45, 45.5, 1,000 · 단위 g)';
// 12/13 채채: 쉼표는 천 단위로 받는다 (1,000 → 1000). 세 자리마다 찍힌 쉼표만 (45,5 · 1,00 · 1,0000은 받지 않음)
const THOUSANDS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
/** 저장할 글자로 바꾼다: 천 단위 쉼표만 뗀다. 그 밖은 그대로 두어 규칙 검사에서 걸리게 한다 */
export const normalize_unit_weight = (value: string) => (THOUSANDS.test(value) ? value.replace(/,/g, '') : value);
/** 빈 값은 '비움'이라 문제없음. 문제가 있으면 안내 글, 없으면 null. normalize_unit_weight를 거친 값을 넣는다 */
export function unit_weight_issue(value: string): string | null {
  if (value === '') return null;
  return UNIT_WEIGHT_PATTERN.test(value) && Number(value) > 0 ? null : UNIT_WEIGHT_ISSUE;
}
