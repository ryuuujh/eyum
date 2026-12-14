import type { MappedProduct } from '../adapters/product_api';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { component_refs } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { nutrition_reference, type NutritionEvidence, type ReferenceRow } from './nutrition_reference.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { composition_errors } from './nutrition_integrity.ts';

const keys = ['kcal','sodium_mg','carb_g','sugar_g','fat_g','sat_fat_g','trans_fat_g','cholesterol_mg','protein_g','fiber_g'] as const;
type Nutrient = typeof keys[number];
type Values = Record<Nutrient, number | null>;
const empty = (): Values => Object.fromEntries(keys.map(k => [k, null])) as Values;
const valid = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
// 제품 관리 calc_nutrition과 동일한 반올림 및 연산 순서.
const round = (v:number,digits:number) => Math.round(v * 10 ** digits) / 10 ** digits;
const near = (a: number,b: number,tolerance: number) => Math.abs(a-b) <= tolerance;

// V3-F2 team_nutrition.py의 질량 기준 검토를 이식한다. 국가별 최종 표시값은 아니다.
// 12/9(발견 사항 51): 질량(g·kg, 영양 기준 100g)과 부피(mL·L, 영양 기준 100mL)를 구분한다. 구성품이 모두 부피 기준이고 내용량도 부피(예: 0.5 L)이면 100 mL당으로 계산한다.
// 밀도 정보가 없으므로 mL와 g을 서로 환산하지 않는다 — 질량·부피가 섞이거나 단위와 영양 기준이 다르면 어느 쪽도 계산하지 않고 정확한 보류 사유를 남긴다. 확인되지 않은 값은 0으로 바꾸지 않는다.
type Kind = 'mass' | 'volume' | 'mismatch' | 'none';
const kind_of = (c: MappedProduct['components'][number]): Kind => {
  if (!c.nutrition) return 'none';
  if (['g','kg'].includes(c.unit) && c.nutrition.basis === '100g') return 'mass';
  if (['mL','L'].includes(c.unit) && c.nutrition.basis === '100mL') return 'volume';
  return 'mismatch';
};
const to_base = (c: MappedProduct['components'][number]) => c.amount * c.quantity * (c.unit === 'kg' || c.unit === 'L' ? 1000 : 1);   // g 또는 mL
// 2026-12-10(최유진): EU 에너지는 부속서 XIV 환산계수(지방 37·탄수화물 17·단백질 17·식이섬유 8·폴리올 10·알코올 29·유기산 13 kJ/g)로 계산한다.
// 제품 관리 영양자료에 없는 폴리올·알코올·유기산은 원재료에서 확인하고, 양을 모르면 라벨 열량을 보류한다.
const energy_unknown_terms = ['말티톨','소르비톨','솔비톨','자일리톨','에리스리톨','이소말트','락티톨','만니톨','폴리글리시톨','주정','에탄올','알코올','청주','소주','맛술','미림','와인','맥주','maltitol','sorbitol','xylitol','erythritol','isomalt','lactitol','mannitol','polyglycitol','ethanol','alcohol','mirin','wine','beer','sake'];
// 2026-12-13(담당자 확인): 주정(에틸알코올) 원재료의 구성품 기준 함량(%)이 있으면 그 양을 에탄올로 보고 EU 열량에 넣는다(부속서 XIV 알코올 29 kJ·7 kcal/g,
// 제31조 제4항 (b) 원재료 값으로 계산). 함량은 배합비라 공개 저장소·팀 DB에 두지 않고 서버 환경변수 LABEL_ALCOHOL_PCT("원재료명=구성품 기준 %", 여러 개는 ;)에서 받는다.
// 주정 전체를 에탄올로 계산한다(식용 주정은 에탄올 95% 안팎 · 제조 중 날아가는 양은 빼지 않음 → 에탄올 열량의 상한값). 청주·맛술·와인처럼 에탄올 비율이 다른 원재료는 계속 보류한다.
export type AlcoholPct = Record<string, number>;
const spirit_terms = ['주정', '에탄올', 'ethanol'];
export function parse_alcohol_pct(raw: string | undefined | null): AlcoholPct {
  const out: AlcoholPct = {};
  for (const part of (raw ?? '').split(';')) {
    const at = part.lastIndexOf('=');
    if (at < 1) continue;
    const name = part.slice(0, at).trim(), pct = Number(part.slice(at + 1).trim());
    if (name && spirit_terms.some(t => name.toLowerCase().includes(t)) && Number.isFinite(pct) && pct > 0 && pct <= 100) out[name] = pct;
  }
  return out;
}
type FoundIngredient = { component: number; name: string; hit: string };
const find_energy_terms = (product: MappedProduct): FoundIngredient[] => {
  const out: FoundIngredient[] = [];
  product.components.forEach((c, component) => {
    const walk = (items: MappedProduct['components'][number]['ingredients']) => items.forEach(i => { const name = `${i.name} ${i.name_en ?? ''}`.toLowerCase(); const hit = energy_unknown_terms.find(t => name.includes(t)); if (hit) out.push({ component, name: i.name.trim(), hit }); walk(i.children); });
    walk(c.ingredients);
  });
  return out;
};
// 함량 설정이 있는 주정·에탄올 원재료는 "양을 아는" 것으로 보고 목록에서 뺀다.
export function energy_unknown_ingredients(product: MappedProduct, alcohol: AlcoholPct = {}): string[] {
  return [...new Set(find_energy_terms(product).filter(f => !Object.hasOwn(alcohol, f.name)).map(f => `${f.name}(${f.hit})`))];
}
// 구성품 질량 × 함량%를 모두 더한 에탄올 g(같은 구성품 안 같은 원재료는 한 번만). 질량 기준 제품만.
function alcohol_total_g(product: MappedProduct, alcohol: AlcoholPct): { grams: number; used: string[] } {
  const seen = new Set<string>(), used: string[] = [];
  let grams = 0;
  for (const f of find_energy_terms(product)) {
    const key = `${f.component}:${f.name}`;
    if (!Object.hasOwn(alcohol, f.name) || seen.has(key)) continue;
    const pct = alcohol[f.name];
    seen.add(key);
    const c = product.components[f.component];
    grams += to_base(c) * pct / 100;
    used.push(`${c.name.trim()}의 ${f.name} ${pct}%`);
  }
  return { grams, used };
}
// 유기산을 직접 기재한 경우와 식초류를 확인 대상으로 둔다. 염(구연산나트륨 등)과 유산균은 구별한다.
// 원료 배합비, 원료의 표시용 %, INS 번호로 완제품에 남은 유기산 양을 추정하지 않는다.
const acid_name_ko = /(?:유기산|구연산|시트르산|젖산|유산|사과산|말산|주석산|타르타르산|타타르산|푸마르산|아디프산|글루콘산|초산|아세트산|호박산|숙신산|식초)(?:무수물?|일?수화물|분말)?(?![가-힣]|\s*(?:나트륨|칼륨|칼슘|마그네슘|철|염|균))/;
const acid_name_en = /\b(?:(?:organic|citric|lactic|malic|tartaric|fumaric|adipic|gluconic|acetic|succinic)[ -]+acids?(?![ -]+(?:bacteria|salts?|esters?))|vinegar)\b/i;
const acid_number = /\b(?:INS|E)\s*[-:]?\s*(?:260|270|296|297|330|334|355|363|574)\b/i;
function organic_acid_sources(product: MappedProduct): string[] {
  const names = new Set<string>();
  const walk = (ingredients: MappedProduct['components'][number]['ingredients']) => {
    for (const i of ingredients) {
      const text = `${i.name} / ${i.name_en ?? ''} / INS ${i.ins_no ?? ''}`.normalize('NFKC');
      if (acid_name_ko.test(text) || acid_name_en.test(text) || acid_number.test(text)) names.add(i.name.trim());
      walk(i.children);
    }
  };
  for (const c of product.components) walk(c.ingredients);
  return [...names];
}

// 담당자가 확인한 완제품 기준량당 유기산 총 g. 부피는 밀도 없이 질량으로 바꾸지 않는다.
function acid_per_100(raw: string | number | null | undefined, basis: '100g' | '100mL' | 'mixed'): number | null {
  const n = typeof raw === 'string' && /^(?:\d+|\d*\.\d+)$/.test(raw.trim()) ? Number(raw) : raw;
  if (!valid(n) || basis === 'mixed' || (basis === '100g' && n > 100) || !Number.isFinite(n * 13)) return null;
  return n;
}

export function review_nutrition(product: MappedProduct, alcohol: AlcoholPct = {}, organic_acid_g?: string | number | null, evidence?:NutritionEvidence) {
  const reasons: string[] = [];
  const differences: string[] = [];
  const total = empty();
  const per100g = empty();      // 이름은 그대로(기존 호출자) — 값은 "기준량(100g 또는 100mL)당"
  // 강조 문구 한도에는 합계·표시 반올림 전의 값을 사용한다.
  const unrounded = empty();
  let weight = 0;
  if (!product.components.length) reasons.push('구성품 없음');
  // 12/4: 같은 이름 구성품은 검토 사유에서 "소스 (1)"처럼 순번으로 구분한다(component_ref.ts).
  const labels = component_refs(product.components);
  const kinds = product.components.map(kind_of);
  const mass = kinds.length > 0 && kinds.every(k => k === 'mass'), volume = kinds.length > 0 && kinds.every(k => k === 'volume');
  const basis: '100g' | '100mL' | 'mixed' = volume ? '100mL' : mass ? '100g' : kinds.some(k => k === 'volume') && !kinds.some(k => k === 'mass') ? '100mL' : kinds.some(k => k === 'mass') && kinds.some(k => k === 'volume') ? 'mixed' : '100g';
  const sources = organic_acid_sources(product);
  const acid = { organic_acid_sources: sources, organic_acid_g: sources.length ? acid_per_100(organic_acid_g, basis) : null };
  const unit_label = volume ? '부피' : '질량';
  for (const [index, c] of product.components.entries()) {
    const name = labels[index].label, k = kinds[index];
    if (k === 'none') { reasons.push(`${name}: 영양자료 없음 · ${unit_label} 기준 환산 보류`); continue; }
    if (k === 'mismatch') { reasons.push(`${name}: 단위(${c.unit})와 영양 기준(${c.nutrition?.basis})이 달라 환산하지 않음(밀도 정보 없이 mL와 g을 바꾸지 않음)`); continue; }
    if (mass !== true && volume !== true) { reasons.push(`${name}: 질량 기준(100g)과 부피 기준(100mL) 구성품이 섞여 있어 환산하지 않음(밀도 정보 없음)`); continue; }
    const mass_of = to_base(c);
    if (!valid(mass_of) || mass_of === 0) { reasons.push(`${name}: ${unit_label} 확인 필요`); continue; }
    weight += mass_of;
    if (!c.nutrition_source_confirmed) reasons.push(`${name}: 영양자료 확인 필요`);
  }
  const net = product.net_content.confirmed;
  const net_units = volume ? ['mL','L'] : ['g','kg'], net_scale = (u: string) => (u === 'kg' || u === 'L' ? 1000 : 1);
  if (!net || typeof net !== 'object' || !('value' in net) || !('unit' in net) || !valid(net.value) || net.value === 0 || !net_units.includes(String(net.unit))) {
    reasons.push(volume || basis === '100mL' ? '확인된 부피 기준 내용량 필요(완제품 내용량 단위가 mL·L가 아님)' : '확인된 질량 기준 내용량 필요');
  } else if (!near(weight, net.value * net_scale(String(net.unit)), 1e-8)) reasons.push('구성품 합계와 등록 내용량 불일치');
  const ref = product.source.nutrition;
  // 부피 기준 제품은 제품 관리가 "실중량이 없어 100g당 계산 보류"를 항상 남기므로(밀도 없이 환산하지 않음) 그 사유는 보류 사유로 보지 않는다. 그 밖의 보류 사유는 그대로 확인 필요.
  const held = Array.isArray(ref.heldReasons) ? (ref.heldReasons as string[]).filter(r => !(volume && /실중량이 없어 100g당 계산 보류/.test(r))) : [];
  if (held.length) reasons.push('제품 등록 영양 계산 보류 사유 확인 필요');
  if (!valid(weight) || weight === 0) reasons.push(volume ? '총 부피 확인 필요' : '총 질량 확인 필요');
  if (reasons.length) return { source_signature:JSON.stringify(product.source), total, per100g, unrounded, basis, ...acid, weight_g: null, volume_ml: null, energy_kj_estimate: null, energy_kj_supplied: null, salt_g_reference: null, alcohol_g: null, alcohol_used: [] as string[], energy_unknown: energy_unknown_ingredients(product, alcohol), reasons: [...new Set(reasons)], differences, display_ready: false as const,
    reference_errors:[] as string[], reference_rounding:[] as string[], reference_rows:[] as ReferenceRow[], serving_size:null, legacy_per_serving:null };
  for (const k of keys) {
    let sum = 0;
    let complete = true;
    for (const c of product.components) {
      const value = c.nutrition?.values[k];
      if (!valid(value)) { complete = false; break; }
      sum += value * (to_base(c) / 100);
    }
    if (!complete || !valid(sum) || !valid(sum * 100 / weight)) continue;
    // 영양표·강조 판정은 반올림 전 값을 사용한다. 아래 total과 per100g은 제품 관리 합계 대조용이다.
    unrounded[k] = sum * 100 / weight;
    total[k] = round(sum,2); per100g[k] = round((total[k] / weight) * 100,2);
    // 제품 관리가 전달한 합계와 대조한다. 100g당 값(per100g)은 제품 관리가 실중량이 있을 때만 계산하므로 부피 기준에서는 합계만 대조한다.
    for (const [scope,value] of (volume ? [['total',total[k]]] : [['total',total[k]],['per100g',per100g[k]]]) as readonly (readonly ['total' | 'per100g', number])[]) {
      const supplied = ref[scope] as Record<string,unknown> | null;
      if (!valid(supplied?.[k]) || !near(value, supplied[k], 1e-8)) differences.push(`${scope}.${k}`);
    }
  }
  if (!volume && (!valid(ref.totalWeightG) || !near(weight,ref.totalWeightG,0.00500001))) differences.push('totalWeightG');
  const energy_kj_estimate = per100g.kcal === null ? null : per100g.kcal * 4.184;
  const salt_g_reference = unrounded.sodium_mg === null ? null : unrounded.sodium_mg * 0.0025;
  const eu = ref.eu as Record<string,unknown> | null;
  // 2026-12-10(최유진): EU 열량은 nutrition_label이 부속서 XIV 환산계수로 직접 계산한다. 제품 관리 eu.kj(kcal×4.184)는 라벨에 쓰지 않으므로 대조하지 않는다.
  if (!volume && per100g.sodium_mg !== null && (!valid(eu?.salt_g) || !near(round((per100g.sodium_mg / 1000) * 2.5,2),eu.salt_g,1e-8))) differences.push('eu.salt_g');
  const energy_kj_supplied = !volume && valid(eu?.kj) ? eu.kj : null;   // 참고값(라벨에 쓰지 않음)
  // 에탄올(기준량당 g). 부피 기준 제품은 밀도 없이 g으로 바꾸지 않으므로 계산하지 않고 원재료를 계속 보류 목록에 둔다.
  const alcohol_on = volume ? {} : alcohol, spirit = alcohol_total_g(product, alcohol_on);
  const alcohol_g = spirit.used.length ? round((spirit.grams / weight) * 100, 4) : null;
  const reference=nutrition_reference(product.source,total,unrounded,weight,volume?'mL':'g',evidence);
  for(const [i,c] of product.components.entries()){
    if(c.nutrition)for(const error of composition_errors(c.nutrition.values,mass))
      reference.reference_errors.push(labels[i].label+' · '+error);
  }
  reasons.push(...reference.reference_errors);
  return { source_signature:JSON.stringify(product.source), total, per100g, unrounded, basis, ...acid, ...reference, weight_g: volume ? null : weight, volume_ml: volume ? weight : null, energy_kj_estimate, energy_kj_supplied, salt_g_reference, alcohol_g, alcohol_used: spirit.used, energy_unknown: energy_unknown_ingredients(product, alcohol_on), reasons, differences, display_ready: false as const };
}
