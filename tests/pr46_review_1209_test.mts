// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review_1209_test.mts
// 12/9 PR #46 리뷰(정현님): 영문명 쉼표로 하위 원재료가 갈라짐 · 1.5g 자료가 15g 제품에 들어감 · 금지 보관 문구 · 인증 서버 일시 장애 (가상 값만)
import assert from 'node:assert/strict';
import test from 'node:test';
import { to_form, to_rows, storage_condition_of, parse_ingredients, ingredients_text } from '@/features/products/form';
import { same_product_name } from '@/features/products/extract';
import { import_value_issue } from '@/features/products/import_validation';
import { ProductReadBlocked, product_read_status } from '@/features/products/data';
import * as S from '@/features/products/sample';
import type { Change } from '@/features/products/change';
import type { Ingredient } from '@/features/products/types';

const pc = S.sample_links.filter((l) => l.product_id === S.sample_products[0].id).sort((a, b) => a.sort_order - b.sort_order);
const comp_id = pc[0].component_id;
const parent: Ingredient = { id: 'ing-parent', component_id: comp_id, parent_id: null, seq: 1, name: '혼합분말', name_en: 'Mixed powder', origin: null, is_organic: false, is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null };
const child: Ingredient = { ...parent, id: 'ing-child', parent_id: 'ing-parent', name: '탈지분유', name_en: 'Milk, nonfat dry', allergens: ['우유'] };
// 12/9 2차 리뷰: 탈지분유 다음에 영문 이름만 있는 원료(TVP, 대두 알레르기)
const tvp: Ingredient = { ...parent, id: 'ing-tvp', parent_id: 'ing-parent', seq: 2, name: 'TVP', name_en: null, origin: '대두', allergens: ['대두'] };
const before = {
  product: S.sample_products[0], exportInfo: null, packaging: [], labelTexts: [],
  components: pc.map((l) => ({ component: S.sample_components.find((c) => c.id === l.component_id)!, nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  ingredients: [parent, child, tvp], statuses: [],
} as never;

test('① 제조사만 고쳐도 영문명에 쉼표가 있는 하위 원재료 한 건이 그대로 남는다', () => {
  const f = to_form(before);
  const c = f.comps.find((x) => x.id === comp_id)!;
  assert.equal(c.ingredients, '혼합분말 / Mixed powder [탈지분유 / "Milk, nonfat dry", TVP(대두)]');
  c.manufacturer = '가상 제조사';
  const rows = to_rows(f, before).ingredients.filter((i) => i.component_id === comp_id);
  assert.equal(rows.length, 3);
  const kid = rows.find((i) => i.id === 'ing-child')!;
  assert.deepEqual([kid.id, kid.parent_id, kid.name, kid.name_en, kid.allergens], ['ing-child', 'ing-parent', '탈지분유', 'Milk, nonfat dry', ['우유']]);
  const t2 = rows.find((i) => i.name === 'TVP')!;
  assert.deepEqual([t2.id, t2.parent_id, t2.origin, t2.allergens, t2.seq], ['ing-tvp', 'ing-parent', '대두', ['대두'], 2]);
  // 원재료 칸 상태가 바뀌지 않음 (영문명 비교도 쉼표에서 안 끊김)
  const st = to_rows(f, before).statuses.filter((s) => s.field_key === 'ingredients' && s.entity_id === comp_id);
  assert.equal(st.length, 0);
});

test('① 한글 이름이 있는 다음 원료는 따로 나뉜다', () => {
  const list = parse_ingredients('설탕 [탈지분유 / Milk, nonfat dry, 소금 / Salt, 정제염]', 'c', []);
  assert.deepEqual(list.map((i) => [i.name, i.name_en]), [['설탕', null], ['탈지분유', 'Milk, nonfat dry'], ['소금', 'Salt'], ['정제염', null]]);
  assert.equal(ingredients_text(list), '설탕 [탈지분유 / "Milk, nonfat dry", 소금 / Salt, 정제염]');
  // 따옴표 없이 붙여넣어도 대문자로 시작하는 다음 원료(TVP)는 따로
  const pasted = parse_ingredients('혼합분말 [탈지분유 / Milk, nonfat dry, TVP, Soy lecithin / 대두레시틴]', 'c', []);
  assert.deepEqual(pasted.map((i) => [i.name, i.name_en]), [['혼합분말', null], ['탈지분유', 'Milk, nonfat dry'], ['TVP', null], ['Soy lecithin', '대두레시틴']]);
  // 따옴표로 적은 영문명은 다시 읽어도 그대로
  assert.deepEqual(parse_ingredients('설탕 [탈지분유 / "Milk, Nonfat Dry", TVP]', 'c', []).map((i) => i.name_en), [null, 'Milk, Nonfat Dry', null]);
});

test('② 소수점 규격: 1.5g 자료는 15g 제품과 다른 제품', () => {
  assert.equal(same_product_name('시험용 분말 1.5g', '시험용 분말 15g'), false);
  assert.equal(same_product_name('시험용 분말 1g', '시험용 분말 15g'), false);
  assert.equal(same_product_name('시험용 분말 15g', '시험용 분말 15g'), true);
  assert.equal(same_product_name('시험용 분말 1.5g', '시험용 분말'), true);
  assert.equal(same_product_name('시험용 분말 1,5g', '시험용 분말 1.5g'), true);
  assert.equal(same_product_name('CUP-TOTTEOK', 'Cup Totteok'), true);
});

const c = (key: string, value: string) => ({ key, value, current: null, label: key, scope: '', answer: '' }) as Change;
test('③ 금지한 보관 조건으로 정하지 않고 확인 대상으로 남긴다', () => {
  for (const v of ['냉동 금지', 'Do not refrigerate', '냉장 보관하지 마십시오', 'Do not freeze', 'Never freeze', '냉동하지 마세요',
    '냉동 보관하지 않습니다', 'Do not store at room temperature', '상온에 두지 마세요', '냉동하면 안 됩니다', 'Not suitable for freezing', 'Avoid storing in ambient conditions']) {
    assert.equal(storage_condition_of(v), null, v);
    assert.ok(import_value_issue(c('product:p:storage_condition', v)), v);
  }
  assert.equal(storage_condition_of('냉장 보관, 냉동 금지'), '냉장');
  assert.equal(storage_condition_of('Store at room temperature. Do not refrigerate.'), '상온');
  assert.equal(storage_condition_of('냉장 보관'), '냉장');
  assert.equal(storage_condition_of('Keep frozen'), '냉동');
  assert.equal(storage_condition_of('상온 보관 / 개봉 후 냉장'), null);
  assert.equal(storage_condition_of('냉장 보관 (상온 보관하지 마십시오)'), '냉장');
  assert.equal(storage_condition_of('Keep refrigerated. Do not store at room temperature.'), '냉장');
  assert.equal(storage_condition_of('Keep frozen, do not refreeze after thawing'), '냉동');
  assert.equal(storage_condition_of('직사광선을 피해 상온 보관'), '상온');
});

test('인증 서버 일시 장애는 503, 로그인 · 팀원은 401 · 403', () => {
  assert.equal(product_read_status(new ProductReadBlocked('unavailable')), 503);
  assert.equal(product_read_status(new ProductReadBlocked('login')), 401);
  assert.equal(product_read_status(new ProductReadBlocked('member')), 403);
});

test('인증 서버 응답이 500이면 unavailable, 401이면 login, 연결 실패도 unavailable (가짜 응답)', async () => {
  const keep = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, fetch: globalThis.fetch };
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://stub-team-db.example';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'stub-key';
  let mode: 500 | 401 | 'down' | 'member' = 500;
  globalThis.fetch = (async () => {
    if (mode === 'down') throw new TypeError('fetch failed');
    if (mode === 'member') return new Response(JSON.stringify({ id: 'u1', aud: 'authenticated', app_metadata: { eyum_member: true }, user_metadata: {}, created_at: '' }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ code: mode, msg: 'x' }), { status: mode, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const { team_reader_check } = await import('@/features/products/data');
    assert.equal(await team_reader_check('tok'), 'unavailable');
    mode = 401; assert.equal(await team_reader_check('tok'), 'login');
    mode = 'down'; assert.equal(await team_reader_check('tok'), 'unavailable');
    mode = 'member'; assert.equal(await team_reader_check('tok'), 'ok');
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = keep.url; process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = keep.key; globalThis.fetch = keep.fetch;
    if (keep.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (keep.key === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }
});
