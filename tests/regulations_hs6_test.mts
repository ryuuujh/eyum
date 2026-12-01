// 규제 탭 2단계: export.hs6 읽기 규칙 시험 (node --test tests/regulations_hs6_test.mts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hs6_state_label, read_hs6, type Hs6Field } from '../src/features/regulations/hs6.ts';

const base: Hs6Field = { key: 'export.hs6', value: '1901.90', raw: '190190', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null };

test('숫자 6자리 · confirmed · usable이면 확인된 코드', () => {
  assert.deepEqual(read_hs6([base]), { kind: 'registered', value: '1901.90', status_label: '확인됨', wait_label: null, confirmed: true, code: '190190' });
});

test('확인 필요 상태면 값은 보여주되 확인된 코드가 아님', () => {
  const r = read_hs6([{ ...base, status: 'needs_check', status_label: '확인 필요', usable: false }]);
  assert.equal(r.kind, 'registered');
  assert.equal(r.kind === 'registered' && r.confirmed, false);
});

test('raw가 6자리 숫자가 아니면 확인된 코드가 아님', () => {
  for (const raw of ['19019', '1901.90', 190190, null]) {
    const r = read_hs6([{ ...base, raw }]);
    assert.equal(r.kind === 'registered' && r.confirmed, false, String(raw));
  }
});

test('usable이 false면 confirmed여도 확인된 코드가 아님', () => {
  const r = read_hs6([{ ...base, usable: false }]);
  assert.equal(r.kind === 'registered' && r.confirmed, false);
});

test('테스트 떡볶이처럼 값이 비어 있으면 미등록과 확인 상태', () => {
  assert.deepEqual(read_hs6([{ ...base, value: null, raw: null, status: 'missing', status_label: '미확인', usable: false }]),
    { kind: 'not_registered', status_label: '미확인', wait_label: null, code: null });
  assert.equal(read_hs6([{ ...base, value: '  ' }]).kind, 'not_registered');
});

test('export.hs6 항목이 없으면 미등록', () => {
  assert.deepEqual(read_hs6([]), { kind: 'not_registered', status_label: null, wait_label: null, code: null });
  assert.deepEqual(read_hs6(undefined), { kind: 'not_registered', status_label: null, wait_label: null, code: null });
});

test('화면용 상태 표시: 미등록 · 미확인', () => {
  assert.equal(hs6_state_label(read_hs6([{ ...base, value: null, raw: null, status: 'missing', status_label: '미확인', usable: false }])), '미등록 · 미확인');
  assert.equal(hs6_state_label(read_hs6(undefined)), '미등록 · 미확인');
  assert.equal(hs6_state_label(read_hs6([{ ...base, status: 'needs_check', status_label: '확인 필요', usable: false }])), '등록 · 확인 필요');
});
