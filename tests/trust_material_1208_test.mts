// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/trust_material_1208_test.mts
// 12/8 채채: 다른 제품 자료로 막힌 파일을 담당자가 '이 제품 자료가 맞아요'로 풀면 값을 보여 주고, 값이 다르면 사람이 고르게 한다
import assert from 'node:assert/strict';
import test from 'node:test';
import { extract_from_text } from '@/features/products/extract';
import { enforce_product_name, CONFLICT_HOLD, NAME_HOLD, TRUST_HOLD } from '@/features/products/holds';
import type { ProductDetail } from '@/features/products/data';
import type { Change } from '@/features/products/change';
import * as sample from '@/features/products/sample';

function fixture(): ProductDetail {
  const product = { ...sample.sample_products[0], name_ko: '가상 떡볶이', name_en: '' };
  return {
    product, ingredients: [], exportInfo: null, packaging: [], labelTexts: [], statuses: [],
    components: sample.sample_components.map((component) => ({ component, nutrition: null, amount: 100, unit: 'g', quantity: 1, sort_order: 1 })),
  };
}

test('이름이 다른 자료는 이름 검사로 제외되고, 담당자가 풀면 값이 나온다', async () => {
  const text = '제품명: 가상 떡볶이 GF\n보관 방법: 직사광선을 피해 서늘한 곳에 보관\n소비기한: 12개월';
  const out = await extract_from_text(text, fixture(), [], {}, '가상 GF 메모.txt');
  assert.equal(out.changes.length, 0);
  assert.equal('excluded_kind' in out ? out.excluded_kind : undefined, 'product');
  const trusted = await extract_from_text(text, fixture(), [], {}, '가상 GF 메모.txt', undefined, false, true);
  assert.equal('excluded_reason' in trusted ? trusted.excluded_reason : undefined, undefined);
  assert.ok(trusted.changes.length > 0);
  assert.ok(trusted.warnings.some((w) => w.includes('담당자가 이 제품 자료로 확인함')));
});

test('영양 기준 · 시료 번호처럼 이름이 아닌 이유의 제외는 풀 수 없는 종류로 표시한다', async () => {
  const report = '영양성분 분석 결과\n100g당\n시료번호: A\n열량 280 kcal\n시료번호: B\n나트륨 400 mg';
  const out = await extract_from_text(report, fixture(), [], {}, '', undefined, false, true);
  assert.deepEqual(out.changes, []);
  assert.equal('excluded_kind' in out ? out.excluded_kind : undefined, undefined);
});

const ch = (key: string, value: string) => ({ key, value, label: key, scope: '' }) as unknown as Change;

test('푼 파일은 제품명으로 다시 막지 않고, 다른 파일과 값이 다른 칸은 충돌, 나머지는 사람이 고르게 둔다', () => {
  const a = { name: 'a', result: { changes: [ch('product:p:name_ko', '가상 떡볶이'), ch('product:p:date_period', '12개월')] }, picked: ['product:p:name_ko', 'product:p:date_period'], hold: {} as Record<string, string> };
  const b0 = { name: 'b', result: { changes: [ch('product:p:name_ko', '가상 떡볶이 GF'), ch('product:p:date_period', '9개월'), ch('product:p:storage_text', '서늘한 곳')] }, picked: [] as string[], hold: {} as Record<string, string> };
  const [, blocked] = enforce_product_name([a, b0]);
  assert.equal(blocked.hold['product:p:date_period'], NAME_HOLD);
  const [, b] = enforce_product_name([a, { ...blocked, trusted: true }]);
  assert.equal(b.hold['product:p:date_period'], CONFLICT_HOLD);   // 12개월 ↔ 9개월: 사람이 고름
  assert.equal(b.hold['product:p:name_ko'], TRUST_HOLD);
  assert.equal(b.picked.includes('product:p:name_ko'), false);    // 제품명은 바꾸지 않음
  assert.equal(b.picked.includes('product:p:storage_text'), false);  // 이 파일에만 있는 값도 미리 체크하지 않고
  assert.equal(b.hold['product:p:storage_text'], TRUST_HOLD);         // 지금 값 · 새 값을 보고 사람이 고름
  const [, again] = enforce_product_name([a, b]);
  assert.equal(again.hold['product:p:storage_text'], TRUST_HOLD);     // 다시 계산해도 유지
});

import { copy_form, next_statuses } from '@/features/products/form';

test('복사해서 새로 등록: 제품마다 다른 칸은 비우고, 복사한 칸은 확인 필요로 저장, 구성품은 같은 구성품 (12/8)', () => {
  const d = fixture();
  d.product = { ...d.product, name_en: 'Virtual Tteok', gtin: '8800000000000', net_content_value: 110, storage_condition: '상온', hs6: undefined } as typeof d.product;
  d.exportInfo = { product_id: d.product.id, hs6: '190230', units_per_ctn: 16, ctn_gross_kg: 3.58 } as unknown as ProductDetail['exportInfo'];
  const f = copy_form(d, 'new-id');
  assert.equal(f.isNew, true);
  assert.equal(f.id, 'new-id');
  assert.equal(f.code, '');
  for (const k of ['name_ko', 'name_en', 'gtin', 'net_content_value'] as const) assert.equal(f.p[k], '', k);
  assert.equal(f.p.storage_condition, '상온');
  assert.equal(f.exp.hs6, '190230');
  assert.equal(f.exp.units_per_ctn, '');
  assert.equal(f.exp.ctn_gross_kg, '');
  assert.deepEqual(f.comps.map((c) => c.id), d.components.map((c) => c.component.id));
  assert.ok(f.comps.every((c) => !c.isNew));
  f.p.name_ko = '가상 떡볶이 GF'; f.p.name_en = 'Virtual Tteok GF';
  const rows = next_statuses(f, null);
  const of = (key: string) => rows.find((r) => r.entity_type === 'product' && r.entity_id === 'new-id' && r.field_key === key);
  assert.equal(of('storage_condition')?.status, 'needs_check');
  assert.equal(of('hs6')?.status, 'needs_check');
  assert.equal(of('name_en')?.status, 'confirmed');   // 사람이 새로 적은 영문명
});
