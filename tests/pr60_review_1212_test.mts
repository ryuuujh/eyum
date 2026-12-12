// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_review_1212_test.mts
// 12/12 PR #60 리뷰(정현님) 머지 전 두 가지. 가상 값만 (팀 DB · AI 연결 없음)
// 규칙 1: 조리방법 · 주의 문구를 줄로 나눌 때 글머리표만 떼고, 값의 부호(-18℃)는 그대로 둔다
// 규칙 2: 팔레트 높이 · 무게는 제품 저장 함수가 함께 쓰는 DB에서는 따로 고치지 않는다 (따로 고치면 다른 사람 저장이 되돌림). 그 전 DB에서는 변경을 차단한다
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[k];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('offline'); };
registerHooks({ resolve(name: string, context: unknown, next: (n: string, c: unknown) => unknown) {
  if (name === 'next/cache' || name === 'next/cache.js') return { shortCircuit: true, url: 'data:text/javascript,export function revalidatePath(){}' };
  return next(name, context);
} } as never);
const { split_steps } = await import('@/features/products/step_lines');
const { persist } = await import('@/features/products/persist');

test('규칙 1: 줄 앞 부호는 남고 글머리표 · 번호만 떨어진다', () => {
  const keep = ['-18℃ 이하 보관', '-18°C 이하에서 냉동 보관', '-5℃~0℃ 보관', '–18℃ 이하 보관', '-18 ℃ 이하', '-0.5℃ 이상에서 해동 금지', '−18℃ 이하 보관', '+4℃ 이하 냉장', '-20도 이하 보관', '18℃ 이하 보관', '2.5분간 끓임', '-40℉ 이하'];
  for (const line of keep) {
    assert.deepEqual(split_steps(line), [line], line);
    assert.deepEqual(split_steps(`개봉 후 주의\n${line}`), ['개봉 후 주의', line], line);
    assert.deepEqual(split_steps(`- ${line}\n• ${line}\n1. ${line}\n2) ${line}\n① ${line}`), [line, line, line, line, line], line);
  }
  const strip: [string, string][] = [['- 직사광선을 피함', '직사광선을 피함'], ['• 냉동 보관', '냉동 보관'], ['· 냉동 보관', '냉동 보관'], ['1. 물을 붓는다', '물을 붓는다'], ['2) 3분간 끓인다', '3분간 끓인다'], ['③ 소스를 넣는다', '소스를 넣는다'], ['– 어린이 손이 닿지 않는 곳', '어린이 손이 닿지 않는 곳']];
  for (const [line, want] of strip) assert.deepEqual(split_steps(`머리말\n${line}`), ['머리말', want], line);
});

type Call = string;
function fake(features: unknown, calls: Call[]) {
  return {
    from(table: string) {
      return {
        select: () => ({ limit: async () => { calls.push(`select ${table}`); return { error: null }; } }),
        update: (data: Record<string, unknown>) => ({ eq: async () => { calls.push(`update ${table} ${JSON.stringify(data)}`); return { error: null }; } }),
      };
    },
    async rpc(name: string) {
      calls.push(`rpc ${name}`);
      if (name === 'product_save_features') return features === null ? { data: null, error: { code: 'PGRST202', message: 'not found' } } : { data: features, error: null };
      return { data: null, error: null };
    },
  } as never;
}
const rows = (exportInfo: Record<string, unknown> | null) => ({ product: { id: 'p1' }, components: [], links: [], ingredients: [], nutrition: [], packaging: [], labelTexts: [], exportInfo, statuses: [] }) as never;

test('규칙 2: 팔레트 변경과 삭제는 제품과 함께 저장할 수 있을 때만 허용한다', async () => {
  for (const old of [null, [], ['other']]) {
    for (const values of [{ pallet_h_cm: 15, pallet_kg: 20 }, { pallet_h_cm: null, pallet_kg: null }]) {
      const calls: Call[] = [];
      await assert.rejects(persist(rows(values), 'p1', fake(old, calls), 'v1', [], [], { pallet_kg: 30 }), /20261212000500/);
      assert.deepEqual(calls.filter(c => c.startsWith('update ') || c.startsWith('rpc save_product')), []);
    }
    const calls: Call[] = [];
    await persist(rows({ pallet_kg: 30, pallet_h_cm: null }), 'p1', fake(old, calls), 'v1', [], [], { pallet_kg: 30 });
    assert.ok(calls.includes('rpc save_product_at_revision'));
    assert.ok(!calls.some(c => c.startsWith('update ')));
  }
  // 12/12 재검토 2차: 목록 모양이 아닌 답은 '옛 DB'로 보지 않는다. 다시 묻고 계속 그러면 저장하지 않는다 (정상 답은 ['pallet'])
  for (const odd of ['pallet', { pallet: true }]) {
    const calls: Call[] = [];
    await assert.rejects(persist(rows({ pallet_h_cm: 15, pallet_kg: 20 }), 'p1', fake(odd, calls), '2026-12-12T00:00:00Z'), /저장 기능 확인 실패/);
    assert.deepEqual(calls.filter((c) => c !== 'rpc product_save_features' && !c.startsWith('select ')), [], `${JSON.stringify(odd)}: ${calls.join(' / ')}`);
  }
  for (const values of [{ pallet_h_cm: 15, pallet_kg: 20 }, { pallet_h_cm: null, pallet_kg: null }, { pallet_kg: 0.5 }, { pallet_h_cm: 14.5 }]) {
    const calls: Call[] = [];
    await persist(rows(values), 'p1', fake(['pallet'], calls), '2026-12-12T00:00:00Z');
    assert.deepEqual(calls.filter((c) => c.startsWith('update ')), [], `${JSON.stringify(values)}: ${calls.join(' / ')}`);
    assert.ok(calls.includes('rpc save_product_at_revision'));
  }
  // 팔레트 값을 보내지 않는 저장(수출 정보 없음 · 옛 모양)은 묻지도 고치지도 않는다
  for (const none of [null, { units_per_ctn: 16 }]) {
    const calls: Call[] = [];
    await persist(rows(none), 'p1', fake(null, calls), '2026-12-12T00:00:00Z');
    assert.deepEqual(calls.filter((c) => c.startsWith('update ') || c === 'rpc product_save_features'), [], calls.join(' / '));
  }
});
