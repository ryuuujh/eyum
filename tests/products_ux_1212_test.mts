// node --no-warnings --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/products_ux_1212_test.mts
// 12/12 채채: 휴지통 영구 삭제 · 휴지통 제품의 구성품 불러오기 제외 · 완제품 품목보고번호 필수 · 주의 줄 한 번에 선택. 예시 데이터 모드, 가상 값만
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY']) delete process.env[key];
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  return next(name, context);
} });
const { get_component_library, get_product_detail, get_products } = await import('@/features/products/data');
const { delete_product, purge_product, restore_product } = await import('@/features/products/save');
const { get_trashed_products } = await import('@/features/products/history');
const { library_items } = await import('@/features/products/library');
const { build_detail_view } = await import('@/features/products/view');
const { PRODUCT_FIELDS } = await import('@/features/products/fields');
const H = await import('@/features/products/holds');
const S = await import('@/features/products/sample');

test('완제품 품목보고번호는 선택 칸이 아니고, 비어 있으면 할 일에 나온다', async () => {
  assert.equal(PRODUCT_FIELDS.find((f) => f.key === 'report_no')?.optional, undefined);
  const p = S.sample_products.find((x) => !x.report_no && x.status !== 'archived');
  assert.ok(p);
  const view = build_detail_view((await get_product_detail(p!.code))!);
  assert.ok(view.requests.some((r) => r.items.some((t) => t.def.key === 'report_no' && t.key.startsWith('product:'))));
});

test('휴지통: 휴지통 제품에만 쓰인 구성품은 불러오기 목록에서 빠지고, 되살리면 다시 보인다. 같이 쓰는 구성품은 남는다', async () => {
  const code = S.sample_products.find((p) => p.status !== 'archived')!.code;
  const before = await get_component_library();
  const mine = before.filter((l) => l.usedBy.some((u) => u.code === code));
  const own = mine.filter((l) => l.usedBy.length === 1).map((l) => l.component.id);
  const shared = mine.filter((l) => l.usedBy.length > 1).map((l) => l.component.id);
  assert.ok(own.length > 0);
  assert.equal((await delete_product(code)).ok, true);
  let ids = (await library_items()).map((l) => l.id);
  for (const id of own) assert.equal(ids.includes(id), false);
  for (const id of shared) assert.equal(ids.includes(id), true);
  assert.equal((await restore_product(code)).ok, true);
  ids = (await library_items()).map((l) => l.id);
  for (const id of own) assert.equal(ids.includes(id), true);
});

test('영구 삭제: 휴지통에 있는 제품만 지운다. 지운 뒤에는 휴지통 · 목록 · 구성품 목록 어디에도 없고 되살릴 수 없다', async () => {
  const code = S.sample_products.find((p) => p.status !== 'archived')!.code;
  const own = (await get_component_library()).filter((l) => l.usedBy.length === 1 && l.usedBy[0].code === code).map((l) => l.component.id);
  const live = await purge_product(code);
  assert.equal(live.ok, false);                                   // 휴지통에 없는 제품은 지우지 않는다
  assert.ok((await get_products()).some((p) => p.code === code));
  assert.equal((await delete_product(code)).ok, true);
  assert.ok((await get_trashed_products()).some((p) => p.code === code));
  assert.equal((await purge_product(code)).ok, true);
  assert.equal((await get_trashed_products()).some((p) => p.code === code), false);
  assert.equal(await get_product_detail(code), null);
  const left = (await get_component_library()).map((l) => l.component.id);
  for (const id of own) assert.equal(left.includes(id), false);
  assert.equal((await restore_product(code)).ok, false);
  assert.equal((await purge_product(code)).ok, false);
});

test('주의 줄 한 번에 선택: "보고 맞으면 체크" 줄만 넣고, 그 밖의 주의 줄과 처음 보는 문구는 넣지 않는다', async () => {
  const G = (await import('../src/features/products/grounding.ts')).GROUND_HOLD;
  const M = await import('../src/features/products/component_match.ts');
  const V = await import('../src/features/products/import_validation.ts');
  // 통과돼야 하는 것: 근거를 못 찾은 값 · 흐린 사진에서 읽은 값
  const ok = [G.missing, G.number('45'), G.text('가상'), G.meaning,
    '흐린 글자가 3곳인 조각(조각 2)에서 읽은 값. 사진을 보고 맞으면 체크', '흐린 글자가 12곳인 사진에서 읽은 값. 사진을 보고 맞으면 체크'];
  for (const h of ok) assert.equal(H.bulk_caution(h), true, h);
  // 막혀야 하는 것: 자리가 다른 값 · 직접 입력 · 고친 뒤 체크 · 위에서 먼저 고르는 줄 · 처음 보는 문구 · 빈 값
  const held = [undefined, '', ' ', G.other_component, G.other_product('가상 라면'), G.rival('총중량'), G.gtin,
    H.CONFLICT_HOLD, H.PENDING_HOLD, H.FLAVOR_HOLD, H.NAME_HOLD, H.TRUST_HOLD, H.UNIT_HOLD, H.COND_HOLD, H.SRC_HOLD, H.UNCLEAR_INGREDIENTS_HOLD,
    M.AUTO_MERGE_HOLD('Sauce', '가상 소스'), M.NEW_COMPONENT_HOLD('가상 고명'), V.TOLERANCE_HOLD, V.PERIOD_HOLD, V.EXTRA_HOLD,
    '같은 칸이 앞 파일에도 있음', '다른 제품(가상 라면) 자료일 가능성',
    '열량 250과 탄수화물·단백질·지방 계산(240)이 맞지 않음. 사진을 보고 확인', '나트륨 300이(가) 표의 %·열량과 맞지 않음(15%면 300). 사진을 보고 확인',
    "읽은 기준 '100g당'이 자료에 없음. 자료를 보고 직접 입력", '처음 보는 주의 문구', '맞으면 체크', '자료를 보고 맞으면 체크',
    '다른 구성품 구역에 적힌 값. 자료를 보고 맞으면 체크', `${G.missing} `, `${G.missing}\n${H.NAME_HOLD}`, `${H.NAME_HOLD} / ${G.missing}`, `${G.missing} / ${G.other_component}`, G.text("가상' / 선택한 제품명과 다름"), G.number('45 / 다른 제품')];
  for (const h of held) assert.equal(H.bulk_caution(h as string | undefined), false, String(h));
});
