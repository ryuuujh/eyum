import test from 'node:test';
import assert from 'node:assert/strict';
import { clean_label_nutrition, label_nutrition_text } from '../src/features/products/form.ts';

test('깨진 표시 영양 저장본은 화면을 죽이지 않고 버린다 (12/8)', () => {
  assert.equal(clean_label_nutrition({ basis: 123, values: 'x' }), null);
  assert.equal(clean_label_nutrition('x'), null);
  assert.equal(clean_label_nutrition([1, 2]), null);
  assert.equal(clean_label_nutrition({ basis: '1컵당', values: null }), null);
  assert.deepEqual(clean_label_nutrition({ basis: 5, values: { kcal: '300', sodium_mg: 'abc', foo: 1 } }), { basis: null, values: { kcal: 300 } });
  assert.deepEqual(clean_label_nutrition({ basis: '1컵(110g)당', values: { kcal: 250, sodium_mg: 410 } }), { basis: '1컵(110g)당', values: { kcal: 250, sodium_mg: 410 } });
  assert.equal(label_nutrition_text({ basis: 123 as unknown as string, values: { kcal: 300 } }), '열량 300 kcal');
  assert.equal(label_nutrition_text({ basis: 'a', values: 'x' as unknown as Record<string, number> }), '');
});
