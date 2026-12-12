// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_conflict_choice_1212_test.mts
// 12/12 채채: 두 사람이 같은 칸을 바꿔 충돌 안내가 뜨면 다시 저장해도 같은 안내만 반복되던 것. 가상 값만 (예시 모드, DB · AI 연결 없음)
// 규칙 1: 충돌 결과에 두 길이 함께 온다. '최신 값 쓰기'는 충돌 칸만 최신 값, '내 값으로 저장'은 충돌 칸만 내 값. 둘 다 내가 안 건드린 칸의 남의 수정은 지킨다
// 규칙 2: 고른 폼을 최신 기준으로 다시 저장하면 충돌 없이 저장된다
// 규칙 3: 구성품 삭제 같은 값이 아닌 충돌은 '내 값으로 저장'을 주지 않는다
// 규칙 4: 상세 화면 팔레트 줄은 값이 있을 때만 글자를 만들고, 없으면 null(화면은 —)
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
const { merge_product_edits } = await import('@/features/products/merge_product_edits');
const { pallet_rows } = await import('@/features/products/pallet_rows');

const code = (await get_products())[0].code;
const open = async () => to_form((await get_product_detail(code))!);

test('규칙 1 · 2: 같은 칸 충돌에서 두 길 모두 다시 저장하면 끝난다', async () => {
  for (const choice of ['use_latest', 'use_mine'] as const) {
    const seen = await open();
    const other = structuredClone(seen); other.exp.pallet_kg = '30'; other.p.manufacturer_name = '가상식품 2공장';
    assert.equal((await save_product(other, undefined, seen)).ok, true);
    const mine = structuredClone(seen); mine.exp.pallet_kg = '40'; mine.p.date_period = '가상 9개월';
    const first = await save_product(mine, undefined, seen);
    assert.equal(first.ok, false);
    if (first.ok) return;
    assert.match(first.errors.join('\n'), /팔레트 자체 무게/);
    assert.doesNotMatch(first.errors.join('\n'), /pallet_kg/);
    const c = first.conflict!;
    assert.equal(c.use_latest.exp.pallet_kg, '30');
    assert.equal(c.use_mine?.exp.pallet_kg, '40');
    for (const form of [c.use_latest, c.use_mine!]) {
      assert.equal(form.p.manufacturer_name, '가상식품 2공장');   // 남이 고친 다른 칸
      assert.equal(form.p.date_period, '가상 9개월');               // 내가 고친 다른 칸
    }
    // 같은 폼을 옛 기준으로 또 저장하면 전처럼 계속 충돌 (단추 없이 다시 누른 경우)
    assert.equal((await save_product(mine, undefined, seen)).ok, false);
    const again = await save_product(c[choice]!, undefined, c.latest);
    assert.equal(again.ok, true, choice);
    const now = await open();
    assert.equal(now.exp.pallet_kg, choice === 'use_mine' ? '40' : '30');
    assert.equal(now.p.manufacturer_name, '가상식품 2공장');
    assert.equal(now.p.date_period, '가상 9개월');
    // 다음 바퀴를 위해 되돌림
    const reset = structuredClone(now); reset.exp.pallet_kg = seen.exp.pallet_kg; reset.p.manufacturer_name = seen.p.manufacturer_name; reset.p.date_period = seen.p.date_period;
    assert.equal((await save_product(reset, undefined, now)).ok, true);
  }
});

test('규칙 3: 값이 아닌 충돌은 내 값으로 덮어쓰지 못한다', async () => {
  const base = await open();
  assert.ok(base.comps.length >= 2, '예시 제품에 구성품 2개 이상 필요');
  const mine = structuredClone(base); mine.comps = mine.comps.slice(1);
  const latest = structuredClone(base); latest.comps[0].food_type_kr = '가상 유형';
  const merged = merge_product_edits(base, mine, latest);
  assert.ok(merged.conflict_details.length > 0);
  assert.equal(merged.overridable, false);
  const scalar = structuredClone(base); scalar.exp.pallet_kg = '41';
  const theirs = structuredClone(base); theirs.exp.pallet_kg = '31';
  assert.equal(merge_product_edits(base, scalar, theirs).overridable, true);
  assert.equal(merge_product_edits(base, scalar, theirs).form.exp.pallet_kg, '31');
  assert.equal(merge_product_edits(base, scalar, theirs, 'mine').form.exp.pallet_kg, '41');
});

test('규칙 4: 상세 화면 팔레트 줄', () => {
  assert.deepEqual(pallet_rows(null).map((r) => r.value), [null, null]);
  assert.deepEqual(pallet_rows({ pallet_l_cm: 110, pallet_w_cm: 110, pallet_h_cm: 15, pallet_layers: 4, pallet_kg: 20 }).map((r) => r.value), ['110 × 110 × 15 cm, 4단', '20 kg']);
  assert.deepEqual(pallet_rows({ pallet_l_cm: 110, pallet_w_cm: 110, pallet_kg: null }).map((r) => r.value), ['110 × 110 × — cm', null]);
});
