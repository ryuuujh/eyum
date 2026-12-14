// 2026-12-13: FR 열량에 주정(에탄올) 몫을 넣는다(EU 1169/2011 부속서 XIV 알코올 29 kJ·7 kcal/g, 제31조 제4항 (b) 원재료 값으로 계산).
// 주정 함량(구성품 기준 %)은 배합비라 서버 환경변수로만 받는다. 시험에는 가상 값(2%)과 가상 제품만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { review_nutrition, parse_alcohol_pct, energy_unknown_ingredients } from '../services/nutrition_review.ts';
import { review_nutrition_label, eu_energy, fr_energy_factors } from '../services/nutrition_label.ts';

const demo = () => map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'))));
// 가상 제품: 떡 100 g(주정 포함) + 소스 10 g, 내용량 110 g. 영양값은 가상.
function sample(spirit = '주정') {
  const p = structuredClone(demo());
  const nut = (v) => ({ basis: '100g', values: { kcal: 200, sodium_mg: 100, carb_g: 40, sugar_g: 1, fat_g: 1, sat_fat_g: 0.2, trans_fat_g: 0, cholesterol_mg: 0, protein_g: 4, fiber_g: 0.5, ...v }, source: '가상' });
  const ing = (name) => ({ name, name_en: null, origin: null, allergens: [], children: [], labeled_pct: null, pct_basis: null, is_additive: false, is_organic: false, additive_function: null, ins_no: null });
  p.components = [
    { name: '가상떡', amount: 100, unit: 'g', quantity: 1, ingredients: [ing('쌀'), ing(spirit)], nutrition: nut({}), nutrition_source_confirmed: true },
    { name: '가상소스', amount: 10, unit: 'g', quantity: 1, ingredients: [ing('설탕')], nutrition: nut({ carb_g: 80, sugar_g: 60, fiber_g: 2 }), nutrition_source_confirmed: true },
  ];
  p.net_content = { ...p.net_content, confirmed: { value: 110, unit: 'g' } };
  p.source = { ...p.source, nutrition: { ...p.source.nutrition, heldReasons: [] } };   // 데모 제품의 보류 사유(다른 구성품 실중량)는 가상 구성품과 무관
  return p;
}
// 제품 관리 대조값(차이·보류 사유)은 이 시험의 대상이 아니라 비운다.
const clean = (r) => ({ ...r, reasons: [], differences: [] });

test('설정 읽기: 주정·에탄올만 · 0 초과 100 이하 · 여러 개는 ;', () => {
  assert.deepEqual(parse_alcohol_pct('주정=2'), { 주정: 2 });
  assert.deepEqual(parse_alcohol_pct(' 주정 = 2 ; 에탄올=1.5 '), { 주정: 2, 에탄올: 1.5 });
  assert.deepEqual(parse_alcohol_pct('맛술=3;주정=0;주정2=101;=1;주정'), {}, '맛술(에탄올 비율 다름)·0·100 초과·이름 없음·값 없음은 무시');
  assert.deepEqual(parse_alcohol_pct(undefined), {});
});

test('함량 설정이 있으면 주정은 보류 목록에서 빠지고, 기준량당 에탄올 g이 나온다', () => {
  const p = sample();
  assert.deepEqual(energy_unknown_ingredients(p), ['주정(주정)'], '설정 없으면 지금처럼 보류');
  const r = review_nutrition(p, { 주정: 2 });
  assert.deepEqual(r.energy_unknown, []);
  // 떡 100 g × 2% = 2 g, 완제품 110 g → 100 g당 1.8182 g
  assert.equal(r.alcohol_g, 1.8182);
  assert.deepEqual(r.alcohol_used, ['가상떡의 주정 2%']);
  assert.equal(review_nutrition(p).alcohol_g, null);
  assert.deepEqual(review_nutrition(sample('맛술'), { 주정: 2 }).energy_unknown, ['맛술(맛술)'], '다른 알코올 원재료는 계속 보류');
});

test('FR 열량 = 부속서 XIV(지방 37·탄수화물 17·단백질 17·식이섬유 8·알코올 29 kJ/g)', () => {
  assert.deepEqual(fr_energy_factors.alcohol_g, [29, 7]);
  assert.deepEqual(eu_energy({ fat_g: 1, carb_g: 0, protein_g: 0, fiber_g: 0, alcohol_g: 2 }), { kj: 37 + 58, kcal: 9 + 14 });
  assert.deepEqual(eu_energy({ fat_g: 1, carb_g: 0, protein_g: 0, fiber_g: 0 }), { kj: 37, kcal: 9 }, '알코올 없으면 0');
  const base = clean(review_nutrition(sample(), { 주정: 2 }));
  const fr = review_nutrition_label({ ...base, basis: '100g' }, 'fr', 'unit');
  const v = base.per100g, carb = v.carb_g - v.fiber_g;
  const kj = 37 * v.fat_g + 17 * carb + 17 * v.protein_g + 8 * v.fiber_g + 29 * 1.8182;
  const kcal = 9 * v.fat_g + 4 * carb + 4 * v.protein_g + 2 * v.fiber_g + 7 * 1.8182;
  assert.equal(fr.rows[0].value, `${Math.round(kj)} kJ / ${Math.round(kcal)} kcal`);
  assert.ok(!fr.reasons.some(x => x.includes('폴리올·알코올')));
  assert.equal(fr.display_ready, true, '근거 있는 열량으로 검토용 표시 없음');
  const held = review_nutrition_label({ ...clean(review_nutrition(sample())), basis: '100g' }, 'fr', 'unit');
  assert.ok(held.reasons.some(x => x.includes('폴리올·알코올')) && held.rows.every(x => x.value === null), '설정 없으면 지금처럼 보류');
});

// 2026-12-13(담당자 결정): SG도 같은 방식 — Codex CXG 2-1985 3.3.1(탄수화물·단백질 4 kcal/17 kJ, 지방 9/37, 알코올 7/29, 식이섬유 계수 없음).
test('SG 열량도 영양성분 + 에탄올로 계산(Codex 3.3.1) · 함량 설정이 없으면 SG도 보류', () => {
  const base = clean(review_nutrition(sample(), { 주정: 2 })), v = base.per100g, carb = v.carb_g - v.fiber_g;
  const sg = review_nutrition_label({ ...base, basis: '100g' }, 'sg', 'unit');
  const kcal = 4 * carb + 4 * v.protein_g + 9 * v.fat_g + 7 * 1.8182, kj = 17 * carb + 17 * v.protein_g + 37 * v.fat_g + 29 * 1.8182;
  assert.equal(sg.rows[0].value, `${Math.round(kcal)} kcal (${Math.round(kj)} kJ)`);
  assert.equal(sg.display_ready, true);
  const held = review_nutrition_label({ ...clean(review_nutrition(sample())), basis: '100g' }, 'sg', 'unit');
  assert.ok(held.reasons.some(x => x.includes('Codex')) && held.rows.every(x => x.value === null));
});
test('화면 연결: 함량은 서버 환경변수에서만 · 저장소 코드에 값 없음', () => {
  const page = readFileSync(new URL('../../../app/labels/page.tsx', import.meta.url), 'utf8');
  const ws = readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(page.includes('alcohol_pct={process.env.LABEL_ALCOHOL_PCT}'));
  assert.ok(ws.includes('review_nutrition(selected,parse_alcohol_pct(alcohol_pct),context?.organic_acid_g,context?.country_answers?.nutrition_evidence)'));
  const local = (process.env.LABEL_ALCOHOL_PCT ?? (() => { try { return (readFileSync(new URL('../../../../.env', import.meta.url), 'utf8').match(/^LABEL_ALCOHOL_PCT="?([^"\n]*)"?/m) ?? [])[1]; } catch { return undefined; } })());
  if (local) for (const [name, pct] of Object.entries(parse_alcohol_pct(local))) {
    const needle = `${name}=${pct}`;
    for (const f of ['../services/nutrition_review.ts', '../services/nutrition_label.ts', '../components/label_workspace.tsx', '../../../app/labels/page.tsx'])
      assert.ok(!readFileSync(new URL(f, import.meta.url), 'utf8').includes(needle), `${f}에 실제 설정값 없음`);
  }
});
