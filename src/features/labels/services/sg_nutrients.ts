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

// 명시적 영문 강조와 선택이 어긋난 경우만 보완한다. 영양표 자체의 성분명은 검사하지 않는다.
const claim_patterns: [RegExp, SgNutrient | null, string][] = [
  [/\b(?:(?:no(?: added)?|low|reduced|zero) sugars?|sugars? free|without added sugars?)\b/, 'sugar_g', '당류'],
  [/\b(?:(?:low|reduced|no|zero) (?:sodium|salt)|(?:sodium|salt) free)\b/, 'sodium_mg', '나트륨'],
  [/\b(?:(?:low|reduced|no|zero) cholesterol|cholesterol free)\b/, 'cholesterol_mg', '콜레스테롤'],
  [/\b(?:high(?: in)?|rich in|source of) (?:dietary )?fib(?:re|er)\b/, 'fiber_g', '식이섬유'],
  [/\b(?:(?:low|reduced|no|zero) saturated fat|saturated fat free)\b/, 'sat_fat_g', '포화지방'],
  [/\b(?:(?:no|zero) trans fat|trans fat free)\b/, 'trans_fat_g', '트랜스지방'],
  [/\b(?:(?:low|reduced|zero) (?:fat|calories|carbs?|energy)|(?:calorie|fat) free|(?:high(?: in)?|source of) protein)\b/, null, '기본 영양소'],
];
export function sg_claim_problems(state: State, rows?: ReadonlyArray<{key:string;text?:string|null}>): string[] {
  const text = (rows ?? []).filter(r => ['product_name','instructions','precaution','ingredients','storage'].includes(r.key))
    .map(r => r.text?.toLowerCase().replace(/[\s\-‐‑–—]+/g,' ')).join('\n');
  const selected = sg_required_nutrients(state);
  const missing = claim_patterns.filter(([pattern,key]) => pattern.test(text) &&
    (!sg_nip_duty_yes_only(state) || (key && !selected.includes(key))));
  return missing.length ? ['영문 강조 문구와 영양정보 선택 불일치 · 표시 의무와 강조 항목 확인 (' + missing.map(m => m[2]).join('·') + ')'] : [];
}
