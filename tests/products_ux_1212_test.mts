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

test('주의 줄 한 번에 선택: 읽을 때 붙은 주의만 넣고, 따로 골라야 하는 줄은 넣지 않는다', () => {
  assert.equal(H.bulk_caution(undefined), false);
  assert.equal(H.bulk_caution('다른 제품(가상 라면) 자료일 가능성'), true);
  assert.equal(H.bulk_caution('열량 250과 탄수화물·단백질·지방 계산(240)이 맞지 않음. 사진을 보고 확인'), true);
  for (const h of [H.CONFLICT_HOLD, H.PENDING_HOLD, H.FLAVOR_HOLD, H.NAME_HOLD, H.TRUST_HOLD, H.UNIT_HOLD, H.COND_HOLD, H.SRC_HOLD, '같은 칸이 앞 파일에도 있음']) assert.equal(H.bulk_caution(h), false);
});
