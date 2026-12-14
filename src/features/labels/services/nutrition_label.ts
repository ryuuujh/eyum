import type { review_nutrition } from './nutrition_review';
import type { SgNutrient } from './sg_nutrients';
// @ts-expect-error -- Node 직접 실행용 확장자
import { energy_gap, composition_errors } from './nutrition_integrity.ts';

const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
// 검토용 표시 정밀도: 소수 경계에서 이진 부동소수점 오차를 완화한다.
const round = (v: number, digits: number) => Number(Math.round(Number(`${v.toString().split('e')[0]}e${(Number(v.toString().split('e')[1]) || 0) + digits}`)) / 10 ** digits);
const fmt = (v: number, digits: number, fr = false) => round(v, digits).toFixed(digits).replace('.', fr ? ',' : '.');
export function eu_format(key: string, v: number | null): string | null {
  if (!valid(v)) return null;
  if (v === 0) return '0 g';
  if (key === 'salt_g') return v <= 0.0125 ? '<0,01 g' : `${fmt(v, v >= 1 ? 1 : 2, true)} g`;
  const limit = key === 'sat_fat_g' ? 0.1 : 0.5;
  return v <= limit ? `<${String(limit).replace('.', ',')} g` : `${fmt(v, v >= 10 ? 0 : 1, true)} g`;
}
// 2026-12-10 최유진(4단계): 화면에서 쓰지 않던 Nutri-Grade 음료 등급 계산(beverage_grade, V3-F2 이식)을 지웠다. 음료 제품을 다루게 되면 184A~D 원문과 함께 다시 만든다.
// 2026-12-10(최유진) 국가별 영양표 기준
//  FR(EU 1169/2011): 탄수화물(Glucides)은 "사람이 대사하는 탄수화물"(부속서 I 제8호)로 식이섬유를 포함하지 않는다. 한국 "탄수화물"은 식이섬유를 포함하므로 식이섬유를 뺀다.
//    에너지는 제31조·부속서 XIV 환산계수로 다시 계산한다(지방 37/9, 탄수화물 17/4, 단백질 17/4, 식이섬유 8/2 kJ/kcal per g). 한국 라벨의 kcal·kcal×4.184는 쓰지 않는다.
//    식이섬유 값이 없거나 폴리올·알코올 원재료가 있으면(양을 모름) 계산하지 않고 보류한다. 표시 순서는 부속서 XV(식이섬유는 자발 표시, 단백질 앞).
//  SG(HPB "A guide to nutrition labelling for food products", 2024-08): 기본 목록 9종·탄수화물은 식이섬유 제외(부록 I)·열량·콜레스테롤·나트륨은 정수, 나머지는 소수 첫째 자리.
//    2026-12-12(담당자 요청, SSO 식품규정 8A·Twelfth Schedule 원문 확인): 패널 형식은 "Per Serving 또는 Per 100 g (or 100 ml)"이고
//    포장당 제공 횟수·1회 제공량에는 "* Applicable only if the nutrients are declared on a per serving basis." 주석이 붙어 있다 → 100 g(100 mL) 기준만 표시하면 1회 제공량이 필요 없다.
//    예전 "1회 제공량 필요" 보류를 없앴다(라벨 API에 제공량이 없어 1회 제공량 열은 만들지 않는다). 필수 항목: 열량(kcal·kJ·둘 다)·단백질·지방·탄수화물 + 강조 표시 영양소·그 밖에 표시하는 영양소(8A(1)).
//  FR 반올림(eu_format)은 EU 집행위 허용오차 지침(2012-12) Table 4와 같다: 열량 1 kJ/kcal, 지방·탄수화물·당류·단백질·식이섬유 10 g 이상 1 g·0.5 g 초과 0.1 g·0.5 g 이하 "<0,5 g",
//    포화지방 0.1 g 이하 "<0,1 g", 소금 1 g 이상 0.1 g·0.0125 g 초과 0.01 g·이하 "<0,01 g"(2026-12-12 원문 대조).
// 2026-12-13: 알코올(에탄올) 29 kJ·7 kcal/g 추가(부속서 XIV) — 주정 함량 설정이 있을 때만 값이 들어온다(없으면 0이 아니라 계산 보류, nutrition_review 참고).
// EU 부속서 XIV와 Codex CXG 2-1985 3.3.1 공통으로 유기산 1g당 13kJ·3kcal.
type EnergyInput = { fat_g: number; carb_g: number; protein_g: number; alcohol_g?: number; organic_acid_g?: number };
export const fr_energy_factors = { fat_g: [37, 9], carb_g: [17, 4], protein_g: [17, 4], fiber_g: [8, 2], alcohol_g: [29, 7], organic_acid_g: [13, 3] } as const;
export function eu_energy(v: EnergyInput & { fiber_g: number }): { kj: number; kcal: number } {
  const sum = (i: 0 | 1) => (Object.keys(fr_energy_factors) as (keyof typeof fr_energy_factors)[]).reduce((a, k) => a + (v[k] ?? 0) * fr_energy_factors[k][i], 0);
  return { kj: sum(0), kcal: sum(1) };
}
export const sg_kj_per_kcal = 4.184;   // 예전 SG kJ 환산(2026-12-13부터 라벨 계산에 쓰지 않음 — 아래 Codex 계수)
// 2026-12-13(담당자 결정 — SG 열량도 FR처럼 영양성분으로 다시 계산): 싱가포르 식품규정·HPB 영양표시 가이드(2024-08)에는 열량 환산계수가 없어
//  국제 기준 Codex 영양표시 지침 CXG 2-1985(2024 개정) 3.3.1을 따른다(원문 확인): 탄수화물 4 kcal/g – 17 kJ, 단백질 4 – 17, 지방 9 – 37, 알코올(에탄올) 7 – 29, 유기산 3 – 13.
//  Codex의 탄수화물은 식이섬유를 뺀 "available carbohydrate"(3.2.1)이고 식이섬유 계수는 없다 → 식이섬유는 열량에 넣지 않는다(EU는 2 kcal/g라 FR과 그만큼 다를 수 있음).
export const sg_energy_factors = { carb_g: [17, 4], protein_g: [17, 4], fat_g: [37, 9], alcohol_g: [29, 7], organic_acid_g: [13, 3] } as const;
export function codex_energy(v: EnergyInput): { kj: number; kcal: number } {
  const sum = (i: 0 | 1) => (Object.keys(sg_energy_factors) as (keyof typeof sg_energy_factors)[]).reduce((a, k) => a + (v[k] ?? 0) * sg_energy_factors[k][i], 0);
  return { kj: sum(0), kcal: sum(1) };
}
// 영양표와 강조 검사가 같은 기준량·에너지 계산을 사용한다. 반올림은 마지막 표시 단계에만 한다.
type NutritionReview = ReturnType<typeof review_nutrition>;
export function available_carbs(v: NutritionReview['unrounded']) {
  return valid(v.carb_g) && valid(v.fiber_g) && v.carb_g >= v.fiber_g ? v.carb_g - v.fiber_g : null;
}
export function nutrition_energy(country: 'fr'|'sg', n: NutritionReview) {
  const v = n.unrounded ?? n.per100g;
  const carb_g = available_carbs(v);
  if (!valid(carb_g) || !valid(v.protein_g) || !valid(v.fat_g) || !valid(v.fiber_g) || n.energy_unknown?.length ||
    (n.organic_acid_sources?.length && !valid(n.organic_acid_g))) return null;
  const input = { carb_g, protein_g:v.protein_g, fat_g:v.fat_g, alcohol_g:n.alcohol_g??0, organic_acid_g:n.organic_acid_g??0 };
  if (!valid(input.alcohol_g) || !valid(input.organic_acid_g)) return null;
  return country === 'fr' ? eu_energy({...input, fiber_g:v.fiber_g}) : codex_energy(input);
}
// 영양표 한 줄. sub = 바로 위 항목의 하위 항목(포화지방은 지방, 당류는 탄수화물 아래 — 들여써 표시, HPB 그림 1·EU 부속서 XV "dont").
export type NutritionRow = { key: string; name: string; ko: string; value: string | null; sub?: boolean };
export function review_nutrition_label(result: ReturnType<typeof review_nutrition>, country: 'fr'|'sg', pack: 'unit'|'outer', sg_extra: readonly SgNutrient[] = []) {
  // 이전 검토 자료 중 unrounded가 없는 형식만 기존 기준량을 사용한다. 개별 결측값은 채우지 않는다.
  const fr = country === 'fr', v = result.unrounded ?? result.per100g;
  const reasons = [...result.reasons];
  reasons.push(...composition_errors(v,result.basis==='100g'));
  if (result.differences.length) reasons.push('API 전달값과 독립 재계산값 확인 필요');
  const fiber = v.fiber_g;
  // 식이섬유를 뺀 탄수화물(두 나라 공통 정의)
  const carb_net = available_carbs(v);
  if (!valid(fiber)) reasons.push(`식이섬유 값 필요 · ${fr ? 'EU' : '싱가포르'} 탄수화물은 식이섬유를 뺀 값이라 계산 불가 · 제품 관리에 구성품별 식이섬유(0 포함) 입력`);
  else if (valid(v.carb_g) && v.carb_g < fiber) reasons.push('식이섬유가 탄수화물보다 큼 · 제품 관리 영양자료 확인');
  if (carb_net !== null && valid(v.sugar_g) && v.sugar_g > carb_net + 1e-9) reasons.push('당류가 식이섬유를 뺀 탄수화물보다 큼 · 제품 관리 영양자료 확인');
  const unknown = (result as { energy_unknown?: string[] }).energy_unknown ?? [];
  if (unknown.length) reasons.push(`폴리올·알코올 원재료 있음(${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? ' 외' : ''}) · 양을 몰라 ${fr ? 'EU' : 'Codex'} 에너지·탄수화물 계산 불가`);   // 2026-12-13: SG도 같은 계산이라 같은 보류
  const acids = result.organic_acid_sources ?? [];
  if (acids.length && !valid(result.organic_acid_g)) {
    const basis = result.basis === 'mixed' ? '영양 기준량' : result.basis;
    reasons.push(`유기산 함량 확인 필요(${acids.slice(0, 3).join(', ')}) · 완제품 ${basis}당 유기산 총량(g)을 확인해 입력`);
  }
  // 12/10(실제 팀 제품 검증): 외박스도 같은 조건을 충족할 때만 같은 제품 단위 수치를 보여 준다.
  const usable = reasons.length === 0;
  // 2026-12-10(최유진): 영양표가 통째로 보류된 이유(식이섬유 없음·1회 제공량 미제공 등)를 검토 결과 "조치 필요"에 보이도록 따로 돌려준다.
  //  2026-12-13(PR #59 재검토): 표 전체는 낼 수 있는데 필수 항목 하나만 비어도(예: 단백질) 이 목록에 넣는다 — 아래 rows를 만든 뒤 채운다.
  const label_held_reasons: string[] = usable ? [] : [...reasons];
  // 2026-12-13(담당자 결정, feature_spec §125): 외박스는 물류·수출용(박스째 소비자 판매 없음)으로 정해 "외박스 용도 및 영양표 적용 범위 확인 필요" 사유를 없앴다.
  //  외박스 영양표는 개별포장과 같은 제품 수치·같은 조건으로 나온다.
  const ok = (x: number | null): x is number => usable && valid(x);
  const show = (key: string, x: number | null, unit = 'g') => !ok(x) ? null : fr ? eu_format(key, x) : `${fmt(x, unit === 'mg' ? 0 : 1)} ${unit}`;
  const e = usable ? nutrition_energy(country, result) : null;
  const gap=energy_gap(v.kcal,e?.kcal,result.basis);
  if(gap?.blocked){
    reasons.push(gap.text);
    label_held_reasons.push(gap.text);
  }
  // SG는 HPB 가이드 그림 1에 따라 kcal 뒤 괄호에 kJ를 쓴다.
  const energy_value = !e ? null : fr ? `${fmt(e.kj, 0, true)} kJ / ${fmt(e.kcal, 0, true)} kcal` : `${fmt(e.kcal, 0)} kcal (${fmt(e.kj, 0)} kJ)`;
  // 큰 차이가 있는 두 수치는 검토 화면에만 나란히 표시한다. 라벨·검토 파일에는 잘못된 열량이 남지 않게 한다.
  const energy: NutritionRow = { key: 'energy', name: fr ? 'Énergie' : 'Energy', ko: '열량', value: gap?.blocked ? null : energy_value };
  const rows: NutritionRow[] = fr
    ? [energy, { key: 'fat_g', name: 'Matières grasses', ko: '지방', value: show('fat_g', v.fat_g) }, { key: 'sat_fat_g', name: 'dont acides gras saturés', ko: '포화지방', value: show('sat_fat_g', v.sat_fat_g), sub: true },
       { key: 'carb_g', name: 'Glucides', ko: '탄수화물(식이섬유 제외)', value: show('carb_g', carb_net) }, { key: 'sugar_g', name: 'dont sucres', ko: '당류', value: show('sugar_g', v.sugar_g), sub: true },
       { key: 'fiber_g', name: 'Fibres alimentaires', ko: '식이섬유', value: show('fiber_g', fiber) }, { key: 'protein_g', name: 'Protéines', ko: '단백질', value: show('protein_g', v.protein_g) },
       { key: 'salt_g', name: 'Sel', ko: '소금', value: usable ? eu_format('salt_g', result.salt_g_reference) : null }]
    : [energy, { key: 'protein_g', name: 'Protein', ko: '단백질', value: show('protein_g', v.protein_g) }, { key: 'fat_g', name: 'Total Fat', ko: '지방', value: show('fat_g', v.fat_g) },
       { key: 'sat_fat_g', name: 'Saturated Fat', ko: '포화지방', value: show('sat_fat_g', v.sat_fat_g), sub: true },
       ...(sg_extra.includes('trans_fat_g') ? [{ key: 'trans_fat_g', name: 'Trans Fat', ko: '트랜스지방', value: show('trans_fat_g', v.trans_fat_g), sub: true }] : []),
       { key: 'cholesterol_mg', name: 'Cholesterol', ko: '콜레스테롤', value: show('cholesterol_mg', v.cholesterol_mg, 'mg') },
       { key: 'carb_g', name: 'Carbohydrate', ko: '탄수화물(식이섬유 제외)', value: show('carb_g', carb_net) }, { key: 'sugar_g', name: 'Total Sugar', ko: '당류', value: show('sugar_g', v.sugar_g), sub: true },
       { key: 'fiber_g', name: 'Dietary Fibre', ko: '식이섬유', value: show('fiber_g', fiber) }, { key: 'sodium_mg', name: 'Sodium', ko: '나트륨', value: show('sodium_mg', v.sodium_mg, 'mg') }];
  // SG 기본 4종에 강조·제품 유형별 항목을 더한다. 누락된 추가 필수 항목은 숨기지 않는다.
  const sg_basic = ['energy', 'protein_g', 'fat_g', 'carb_g'];
  const sg_required = [...sg_basic, ...sg_extra];
  const shown_rows = !fr && usable && sg_basic.every(k => rows.find(r => r.key === k)?.value !== null)
    ? rows.filter(r => r.value !== null || sg_required.includes(r.key)) : rows;
  // 2026-12-13(PR #59 재검토): 필수 항목(SG 열량·단백질·지방·탄수화물 — 식품규정 8A(1) / FR 부속서 XV 필수 7종과 탄수화물 계산에 쓰는 식이섬유) 값이 하나라도 없으면
  //  영양표가 필수인 라벨의 최종 저장·실제 부착용 출력을 막을 이유로 돌려준다. 예전에는 표 전체가 보류일 때만 이유가 있어, 단백질 하나만 빈 제품은
  //  "미확인 영양성분 존재"로만 남고 필수 영양정보 차단 사유(label_held_reasons)가 비어 최종 저장이 열렸다.
  const required_missing = usable ? rows.filter(r => (fr || sg_required.includes(r.key)) && r.value === null).map(r => r.ko) : [];
  if (required_missing.length) label_held_reasons.push(`필수 영양성분 값 없음(${required_missing.join('·')}) · 제품 관리 영양자료 입력`);
  if (shown_rows.some(r => r.value === null)) reasons.push('미확인 영양성분 존재');
  // 현행 API에는 확인된 음료 분류, 조제 후 100mL 및 감미료 정보 계약이 없다.
  // 2026-12-12: Nutri-Grade(식품규정 184A~D)는 포장 음료 대상 — 100 mL 기준(액체) 제품만 확인 사유로 남긴다.
  if (!fr && result.basis === '100mL') reasons.push('Nutri-Grade 적용 대상 및 100mL 기준 자료 미확인 · 등급 계산 보류');
  return {country,pack,source_signature:result.source_signature,title:fr?'Déclaration nutritionnelle':'NUTRITION INFORMATION',basis:result.basis==='100mL'?'100 mL':result.basis==='mixed'?'기준 확인 필요(질량·부피 혼합)':'100 g',
    // 2026-12-12(담당자 요청, Twelfth Schedule·HPB 그림 1 "Per 100 g (100 ml)" / EU 제32조 "pour 100 g"): 숫자 열 머리글. 질량·부피가 섞여 기준을 정할 수 없으면 null(제목 옆 basis로 확인 필요 표시).
    column:result.basis==='mixed'?null:`${fr?'Pour':'Per'} ${result.basis==='100mL'?'100 ml':'100 g'}`,rows:shown_rows,reasons,label_held_reasons,grade:null,
    // 2026-12-12: 국가별 기준(FR 부속서 XIV 열량·Table 4 반올림·부속서 XV 순서 / SG Twelfth Schedule 필수 항목·100 g 기준)으로 모든 값을 냈고 남은 확인 사유가 없으면 검증 완료(미리보기 "검토용" 표시 없음).
    display_ready:reasons.length===0&&result.basis!=='mixed'};
}
