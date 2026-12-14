// node --import ./tests/ts_resolve_hook.mjs --test tests/products_labeled_pct_test.mts
import test from 'node:test';
import assert from 'node:assert/strict';
import { to_form, to_rows, parse_ingredients, form_issues, comp_from_library, upgrade_draft_form } from '@/features/products/form';
import { percentage_rows, stored_percentages } from '@/features/products/ingredient_percentages';
import { to_shared } from '@/features/products/share';
import { keep_changed_components } from '@/features/products/component_edit_payload';
import { history_diff } from '@/features/products/history_view';
import { ingredient_quantity } from '@/features/labels/services/ingredient_declarations';
import { validate_product } from '@/features/labels/adapters/product_validator';
import { map_product } from '@/features/labels/adapters/product_mapper';
import * as S from '@/features/products/sample';

function example(text = '쌀(태국)\n소스 [설탕, 소금]') {
  const component = S.sample_components[0];
  return {
    product: S.sample_products[0], exportInfo: null, packaging: [], labelTexts: [],
    components: [{ component, nutrition: S.sample_nutrition[component.id] ?? null, amount: 100, unit: 'g', quantity: 1, sort_order: 1 }],
    ingredients: parse_ingredients(text, component.id, []), statuses: [],
  };
}

test('표시 함량만 입력해 저장하고 재조회하면 제품 이력과 라벨의 상위·하위 원료에 같은 값이 전달된다', () => {
  const d = example(), f = to_form(d), c = f.comps[0];
  const [rice, , sugar] = percentage_rows(d.ingredients);
  c.ingredient_percentages[rice.key] = { label: rice.label, value: '62.5', basis: '완제품 기준' };
  c.ingredient_percentages[sugar.key] = { label: sugar.label, value: '8', basis: '구성품 기준' };
  assert.deepEqual(form_issues(f).filter(x => x.field === 'ingredients'), []);
  const r = keep_changed_components(to_rows(f, d), f, to_form(d));
  assert.equal(r.ingredients.length, 4);
  const saved = { ...d, ingredients: r.ingredients };
  assert.deepEqual(to_form(saved).comps[0].ingredient_percentages, c.ingredient_percentages);
  assert.deepEqual(comp_from_library({ ...d.components[0], ingredients: r.ingredients }).ingredient_percentages, c.ingredient_percentages);
  assert.match(history_diff(d,saved).find(x => x.label === '원재료 표시 함량').now, /62.5%.*8%/);
  const ing = map_product(validate_product(to_shared(saved, { for:'라벨' }))).components[0].ingredients;
  assert.equal(ing[1].children[0].pct_basis, '구성품 기준');
  assert.equal(ing[1].children[0].labeled_pct, 8);
  assert.deepEqual(ingredient_quantity('Rice 62.5%', ing[0]), {});
  assert.deepEqual(ingredient_quantity('Riz 62,5 %', ing[0]), {});
  assert.match(ingredient_quantity('Rice 65%', ing[0]).error, /62.5/);
  const clear = to_form(saved);
  clear.comps[0].ingredient_percentages = {};
  assert.ok(to_rows(clear,saved).ingredients.every(i => i.labeled_pct === null && i.pct_basis === null));
});

test('원료 함량과 기준은 함께 입력하고 0·음수·지수·단위 혼입·100 초과를 거절한다', () => {
  const d = example(), f = to_form(d);
  const [{key,label}] = percentage_rows(d.ingredients);
  for (const [value,basis] of [['','완제품 기준'],['2',''],['2','기타'],['0','구성품 기준'],['-1','구성품 기준'],
    ['1e2','구성품 기준'],['2%','구성품 기준'],['100.01','구성품 기준']]) {
    f.comps[0].ingredient_percentages = { [key]: {label,value,basis} };
    assert.ok(form_issues(f).some(x => x.field === 'ingredients'));
  }
  f.comps[0].ingredient_percentages = { [key]: {label,value:'100',basis:'완제품 기준'} };
  assert.ok(!form_issues(f).some(x => x.field === 'ingredients'));
});

test('원료를 재정렬해도 원산지와 상위 원료가 맞는 값만 유지하고 사라진 줄은 확인을 요구한다', () => {
  const d = example('분말(한국) [설탕]\n분말(태국) [설탕]');
  Object.assign(d.ingredients[1], {labeled_pct:7, pct_basis:'구성품 기준'});
  const f = to_form(d);
  f.comps[0].ingredients='분말(태국) [설탕]\n분말(한국) [설탕]';
  assert.deepEqual(to_rows(f,d).ingredients.map(i => i.labeled_pct), [null,null,null,7]);
  f.comps[0].ingredients='분말(태국) [설탕]\n분말(미국) [설탕]';
  assert.match(form_issues(f).find(x => x.field === 'ingredients').message, /한국.*설탕/);
  assert.ok(to_rows(f,d).ingredients.every(i => i.labeled_pct === null));
});

test('같은 원료 두 줄을 하나로 줄이면 과거 값을 어느 쪽에서도 가져오지 않는다', () => {
  const d=example('소금\n소금');
  Object.assign(d.ingredients[0], {labeled_pct:1, pct_basis:'구성품 기준'});
  Object.assign(d.ingredients[1], {labeled_pct:2, pct_basis:'구성품 기준'});
  const f=to_form(d);
  f.comps[0].ingredients='소금';
  assert.equal(form_issues(f).filter(x=>x.field==='ingredients').length,2);
  assert.equal(to_rows(f,d).ingredients[0].labeled_pct,null);
});

test('이전 임시저장본에 입력란이 없어도 바뀌지 않은 표시 함량은 유지한다', () => {
  const d=example();
  Object.assign(d.ingredients[0], {labeled_pct:48, pct_basis:'완제품 기준'});
  const f=to_form(d);
  delete f.comps[0].ingredient_percentages;
  assert.deepEqual(stored_percentages(to_rows(f,d).ingredients),stored_percentages(d.ingredients));
  assert.deepEqual(upgrade_draft_form(f,to_form(d)).comps[0].ingredient_percentages,stored_percentages(d.ingredients));
});
