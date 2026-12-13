// node --no-warnings --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/products_ux_1212_test.mts
// 12/12 채채: 휴지통 영구 삭제 · 휴지통 제품의 구성품 불러오기 제외 · 완제품 품목보고번호 필수 · 주의 항목만 보기. 예시 데이터 모드, 가상 값만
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

test('주의 항목만 보기: 주의 문구가 붙은 줄만 고르고, 한 번에 체크하는 함수는 없다', () => {
  const rows = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  const hold = { b: '처음 보는 주의 문구', d: H.NAME_HOLD, c: '' };
  assert.deepEqual(H.caution_rows(rows, hold).map((r) => r.key), ['b', 'd']);
  assert.deepEqual(H.caution_rows(rows, {}), []);
  assert.equal(rows.length, 4);   // 원래 목록은 그대로
  assert.equal('bulk_caution' in H, false);
});

test('영구 삭제: DB 함수가 없는 DB에서는 지우지 않고 막는다 (옛 방식으로 돌아가지 않음)', async () => {
  const { purge_trashed, PurgeNotReady } = await import('@/features/products/history');
  for (const code of ['PGRST202', '42883']) {
    const calls: string[] = [];
    const client = { rpc: async (name: string) => { calls.push(name); return { error: { code, message: 'function not found' } }; }, from: () => { calls.push('from'); throw new Error('must not read'); } };
    await assert.rejects(purge_trashed('demo-x', client as never), PurgeNotReady);
    assert.deepEqual(calls, ['purge_trashed_product']);   // delete_product도, 따로 확인하는 조회도 부르지 않는다
  }
  const gone = { rpc: async () => ({ error: { code: 'P0001', message: 'Product not in trash' } }) };
  await assert.rejects(purge_trashed('demo-x', gone as never), /not in trash/i);
  const ok: string[] = [];
  await purge_trashed('demo-x', { rpc: async (name: string) => { ok.push(name); return { error: null }; } } as never);
  assert.deepEqual(ok, ['purge_trashed_product']);
});
