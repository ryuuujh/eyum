import test from 'node:test';
import assert from 'node:assert/strict';
import { import_value_issue } from '../src/features/products/import_validation.ts';
import { comparable_change_value } from '../src/features/products/holds.ts';
import { same_product_name } from '../src/features/products/extract.ts';
import { find_suspect_words } from '../src/features/products/word_check.ts';
import type { Change } from '../src/features/products/change.ts';

const ctn = (value: string) => ({ key: 'product:p:units_per_ctn', value, label: '입수 · CTN', scope: '' }) as unknown as Change;

test('입수는 개가 아닌 낱개 단위(팩 · 봉 · EA)와 / CTN이 붙어도 숫자로 읽는다 (12/8)', () => {
  for (const v of ['16팩 / CTN', '16팩/CTN', '16개/CTN', '16 EA/CTN', '16입', '16봉/박스', '16']) {
    assert.equal(import_value_issue(ctn(v)), undefined, v);
    assert.equal(comparable_change_value(ctn(v)), '16', v);
  }
  assert.ok(import_value_issue(ctn('16kg')));
  assert.ok(import_value_issue(ctn('열여섯')));
});

test('등록 이름에 규격이 붙어 있으면 규격 없는 같은 이름도 같은 제품 (12/8)', () => {
  assert.equal(same_product_name('컵또떡', '컵또떡 110g'), true);
  assert.equal(same_product_name('컵또떡 110g', '컵또떡'), true);
  assert.equal(same_product_name('컵떡', '컵또떡 110g'), false);
  assert.equal(same_product_name('컵또떡2', '컵또떡'), false);
  assert.equal(same_product_name('또떡', '컵또떡 110g'), false);
});

test('등록 이름 끝 관리용 꼬리(-S · B)가 포장에 없어도 확인할 낱말로 띄우지 않는다 (12/8)', () => {
  const names = ['떡볶이떡-S', '또떡파우더B', '컵또떡', '혜윰'];
  const found = find_suspect_words('떡볶이떡[쌀(미국산)]\n또떡파우더[토마토]\n떡볶기떡 넣고\n컵떡 1컵\n판매원 혜움', { names }).map((w) => w.found);
  assert.deepEqual(found.sort(), ['떡볶기떡', '컵떡', '혜움'].sort());
});
