import assert from 'node:assert/strict';
import test from 'node:test';
import { eu_cn_2026, eu_cn_2026_source } from '../src/features/regulations/eu_cn_2026.ts';
import { fr_comp_finding } from '../src/features/regulations/eu_composite.ts';
import { virtual_product } from './screen_sim_helpers.mts';

const product = virtual_product('fr-cn', '시험용 냉장 제품', [
  { id: 'rice', name: '쌀', animal: '없음' },
  { id: 'cheese', name: '치즈', animal: '있음' },
]);

function assess_cn(code: string, scope: 'yes' | 'no') {
  return fr_comp_finding(product, {
    fr_processed_cheese: 'yes', fr_packaging: 'yes', fr_plant: 'yes', fr_character: 'yes',
    fr_temp: 'yes', fr_eu_purpose: 'yes', fr_first_entry: 'yes', fr_clearance: 'yes',
    fr_cn: scope, fr_cn_exists: 'yes',
  }, { fr_cn_code: code, fr_cn_basis: '시험용 TARIC·RITA 조회 근거' });
}

for (const code of ['73999999', '84999999', '85999999', '90999999']) {
  test(`산업설비용 ${code}: 조회 완료·목록 밖을 선택해도 식품 CN 재확인까지 판정 대기`, () => {
    const result = assess_cn(code, 'no');
    assert.equal(result.status, '판정 대기');
    assert.equal(result.units[0].status, '판정 대기');
    assert.equal(result.units[0].certificate, undefined);
    assert.match(result.units[0].cn ?? '', /EU CN 유효성 확인 안 됨/);
    assert.ok(result.needs.includes('fr_cn_code'));
    assert.ok(result.follow_ups.some(({ action }) => action.includes('TARIC·RITA') && action.includes('이 식품에 해당하는 코드')));
  });
}

test('유효한 식품 CN 0406 40 90은 목록 밖일 때 기존 원료 확인 대상으로 남는다', () => {
  const result = assess_cn('0406 40 90', 'no');
  assert.equal(result.status, '해당 없음');
  assert.match(result.units[0].cn ?? '', /2026년 EU CN 유효\(/);
  assert.equal(result.ppao.length, 1);
});

test('유효한 식품 CN 1902 11 00은 목록에 해당하는 비상온 제품이면 COMP 필수다', () => {
  const result = assess_cn('1902 11 00', 'yes');
  assert.equal(result.status, '필수');
  assert.match(result.units[0].cn ?? '', /2026년 EU CN 유효\(/);
  assert.equal(result.units[0].certificate, 'COMP');
});

test('제98·99류를 제외한 2026년 CN 9,791개를 중복 없이 수록한다', () => {
  const codes = Object.entries(eu_cn_2026).flatMap(([heading, suffixes]) =>
    suffixes.split(' ').map((suffix) => heading + suffix));
  assert.equal(codes.length, 9791);
  assert.equal(new Set(codes).size, eu_cn_2026_source.count);
});
