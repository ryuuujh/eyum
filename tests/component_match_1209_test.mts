// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/component_match_1209_test.mts
// 12/9 채채: 영어 라벨 구성품(Rice Cakes)이 한국어 구성품 옆에 따로 생김 → 자동 합치기 (가상 이름만)
import test from 'node:test';
import assert from 'node:assert/strict';
import { match_english_components, merge_english_components, name_match_score } from '@/features/products/component_match';
import type { Change } from '@/features/products/change';

const ko = (names: string[]) => names.map((n) => ({ id: `new~${n}`, name: n }));

test('영어 라벨 구성품을 성적서의 한국어 구성품에 맞춘다 (가상 이름)', () => {
  const got = match_english_components(['Rice Cakes', 'Totteok Powder B', '또떡파우더B', '떡볶이떡-S'], ko(['또떡파우더B', '떡볶이떡-S']));
  assert.deepEqual(got.map((m) => [m.from, m.to.name]).sort(), [['Rice Cakes', '떡볶이떡-S'], ['Totteok Powder B', '또떡파우더B']]);
});

test('기호 글자가 다르면 합치지 않고, 비슷한 후보가 둘이면 자동으로 안 합친다', () => {
  assert.equal(name_match_score('Powder A', '분말소스B'), -Infinity);
  assert.deepEqual(match_english_components(['Powder'], ko(['파우더A', '파우더B'])), []);
  assert.deepEqual(match_english_components(['Soy Sauce'], ko(['또떡파우더B'])), []);
  assert.deepEqual(match_english_components(['Soy Sauce', 'Rice Cake'], ko(['간장', '떡'])).map((m) => [m.from, m.to.name]).sort(), [['Rice Cake', '떡'], ['Soy Sauce', '간장']]);
});

test('합치면 칸 이름이 한국어 구성품으로 바뀌고, 이미 있는 구성품이면 지금 값을 붙인다', () => {
  const c = (key: string, value: string): Change => ({ key, scope: '', label: '양', current: null, value, answer: '', evidence: '' });
  const files = [[c('component:new~Rice Cakes:amount', '150g'), c('component:new~Sauce Mix S:amount', '20g')], [c('component:new~떡볶이떡-S:nutrition.kcal', '200')]];
  const { files: out, merged } = merge_english_components(files, [{ id: 'k1', name: '소스믹스S', current: (f) => (f === 'amount' ? '10 g × 1' : null) }]);
  assert.deepEqual(merged.map((m) => [m.from, m.to]).sort(), [['Rice Cakes', '떡볶이떡-S'], ['Sauce Mix S', '소스믹스S']]);
  assert.deepEqual(out[0].map((x) => [x.key, x.scope, x.current]), [['component:new~떡볶이떡-S:amount', '떡볶이떡-S (새 구성품)', null], ['component:k1:amount', '소스믹스S', '10 g × 1']]);
  assert.equal(merge_english_components(files, [], new Set(['Rice Cakes'])).merged.length, 0);
});

test('사람이 고른 처리를 먼저 따른다: 따로 두기 · 다른 자료 새 구성품에 합치기', async () => {
  const { apply_component_choices } = await import('@/features/products/component_match');
  const c = (key: string): Change => ({ key, scope: '', label: '양', current: null, value: '1', answer: '', evidence: '' });
  const files = [[c('component:new~Rice Cakes:amount'), c('component:new~Mix:amount')], [c('component:new~떡볶이떡-S:nutrition.kcal'), c('component:new~소스믹스:nutrition.kcal')]];
  const apart = apply_component_choices(files, [], { 'Rice Cakes': '' });
  assert.equal(apart.merged.length, 0);
  assert.equal(apart.files[0][0].key, 'component:new~Rice Cakes:amount');
  const manual = apply_component_choices(files, [], { Mix: 'new~소스믹스' });
  assert.deepEqual(manual.merged.map((m) => [m.from, m.to, m.auto]).sort(), [['Mix', '소스믹스', false], ['Rice Cakes', '떡볶이떡-S', true]]);
  assert.equal(manual.files[0][1].key, 'component:new~소스믹스:amount');
});

test('새 등록에서 구성 표 자료가 없으면 성적서의 새 구성품을 다른 제품으로 막지 않는다', async () => {
  const { enforce_product_name, FLAVOR_HOLD } = await import('@/features/products/holds');
  const ch = (key: string, value: string): Change => ({ key, scope: '', label: '', current: null, value, answer: '', evidence: '' });
  const mail = { name: '메일.txt', result: { changes: [ch('product:p:name_ko', '가상떡볶이'), ch('product:p:storage_text', '실온')] }, picked: ['product:p:name_ko', 'product:p:storage_text'], hold: {} };
  const coa = { name: '파우더B_성적서.pdf', result: { changes: [ch('component:new~가상파우더B:nutrition.kcal', '300')] }, picked: ['component:new~가상파우더B:nutrition.kcal'], hold: {} };
  const [, coa_after] = enforce_product_name([mail, coa]);
  assert.notEqual(coa_after.hold['component:new~가상파우더B:nutrition.kcal'], FLAVOR_HOLD);
  // 구성 표가 있으면 그 밖의 새 구성품은 계속 의심한다
  const with_parts = { ...mail, result: { changes: [...mail.result.changes, ch('component:new~가상떡:amount', '100 g × 1')] } };
  const [, coa_blocked] = enforce_product_name([with_parts, coa]);
  assert.equal(coa_blocked.hold['component:new~가상파우더B:nutrition.kcal'], FLAVOR_HOLD);
});
