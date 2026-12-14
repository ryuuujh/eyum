// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { claim_text, find_claims, type Claim, type ClaimRow } from './claim_terms.ts';
// 표시 의무와 추가 항목은 포장 전체를 본 담당자가 고른다. 강조 기준이나 등급은 판정하지 않는다.
// Singapore Food Regulations 8A(1), 79(2), 184C. 기본 4종 외에 선택한 항목의 값도 필수로 검사한다.
export const sg_claims = {
  sg_claim_basic: { label: '추가 항목 없음 · 열량, 단백질, 지방, 탄수화물만 필수', keys: [] },
  sg_claim_sugar: { label: '당류 (Sugar-free, No added sugar 등)', keys: ['sugar_g'] },
  sg_claim_sat_fat: { label: '포화지방', keys: ['sat_fat_g'] },
  sg_claim_trans_fat: { label: '트랜스지방 (식용 유지 등)', keys: ['trans_fat_g'] },
  sg_claim_cholesterol: { label: '콜레스테롤', keys: ['cholesterol_mg'] },
  sg_claim_sodium: { label: '나트륨', keys: ['sodium_mg'] },
  sg_claim_fibre: { label: '식이섬유', keys: ['fiber_g'] },
  sg_claim_beverage: { label: 'Nutri-Grade 음료 · 당류와 포화지방 (등급·표시는 별도 확인)', keys: ['sugar_g','sat_fat_g'] },
  sg_claim_other: { label: '그 외 필수 항목 있음 · 현재 양식으로 출력 불가', keys: [] },
} as const;
export type SgClaimId = keyof typeof sg_claims;
export type SgNutrient = typeof sg_claims[SgClaimId]['keys'][number];
export const sg_claim_ids = Object.keys(sg_claims) as SgClaimId[];
type State = Partial<Record<SgClaimId | 'sg_nip_duty_none' | 'sg_nip_duty_yes', boolean>> | undefined;
export const sg_nip_duty_yes_only = (state: State): boolean => state?.sg_nip_duty_yes === true && state.sg_nip_duty_none !== true;

export function sg_required_nutrients(state: State): SgNutrient[] {
  if (!state || !sg_nip_duty_yes_only(state)) return [];
  const keys = new Set<SgNutrient>();
  for (const id of sg_claim_ids) if (state[id] === true) for (const key of sg_claims[id].keys) keys.add(key);
  return [...keys];
}

// 패널 생략이나 기본 네 항목 선택만으로 실제 문구의 추가 영양소를 누락할 수 없다.
const nutrient_claims: [Claim[], SgNutrient, string, RegExp][] = [
  [['free_sugar','low_sugar','added_sugar','unsweetened'],'sugar_g','당류',/\b(?:reduced|less|lower)(?: in)? sugars?\b/],
  [['free_sodium','low_sodium','added_sodium'],'sodium_mg','나트륨',/\b(?:reduced|less|lower)(?: in)? (?:salt|sodium)\b/],
  [['free_cholesterol','low_cholesterol'],'cholesterol_mg','콜레스테롤',/\b(?:reduced|less|lower)(?: in)? cholesterol\b/],
  [['source_fibre','high_fibre'],'fiber_g','식이섬유',/\b(?:more|increased) fib(?:re|er)\b/],
  [['free_sat','low_sat'],'sat_fat_g','포화지방',/\b(?:reduced|less|lower)(?: in)? saturated fats?\b/],
  [['free_trans','added_trans'],'trans_fat_g','트랜스지방',/\b(?:reduced|less|lower)(?: in)? trans fats?\b/],
];
export function sg_claim_problems(state: State, rows: readonly ClaimRow[] = []): string[] {
  const text = claim_text(rows);
  const claims = find_claims(text);
  const selected = sg_required_nutrients(state);
  const missing = nutrient_claims.filter(([ids,key,,pattern]) => (ids.some(id=>claims.has(id)) || pattern.test(text)) && !selected.includes(key))
    .map(item=>item[2]);
  if (!missing.length && claims.size && !sg_nip_duty_yes_only(state)) missing.push(claims.has('low_energy')?'저열량 강조':'영양·건강 강조');
  return missing.length ? ['강조 문구와 영양정보 선택 불일치 · 표시 의무와 강조 항목 확인 (' + missing.join('·') + ')'] : [];
}
