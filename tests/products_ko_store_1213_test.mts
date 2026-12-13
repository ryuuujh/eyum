// 12/13 채채: 조리방법 · 주의 문구는 제품 관리 안에서 한국어로 저장 · 표시 · 내려받기, 영어로 받은 추가 성분명도 한국어로.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build_ko_texts, ko_original_of, ko_shown, ko_swap_of, ko_text_of, needs_ko_fill, needs_ko_swap, save_ko_texts, type KoTexts } from '../src/features/products/ko_text.ts';
import { extra_nutrition_totals, nutrient_label, nutrient_name_key, set_extra_nutrient, type ExtraNutrient } from '../src/features/products/extra_nutrition.ts';

const EN = 'Boil for 4 minutes.';
const KO = '4분간 끓인다.';
// update(값).eq('id', …)[.eq(칸, 원문)] 을 받아 적는다. guard = 본래 칸을 바꿀 때 건 조건(번역한 원문)
const fake_client = () => {
  const calls: { set: Record<string, unknown>; guard?: [string, string] }[] = [];
  return { calls, from: () => ({ update: (set: Record<string, unknown>) => {
    const call: (typeof calls)[number] = { set };
    calls.push(call);
    const done = Promise.resolve({ error: null });
    return { eq: () => Object.assign(done, { eq: (col: string, v: string) => { call.guard = [col, v]; return done; } }) };
  } }) };
};

test('번역이 이미 있는 영어 값: AI 없이 본래 칸을 한국어로 바꾸고 영어 원문은 남긴다', async () => {
  delete process.env.OPENAI_API_KEY;
  const row = { id: 'p1', cooking_en: EN, caution_en: null, ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: null } as KoTexts };
  assert.equal(needs_ko_swap(row), true);
  assert.equal(ko_swap_of(row, 'cooking'), KO);
  const c = fake_client();
  assert.equal(await save_ko_texts(c, row), true);
  // 본래 칸은 '지금도 번역한 원문 그대로일 때만' 바꾼다 (번역하는 사이 다른 사람이 고친 글을 덮지 않음)
  assert.deepEqual(c.calls, [
    { set: { ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: null } } },
    { set: { cooking_en: KO }, guard: ['cooking_en', EN] },
  ]);

  // 바꾼 뒤: 화면 · 엑셀은 한국어, 다른 탭에 줄 원문은 영어, 다시 저장해도 더 바뀌지 않음
  const after = { ...row, cooking_en: KO };
  assert.equal(ko_shown(after, 'cooking'), KO);
  assert.equal(ko_text_of(after, 'cooking')?.from, EN);
  assert.equal(ko_original_of(after, 'cooking'), EN);
  assert.equal(needs_ko_swap(after), false);
  assert.equal(needs_ko_fill(after), false);
  assert.deepEqual(await build_ko_texts(after), after.ko_texts);
  const again = fake_client();
  await save_ko_texts(again, after);
  assert.deepEqual(again.calls, []);
});

test('사람이 한국어로 적거나 한국어를 고치면 그 글이 원문이다', () => {
  const typed = { cooking_en: '끓는 물에 3분', caution_en: null, ko_texts: null };
  assert.equal(ko_original_of(typed, 'cooking'), '끓는 물에 3분');
  assert.equal(ko_swap_of(typed, 'cooking'), null);
  // 번역한 한국어를 사람이 고쳤으면 옛 영어 원문은 더 쓰지 않는다
  const edited = { cooking_en: '4분간 끓인 뒤 1분 둔다.', caution_en: null, ko_texts: { cooking: { from: EN, text: KO, ai: true } } as KoTexts };
  assert.equal(ko_original_of(edited, 'cooking'), '4분간 끓인 뒤 1분 둔다.');
  assert.deepEqual(ko_text_of(edited, 'cooking'), { from: edited.cooking_en, text: edited.cooking_en, ai: false });
});

test('번역이 없고 AI 키도 없으면 영어 그대로 둔다 (지우거나 빈 값으로 바꾸지 않음)', async () => {
  delete process.env.OPENAI_API_KEY;
  const row = { id: 'p2', cooking_en: EN, caution_en: 'Keep frozen.', ko_texts: null };
  assert.equal(needs_ko_swap(row), false);
  assert.equal(needs_ko_fill(row), true);
  const c = fake_client();
  await save_ko_texts(c, row);
  for (const call of c.calls) { assert.equal('cooking_en' in call.set, false); assert.equal('caution_en' in call.set, false); }
  assert.equal(ko_shown(row, 'cooking'), EN);
  assert.equal(ko_original_of(row, 'caution'), 'Keep frozen.');
});

test('옛 원문의 번역은 쓰지 않는다 (원문이 바뀌면 다시 번역)', () => {
  const row = { cooking_en: 'Boil for 5 minutes.', caution_en: null, ko_texts: { cooking: { from: EN, text: KO, ai: true } } as KoTexts };
  assert.equal(ko_swap_of(row, 'cooking'), null);
  assert.equal(needs_ko_fill(row), true);
});

test('추가 성분명: 아는 영어 이름은 한국어로, 모르는 이름은 그대로, 같은 성분은 한 줄', () => {
  assert.equal(nutrient_label('Calcium'), '칼슘');
  assert.equal(nutrient_label('vitamin C'), '비타민 C');
  assert.equal(nutrient_label('Vitamin B12'), '비타민 B12');
  assert.equal(nutrient_label('칼슘'), '칼슘');
  assert.equal(nutrient_label('Lycopene'), 'Lycopene');
  assert.equal(nutrient_name_key('Calcium'), nutrient_name_key('칼슘'));
  assert.equal(nutrient_name_key('Vitamin C'), nutrient_name_key('비타민 C'));
  assert.equal(nutrient_name_key('Iron'), nutrient_name_key('철분'));
  const base: ExtraNutrient = { name: 'Calcium', value: 120, unit: 'mg', basis: '100g', source: 'Calcium 120 mg' };
  const rows = set_extra_nutrient([base], { ...base, name: '칼슘', value: 130 });
  assert.equal(rows.length, 1);
  const totals = extra_nutrition_totals([{ amount: 100, unit: 'g', quantity: 1, component: { name: '가상 떡', extra_nutrition: [base], unit_weight_g: null } }] as never, null, 100);
  assert.equal(totals[0].name, '칼슘');
  assert.equal(totals[0].total, 120);
});

test('다른 탭 통로: value는 전과 같이 원문(영어), value_ko는 한국어', async () => {
  const S = await import('../src/features/products/sample.ts');
  const { to_shared } = await import('../src/features/products/share.ts');
  const base = S.sample_products[0];
  const pc = S.sample_links.filter((l) => l.product_id === base.id);
  const detail = (product: typeof base) => ({
    product, exportInfo: null, packaging: [], labelTexts: [],
    components: pc.map((l) => ({ component: S.sample_components.find((c) => c.id === l.component_id)!, nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
    ingredients: [], statuses: [],
  }) as never;
  const field = (product: typeof base) => to_shared(detail(product), { for: '라벨' }).fields.find((f) => f.key === 'product.cooking_en')!;
  const before = field({ ...base, cooking_en: EN, ko_texts: { cooking: { from: EN, text: KO, ai: true } } } as typeof base);
  const after = field({ ...base, cooking_en: KO, ko_texts: { cooking: { from: EN, text: KO, ai: true } } } as typeof base);
  assert.deepEqual([before.value, before.value_ko], [EN, KO]);
  assert.deepEqual([after.value, after.value_ko, after.raw], [EN, KO, EN]);
  const typed = field({ ...base, cooking_en: '끓는 물에 3분', ko_texts: null } as typeof base);
  assert.deepEqual([typed.value, typed.value_ko], ['끓는 물에 3분', '끓는 물에 3분']);
});

test('같은 영어 자료를 다시 읽어도 조리방법을 바뀐 값으로 내놓지 않는다', async () => {
  const { to_changes } = await import('../src/features/products/extract.ts');
  const catalog = [{ id: 'a1', key: 'product:p1:cooking_en', scope: '가상 제품', label: '조리방법', current: KO, original: EN }];
  const read = (value: string) => to_changes({ fields: [{ id: 'a1', value, evidence: value }], new_components: [], extra_nutrients: [] } as never, catalog);
  assert.deepEqual(read(EN), []);
  assert.deepEqual(read('Boil  for 4 minutes. '), []);
  assert.equal(read('Boil for 5 minutes.').length, 1);
  assert.deepEqual(read(KO), []);
});

test('추가 성분: 영어 · 한국어 이름으로 두 줄이면 수정 화면에는 한 줄만, 읽기 화면 이름표도 한국어', async () => {
  const S = await import('../src/features/products/sample.ts');
  const { to_form } = await import('../src/features/products/form.ts');
  const base = S.sample_products[0];
  const pc = S.sample_links.filter((l) => l.product_id === base.id);
  const row = (name: string, value: number): ExtraNutrient => ({ name, value, unit: 'mg', basis: '100g', source: `${name} ${value} mg` });
  const d = {
    product: base, exportInfo: null, packaging: [], labelTexts: [], ingredients: [], statuses: [],
    components: pc.map((l, i) => ({ component: { ...S.sample_components.find((c) => c.id === l.component_id)!, extra_nutrition: i === 0 ? [row('Vitamin A', 10), row('비타민 A', 12), row('Lycopene', 3)] : [] },
      nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  } as never;
  const names = to_form(d).comps[0].extra_nutrition!.map((r) => `${r.name}=${r.value}`);
  assert.deepEqual(names, ['비타민 A=10', 'Lycopene=3']);
});

test('엑셀 정리본: 조리방법 · 주의 문구가 한국어로 나온다 (본래 칸이 아직 영어여도 번역이 있으면 한국어)', async () => {
  const S = await import('../src/features/products/sample.ts');
  const { summary_workbook } = await import('../src/features/products/excel.ts');
  const ExcelJS = (await import('exceljs')).default;
  const base = S.sample_products[0];
  const pc = S.sample_links.filter((l) => l.product_id === base.id);
  const d = {
    product: { ...base, cooking_en: EN, caution_en: 'Keep frozen.', ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: { from: 'Keep frozen.', text: '냉동 보관.', ai: true } } },
    exportInfo: null, packaging: [], labelTexts: [], ingredients: [], statuses: [],
    components: pc.map((l) => ({ component: S.sample_components.find((c) => c.id === l.component_id)!, nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  } as never;
  const { buffer } = await summary_workbook(d, false);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as ArrayBuffer);
  const cells: string[] = [];
  wb.getWorksheet('표시 정보')!.eachRow((row) => row.eachCell((c) => cells.push(String(c.value ?? ''))));
  assert.ok(cells.includes(KO) && cells.includes('냉동 보관.'), cells.join(' | '));
  assert.ok(!cells.includes(EN) && !cells.includes('Keep frozen.'));
});
