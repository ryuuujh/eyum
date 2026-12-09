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
  assert.doesNotMatch(drop_heavy_pieces(text).text, /가상 떡볶이 100g × 3/);   // 등록 이름을 모르면 이름표 있는 줄만
  assert.equal(other_variant_name('가상 떡볶이 순한맛', '가상 떡볶이 매운맛'), true);
  assert.equal(other_variant_name('가상 떡볶이 100g × 2', '가상 떡볶이 100gx2'), false);
  assert.equal(similar_name('가상떡볶이 3x100g', '가상떡볶이 2x100g'), false);
  assert.equal(similar_name('가상떡볶이 2x100g', '가상떡볶이 100g × 2'), true);
  assert.equal(similar_name('가상떡볶이 100g 3봉', '가상떡볶이 100g 2봉'), false);
  assert.equal(similar_name('가상떡볶이 100g 3ea', '가상떡볶이 100g 2ea'), false);
});
