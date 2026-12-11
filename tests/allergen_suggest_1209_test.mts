// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/allergen_suggest_1209_test.mts
// 12/9 채채: 원재료 이름으로 알레르기 제안 (가상 원료 이름)
import assert from 'node:assert/strict';
import test from 'node:test';
import { suggest_allergens } from '@/features/products/allergen_suggest';

test('이름에 알레르기 원료가 보이면 제안한다', () => {
  assert.deepEqual(suggest_allergens('콩발효추출물'), ['대두']);
  assert.deepEqual(suggest_allergens('토마토분말'), ['토마토']);
  assert.deepEqual(suggest_allergens('양조간장'), ['대두']);
  assert.deepEqual(suggest_allergens('밀가루'), ['밀']);
  assert.deepEqual(suggest_allergens('탈지분유'), ['우유']);
  assert.equal(suggest_allergens('Roasted sesame', ''), null);   // 12/10: 22종 밖이지만 수출국 표시 대상 → 직접 확인
  assert.deepEqual(suggest_allergens('가상소스', 'Soy sauce'), ['대두']);
});

test('알레르기가 아닌 흔한 원료는 제안하지 않는다', () => {
  for (const n of ['설탕', '소금', '양파분말', '마늘가루', '다시마분말', '유기농사탕수수당', '정제수', '쌀가루', '밀감']) assert.deepEqual(suggest_allergens(n), [], n);
});

test('빠졌다는 표시(free·무첨가)가 있으면 제안하지 않는다(null)', () => {
  for (const [n, en] of [['가상소스', 'Wheat Free Sauce'], ['글루텐프리 믹스', ''], ['유당 무첨가 크림', ''], ['무밀 간장', ''], ['가상분말', 'gluten-free flour']]) assert.equal(suggest_allergens(n, en), null, n + en);
  assert.deepEqual(suggest_allergens('탈지분유', 'Milk, nonfat dry'), ['우유']);
  assert.deepEqual(suggest_allergens('프리미엄 밀가루'), ['밀']);
});
