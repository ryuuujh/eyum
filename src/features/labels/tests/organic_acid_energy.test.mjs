import test from 'node:test';
import assert from 'node:assert/strict';
import { review_nutrition } from '../services/nutrition_review.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { review_production } from '../services/label_output.ts';
import { initial_production, with_product_terms, carry_production } from '../services/workspace_state.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { readFileSync } from 'node:fs';

test('유기산은 같은 제품에서 저장·복원되며 원자료가 달라지면 새 확인을 요구한다',()=>{
  const p=map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
  const entered={...initial_production(p,'fr','unit'),batch_id:'demo',export_id:'demo',organic_acid_g:'0.25',organic_acid_source:JSON.stringify(p.source)};
  const saved=review_production(p,'fr','unit',with_product_terms(entered,p));
  assert.equal(saved.input.organic_acid_g,'0.25');
  assert.equal(saved.input.organic_acid_source,undefined);
  const loaded={...saved.input,organic_acid_source:saved.source_signature};
  assert.equal(with_product_terms(carry_production(loaded,'outer'),p).organic_acid_g,'0.25');
  const changed=structuredClone(p);
  changed.source.components[0].amount+=1;
  assert.equal(with_product_terms(loaded,changed).organic_acid_g,undefined);
  assert.equal(review_production(changed,'fr','unit',loaded).input.organic_acid_g,undefined);
  assert.equal(loaded.organic_acid_g,'0.25');
});

const ingredient = (name, props = {}) => ({ name, name_en: null, ins_no: null, children: [], ...props });
// 대조용 영양자료도 일치시켜 다른 보류 조건으로 시험이 통과하지 않게 한다.
function sample(ingredients = [ingredient('구연산')], unit = 'g', quantity = 1) {
  const values = { kcal: 46, carb_g: 10, sugar_g: 0, protein_g: 0, fat_g: 0, fiber_g: 0, sodium_mg: 0,
    sat_fat_g: 0, trans_fat_g: 0, cholesterol_mg: 0 };
  const total = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v * quantity]));
  return {
    components: [{ name: '가상 소스', ingredients, amount: 100, unit, quantity, nutrition_source_confirmed: true,
      nutrition: { basis: unit === 'g' ? '100g' : '100mL', values } }],
    net_content: { confirmed: { value: 100 * quantity, unit } },
    source: { nutrition: { total, per100g: values, totalWeightG: 100 * quantity, heldReasons: [], eu: { salt_g: 0 } } },
  };
}

for (const country of ['fr', 'sg']) {
  test(country + ' 구연산 양이 없으면 임의로 40 kcal를 표시하지 않고 필수 영양표를 보류한다', () => {
    const result = review_nutrition(sample());
    assert.deepEqual(result.differences, []);
    for (const pack of ['unit', 'outer']) {
      const label = review_nutrition_label(result, country, pack);
      assert.equal(label.rows[0].value, null);
      assert.equal(label.display_ready, false);
      assert.ok(label.label_held_reasons.some(s => s.includes('유기산') && s.includes('100g')));
    }
  });

  test(country + ' 완제품 100g 또는 100mL당 유기산 총량을 중복 없이 13 kJ·3 kcal/g로 환산한다', () => {
    for (const unit of ['g', 'mL']) {
      const product = sample([ingredient('소스', { children: [ingredient('젖산'), ingredient('사과산')] })], unit, 3);
      const result = review_nutrition(product, {}, '2.0');
      const label = review_nutrition_label(result, country, 'unit');
      assert.equal(label.rows[0].value, country === 'fr' ? '196 kJ / 46 kcal' : '46 kcal (196 kJ)');
      assert.deepEqual(label.label_held_reasons, []);
      assert.equal(result.organic_acid_g, 2);
      assert.equal(result.organic_acid_sources.length, 2);
      assert.equal(result.basis, unit === 'g' ? '100g' : '100mL');
    }
  });
}

test('하위 원재료의 한영 이름·INS·E 번호를 확인하고 표시 비율을 유기산 함량으로 간주하지 않는다', () => {
  const samples = [
    ingredient('무수구연산', { labeled_pct: 2 }), ingredient('시트르산'), ingredient('구연산일수화물'), ingredient('빙초산'), ingredient('발효식초'),
    ingredient('감미료', { name_en: 'Citric acid monohydrate' }), ingredient('산미료', { ins_no: '330' }),
    ingredient('산미료', { ins_no: 'INS 296' }), ingredient('산미료(E 330)'), ingredient('타타르산'),
  ];
  for (const item of samples) {
    const result = review_nutrition(sample([ingredient('복합', { children: [item] })]));
    assert.equal(result.organic_acid_sources.length, 1, item.name);
    assert.equal(result.organic_acid_g, null);
    assert.equal(review_nutrition_label(result, 'fr', 'unit').rows[0].value, null);
  }
});

test('유기산염·유산균·무기산·유기농·유사 번호에 적용하지 않고 다른 제품의 확인값도 섞지 않는다', () => {
  const product = sample([ingredient('구연산삼나트륨'), ingredient('구연산 칼륨'), ingredient('유산균'), ingredient('젖산칼슘'),
    ingredient('인산'), ingredient('유기농 쌀', { name_en: 'Organic rice' }), ingredient('산미료', { ins_no: '3300' }),
    ingredient('유산균', { name_en: 'Lactic acid bacteria' }), ingredient('유화제', { name_en: 'Citric acid esters' })]);
  const result = review_nutrition(product, {}, 2);
  assert.deepEqual(result.organic_acid_sources, []);
  assert.equal(review_nutrition_label(result, 'fr', 'unit').rows[0].value, '170 kJ / 40 kcal');
});

test('미입력, 음수, 범위 초과, 잘못된 형식은 0과 구분한다', () => {
  for (const value of [null, undefined, '', ' ', -1, '2g', NaN, Infinity, '0x10', 101, false]) {
    const result = review_nutrition(sample(), {}, value);
    assert.equal(result.organic_acid_g, null);
    assert.equal(review_nutrition_label(result, 'fr', 'unit').rows[0].value, null);
  }
  for (const value of [0, '0']) {
    const result = review_nutrition(sample(), {}, value);
    assert.equal(result.organic_acid_g, 0);
    assert.equal(review_nutrition_label(result, 'fr', 'unit').rows[0].value, '170 kJ / 40 kcal');
  }
});

test('유기산 양이 확인되어도 다른 보류 사유를 해제하지 않는다', () => {
  const p = sample([ingredient('구연산'), ingredient('주정')]);
  assert.equal(review_nutrition_label(review_nutrition(p, {}, 2), 'sg', 'unit').rows[0].value, null);
  assert.equal(review_nutrition_label(review_nutrition(p, { 주정: 1 }, 2), 'sg', 'unit').rows[0].value, '53 kcal (225 kJ)');
  p.components[0].nutrition_source_confirmed = false;
  const review = review_nutrition(p, { 주정: 1 }, 2);
  assert.ok(review.organic_acid_sources.length);
  assert.equal(review_nutrition_label(review, 'sg', 'unit').rows[0].value, null);
});
