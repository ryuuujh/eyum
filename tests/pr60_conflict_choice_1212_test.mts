// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_conflict_choice_1212_test.mts
// 12/12 채채: 두 사람이 같은 칸을 바꿔 충돌 안내가 뜨면 다시 저장해도 같은 안내만 반복되던 것. 가상 값만 (예시 모드, DB · AI 연결 없음)
// 규칙 1: 값 충돌이면 두 길을 고를 수 있다. '최신 값 쓰기'는 충돌 칸만 최신 값, '내 값으로 저장'은 충돌 칸만 내 값. 둘 다 내가 안 건드린 칸의 남의 수정은 지킨다
// 규칙 2: 합치기는 단추를 누르는 순간의 입력으로 한다. 충돌 안내 뒤에 고친 값(충돌 칸 · 다른 칸)이 버려지지 않는다 (12/12 재검토 2번)
// 규칙 2-1: 안내에 떴던 칸은 [내 값으로 저장]을 누른 순간의 입력이 답이다. 처음 값으로 되돌려 적어도 그 값으로 저장된다 (12/12 재검토 2차 1번)
// 규칙 2-2: 안내 뒤에 고친 입력 때문에 안내에 없던 칸이 새로 충돌하면 저장하지 않고(null), 새 충돌 목록을 다시 보여 준 뒤에만 고를 수 있다 (12/12 재검토 2차 2번)
// 규칙 3: 구성품 삭제 · 같은 이름 구성품 추가 같은 값이 아닌 충돌은 두 길 모두 주지 않는다. 저장은 계속 막히고 최신 저장본은 그대로다 (12/12 재검토 1번)
// 규칙 4: 상세 화면 팔레트 줄은 값이 있을 때만 글자를 만들고, 없으면 null(화면은 —)
// 규칙 5: 저장 기능 조회가 잠깐 실패하면 다시 묻고, 계속 실패하면 아무것도 저장하지 않는다. 함수가 없다고 확인된 DB에서만 옛 방식 (12/12 재검토 3번)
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
const { save_product } = await import('@/features/products/save');
const { get_products, get_product_detail } = await import('@/features/products/data');
const { to_form } = await import('@/features/products/form');
const { merge_product_edits, resolve_conflict, conflict_recheck } = await import('@/features/products/merge_product_edits');
const { new_comp } = await import('@/features/products/form');
const { persist, SaveFeatureCheckFailed } = await import('@/features/products/persist');
const { pallet_rows } = await import('@/features/products/pallet_rows');

const code = (await get_products())[0].code;
const open = async () => to_form((await get_product_detail(code))!);
type Form = Awaited<ReturnType<typeof open>>;
const conflict_of = async (mine: Form, seen: Form) => {
  const r = await save_product(mine, undefined, seen);
  if (r.ok || !r.conflict) assert.fail('충돌 안내가 있어야 함');
  return { ...r.conflict, errors: r.errors };
};

test('규칙 1 · 2: 값 충돌에서 두 길 모두 누를 때의 입력으로 합쳐 저장된다', async () => {
  for (const choice of ['latest', 'mine'] as const) {
    const seen = await open();
    const other = structuredClone(seen); other.exp.pallet_kg = '30'; other.p.manufacturer_name = '가상식품 2공장';
    assert.equal((await save_product(other, undefined, seen)).ok, true);
    const mine = structuredClone(seen); mine.exp.pallet_kg = '40'; mine.p.date_period = '가상 9개월';
    const c = await conflict_of(mine, seen);
    assert.equal(c.overridable, true);
    assert.match(c.errors.join('\n'), /팔레트 자체 무게/);
    assert.doesNotMatch(c.errors.join('\n'), /pallet_kg/);
    // 같은 폼을 옛 기준으로 또 저장하면 계속 막힌다 (단추 없이 다시 누른 경우)
    assert.equal((await save_product(mine, undefined, seen)).ok, false);
    // 안내 뒤에 충돌 칸을 다시 고치고(42) 다른 칸(높이 17)도 채운 다음 단추를 누른다
    const edited = structuredClone(mine); edited.exp.pallet_kg = '42'; edited.exp.pallet_h_cm = '17';
    const form = resolve_conflict(seen, edited, c.latest, choice, c.conflicts)!;
    assert.equal(form.exp.pallet_kg, choice === 'mine' ? '42' : '30');
    assert.equal(form.exp.pallet_h_cm, '17');                    // 안내 뒤에 고친 다른 칸
    assert.equal(form.p.manufacturer_name, '가상식품 2공장');   // 남이 고친 다른 칸
    assert.equal(form.p.date_period, '가상 9개월');             // 내가 먼저 고친 다른 칸
    assert.equal((await save_product(form, undefined, c.latest)).ok, true, choice);
    const now = await open();
    assert.equal(now.exp.pallet_kg, choice === 'mine' ? '42' : '30');
    assert.equal(now.exp.pallet_h_cm, '17');
    assert.equal(now.p.manufacturer_name, '가상식품 2공장');
    assert.equal(now.p.date_period, '가상 9개월');
    const reset = structuredClone(now);
    reset.exp.pallet_kg = seen.exp.pallet_kg; reset.exp.pallet_h_cm = seen.exp.pallet_h_cm; reset.p.manufacturer_name = seen.p.manufacturer_name; reset.p.date_period = seen.p.date_period;
    assert.equal((await save_product(reset, undefined, now)).ok, true);
  }
});

// 재검토 2차용: 팔레트 무게 10kg · 높이 빈칸에서 시작해 A가 먼저 저장하고 B가 40kg으로 충돌한 상태를 만든다
async function weight_conflict(a_height = '') {
  const start = await open(); const seed = structuredClone(start); seed.exp.pallet_kg = '10'; seed.exp.pallet_h_cm = '';
  assert.equal((await save_product(seed, undefined, start)).ok, true);
  const base = await open(); const a = structuredClone(base), b = structuredClone(base);
  a.exp.pallet_kg = '30'; a.exp.pallet_h_cm = a_height; b.exp.pallet_kg = '40';
  assert.equal((await save_product(a, undefined, base)).ok, true);
  const c = await conflict_of(b, base);
  assert.equal(c.conflicts.length, 1);
  const restore = async () => { const now = await open(); const back = structuredClone(now); back.exp.pallet_kg = start.exp.pallet_kg; back.exp.pallet_h_cm = start.exp.pallet_h_cm; assert.equal((await save_product(back, undefined, now)).ok, true); };
  return { base, b, c, restore };
}

test('규칙 2-1: 충돌 뒤 처음 값(10)으로 되돌려 적고 [내 값으로 저장]을 누르면 10으로 저장된다', async () => {
  const { base, b, c, restore } = await weight_conflict();
  b.exp.pallet_kg = '10';
  assert.equal(conflict_recheck(base, b, c.latest, c.conflicts), null);   // 새로 충돌한 칸은 없다
  const form = resolve_conflict(base, b, c.latest, 'mine', c.conflicts)!;
  assert.equal(form.exp.pallet_kg, '10');
  assert.equal((await save_product(form, undefined, c.latest)).ok, true);
  assert.equal((await open()).exp.pallet_kg, '10');
  // [최신 값 쓰기]는 같은 입력에서 최신 값 30
  assert.equal(resolve_conflict(base, b, c.latest, 'latest', c.conflicts)?.exp.pallet_kg, '30');
  await restore();
});

test('규칙 2-2: 안내에 없던 높이가 새로 충돌하면 저장하지 않고, 다시 보여 준 뒤에만 고를 수 있다', async () => {
  const { base, b, c, restore } = await weight_conflict('16');
  b.exp.pallet_kg = '42'; b.exp.pallet_h_cm = '18';
  for (const choice of ['mine', 'latest'] as const) assert.equal(resolve_conflict(base, b, c.latest, choice, c.conflicts), null, choice);
  const again = conflict_recheck(base, b, c.latest, c.conflicts)!;
  assert.equal(again.overridable, true);
  assert.equal(again.conflicts.length, 2);
  assert.match(again.conflict_details.join('\n'), /팔레트 자체 높이 · 내 입력 ‘18’ · 최신 저장값 ‘16’/);
  assert.match(again.conflict_details.join('\n'), /팔레트 자체 무게 · 내 입력 ‘42’ · 최신 저장값 ‘30’/);
  const still = await open();
  assert.deepEqual([still.exp.pallet_kg, still.exp.pallet_h_cm], ['30', '16']);   // 아직 아무것도 덮지 않음
  // 새 목록을 본 뒤에는 고를 수 있다
  const mine = resolve_conflict(base, b, c.latest, 'mine', again.conflicts)!;
  assert.deepEqual([mine.exp.pallet_kg, mine.exp.pallet_h_cm], ['42', '18']);
  const latest = resolve_conflict(base, b, c.latest, 'latest', again.conflicts)!;
  assert.deepEqual([latest.exp.pallet_kg, latest.exp.pallet_h_cm], ['30', '16']);
  assert.equal((await save_product(mine, undefined, c.latest)).ok, true);
  const now = await open();
  assert.deepEqual([now.exp.pallet_kg, now.exp.pallet_h_cm], ['42', '18']);
  await restore();
});

test('규칙 3: 내가 뺀 구성품을 다른 사람이 고쳤으면 고를 길이 없고, 최신 저장본의 구성품은 그대로', async () => {
  const base = await open();
  assert.ok(base.comps.length >= 2, '예시 제품에 구성품 2개 이상 필요');
  const target = base.comps[0];
  const a = structuredClone(base); a.comps[0].food_type_kr = '가상유형01';
  assert.equal((await save_product(a, undefined, base)).ok, true);
  const b = structuredClone(base); b.comps = b.comps.filter((c) => c.id !== target.id); b.p.date_period = '가상 9개월';
  const c = await conflict_of(b, base);
  assert.equal(c.overridable, false);
  assert.match(c.errors.join('\n'), /다시 열어 수정/);
  assert.equal(resolve_conflict(base, b, c.latest, 'latest', c.conflicts), null);
  assert.equal(resolve_conflict(base, b, c.latest, 'mine', c.conflicts), null);
  assert.equal((await save_product(b, undefined, base)).ok, false);   // 계속 막힘
  const now = await open();
  assert.equal(now.comps.find((x) => x.id === target.id)?.food_type_kr, '가상유형01');
  const reset = structuredClone(now); reset.comps.find((x) => x.id === target.id)!.food_type_kr = target.food_type_kr;
  assert.equal((await save_product(reset, undefined, now)).ok, true);
});

test('규칙 3: 같은 이름의 구성품을 둘이 추가했으면 고를 길이 없고, 먼저 저장한 한 줄만 남는다', async () => {
  const base = await open();
  const a = structuredClone(base); a.comps.push({ ...new_comp(), name: '가상 고명', amount: '10' });
  assert.equal((await save_product(a, undefined, base)).ok, true);
  const b = structuredClone(base); b.comps.push({ ...new_comp(), name: '가상 고명', amount: '15' });
  const c = await conflict_of(b, base);
  assert.equal(c.overridable, false);
  assert.equal(resolve_conflict(base, b, c.latest, 'latest', c.conflicts), null);
  const now = await open();
  assert.deepEqual(now.comps.filter((x) => x.name === '가상 고명').map((x) => x.amount), ['10']);
  const reset = structuredClone(now); reset.comps = reset.comps.filter((x) => x.name !== '가상 고명');
  assert.equal((await save_product(reset, undefined, now)).ok, true);
});

test('규칙 3: 값 충돌만 있으면 고를 수 있다', async () => {
  const base = await open();
  const scalar = structuredClone(base); scalar.exp.pallet_kg = '41';
  const theirs = structuredClone(base); theirs.exp.pallet_kg = '31';
  assert.equal(merge_product_edits(base, scalar, theirs).overridable, true);
  const shown = merge_product_edits(base, scalar, theirs).conflicts;
  assert.equal(resolve_conflict(base, scalar, theirs, 'latest', shown)?.exp.pallet_kg, '31');
  assert.equal(resolve_conflict(base, scalar, theirs, 'mine', shown)?.exp.pallet_kg, '41');
});

test('규칙 4: 상세 화면 팔레트 줄', () => {
  assert.deepEqual(pallet_rows(null).map((r) => r.value), [null, null]);
  assert.deepEqual(pallet_rows({ pallet_l_cm: 110, pallet_w_cm: 110, pallet_h_cm: 15, pallet_layers: 4, pallet_kg: 20 }).map((r) => r.value), ['110 × 110 × 15 cm, 4단', '20 kg']);
  assert.deepEqual(pallet_rows({ pallet_l_cm: 110, pallet_w_cm: 110, pallet_kg: null }).map((r) => r.value), ['110 × 110 × — cm', null]);
});

// 규칙 5: 가짜 DB 연결. feature 응답을 차례로 돌려주고, 무엇을 불렀는지 적는다
function fake_client(feature_answers: { data?: unknown; error?: { code?: string; message?: string } }[]) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      return {
        select: () => ({ limit: async () => ({ error: null }) }),
        update: () => ({ eq: async () => { calls.push(`update ${table}`); return { error: null }; } }),
      };
    },
    async rpc(name: string) {
      calls.push(name);
      if (name === 'product_save_features') { const next = feature_answers.shift() ?? { data: ['pallet'] }; return { data: next.data ?? null, error: next.error ?? null }; }
      return { error: null };
    },
  };
  return { client, calls };
}
const rows = () => ({ product: { id: 'p1' }, exportInfo: { product_id: 'p1', pallet_kg: 20, pallet_h_cm: 16 }, components: [], ingredients: [], nutrition: [], links: [], packaging: [], statuses: [], labelTexts: [] });

test('규칙 5: 조회가 계속 실패하면 아무것도 저장하지 않고 멈춘다', async () => {
  const fail = { error: { code: '503', message: 'Service unavailable' } };
  const { client, calls } = fake_client([fail, fail, fail, fail]);
  await assert.rejects(persist(rows() as never, 'p2', client as never, '2026-12-12T00:00:00Z'), SaveFeatureCheckFailed);
  assert.deepEqual(calls.filter((c) => c !== 'product_save_features'), []);
});

test('규칙 5: 함수가 없다고 확인된 DB에서만 옛 방식(따로 고치기)', async () => {
  const { client, calls } = fake_client([{ error: { code: 'PGRST202', message: 'Could not find the function public.product_save_features' } }]);
  await persist(rows() as never, 'p3', client as never, '2026-12-12T00:00:00Z');
  assert.equal(calls.filter((c) => c === 'update product_export').length, 1, calls.join(','));
});

test('규칙 5: 오류 없이 목록이 아닌 답(null)만 오면 옛 방식으로 가지 않고 멈춘다', async () => {
  const odd = { data: null };
  const { client, calls } = fake_client([odd, odd, odd, odd]);
  await assert.rejects(persist(rows() as never, 'p4', client as never, '2026-12-12T00:00:00Z'), SaveFeatureCheckFailed);
  assert.deepEqual(calls.filter((c) => c !== 'product_save_features'), []);
});

// 함께 저장되는 DB로 확인되면 그 뒤로는 다시 묻지 않으므로 이 시험을 맨 뒤에 둔다
test('규칙 5: 조회가 한 번 실패하면 다시 물어 함께 저장하고, 따로 고치지 않는다', async () => {
  const { client, calls } = fake_client([{ error: { code: '503', message: 'Service unavailable' } }, { data: ['pallet'] }]);
  await persist(rows() as never, 'p1', client as never, '2026-12-12T00:00:00Z');
  assert.equal(calls.filter((c) => c.startsWith('update')).length, 0, calls.join(','));
  assert.ok(calls.includes('save_product_at_revision'));
});
