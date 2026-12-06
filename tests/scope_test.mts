import assert from 'node:assert/strict';
import { test } from 'node:test';
import { change_tab, scope_changes } from '@/features/products/scope';

test('읽은 값 key → 탭', () => {
  assert.equal(change_tab('product:p1:name_ko'), 'basic');
  assert.equal(change_tab('component:c1:amount'), 'comps');
  assert.equal(change_tab('component:c1:nutrition.energy'), 'nutrition');
  assert.equal(change_tab('component:c1:nutrition_source'), 'nutrition');
  assert.equal(change_tab('product:p1:units_per_ctn'), 'export');
  assert.equal(change_tab('product:p1:gtin'), 'label');
});
test('scope 없으면 전부, 있으면 그 탭만', () => {
  const cs = [{ key: 'product:p:name_ko' }, { key: 'component:c:nutrition.energy' }, { key: 'product:p:units_per_ctn' }];
  assert.equal(scope_changes(cs).length, 3);
  assert.deepEqual(scope_changes(cs, 'nutrition').map((c) => c.key), ['component:c:nutrition.energy']);
});

import { tab_fill_status } from '@/features/products/scope';
test('탭 채움 현황', () => {
  const st = tab_fill_status({ p: { name_en: 'Topokki', net_content_value: '' }, exp: {} }, 'basic');
  assert.ok(st && st.filled.includes('영문 제품명') && st.empty.includes('총 내용량'));
  assert.equal(tab_fill_status({ p: {}, exp: {} }, 'comps'), null);
});
