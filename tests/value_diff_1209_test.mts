// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/value_diff_1209_test.mts
// 12/9 채채: 등록한 값과 자료에서 읽은 부분의 다른 부분 표시 (가상 값)
import assert from 'node:assert/strict';
import test from 'node:test';
import { mark_differences } from '@/features/products/value_diff';

const show = (r: ReturnType<typeof mark_differences>) => [r.value.map((p) => (p.diff ? `[${p.text}]` : p.text)).join(''), r.only_in_evidence.join(' / ')];

test('같은 값이면 표시 없음 (기호 · 띄어쓰기 · 앞 이름표 · 구성품 이름 무시)', () => {
  assert.equal(mark_differences('떡류, 소스류', '식품유형 | 떡류, 소스류').count, 0);
  assert.equal(mark_differences('2026000000001', '가상소스A-2026000000001', ['가상소스A', '품목보고번호']).count, 0);
  assert.equal(mark_differences('1,000 g', '1000g').count, 0);
  assert.equal(mark_differences('설탕 [유기농당(브라질산)]', '설탕(유기농당(브라질산))').count, 0);
});

test('등록한 값 쪽만 칠하고, 자료에만 있는 낱말은 따로 모은다', () => {
  assert.deepEqual(show(mark_differences('용기-PP, 구성품 PE', '포장재질 | 용기-PP, 뚜껑-PP, 구성품: PE')), ['용기-PP, 구성품 PE', '뚜껑-PP']);
  assert.deepEqual(show(mark_differences('250kcal', '열량 268kcal', ['열량 (kcal)'])), ['[250]kcal', '268']);
  assert.deepEqual(show(mark_differences('대두, 밀', '대두')), ['대두, [밀]', '']);
});

test('끝이 잘린 자료(…) 뒤쪽 등록 값은 다르다고 하지 않는다', () => {
  assert.deepEqual(show(mark_differences('쌀가루, 설탕, 소금', '쌀가루, 설탕…')), ['쌀가루, 설탕, 소금', '']);
});

test('자료가 긴 글의 한 문장만 옮겼으면 나머지 등록 값은 칠하지 않는다', () => {
  const v = '끓는 물 500mL에 떡을 넣고 3분 끓입니다. 소스를 넣고 2분 더 끓입니다. 불을 끄고 1분 둡니다.';
  assert.equal(mark_differences(v, '끓는 물 500mL에 떡을 넣고 3분 끓입니다').count, 0);
  assert.deepEqual(show(mark_differences(v, '끓는 물 550mL에 떡을 넣고 3분 끓입니다')), [v.replace('500', '[500]'), '550']);
});
