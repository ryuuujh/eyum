// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/upload_review_1208c_test.mts
// 12/8 채채 3차 피드백: 보관 조건 저장 실패 · 천 단위 쉼표 · 겹치는 자료 · 우편번호 · 영어 구성품 이름 (가상 값만 사용)
import assert from 'node:assert/strict';
import test from 'node:test';
import { import_value_issue } from '@/features/products/import_validation';
import { storage_condition_of } from '@/features/products/form';
import { weight_value } from '@/features/products/packaging_values';
import { comparable_change_value, fill_kind, fill_summary } from '@/features/products/holds';
import { move_new_component, new_component_names } from '@/features/products/component_match';
import { mask_for_ai } from '@/lib/sanitize';
import type { Change } from '@/features/products/change';

const c = (key: string, value: string, current: string | null = null) => ({ key, value, current, label: key, scope: '', answer: '' }) as Change;

test('보관 조건: 자료 문구를 상온 · 냉장 · 냉동으로 바꾸고, 둘 이상이면 못 고름', () => {
  assert.equal(storage_condition_of('실온 보관'), '상온');
  assert.equal(storage_condition_of('냉장(0~10℃)'), '냉장');
  assert.equal(storage_condition_of('Keep frozen'), '냉동');
  assert.equal(storage_condition_of('상온 또는 냉장'), null);
  assert.equal(storage_condition_of('직사광선을 피해'), null);
  assert.ok(import_value_issue(c('product:p:storage_condition', '직사광선을 피해 보관')));
  assert.equal(import_value_issue(c('product:p:storage_condition', '실온 보관')), undefined);
});

test('무게: 천 단위 쉼표와 g · kg 단위를 읽는다', () => {
  assert.equal(weight_value('1,760 g', 'kg'), '1.76');
  assert.equal(weight_value('N.W 1.76kg', 'kg'), '1.76');
  assert.equal(weight_value('3,580g / CTN', 'kg'), '3.58');
  assert.equal(weight_value('180 g', 'g'), '180');
  assert.equal(weight_value('약 2kg 정도', 'kg'), null);
  assert.equal(import_value_issue(c('product:p:ctn_net_kg', '1,760 g')), undefined);
  assert.ok(import_value_issue(c('product:p:ctn_net_kg', '1.7 / 1.8 kg')));
  assert.equal(comparable_change_value(c('product:p:ctn_net_kg', '1,760 g')), comparable_change_value(c('product:p:ctn_net_kg', '1.76 kg')));
});

test('겹치는 자료: 이미 있는 값과 같으면 새로 채움으로 세지 않는다', () => {
  assert.equal(fill_kind(c('product:p:ctn_net_kg', '1,760 g', '1.76')), 'same');
  assert.equal(fill_kind(c('product:p:shelf_life', '12개월', '')), 'new');
  assert.equal(fill_kind(c('product:p:shelf_life', '18개월', '12개월')), 'changed');
  assert.deepEqual(fill_summary([c('a:p:x', '1', '1'), c('a:p:y', '2', null), c('a:p:z', '3', '4')]), { new: 1, same: 1, changed: 1 });
});

test('우편번호 · 건물 호수까지 주소로 가림 (가상 주소)', () => {
  const t = (s: string) => mask_for_ai(s).text;
  assert.equal(t('소재지 (12345) 경기도 가상시 시험구 연습로 10, 시험센터 AB01-1,AB02호'), '소재지 [주소1]');
  assert.equal(t('소재지 (12345) 경기도 가상시 시험구 연습로 10(가상동) AB01-1,AB02호'), '소재지 [주소1]');
  assert.equal(t('주소: 12345 충청북도 가상시 시험구 연습로 12, 3층 301호'), '주소: [주소1]');
  assert.equal(t('(우)12345 서울 가상구 연습로 1'), '[주소1]');
  assert.equal(t('서울 가상구 연습로 1, 1회 제공량 100g 2개'), '[주소1], 1회 제공량 100g 2개');
  assert.equal(t('내용량 12345 g'), '내용량 12345 g');
});

test('새 구성품으로 읽힌 영어 이름을 이미 있는 구성품으로 옮긴다', () => {
  const it = {
    result: { changes: [c('component:new~Rice Cakes:ingredients', 'Rice'), c('component:new~Rice Cakes:amount', '100 g'), c('component:k1:amount', '100 g × 1', '100 g × 1')] },
    picked: ['component:new~Rice Cakes:ingredients', 'component:new~Rice Cakes:amount'], hold: { 'component:new~Rice Cakes:amount': 'x' },
  };
  assert.deepEqual(new_component_names(it.result.changes), ['Rice Cakes']);
  const moved = move_new_component(it, 'Rice Cakes', { id: 'k1', name: '가상떡-S', current: (f) => (f === 'ingredients' ? '쌀' : null) });
  const keys = moved.result!.changes.map((x) => x.key);
  // 이미 한국어로 읽은 양 칸은 그대로 두고, 영어로 읽은 양 칸은 버린다
  assert.deepEqual(keys, ['component:k1:ingredients', 'component:k1:amount']);
  assert.equal(moved.result!.changes[0].scope, '가상떡-S');
  assert.equal(moved.result!.changes[0].current, '쌀');
  assert.deepEqual(moved.picked, ['component:k1:ingredients']);
  assert.deepEqual(moved.hold, {});
  assert.deepEqual(new_component_names(moved.result!.changes), []);
});
