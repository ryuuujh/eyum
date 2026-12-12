// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_hs_reader_1212_test.mts
// 12/12 PR #60 올리기 전 점검. 규칙: 팀 DB의 HS 코드표 상태(버전 · 알림 · 물품 수)는 서버 키로 읽으므로, 로그인한 팀원이 아니면 DB를 부르지 않는다.
// 가상 주소 · 가상 키만 쓴다 (실제 연결 없음: fetch를 가로채 어디로 가는지만 본다)
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://virtual-team.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'virtual-publishable';
process.env.PRODUCT_WRITE_SERVICE_KEY = 'virtual-service';
const calls: string[] = [];
globalThis.fetch = (async (input: unknown) => {
  calls.push(String(input instanceof Request ? input.url : input));
  return new Response(JSON.stringify({ active: null, versions: [], notices: [{ id: 'n1', message: '가상 알림' }], items: { food: 3, accessory: 2, withoutReview: 0, needsReview: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
const H = await import('@/features/products/hs_data');
const { ProductReadBlocked, product_read_status } = await import('@/features/products/data');

test('팀 DB: 로그인 토큰이 없으면 코드표 상태를 읽지 않는다 (DB 요청 0번, 401로 바뀌는 오류)', async () => {
  calls.length = 0;
  const e = await H.get_hs_data_status().then(() => null, (e: unknown) => e);
  assert.ok(e instanceof ProductReadBlocked, '로그인 없이 상태가 읽힘');
  assert.equal(product_read_status(e), 401);
  assert.deepEqual(calls.filter((u) => u.includes('/rpc/')), [], 'DB 함수가 불림');
});

test('팀 DB: 로그인 토큰이 없으면 다시 확인할 HS 물품도 읽지 않는다', async () => {
  calls.length = 0;
  const e = await H.get_hs_review_items().then(() => null, (e: unknown) => e);
  assert.ok(e instanceof ProductReadBlocked);
  assert.deepEqual(calls.filter((u) => u.includes('/rpc/')), []);
});

test('팀 DB: 제품 담당자가 아니면 알림 처리 · 새 코드표 적용이 막힌다', async () => {
  assert.equal(typeof await H.hs_write_blocked(), 'string');
});

test('로컬 DB(127.0.0.1): 전처럼 로그인 확인 없이 읽는다', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:55321';
  delete process.env.PRODUCT_WRITE_SERVICE_KEY;
  calls.length = 0;
  const s = await H.get_hs_data_status();
  assert.equal(s?.items.food, 3);
  assert.equal(calls.filter((u) => u.includes('/rpc/hs_data_action')).length, 1);
  assert.equal(await H.hs_write_blocked(), null);
});
