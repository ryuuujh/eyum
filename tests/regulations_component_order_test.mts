// 같은 이름 구성품 번호가 제품 화면 순서를 따르고, 옛 형식 질문 ID를 찾아내는지 확인 (가상 값만 사용)
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_component_order_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product, stale_answer_ids } from '../src/features/regulations/screening.ts';

// 화면 순서: zzz(먼저) → aaa(나중). ID 순으로 매기면 번호가 뒤집힌다.
const parts = [
  { id: 'zzz-1', name: '조랭이떡', amount: 100, unit: 'g', quantity: 1 },
  { id: 'aaa-2', name: '조랭이떡', amount: 100, unit: 'g', quantity: 1 },
  { id: 'mmm-3', name: '양념', amount: 20, unit: 'g', quantity: 1 },
];
const fields = parts.map((part) => ({
  key: `component.${part.id}.animal_ingredient`, scope: 'component', component: part.name, component_id: part.id,
  field: 'animal_ingredient', value: '없음', raw: '없음', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
}));
const product = read_product({ code: 'x', name_ko: '가상 제품', fields, components: parts } as never);

test('같은 이름 구성품 번호는 제품 화면의 구성품 순서를 따른다', () => {
  assert.match(product.parts[0].label, /조랭이떡 1번/);
  assert.match(product.parts[1].label, /조랭이떡 2번/);
  assert.equal(product.parts[0].id, 'zzz-1');
});

test('질문 ID는 구성품 ID 기준이고, 옛 순번 ID 답은 따로 찾는다', () => {
  assert.deepEqual(product.parts.map((part) => part.question_id), ['animal_zzz-1', 'animal_aaa-2', 'animal_mmm-3']);
  assert.deepEqual(stale_answer_ids(product, { 'animal_zzz-1': 'no', animal_0: 'yes', steam: 'yes', 'steam_old': 'yes' } as never).sort(), ['animal_0', 'steam_old']);
});
