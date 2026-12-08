import type { MappedProduct } from '../adapters/product_api';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { component_refs } from './component_ref.ts';

const keys = ['kcal','sodium_mg','carb_g','sugar_g','fat_g','sat_fat_g','trans_fat_g','cholesterol_mg','protein_g','fiber_g'] as const;
type Nutrient = typeof keys[number];
type Values = Record<Nutrient, number | null>;
const empty = (): Values => Object.fromEntries(keys.map(k => [k, null])) as Values;
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
// 제품 관리 calc_nutrition과 동일한 반올림 및 연산 순서.
const round = (v:number,digits:number) => Math.round(v * 10 ** digits) / 10 ** digits;
const near = (a: number,b: number,tolerance: number) => Math.abs(a-b) <= tolerance;

// V3-F2 team_nutrition.py의 질량 기준 검토를 이식한다. 국가별 최종 표시값은 아니다.
export function review_nutrition(product: MappedProduct) {
  const reasons: string[] = [];
  const differences: string[] = [];
  const total = empty();
  const per100g = empty();
  let weight = 0;
  if (!product.components.length) reasons.push('구성품 없음');
  // 12/4: 같은 이름 구성품은 검토 사유에서 "소스 (1)"처럼 순번으로 구분한다(component_ref.ts).
  const labels = component_refs(product.components);
  for (const [index, c] of product.components.entries()) {
    const name = labels[index].label;
    if (!['g','kg'].includes(c.unit) || c.nutrition?.basis !== '100g') {
      reasons.push(`${name}: 질량 기준 환산 보류`); continue;
    }
    const mass = c.amount * c.quantity * (c.unit === 'kg' ? 1000 : 1);
    if (!valid(mass) || mass === 0) { reasons.push(`${name}: 질량 확인 필요`); continue; }
    weight += mass;
    if (!c.nutrition_source_confirmed) reasons.push(`${name}: 영양자료 확인 필요`);
  }
  const net = product.net_content.confirmed;
  if (!net || typeof net !== 'object' || !('value' in net) || !('unit' in net) || !valid(net.value) || net.value === 0 || !['g','kg'].includes(String(net.unit))) {
    reasons.push('확인된 질량 기준 내용량 필요');
  } else if (!near(weight, net.value * (net.unit === 'kg' ? 1000 : 1), 1e-8)) reasons.push('구성품 합계와 등록 내용량 불일치');
  const ref = product.source.nutrition;
  if (Array.isArray(ref.heldReasons) && ref.heldReasons.length) reasons.push('제품 등록 영양 계산 보류 사유 확인 필요');
  if (!valid(weight) || weight === 0) reasons.push('총 질량 확인 필요');
  if (reasons.length) return { source_signature:JSON.stringify(product.source), total, per100g, weight_g: null, energy_kj_estimate: null, energy_kj_supplied: null, salt_g_reference: null, reasons: [...new Set(reasons)], differences, display_ready: false as const };
  for (const k of keys) {
    let sum = 0;
    let complete = true;
    for (const c of product.components) {
      const value = c.nutrition?.values[k];
      if (!valid(value)) { complete = false; break; }
      sum += value * ((c.amount * c.quantity * (c.unit === 'kg' ? 1000 : 1)) / 100);
    }
    if (!complete || !valid(sum) || !valid(sum * 100 / weight)) continue;
    total[k] = round(sum,2); per100g[k] = round((total[k] / weight) * 100,2);
    for (const [scope,value] of [['total',total[k]],['per100g',per100g[k]]] as const) {
      const supplied = ref[scope] as Record<string,unknown> | null;
      if (!valid(supplied?.[k]) || !near(value, supplied[k], 1e-8)) differences.push(`${scope}.${k}`);
    }
  }
  if (!valid(ref.totalWeightG) || !near(weight,ref.totalWeightG,0.00500001)) differences.push('totalWeightG');
  const energy_kj_estimate = per100g.kcal === null ? null : per100g.kcal * 4.184;
  const salt_g_reference = per100g.sodium_mg === null ? null : per100g.sodium_mg * 0.0025;
  const eu = ref.eu as Record<string,unknown> | null;
  if (energy_kj_estimate !== null && (!valid(eu?.kj) || !near(round(energy_kj_estimate,0),eu.kj,1e-8))) differences.push('eu.kj');
  if (salt_g_reference !== null && (!valid(eu?.salt_g) || !near(round((per100g.sodium_mg! / 1000) * 2.5,2),eu.salt_g,1e-8))) differences.push('eu.salt_g');
  // 12/8(발견 사항 22): 제품 관리가 전달한 kJ(nutrition.eu.kj)가 kcal 기준 재계산(kcal × 4.184, 반올림)과 일치할 때만 FR 영양표 에너지에 kJ를 함께 표시한다. 원자료에 kJ가 없거나 어긋나면(차이 'eu.kj') 값을 만들어 내지 않는다.
  const energy_kj_supplied = valid(eu?.kj) && !differences.includes('eu.kj') ? eu.kj : null;
  return { source_signature:JSON.stringify(product.source), total, per100g, weight_g: weight, energy_kj_estimate, energy_kj_supplied, salt_g_reference, reasons, differences, display_ready: false as const };
}
