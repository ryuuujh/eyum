// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review2_1210_test.mts
// 12/10 PR #50 재검토(정현님) 네 가지 + 같은 종류를 넓혀 본 확인. 예시 데이터 모드, 가상 값만 (팀 DB · 실제 AI 호출 없음)
// ① '없음 일괄'은 아는 원료 이름만 ② 한쪽에만 있는 원료 · 맛 낱말이면 자동으로 합치지 않음 ③ 영양소 이름으로 시작하는 제목 · 두 줄 제목 ④ 영양값 근거: 같은 영양소 줄 · 단위 · 기준 칸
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
  parse: async () => ({ output_parsed: typeof globalThis.__reply === 'function' ? globalThis.__reply() : globalThis.__reply }),
} }`;
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  if (name === 'openai') return { url: `data:text/javascript,${encodeURIComponent(mock)}`, shortCircuit: true };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const { prepare_material, read_material, save_product } = await import('@/features/products/save');
const F = await import('@/features/products/form');
const { suggest_allergens, ingredient_words } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { find_holds } = await import('@/features/products/holds');
const { validate_import_selection } = await import('@/features/products/import_validation');
const { apply_all } = await import('@/features/products/apply_changes');
const { blank_heavy_pieces, variant_title } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers } = await import('@/features/products/source_numbers');
const { catalog_for } = await import('@/features/products/extract');
type Change = import('@/features/products/change').Change;
const CODE = 'demo-tteokbokki';
const ai = (on: boolean) => { if (on) { process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'offline'; } else { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; } };

// ───────── ① 알레르기 '없음' 일괄 ─────────
test("① '없음 일괄' 대상([])은 이름 전체가 아는 원료 낱말일 때뿐이다 — 모르는 이름은 모두 null(직접 확인)", () => {
  const eq = (n: string, want: string[] | null, en = '') => assert.deepEqual(suggest_allergens(n, en), want, `${n} ${en}`);
  // 정현님 사례
  eq('살균액란', ['알류']); eq('귀리우유', null); eq('귀리', null); eq('정제수', []);
  // 알류의 다른 이름
  for (const n of ['액란', '전란액', '난백액', '난황분말', '건조란백', '난분', '가공란', '훈제란', '메추리란', 'Liquid Egg', 'Ovalbumin']) assert.deepEqual(suggest_allergens(n), ['알류'], n);
  // 수출국 표시 대상은 다른 낱말을 지우기 전의 이름에서 찾는다 (우유가 아니라고 지울 때 같이 지워지지 않게)
  for (const n of ['귀리우유', '오트밀크', '귀리크림', '아몬드밀크', '캐슈버터', '귀리 우유', 'Oat Milk', 'Oat Cream', '흑임자', '들기름', '명란', '날치알']) assert.equal(suggest_allergens(n), null, n);
  // 모르는 이름 · 원료가 정해지지 않는 넓은 이름 · 원료 이름이 아닌 말: '없음'으로 미리 확정할 수 없다
  for (const n of ['가상원료', '글루코노델타락톤', '식용유', '식물성유지', '전분', '변성전분', '야채', '혼합제제', '유산균', '카라멜', '당면', '고추냉이', '소금빵', '쌀과자', '감자칩', '수산물', '해물', '떡', '밀키트', '유화제', '산화방지제', '향료', '쌀우유', '쌀크림', '버터넛',
    'Mystery Powder', 'Rice Cakes', 'Donut', '설탕 가상원료', '가상원료(국산)', '정제수 외 3종']) assert.equal(suggest_allergens(n), null, n);
  // 알레르기 낱말이 든 모르는 이름: 제안이 나오거나 직접 확인이고, '없음'은 아니다
  for (const n of ['가상버터', '가상콩', '가상밀크']) assert.notDeepEqual(suggest_allergens(n), [], n);
  // 아는 원료: 꾸밈말 · 원산지 · 괄호가 붙어도 된다
  for (const n of ['정제수', '쌀(국산)', '쌀 (미국산)', '정제소금', '천일염(국산)', '유기농 사탕수수당', '양파분말', '마늘가루', '건조파', '볶은소금', '구연산(중국산)', '비타민C', '비타민B1', '파프리카추출색소', 'L-글루탐산나트륨',
    "5'-리보뉴클레오티드이나트륨", 'D-소비톨', '효모추출물', '표고버섯분말', '생강농축액', '사과농축과즙', '레몬즙', '팜유', '미강유', '코코아버터', '코코넛밀크', '완두콩', '밀감', '로커스트콩검', '파프리카',
    'Sugar', 'Cane Sugar', 'Purified Water', 'Red Pepper Powder', 'Onions']) assert.deepEqual(suggest_allergens(n), [], n);
  // 한글 이름이 아는 원료면 영문 이름에 모르는 낱말이 있어도 되지만, 영문 이름의 알레르기 낱말 · 표시 대상은 그대로 본다
  eq('설탕', [], 'Saccharose'); eq('설탕', ['밀'], 'Wheat Sugar'); eq('설탕', null, 'Oat Sugar'); eq('가상원료', null, 'Sugar');
});

test("① 아는 원료 낱말에 알레르기 · 표시 대상 낱말을 붙여도 '없음 일괄'에 들지 않는다 (낱말을 섞어 넓게 확인)", () => {
  const risky = ['밀', '대두', '우유', '땅콩', '액란', '귀리', '참깨', '보리', '멸치', '아몬드', '새우', '굴', '호두', '겨자', '셀러리', '젤라틴', '가상'];
  const safe = ['분말', '가루', '추출물', '농축액', '설탕', '소금', '정제', '건조', '쌀', '양파'];
  for (const r of risky) for (const s of safe) for (const n of [`${r}${s}`, `${s}${r}`, `${r} ${s}`, `${s}(${r})`]) {
    const got = suggest_allergens(n);
    assert.ok(got === null || got.length > 0, `${n} → ${JSON.stringify(got)}`);
  }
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

test("① 화면의 두 단추를 누르고 저장해 다시 읽으면: 살균액란은 알류, 귀리우유 · 귀리 · 모르는 이름은 확정되지 않고, 아는 원료만 '없음'", async () => {
  const detail = (await get_product_detail(CODE))!;
  const base = F.to_form(detail); const edit = structuredClone(base); const comp = edit.comps[0];
  comp.ingredients = ['난류', '메밀', '땅콩', '밀가루', '정제수', '귀리우유', '귀리', '살균액란', '가상원료', '식용유', '쌀(국산)', '오트밀크'].join('\n'); comp.allergen_checks = {};
  for (const prefix of ['제안', '나머지']) {
    const tree = AllergenChecks({ comp, suggest: suggest_allergens, onChange: (v: typeof comp.allergen_checks) => { comp.allergen_checks = v; } });
    const button = flat(tree).find((x) => x.type === 'button' && text_of(x).startsWith(prefix));
    assert.ok(button, `단추 ${prefix}`); button.props!.onClick!();
  }
  const saved = await save_product(edit, undefined, base); assert.ok(saved.ok, JSON.stringify(saved));
  const after = (await get_product_detail(CODE))!;
  const got = Object.fromEntries(after.ingredients.filter((x) => x.component_id === comp.id).map((x) => [x.name, [x.allergens, after.statuses.find((s) => s.entity_type === 'ingredient' && s.entity_id === x.id && s.field_key === 'allergens')?.status]]));
  assert.deepEqual({ 난류: got['난류'], 살균액란: got['살균액란'], 밀가루: got['밀가루'], 정제수: got['정제수'], 쌀: got['쌀'] },
    { 난류: [['알류'], 'confirmed'], 살균액란: [['알류'], 'confirmed'], 밀가루: [['밀'], 'confirmed'], 정제수: [[], 'not_applicable'], 쌀: [[], 'not_applicable'] });
  for (const n of ['귀리우유', '귀리', '가상원료', '식용유', '오트밀크']) {
    assert.deepEqual(got[n][0], [], n);
    assert.ok(got[n][1] !== 'confirmed' && got[n][1] !== 'not_applicable', `${n}은 확정되지 않아야 함: ${got[n][1]}`);
  }
  await save_product(base, undefined, F.to_form((await get_product_detail(CODE))!));   // 예시 데이터를 되돌린다
});

// ───────── ② 새 구성품 자동 합치기 ─────────
const ko = (names: string[]) => names.map((n) => ({ id: `k~${n}`, name: n }));
test('② 이름: 원료 · 맛 · 종류를 가르는 낱말이 한쪽에만 있으면 자동으로 합치지 않는다 (점수로 봐주지 않음)', () => {
  const merged = (en: string[], kr: string[]) => CM.match_english_components(en, ko(kr)).map((m) => `${m.from}→${m.to.name}`);
  const mine = ['조랭이떡', '대파 참깨 고명', '사과 고추 소스'];
  // 영어 이름에만 있는 낱말 (사전에 있는 낱말이어도)
  for (const en of ['Peanut Apple Chili Sauce', 'Spicy Apple Chili Sauce', 'Sesame Apple Chili Sauce', 'Almond Apple Chili Sauce', 'Apple Chili Garlic Sauce', 'Apple Chili Sauce Powder', 'Apple Chili Sauce 2', 'Walnut Rice Cakes', 'Cheese Rice Cakes',
    'Green Onion Sesame Peanut Garnish']) assert.deepEqual(merged([en], mine), [], en);
  // 한국어 이름에만 있는 낱말 (사전 낱말 · 사전에 없는 원료 낱말)
  for (const [en, kr] of [['Apple Chili Sauce', '땅콩 사과 고추 소스'], ['Apple Chili Sauce', '복숭아 사과 고추 소스'], ['Sauce', '복숭아 소스'], ['Sauce', '레몬 소스'], ['Sauce', '망고 소스'], ['Sauce', '고추장 소스'], ['Sauce', '로제 소스'],
    ['Rice Cakes', '호두 조랭이떡'], ['Rice Cakes', '밀떡'], ['Powder', '치즈 분말'], ['Sauce', '참깨 소스']]) assert.deepEqual(merged([en], [kr]), [], `${en} ⇄ ${kr}`);
  // 같은 구성품은 계속 합친다: 낱말이 모두 이어지거나, 한국어에만 있는 말이 원료가 아닌 상표 · 모양 말 · 제품 이름일 때
  for (const [en, kr] of [['Rice Cakes', '조랭이떡'], ['Rice Cakes', '떡볶이떡-S'], ['Apple Chili Sauce', '사과 고추 소스'], ['Chili Apple Sauce', '사과 고추 소스'], ['Apple Chili Sauce Pack', '사과 고추 소스'], ['Peanut Apple Chili Sauce', '땅콩 사과 고추 소스'],
    ['Totteok Powder B', '또떡파우더B'], ['Sauce Mix S', '소스믹스S'], ['Mango Sauce', '망고 소스'], ['Lemon Sauce', '레몬 소스'], ['Gochujang Sauce', '고추장 소스'], ['Soy Sauce', '간장'], ['Sauce', '떡볶이 소스'], ['Green Onion Sesame Garnish', '대파 참깨 고명']]) {
    assert.deepEqual(merged([en], [kr]), [`${en}→${kr}`], `${en} ⇄ ${kr}`);
  }
  assert.deepEqual(ingredient_words('복숭아 망고 소스').sort(), ['망고', '복숭아']); assert.deepEqual(ingredient_words('조랭이'), []);
});

async function read_new_component(en: string, field_key: string, value: string) {
  const base = F.to_form((await get_product_detail(CODE))!); const form = structuredClone(base);
  const field = { key: field_key, value, evidence: `${en} ${field_key === 'cross_contact' ? '교차접촉' : '원재료'}: ${value}` };
  g.__reply = { fields: [], mentioned_products: [], extra_nutrients: [], new_components: [{ name: en, fields: [field] }] };
  ai(true);
  const read = await read_material({ form }, `제품명: ${form.p.name_ko}\n추가 동봉 소스\n${field.evidence}`, {}, '가상 원재료표.txt');
  ai(false);
  assert.ok(read.changes.some((c) => c.key === `component:new~${en}:${field_key}`), JSON.stringify(read));
  const known = form.comps.map((c) => ({ id: c.id, name: c.name, current: (key: string) => String((c as unknown as Record<string, unknown>)[key] || '') }));
  const joined = CM.apply_component_choices([read.changes], known, {});
  const holds = find_holds(joined.files.map((changes) => ({ changes, others: [] })));
  const picked = joined.files[0].filter((c) => !holds[0][c.key]);
  apply_all(form, validate_import_selection(form, [picked]).accepted.flat());
  return { base, form, joined };
}
test('② 읽기부터 기본 선택까지: Peanut Apple Chili Sauce의 교차접촉 값은 기존 사과 고추 소스의 빈 칸에 들어가지 않는다', async () => {
  for (const en of ['Peanut Apple Chili Sauce', 'Spicy Apple Chili Sauce', 'Apple Chili Sauce 2']) {
    const r = await read_new_component(en, 'cross_contact', '우유 사용 시설');
    assert.deepEqual(r.joined.merged, [], en);
    for (const c of r.base.comps) assert.equal(r.form.comps.find((x) => x.id === c.id)!.cross_contact, c.cross_contact, `${en} → ${c.name}`);
  }
  // 대조: 낱말이 모두 이어지는 이름은 계속 합쳐져 빈 칸을 채운다
  const same = await read_new_component('Apple Chili Sauce', 'cross_contact', '우유 사용 시설');
  assert.deepEqual(same.joined.merged, [{ from: 'Apple Chili Sauce', to: '사과 고추 소스', auto: true }]);
  assert.equal(same.form.comps.find((x) => x.name === '사과 고추 소스')!.cross_contact, '우유 사용 시설');
});

// ───────── ③ 사진 조각을 비울 때의 제목 ─────────
const U = '[판독 불가]';
const blur = [`조리 설명: ${U}`, `포장 재질: ${U}`, `기타 표시: ${U}`];
test("③ 영양소 · 값 이름으로 시작해도 제목이면 남긴다: 값 줄은 '이름표 바로 뒤에 숫자가 오는 줄'뿐", () => {
  const piece = (lines: string[]) => blank_heavy_pieces(`[조각 1]\n${lines.join('\n')}\n\n[조각 2]\n소비기한: 6개월`);
  for (const title of ['단백질바 100g 3팩', '단백질 쉐이크 250ml 6입', '에너지바 40g × 3', '칼슘 두유 190ml 3팩', '당류 제로 젤리 3팩', '지방 제로 요거트 100g 2팩', '열량 낮춘 떡볶이 100g 2팩', '용량 큰 가상 떡볶이 3팩',
    'Protein Bar 100g x 3', 'Energy Drink 250ml 6 pack', 'Fat Free Milk 200ml 2 pack', 'Sugar Free Jelly 3 pack']) {
    const out = piece([title, ...blur]);
    assert.ok(out.split('\n').includes(title), `${title}\n${out}`);
  }
  for (const gone of ['단백질 3 g', '단백질 3g 5%', '지방 0.8g', '나트륨 500mg', '내용량 300g', '총 내용량 300 g (100 g × 3)', '1회 제공량 30g', '열량 200kcal', 'Protein 3 g', 'Total Fat 0.8g', 'Net Wt. 300 g', 'Serving size 30 g', '중량 300g', '단백질: 3 g', '단백질 | 3 g']) {
    assert.ok(!piece([gone, ...blur]).split('\n').includes(gone), gone);
  }
  // 이름과 규격이 두 줄로 나뉜 제목은 두 줄 다 남는다. 규격 줄 위가 값 줄 · 표 줄이면 붙이지 않는다
  const two = piece(['단백질바', '100g 3팩', ...blur]).split('\n');
  assert.ok(two.includes('단백질바') && two.includes('100g 3팩'), two.join('/'));
  assert.ok(!piece(['원재료명: 가상원료', '100g 3팩', ...blur]).split('\n').includes('원재료명: 가상원료'));
  // 읽을 때: 두 줄 제목도 한 제목으로 견준다
  assert.equal(variant_title('[조각 1]\n단백질바\n100g 3팩\n\n[조각 2]\n소비기한: 6개월', ['단백질바 100g 2팩']), '단백질바 100g 3팩');
  assert.equal(variant_title('[조각 1]\n단백질바\n100g 2팩\n\n[조각 2]\n소비기한: 6개월', ['단백질바 100g 2팩']), null);
  assert.equal(variant_title('[조각 1]\n단백질바\n순한맛\n\n[조각 2]\n소비기한: 6개월', ['단백질바 매운맛']), '단백질바 순한맛');
  assert.equal(variant_title('[조각 1]\n지방\n3 g\n단백질바 100g 2팩', ['단백질바 100g 2팩']), null);
});

for (const [label, title, name, want] of [
  ['정현님 사례', ['단백질바 100g 3팩'], '단백질바 100g 2팩', null],
  ['같은 규격(대조)', ['단백질바 100g 2팩'], '단백질바 100g 2팩', '6개월'],
  ['띄어 쓴 이름', ['단백질 쉐이크 250ml 3팩'], '단백질 쉐이크 250ml 2팩', null],
  ['영문 이름', ['Protein Bar 100g x 3'], 'Protein Bar 100g x 2', null],
  ['다른 값 이름으로 시작', ['에너지바 40g 3팩'], '에너지바 40g 2팩', null],
  ['두 줄 제목', ['단백질바', '100g 3팩'], '단백질바 100g 2팩', null],
  ['두 줄 제목 · 같은 규격', ['단백질바', '100g 2팩'], '단백질바 100g 2팩', '6개월'],
] as const) {
  test(`③ 사진 등록부터 읽기까지 — ${label}: 흐린 조각의 제목 '${title.join(' / ')}' → 등록 제품 '${name}'의 소비기한 ${want ?? '적용 안 함'}`, async () => {
    const detail = (await get_product_detail(CODE))!;
    const form = F.to_form(detail); form.p.name_ko = name; form.p.name_en = ''; form.p.date_period = '';
    ai(true); process.env.OCR_DOUBLE_READ = '0';
    g.__ocr = [[...title, ...blur].join('\n'), `구성품: ${form.comps[0].name}\n소비기한: 6개월`];
    const data = new FormData(); data.set('image_ok', '1');
    for (const id of ['A', 'B']) data.append('piece', new File([id], `${id}.jpg`, { type: 'image/jpeg' }));
    const prepared = await prepare_material(data); ai(false);
    assert.ok(prepared.from_image, JSON.stringify(prepared.warnings));
    for (const line of title) assert.ok(prepared.clean.split('\n').includes(line), prepared.clean);
    const read = await read_material({ form }, prepared.clean, {}, '가상 포장사진.jpg', undefined, true, false);
    const holds = find_holds([{ changes: read.changes, others: [] }])[0];
    apply_all(form, validate_import_selection(form, [read.changes.filter((c) => !holds[c.key])]).accepted[0]);
    assert.equal(F.to_rows(form, detail).product.date_period, want);
    if (want === null) assert.equal(read.excluded_kind, 'product');
  });
}

// ───────── ④ 영양값의 근거: 같은 영양소 줄 · 같은 단위 · 같은 기준 칸 ─────────
const label = (value: string): Change => ({ key: 'product:p1:label_nutrition', scope: '', label: '표시 영양정보', current: null, value, answer: '', evidence: '' });
const why = (value: string, source: string, opts: { photo?: boolean } = {}) => hold_unsupported_numbers([label(value)], source, opts)[0].hold ?? '';
test('④ 단위: 같은 단위이거나 정확히 환산한 값일 때만 근거다. 단위가 다른 같은 숫자 · 읽은 값에만 붙은 단위는 근거가 아니다', () => {
  // 정현님 사례 (가)와 대조
  assert.match(why('100g당 나트륨 500 mg', '100g당\n나트륨 | 500 µg'), /나트륨 500mg.*단위가 다름/);
  assert.equal(why('100g당 나트륨 500 mg', '100g당\n나트륨 | 500 mg'), '');
  // 넓혀 본 것
  for (const src of ['나트륨 | 500 μg', '나트륨 | 500 mcg', '나트륨 | 500 ㎍', '나트륨 | 500 g', '나트륨 500µg', 'Sodium | 500 µg', '나트륨(µg) | 500', '항목 | 결과 | 단위\n나트륨 | 500 | µg']) assert.ok(why('100g당 나트륨 500 mg', `100g당\n${src}`), src);
  for (const src of ['나트륨 | 0.5 g', '나트륨 0.5g', '나트륨 | 500,000 µg', '나트륨(mg) | 500', '나트륨(mg/100g) | 500', '항목 | 결과 | 단위\n나트륨 | 500 | mg', 'Sodium | 500 mg', '항목: 나트륨 | 함량: 500 | 단위: mg']) assert.equal(why('100g당 나트륨 500 mg', `100g당\n${src}`), '', src);
  assert.equal(why('100g당 지방 3 g', '100g당\n지방 3000 mg'), ''); assert.ok(why('100g당 지방 3 g', '100g당\n지방 3 mg'));
  // 단위가 어디에도 없는 원문 숫자: 읽은 값에도 단위가 없을 때만 그 칸의 기본 단위로 견준다
  assert.match(why('100g당 나트륨 500 mg', '100g당\n나트륨 | 500'), /단위가 없음/);
  assert.equal(why('100g당 나트륨 500', '100g당\n나트륨 | 500'), '');
  assert.ok(why('100g당 나트륨 500', '100g당\n나트륨 | 500 µg'));
  // 열량: kcal로 적힌 값이 있으면 그 값만, kJ만 있으면 kJ를 바꾼 값
  assert.equal(why('100g당 열량 268 kcal', '100g당 열량 1121 kJ (268 kcal)'), ''); assert.ok(why('100g당 열량 1121 kcal', '100g당 열량 1121 kJ (268 kcal)'));
  assert.equal(why('100g당 열량 1,046 kJ', '100g당\n열량 1046 kJ'), ''); assert.ok(why('100g당 열량 1046 kcal', '100g당\n열량 1046 kJ'));
  assert.ok(why('100g당 열량 2000 kcal', '100g당 열량 250 kcal\n1일 영양성분 기준치에 대한 비율(%)은 2,000kcal 기준이므로 개인의 필요 열량에 따라 다를 수 있습니다.'));
});

test('④ 기준: 값이 여러 기준 칸에 있으면 읽은 기준의 칸이어야 한다. 정할 수 없으면 보류', () => {
  const two = '영양성분 | 100g당 | 1회(25g)당\n지방 | 4 g | 1 g';
  // 정현님 사례 (나)
  assert.match(why('100g당 지방 1 g', `100g당\n${two}`), /지방 1g.*기준/);
  assert.equal(why('100g당 지방 4 g', two), ''); assert.equal(why('1회 제공량(25g)당 지방 1 g', two), ''); assert.ok(why('1회 제공량(25g)당 지방 4 g', two));
  // 넓혀 본 것: 머리가 말로만 적힘 · 칸 없이 적힘 · 엑셀 꼴 · 기준이 값 앞에 적힘 · 한 칸이 흐림 · 기준 없이 읽음
  assert.equal(why('1회 제공량당 지방 1 g', '영양성분 | 100g당 | 1회 제공량당\n지방 | 4 g | 1 g'), ''); assert.ok(why('100g당 지방 1 g', '영양성분 | 100g당 | 1회 제공량당\n지방 | 4 g | 1 g'));
  assert.ok(why('100g당 지방 1 g', '영양성분 100g당 1회(25g)당\n지방 4 g 1 g')); assert.ok(why('100g당 지방 4 g', '영양성분 100g당 1회(25g)당\n지방 4 g 1 g'), '칸이 없으면 어느 값이 어느 기준인지 정할 수 없다');
  assert.ok(why('100g당 지방 1 g', '항목: 지방 | 100g당: 4 g | 1회(25g)당: 1 g', { photo: false })); assert.equal(why('100g당 지방 4 g', '항목: 지방 | 100g당: 4 g | 1회(25g)당: 1 g', { photo: false }), '');
  assert.ok(why('100g당 지방 1 g', '100g당 지방 4g 단백질 12g\n1회 제공량(25g)당 지방 1g 단백질 3g')); assert.equal(why('100g당 지방 4 g', '100g당 지방 4g 단백질 12g\n1회 제공량(25g)당 지방 1g 단백질 3g'), '');
  assert.ok(why('100g당 지방 1 g', `영양성분 | 100g당 | 1회(25g)당\n지방 | ${U} | 1 g\n단백질 | 12 g | 3 g`), '100g당 칸이 흐려도 1회분 칸 값을 100g당으로 받지 않는다');
  assert.ok(why('지방 1 g', two), '기준 없이 읽은 값');
  // 읽은 기준이 원문에 없으면 보류 (기준 줄이 잘린 사진 · 1회분 표를 100g당으로 읽음)
  assert.match(why('100g당 지방 3 g', '지방 | 3 g'), /기준.*자료에 없음/); assert.ok(why('100g당 지방 3 g', '1회 제공량(30g)당\n지방 | 3 g'));
  assert.equal(why('1팩(110g)당 지방 3 g', '영양정보 | 총 내용량 110g | 1회 제공량 1팩\n지방 | 3 g | 5 %'), ''); assert.equal(why('1회 제공량(1팩)당 지방 3 g', '영양정보 | 총 내용량 110g | 1회 제공량 1팩\n지방 | 3 g | 5 %'), '');
  // 기준 칸이 하나뿐인 보통 표 · 같은 값이 두 번 적힌 자료는 그대로 받는다
  assert.equal(why('100g당 지방 3 g, 단백질 3 g', '영양정보 (100g당)\n지방 3g 5%\n단백질 3g 5%'), ''); assert.equal(why('100g당 지방 3 g', '100g당\n지방 | 3 g\nTotal Fat | 3 g'), '');
});

test('④ 영양소 줄: 그 영양소 줄이 원문에 없으면 문서의 다른 곳에서 같은 숫자를 찾지 않는다', () => {
  // 정현님 사례 (다)
  assert.match(why('100g당 지방 3 g, 단백질 3 g', '100g당\n단백질 | 3 g'), /지방 3g: 자료에 지방 줄이 없음/);
  assert.equal(why('100g당 단백질 3 g', '100g당\n단백질 | 3 g'), '');
  // 넓혀 본 것: 다른 영양소 · 첨가물 이름 속 낱말 · 내용량의 숫자는 근거가 아니다. 성적서의 '조지방'은 지방 줄이다
  assert.ok(why('100g당 포화지방 3 g', '100g당\n지방 | 3 g')); assert.ok(why('100g당 지방 3 g', '100g당\n포화지방 | 3 g\n트랜스지방 | 3 g'));
  assert.ok(why('100g당 나트륨 500 mg', '100g당\n글루탐산나트륨 500 mg')); assert.ok(why('100g당 당류 5 g', '100g당\n올리고당류 5 g')); assert.ok(why('100g당 지방 3 g', '100g당\n내용량 3 g\n단백질 | 3 g'));
  assert.equal(why('100g당 지방 3 g, 단백질 3 g', '100g당\n조지방 | 3 g\n조단백질 | 3 g'), ''); assert.equal(why('100g당 지방 3 g', 'per 100 g\nCrude Fat | 3 g'), '');
  // 줄은 있는데 값이 흐리면 없는 숫자
  assert.match(why('100g당 지방 3 g', `100g당\n지방 | ${U}\n단백질 | 3 g`), /지방 3g.*자료에 없는 숫자/);
  // 0을 빼고 적은 소수는 0.85로 읽는다 (85로 저장하지 않는다)
  assert.equal(F.parse_label_nutrition('100g당 지방 .85 g').values.fat_g, '0.85');
});

test('④ 구성품 영양값(100g당 칸)도 같다: 단위 · 기준 칸 · 구성품 칸', () => {
  const comp = (key: string, scope: string, value: string): Change => ({ key: `component:c1:nutrition.${key}`, scope, label: `100g당 ${key}`, current: null, value, answer: '', evidence: '' });
  const held = (cs: Change[], source: string, opts: { photo?: boolean } = {}) => hold_unsupported_numbers(cs, source, opts).map((c) => !!c.hold);
  assert.deepEqual(held([comp('sodium_mg', '가상떡', '173.21'), comp('sodium_mg', '가상떡', '나트륨 173.21 mg')], '항목 | 결과 | 단위\n나트륨 | 173.21 | mg/100g'), [false, false]);
  assert.deepEqual(held([comp('sodium_mg', '가상떡', '173.21 mg'), comp('sodium_mg', '가상떡', '173.21')], '항목 | 결과 | 단위\n나트륨 | 173.21 | µg/100g'), [true, true]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '0.5'), comp('sodium_mg', '가상떡', '173.21')], '가상떡 시험성적서\n지방(g/100g) | 0.5\n나트륨(mg/100g) | 173.21'), [false, false]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '1'), comp('fat_g', '가상떡', '4')], '영양성분 | 100g당 | 1회(25g)당\n지방 | 4 g | 1 g'), [true, false]);
  assert.deepEqual(held([comp('sodium_mg', '가상떡', '500')], '1회 제공량(25g)당\n나트륨 | 500 mg'), [true]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '3'), comp('protein_g', '가상떡', '3')], '100g당\n단백질 | 3 g'), [true, false]);
  // 구성품마다 칸이 나뉜 표: 제 칸의 값이어야 한다
  const table = '시험성적서 (100g당)\n항목 | 가상떡 | 가상파우더\n지방 | 0.5 g | 3 g';
  assert.deepEqual(held([comp('fat_g', '가상떡', '0.5'), comp('fat_g', '가상파우더', '3')], table), [false, false]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '3'), comp('fat_g', '가상파우더', '0.5')], table), [true, true]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '0.5'), comp('fat_g', '가상파우더', '3')], '항목: 지방 | 가상떡(g/100g): 0.5 | 가상파우더(g/100g): 3', { photo: false }), [false, false]);
  assert.deepEqual(held([comp('fat_g', '가상떡', '3'), comp('fat_g', '가상파우더', '0.5')], '항목: 지방 | 가상떡(g/100g): 0.5 | 가상파우더(g/100g): 3', { photo: false }), [true, true]);
});

for (const [name, photo] of [['사진', true], ['글 · 엑셀', false]] as const) {
  test(`④ 읽기부터 기본 선택까지 (${name} 자료): 단위 · 기준 칸 · 영양소 줄이 맞을 때만 표시 영양정보가 미리 선택된다`, async () => {
    const detail = (await get_product_detail(CODE))!;
    const field = catalog_for(detail).find((c) => c.key.endsWith(':label_nutrition'))!;
    for (const [table, value, picked] of [
      ['나트륨 | 500 mg', '100g당 나트륨 500 mg', true],
      ['나트륨 | 500 µg', '100g당 나트륨 500 mg', false],
      ['영양성분 | 100g당 | 1회(25g)당\n지방 | 4 g | 1 g', '100g당 지방 1 g', false],
      ['영양성분 | 100g당 | 1회(25g)당\n지방 | 4 g | 1 g', '100g당 지방 4 g', true],
      ['단백질 | 3 g', '100g당 지방 3 g, 단백질 3 g', false],
      ['단백질 | 3 g', '100g당 단백질 3 g', true],
    ] as const) {
      const form = F.to_form(detail); form.p.label_nutrition = null;
      g.__reply = { fields: [{ id: field.id, value, evidence: '표시 영양정보' }], new_components: [], extra_nutrients: [], mentioned_products: [] };
      ai(true);
      const read = await read_material({ form }, `제품명: ${form.p.name_ko}\n100g당\n${table}`, {}, photo ? '가상 영양사진.jpg' : '가상 영양표.txt', undefined, photo, false);
      ai(false);
      const change = read.changes.find((c) => c.key === field.key);
      assert.ok(change, `${table} ← ${value}: ${JSON.stringify(read.warnings)}`);
      const holds = find_holds([{ changes: read.changes, others: [] }])[0];
      assert.equal(!holds[field.key], picked, `${table} ← ${value}: ${change.hold}`);
    }
  });
}
