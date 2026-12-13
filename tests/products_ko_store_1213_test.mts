// 12/13 채채: 조리방법 · 주의 문구는 제품 관리 안에서 한국어로 저장 · 표시 · 내려받기, 영어로 받은 추가 성분명도 한국어로.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build_ko_texts, ko_original_of, ko_shown, ko_swap_of, ko_text_of, needs_ko_fill, needs_ko_swap, save_ko_texts, type KoTexts } from '../src/features/products/ko_text.ts';
import { extra_nutrition_totals, nutrient_label, nutrient_name_key, set_extra_nutrient, type ExtraNutrient } from '../src/features/products/extra_nutrition.ts';

const EN = 'Boil for 4 minutes.';
const KO = '4분간 끓인다.';
// update(값).eq('id', …).eq|is(칸, 번역을 시작할 때 값) … .select('id') 를 받아 적는다. guard = 두 본래 칸에 건 조건
const fake_client = (hit = true) => {
  const calls: { set: Record<string, unknown>; guard: Record<string, string | null> }[] = [];
  return { calls, from: () => ({ update: (set: Record<string, unknown>) => {
    const call: (typeof calls)[number] = { set, guard: {} };
    calls.push(call);
    const q = {
      eq: (col: string, v: string) => { if (col !== 'id') call.guard[col] = v; return q; },
      is: (col: string, v: null) => { call.guard[col] = v; return q; },
      select: () => Promise.resolve({ data: hit ? [{ id: 'x' }] : [], error: null }),
    };
    return q;
  } }) };
};

test('번역이 이미 있는 영어 값: AI 없이 본래 칸을 한국어로 바꾸고 영어 원문은 남긴다', async () => {
  delete process.env.OPENAI_API_KEY;
  const row = { id: 'p1', cooking_en: EN, caution_en: null, ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: null } as KoTexts };
  assert.equal(needs_ko_swap(row), true);
  assert.equal(ko_swap_of(row, 'cooking'), KO);
  const c = fake_client();
  assert.equal(await save_ko_texts(c, row), true);
  // 번역 줄과 본래 칸을 한 번에, 두 본래 칸이 번역을 시작할 때 값 그대로일 때만 쓴다 (PR #67 검토 ①)
  assert.deepEqual(c.calls, [
    { set: { ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: null }, cooking_en: KO }, guard: { cooking_en: EN, caution_en: null } },
  ]);
  // 그 사이 누가 글을 고쳐 바뀐 줄이 없으면 실패로 돌려준다 (성공 건수로 세지 않음)
  assert.equal(await save_ko_texts(fake_client(false), row), false);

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

test('추가 성분: 영어 · 한국어 이름으로 두 줄이면 값까지 같을 때만 한 줄로, 수치나 출처가 다르면 두 줄 다 둔다', async () => {
  const S = await import('../src/features/products/sample.ts');
  const { to_form } = await import('../src/features/products/form.ts');
  const base = S.sample_products[0];
  const pc = S.sample_links.filter((l) => l.product_id === base.id);
  const row = (name: string, value: number): ExtraNutrient => ({ name, value, unit: 'mg', basis: '100g', source: `${name} ${value} mg` });
  const d = {
    product: base, exportInfo: null, packaging: [], labelTexts: [], ingredients: [], statuses: [],
    components: pc.map((l, i) => ({ component: { ...S.sample_components.find((c) => c.id === l.component_id)!, extra_nutrition: i === 0 ? [row('Vitamin A', 10), { ...row('Vitamin A', 10), name: '비타민 A' }, row('비타민 A', 12), row('Lycopene', 3)] : [] },
      nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  } as never;
  const { validate } = await import('../src/features/products/form.ts');
  const form = to_form(d);
  const names = form.comps[0].extra_nutrition!.map((r) => `${r.name}=${r.value}`);
  // 10mg 두 줄(이름만 영어 · 한국어)은 한 줄, 12mg 줄은 그대로 남는다 (PR #67 검토 ④: 전에는 12mg 줄과 출처가 사라졌다)
  assert.deepEqual(names, ['비타민 A=10', '비타민 A=12', 'Lycopene=3']);
  // 남은 두 줄은 저장 전 검사가 멈춰 담당자가 고르게 한다 (조용히 지우지 않음)
  assert.ok(validate(form).some((e) => /같은 성분은 한 번만/.test(typeof e === 'string' ? e : e.message)));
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

// ── 12/13 PR #67 검토 (정현님): 기존 값 보존 ──
const { ko_texts_matching, text_pieces, translate_core } = await import('../src/features/products/ko_text.ts');

test('검토 ②: 되돌린 글에는 그때 기록의 번역 줄(영어 원문 + 한국어)을 되살린다', () => {
  const old = { cooking: { from: EN, text: KO, ai: true }, caution: null } as KoTexts;
  const now = { cooking: { from: 'Boil for 5 minutes.', text: '5분간 끓인다.', ai: true }, caution: null } as KoTexts;
  // 되돌린 본래 칸이 그때의 한국어 → 그때 줄을 고른다 (지금 줄을 넘기면 한국어가 원문으로 적힌다)
  const restored = { cooking_en: KO, caution_en: null };
  assert.deepEqual(ko_texts_matching(restored, old, now), old);
  assert.equal(ko_original_of({ ...restored, ko_texts: ko_texts_matching(restored, old, now) }, 'cooking'), EN);
  // 그때 기록에 번역 줄이 없으면(옛 기록) 지금 줄 중 글이 맞는 것만, 없으면 비움
  assert.deepEqual(ko_texts_matching(restored, undefined, now), { cooking: null, caution: null });
  assert.deepEqual(ko_texts_matching({ cooking_en: '5분간 끓인다.', caution_en: null }, undefined, now), now);
});

test('검토 ③: 2,000자 넘는 글도 끝 문장까지 번역하고, 한 조각이라도 실패하면 본래 칸을 바꾸지 않는다', async () => {
  const tail = 'DO NOT HEAT IN MICROWAVE.';
  const raw = 'Stir gently. '.repeat(170) + tail;
  const pieces = text_pieces(raw)!;
  assert.ok(pieces.length >= 2 && pieces.every((x) => x.length <= 1800));
  assert.equal(pieces.join(''), raw);   // 빠지는 글자 없음
  // 앞부분만 번역한 옛 값(끝까지 번역 표시 없음)은 쓰지 않는다 → 다시 번역 대상
  const partial = { cooking_en: raw, caution_en: null, ko_texts: { cooking: { from: raw, text: '살살 젓는다.', ai: true } } as KoTexts };
  assert.equal(ko_text_of(partial, 'cooking'), null);
  assert.equal(needs_ko_swap(partial), false);
  assert.equal(needs_ko_fill(partial), true);
  assert.ok(ko_text_of({ ...partial, ko_texts: { cooking: { from: raw, text: '살살 젓는다.', ai: true, full: true } } }, 'cooking'));
  // 12,000자를 넘으면 번역하지 않는다 (원문 유지)
  process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'none';
  try { assert.equal((await translate_core('Stir gently. '.repeat(1000))).ok, false); }
  finally { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; }
});

test('재검토 ③: 긴 한 문장은 빈칸에서만 나눈다 (-18°C 한가운데를 끊지 않음), 빈칸이 없으면 나누지 않는다', () => {
  const data = 'Stir gently, '.repeat(137) + 'keep at or below -18°C, keep frozen, ' + 'stir gently, '.repeat(22) + 'DO NOT HEAT IN MICROWAVE.';
  const pieces = text_pieces(data)!;
  assert.ok(pieces.length >= 2 && pieces.every((x) => x.length <= 1800));
  assert.equal(pieces.join(''), data);
  assert.ok(pieces.some((x) => x.includes('-18°C')));
  for (const x of pieces.slice(0, -1)) assert.match(x, /\s$/);   // 조각은 빈칸에서 끝난다
  assert.equal(text_pieces('A'.repeat(2500)), null);
});

test('3차 ①: 읽은 시각을 주면 그 뒤 저장이 없을 때만 쓴다 (글은 같고 영어 원문만 바뀐 저장을 덮지 않게)', async () => {
  delete process.env.OPENAI_API_KEY;
  const row = { id: 'p1', cooking_en: EN, caution_en: null, ko_texts: { cooking: { from: EN, text: KO, ai: true }, caution: null } as KoTexts };
  const c = fake_client();
  await save_ko_texts(c, row, [], row.ko_texts, '2026-12-13T12:00:00.123456+00:00');
  assert.deepEqual(c.calls[0].guard, { cooking_en: EN, caution_en: null, updated_at: '2026-12-13T12:00:00.123456+00:00' });
});

// AI 호출을 가짜 응답으로 바꾼다 (네트워크 없음). reply(보낸 글) = 돌려줄 글
async function with_fake_ai<T>(reply: (input: string) => string, run: (sent: string[]) => Promise<T>): Promise<T> {
  const real = globalThis.fetch, sent: string[] = [];
  process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'none';
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const input = String(JSON.parse(String(init?.body ?? '{}')).input ?? '');
    sent.push(input);
    return new Response(JSON.stringify({ id: 'r', object: 'response', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply(input), annotations: [] }] }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try { return await run(sent); }
  finally { globalThis.fetch = real; delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; }
}

test('자체 검토 ①: 긴 글의 조각 경계에 걸친 전화 · 주소도 가려서 보낸다 (나누기 전에 글 전체를 가림), 답에서는 되돌린다', async () => {
  for (const mid of ['call +65 6123 4567 for help', 'visit 12 rue de Rivoli, 75001 Paris today']) {
    for (const pad of [1770, 1780, 1785, 1790, 1795]) {
      const raw = 'stir gently and '.repeat(200).slice(0, pad).trimEnd() + ' ' + mid + ' ' + 'keep frozen and '.repeat(40).trim();
      await with_fake_ai((input) => '번역 ' + input, async (sent) => {
        const r = await translate_core(raw);
        assert.ok(sent.length >= 2);
        for (const s of sent) assert.doesNotMatch(s, /6123|4567|Rivoli|75001/, `가려지지 않은 채 나감 (pad ${pad})`);
        assert.ok(r.ok && r.text.includes(mid.replace(/^(call|visit) /, '').replace(/ (for help|today)$/, '')), '답에서 원래 값으로 되돌림');
      });
    }
  }
});

test('자체 검토 ②: AI가 영어를 그대로 돌려주면 번역으로 저장하지 않는다 (본래 칸 그대로, 다음에 다시 번역)', async () => {
  const row = { id: 'p1', cooking_en: EN, caution_en: null, ko_texts: null as KoTexts | null };
  await with_fake_ai((input) => input, async () => {
    assert.equal((await translate_core(EN)).ok, false);
    const next = await build_ko_texts(row);
    assert.equal(next.cooking, null);
    assert.equal(needs_ko_fill({ ...row, ko_texts: next }), true);
  });
  // 가림 표시([전화1])의 한글만 있는 답도 번역이 아니다
  await with_fake_ai((input) => input, async () => assert.equal((await translate_core('Call 02-1234-5678 now.')).ok, false));
  await with_fake_ai(() => KO, async () => assert.deepEqual((await build_ko_texts(row)).cooking, { from: EN, text: KO, ai: true, full: true }));
});

test('자체 검토 ③: Folate와 Folic acid는 다른 줄로 둔다 (한 줄이 다른 줄을 덮어 수치가 사라지지 않게)', () => {
  assert.notEqual(nutrient_name_key('Folate'), nutrient_name_key('Folic acid'));
  const acid: ExtraNutrient = { name: 'Folic acid', value: 240, unit: 'µg', basis: '100g', source: 'Folic acid 240 µg' };
  const rows = set_extra_nutrient([acid], { name: 'Folate', value: 400, unit: 'µg', basis: '100g', source: 'Folate 400 µg' });
  assert.equal(rows.length, 2);
  assert.equal(rows.find((x) => x.name === 'Folic acid')?.value, 240);
  assert.equal(nutrient_label('Folate'), '엽산');
  assert.equal(nutrient_label('Folic acid'), 'Folic acid');
});

test('4차: 목록 자동 채우기와 일반 저장 뒤 번역도 읽은 줄의 저장 시각을 조건으로 쓴다 (늦게 끝난 번역이 되돌린 영어 원문을 덮지 않게)', async () => {
  // 읽은 뒤 다른 저장이 있었으면(조건에 맞는 줄 0) 번역 줄을 쓰지 않고 false
  const row = { id: 'p1', cooking_en: KO, caution_en: null, ko_texts: { cooking: { from: '5분 영어', text: '5분', ai: true }, caution: null } as KoTexts };
  const c = fake_client(false);
  assert.equal(await save_ko_texts(c, row, [], row.ko_texts, '2026-12-13T13:00:00+00:00'), false);
  assert.equal(c.calls[0].guard.updated_at, '2026-12-13T13:00:00+00:00');
  // 두 호출 자리 모두 읽은 줄의 updated_at을 넘긴다 (동시 순서 재현은 격리 DB 시험 pg_late67로 확인)
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/features/products/save.ts', import.meta.url), 'utf8');
  const calls = [...src.matchAll(/save_ko_texts\(client, [^\n]*/g)].map((m) => m[0]).filter((l) => !l.includes('before?.product.ko_texts') && !l.includes('restored_text'));   // 시연 모드(DB 없음) 두 자리는 뺀다
  assert.equal(calls.length, 3);   // 일반 저장 · 되돌리기 · 목록
  for (const l of calls) assert.match(l, /updated_at\)/);
});
