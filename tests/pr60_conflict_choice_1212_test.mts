// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_conflict_choice_1212_test.mts
// 12/12 채채: 두 사람이 같은 칸을 바꿔 충돌 안내가 뜨면 다시 저장해도 같은 안내만 반복되던 것. 가상 값만 (예시 모드, DB · AI 연결 없음)
// 규칙 1: 값 충돌이면 두 길을 고를 수 있다. '최신 값 쓰기'는 충돌 칸만 최신 값, '내 값으로 저장'은 충돌 칸만 내 값. 둘 다 내가 안 건드린 칸의 남의 수정은 지킨다
// 규칙 2: 합치기는 단추를 누르는 순간의 입력으로 한다. 충돌 안내 뒤에 고친 값(충돌 칸 · 다른 칸)이 버려지지 않는다 (12/12 재검토 2번)
// 규칙 2-1: 안내에 떴던 칸은 [내 값으로 저장]을 누른 순간의 입력이 답이다. 처음 값으로 되돌려 적어도 그 값으로 저장된다 (12/12 재검토 2차 1번)
// 규칙 2-2: 안내 뒤에 고친 입력 때문에 안내에 없던 칸이 새로 충돌하면 저장하지 않고(null), 새 충돌 목록을 다시 보여 준 뒤에만 고를 수 있다 (12/12 재검토 2차 2번)
// 규칙 3: 구성품 삭제 · 같은 이름 구성품 추가 같은 값이 아닌 충돌은 두 길 모두 주지 않는다. 저장은 계속 막히고 최신 저장본은 그대로다 (12/12 재검토 1번)
// 규칙 4: 상세 화면 팔레트 줄은 값이 있을 때만 글자를 만들고, 없으면 null(화면은 —)
// 규칙 5: 저장 기능 조회가 잠깐 실패하면 다시 묻고, 계속 실패하면 아무것도 저장하지 않는다. 함께 저장할 수 없는 DB에서 팔레트 변경을 막는다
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

test('규칙 5: 구버전 DB에서 별도 갱신을 시도하지 않는다', async () => {
  const { client, calls } = fake_client([{ error: { code: 'PGRST202', message: 'Could not find the function public.product_save_features' } }]);
  await assert.rejects(persist(rows() as never, 'p3', client as never, '2026-12-12T00:00:00Z'), /20261212000500/);
  assert.deepEqual(calls.filter(c => c !== 'product_save_features'), []);
});

test('규칙 5: 오류 없이 목록이 아닌 답(null)만 오면 옛 방식으로 가지 않고 멈춘다', async () => {
  const odd = { data: null };
  const { client, calls } = fake_client([odd, odd, odd, odd]);
  await assert.rejects(persist(rows() as never, 'p4', client as never, '2026-12-12T00:00:00Z'), SaveFeatureCheckFailed);
  assert.deepEqual(calls.filter((c) => c !== 'product_save_features'), []);
});

test('규칙 5: 조회가 한 번 실패하면 다시 물어 함께 저장하고, 따로 고치지 않는다', async () => {
  const { client, calls } = fake_client([{ error: { code: '503', message: 'Service unavailable' } }, { data: ['pallet'] }]);
  await persist(rows() as never, 'p1', client as never, '2026-12-12T00:00:00Z');
  assert.equal(calls.filter((c) => c.startsWith('update')).length, 0, calls.join(','));
  assert.ok(calls.includes('save_product_at_revision'));
});

test('같은 이름의 구성품도 ID별로 선택하고 새 충돌은 다시 묻는다', async () => {
  const base = await open();
  for (const part of base.comps.slice(0, 2)) { part.name = '가상 구성품'; part.food_type_kr = '원래'; }
  const mine = structuredClone(base), latest = structuredClone(base);
  latest.comps[0].food_type_kr = '최신1';
  latest.comps[1].food_type_kr = '최신2';
  mine.comps[0].food_type_kr = '내1';
  const shown = merge_product_edits(base, mine, latest).conflicts;
  const result = resolve_conflict(base, mine, latest, 'mine', shown)!;
  assert.deepEqual(result.comps.slice(0, 2).map(c => c.food_type_kr), ['내1', '최신2']);
  mine.comps[1].food_type_kr = '내2';
  assert.equal(resolve_conflict(base, mine, latest, 'mine', shown), null);
  assert.equal(conflict_recheck(base, mine, latest, shown)?.conflicts.length, 2);
});

test('무게를 되돌리고 높이가 새로 충돌하면 재선택 후에도 무게를 보존한다', async () => {
  const { base, b, c, restore } = await weight_conflict('20');
  try {
    b.exp.pallet_kg = '10';
    b.exp.pallet_h_cm = '25';
    const again = conflict_recheck(base, b, c.latest, c.conflicts)!;
    const latest = resolve_conflict(base, b, c.latest, 'latest', again.conflicts)!;
    assert.deepEqual([latest.exp.pallet_kg, latest.exp.pallet_h_cm], ['30', '20']);
    const mine = resolve_conflict(base, b, c.latest, 'mine', again.conflicts)!;
    assert.equal((await save_product(mine, undefined, c.latest)).ok, true);
    const saved = await open();
    assert.deepEqual([saved.exp.pallet_kg, saved.exp.pallet_h_cm], ['10', '25']);
  } finally { await restore(); }
});

test('단위 변경과 한 포 실중량 충돌은 저장 순서에 관계없이 선택 전까지 보류한다', async () => {
  const { change_component_unit } = await import('@/features/products/form');
  const start = await open();
  const i = start.comps.findIndex(c => c.unit === 'mL' && !c.unit_weight_g);
  assert.ok(i >= 0);
  // g에서 mL로 돌아갈 때에도 실제 저장과 동일하게 자료 기준을 명시한다.
  start.comps[i].nutrition_source = '가상 시험자료 100mL당';
  assert.ok((await save_product(structuredClone(start), undefined, await open())).ok);
  for (const weight_first of [true, false]) {
    const base = await open(), grams = structuredClone(base), weight = structuredClone(base);
    grams.comps[i] = { ...change_component_unit(base.comps[i], 'g'), amount: '50' };
    weight.comps[i].unit_weight_g = '48';
    const [first, second] = weight_first ? [weight, grams] : [grams, weight];
    assert.ok((await save_product(first, undefined, base)).ok);
    const c = await conflict_of(second, base);
    assert.match(c.errors.join(' '), /실중량/);
    const view = (f: Form) => [f.comps[i].unit, f.comps[i].amount, f.comps[i].unit_weight_g];
    assert.deepEqual(view(await open()), view(first));
    assert.deepEqual(view(resolve_conflict(base, second, c.latest, 'latest', c.conflicts)!), view(first));
    const chosen = resolve_conflict(base, second, c.latest, 'mine', c.conflicts)!;
    assert.deepEqual(view(chosen), view(second));
    assert.ok((await save_product(chosen, undefined, c.latest)).ok);
    assert.deepEqual(view(await open()), view(second));
    assert.ok((await save_product(structuredClone(start), undefined, await open())).ok);
  }
});

test('같은 ID를 동시에 불러오면 이름을 바꿔도 다른 양을 조용히 버리지 않는다', async () => {
  const { get_component_library } = await import('@/features/products/data');
  const { comp_from_library } = await import('@/features/products/form');
  const base = await open(), a = structuredClone(base), b = structuredClone(base);
  const part = comp_from_library((await get_component_library()).find(x => !base.comps.some(c => c.id === x.component.id))!);
  a.comps.push({ ...part, amount: '25' });
  b.comps.push({ ...part, amount: '50', name: part.name + ' B' });
  assert.ok((await save_product(a, undefined, base)).ok);
  const c = await conflict_of(b, base);
  assert.equal(c.overridable, false);
  assert.equal(resolve_conflict(base, b, c.latest, 'mine', c.conflicts), null);
  assert.equal((await open()).comps.find(x => x.id === part.id)?.amount, '25');
});

test('부위가 없는 포장 재질과 분리 여부를 저장 전에 알리고 빈 줄은 허용한다', async () => {
  const base = await open();
  for (const material of ['PET', '']) {
    const f = structuredClone(base);
    f.packaging.push({ part: '  ', material, separable: material ? '' : '분리됨' });
    const r = await save_product(f, undefined, base);
    if (r.ok) assert.fail('포장 부위 누락');
    assert.match(r.errors.join(' '), /포장 부위/);
  }
  const valid = structuredClone(base);
  valid.packaging.push({ part: '', material: '', separable: '' }, { part: '용기', material: 'PET', separable: '분리됨' });
  assert.ok((await save_product(valid, undefined, base)).ok);
  assert.deepEqual((await open()).packaging, [...base.packaging, valid.packaging.at(-1)]);
});

test('정리본과 외부 공유 엑셀에서 상자 수 없이도 팔레트 정보를 출력한다', async () => {
  const { summary_workbook } = await import('@/features/products/excel');
  const { default: ExcelJS } = await import('exceljs');
  for (const count of ['', '12']) {
    const base = await open(), f = structuredClone(base);
    Object.assign(f.exp, { pallet_l_cm: '120', pallet_w_cm: '100', pallet_h_cm: '15', pallet_kg: '22', pallet_layers: '3', pallet_ctn_count: count });
    assert.ok((await save_product(f, undefined, base)).ok);
    for (const external of [false, true]) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await summary_workbook((await get_product_detail(code))!, external, ['export'])).buffer);
      let value = '';
      wb.getWorksheet('수출 · 물류')!.eachRow(row => {
        if (row.getCell(1).text === '팔레트 적재') value = row.getCell(2).text;
      });
      assert.match(value, /120 × 100 × 15cm.*3단.*22kg/);
      assert.equal(value.includes('12상자'), Boolean(count));
    }
  }
});

test('충돌 선택 사이에 세 번째 담당자가 저장한 같은 칸은 다시 묻고 다른 칸은 유지한다', async () => {
  for (const same of [false, true]) {
    const { base, b, c, restore } = await weight_conflict();
    try {
      const third = structuredClone(c.latest);
      if (same) third.exp.pallet_kg = '55';
      else third.exp.pallet_h_cm = '16';
      assert.ok((await save_product(third, undefined, c.latest)).ok);
      const chosen = resolve_conflict(base, b, c.latest, 'mine', c.conflicts)!;
      if (same) await conflict_of(chosen, c.latest);
      else assert.ok((await save_product(chosen, undefined, c.latest)).ok);
      const saved = await open();
      assert.equal(saved.exp.pallet_kg, same ? '55' : '40');
      if (!same) assert.equal(saved.exp.pallet_h_cm, '16');
    } finally { await restore(); }
  }
});
