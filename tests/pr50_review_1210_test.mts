// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review_1210_test.mts
// 12/10 PR #50 리뷰(정현님) 네 가지 + 같은 종류를 넓혀 본 확인. 예시 데이터 모드, 가상 값만 (팀 DB · 실제 AI 호출 없음)
// ① 알레르기 제안 · '없음' 일괄 ② 영어 이름 새 구성품 자동 합치기 ③ 사진 조각을 비울 때 제목 줄 ④ 사진 영양값의 숫자 근거
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { compileFunction } from 'node:vm';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('offline'); };
type G = { __ocr: string[]; __reply: unknown };
const g = globalThis as unknown as G;
const mock = `export default class Stub { responses = {
  create: async () => ({ status: 'completed', output_text: globalThis.__ocr.shift() }),
  parse: async () => ({ output_parsed: globalThis.__reply }),
} }`;
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  if (name === 'openai') return { url: `data:text/javascript,${encodeURIComponent(mock)}`, shortCircuit: true };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const { prepare_material, read_material, save_product } = await import('@/features/products/save');
const F = await import('@/features/products/form');
const { suggest_allergens } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { find_holds } = await import('@/features/products/holds');
const { validate_import_selection } = await import('@/features/products/import_validation');
const { apply_all } = await import('@/features/products/apply_changes');
const { blank_heavy_pieces } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers } = await import('@/features/products/source_numbers');
type Change = import('@/features/products/change').Change;
const CODE = 'demo-tteokbokki';
const ai = (on: boolean) => { if (on) { process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'offline'; } else { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; } };

// ───────── ① 알레르기 ─────────
const KR22 = ['난류', '알류', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기', '복숭아', '토마토', '아황산류', '호두', '닭고기', '쇠고기', '오징어', '조개류', '굴', '전복', '홍합', '잣'];
test('① 22종의 이름 자체와 흔한 다른 이름은 모두 제안이 나오고, 긴 낱말 속 짧은 낱말은 세지 않는다', () => {
  for (const n of KR22) assert.ok((suggest_allergens(n) ?? []).length === 1, `${n} → ${JSON.stringify(suggest_allergens(n))}`);
  const eq = (n: string, want: string[] | null, en = '') => assert.deepEqual(suggest_allergens(n, en), want, `${n} ${en}`);
  eq('난류', ['알류']); eq('메밀', ['메밀']); eq('땅콩', ['땅콩']); eq('밀가루', ['밀']); eq('정제수', []);
  eq('메밀가루', ['메밀']); eq('땅콩분태', ['땅콩']); eq('밀크파우더', ['우유']); eq('가상가루', ['메밀'], 'Buckwheat flour'); eq('가상분말', ['땅콩'], 'Peanut powder');
  eq('땅콩버터', ['땅콩']); eq('코코아버터', []); eq('코코넛밀크', []); eq('탈지대두', ['대두']); eq('완두콩', []); eq('밀감', []);
  eq('난각칼슘', ['알류']); eq('계란흰자', ['알류']); eq('버터밀크', ['우유']); eq('대두유', ['대두']); eq('간장게장', ['대두', '게']);
});

test("① 이름만으로 알 수 없는 줄은 null(직접 확인): 22종 밖 수출국 알레르기 · 제안 낱말 없는 가공 원료 · 빠졌다는 표시", () => {
  for (const n of ['참깨', '참기름', '아몬드', '헤이즐넛 페이스트', '멸치액젓', '가다랑어추출물', '겨자분', '셀러리', '보리', '맥아엿', '오트밀', '문어', '콩나물',
    '젤라틴', '어유', '가상소스', '복합조미식품', '합성향료', '어묵', '게맛살', '라면사리', '카레분', '마가린', '글루텐프리 믹스', '유당 무첨가 크림']) assert.equal(suggest_allergens(n), null, n);
  for (const en of ['Roasted sesame', 'Hazelnut paste', 'Fish sauce', 'Mustard', 'Barley malt', 'Seasoning mix', 'Wheat Free Sauce']) assert.equal(suggest_allergens('가상원료', en), null, en);
  // 흔한 단순 원료는 그대로 '없음 일괄' 대상([])이다
  for (const n of ['정제수', '설탕', '소금', '양파분말', '마늘가루', '다시마분말', '쌀가루', '고춧가루', '옥수수전분', '말토덱스트린']) assert.deepEqual(suggest_allergens(n), [], n);
  // 12/10 재검토: 원료가 정해지지 않는 넓은 이름(식용유 · 당면)과 모르는 이름(가상원료)은 '없음 일괄' 대상이 아니다 → tests/pr50_review2_1210_test.mts
  for (const n of ['식용유', '당면', '가상원료']) assert.equal(suggest_allergens(n), null, n);
  assert.deepEqual(suggest_allergens('', 'Maltodextrin'), []); assert.equal(suggest_allergens('가상원료', 'Maltodextrin'), null);
});

// 입력 화면의 실제 코드(AllergenChecks)를 그대로 돌린다 (React 그리기만 단순화) — 정현님 재현 시험과 같은 방법
const ts = createRequire(resolve('package.json'))('typescript');
const form_path = resolve('src/features/products/components/product_form.tsx');
const ast = ts.createSourceFile(form_path, readFileSync(form_path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = ast.statements.find((n: { name?: { text: string } }) => ts.isFunctionDeclaration(n) && n.name?.text === 'AllergenChecks');
const js = ts.transpileModule(component.getText(ast), { compilerOptions: { jsx: ts.JsxEmit.React, jsxFactory: 'el', target: ts.ScriptTarget.ESNext } }).outputText;
type El = { type: unknown; children: unknown[]; props: { onClick?: () => void } | null };
const deps = { el: (type: unknown, props: El['props'], ...children: unknown[]): El => ({ type, props, children }), useMemo: (f: () => unknown) => f(),
  ALLERGEN_TONE: new Proxy({}, { get: (_, st) => ({ text: String(st), color: '' }) }), cx: (v: string) => v, ui: { input: '' }, suggest_allergens: () => [],
  allergen_entries: F.allergen_entries, allergen_line: F.allergen_line, allergen_status: F.allergen_status, parse_ingredients: F.parse_ingredients, split_allergens: F.split_allergens };
const AllergenChecks = compileFunction(`${js}\nreturn AllergenChecks;`, Object.keys(deps))(...Object.values(deps));
const flat = (v: unknown): El[] => Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? [v as El, ...flat((v as El).children)] : [];
const text_of = (v: unknown): string => Array.isArray(v) ? v.map(text_of).join('') : v && typeof v === 'object' ? text_of((v as El).children) : String(v ?? '');

test("① 화면의 두 단추([제안 넣기] → [나머지 모두 '없음'])를 누르고 저장해 다시 읽으면: 제안은 정확히, 알 수 없는 줄은 확정되지 않고 남는다", async () => {
  const detail = (await get_product_detail(CODE))!;
  const base = F.to_form(detail); const edit = structuredClone(base); const comp = edit.comps[0];
  comp.ingredients = ['난류', '메밀', '땅콩', '밀가루', '정제수', '참깨', '가상소스', '멸치액젓'].join('\n'); comp.allergen_checks = {};
  for (const prefix of ['제안', '나머지']) {
    const tree = AllergenChecks({ comp, suggest: suggest_allergens, onChange: (v: typeof comp.allergen_checks) => { comp.allergen_checks = v; } });
    const button = flat(tree).find((x) => x.type === 'button' && text_of(x).startsWith(prefix));
    assert.ok(button, `단추 ${prefix}`); button.props!.onClick!();
  }
  const saved = await save_product(edit, undefined, base); assert.ok(saved.ok, JSON.stringify(saved));
  const after = (await get_product_detail(CODE))!;
  const got = Object.fromEntries(after.ingredients.filter((x) => x.component_id === comp.id).map((x) => [x.name, [x.allergens, after.statuses.find((s) => s.entity_type === 'ingredient' && s.entity_id === x.id && s.field_key === 'allergens')?.status]]));
  assert.deepEqual({ 난류: got['난류'], 메밀: got['메밀'], 땅콩: got['땅콩'], 밀가루: got['밀가루'], 정제수: got['정제수'] },
    { 난류: [['알류'], 'confirmed'], 메밀: [['메밀'], 'confirmed'], 땅콩: [['땅콩'], 'confirmed'], 밀가루: [['밀'], 'confirmed'], 정제수: [[], 'not_applicable'] });
  for (const n of ['참깨', '가상소스', '멸치액젓']) {
    assert.deepEqual(got[n][0], [], n);
    assert.ok(got[n][1] !== 'confirmed' && got[n][1] !== 'not_applicable', `${n}은 확정되지 않아야 함: ${got[n][1]}`);
  }
  await save_product(base, undefined, F.to_form((await get_product_detail(CODE))!));   // 예시 데이터를 되돌린다
});

// ───────── ② 새 구성품 자동 합치기 ─────────
const ko = (names: string[]) => names.map((n) => ({ id: `k~${n}`, name: n }));
test('② 이름: 한국어 이름과 이어지지 않는 영어 낱말이 있거나 종류 낱말만 같으면 자동으로 합치지 않는다', () => {
  const merged = (en: string[], kr: string[]) => CM.match_english_components(en, ko(kr)).map((m) => `${m.from}→${m.to.name}`);
  const mine = ['조랭이떡', '대파 참깨 고명', '사과 고추 소스'];
  assert.deepEqual(merged(['Peanut Sauce'], mine), []);
  assert.deepEqual(merged(['Sauce'], mine), []);                      // 종류만 같음
  assert.deepEqual(merged(['Garnish'], mine), []);
  assert.deepEqual(merged(['Soy Sauce'], mine), []);
  assert.deepEqual(merged(['Hot Garlic Sauce'], mine), []);
  assert.deepEqual(merged(['Cheese Topping'], mine), []);
  assert.deepEqual(merged(['Seaweed Flakes'], mine), []);
  // 같은 구성품은 계속 합친다
  assert.deepEqual(merged(['Rice Cakes'], mine), ['Rice Cakes→조랭이떡']);
  assert.deepEqual(merged(['Apple Chili Sauce'], mine), ['Apple Chili Sauce→사과 고추 소스']);
  assert.deepEqual(merged(['Green Onion Sesame Garnish'], mine), ['Green Onion Sesame Garnish→대파 참깨 고명']);
  assert.deepEqual(merged(['Rice Cakes', 'Totteok Powder B'], ['떡볶이떡-S', '또떡파우더B']).sort(), ['Rice Cakes→떡볶이떡-S', 'Totteok Powder B→또떡파우더B']);
  assert.deepEqual(merged(['Soy Sauce', 'Powder A'], ['간장', '파우더A']).sort(), ['Powder A→파우더A', 'Soy Sauce→간장']);
  assert.deepEqual(merged(['Sauce'], ['소스']), ['Sauce→소스']);
});

test('② 값: 자동으로 합친 구성품에 이미 다른 값이 있는 칸은 미리 체크하지 않는다 (빈 칸 · 같은 값은 그대로, 사람이 고른 합치기는 막지 않음)', () => {
  const c = (key: string, value: string): Change => ({ key, scope: '', label: '원재료', current: null, value, answer: '', evidence: '' });
  const known = [{ id: 'k1', name: '조랭이떡', current: (f: string) => (f === 'ingredients' ? '쌀(국산)\n정제소금' : f === 'amount' ? '100 g × 1' : null) }];
  const files = [[c('component:new~Rice Cakes:ingredients', '밀가루\n정제수'), c('component:new~Rice Cakes:amount', '100 g × 1'), c('component:new~Rice Cakes:food_type_kr', '떡류')]];
  const auto = CM.apply_component_choices(files, known, {});
  assert.deepEqual(auto.merged, [{ from: 'Rice Cakes', to: '조랭이떡', auto: true }]);
  const [ing, amount, type] = auto.files[0];
  assert.equal(ing.key, 'component:k1:ingredients'); assert.equal(ing.hold, CM.AUTO_MERGE_HOLD('Rice Cakes', '조랭이떡'));
  assert.equal(amount.hold, undefined); assert.equal(type.hold, undefined);
  assert.ok(find_holds([{ changes: auto.files[0], others: [] }])[0][ing.key]);
  // 사람이 '조랭이떡에 합치기'를 고른 경우
  const manual = CM.apply_component_choices(files, known, { 'Rice Cakes': 'k1' });
  assert.equal(manual.files[0][0].hold, undefined);
});

async function read_new_component(en: string, ingredients: string) {
  const base = F.to_form((await get_product_detail(CODE))!); const form = structuredClone(base);
  const field = { key: 'ingredients', value: ingredients, evidence: `${en} 원재료: ${ingredients}` };
  g.__reply = { fields: [], mentioned_products: [], extra_nutrients: [], new_components: [{ name: en, fields: [field] }] };
  ai(true);
  const read = await read_material({ form }, `제품명: ${form.p.name_ko}\n추가 동봉 구성품\n${field.evidence}`, {}, '가상 원재료표.txt');
  ai(false);
  assert.ok(read.changes.some((c) => c.key === `component:new~${en}:ingredients`), JSON.stringify(read));
  const known = form.comps.map((c) => ({ id: c.id, name: c.name, current: (key: string) => String((c as unknown as Record<string, unknown>)[key] || '') }));
  const joined = CM.apply_component_choices([read.changes], known, {});
  const holds = find_holds(joined.files.map((changes) => ({ changes, others: [] })));
  const picked = joined.files[0].filter((c) => !holds[0][c.key]);
  apply_all(form, validate_import_selection(form, [picked]).accepted.flat());
  return { base, form, joined };
}
test('② 읽기부터 기본 선택까지: 새 Peanut Sauce는 사과 고추 소스를 건드리지 않고, 자동으로 합쳐진 Rice Cakes도 조랭이떡의 원재료를 덮지 않는다', async () => {
  const peanut = await read_new_component('Peanut Sauce', '땅콩, 정제수');
  assert.deepEqual(peanut.joined.merged, []);
  for (const c of peanut.base.comps) assert.equal(peanut.form.comps.find((x) => x.id === c.id)!.ingredients, c.ingredients, c.name);
  const rice = await read_new_component('Rice Cakes', '밀가루, 정제수');
  assert.equal(rice.joined.merged.length, 1);
  for (const c of rice.base.comps) assert.equal(rice.form.comps.find((x) => x.id === c.id)!.ingredients, c.ingredients, c.name);
});

// ───────── ③ 사진 조각을 비울 때 ─────────
const U = '[판독 불가]';
test("③ 제품 이름을 모르는 단계에서 조각을 비워도 '제목처럼 보이는 줄'(규격 · 맛이 적힌 또렷한 줄)은 남기고, 값 줄 · 흐린 줄은 남기지 않는다", () => {
  const piece = (lines: string[]) => blank_heavy_pieces(`[조각 1]\n${lines.join('\n')}\n\n[조각 2]\n소비기한: 6개월`);
  const blur = [`조리 설명: ${U}`, `포장 재질: ${U}`, `기타 표시: ${U}`];
  for (const title of ['가상 떡볶이 100g 3팩', '가상 떡볶이 순한맛', '가상 떡볶이 2인분', 'Sample Tteokbokki 100g x 3', '가상 떡볶이 트리플 팩']) {
    const out = piece([title, ...blur]);
    assert.ok(out.includes('[읽지 않은 조각 · 판독 불가 3곳]'), out); assert.ok(out.split('\n').includes(title), `${title}\n${out}`);
  }
  for (const gone of ['내용량: 300g', '나트륨 500mg', '중량 300g', `가상 떡볶이 100g ${U}팩`, '100g | 3팩 | 6개월', '끓는 물 500ml에 넣고 3분간 끓입니다.']) {
    assert.ok(!piece([gone, ...blur]).split('\n').includes(gone), gone);
  }
});

for (const [label, title, name, want] of [
  ['다른 묶음 수', '가상 떡볶이 100g 3팩', '가상 떡볶이 100g 2팩', null],
  ['다른 맛', '가상 떡볶이 순한맛', '가상 떡볶이 매운맛', null],
  ['다른 묶음 수(다르게 적음)', '가상 떡볶이 100g 트리플 팩', '가상 떡볶이 100g 2팩', null],
  ['같은 규격', '가상 떡볶이 100g 2팩', '가상 떡볶이 100g 2팩', '6개월'],
  ['같은 규격(다르게 적음)', '가상 떡볶이 100g × 2', '가상 떡볶이 100g 2팩', '6개월'],
] as const) {
  test(`③ 사진 등록부터 읽기까지 — ${label}: 흐린 조각의 제목 '${title}' → 등록 제품 '${name}'의 소비기한 ${want ?? '적용 안 함'}`, async () => {
    const detail = (await get_product_detail(CODE))!;
    const form = F.to_form(detail); form.p.name_ko = name; form.p.name_en = ''; form.p.date_period = '';
    ai(true); process.env.OCR_DOUBLE_READ = '0';
    g.__ocr = [[title, `조리 설명: ${U}`, `포장 재질: ${U}`, `기타 표시: ${U}`].join('\n'), `구성품: ${form.comps[0].name}\n소비기한: 6개월`];
    const data = new FormData(); data.set('image_ok', '1');
    for (const id of ['A', 'B']) data.append('piece', new File([id], `${id}.jpg`, { type: 'image/jpeg' }));
    const prepared = await prepare_material(data); ai(false);
    assert.ok(prepared.from_image, JSON.stringify(prepared.warnings));
    assert.ok(prepared.clean.includes(title), prepared.clean);
    const read = await read_material({ form }, prepared.clean, {}, '가상 포장사진.jpg', undefined, true, false);
    const holds = find_holds([{ changes: read.changes, others: [] }])[0];
    apply_all(form, validate_import_selection(form, [read.changes.filter((c) => !holds[c.key])]).accepted[0]);
    assert.equal(F.to_rows(form, detail).product.date_period, want);
    if (want === null) assert.equal(read.excluded_kind, 'product');
  });
}

// ───────── ④ 사진 영양값의 숫자 근거 ─────────
test('④ 영양값 숫자는 그 영양소의 자리에서만 근거를 찾는다: 다음 줄 · 같은 줄의 다른 영양소 숫자와 % 숫자는 근거가 아니다', () => {
  const label = (value: string): Change => ({ key: 'product:p1:label_nutrition', scope: '', label: '표시 영양정보', current: null, value, answer: '', evidence: '' });
  const held = (value: string, source: string) => !!hold_unsupported_numbers([label(value)], source)[0].hold;
  const v = '100g당 지방 3 g, 단백질 3 g';
  // 정현님 사례
  assert.equal(held(v, '100g당\n지방 | 3 g\n단백질 | 3 g'), false);
  assert.equal(held(v, '100g당\n지방 | 0.8 g\n단백질 | 3 g'), true);
  assert.equal(held(v, `100g당\n지방 | ${U}\n단백질 | 3 g`), true);
  // 넓혀 본 것
  assert.equal(held(v, '100g당 탄수화물 60 g 지방 0.8 g 단백질 3 g'), true, '한 줄에 여러 영양소');
  assert.equal(held(v, '100g당 탄수화물 60 g, 지방 3 g, 단백질 3 g'), false);
  assert.equal(held(v, '지방 | 0.8 g | 3 %\n단백질 | 3 g | 5 %'), true, '% 숫자');
  assert.equal(held(v, '지방 0.8g(3%)\n단백질 3g(5%)'), true, '괄호 안 %');
  assert.equal(held(v, '단백질 | 3 g\n지방 | 0.8 g'), true, '순서가 바뀐 표');
  assert.equal(held(v, 'Total Fat | 0.8 g\nProtein | 3 g'), true, '영문 표');
  assert.equal(held(v, 'per 100 g\nTotal Fat | 3 g\nSaturated Fat | 0 g\nProtein | 3 g'), false);
  assert.equal(held('100g당 지방 3 g, 포화지방 0 g, 단백질 3 g', '지방 | 0.8 g\n포화지방 | 3 g\n단백질 | 3 g'), true, '포화지방의 3은 지방의 근거가 아니다');
  // 이름 줄 아래에 값이 따로 적힌 표는 계속 읽는다 (칸 수가 같으면 같은 칸만)
  // (12/10 재검토: 읽은 기준 '100g당'이 원문에 있어야 한다 → 원문에 기준 줄을 넣음)
  assert.equal(held(v, '100g당\n지방\n3 g\n단백질\n3 g'), false);
  assert.equal(held(v, '지방\n0.8 g\n단백질\n3 g'), true);
  assert.equal(held(v, '100g당\n탄수화물 | 지방 | 단백질\n60 g | 3 g | 3 g'), false);
  assert.equal(held(v, '탄수화물 | 지방 | 단백질\n60 g | 0.8 g | 3 g'), true, '머리 줄 아래 값 줄: 같은 칸만');
  // 구성품 영양값(칸 하나)도 같다
  const comp: Change = { key: 'component:c1:nutrition.fat', scope: '', label: '지방', current: null, value: '3', answer: '', evidence: '' };
  assert.ok(hold_unsupported_numbers([comp], '지방 | 0.8 g\n단백질 | 3 g')[0].hold);
  assert.equal(hold_unsupported_numbers([comp], '지방 | 3 g\n단백질 | 3 g')[0].hold, undefined);
});
