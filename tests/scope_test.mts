import assert from 'node:assert/strict';
import { test } from 'node:test';
import { change_tab, guess_kind, scope_changes } from '@/features/products/scope';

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
  assert.deepEqual(scope_changes(cs, ['nutrition']).map((c) => c.key), ['component:c:nutrition.energy']);
});

import { tab_fill_status, kind_fill_status, KIND_TABS } from '@/features/products/scope';
test('탭 채움 현황', () => {
  const st = tab_fill_status({ p: { name_en: 'Topokki', net_content_value: '' }, exp: {} }, 'basic');
  assert.ok(st && st.filled.includes('영문 제품명') && st.empty.includes('총 내용량'));
  assert.equal(tab_fill_status({ p: {}, exp: {} }, 'comps'), null);
});
test('자료 종류별 범위', () => {
  const cs = [{ key: 'product:p:name_ko' }, { key: 'component:c:nutrition.energy' }, { key: 'product:p:units_per_ctn' }, { key: 'product:p:gtin' }];
  // 전개도는 영양성분 · 수출 칸을 읽지 않는다
  assert.deepEqual(scope_changes(cs, KIND_TABS.design).map((c) => c.key), ['product:p:name_ko', 'product:p:gtin']);
  assert.deepEqual(scope_changes(cs, KIND_TABS.coa).map((c) => c.key), ['component:c:nutrition.energy']);
  assert.equal(scope_changes(cs, KIND_TABS.etc).length, 4);
  assert.equal(kind_fill_status({ p: {}, exp: {} }, 'coa'), null);
  const st = kind_fill_status({ p: { gtin: '8801' }, exp: {} }, 'design');
  assert.ok(st && st.filled.includes('바코드'));
});

test('파일 이름으로 종류 짐작', () => {
  assert.equal(guess_kind('컵또떡_전개도.png'), 'design');
  assert.equal(guess_kind('혜윰(26.07.09)(영양성분 성적서).pdf'), 'coa');
  assert.equal(guess_kind('LABEL_HYEYUM ENG 10.14.docx'), 'design');
  assert.equal(guess_kind('회신 12.7.eml'), 'mail');
  assert.equal(guess_kind('11월25일 포장 사양.txt'), 'pack');
  assert.equal(guess_kind('792856-Sert-1.pdf'), null);
});
