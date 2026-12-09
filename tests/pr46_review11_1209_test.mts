// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review11_1209_test.mts
// 12/9 PR #46 머지 뒤 후속 네 가지(11차, 정현님) 반영 확인. 예시 데이터 모드, 가상 값만
// ① 알레르기: 같은 이름의 하위 원료가 여러 상위 원료 아래에 있을 때 상위 원료 순서를 바꿔도 값이 제 줄에 남는다 (확인됨은 줄 글자 + 상위 원료 줄 글자가 그대로일 때만)
// ② 적재 수량 등 숫자 칸: 오차 · 범위가 값 앞에 적혀도 보류 ③ 두 번 읽기: 둘째의 [판독 불가]는 옆 줄이 달라도 사라지지 않는다 ④ 묶음 수: 영문 x3 등
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { compileFunction } from 'node:vm';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('Offline test'); };
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  // 칸 뽑기 AI 응답은 시험이 정한 값을 그대로 돌려준다 (실제 호출 없음)
  if (name === 'openai') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('export default class Mock { responses = { parse: async () => ({ output_parsed: globalThis.__material_response() }) }; }') };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const F = await import('@/features/products/form');
const S = await import('@/features/products/sample');
const V = await import('@/features/products/import_validation');
const code = S.sample_products[0].code;
const d0 = (await get_product_detail(code))!;
const comp_id = d0.components[0].component.id;

// ---- 입력 화면의 실제 코드(AllergenChecks)를 그대로 돌린다 (React 그리기만 단순화) ----
const ts = createRequire(resolve('package.json'))('typescript');
const form_path = resolve('src/features/products/components/product_form.tsx');
const ast = ts.createSourceFile(form_path, readFileSync(form_path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find((n: { name?: { text: string } }) => ts.isFunctionDeclaration(n) && n.name?.text === 'AllergenChecks');
const js = ts.transpileModule(component.getText(ast), { compilerOptions: { jsx: ts.JsxEmit.React, jsxFactory: 'el', target: ts.ScriptTarget.ESNext } }).outputText;
type El = { type: unknown; children: unknown[]; props: { style?: Record<string, string>; title?: string; value?: string; type?: string; 'aria-label'?: string; onChange?: (e: unknown) => void; onClick?: () => void } | null };
const tone = new Proxy({}, { get: (_, st) => ({ text: String(st), color: String(st) }) });
const deps = { el: (type: unknown, props: El['props'], ...children: unknown[]): El => ({ type, props, children }), useMemo: (f: () => unknown) => f(), ALLERGEN_TONE: tone, cx: (v: string) => v, ui: { input: '' },
  allergen_entries: F.allergen_entries, allergen_line: F.allergen_line, allergen_status: F.allergen_status, parse_ingredients: F.parse_ingredients, split_allergens: F.split_allergens };
const AllergenChecks = compileFunction(`${js}\nreturn AllergenChecks;`, Object.keys(deps))(...Object.values(deps));
const flat = (v: unknown): El[] => Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? [v as El, ...flat((v as El).children)] : [];
type Row = { under: string; line: string; value: string; status: string };
type Shown = Row & { type: (v: string) => void; none: (on: boolean) => void; agree?: () => void };
/** 화면에 보이는 줄들: 달려 있는 상위 원료 줄, 줄 글자, 알레르기 칸 값, 상태, 조작 */
function screen(c: { ingredients: string; allergen_checks?: unknown }): Shown[] {
  const tree = AllergenChecks({ comp: c, onChange: (v: unknown) => { c.allergen_checks = v; } });
  let top = '';
  return flat(tree).filter((e) => e.type === 'div' && e.props?.style?.gridTemplateColumns).map((row) => {
    const inside = flat(row.children);
    const input = inside.find((e) => e.type === 'input' && e.props?.['aria-label'])!;
    const box = inside.find((e) => e.type === 'input' && e.props?.type === 'checkbox')!;
    const spans = inside.filter((e) => e.type === 'span');
    const agree = inside.find((e) => e.type === 'button' && e.children.includes('맞아요'));
    const line = String(spans[0].props!.title); const kid = spans[0].children.includes('└ ');
    if (!kid) top = line;
    return { under: kid ? top : '', line, value: input.props!.value ?? '', status: spans[spans.length - 1].props!.style!.color,
      type: (v: string) => input.props!.onChange!({ target: { value: v } }), none: (on: boolean) => box.props!.onChange!({ target: { checked: on } }), agree: agree ? () => agree.props!.onClick!() : undefined };
  });
}
/** 저장되는 줄들 (to_rows) — 화면과 같은 순서 */
function saved(form: ReturnType<typeof F.to_form>, base: typeof d0): Row[] {
  const rows = F.to_rows(form, base);
  const mine = rows.ingredients.filter((i) => i.component_id === comp_id);
  const status = (id: string) => rows.statuses.find((r) => r.entity_type === 'ingredient' && r.entity_id === id && r.field_key === 'allergens')?.status ?? 'missing';
  return mine.filter((i) => !i.parent_id).sort((a, b) => a.seq - b.seq).flatMap((t) => [
    { under: '', line: F.ingredient_line(t), value: (t.allergens ?? []).join(', '), status: status(t.id) },
    ...mine.filter((k) => k.parent_id === t.id).sort((a, b) => a.seq - b.seq).map((k) => ({ under: F.ingredient_line(t), line: F.ingredient_line(k), value: (k.allergens ?? []).join(', '), status: status(k.id) })),
  ]);
}
const view = (rows: Shown[]): Row[] => rows.map((r) => ({ under: r.under, line: r.line, value: F.split_allergens(r.value).join(', '), status: r.status }));
const DONE = new Set(['confirmed', 'not_applicable']);
/** 확인 장부: '이 상위 원료 아래 이 글자의 줄을 이 값으로 확인했다'. 저장 뒤 확인됨인 줄은 반드시 여기에 있어야 한다 (10차 장부는 상위 원료를 안 봤다) */
const fact = (r: Row) => `${r.under} ⟫ ${r.line}=${r.value}=${r.status}`;
const ledger_of = (rows: Row[]) => rows.filter((r) => DONE.has(r.status)).map(fact);
function check(label: string, c: { ingredients: string; allergen_checks?: unknown }, form: ReturnType<typeof F.to_form>, base: typeof d0, ledger: string[]) {
  const shown = view(screen(c));
  const kept = saved(form, base);
  assert.deepEqual(kept, shown, `${label}\n화면에 보인 상태와 저장되는 상태가 다름\n${c.ingredients}`);
  const left = [...ledger];
  for (const r of kept) {
    if (!DONE.has(r.status)) continue;
    const at = left.indexOf(fact(r));
    assert.ok(at >= 0, `${label}\n확인한 적 없는 줄이 확인됨으로 저장됨: ${fact(r)}\n${c.ingredients}`);
    left.splice(at, 1);
  }
}

/** 저장본: 같은 이름의 하위 원료(가상분말 · 가상염)가 이름이 같은 여러 상위 원료 아래에 있다 */
const START = ['가상베이스(가국) [가상분말, 가상염]', '가상베이스(나국) [가상분말, 가상염(다국)]', '가상베이스(가국) / Base B [가상분말]', '가상장(가국)', '가상분말'];
const SET: Record<string, [string[], 'confirmed' | 'not_applicable' | 'needs_check' | null]> = {
  '>가상베이스': [[], 'not_applicable'], '가상베이스>가상분말': [['밀'], 'confirmed'], '가상베이스>가상염': [[], 'not_applicable'],
  '>가상베이스#2': [['밀'], 'confirmed'], '가상베이스>가상분말#2': [[], 'not_applicable'], '가상베이스>가상염#2': [['가상알'], 'confirmed'],
  '>가상베이스#3': [['대두'], 'needs_check'], '가상베이스>가상분말#3': [['대두'], 'confirmed'], '>가상장': [['대두'], 'confirmed'], '>가상분말': [[], null],
};
function stored(start = START, set = SET) {
  const list = F.parse_ingredients(start.join('\n'), comp_id, []);
  const keys = F.allergen_keys(list);
  const ingredients = list.map((i) => ({ ...i, allergens: set[keys.get(i.id)!][0] }));
  const statuses = list.flatMap((i) => { const st = set[keys.get(i.id)!][1]; return st ? [{ id: `st-${i.id}`, entity_type: 'ingredient' as const, entity_id: i.id, field_key: 'allergens', status: st, wait_reason: null, wait_who: null, requested_at: null, note: null, source_doc_id: null, updated_by: null, updated_at: '2026-12-09T00:00:00Z' }] : []; });
  const base = { ...d0, ingredients: [...d0.ingredients.filter((i) => i.component_id !== comp_id), ...ingredients], statuses: [...d0.statuses.filter((r) => r.entity_type !== 'ingredient'), ...statuses] } as typeof d0;
  return { base, form: F.to_form(base) };
}
const kids = (rows: Row[], line: string) => rows.filter((r) => r.line === line && r.under).map((r) => `${r.under}: ${r.value || '없음'} ${r.status}`);

test('11차 ①: 정현님 사례 — 한국산 · 태국산 베이스 아래 같은 이름의 조미분말, 베이스 순서만 바꿔 저장해도 값이 서로 바뀌지 않는다 (실제 저장 함수)', async () => {
  const { save_product } = await import('@/features/products/save');
  const reread = async () => (await get_product_detail(code))!;
  const base0 = F.to_form(await reread());
  const f0 = structuredClone(base0);
  f0.comps[0].ingredients += '\n시험베이스(한국산) [시험조미분말]\n시험베이스(태국산) [시험조미분말]';
  screen(f0.comps[0]).find((r) => r.line === '시험조미분말' && r.under === '시험베이스(한국산)')!.type('밀');
  screen(f0.comps[0]).find((r) => r.line === '시험조미분말' && r.under === '시험베이스(태국산)')!.none(true);
  assert.ok((await save_product(f0, undefined, base0)).ok);
  const read_kids = async () => { const d = await reread(); return d.ingredients.filter((i) => i.name === '시험조미분말').map((i) => ({ parent: d.ingredients.find((p) => p.id === i.parent_id)!.origin, allergens: i.allergens ?? [], status: d.statuses.find((r) => r.entity_id === i.id && r.field_key === 'allergens')?.status ?? 'missing' })).sort((a, b) => a.parent!.localeCompare(b.parent!)); };
  const want = [{ parent: '태국산', allergens: [], status: 'not_applicable' }, { parent: '한국산', allergens: ['밀'], status: 'confirmed' }];
  assert.deepEqual(await read_kids(), want);
  const swaps: [string, (t: string) => string][] = [
    ['순서 바꿈', (t) => t.replace('시험베이스(한국산) [시험조미분말]\n시험베이스(태국산) [시험조미분말]', '시험베이스(태국산) [시험조미분말]\n시험베이스(한국산) [시험조미분말]')],
    ['다시 원래 순서', (t) => t.replace('시험베이스(태국산) [시험조미분말]\n시험베이스(한국산) [시험조미분말]', '시험베이스(한국산) [시험조미분말]\n시험베이스(태국산) [시험조미분말]')],
    ['사이에 다른 줄을 끼워 넣고 순서 바꿈', (t) => t.replace('시험베이스(한국산) [시험조미분말]\n시험베이스(태국산) [시험조미분말]', '시험베이스(태국산) [시험조미분말]\n시험소금\n시험베이스(한국산) [시험조미분말]')],
  ];
  for (const [label, edit] of swaps) {
    const base = F.to_form(await reread());
    const f = structuredClone(base); const c = f.comps[0];
    const text = edit(c.ingredients);
    assert.notEqual(text, c.ingredients, label);
    c.ingredients = text;
    // 화면: 저장 전에도 제 상위 원료의 값 그대로
    assert.deepEqual(kids(view(screen(c)), '시험조미분말').sort(), ['시험베이스(태국산): 없음 not_applicable', '시험베이스(한국산): 밀 confirmed'], label);
    assert.ok((await save_product(f, undefined, base)).ok);
    assert.deepEqual(await read_kids(), want, label);
  }
  // 정리: 다른 시험 파일과 같은 예시 데이터를 쓰므로 넣은 줄을 지운다
  const base = F.to_form(await reread());
  const f = structuredClone(base);
  f.comps[0].ingredients = f.comps[0].ingredients.split('\n').filter((l) => !l.includes('시험베이스') && !l.includes('시험소금')).join('\n');
  assert.ok((await save_product(f, undefined, base)).ok);
});

test('11차 ①: 상위 원료 순서 · 하위 원료 순서를 어떻게 바꿔도 값은 제 상위 원료 아래에 남고 화면 = 저장', () => {
  const orders = [[1, 0, 2, 3, 4], [2, 1, 0, 3, 4], [1, 2, 0, 4, 3], [4, 3, 2, 1, 0], [0, 2, 1, 3, 4]];
  for (const order of orders) {
    const { base, form } = stored();
    const c = form.comps[0];
    const before = view(screen(c));
    c.ingredients = order.map((k) => START[k]).join('\n');
    const now = view(screen(c));
    // 줄 순서만 다르고 (상위 원료, 줄, 값, 상태)의 모음은 그대로
    assert.deepEqual(now.map(fact).sort(), before.map(fact).sort(), order.join());
    check(`순서 ${order.join()}`, c, form, base, ledger_of(before));
  }
  // 하위 원료끼리 순서를 바꿔도 같다
  const { base, form } = stored();
  const c = form.comps[0];
  const before = view(screen(c));
  c.ingredients = c.ingredients.replace('[가상분말, 가상염]', '[가상염, 가상분말]');
  assert.deepEqual(view(screen(c)).map(fact).sort(), before.map(fact).sort());
  check('하위 순서', c, form, base, ledger_of(before));
});

test('11차 ①: 상위 원료 줄을 고치면(원산지 · 영문명 · 이름) 그 아래 하위 원료는 값은 두고 확인 필요, 다른 상위 원료의 하위 원료는 그대로', () => {
  for (const [from, to] of [['가상베이스(나국) [', '가상베이스(라국) ['], ['가상베이스(나국) [', '가상베이스(나국) / Thai Base ['], ['가상베이스(나국) [', '가상기본(나국) [']]) {
    const { base, form } = stored();
    const c = form.comps[0];
    const before = view(screen(c));
    c.ingredients = c.ingredients.replace(from, to);
    const now = view(screen(c));
    const parent = to.replace(' [', '');
    assert.deepEqual(now.filter((r) => r.under === parent).map((r) => [r.line, r.value, r.status]), [['가상분말', '', 'needs_check'], ['가상염(다국)', '가상알', 'needs_check']], to);
    // 고치지 않은 상위 원료 아래는 그대로
    for (const other of ['가상베이스(가국)', '가상베이스(가국) / Base B']) assert.deepEqual(now.filter((r) => r.under === other), before.filter((r) => r.under === other), `${to} / ${other}`);
    check(`${from} → ${to}`, c, form, base, ledger_of(before));
    // '맞아요' · '없음 확인'을 다시 하면 지금 상위 원료 아래의 줄로 확인된다
    screen(c).find((r) => r.under === parent && r.line === '가상염(다국)')!.agree!();
    screen(c).find((r) => r.under === parent && r.line === '가상분말')!.none(true);
    const after = view(screen(c)).filter((r) => r.under === parent);
    assert.deepEqual(after.map((r) => r.status), ['not_applicable', 'confirmed'], to);
    check('다시 확인한 뒤', c, form, base, [...ledger_of(before), ...ledger_of(after)]);
  }
});

test('11차 ①: 어느 상위 원료의 값인지 알 수 없으면 값도 옮기지 않는다 — 한 상위 원료를 지우면서 다른 쪽을 고치거나, 둘 다 고칠 때', () => {
  const blank = (text: string, parents: string[]) => {
    const { base, form } = stored();
    const c = form.comps[0];
    const before = view(screen(c));
    c.ingredients = text;
    const rows = view(screen(c)).filter((r) => parents.includes(r.under) && r.line === '가상분말');
    assert.ok(rows.length > 0 && rows.every((r) => r.value === '' && r.status === 'needs_check'), `${text}\n${JSON.stringify(rows)}`);
    check(text, c, form, base, ledger_of(before));
  };
  // 가국 · 나국 베이스를 지우고 남은 하나의 원산지를 고침: 가상분말 입력은 셋(밀 · 없음 · 대두), 줄은 하나
  blank(['가상베이스(마국) [가상분말]', START[3], START[4]].join('\n'), ['가상베이스(마국)']);
  // 두 베이스의 원산지를 모두 고침: 값이 서로 다른 입력 둘 ↔ 줄 둘
  blank(['가상베이스(마국) [가상분말, 가상염]', '가상베이스(바국) [가상분말, 가상염(다국)]', START[2], START[3], START[4]].join('\n'), ['가상베이스(마국)', '가상베이스(바국)']);
});

test('11차 ①: 수백 가지 고치기 조합(상위 원료 순서 바꾸기 · 옮기기 포함)에서 화면 = 저장이고, 그 상위 원료 아래에서 확인한 적 없는 줄은 확인됨이 되지 않는다', () => {
  let seed = 20261211;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 9) % n; };
  const pick = <T,>(xs: T[]) => xs[rnd(xs.length)];
  const ORIGIN = ['가국', '나국', '다국', ''];
  const KID = ['가상분말', '가상분말', '가상염', '가상염(다국)', '가상당'];
  const TOP = ['가상베이스', '가상베이스', '가상베이스', '가상장', '가상분말'];
  const top = () => { const o = pick(ORIGIN), e = pick(['', '', 'Base B', 'Base C']); return `${pick(TOP)}${o ? `(${o})` : ''}${e ? ` / ${e}` : ''}`; };
  const make = () => rnd(3) ? `${top()} [${Array.from({ length: 1 + rnd(2) }, () => pick(KID)).join(', ')}]` : top();
  const head = (line: string) => line.split(' [')[0];
  const tail = (line: string) => line.includes(' [') ? ` [${line.split(' [')[1]}` : '';
  const edit_line = (line: string) => {
    const k = rnd(6);
    if (k === 0) return `${head(line).split('(')[0].split(' / ')[0]}(${pick(ORIGIN) || '마국'})${tail(line)}`;                 // 상위 원료 원산지
    if (k === 1) return `${head(line).split(' / ')[0]} / ${pick(['Base B', 'Base C', 'Other'])}${tail(line)}`;                    // 상위 원료 영문명
    if (k === 2) return `${pick(TOP)}${head(line).replace(/^[^(/\s]+/, '')}${tail(line)}`;                                        // 상위 원료 이름
    if (k === 3) return `${head(line)} [${Array.from({ length: 1 + rnd(3) }, () => pick(KID)).join(', ')}]`;                      // 하위 원료 바꿈
    if (k === 4 && tail(line)) return `${head(line)} [${tail(line).slice(2, -1).split(', ').reverse().join(', ')}]`;              // 하위 원료 순서
    return head(line);                                                                                                           // 하위 원료 없앰
  };
  let runs = 0, typed = 0, moved = 0;
  for (let n = 0; n < 700; n++) {
    const { base, form } = stored();
    const c = form.comps[0];
    const ledger = ledger_of(view(screen(c)));
    let lines = [...START];
    for (let step = 0, steps = 1 + rnd(4); step < steps; step++) {
      const op = rnd(9);
      const at = rnd(lines.length || 1);
      if (op === 0 && lines.length > 1) lines.splice(at, 1);
      else if (op === 1) lines.splice(at, 0, make());
      else if (op === 2) lines.splice(at, 0, lines[at] ?? make());
      else if ((op === 3 || op === 4) && lines.length > 1) { const to = rnd(lines.length); [lines[at], lines[to]] = [lines[to], lines[at]]; moved++; }
      else if (op === 5 && lines.length > 1) { const [x] = lines.splice(at, 1); lines.splice(rnd(lines.length + 1), 0, x); moved++; }
      else if (op === 6 && lines.length) { const old = lines[at]; lines[at] = edit_line(old); lines.splice(rnd(lines.length + 1), 0, edit_line(old)); }
      else if (lines.length) lines[at] = edit_line(lines[at]);
      lines = lines.filter((l) => l.trim());
      c.ingredients = lines.join('\n');
      if (rnd(3) === 0) {
        const rows = screen(c);
        if (rows.length) {
          const k = rnd(rows.length); const how = rnd(3);
          if (how === 0) { rows[k].type('가상알'); ledger.push(fact({ ...rows[k], value: '가상알', status: 'confirmed' })); }
          else if (how === 1 && !F.split_allergens(rows[k].value).length) { rows[k].none(true); ledger.push(fact({ ...rows[k], value: '', status: 'not_applicable' })); }
          else if (rows[k].agree) { rows[k].agree!(); ledger.push(fact({ ...rows[k], value: F.split_allergens(rows[k].value).join(', '), status: 'confirmed' })); }
          typed++;
        }
      }
      check(`조합 ${n}-${step}`, c, form, base, ledger);
      runs++;
    }
  }
  assert.ok(runs > 1200 && typed > 250 && moved > 250, `${runs} ${typed} ${moved}`);
});

// ---- ② 오차 · 범위가 적힌 수량은 값 앞에 적혀도 넣지 않는다 ----
const change = (field: string, value: string, evidence: string, extra?: string) => ({
  key: extra ? `component:${comp_id}:extra.${extra}` : field.startsWith('nutrition.') ? `component:${comp_id}:${field}` : `product:${d0.product.id}:${field}`,
  scope: '시험', label: field, current: null, value, answer: '' as const, evidence,
  ...(extra ? { extra_nutrient: { name: extra, value: Number(value), unit: 'mg', basis: '100g', source: '가상' } } : {}),
}) as never;
const held = (c: never, material: string) => V.import_value_issue(V.widen_nutrition_evidence([c], [material])[0]);

test('11차 ②: 정현님 사례 — 28 CTN, 허용오차 2 CTN의 2와 26~30 CTN의 30은 자료 읽기 → 적용까지 가도 기존 값 그대로 (AI 응답 재생)', async () => {
  const { read_material } = await import('@/features/products/save');
  const { apply_all } = await import('@/features/products/apply_changes');
  process.env.OPENAI_MODEL = 'offline-test'; process.env.OPENAI_API_KEY = 'offline-test';
  try {
    const { catalog_for } = await import('@/features/products/extract');
    const field = catalog_for(d0).find((c) => c.key.endsWith(':pallet_ctn_count'))!;
    for (const [source, value, evidence, expected] of [
      ['Cartons per pallet: 28 CTN, 허용오차 2 CTN', '2 CTN', '허용오차 2 CTN', '20'], ['Cartons per pallet: 28 CTN, 허용오차 2 CTN', '2 CTN', '2 CTN', '20'],
      ['Cartons per pallet: 28 CTN, 허용오차 2 CTN', '2', '2', '20'], ['Cartons per pallet: 28 CTN, 허용오차 2 CTN', '28 CTN', '28 CTN', '20'],
      ['Cartons per pallet: 26~30 CTN', '30 CTN', '26~30 CTN', '20'], ['Cartons per pallet: 26~30 CTN', '30 CTN', '30 CTN', '20'], ['Cartons per pallet: 26~30 CTN', '26 CTN', '26', '20'],
      ['제조일: 2026-12-30\nCartons per pallet: 26~30 CTN', '30', '30', '20'], ['Cartons per pallet: 28 CTN', '28 CTN', '28 CTN', '28'],
    ]) {
      const form = F.to_form(d0);
      form.exp.pallet_ctn_count = '20';
      (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: field.id, value, evidence }], extra_nutrients: [], mentioned_products: [], new_components: [] });
      const read = await read_material({ form }, `제품명: ${form.p.name_ko}\n${source}`, {}, '가상 포장사양서.txt');
      apply_all(form, V.validate_import_selection(form, [read.changes]).accepted[0]);
      assert.equal(form.exp.pallet_ctn_count, expected, `${source} / ${value} / ${evidence}`);
    }
  } finally { delete process.env.OPENAI_MODEL; delete process.env.OPENAI_API_KEY; }
});

test('11차 ②: 오차 · 범위 · 조건 · 어림 표시가 값의 앞에 있든 뒤에 있든, 다음 줄 · 표 머리에 있든 숫자 칸에 넣지 않는다', () => {
  const P = 'pallet_ctn_count';
  for (const [field, value, evidence, material] of [
    // 오차라는 말이 숫자 앞에
    [P, '2 CTN', '허용오차 2 CTN', '적재: 28 CTN, 허용오차 2 CTN'], [P, '2 CTN', '2 CTN', '적재: 28 CTN (허용오차 2 CTN)'], [P, '2', '', '적재: 28 CTN, tolerance 2 CTN'], [P, '2 CTN', 'Tolerance: 2 CTN', 'Pallet: 28 CTN\nTolerance: 2 CTN'],
    // 범위의 끝 값 · 시작 값
    [P, '30 CTN', '26~30 CTN', '적재: 26~30 CTN'], [P, '26 CTN', '26 CTN', '적재: 26~30 CTN'], [P, '30 CTN', '30 CTN', '적재: 26 - 30 CTN'], [P, '30 CTN', '30 CTN', '적재: 26 to 30 CTN'], [P, '30 CTN', '30 CTN', '적재: 26 CTN부터 30 CTN'],
    [P, '30 CTN', '30 CTN', '적재: 26 CTN 이상 30 CTN 이하'], [P, '30 CTN', '30 CTN', '적재: 약 30 CTN'], [P, '30 CTN', '30 CTN', '적재: 30 CTN 내외'], [P, '30 CTN', '30 CTN', 'Pallet: approx. 30 CTN'], [P, '30 CTN', '30 CTN', 'Pallet: between 26 and 30 CTN'],
    // 같은 숫자가 든 다른 줄이 있어도 (근거가 숫자뿐)
    [P, '30', '30', '제조일: 2026-12-30\n적재: 26~30 CTN'], [P, '2', '2', '제품명: 가상 떡볶이 2팩\n적재: 28 CTN, 허용오차 2 CTN'],
    // 오차가 다음 줄에
    [P, '28 CTN', '28 CTN', 'Cartons per pallet: 28 CTN\n허용오차: 2 CTN'], [P, '28 CTN', 'Cartons per pallet: 28 CTN', 'Cartons per pallet: 28 CTN\n(±2 CTN)'], ['ctn_gross_kg', '3.58 kg', 'G/W 3.58 kg', 'G/W 3.58 kg\nTolerance ±3%'],
    // 표 머리에 오차 · 범위 칸
    [P, '2 CTN', '2 CTN', '항목 | 값 | 허용오차\n적재 수량 | 28 CTN | 2 CTN'], [P, '28 CTN', '28 CTN', '항목 | 값 | 허용오차\n적재 수량 | 28 CTN | 2 CTN'], [P, '30 CTN', '30 CTN', '항목 | 최소 | 최대\n적재 수량 | 26 CTN | 30 CTN'],
    [P, '28 CTN', '적재 수량 28 CTN', 'Item\tValue\tTolerance\n적재 수량\t28 CTN\t2 CTN'], ['ctn_net_kg', '1.76 kg', '1.76 kg', '항목 | 값 | 범위\nN/W | 1.76 kg | 1.7 kg, 1.8 kg'],
    // 다른 숫자 칸도 같다
    ['units_per_ctn', '2', '허용오차 2', '입수: 16, 허용오차 2'], ['unit_gross_g', '190 g', '190 g', '낱개 중량: 170~190 g'], ['ctn_gross_kg', '3.7 kg', '3.7 kg', 'G/W: 3.5 - 3.7 kg'],
  ]) assert.equal(held(change(field, value, evidence), material), V.TOLERANCE_HOLD, `${field} ${value} / ${evidence} / ${material}`);
  // 값 자체가 오차 · 범위 글이면 상자 수로 읽지 않는다
  for (const text of ['허용오차 2 CTN', '약 30 CTN', '26 to 30 CTN', '30 CTN 내외', 'tolerance 2 CTN', '범위 30 CTN']) assert.notEqual(held(change(P, text, text), text), undefined, text);
  // 12/9 채채 결정(11차 뒤): '최대 30 CTN'처럼 한도로 적힌 값도 넣지 않는다 (자세한 경우는 pr46_review12_1209_test)
  assert.equal(held(change(P, '30 CTN', '최대 30 CTN'), '적재: 최대 30 CTN'), V.LIMIT_HOLD_REASON);
  // 오차 · 범위가 없거나 다른 값의 것이면 그대로 쓴다
  for (const [field, value, evidence, material] of [
    [P, '28 CTN', '28 CTN', 'Cartons per pallet: 28 CTN'], [P, '28 CTN', '적재 28 CTN', '제조일: 2026-12-28\n적재: 28 CTN'], [P, '28 CTN', '28 CTN', 'G/W 3.58 kg ± 0.1 kg\nCartons per pallet: 28 CTN'],
    ['ctn_net_kg', '1.76 kg', 'N/W 1.76 kg', 'G/W 3.58 ± 0.1 kg, N/W 1.76 kg'], [P, '28 CTN', '28 CTN', '항목 | 값\n적재 수량 | 28 CTN'],
    [P, '28 CTN', '28 CTN', '적재: 28 CTN\n비고: 허용오차 없음 확인 안 함'], ['units_per_ctn', '16 팩', '입수 16 팩', '두께 16 ± 1 mm\n입수: 16 팩'], ['ctn_size', '45 × 30 × 30 cm', '45 × 30 × 30 cm', '외박스: 45 × 30 × 30 cm'],
  ]) assert.equal(held(change(field, value, evidence), material), undefined, `${field} ${value} / ${evidence} / ${material}`);
});

test('11차 ②: 영양성분도 오차가 다음 줄 · 표 머리에 있으면 넣지 않는다', () => {
  for (const [value, evidence, material] of [['100', '칼슘 100 mg', '칼슘 100 mg\n허용오차 ± 5%'], ['5', '칼슘 | 100 mg | 5 mg', '성분 | 함량 | 허용오차\n칼슘 | 100 mg | 5 mg'], ['100', '칼슘 | 100 mg', '성분 | 함량 | 허용오차\n칼슘 | 100 mg | 5 mg']])
    assert.equal(held(change('extra', value, evidence, '칼슘'), material), V.EXTRA_HOLD, material);
  for (const material of ['나트륨 100 mg\n허용오차 ± 5%', '성분 | 함량 | 허용오차\n나트륨 | 100 mg | 5 mg']) {
    const [c] = V.widen_nutrition_evidence([change('nutrition.sodium_mg', '100', material.includes('|') ? '나트륨 | 100 mg' : '나트륨 100 mg')], [`100g당\n${material}`]) as { evidence: string }[];
    assert.ok(['cond', 'unit'].includes(F.component_nutrient_block('sodium_mg', '100', c.evidence) ?? ''), `${material} → ${c.evidence}`);
  }
  // 오차가 없는 표 · 줄은 그대로
  assert.equal(held(change('extra', '100', '칼슘 | 100 mg', '칼슘'), '성분 | 함량\n칼슘 | 100 mg'), undefined);
  const [same] = V.widen_nutrition_evidence([change('nutrition.sodium_mg', '100', '나트륨 100 mg')], ['100g당\n나트륨 100 mg\n칼슘 5 mg']) as { evidence: string }[];
  assert.equal(same.evidence, '나트륨 100 mg');
});

// ---- ③ 두 번 읽기: 둘째 판독의 [판독 불가]는 사라지지 않는다 ----
const MARK = '[판독 불가]';
test('11차 ③: 정현님 사례 — 둘째가 제조국을 못 읽었고 바로 다음 줄도 다르게 읽혔을 때(검사일 ⇄ 검수일) 제조국 표시가 남는다', async () => {
  const { merge_reads, relax_unclear } = await import('@/features/products/read_compare');
  const { strip_unclear } = await import('@/features/products/word_check');
  const country = (text: string) => relax_unclear(text).text.split('\n').find((l) => /^제조국|^Country/.test(l))!;
  const cases: [string, string, string][] = [
    ['다음 줄 이름표가 다름', '제조국: 베트남\n검사일: 2026-12-01', `제조국: ${MARK}\n검수일: 2026-12-01`],
    ['보이는 글자가 같음', '제조국: 베트남\n검사일: 2026-12-01', `제조국: ${MARK}(보이는 글자: 베트남)\n검수일: 2026-12-01`],
    ['다음 줄 값이 다름', '제조국: 베트남\n검사일: 2026-12-01', `제조국: ${MARK}\n검사일: 2026-12-07`],
    ['앞 줄도 다음 줄도 다름', '제품: 가상 떡볶이\n제조국: 베트남\n검사일: 2026-12-01', `상품: 가상 떡볶이\n제조국: ${MARK}\n검수일: 2026-12-01`],
    ['다음 여러 줄이 다름', '제조국: 베트남\n검사일: 2026-12-01\n검사자: 가나다\n비고: 없음', `제조국: ${MARK}\n검수일: 2026-12-01\n검수자: 가나다\n비고: 없음`],
    ['다음 줄이 길게 다름(낱말 7개 이상)', '제조국: 베트남\n검사자: 홍길동 과장 외 여러 명 참석 확인 완료\n비고: 없음', `제조국: ${MARK}\n검수 담당: 김 아무개 대리 그리고 다른 사람 두 명 서명\n비고: 없음`],
    ['둘째가 다음 줄을 빠뜨림', '제조국: 베트남\n검사일: 2026-12-01\n비고: 없음', `제조국: ${MARK}\n비고: 없음`],
    ['둘째에 줄이 더 있음', '제조국: 베트남\n비고: 없음', `제조국: ${MARK}\n검수일: 2026-12-01\n검수자: 가나다\n비고: 없음`],
    ['첫째는 값을 다음 줄에 적음', '제조국:\n베트남\n검사일: 1', `제조국: ${MARK}\n검수일: 1`],
    ['둘째가 값 옆에 판독 불가를 더 적음', '제조국: 베트남\n검사일: 1', `제조국: 베트남 ${MARK}\n검수일: 1`],
    ['영문', 'Country of origin: Vietnam\nInspected: 2026-12-01', `Country of origin: ${MARK}\nChecked: 2026-12-01`],
    ['표 모양', '항목 | 값\n제조국 | 베트남\n검사일 | 2026-12-01', `항목 | 값\n제조국 | ${MARK}\n검수일 | 2026-12-01`],
  ];
  for (const [label, first, second] of cases) {
    const r = merge_reads(first, second);
    const line = relax_unclear(r.text).text.split('\n').find((l) => l.includes('베트남') || l.includes('Vietnam')) ?? country(r.text);
    assert.ok(line.includes(MARK), `${label}: ${JSON.stringify(r.text)}`);
    // 칸 값으로 넘어갈 글(표시를 지운 글)에 나라 이름이 남지 않는다
    assert.ok(!/베트남|Vietnam/.test(strip_unclear(relax_unclear(r.text).text)), `${label}: ${JSON.stringify(strip_unclear(relax_unclear(r.text).text))}`);
  }
  // 두 판독이 서로 다르게 읽은 값도 다음 줄이 다르다는 이유로 넘어가지 않는다 (베트남 ⇄ 태국)
  const both = merge_reads('제조국: 베트남\n검사일: 2026-12-01', '제조국: 태국\n검수일: 2026-12-01');
  assert.equal(both.text.split('\n')[0], `제조국: ${MARK}(보이는 글자: 베트남 또는 태국)`);
  // 둘 다 또렷이 같게 읽은 줄에는 표시가 생기지 않는다
  const same = merge_reads('제조국: 베트남\n검사일: 2026-12-01\n비고: 없음', '제조국: 베트남\n검수일: 2026-12-01\n비고: 없음');
  assert.equal(same.text.split('\n')[0], '제조국: 베트남');
  assert.equal(same.text.split('\n')[2], '비고: 없음');
});

test('11차 ③: 줄을 바꾸고 · 빼고 · 더한 수천 가지 둘째 판독에서, 둘째가 [판독 불가]로 적은 칸은 첫째 글에서도 표시가 남는다', async () => {
  const { merge_reads } = await import('@/features/products/read_compare');
  let seed = 4611;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 9) % n; };
  const pick = <T,>(xs: T[]) => xs[rnd(xs.length)];
  const LABEL = ['제조국', '원산지', '검사일', '검사자', '포장 단위', '순중량', '총중량', '보관', '소비기한', '비고', '규격', '품목보고번호', '식품유형', '판매원', '바코드', '인증'];
  // (첫째의 이름표와 낱말이 겹치지 않는 것만: 둘째가 잘못 읽은 이름표가 우연히 다른 줄의 이름표와 같으면 어느 줄인지 글자로는 알 수 없다)
  const OTHER = ['검수일', '검수자', '담당', '중량', '참고', '유형', '판매처', '확인일'];
  const VALUE = ['베트남', '태국', '대한민국', '2026-12-01', '가나다', '16팩', '1.76 kg', '3.58 kg', '냉동', '12개월', '없음', '100g × 2', '20260001', '떡류', '가상상사', '할랄'];
  let unsure = 0, flagged_diff = 0, diff = 0, runs = 0;
  for (let n = 0; n < 3000; n++) {
    const count = 4 + rnd(9);
    const labels = [...LABEL].sort(() => rnd(3) - 1).slice(0, count);
    const first = labels.map((l) => ({ label: l, value: pick(VALUE) }));
    type Line = { text: string; from?: number; unclear?: boolean; changed?: boolean };
    const second: Line[] = [];
    first.forEach((f, k) => {
      const op = rnd(20);
      if (op === 0) return;                                                                        // 둘째가 줄을 빠뜨림
      if (op === 1) second.push({ text: `${pick(OTHER)}: ${pick(VALUE)}` });                       // 둘째에만 있는 줄
      if (op <= 4) second.push({ text: `${f.label}: ${MARK}`, from: k, unclear: true });
      else if (op === 5) second.push({ text: `${f.label}: ${MARK}(보이는 글자: ${f.value})`, from: k, unclear: true });
      else if (op <= 8) second.push({ text: `${pick(OTHER)}: ${f.value}`, from: k });              // 이름표를 다르게 읽음
      else if (op === 9) { const v = pick(VALUE.filter((x) => x !== f.value)); second.push({ text: `${f.label}: ${v}`, from: k, changed: true }); }
      else if (op === 10) second.push({ text: `${pick(OTHER)}: ${MARK}`, from: k, unclear: true }); // 이름표도 다르고 값도 못 읽음
      else second.push({ text: `${f.label}: ${f.value}`, from: k });
    });
    const a = first.map((f) => `${f.label}: ${f.value}`).join('\n');
    const merged = merge_reads(a, second.map((l) => l.text).join('\n')).text.split('\n');
    assert.equal(merged.length, first.length);
    for (const l of second) {
      if (l.from == null) continue;
      if (l.unclear) { unsure++; assert.ok(merged[l.from].includes(MARK), `조합 ${n}\n첫째:\n${a}\n둘째:\n${second.map((x) => x.text).join('\n')}\n결과:\n${merged.join('\n')}\n표시가 사라진 줄: ${merged[l.from]}`); }
      if (l.changed) { diff++; if (merged[l.from].includes(MARK)) flagged_diff++; }
    }
    runs++;
  }
  assert.ok(runs === 3000 && unsure > 3000, `${unsure}`);
  // 서로 다르게 읽은 값도 거의 다 표시된다 (줄을 빼고 더해 자리를 못 맞춘 일부만 빠짐)
  assert.ok(flagged_diff / diff > 0.9, `${flagged_diff}/${diff}`);
});

// ---- ④ 묶음 수: 영문 x3 등 ----
test("11차 ④: 'x3' · 'X 3' · '3x' · '×3EA' · 'set of 3' · '세 팩' · 'Triple Pack'도 묶음 수로 읽어 2팩 제품과 다른 규격으로 본다", async () => {
  const { other_variant_name, similar_name, same_name_base } = await import('@/features/products/word_check');
  const n = '가상 떡볶이';
  for (const mine of [`${n} 2팩`, `${n} 100g 2팩`, `${n} 100g × 2`, `${n} 100g x2`, `${n} 2 packs`]) {
    const g = mine.includes('100g') ? ' 100g' : '';
    for (const three of ['x3', 'X3', 'x 3', 'X 3', '3x', '3X', '×3', '× 3', '*3', '✕3', 'Ｘ３', 'х3', '×3EA', 'x3 ea', 'x3팩', '3팩', '3 packs', '3-pack', 'pack of 3', 'set of 3', '3개들이', '3번들', '3P', '세 팩', '세 개', 'Triple Pack', 'three pack', '3입', '3 pcs']) {
      const line = `${n}${g} ${three}`;
      assert.equal(same_name_base(line, mine), true, `몸통 ${line} ⇄ ${mine}`);
      assert.equal(other_variant_name(line, mine), true, `${line} ⇄ ${mine}`);
      assert.equal(other_variant_name(mine, line), true, `${mine} ⇄ ${line}`);
      assert.equal(similar_name(line, mine), false, `${line} ~ ${mine}`);
    }
    for (const two of ['x2', 'X 2', '2x', '×2', '2팩', '2 packs', 'pack of 2', 'set of 2', '2개들이', '2P', '두 팩', 'Twin Pack', 'two pack', '×2EA']) {
      const line = `${n}${g} ${two}`;
      assert.equal(other_variant_name(line, mine), false, `${line} ⇄ ${mine}`);
      assert.equal(other_variant_name(mine, line), false, `${mine} ⇄ ${line}`);
    }
  }
  // 붙여 쓴 것, 용량 앞에 쓴 것
  for (const [line, mine] of [[`${n}x3`, `${n} 2팩`], [`${n} 100gx3`, `${n} 100g 2팩`], [`${n} 3x100g`, `${n} 100g 2팩`], [`${n} 100g X3`, `${n} 100g 2EA`]]) assert.equal(other_variant_name(line, mine), true, `${line} ⇄ ${mine}`);
  // 낱말 속의 x · 이름 속의 수 낱말은 묶음 수가 아니다
  for (const [line, mine] of [['Tteok Mix 3', 'Tteok Mix 2'], ['가상 Box 3', '가상 Box 2'], ['두부 떡볶이', '두부 떡볶이 2팩'], ['세모 떡볶이 2팩', '세모 떡볶이 2팩'], ['한우 떡볶이', '한우 떡볶이 2팩']]) {
    assert.equal(other_variant_name(line, mine), false, `${line} ⇄ ${mine}`);
  }
  assert.equal(same_name_base('두부 떡볶이', '두부 떡볶이 2팩'), true);
  assert.equal(same_name_base('세모 떡볶이 2팩', '네모 떡볶이 2팩'), false);
});

test('11차 ④: 정현님 사례 — 사진 자료 제목이 x3이면 2팩 제품에 소비기한을 넣지 않는다 (자료 읽기 → 적용)', async () => {
  const { read_material } = await import('@/features/products/save');
  const { apply_all } = await import('@/features/products/apply_changes');
  const rest = `조리 설명: ${MARK}\n포장 재질: ${MARK}\n기타 표시: ${MARK}\n\n[조각 2]\n구성품: ${d0.components[0].component.name}\n소비기한: 6개월`;
  for (const [mine, title, expected] of [
    ['가상 떡볶이 100g 2팩', '가상 떡볶이 100g x3', null], ['가상 떡볶이 2팩', '가상 떡볶이 x3', null], ['가상 떡볶이 2팩', '가상 떡볶이 X 3', null], ['가상 떡볶이 100g × 2', '가상 떡볶이 100g x3', null],
    ['가상 떡볶이 100g 2팩', '가상 떡볶이\n가상 떡볶이 100g 3x', null], ['가상 떡볶이 2팩', '가상 떡볶이 ×3EA', null], ['가상 떡볶이 2팩', '가상 떡볶이 Triple Pack', null], ['가상 떡볶이 2팩', '가상 떡볶이 세 팩', null],
    ['가상 떡볶이 100g 2팩', '가상 떡볶이 100g x2', '6개월'], ['가상 떡볶이 2팩', '가상 떡볶이 X 2', '6개월'], ['가상 떡볶이 2팩', '가상 떡볶이 Twin Pack', '6개월'],
  ] as const) {
    const form = F.to_form(d0);
    form.p.name_ko = mine; form.p.name_en = ''; form.p.date_period = '';
    const r = await read_material({ form }, `[조각 1]\n${title}\n${rest}`, {}, '가상 포장사진.jpg', undefined, true, false);
    const copy = structuredClone(form);
    apply_all(copy, V.validate_import_selection(copy, [r.changes]).accepted[0]);
    assert.equal(F.to_rows(copy, d0).product.date_period, expected, `${mine} ⇄ ${title}`);
  }
});
