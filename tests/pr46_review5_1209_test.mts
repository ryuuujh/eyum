// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review5_1209_test.mts
// 12/9 PR #46 5차 리뷰(휴지통 · 원재료별 알레르기 · 변경 기록) 반영 확인. 예시 데이터 모드, 가상 값만
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY']) delete process.env[key];
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const { save_product, restore_version, restore_product, delete_product } = await import('@/features/products/save');
const { get_history_snapshot, list_history, trash_product } = await import('@/features/products/history');
const { history_base, history_diff, rows_from_snapshot } = await import('@/features/products/history_view');
const { allergen_keys, copy_form, parse_ingredients, storage_condition_of, to_form, to_rows } = await import('@/features/products/form');
const S = await import('@/features/products/sample');

const code = S.sample_products[0].code;
const read = async (c = code) => { const d = await get_product_detail(c); assert.ok(d); return d!; };

test('같은 이름 원료 두 줄: 키가 따로이고, 글을 고쳐 다시 읽어도 저장된 줄을 하나씩만 이어받는다', () => {
  const list = parse_ingredients('간장(한국산)\n간장(일본산)\n설탕 [간장, 간장]', 'c1', []);
  const keys = [...allergen_keys(list).values()];
  assert.deepEqual(keys, ['>간장', '>간장#2', '>설탕', '설탕>간장', '설탕>간장#2']);
  const again = parse_ingredients('간장(한국산)\n간장(일본산)\n물', 'c1', list);
  assert.equal(again[0].id, list[0].id);
  assert.equal(again[1].id, list[1].id);
  assert.notEqual(again[0].id, again[1].id);
});

test("값 없이 '확인 필요'인 원재료 알레르기는 다음 저장에서도 확인 필요로 남는다", async () => {
  const d = await read();
  const ing = d.ingredients.find((i) => !i.parent_id)!;
  const st = { id: 'x', entity_type: 'ingredient' as const, entity_id: ing.id, field_key: 'allergens', status: 'needs_check' as const, wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: '2026-12-09T00:00:00Z' };
  const base = { ...d, ingredients: d.ingredients.map((i) => (i.id === ing.id ? { ...i, allergens: [] } : i)), statuses: [...d.statuses.filter((r) => r.entity_id !== ing.id), st] };
  const rows = to_rows(to_form(base), base);
  assert.equal(rows.statuses.find((r) => r.entity_id === ing.id && r.field_key === 'allergens')?.status, 'needs_check');
});

test('보관 조건: 괄호에 숫자 · 단위만 있으면 지우고, 다른 말이 섞이면 원문 확인', () => {
  assert.equal(storage_condition_of('냉장 보관 (0~10℃)'), '냉장');
  assert.equal(storage_condition_of('Keep refrigerated (0–4°C)'), '냉장');
  assert.equal(storage_condition_of('냉동보관(-18℃ 이하)'), '냉동');
  assert.equal(storage_condition_of('냉장 보관 (개봉 후에만, 0~10℃)'), null);
  assert.equal(storage_condition_of('Keep refrigerated (after opening only, 0–4°C)'), null);
});

test('옛 되돌리기 화면: 화면을 연 뒤 같은 구성품을 쓰는 다른 제품이 저장하면 막고, 새로 열면 된다', async () => {
  // 같은 구성품을 쓰는 가상 제품 B
  const copy = copy_form(await read());
  copy.code = 'virtual-shared-b-pr46'; copy.p.name_ko = '가상 공유 시험 제품 B';
  const made = await save_product(copy);
  assert.ok(made.ok, JSON.stringify(made));
  // A를 한 번 저장해 기록을 만든다
  const a0 = to_form(await read());
  const a1 = structuredClone(a0); a1.p.name_en = 'Virtual review5 A';
  assert.ok((await save_product(a1, undefined, a0)).ok);
  const [record] = (await list_history((await read()).product.id))!;
  const base = history_base(await read());   // 되돌리기 화면을 연 때
  // B에서 같은 구성품에 '밀 혼입 가능'
  const b0 = to_form(await read(made.ok ? made.code : ''));
  const b1 = structuredClone(b0);
  const shared = b1.comps.find((c) => (a0.comps.some((x) => x.id === c.id)))!;
  shared.cross_contact = '밀 혼입 가능';
  const saved_b = await save_product(b1, undefined, b0);
  assert.ok(saved_b.ok, JSON.stringify(saved_b));
  const stale = await restore_version(code, record.id, base);
  assert.equal(stale.ok, false);
  assert.equal((await read()).components.find((c) => c.component.id === shared.id)?.component.cross_contact, '밀 혼입 가능');
  // 새로 연 화면에서는 되돌릴 수 있다 (차이에 '밀 혼입 가능'이 보인 뒤)
  const now = await read();
  const snap = (await get_history_snapshot(now.product.id, record.id))!.snapshot;
  assert.ok(history_diff(snap, now).some((x) => x.now.includes('밀 혼입 가능')));
  const fresh = await restore_version(code, record.id, history_base(now));
  assert.ok(fresh.ok, JSON.stringify(fresh));
  assert.equal((await read()).product.name_en, a0.p.name_en || null);
});

test('비교표: 기다리는 이유만 바뀌어도 차이가 보이고, 그때 없던 영양성분은 되돌리면 비운다', async () => {
  const now = await read();
  const st = now.statuses.find((r) => r.entity_type === 'product')!;
  const then = { ...now, statuses: now.statuses.map((r) => (r === st ? { ...r, status: 'missing' as const, wait_reason: 'asking_supplier' as const } : r)) };
  const changed = { ...now, statuses: now.statuses.map((r) => (r === st ? { ...r, status: 'missing' as const, wait_reason: 'undecided' as const } : r)) };
  assert.ok(history_diff(then, changed).length > 0);
  const no_nut = { ...now, components: now.components.map((c) => ({ ...c, nutrition: null })) };
  const rows = rows_from_snapshot(no_nut as typeof now, now);
  assert.equal(rows.nutrition.length, now.components.length);
  assert.ok(rows.nutrition.every((n) => n.kcal === null));
});

test('휴지통: 같은 이름 제품이 새로 있으면 되살리지 않고, 30일 지난 것도 되살리지 않는다', async () => {
  const copy = copy_form(await read());
  copy.code = 'virtual-trash-dup-pr46'; copy.p.name_ko = '가상 휴지통 이름 시험';
  assert.ok((await save_product(copy)).ok);
  assert.ok((await delete_product('virtual-trash-dup-pr46')).ok);
  const again = copy_form(await read());
  again.code = 'virtual-trash-dup-pr46-new'; again.p.name_ko = '가상 휴지통 이름 시험';
  assert.ok((await save_product(again)).ok);
  const r = await restore_product('virtual-trash-dup-pr46');
  assert.equal(r.ok, false);
  // 30일 지난 것
  const c2 = copy_form(await read()); c2.code = 'virtual-trash-old-pr46'; c2.p.name_ko = '가상 오래된 휴지통';
  assert.ok((await save_product(c2)).ok);
  await trash_product('virtual-trash-old-pr46', null, null);
  const g = globalThis as unknown as { __product_trash: Map<string, { trashed_at: string }> };
  const id = S.sample_products.find((p) => p.code === 'virtual-trash-old-pr46')!.id;
  g.__product_trash.get(id)!.trashed_at = new Date(Date.now() - 31 * 864e5).toISOString();
  assert.equal((await restore_product('virtual-trash-old-pr46')).ok, false);
});

// ---- 6차 (정현님 재확인 338de5c) ----
test('6차: 같은 이름 두 줄 중 앞줄만 지우면 남은 줄이 제 ID와 알레르기를 그대로 갖는다', async () => {
  const d = await read();
  const comp = d.components[0].component.id;
  const t = S.sample_ingredients.find((r) => r.component_id === comp && !r.parent_id)!;
  const one = { ...t, id: crypto.randomUUID(), name: '가상간장', origin: '가국', allergens: ['대두'], seq: 81 };
  const two = { ...one, id: crypto.randomUUID(), origin: '나국', allergens: ['대두', '밀'], seq: 82 };
  S.sample_ingredients.push(one, two);
  const base = to_form(await read());
  const f = structuredClone(base);
  const row = f.comps.find((c) => c.id === comp)!;
  row.ingredients = row.ingredients.split('\n').filter((l) => !l.includes('가상간장(가국)')).join('\n');
  assert.ok((await save_product(f, undefined, base)).ok);
  const left = (await read()).ingredients.find((i) => i.name === '가상간장')!;
  assert.deepEqual([left.id, left.origin, left.allergens], [two.id, '나국', ['대두', '밀']]);
});

test('6차: 두 번 읽기에서 한쪽에만 낱말이 더 있으면 판독 불가로 표시하고, 줄 전체가 빠진 것은 표시하지 않는다', async () => {
  const { merge_reads } = await import('@/features/products/read_compare');
  assert.match(merge_reads('보관 조건: 냉동', '보관 조건: 냉동 금지').text, /\[판독 불가\]/);
  assert.match(merge_reads('보관 조건: 냉동 금지', '보관 조건: 냉동').text, /\[판독 불가\]/);
  assert.equal(merge_reads('제품명: 가상\n보관 조건: 냉동', '제품명: 가상\n소비기한: 12개월\n보관 조건: 냉동').diffs.length, 0);
  assert.equal(merge_reads('제품명: 가상\n소비기한: 12개월\n보관 조건: 냉동', '제품명: 가상\n보관 조건: 냉동').diffs.length, 0);
});

test('6차: 인분 수가 다르면 사진 이름 오독으로 보지 않는다', async () => {
  const { similar_name } = await import('@/features/products/word_check');
  assert.equal(similar_name('가상 떡볶이 2인분', '가상 떡볶이 1인분'), false);
  assert.equal(similar_name('컵떡떡', '컵또떡'), true);
});

// ---- 7차 (정현님 6차 재확인 999309e) ----
async function two_lines(name: string, en1: string | null, en2: string | null) {
  const d = await read();
  const comp = d.components[0].component.id;
  const t = S.sample_ingredients.find((r) => r.component_id === comp && !r.parent_id)!;
  const one = { ...t, id: crypto.randomUUID(), name, name_en: en1, origin: '가국', allergens: ['대두'], seq: 71 };
  const two = { ...one, id: crypto.randomUUID(), name_en: en2, allergens: ['대두', '밀'], seq: 72 };
  S.sample_ingredients.push(one, two);
  for (const i of [one, two]) S.sample_status.push({ id: `${i.id}-allergens`, entity_type: 'ingredient', entity_id: i.id, field_key: 'allergens', status: 'confirmed', wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: new Date().toISOString() } as (typeof S.sample_status)[number]);
  const base = to_form(await read());
  const f = structuredClone(base);
  const row = f.comps.find((c) => c.id === comp)!;
  const lines = row.ingredients.split('\n');
  const at = lines.findIndex((l) => l.startsWith(`${name}(가국)`));
  lines.splice(at, 1);   // 첫 줄(밀 없는 쪽)만 지움
  row.ingredients = lines.join('\n');
  assert.ok((await save_product(f, undefined, base)).ok);
  const after = await read();
  const left = after.ingredients.find((i) => i.name === name)!;
  return { left, two, status: after.statuses.find((s) => s.entity_id === left.id && s.field_key === 'allergens')?.status };
}

test('7차: 원산지까지 같은 두 줄은 영문명으로 가려 남은 줄의 ID · 밀 · 확인됨을 지킨다', async () => {
  const r = await two_lines('가상장A', 'Wheat Free Sauce', 'Sauce with Wheat');
  assert.deepEqual([r.left.id === r.two.id, r.left.allergens, r.status], [true, ['대두', '밀'], 'confirmed']);
});

test('7차: 영문명까지 똑같아 어느 줄이 남았는지 알 수 없으면 확인됨으로 두지 않는다', async () => {
  const r = await two_lines('가상장B', null, null);
  assert.equal(r.status, 'needs_check');
});

test('7차: 미만 기호가 한쪽 판독에만 있으면 판독 불가, 묶음 수(× 2 ⇄ × 3)가 다르면 다른 제품', async () => {
  const { merge_reads } = await import('@/features/products/read_compare');
  const { similar_name } = await import('@/features/products/word_check');
  assert.match(merge_reads('나트륨 10 mg', '나트륨 < 10 mg').text, /\[판독 불가\]/);
  assert.equal(merge_reads('나트륨 < 10 mg', '나트륨 < 10 mg').diffs.length, 0);
  assert.equal(similar_name('가상 떡볶이 100g × 3', '가상 떡볶이 100g × 2'), false);
  assert.equal(similar_name('가상 떡볶이 100g × 2', '가상 떡볶이 100g × 2'), true);
});

test('7차: 동시에 저장해 한쪽이 실패해도 끝난 기록 50개를 지키고 한 건만 바뀐다', async () => {
  const { record_history, settle_history, HISTORY_KEEP } = await import('@/features/products/history');
  const d = await read();
  const fake = { ...d, product: { ...d.product, id: crypto.randomUUID() } };
  for (let i = 0; i < HISTORY_KEEP; i++) await settle_history(fake.product.id, await record_history(fake, 'save', null, null), true, null);
  const before = (await list_history(fake.product.id))!;
  const a = await record_history(fake, 'save', null, null); const b = await record_history(fake, 'save', null, null);
  await settle_history(fake.product.id, a, true, null);
  await settle_history(fake.product.id, b, false, null);
  const after = new Set((await list_history(fake.product.id))!.map((x) => x.id));
  assert.deepEqual([after.size, before.filter((x) => !after.has(x.id)).length], [HISTORY_KEEP, 1]);
});

// ---- 8차 (정현님 7차 재확인 6921e1b) ----
test('8차: 같은 이름 줄을 맨 앞에 더해도 그대로 둔 두 줄이 ID · 알레르기 · 확인됨을 지키고 새 줄은 확인 전이다', async () => {
  const d = await read();
  const comp = d.components[0].component.id;
  const t = S.sample_ingredients.find((r) => r.component_id === comp && !r.parent_id)!;
  const one = { ...t, id: crypto.randomUUID(), name: '가상장C', name_en: 'Wheat Free Sauce', origin: '가국', allergens: ['대두'], seq: 81 };
  const two = { ...one, id: crypto.randomUUID(), name_en: 'Sauce with Wheat', allergens: ['대두', '밀'], seq: 82 };
  S.sample_ingredients.push(one, two);
  for (const i of [one, two]) S.sample_status.push({ id: `${i.id}-allergens`, entity_type: 'ingredient', entity_id: i.id, field_key: 'allergens', status: 'confirmed', wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: new Date().toISOString() } as (typeof S.sample_status)[number]);
  const base = to_form(await read());
  const f = structuredClone(base);
  const row = f.comps.find((c) => c.id === comp)!;
  const lines = row.ingredients.split('\n');
  lines.splice(lines.findIndex((l) => l.startsWith('가상장C(가국)')), 0, '가상장C(가국) / Light Sauce');
  row.ingredients = lines.join('\n');
  assert.ok((await save_product(f, undefined, base)).ok);
  const after = await read();
  const mine = after.ingredients.filter((i) => i.name === '가상장C');
  const status = (id: string) => after.statuses.find((s) => s.entity_id === id && s.field_key === 'allergens')?.status ?? null;
  const by_en = (en: string) => mine.find((i) => i.name_en === en)!;
  assert.equal(mine.length, 3);
  assert.deepEqual([by_en('Wheat Free Sauce').id, by_en('Wheat Free Sauce').allergens, status(one.id)], [one.id, ['대두'], 'confirmed']);
  assert.deepEqual([by_en('Sauce with Wheat').id, by_en('Sauce with Wheat').allergens, status(two.id)], [two.id, ['대두', '밀'], 'confirmed']);
  const added = by_en('Light Sauce');
  assert.equal([one.id, two.id].includes(added.id), false);
  assert.deepEqual(added.allergens ?? [], []);
  assert.notEqual(status(added.id), 'confirmed');
});

test('8차: 오차(±)가 붙은 영양값은 숫자로 넣지 않는다', async () => {
  const { label_amount, NUMBER_RANGE } = await import('@/features/products/form');
  for (const s of ['10 ± 2 mg', '10±2mg', '10 +/- 2 mg', '10 +- 2 mg']) assert.ok(NUMBER_RANGE.test(s), s);
  assert.equal(NUMBER_RANGE.test('10 mg'), false);
  assert.equal(label_amount('sodium_mg', '나트륨 10 ± 2 mg'), null);
  assert.equal(label_amount('sodium_mg', '나트륨 10 mg'), '10');
});

test('8차: 붙여 쓴 묶음 수(100gx2 ⇄ 100gx3)도 다른 제품으로 본다', async () => {
  const { similar_name } = await import('@/features/products/word_check');
  assert.equal(similar_name('가상떡볶이 100gx3', '가상떡볶이 100gx2'), false);
  assert.equal(similar_name('가상떡볶이 100g x 3', '가상떡볶이 100gx2'), false);
  assert.equal(similar_name('가상떡볶이 100gx2', '가상떡볶이 100g × 2'), true);
  assert.equal(similar_name('가상 Mix 떡볶이 100g', '가상 Mix 떡볶이 100g'), true);
});

test('8차: 판독 불가가 몰려 빼는 조각이라도 또렷한 제품명 줄은 남겨 다른 제품 판정에 쓴다', async () => {
  const { drop_heavy_pieces } = await import('@/features/products/read_compare');
  const text = '[조각 1]\n완제품명: 가상 떡볶이 100g × 3\n조리 설명: [판독 불가]\n포장 재질: [판독 불가]\n기타 표시: [판독 불가]\n\n[조각 2]\n소비기한: 6개월';
  const r = drop_heavy_pieces(text);
  assert.deepEqual(r.dropped.map((x) => x.piece), [1]);
  assert.match(r.text, /완제품명: 가상 떡볶이 100g × 3/);
  assert.doesNotMatch(r.text, /조리 설명|포장 재질/);
  assert.match(r.text, /소비기한: 6개월/);
  // 제품명 줄이 판독 불가이면 남기지 않는다
  assert.doesNotMatch(drop_heavy_pieces(text.replace('가상 떡볶이 100g × 3', '[판독 불가]')).text, /완제품명/);
});

test('8차: 이름표 없는 제목 줄도 등록된 제품과 규격 · 맛만 다르면 남기고, 앞에 쓴 묶음 수(2x100g)도 가린다', async () => {
  const { drop_heavy_pieces } = await import('@/features/products/read_compare');
  const { similar_name, other_variant_name } = await import('@/features/products/word_check');
  const text = '[조각 1]\n가상 떡볶이 100g × 3\n내용량 300g\n조리 설명: [판독 불가]\n포장 재질: [판독 불가]\n기타 표시: [판독 불가]\n\n[조각 2]\n소비기한: 6개월';
  const r = drop_heavy_pieces(text, ['가상 떡볶이 100g × 2', null]);
  assert.match(r.text, /가상 떡볶이 100g × 3/);
  assert.doesNotMatch(r.text, /내용량 300g/);
  assert.match(drop_heavy_pieces(text).text, /가상 떡볶이 100g × 3/);   // 12/10 PR #50: 등록 이름을 모르면 제목처럼 보이는 줄(규격 · 맛)을 남겨, 나중에 등록 이름과 견줄 수 있게 한다
  assert.doesNotMatch(drop_heavy_pieces(text).text, /내용량 300g/);
  assert.equal(other_variant_name('가상 떡볶이 순한맛', '가상 떡볶이 매운맛'), true);
  assert.equal(other_variant_name('가상 떡볶이 100g × 2', '가상 떡볶이 100gx2'), false);
  assert.equal(similar_name('가상떡볶이 3x100g', '가상떡볶이 2x100g'), false);
  assert.equal(similar_name('가상떡볶이 2x100g', '가상떡볶이 100g × 2'), true);
  assert.equal(similar_name('가상떡볶이 100g 3봉', '가상떡볶이 100g 2봉'), false);
  assert.equal(similar_name('가상떡볶이 100g 3ea', '가상떡볶이 100g 2ea'), false);
});

// ---- 9차 (정현님 8차 재확인 8a77341) ----
const { allergen_entries, allergen_line } = await import('@/features/products/form');
/** 입력 화면(AllergenChecks)이 하는 대로: 지금 줄 순서의 키에, 영문명까지 든 줄(full)과 함께 적는다 */
function type_allergen(text: string, comp_id: string, checks: Record<string, unknown> | undefined, name: string, value: string) {
  const list = parse_ingredients(text, comp_id, []);
  const found = allergen_entries(list, checks as never);
  const out = Object.fromEntries([...found.values()].flatMap(({ key, entry }) => (entry ? [[key, entry]] : [])));
  const row = list.find((i) => i.name === name)!;
  const hit = found.get(row.id)!; const line = allergen_line(row);
  return { ...out, [hit.key]: { allergens: value, none: false, confirmed_line: line, line, full: hit.full } };
}
async function unsaved(name: string, first: string, then: (text: string) => string) {
  const base = to_form(await read());
  const f = structuredClone(base); const c = f.comps[0];
  c.ingredients += `\n${first}`;
  c.allergen_checks = type_allergen(c.ingredients, c.id, c.allergen_checks, name, '대두, 밀') as never;
  c.ingredients = then(c.ingredients);
  assert.ok((await save_product(f, undefined, base)).ok);
  const after = await read();
  return after.ingredients.filter((i) => i.component_id === c.id && i.name === name).sort((a, b) => a.seq - b.seq)
    .map((i) => ({ en: i.name_en, origin: i.origin, allergens: i.allergens ?? [], status: after.statuses.find((s) => s.entity_id === i.id && s.field_key === 'allergens')?.status ?? 'missing' }));
}

test('9차: 저장 전에 적은 알레르기는 같은 이름 줄을 앞에 넣어도 원래 줄에 남고 새 줄은 확인 전이다', async () => {
  const rows = await unsaved('가상장D', '가상장D(가국) / Sauce with Wheat', (t) => t.replace('가상장D(가국) / Sauce with Wheat', '가상장D(가국) / Wheat Free Sauce\n가상장D(가국) / Sauce with Wheat'));
  assert.deepEqual(rows, [{ en: 'Wheat Free Sauce', origin: '가국', allergens: [], status: 'missing' }, { en: 'Sauce with Wheat', origin: '가국', allergens: ['대두', '밀'], status: 'confirmed' }]);
});

test('9차: 앞에 줄을 넣으면서 원래 줄의 영문명 · 원산지까지 고쳐 어느 줄 값인지 알 수 없으면 확인됨으로 두지 않는다', async () => {
  const en = await unsaved('가상장E', '가상장E(가국) / With Wheat', (t) => t.replace('가상장E(가국) / With Wheat', '가상장E(가국) / Wheat Free\n가상장E(가국) / Contains Wheat'));
  assert.equal(en.some((r) => r.status === 'confirmed'), false);
  const origin = await unsaved('가상장F', '가상장F(가국) / With Wheat', (t) => t.replace('가상장F(가국) / With Wheat', '가상장F(가국) / Wheat Free\n가상장F(나국) / With Wheat'));
  assert.equal(origin.some((r) => r.status === 'confirmed'), false);
  // 10차: 같은 이름 줄이 하나뿐이어도 영문명을 고치면 값은 두고 '확인 필요' (확인됨은 줄 글자가 완전히 같을 때만)
  const only = await unsaved('가상장G', '가상장G(가국) / Soy', (t) => t.replace('가상장G(가국) / Soy', '가상장G(가국) / Soy Sauce'));
  assert.deepEqual(only, [{ en: 'Soy Sauce', origin: '가국', allergens: ['대두', '밀'], status: 'needs_check' }]);
});

test('9차: 상위 원료 이름만 고쳐도 하위 원료에 적어 둔 알레르기가 사라지지 않는다 (11차: 값은 남고 다시 확인)', async () => {
  const base = to_form(await read());
  const f = structuredClone(base); const c = f.comps[0];
  c.ingredients += '\n가상소스H(가국) [가상장H(가국)]';
  const list = parse_ingredients(c.ingredients, c.id, []);
  const kid = list.find((i) => i.name === '가상장H')!; const hit = allergen_entries(list, c.allergen_checks).get(kid.id)!;
  c.allergen_checks = { ...c.allergen_checks, [hit.key]: { allergens: '대두, 밀', none: false, confirmed_line: allergen_line(kid), line: allergen_line(kid), full: hit.full } };
  assert.ok((await save_product(f, undefined, base)).ok);
  const base2 = to_form(await read());
  const f2 = structuredClone(base2);
  f2.comps[0].ingredients = f2.comps[0].ingredients.replace('가상소스H(가국)', '가상소스H2(가국)');
  assert.ok((await save_product(f2, undefined, base2)).ok);
  const after = await read();
  const row = after.ingredients.find((i) => i.name === '가상장H')!;
  // 11차: 상위 원료 줄이 달라지면 하위 원료도 값은 두고 '확인 필요' (확인됨은 줄 글자와 상위 원료 줄 글자가 모두 그대로일 때만)
  assert.deepEqual([row.allergens, after.statuses.find((s) => s.entity_id === row.id && s.field_key === 'allergens')?.status], [['대두', '밀'], 'needs_check']);
});

test('9차: 빼는 사진 조각의 품목명 · 띄어 쓴 제품명 줄을 남기고, 이름표 없는 다른 규격 제목이면 자료를 읽지 않는다', async () => {
  const { drop_heavy_pieces, variant_title } = await import('@/features/products/read_compare');
  const { other_variant_name } = await import('@/features/products/word_check');
  const { read_material } = await import('@/features/products/save');
  const unclear = '조리 설명: [판독 불가]\n포장 재질: [판독 불가]\n기타 표시: [판독 불가]\n';
  for (const head of ['품목명: ', '제품명 ', '상품명: ', '- 완제품명 : ']) {
    assert.match(drop_heavy_pieces(`[조각 1]\n${head}가상 떡볶이 100g × 3\n${unclear}\n[조각 2]\n소비기한: 6개월`).text, /가상 떡볶이 100g × 3/, head);
  }
  const mine = '가상 떡볶이 100g × 2';
  // 같은 종류 규격이 겹치지 않을 때만 다른 제품. 포장 단위가 더 붙은 것 · 총량을 같이 적은 것은 같은 제품일 수 있다
  assert.deepEqual(['가상 떡볶이 100g × 3', '가상 떡볶이 150g × 2', '가상 떡볶이 100g × 2 × 16팩', '가상 떡볶이 200g (100g × 2)', '가상 떡볶이 100g', '가상 떡볶이'].map((l) => other_variant_name(l, mine)),
    [true, true, false, false, false, false]);
  assert.equal(variant_title('상품명: 가상 떡볶이 100g × 3\n소비기한: 6개월', [mine]), '가상 떡볶이 100g × 3');
  assert.equal(variant_title('가상 떡볶이 100g × 2\n가상 떡볶이 100g × 3', [mine]), null);        // 두 규격을 같이 적은 자료
  assert.equal(variant_title('가상 떡볶이 100g × 3', ['새 제품']), null);                          // 새 등록
  const f = to_form(await read()); f.p.name_ko = mine; f.p.name_en = ''; f.p.date_period = '';
  const text = `가상 떡볶이 100g × 3\n구성품: ${f.comps[0].name}\n소비기한: 6개월`;
  const blocked = await read_material({ form: f }, text, {}, '포장사진.jpg', undefined, true, false);
  assert.deepEqual([blocked.changes.length, blocked.excluded_kind], [0, 'product']);
  const trusted = await read_material({ form: f }, text, {}, '포장사진.jpg', undefined, true, true);     // '이 제품 자료가 맞아요'
  assert.ok(trusted.changes.some((c) => c.key.endsWith(':date_period')));
  const carton = await read_material({ form: f }, text.replace('× 3', '× 2 × 16팩'), {}, '포장사진.jpg', undefined, true, false);
  assert.equal(carton.excluded_reason, undefined);
});

test('9차: 칸 값 줄의 [판독 불가: 후보]는 이름표가 무엇이든 풀지 않고, 둘째 판독만 자신 없어도 표시를 남긴다', async () => {
  const { relax_unclear, merge_reads } = await import('@/features/products/read_compare');
  const m = (seen: string) => `[판독 불가](보이는 글자: ${seen})`;
  for (const line of [`제조국: ${m('베트남')}`, `Country of origin: ${m('Vietnam')}`, `- 원산국 : ${m('태국')}`, `수입자: ${m('가상무역')}`, `${m('베트남')}산 쌀을 사용했습니다`,
    `이 제품은 ${m('대두')}를 사용한 시설에서 제조`, `${m('가상컵떡')}`, `맛있는 ${m('가상떡')}`]) assert.equal(relax_unclear(line).text, line, line);
  // 조리법 · 주의 문장은 전처럼 푼다 (12/9 채채 결정)
  for (const line of [`끓는 물에 ${m('넣고')} 잘 저어 주세요`, `조리방법: 끓는 물에 ${m('넣고')} 저어 주세요`, `주의: ${m('뜨거우니')} 조심하세요`]) assert.equal(relax_unclear(line).relaxed, 1, line);
  assert.equal(merge_reads('제조국: 베트남', `제조국: ${m('베트남')}`).text, `제조국: ${m('베트남')}`);
  assert.equal(merge_reads(`제조국: ${m('베트남')}`, '제조국: 베트남').text, `제조국: ${m('베트남')}`);
  assert.equal(merge_reads('제조국: 베트남', '제조국: 베트남').text, '제조국: 베트남');
  assert.match(merge_reads('제조국: 베트남', '제조국: 태국').text, /\[판독 불가\]/);
  assert.match(merge_reads('베트남산 쌀 사용', '태국산 쌀 사용').text, /\[판독 불가\]/);
});

test('9차: 추가 영양성분 · 숫자 칸도 오차가 붙으면 넣지 않고, 근거를 잘라 적어도 자료 줄에서 오차를 찾는다', async () => {
  const { import_value_issue, widen_nutrition_evidence, extra_nutrient_hold, validate_import_selection } = await import('@/features/products/import_validation');
  const { pallet_carton_count } = await import('@/features/products/packaging_values');
  const { NUMBER_RANGE } = await import('@/features/products/form');
  for (const s of ['칼슘 100 ± 5 mg', '칼슘 100 mg ± 5%', '칼슘 100 +/- 5 mg', '칼슘 95~105 mg', '칼슘 100 mg 미만']) assert.equal(extra_nutrient_hold('칼슘', s), true, s);
  assert.equal(extra_nutrient_hold('칼슘', '칼슘 100 mg'), false);
  assert.equal(extra_nutrient_hold('철', '철 2 mg, 아연 1 mg 미만'), false);       // 옆 항목의 조건은 보지 않는다
  for (const s of ['10 ∓ 2', '10 ＋/－ 2', '10 mg (오차 2)']) assert.ok(NUMBER_RANGE.test(s), s);
  const f = to_form(await read()); const comp = f.comps[0];
  const mk = (key: string, value: string, evidence: string, extra?: object) => ({ key, scope: comp.name, label: '', current: null, value, answer: '', evidence, ...(extra ? { extra_nutrient: extra } : {}) }) as never;
  const material = '100g당\n나트륨 10 mg ± 2\n칼슘 100 mg ± 5%\n당류 3 g';
  const widened = widen_nutrition_evidence([
    mk(`component:${comp.id}:nutrition.sodium_mg`, '10', '나트륨 10 mg'),
    mk(`component:${comp.id}:additional_nutrition.calcium`, '100 mg (100g당)', '칼슘 100 mg', { name: '칼슘', value: 100, unit: 'mg', basis: '100g', source: '가상 자료' }),
    mk(`component:${comp.id}:nutrition.sugar_g`, '3', '당류 3 g')], [material]);
  assert.deepEqual(widened.map((c) => c.evidence), ['나트륨 10 mg ± 2', '칼슘 100 mg ± 5%', '당류 3 g']);
  assert.deepEqual(validate_import_selection(structuredClone(f), [widened]).accepted[0].map((c) => c.key.split(':')[2]), ['nutrition.sugar_g']);
  for (const [field, value] of [['ctn_gross_kg', '3.58 ± 0.1 kg'], ['units_per_ctn', '16 ± 1'], ['pallet_ctn_count', '28 ± 2 CTN'], ['unit_weight_g', '100 +/- 3 g'], ['net_content_value', '200 ± 5 g']]) {
    assert.match(import_value_issue(mk(`product:p:${field}`, value, '')) ?? '', /오차/, field);
  }
  assert.match(import_value_issue(mk('product:p:pallet_ctn_count', '2 CTN', '팔레트 적재: 28 ± 2 CTN')) ?? '', /오차/);   // 오차 쪽 숫자를 값으로 고른 경우
  assert.equal(import_value_issue(mk('product:p:pallet_ctn_count', '28 CTN', '팔레트 적재: 28 CTN')), undefined);
  assert.equal(pallet_carton_count('28 ± 2 CTN'), null);
  assert.equal(pallet_carton_count('28 CTN'), 28);
});
