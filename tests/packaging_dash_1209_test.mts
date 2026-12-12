// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/packaging_dash_1209_test.mts
// 12/9 채채: 포장재질 '뚜껑-PP'가 부위 '뚜껑-PP' · 재질 빈 칸으로 들어가던 것 (가상 값)
import assert from 'node:assert/strict';
import test from 'node:test';
import { apply_change } from '@/features/products/apply_changes';
import { to_form } from '@/features/products/form';

const run = (value: string) => {
  const f = to_form(null);
  apply_change(f, { key: `product:${f.id}:packaging`, scope: '제품', label: '포장재질', current: null, value, answer: '' } as never);
  return f.packaging.map((x) => [x.part, x.material]);
};

test('한글 부위 뒤 대시로 이어 쓴 재질은 나눈다', () => {
  assert.deepEqual(run('용기-종이, 뚜껑-PP, 겉 포장–PE'), [['용기', '종이'], ['뚜껑', 'PP'], ['겉 포장', 'PE']]);
});

test('콜론 · 띄어쓰기 형식은 전과 같다', () => {
  assert.deepEqual(run('외포장: 폴리프로필렌(PP), 트레이 PET'), [['외포장', '폴리프로필렌(PP)'], ['트레이', 'PET']]);
});
