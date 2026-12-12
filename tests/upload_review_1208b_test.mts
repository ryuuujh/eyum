// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/upload_review_1208b_test.mts
// 12/8 채채 2차 피드백: 영문 칸 · 영문 제품명 · 고친 곳 표시 · 원재료 형식
import assert from 'node:assert/strict';
import test from 'node:test';
import { import_value_issue } from '@/features/products/import_validation';
import { same_product_name } from '@/features/products/extract';
import { edited_ranges } from '@/features/products/text_diff';
import { normalize_ingredients_text, parse_ingredients } from '@/features/products/form';
import type { Change } from '@/features/products/change';

const c = (field: string, value: string) => ({ key: `product:p:${field}`, value, label: field, scope: '' }) as unknown as Change;

// 12/11 채채 결정으로 규칙이 바뀜: 주의 문구 · 조리방법은 한국어로도 받는다(라벨 탭이 한국어에서 바로 번역). 영문 제품명만 영문 칸
test('영문 제품명 칸에 한글 문구는 적용 제외, 주의 문구 · 조리방법은 한국어 · 영어 모두 받음', () => {
  assert.ok(import_value_issue(c('name_en', '테스트 떡볶이')));
  assert.equal(import_value_issue(c('caution_en', '직사광선을 피하세요')), undefined);
  assert.equal(import_value_issue(c('cooking_en', '물을 붓고 끓이세요')), undefined);
  assert.equal(import_value_issue(c('cooking_en', 'Add water and boil')), undefined);
  assert.equal(import_value_issue(c('caution_en', 'Keep away from direct sunlight')), undefined);
});

test('영문 제품명은 대문자 · 하이픈 · 띄어쓰기가 달라도 같은 제품', () => {
  assert.equal(same_product_name('CUP-TOTTEOK', 'Cup Totteok'), true);
  assert.equal(same_product_name('cup totteok', 'CUP TOTTEOK'), true);
  assert.equal(same_product_name('CUP-TOTTEOK GF', 'Cup Totteok'), false);
});

test('고친 곳: 바꾼 낱말만, 줄바꿈 모양 차이는 고친 것 아님', () => {
  const pick = (a: string, b: string) => edited_ranges(a, b).map(([x, y]) => b.slice(x, y));
  assert.deepEqual(pick('떡볶기떡 넣고\r\n끓인다', '떡볶이떡 넣고\n끓인다'), ['떡볶이떡']);
  assert.deepEqual(pick('원재료: 쌀, [판독 불가](보이는 글자: 소?)', '원재료: 쌀, 소금'), ['소금']);
  assert.deepEqual(pick('a b c d e', 'a X c d Y e'), ['X', 'Y']);
  assert.deepEqual(pick('같은\r\n글', '같은\n글'), []);
});

test('원재료: 하위 원료는 같은 줄 대괄호로 맞추고, 예전 줄 나눔도 그대로 읽는다', () => {
  const old = '토마토분말(스페인산)\n설탕\n  - 유기농사탕수수당(아르헨티나산)\n양파분말(유기농, 국산)';
  const now = normalize_ingredients_text(old);
  assert.equal(now, '토마토분말(스페인산)\n설탕 [유기농사탕수수당(아르헨티나산)]\n양파분말(유기농, 국산)');
  assert.equal(normalize_ingredients_text(now), now);
  const rows = parse_ingredients('양조간장 / Soy sauce [대두(국산) / Soybean, 밀 / Wheat]', 'c', []);
  assert.deepEqual(rows.map((r) => [r.name, r.origin, r.name_en, Boolean(r.parent_id)]),
    [['양조간장', null, 'Soy sauce', false], ['대두', '국산', 'Soybean', true], ['밀', null, 'Wheat', true]]);
});
