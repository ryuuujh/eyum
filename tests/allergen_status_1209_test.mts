// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/allergen_status_1209_test.mts
// 12/9 라벨 담당 요청: 원재료 줄마다 알레르기 확인 상태 (가상 값만)
import assert from 'node:assert/strict';
import test from 'node:test';
import { allergen_key, allergen_status, to_form, to_rows } from '@/features/products/form';
import { to_shared } from '@/features/products/share';
import * as S from '@/features/products/sample';
import type { FieldStatus, Ingredient } from '@/features/products/types';

const pc = S.sample_links.filter((l) => l.product_id === S.sample_products[0].id).sort((a, b) => a.sort_order - b.sort_order);
const comp_id = pc[0].component_id;
const ing = (x: Partial<Ingredient>): Ingredient => ({ id: 'x', component_id: comp_id, parent_id: null, seq: 1, name: '', name_en: null, origin: null, is_organic: false,
  is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null, ...x });
const rice = ing({ id: 'ing-rice', name: '쌀', origin: '가상국' });
const soy = ing({ id: 'ing-soy', seq: 2, name: '간장', allergens: ['대두', '밀'] });
const salt = ing({ id: 'ing-salt', parent_id: 'ing-soy', seq: 1, name: '정제염' });
const st = (id: string, status: FieldStatus['status']): FieldStatus => ({ id: `s-${id}`, entity_type: 'ingredient', entity_id: id, field_key: 'allergens', status,
  wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: '2026-12-01T00:00:00Z' });
const detail = (statuses: FieldStatus[], list = [rice, soy, salt]) => ({
  product: S.sample_products[0], exportInfo: null, packaging: [], labelTexts: [],
  components: pc.map((l) => ({ component: S.sample_components.find((c) => c.id === l.component_id)!, nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  ingredients: [...list, ...S.sample_ingredients.filter((i) => i.component_id !== comp_id && pc.some((l) => l.component_id === i.component_id))],
  statuses,
}) as never;
const allergen_rows = (r: ReturnType<typeof to_rows>) => Object.fromEntries(r.statuses.filter((s) => s.entity_type === 'ingredient' && ['ing-rice', 'ing-soy', 'ing-salt'].includes(s.entity_id) || (s.entity_type === 'ingredient' && r.ingredients.find((i) => i.id === s.entity_id)?.component_id === comp_id)).map((s) => [r.ingredients.find((i) => i.id === s.entity_id)!.name, s.status]));

test('저장된 상태를 입력칸으로 읽고, 손대지 않으면 같은 상태를 다시 보낸다 (원재료 행은 저장 때 지웠다 다시 넣음)', () => {
  const d = detail([st('ing-rice', 'not_applicable'), st('ing-soy', 'confirmed')]);
  const f = to_form(d);
  const c = f.comps.find((x) => x.id === comp_id)!;
  { const { allergens, none, confirmed_line, line } = c.allergen_checks![allergen_key(null, '쌀')];
    assert.deepEqual({ allergens, none, confirmed_line, line }, { allergens: '', none: true, confirmed_line: '쌀(가상국)', line: '쌀(가상국)' }); }
  assert.deepEqual(c.allergen_checks![allergen_key(null, '간장')].allergens, '대두, 밀');
  // 상태 줄 없는 하위 원료 → 비어 있음
  assert.equal(allergen_status(c.allergen_checks![allergen_key('간장', '정제염')], '정제염'), 'missing');
  c.manufacturer_name = '가상 제조사';
  const r = to_rows(f, d);
  assert.deepEqual(allergen_rows(r), { 쌀: 'not_applicable', 간장: 'confirmed' });
  assert.deepEqual(r.ingredients.find((i) => i.id === 'ing-soy')!.allergens, ['대두', '밀']);
});

test('알레르기를 적으면 확인됨, 없음 확인은 해당 없음, 원재료를 고치면 확인 필요', () => {
  const d = detail([st('ing-rice', 'not_applicable'), st('ing-soy', 'confirmed')]);
  const f = to_form(d);
  const c = f.comps.find((x) => x.id === comp_id)!;
  // 쌀 원산지를 고치고, 정제염에 '없음 확인'
  c.ingredients = c.ingredients.replace('쌀(가상국)', '쌀(다른국)');
  c.allergen_checks![allergen_key('간장', '정제염')] = { allergens: '', none: true, confirmed_line: '정제염' };
  const r = to_rows(f, d);
  assert.deepEqual(allergen_rows(r), { 쌀: 'needs_check', 간장: 'confirmed', 정제염: 'not_applicable' });
  // 같은 이름이라 행 ID는 그대로
  assert.equal(r.ingredients.find((i) => i.name === '쌀')!.id, 'ing-rice');
  // 새 원재료에 알레르기를 적음
  c.ingredients += '\n가상 가루';
  c.allergen_checks![allergen_key(null, '가상 가루')] = { allergens: '밀, 대두', none: false, confirmed_line: '가상 가루' };
  const r2 = to_rows(f, d);
  const added = r2.ingredients.find((i) => i.name === '가상 가루')!;
  assert.deepEqual(added.allergens, ['밀', '대두']);
  assert.equal(r2.statuses.find((s) => s.entity_id === added.id)!.status, 'confirmed');
});

test('라벨 통로: 원재료 · 하위 원료마다 allergen_status', () => {
  const d = detail([st('ing-rice', 'not_applicable'), st('ing-salt', 'confirmed')]);
  const shared = to_shared(d, { for: '라벨' });
  const list = shared.components.find((c) => c.id === comp_id)!.ingredients;
  assert.equal(list[0].allergen_status, 'not_applicable');
  // 상태 줄 없이 알레르기만 적힌 옛 값 → 확인 필요
  assert.equal(list[1].allergen_status, 'needs_check');
  assert.equal(list[1].children[0].allergen_status, 'confirmed');
  // 아무것도 없으면 비어 있음
  const none = to_shared(detail([]), { for: '라벨' }).components.find((c) => c.id === comp_id)!.ingredients;
  assert.equal(none[0].allergen_status, 'missing');
});
