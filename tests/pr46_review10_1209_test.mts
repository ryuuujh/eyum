// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review10_1209_test.mts
// 12/9 PR #46 10차(정현님 9차 재확인 1af32f4) 반영 확인. 예시 데이터 모드, 가상 값만
// ① 알레르기: 입력 화면(AllergenChecks 실제 코드)에 보인 상태 = 저장되는 상태, '확인됨'은 줄 글자가 완전히 같을 때만
// ② 숫자 칸 · 추가 영양성분 오차 ③ 묶음 수 표기 ④ 긴 판독 비교
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { compileFunction } from 'node:vm';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY']) delete process.env[key];
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const F = await import('@/features/products/form');
const S = await import('@/features/products/sample');
const d0 = (await get_product_detail(S.sample_products[0].code))!;
const comp_id = d0.components[0].component.id;

// ---- 입력 화면의 실제 코드(AllergenChecks)를 그대로 돌린다 (React 그리기만 단순화) ----
const ts = createRequire(resolve('package.json'))('typescript');
const form_path = resolve('src/features/products/components/product_form.tsx');
const ast = ts.createSourceFile(form_path, readFileSync(form_path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find((n: { name?: { text: string } }) => ts.isFunctionDeclaration(n) && n.name?.text === 'AllergenChecks');
const js = ts.transpileModule(component.getText(ast), { compilerOptions: { jsx: ts.JsxEmit.React, jsxFactory: 'el', target: ts.ScriptTarget.ESNext } }).outputText;
type El = { type: unknown; children: unknown[]; props: { style?: Record<string, string>; title?: string; value?: string; type?: string; 'aria-label'?: string; onChange?: (e: unknown) => void; onClick?: () => void } | null };
const tone = new Proxy({}, { get: (_, st) => ({ text: String(st), color: String(st) }) });
// 알레르기 제안(allergen_suggest.ts, 다른 작업)이 같이 들어와 있으면 그 함수도 넘긴다. 없으면 제안 없음으로 둔다
const suggest = await import('@/features/products/allergen_suggest' as string).then((m) => m.suggest_allergens as (...a: string[]) => string[], () => () => [] as string[]);
const deps = { el: (type: unknown, props: El['props'], ...children: unknown[]): El => ({ type, props, children }), useMemo: (f: () => unknown) => f(), ALLERGEN_TONE: tone, cx: (v: string) => v, ui: { input: '' }, suggest_allergens: suggest,
  allergen_entries: F.allergen_entries, allergen_line: F.allergen_line, allergen_status: F.allergen_status, parse_ingredients: F.parse_ingredients, split_allergens: F.split_allergens };
const AllergenChecks = compileFunction(`${js}\nreturn AllergenChecks;`, Object.keys(deps))(...Object.values(deps));
const flat = (v: unknown): El[] => Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? [v as El, ...flat((v as El).children)] : [];
type Shown = { line: string; value: string; status: string; type: (v: string) => void; none: (on: boolean) => void; agree?: () => void };
/** 화면에 보이는 줄들: 줄 글자, 알레르기 칸 값, 상태(색 이름 대신 상태 이름), 조작 */
function screen(c: { ingredients: string; allergen_checks?: unknown }): Shown[] {
  const tree = AllergenChecks({ comp: c, onChange: (v: unknown) => { c.allergen_checks = v; } });
  return flat(tree).filter((e) => e.type === 'div' && e.props?.style?.gridTemplateColumns).map((row) => {
    const inside = flat(row.children);
    const input = inside.find((e) => e.type === 'input' && e.props?.['aria-label'])!;
    const box = inside.find((e) => e.type === 'input' && e.props?.type === 'checkbox')!;
    const spans = inside.filter((e) => e.type === 'span');
    const agree = inside.find((e) => e.type === 'button' && e.children.includes('맞아요'));   // 알레르기 제안의 '○○ 넣기' 단추와 구분
    return { line: String(spans[0].props!.title), value: input.props!.value ?? '', status: spans[spans.length - 1].props!.style!.color,
      type: (v: string) => input.props!.onChange!({ target: { value: v } }), none: (on: boolean) => box.props!.onChange!({ target: { checked: on } }), agree: agree ? () => agree.props!.onClick!() : undefined };
  });
}
/** 저장되는 줄들 (to_rows): 줄 글자, 알레르기, 상태 — 화면과 같은 순서 */
function saved(form: ReturnType<typeof F.to_form>, base: typeof d0) {
  const rows = F.to_rows(form, base);
  const mine = rows.ingredients.filter((i) => i.component_id === comp_id);
  const ordered = mine.filter((i) => !i.parent_id).sort((a, b) => a.seq - b.seq).flatMap((t) => [t, ...mine.filter((k) => k.parent_id === t.id).sort((a, b) => a.seq - b.seq)]);
  return ordered.map((i) => ({ line: F.ingredient_line(i), value: (i.allergens ?? []).join(', '),
    status: rows.statuses.find((r) => r.entity_type === 'ingredient' && r.entity_id === i.id && r.field_key === 'allergens')?.status ?? 'missing' }));
}
const view = (rows: Shown[]) => rows.map((r) => ({ line: r.line, value: F.split_allergens(r.value).join(', '), status: r.status }));
const DONE = new Set(['confirmed', 'not_applicable']);

/** 저장본: 첫 구성품의 원재료를 같은 이름 줄 · 하위 원료가 섞인 가상 원료로 바꾸고, 줄마다 알레르기 상태를 둔다 */
const START = ['가상장(가국) / Sauce With Wheat', '가상장(가국) / Wheat Free Sauce', '가상장(나국)', '가상소스(가국) [가상장(가국) / Sauce With Wheat, 가상염]', '가상당(다국) / Sugar', '가상분말 · INS 330 · 산도조절제'];
const SET: Record<string, [string[], 'confirmed' | 'not_applicable' | 'needs_check' | null]> = {
  '>가상장': [['대두', '밀'], 'confirmed'], '>가상장#2': [[], 'not_applicable'], '>가상장#3': [['대두'], 'confirmed'], '>가상소스': [[], 'not_applicable'],
  '가상소스>가상장': [['밀'], 'confirmed'], '가상소스>가상염': [[], 'not_applicable'], '>가상당': [['가상알'], 'needs_check'], '>가상분말': [[], null],
};
function stored() {
  const list = F.parse_ingredients(START.join('\n'), comp_id, []);
  const keys = F.allergen_keys(list);
  const ingredients = list.map((i) => ({ ...i, allergens: SET[keys.get(i.id)!][0] }));
  const statuses = list.flatMap((i) => { const st = SET[keys.get(i.id)!][1]; return st ? [{ id: `st-${i.id}`, entity_type: 'ingredient' as const, entity_id: i.id, field_key: 'allergens', status: st, wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: '2026-12-09T00:00:00Z' }] : []; });
  const base = { ...d0, ingredients: [...d0.ingredients.filter((i) => i.component_id !== comp_id), ...ingredients], statuses: [...d0.statuses.filter((r) => r.entity_type !== 'ingredient'), ...statuses] } as typeof d0;
  return { base, form: F.to_form(base) };
}
/** 확인 장부: '이 글자의 줄을 이 값으로 확인했다'는 사실들. 저장 뒤 확인됨인 줄은 반드시 여기에 있어야 한다 */
const ledger_of = (rows: { line: string; value: string; status: string }[]) => rows.filter((r) => DONE.has(r.status)).map((r) => `${r.line}=${r.value}=${r.status}`);
function check(label: string, c: { ingredients: string; allergen_checks?: unknown }, form: ReturnType<typeof F.to_form>, base: typeof d0, ledger: string[]) {
  const shown = view(screen(c));
  const kept = saved(form, base);
  assert.deepEqual(kept, shown, `${label}\n화면에 보인 상태와 저장되는 상태가 다름\n${c.ingredients}`);
  const left = [...ledger];
  for (const r of kept) {
    if (!DONE.has(r.status)) continue;
    const at = left.indexOf(`${r.line}=${r.value}=${r.status}`);
    assert.ok(at >= 0, `${label}\n확인한 적 없는 줄이 확인됨으로 저장됨: ${r.line} = ${r.value || '(없음)'} (${r.status})\n${c.ingredients}`);
    left.splice(at, 1);   // 한 번 확인한 것으로 똑같은 줄 두 개가 확인됨이 되지 않게
  }
}

test('10차 ①: 저장본을 그대로 열면 화면과 저장이 같고, 상태가 그대로다', () => {
  const { base, form } = stored();
  const c = form.comps[0];
  assert.equal(c.ingredients, START.join('\n'));
  const shown = view(screen(c));
  assert.deepEqual(shown.map((r) => r.status), ['confirmed', 'not_applicable', 'confirmed', 'not_applicable', 'confirmed', 'not_applicable', 'needs_check', 'missing']);
  check('그대로', c, form, base, ledger_of(shown));
});

test('10차 ①: 정현님 사례 — 같은 이름 줄을 앞에 넣고 원래 줄의 영문명도 고치면 화면 · 저장 모두 두 줄 다 확인 전(값도 옮기지 않음)', () => {
  const { base, form } = stored();
  const c = form.comps[0];
  c.ingredients = c.ingredients.replace('가상장(나국)', '가상장(나국) / Free Kind\n가상장(나국) / Wheat Kind');
  const rows = view(screen(c)).filter((r) => r.line.startsWith('가상장(나국)'));
  assert.deepEqual(rows, [{ line: '가상장(나국) / Free Kind', value: '', status: 'needs_check' }, { line: '가상장(나국) / Wheat Kind', value: '', status: 'needs_check' }]);
  check('앞에 넣고 고침', c, form, base, ledger_of(view(screen(F.to_form(base).comps[0]))));
});

test('10차 ①: 영문명 · 원산지 · INS · 용도 가운데 하나만 고쳐도 값은 두고 확인 필요, 맞아요를 누르면 그 글자로 확인됨', () => {
  for (const [from, to] of [['가상장(나국)', '가상장(나국) / Soy'], ['가상장(나국)', '가상장(라국)'], ['가상당(다국) / Sugar', '가상당(다국) / Cane Sugar'], ['가상소스(가국) [', '가상소스(가국) / Mixed [']]) {
    const { base, form } = stored();
    const c = form.comps[0];
    const before = ledger_of(view(screen(c)));
    c.ingredients = c.ingredients.replace(from, to);
    const row = screen(c).find((r) => r.line.startsWith(to.replace(' [', '')))!;
    assert.equal(row.status, 'needs_check', to);
    check(`${from} → ${to}`, c, form, base, before);
    // 고친 줄을 다시 원래 글자로 돌리면(입력칸은 건드리지 않음) 원래 상태로 돌아온다
    const back = structuredClone(form); back.comps[0].ingredients = START.join('\n');
    check('되돌림', back.comps[0], back, base, before);
    assert.deepEqual(view(screen(back.comps[0])).map((r) => r.status), ['confirmed', 'not_applicable', 'confirmed', 'not_applicable', 'confirmed', 'not_applicable', 'needs_check', 'missing']);
    if (row.agree) {
      row.agree();
      const now = screen(c).find((r) => r.line === row.line)!;
      assert.equal(now.status, 'confirmed');
      check('맞아요 뒤', c, form, base, [...before, `${now.line}=${F.split_allergens(now.value).join(', ')}=confirmed`]);
    }
  }
});

test("10차 ①: '없음 확인'한 줄의 글자를 고치면 없음 확인이 풀리고(확인 필요), 다시 체크해야 해당 없음이 된다", () => {
  const { base, form } = stored();
  const c = form.comps[0];
  c.ingredients = c.ingredients.replace('가상장(가국) / Wheat Free Sauce', '가상장(가국) / Sauce B');
  const row = screen(c).find((r) => r.line === '가상장(가국) / Sauce B')!;
  assert.equal(row.status, 'needs_check');
  check('없음 확인 줄 고침', c, form, base, ledger_of(view(screen(F.to_form(base).comps[0]))));
  row.none(true);
  assert.equal(screen(c).find((r) => r.line === '가상장(가국) / Sauce B')!.status, 'not_applicable');
});

test('10차 ①: 확인한 줄과 글자가 똑같은 줄을 하나 더 넣어도 확인됨은 하나뿐이다', () => {
  const { base, form } = stored();
  const c = form.comps[0];
  const before = ledger_of(view(screen(c)));
  c.ingredients = `가상장(나국)\n${c.ingredients}`;
  const twins = view(screen(c)).filter((r) => r.line === '가상장(나국)');
  assert.deepEqual(twins.map((r) => r.status).sort(), ['confirmed', 'missing']);
  check('똑같은 줄 추가', c, form, base, before);
});

test('10차 ①: 수백 가지 고치기 조합에서 화면 = 저장이고, 확인한 적 없는 줄은 확인됨이 되지 않는다', () => {
  let seed = 20261209;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 9) % n; };
  const pick = <T,>(xs: T[]) => xs[rnd(xs.length)];
  const EN = ['Sauce With Wheat', 'Wheat Free Sauce', 'Light', 'Dark', 'Contains Wheat', 'Sugar', ''];
  const ORIGIN = ['가국', '나국', '다국', ''];
  const NAME = ['가상장', '가상장', '가상장', '가상염', '가상당', '가상소스', '가상분말'];
  const make = () => { const o = pick(ORIGIN), e = pick(EN); return `${pick(NAME)}${o ? `(${o})` : ''}${e ? ` / ${e}` : ''}`; };
  const edit_line = (line: string) => {
    const k = rnd(6);
    if (k === 0) return line.includes(' / ') ? line.replace(/ \/ [^[·]*?(?= \[| ·|$)/, ` / ${pick(EN) || 'Other'}`) : line.replace(/^([^[·/]+?)(?= \[| ·|$)/, `$1 / ${pick(EN) || 'Other'}`);
    if (k === 1) return line.replace(/^([^(/[·]+)(\([^)]*\))?/, (_, n) => `${n.trim()}(${pick(ORIGIN) || '마국'})`);
    if (k === 2) return line.replace(/^[^(/[·\s]+/, pick(NAME));
    if (k === 3) return line.replace(/ \/ [^[·]*?(?= \[| ·|$)/, '');
    if (k === 4) return line.includes('[') ? line.replace(/\[.*\]/, `[${make()}, ${make()}]`) : `${line} [${make()}]`;
    return line.includes('·') ? line.split(' · ')[0] : `${line} · INS 330`;
  };
  let runs = 0, typed = 0;
  for (let n = 0; n < 600; n++) {
    const { base, form } = stored();
    const c = form.comps[0];
    const ledger = ledger_of(view(screen(c)));
    let lines = [...START];
    for (let step = 0, steps = 1 + rnd(4); step < steps; step++) {
      const op = rnd(8);
      const at = rnd(lines.length || 1);
      if (op === 0 && lines.length > 1) lines.splice(at, 1);
      else if (op === 1) lines.splice(at, 0, make());
      else if (op === 2) lines.splice(at, 0, lines[at] ?? make());
      else if (op === 3 && lines.length > 1) { const to = rnd(lines.length); [lines[at], lines[to]] = [lines[to], lines[at]]; }
      else if (op === 4 && lines.length) { const old = lines[at]; lines[at] = edit_line(old); lines.splice(rnd(lines.length + 1), 0, edit_line(old)); }   // 고치면서 비슷한 줄을 하나 더 (정현님 사례 모양)
      else if (lines.length) lines[at] = edit_line(lines[at]);
      lines = lines.filter((l) => l.trim());
      c.ingredients = lines.join('\n');
      // 가끔은 화면에서 직접 적거나 체크한다 → 그 순간의 줄 글자 · 값이 확인 장부에 올라간다
      if (rnd(3) === 0) {
        const rows = screen(c);
        if (rows.length) {
          const k = rnd(rows.length); const how = rnd(3);
          if (how === 0) { rows[k].type('가상알'); ledger.push(`${rows[k].line}=가상알=confirmed`); }
          else if (how === 1 && !F.split_allergens(rows[k].value).length) { rows[k].none(true); ledger.push(`${rows[k].line}==not_applicable`); }
          else if (rows[k].agree) { rows[k].agree!(); ledger.push(`${rows[k].line}=${F.split_allergens(rows[k].value).join(', ')}=confirmed`); }
          typed++;
        }
      }
      check(`조합 ${n}-${step}`, c, form, base, ledger);
      runs++;
    }
  }
  assert.ok(runs > 1000 && typed > 200, `${runs} ${typed}`);
});

test('10차 ①: 저장 → 다시 열기 → 고치기 → 저장을 실제 저장 함수로 되풀이해도 화면 = 저장 = 다시 읽은 값', async () => {
  const { save_product } = await import('@/features/products/save');
  const code = S.sample_products[0].code;
  const reread = async () => (await get_product_detail(code))!;
  const base0 = F.to_form(await reread());
  const f0 = structuredClone(base0);
  f0.comps[0].ingredients += '\n시험장(가국) / With Wheat';
  screen(f0.comps[0]).find((r) => r.line === '시험장(가국) / With Wheat')!.type('대두, 밀');
  assert.ok((await save_product(f0, undefined, base0)).ok);
  const steps: [string, (t: string) => string][] = [
    ['앞에 넣고 영문명 고침', (t) => t.replace('시험장(가국) / With Wheat', '시험장(가국) / Wheat Free\n시험장(가국) / Contains Wheat')],
    ['한 줄 지움', (t) => t.replace('시험장(가국) / Wheat Free\n', '')],
    ['원산지 고침', (t) => t.replace('시험장(가국) / Contains Wheat', '시험장(나국) / Contains Wheat')],
  ];
  for (const [label, edit] of steps) {
    const base = F.to_form(await reread());
    const f = structuredClone(base); const c = f.comps[0];
    c.ingredients = edit(c.ingredients);
    const shown = view(screen(c)).filter((r) => r.line.startsWith('시험장'));
    assert.ok(shown.length && shown.every((r) => !DONE.has(r.status)), label);
    assert.ok((await save_product(f, undefined, base)).ok);
    const after = await reread();
    const got = after.ingredients.filter((i) => i.component_id === c.id && i.name === '시험장').sort((a, b) => a.seq - b.seq)
      .map((i) => ({ line: F.ingredient_line(i), value: (i.allergens ?? []).join(', '), status: after.statuses.find((r) => r.entity_id === i.id && r.field_key === 'allergens')?.status ?? 'missing' }));
    assert.deepEqual(got, shown, label);
  }
});

// ---- ② 오차가 적힌 값은 넣지 않는다 (팔레트 상자 수 · 무게 · 추가 영양성분 · 일반 영양성분) ----
const V = await import('@/features/products/import_validation');
const change = (field: string, value: string, evidence: string, extra?: string) => ({
  key: extra ? `component:${comp_id}:extra.${extra}` : field.startsWith('nutrition.') ? `component:${comp_id}:${field}` : `product:${d0.product.id}:${field}`,
  scope: '시험', label: field, current: null, value, answer: '' as const, evidence,
  ...(extra ? { extra_nutrient: { name: extra, value: Number(value), unit: 'mg', basis: '100g', source: '가상' } } : {}),
}) as never;
/** 자료 원문(material)에서 근거를 넓힌 뒤 보류 이유 */
const held = (c: never, material: string) => V.import_value_issue(V.widen_nutrition_evidence([c], [material])[0]);

test('10차 ②: 숫자 칸은 근거나 원문 줄에 그 값의 오차 · 범위가 적혀 있으면 가운데 값이든 오차 값이든 넣지 않는다', () => {
  const line = 'Cartons per pallet: 28 ± 2 CTN';
  for (const [value, evidence, material] of [
    ['28 CTN', '28 ± 2 CTN', line], ['2 CTN', '28 ± 2 CTN', line], ['2 CTN', '2 CTN', line], ['28 CTN', '28 CTN', line], ['28 CTN', '', line], ['2 CTN', '', line],
    ['28 CTN', 'Cartons per pallet: 28 CTN', line], ['28 CTN', '28 CTN (+2/-2)', '적재: 28 CTN (+2/-2)'], ['28 CTN', '28 CTN', '적재: 28 CTN, 허용오차 2 CTN'],
    ['28 CTN', '28 CTN', 'Pallet: 28 CTN (tolerance 2)'], ['28 CTN', '28 CTN', '적재: 28 CTN (26~30)'], ['28 CTN', '28 CTN', '적재: 28 CTN +/- 2'], ['28 CTN', '28CTN', '적재 : 28 ±2 CTN'],
  ]) assert.equal(held(change('pallet_ctn_count', value, evidence), material), V.TOLERANCE_HOLD, `${value} / ${evidence} / ${material}`);
  for (const [field, value, evidence, material] of [
    ['ctn_gross_kg', '3.58 kg', 'G/W 3.58 kg', 'G/W 3.58 kg ± 0.1 kg'], ['ctn_gross_kg', '3.58 kg', '3,580 g', 'G/W: 3,580 g ± 100 g'], ['unit_gross_g', '180 g', '180 g', '낱개 중량 180 g (오차 5 g)'],
    ['ctn_size', '45 × 30 × 30 cm', '45 × 30 × 30 cm', '외박스 45 × 30 × 30 cm (±0.5)'],
  ]) assert.equal(held(change(field, value, evidence), material), V.TOLERANCE_HOLD, `${field} ${material}`);
  // 오차가 없으면 그대로 쓴다. 다른 줄 · 그 값 앞쪽에 적힌 다른 값의 오차 때문에 막지 않는다
  for (const [field, value, evidence, material] of [
    ['pallet_ctn_count', '28 CTN', 'Cartons per pallet: 28 CTN', 'Cartons per pallet: 28 CTN'], ['pallet_ctn_count', '28 CTN', '28 CTN', 'G/W 3.58 kg ± 0.1 kg\nCartons per pallet: 28 CTN'],
    ['ctn_net_kg', '1.76 kg', 'N/W 1.76 kg', 'G/W 3.58 ± 0.1 kg, N/W 1.76 kg'], ['pallet_ctn_count', '28 CTN', '', 'Cartons per pallet: 28 CTN\n두께 2 ± 1 mm'],
    ['units_per_ctn', '16', '입수: 16', '두께 16 ± 1 mm\n입수: 16'], ['units_per_ctn', '16 팩', '입수 16 팩', '두께 16 ± 1 mm\n입수: 16 팩'],
  ]) assert.equal(held(change(field, value, evidence), material), undefined, `${field} ${material}`);
  // 11차: 근거가 숫자뿐이면('16') 어느 줄의 16인지 알 수 없다 → 그 숫자에 오차가 붙은 줄이 하나라도 있으면 넣지 않는다 (직접 입력)
  assert.equal(held(change('units_per_ctn', '16', '16'), '두께 16 ± 1 mm\n입수: 16'), V.TOLERANCE_HOLD);
});

test('10차 ②: 추가 영양성분은 같은 행에 오차 · 범위가 있으면(쉼표 뒤 · 표의 다른 칸이어도) 넣지 않는다', () => {
  for (const [value, evidence, material] of [
    ['100', '칼슘 100 mg', '칼슘 100 mg, 허용오차 ± 5%'], ['5', '칼슘 | 100 ± 5 mg', '칼슘 | 100 ± 5 mg'], ['100', '칼슘 | 100 mg', '칼슘 | 100 mg | ± 5 %'], ['100', '칼슘 100 mg', '칼슘 100 ± 5 mg'],
    ['100', '칼슘 100 mg', '칼슘 100 mg (tolerance 5%)'], ['10', '칼슘 | 10~20 mg', '칼슘 | 10~20 mg'], ['100', '칼슘 100 mg', '칼슘 100 mg, 범위 90~110 mg'], ['100', '칼슘 100 mg', '칼슘 100 mg (+5/-5)'],
    ['100', '칼슘 100 mg', '칼슘 100 mg; 편차 5 mg'], ['100', '칼슘\t100 mg', '칼슘\t100 mg\t±5'], ['5', '칼슘 | 5 mg 미만', '칼슘 | 5 mg 미만'],
  ]) assert.equal(held(change('extra', value, evidence, '칼슘'), `100g당\n${material}`), V.EXTRA_HOLD, material);
  for (const material of ['칼슘 100 mg', '칼슘 | 100 mg', '칼슘 100 mg, 철 5 mg', '나트륨 10 ± 2 mg, 칼슘 100 mg', '철 5 ± 1 mg\n칼슘 100 mg'])
    assert.equal(held(change('extra', '100', material.split('\n').pop()!.replace(/^.*(?=칼슘)/, ''), '칼슘'), `100g당\n${material}`), undefined, material);
});

test('10차 ②: 일반 영양성분도 AI가 오차를 빼고 적은 근거를 원문 줄로 넓혀 보류한다', () => {
  for (const material of ['나트륨 100 ± 5 mg', '나트륨 100 mg, 허용오차 ± 5%', '나트륨 | 100 ± 5 mg']) {
    const [wide] = V.widen_nutrition_evidence([change('nutrition.sodium_mg', '100', '나트륨 100 mg')], [`100g당\n${material}`]) as { evidence: string }[];
    assert.equal(wide.evidence, material);
    assert.ok(['cond', 'unit'].includes(F.component_nutrient_block('sodium_mg', '100', wide.evidence) ?? ''), material);
  }
  const [same] = V.widen_nutrition_evidence([change('nutrition.sodium_mg', '100', '나트륨 100 mg')], ['100g당\n나트륨 100 mg\n칼륨 5 ± 1 mg']) as { evidence: string }[];
  assert.equal(same.evidence, '나트륨 100 mg');
});

// ---- ③ 묶음 수는 적는 말이 달라도 같은 것으로 견준다 ----
test("10차 ③: '3 packs' ⇄ '2팩', '3팩' ⇄ '× 2'처럼 표기가 달라도 묶음 수가 다르면 다른 규격, 같으면 같은 제품", async () => {
  const { other_variant_name, similar_name } = await import('@/features/products/word_check');
  const n = '가상 떡볶이';
  for (const [line, mine] of [[`${n} 100g 3 packs`, `${n} 100g 2팩`], [`${n} 100g 3팩`, `${n} 100g × 2`], [`${n} 100g 3개입`, `${n} 100g 2 pcs`], [`${n} 100g pack of 3`, `${n} 100g 2팩`], [`${n} 100g 3-pack`, `${n} 100g 2팩`],
    [`${n} 100g 3봉`, `${n} 100gx2`], [`${n} 10개입 3팩`, `${n} 10개입 2팩`], [`${n} 1kg`, `${n} 500g`], [`${n} 100g 3 bags`, `${n} 100g 2봉`], [`${n} 3 x 100g`, `${n} 100g 2팩`], [`${n} 100g 3 PACKS`, `${n} 100g 2EA`]]) {
    assert.equal(other_variant_name(line, mine), true, `${line} ⇄ ${mine}`);
    assert.equal(other_variant_name(mine, line), true, `${mine} ⇄ ${line}`);
    assert.equal(similar_name(line, mine), false, `${line} ~ ${mine}`);
  }
  for (const [line, mine] of [[`${n} 100g 2 packs`, `${n} 100g 2팩`], [`${n} 100g × 2`, `${n} 100g 2개입`], [`${n} 100g Pack of 2`, `${n} 100g 2팩`], [`${n} 100g 2-pack`, `${n} 100g x 2`], [`${n} 2 x 100g`, `${n} 100g 2봉`],
    [`${n} 100g × 2 × 16`, `${n} 100g × 2`], [`${n} 200g (100g × 2)`, `${n} 100g × 2`], [`${n} 1kg`, `${n} 1000g`], [`${n} 100g`, `${n} 100g 2팩`], [n, `${n} 100g 2팩`]]) {
    assert.equal(other_variant_name(line, mine), false, `${line} ⇄ ${mine}`);
    assert.equal(other_variant_name(mine, line), false, `${mine} ⇄ ${line}`);
  }
  for (const [line, mine] of [[`${n} 100g 2 packs`, `${n} 100g 2팩`], [`${n} 100g × 2`, `${n} 100g 2개입`], [`${n} 1kg`, `${n} 1000g`]]) assert.equal(similar_name(line, mine), true, `${line} ~ ${mine}`);
});

test('10차 ③: 사진 자료 제목의 묶음 수가 등록 제품과 다르면(표기가 달라도) 다른 조각의 소비기한을 읽지 않는다', async () => {
  const { read_material } = await import('@/features/products/save');
  const { apply_all } = await import('@/features/products/apply_changes');
  const rest = '조리 설명: [판독 불가]\n포장 재질: [판독 불가]\n기타 표시: [판독 불가]\n\n[조각 2]\n구성품: ' + d0.components[0].component.name + '\n소비기한: 6개월';
  for (const [mine, title, expected] of [
    ['가상 떡볶이 100g 2 packs', '가상 떡볶이 100g 3개입', null], ['가상 떡볶이 100g 2봉', '가상 떡볶이 100g pack of 3', null], ['가상 떡볶이 100g 2팩', '가상 떡볶이\n가상 떡볶이 100g 3 PACKS', null],
    ['가상 떡볶이 10개입 2팩', '가상 떡볶이 10개입 3팩', null], ['가상 떡볶이 100g 2개입', '가상 떡볶이 100g 2 pcs', '6개월'], ['가상 떡볶이 100g 2팩', '가상 떡볶이 100g Pack of 2', '6개월'],
  ] as const) {
    const form = F.to_form(d0);
    form.p.name_ko = mine; form.p.name_en = ''; form.p.date_period = '';
    const r = await read_material({ form }, `[조각 1]\n${title}\n${rest}`, {}, '가상 포장사진.jpg', undefined, true, false);
    const copy = structuredClone(form);
    apply_all(copy, V.validate_import_selection(copy, [r.changes]).accepted[0]);
    assert.equal(F.to_rows(copy, d0).product.date_period, expected, `${mine} ⇄ ${title}`);
  }
});

// ---- ④ 두 번 읽은 글이 길어도 끝까지 견준다 ----
test('10차 ④: 긴 판독(수백 ~ 수천 행)에서도 둘째가 못 읽은 제조국 표시가 남는다 — 고유 낱말이 없는 표 · 줄바꿈이 다른 판독 · 낱말이 더 들어간 판독도', async () => {
  const { merge_reads } = await import('@/features/products/read_compare');
  const rows = (count: number, uniq: boolean) => Array.from({ length: count }, (_, i) => ['Inspection', uniq ? String(i + 1) : 'A', uniq ? `Lot L${String(i + 1).padStart(4, '0')}` : 'Lot', 'Mass 100 g', 'Visual check', 'Pass'].join(' | '));
  const doc = (country: string, r: string[], period = '12개월') => ['제품명: 가상 떡볶이', `제조국: ${country}`, ...r, `소비기한: ${period}`].join('\n');
  const UNSURE = '[판독 불가](보이는 글자: 베트남)';
  const country = (text: string) => text.split('\n').find((l) => l.startsWith('제조국'));
  const last = (text: string) => text.split('\n').at(-1);
  const cases: [string, string[], string[]][] = [];
  { const a = rows(180, true); cases.push(['180행', a, a]); }
  { const a = rows(400, true), b = [...a]; b[0] = b[0].replace('L0001', 'L0007'); b[399] = b[399].replace('Pass', 'Fail'); cases.push(['400행, 첫 줄 · 끝 줄도 다름', a, b]); }
  { const a = rows(600, false), b = [...a]; b[0] = b[0].replace('Pass', 'Fail'); b[599] = b[599].replace('100', '150'); cases.push(['똑같은 줄 600행', a, b]); }
  { const a = rows(600, false), b = [...a]; b[0] = b[0].replace('Pass', 'Not Pass'); b[599] = b[599].replace('100', '150'); cases.push(['똑같은 줄 600행 + 낱말 하나 더', a, b]); }
  { const a = rows(400, true), b: string[] = []; for (let i = 0; i < 400; i += 2) b.push(`${a[i]} ${a[i + 1]}`); b[0] = b[0].replace('L0001', 'L0007'); cases.push(['줄바꿈이 다른 400행', a, b]); }
  { const a = rows(600, false), b: string[] = []; for (let i = 0; i < 600; i += 2) b.push(`${a[i]} ${a[i + 1]}`); b[0] = b[0].replace('Pass', 'Fail'); b[299] = b[299].replace('100', '150'); cases.push(['똑같은 줄 + 줄바꿈 다름', a, b]); }
  { const a = rows(5000, true), b = [...a]; b[2500] = b[2500].replace('Pass', 'Fail'); cases.push(['5000행', a, b]); }
  for (const [label, a, b] of cases) {
    const started = Date.now();
    const r = merge_reads(doc('베트남', a), doc(UNSURE, b, '18개월'));
    assert.equal(country(r.text), `제조국: ${UNSURE}`, label);
    assert.equal(last(r.text), '소비기한: [판독 불가](보이는 글자: 12개월 또는 18개월)', label);
    assert.ok(Date.now() - started < 5000, `${label} ${Date.now() - started}ms`);
    // 서로 같은 곳에는 표시를 만들지 않는다 (바꾼 곳 수 + 제조국 + 소비기한 이내)
    assert.ok(r.diffs.length <= 5, `${label} 표시 ${r.diffs.length}곳`);
  }
  // 둘 다 또렷이 같게 읽었으면 길어도 표시가 없다
  const same = rows(3000, true);
  assert.equal(merge_reads(doc('베트남', same), doc('베트남', same)).diffs.length, 0);
});
