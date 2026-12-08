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

// 12/8 PR #42 3차 리뷰
test('mg/kg · 미만 · 1회 제공량 기준 값은 100g당 확정 수치로 넣지 않는다', async () => {
  const { nutrient_value, nutrient_block_reason, apply_all } = await import('../src/features/products/apply_changes.ts');
  const { parse_label_nutrition, new_comp } = await import('../src/features/products/form.ts');
  for (const v of ['350 mg/kg', '나트륨(mg/kg) 350', '350 ppm', '3.5 g/kg', '350 mg/L', '5 mg 미만', '<5 mg']) assert.equal(nutrient_value('sodium_mg', v), '', v);
  assert.equal(nutrient_value('sodium_mg', '350 mg/100g'), '350');
  assert.equal(nutrient_value('sodium_mg', '나트륨(mg/100g) 173.21'), '173.21');
  assert.equal(parse_label_nutrition('100g당 나트륨 350 mg/kg').values.sodium_mg, '');
  const label = parse_label_nutrition('1회 제공량(30g)당 나트륨 5mg 미만, 열량 120 kcal');
  assert.equal(label.values.sodium_mg, '');
  assert.equal(label.values.kcal, '120');
  // 근거 글에 조건 · 다른 기준이 있으면 값이 숫자만이어도 막는다
  assert.match(nutrient_block_reason('sodium_mg', '5', '나트륨 5 mg 미만') ?? '', /미만/);
  assert.match(nutrient_block_reason('sodium_mg', '350 mg', '1회 제공량당 나트륨 350 mg') ?? '', /1회 제공량/);
  assert.match(nutrient_block_reason('sodium_mg', '350', '25g당 나트륨 350 mg') ?? '', /1회 제공량/);
  assert.match(nutrient_block_reason('sodium_mg', '350 mg', '나트륨 350 mg/kg') ?? '', /kg/);
  // 같은 줄의 다른 항목에 붙은 '미만'은 이 항목을 막지 않는다
  assert.equal(nutrient_block_reason('sodium_mg', '350 mg', '100g당 나트륨 350 mg, 트랜스지방 0.5 g 미만'), undefined);
  assert.match(nutrient_block_reason('trans_fat_g', '0.5', '100g당 나트륨 350 mg, 트랜스지방 0.5 g 미만') ?? '', /미만/);
  const comp = new_comp();
  comp.name = '가상 소스'; comp.amount = '20';
  const form = { comps: [comp], answers: {} } as never;
  const change = (value: string, evidence: string) => ({ key: `component:${comp.id}:nutrition.sodium_mg`, scope: '', label: '', current: null, value, answer: '', evidence, material_nutrition_bases: ['g'] as ['g'] });
  for (const [v, e] of [['350 mg/kg', '나트륨 350 mg/kg'], ['350 mg', '1회 제공량당 나트륨 350 mg'], ['5', '나트륨 5 mg 미만']]) {
    assert.equal(apply_all(form, [change(v, e)]).size, 1, e);
    assert.equal(comp.nutrition.sodium_mg, '', e);
  }
});

test('옛 저장본의 음수 · 기준 없는 영양값은 확인됨으로 넘어가지 않는다', async () => {
  const { guard_nutrition_statuses } = await import('../src/features/products/view.ts');
  const { calc_nutrition } = await import('../src/features/products/nutrition.ts');
  assert.deepEqual(clean_label_nutrition({ basis: '100g당', values: { kcal: -5, sodium_mg: 10 } }), { basis: '100g당', values: { sodium_mg: 10 } });
  const row = (entity_type: string, entity_id: string, field_key: string) => ({ entity_type, entity_id, field_key, status: 'confirmed', note: null });
  const detail = (label_nutrition: unknown, sodium_mg: number) => ({
    product: { id: 'p1', label_nutrition },
    components: [{ component: { id: 'c1', nutrition_basis: '100g' }, nutrition: { kcal: 100, sodium_mg }, amount: 100, unit: 'g', quantity: 1 }],
    statuses: [row('product', 'p1', 'label_nutrition'), row('component', 'c1', 'nutrition_source')],
  }) as never;
  const status = (d: never) => guard_nutrition_statuses(d).map((s) => s.status);
  assert.deepEqual(status(detail({ basis: '1컵(110g)당', values: { kcal: 250 } }, 10)), ['confirmed', 'confirmed']);
  assert.deepEqual(status(detail({ basis: null, values: { kcal: 250 } }, 10)), ['needs_check', 'confirmed']);
  assert.deepEqual(status(detail({ basis: '100g당', values: { kcal: -5, sodium_mg: 10 } }, 10)), ['needs_check', 'confirmed']);
  assert.deepEqual(status(detail(null, -3)), ['confirmed', 'needs_check']);
  const d = detail(null, -3) as { components: never[] };
  assert.equal(calc_nutrition(d.components, null).total.sodium_mg, null);
  assert.equal(calc_nutrition(d.components, null).total.kcal, 100);
});
