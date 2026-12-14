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

// 12/8 PR #42 통합 검토표 1 · 2 · 3 · 5번
test('통합 검토 1: 제공량 혼합 · 한계값 · 범위 · 소수 쉼표는 확정 수치로 넣지 않고 정상 값은 유지한다', async () => {
  const { nutrient_block_reason } = await import('../src/features/products/apply_changes.ts');
  const { parse_label_nutrition } = await import('../src/features/products/form.ts');
  const read = (text: string) => { const r = parse_label_nutrition(text); return Object.fromEntries(Object.entries(r.values).filter(([, v]) => v)); };
  assert.deepEqual(read('100g당 열량 240 kcal, 1회 제공량 기준 나트륨 150 mg'), {});
  assert.deepEqual(read('100g당 열량 240 kcal, Sodium per serving (30 g): 150 mg'), {});
  assert.deepEqual(read('100g당 <5 kcal'), {});
  assert.deepEqual(read('100g당 5 kcal 미만'), {});
  assert.deepEqual(read('100g당 나트륨 10~20 mg'), {});
  assert.deepEqual(read('100g당 지방 0,5 g'), {});
  assert.deepEqual(read('100g당 열량 240 kcal, 나트륨 530 mg/25 g'), {});
  assert.deepEqual(read('100g당 열량 240 kcal, 1회 제공량당 나트륨 150 mg'), {});
  assert.deepEqual(read('100g당 열량 240 kcal, 나트륨 500 µg'), { kcal: '240', sodium_mg: '0.5' });
  assert.deepEqual(read('100g당 열량 0 kcal, 나트륨 0 mg'), { kcal: '0', sodium_mg: '0' });
  assert.deepEqual(read('1컵(110g)당 250 kcal, 나트륨 1,050 mg'), { kcal: '250', sodium_mg: '1050' });
  assert.equal(parse_label_nutrition('1회 제공량(30g)당 열량 120 kcal / per serving (30 g)').basis, '1회 제공량(30g)당');
  assert.match(nutrient_block_reason('sodium_mg', '530 mg', '100g당 열량 240 kcal, 나트륨 530 mg/25 g') ?? '', /100g당/);
  assert.match(nutrient_block_reason('sodium_mg', '530', '나트륨 530 mg per 25 g') ?? '', /100g당/);
  assert.ok(nutrient_block_reason('sodium_mg', '20', '나트륨 10~20 mg'));
  assert.ok(nutrient_block_reason('fat_g', '5', '지방 0,5 g'));
  assert.equal(nutrient_block_reason('sodium_mg', '1,050 mg', '나트륨 1,050 mg/100g'), undefined);
});

test('통합 검토 2: 다른 담당자가 바꾼 영양 수치는 옛 화면에서 확정되지 않고, 제품명만 바뀌었으면 확정된다', async () => {
  const { merge_product_edits } = await import('../src/features/products/merge_product_edits.ts');
  const { new_comp, empty_label_nut } = await import('../src/features/products/form.ts');
  const comp = { ...new_comp(), id: 'c1', name: '가상 떡', amount: '100', nutrition_source: '가상 성적서 (100g당)' };
  comp.nutrition.kcal = '300';
  const form = (over: Record<string, unknown> = {}) => structuredClone({
    id: 'p1', isNew: false, code: 'x', p: { name_ko: '가상 제품' }, exp: {}, comps: [comp], packaging: [], labels: [],
    label_nut: { ...empty_label_nut(), basis: '100g당', values: { ...empty_label_nut().values, kcal: '300' } }, answers: {}, ...over,
  }) as never as import('../src/features/products/form.ts').ProductForm;
  for (const key of ['component:c1:nutrition_source', 'product:p1:label_nutrition']) {
    const base = form(), mine = form({ answers: { [key]: 'confirm' } });
    const changed = form();
    changed.comps[0].nutrition.kcal = '400'; changed.label_nut.values.kcal = '400';
    assert.ok(merge_product_edits(base, mine, changed).conflicts.some((c) => c.endsWith('확인')), key);
    const renamed = form({ p: { name_ko: '가상 제품 새 이름' } });
    const ok = merge_product_edits(base, mine, renamed);
    assert.deepEqual(ok.conflicts, [], key);
    assert.equal(ok.form.answers[key], 'confirm');
    assert.equal(ok.form.p.name_ko, '가상 제품 새 이름');
  }
});

test('통합 검토 3: 예전 버전 초안을 이어 써도 영양 탭 · 저장 검사가 죽지 않고 새 칸은 서버 값이 남는다', async () => {
  const { upgrade_draft_form, form_issues, to_form, new_comp, empty_label_nut } = await import('../src/features/products/form.ts');
  const { merge_product_edits } = await import('../src/features/products/merge_product_edits.ts');
  const current = to_form(null);
  current.p.food_type_kr = '떡류'; current.p.report_no = '가상-123';
  current.label_nut = { ...empty_label_nut(), basis: '1컵당', values: { ...empty_label_nut().values, kcal: '300' } };
  current.comps = [{ ...new_comp(), id: 'c1', name: '가상 떡', amount: '100' }];
  // 옛 양식: label_nut 없음, p에 식품유형 · 품목보고번호 없음, 구성품에 새 칸 없음
  const old = () => ({ id: current.id, isNew: false, code: 'x', p: { name_ko: '내가 고친 이름' }, exp: { hs6: '190230' },
    comps: [{ id: 'c1', isNew: false, name: '가상 떡', amount: '120', unit: 'g', quantity: '1', nutrition: { kcal: '250' }, ingredients: '쌀' }], packaging: [], labels: [], answers: {} });
  const base_old = old(); base_old.p.name_ko = ''; base_old.comps[0].amount = '100';
  const draft = upgrade_draft_form(old(), current)!, base = upgrade_draft_form(base_old, current)!;
  assert.equal(draft.p.name_ko, '내가 고친 이름');
  assert.equal(draft.comps[0].amount, '120');
  assert.equal(draft.comps[0].nutrition.kcal, '250');
  assert.equal(draft.comps[0].nutrition.sodium_mg, '');
  assert.deepEqual(draft.label_nut, current.label_nut);
  assert.equal(draft.p.food_type_kr, '떡류');
  assert.doesNotThrow(() => form_issues(draft));
  // 서버에 나중에 저장된 세 칸은 그대로 남는다
  const latest = structuredClone(current);
  latest.p.report_no = '가상-999'; latest.label_nut.values.kcal = '320';
  const merged = merge_product_edits(base, draft, latest);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.form.p.report_no, '가상-999');
  assert.equal(merged.form.label_nut.values.kcal, '320');
  assert.equal(merged.form.p.name_ko, '내가 고친 이름');
  assert.equal(upgrade_draft_form('x', current), null);
});

test('통합 검토 5: 외부 공유용 영양 엑셀에 음수로 저장된 옛 값과 그 합계가 나가지 않고 0은 남는다', async () => {
  const { default: ExcelJS } = await import('exceljs');
  const { summary_workbook } = await import('../src/features/products/excel.ts');
  const { get_product_detail } = await import('../src/features/products/data.ts');
  const d = structuredClone(await get_product_detail('demo-tteokbokki'))!;
  d.components = d.components.slice(0, 1);
  Object.assign(d.components[0], { amount: 100, unit: 'g', quantity: 1 });
  d.components[0].component.nutrition_basis = '100g';
  d.components[0].nutrition = { ...d.components[0].nutrition!, kcal: 0, sodium_mg: -21 };
  const result = await summary_workbook(d, true, ['nutrition']);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(result.buffer);
  const ws = wb.worksheets[0];
  assert.equal(ws.getCell('C5').value, 0);
  assert.equal(ws.getCell('D5').value, '—');   // 글자 '—'는 합계 수식의 COUNT에 안 잡혀 합계도 '—'
  const total = ws.getCell('D6').value as { formula: string; result: unknown };
  assert.match(total.formula, /COUNT\(D5:D5\)<ROWS\(D5:D5\)/);
  assert.equal(total.result, '—');
  const all: unknown[] = [];
  ws.eachRow((row) => row.eachCell((cell) => all.push(typeof cell.value === 'object' && cell.value ? (cell.value as { result?: unknown }).result : cell.value)));
  assert.ok(!all.includes(-21));
});
