import type { review_nutrition } from './nutrition_review';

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
// 기존 V3-F2 음료 계산의 제한된 이식. 적용 대상 및 100mL 원자료 확인이 선행되어야 한다.
export type BeverageInput = { confirmed: boolean; basis: '100mL'; sugar: number; saturated_fat: number; substitute: boolean; lactose_declared: number; galactose_declared: number };
export function beverage_grade(input: BeverageInput | null) {
  if (!input || input.confirmed !== true || input.basis !== '100mL' || typeof input.substitute !== 'boolean') return null;
  const {sugar, saturated_fat, lactose_declared, galactose_declared} = input;
  if (![sugar,saturated_fat,lactose_declared,galactose_declared].every(valid) || sugar < lactose_declared + galactose_declared) return null;
  const s = round(round(sugar,1)-round(lactose_declared,1)-round(galactose_declared,1),1), f = round(saturated_fat,2);
  if (!valid(s) || !valid(f)) return null;
  const index = Math.max([1,5,10].filter(x=>s>x).length,[0.7,1.2,2.8].filter(x=>f>x).length,Number(input.substitute));
  return { grade:'ABCD'[index], sugar_g_100ml:s, saturated_fat_g_100ml:f, sugar_percent:round(s,0), mark_candidate:index>=2 };
}
export function review_nutrition_label(result: ReturnType<typeof review_nutrition>, country: 'fr'|'sg', pack: 'unit'|'outer') {
  const fr = country === 'fr', v = result.per100g;
  const reasons = [...result.reasons];
  if (result.differences.length) reasons.push('API 전달값과 독립 재계산값 확인 필요');
  // 12/10(실제 팀 제품 검증): 영양 수치는 제품 단위(같은 완제품의 확인된 구성품 영양자료·내용량·독립 재계산)로 만들어져 포장(개별·외박스)과 무관하다.
  // 그래서 외박스도 개별포장과 같은 조건(사유 없음)을 충족할 때만 같은 수치를 보여 준다. 새 수치를 만들거나 확인 상태를 올리지 않는다.
  // 외박스에 영양표를 붙여야 하는지(적용 범위)는 별도로 확인 필요 사유로 남기며, 사유가 있으므로 표시 준비 상태(display_ready)는 계속 false다.
  const usable = reasons.length === 0;
  if (pack === 'outer') reasons.push('외박스 용도 및 영양표 적용 범위 확인 필요');
  const row = (key: keyof typeof v, name: string, ko: string, unit='g') => ({key,name,ko,value: !usable || !valid(v[key]) ? null : fr ? eu_format(key,v[key]) : `${fmt(v[key],unit==='mg'?0:1)} ${unit}`});
  const energy = {key:'energy',name:fr?'Énergie':'Energy',ko:'열량',value: usable && valid(v.kcal) ? `${fr && valid(result.energy_kj_supplied) ? `${fmt(result.energy_kj_supplied,0,true)} kJ / ` : ''}${fmt(v.kcal,0,fr)} kcal` : null};   // 12/8(22): FR은 원자료에 확인된 kJ가 있으면 "795 kJ / 190 kcal"(없으면 kcal만, kJ를 환산해 만들지 않음). SG는 기존 그대로
  const rows = fr ? [energy,row('fat_g','Matières grasses','지방'),row('sat_fat_g','dont acides gras saturés','포화지방'),row('carb_g','Glucides','탄수화물'),row('sugar_g','dont sucres','당류'),row('protein_g','Protéines','단백질'),{key:'salt_g',name:'Sel',ko:'소금',value:usable?eu_format('salt_g',result.salt_g_reference):null}] : [energy,row('protein_g','Protein','단백질'),row('fat_g','Total Fat','지방'),row('sat_fat_g','Saturated Fat','포화지방'),row('cholesterol_mg','Cholesterol','콜레스테롤','mg'),row('carb_g','Carbohydrate','탄수화물'),row('sugar_g','Total Sugar','당류'),row('fiber_g','Dietary Fibre','식이섬유'),row('sodium_mg','Sodium','나트륨','mg')];
  reasons.push(fr?'EU 법정 kJ 산정 및 표시 적용 조건 확인 필요':'영양표 적용 대상, 제공량 및 포장당 제공 횟수 확인 필요');
  if (rows.some(r=>r.value===null)) reasons.push('미확인 영양성분 존재');
  // 현행 API에는 확인된 음료 분류, 조제 후 100mL 및 감미료 정보 계약이 없다.
  if (!fr) reasons.push('Nutri-Grade 적용 대상 및 100mL 기준 자료 미확인 · 등급 계산 보류');
  return {country,pack,source_signature:result.source_signature,title:fr?'Déclaration nutritionnelle':'NUTRITION INFORMATION',basis:result.basis==='100mL'?'100 mL':result.basis==='mixed'?'기준 확인 필요(질량·부피 혼합)':'100 g',rows,reasons,grade:null,display_ready:false as const};
}
