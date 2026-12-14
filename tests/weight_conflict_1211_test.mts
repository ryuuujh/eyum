// 12/11 외부 검토: 또떡GF 220g × 24개인데 제품 관리 박스 값이 컵또떡(110g × 16) 값 그대로 → 앞뒤가 안 맞는 값을 잡는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { product_weight_conflicts } from '@/features/export_documents/calc';

const cup = { net_content: 110, net_unit: 'g', units_per_ctn: 16, ctn_net_kg: 1.76, ctn_gross_kg: 3.58, unit_gross_g: 180 };
const gf = { ...cup, net_content: 220, units_per_ctn: 24 };   // 지금 DB 값 (읽기 전용으로 확인)

test('컵또떡 값은 앞뒤가 맞아 걸리지 않음', () => {
  assert.deepEqual(product_weight_conflicts(cup as never), []);
});

test('또떡GF: 순중량·개당 총중량·박스 총중량이 모두 걸림, 저장을 막는 것은 순중량 부족과 물리적으로 불가능한 두 가지', () => {
  const all = product_weight_conflicts(gf as never);
  assert.equal(all.length, 3);
  assert.match(all[0], /박스 순중량 1\.76kg ≠ 입수 24 × 내용량 220g = 5\.28kg/);
  assert.match(all[1], /개당 총중량 180g < 내용량 220g/);
  assert.match(all[2], /180g × 입수 24 = 4\.32kg > 박스 총중량 3\.58kg/);
  // 순중량이 입수 × 내용량보다 적은 것도 저장을 막음 (12/11 검토: 다른 제품 값을 복사한 경우)
  assert.equal(product_weight_conflicts(gf as never, true).length, 3);
  assert.equal(product_weight_conflicts({ ...gf, ctn_net_kg: 6 } as never, true).length, 2);   // 많은 쪽은 안내만
});

test('ml 단위는 순중량 비교를 건너뜀, 5% 안 차이는 통과', () => {
  assert.deepEqual(product_weight_conflicts({ ...cup, net_unit: 'ml', ctn_net_kg: 3 } as never), []);
  assert.deepEqual(product_weight_conflicts({ ...cup, ctn_net_kg: 1.8 } as never), []);
});
