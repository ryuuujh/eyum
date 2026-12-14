// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr60_selfcheck_1212_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any -- 가짜 AI 답 · 읽기 결과를 느슨하게 다룬다 */
// 12/12 PR #60 올리기 전 점검. 사례가 아니라 규칙을 고정한다. 예시 데이터 모드, 가상 값만 (팀 DB · 실제 AI 호출 없음)
// 규칙 1: 못 읽은 자리 표시가 든 값은 미리 체크되지 않는다 (원재료는 보류, 다른 칸은 버림. 모르는 모양의 표시도 통과 못 함)
// 규칙 2: 사진에서 [판독 불가]가 3곳 이상인 조각(조각 머리 없는 통사진 포함)에서만 나온 값은 미리 체크되지 않는다. 또렷한 조각의 값은 막지 않는다
// 규칙 3: 조리방법 · 주의 문구의 한국어 뜻은 지금 원문과 같은 글에서 만든 것만 쓴다
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[name];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('offline'); };
const stub = 'export default class { responses = { parse: async () => ({output_parsed: globalThis.__reply()}) } }';
registerHooks({ resolve(name: string, context: unknown, next: (n: string, c: unknown) => unknown) {
  if (name === 'next/cache' || name === 'next/cache.js') return { shortCircuit: true, url: 'data:text/javascript,export function revalidatePath(){}' };
  if (name === 'openai') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(stub) };
  return next(name, context);
} } as never);
const { get_product_detail } = await import('@/features/products/data');
const { read_material } = await import('@/features/products/save');
const { to_form } = await import('@/features/products/form');
const { find_holds } = await import('@/features/products/holds');
const { catalog_for } = await import('@/features/products/extract');
const { validate_import_selection } = await import('@/features/products/import_validation');
const detail = await get_product_detail('demo-tteokbokki');
type F = { key: string; scope?: string; value: string; evidence: string };
async function run(text: string, fields: F[], image = true) {
  const form = to_form(detail);
  const cat = catalog_for(detail);
  const ids = fields.map((f) => { const c = cat.find((c: any) => c.key.endsWith(f.key) && (f.scope === undefined || c.scope === f.scope)); if (!c) throw Error('no field ' + f.key); return { id: c.id, value: f.value, evidence: f.evidence, key: c.key }; });
  (globalThis as any).__reply = () => ({ fields: ids.map(({ id, value, evidence }) => ({ id, value, evidence })), new_components: [], extra_nutrients: [], mentioned_products: [] });
  process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'offline';
  let read: any;
  try { read = await read_material({ form }, text, {}, image ? '가상 사진.jpg' : '가상 자료.txt', undefined, image); } finally { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; }
  const holds = find_holds([{ changes: read.changes, others: read.other_products ?? [] }])[0];
  const defaults = read.changes.filter((c: any) => !holds[c.key]);
  const v = validate_import_selection(form, [defaults]);
  const all = validate_import_selection(form, [read.changes]);   // 사람이 전부 체크했을 때
  const k = (key: string) => ids.find((i) => i.key.endsWith(key))!.key;
  return { read, pre: (key: string) => v.accepted[0].some((c: any) => c.key === k(key)), forced: (key: string) => all.accepted[0].find((c: any) => c.key === k(key)), present: (key: string) => read.changes.some((c: any) => c.key === k(key)), hold: (key: string) => read.changes.find((c: any) => c.key === k(key))?.hold, warnings: read.warnings };
}
const P = '테스트 떡볶이';
const U = '[판독 불가]';
let n = 0;
const leaks: string[] = [], false_holds: string[] = [];
const L = (m: string) => { leaks.push(m); console.log('LEAK', m); };
const FH = (m: string) => { false_holds.push(m); console.log('FALSE HOLD', m); };

const marks = [U, '[판독불가]', '[ 판독 불가 ]', '【판독 불가】', '[판독 불가: 밀]', '[판독 불가](보이는 글자: 밀)', '(판독 불가)', '판독 불가', '[읽을 수 없음]', '[unreadable]', '[?]', '???', '■■', '[판독  불가]', '[판독 불가] [판독 불가]'];
test('규칙 1 · 2: 넓힌 입력 470개에서 새는 값 0, 잘못 막힌 정상 값 0', async () => {
for (const m of marks) {
  const ing = `쌀가루(태국산), ${m}, 정제소금`;
  const text = `[조각 1]\n제품명: ${P}\n구성품: 조랭이떡\n원재료: ${ing}\n소비기한: 12${m}\n제조원: 가상${m}식품`;
  const r = await run(text, [{ key: ':ingredients', scope: '조랭이떡', value: ing, evidence: `원재료: ${ing}` }, { key: ':date_period', scope: P, value: `12${m}`, evidence: `소비기한: 12${m}` }, { key: ':manufacturer_name', scope: P, value: `가상${m}식품`, evidence: `제조원: 가상${m}식품` }]);
  n += 3;
  if (r.pre(':ingredients')) L(`원재료 미리 체크됨 표시=${m}`);
  if (r.pre(':date_period')) L(`소비기한 미리 체크됨 표시=${m} hold=${r.hold(':date_period')}`);
  if (r.pre(':manufacturer_name')) L(`제조원 미리 체크됨 표시=${m}`);
  assert.equal(r.forced(':date_period'), undefined, `사람이 체크해도 표시가 든 소비기한은 적용 안 됨: ${m}`);
}
// B. 흐린 조각(판독 불가 3곳 이상)에서만 나온 값은 미리 체크되지 않는다. 또렷한 조각 · 1~2곳 조각의 값은 체크된다
const vals: [string, string, string, string?][] = [
  [':date_period', '12개월', '소비기한: 12개월'], [':units_per_ctn', '16', '입수: 16팩'], [':gtin', '8801234567893', '바코드: 8801234567893'], [':report_no', '2026123456789', '품목보고번호: 2026123456789'],
  [':storage_text', '냉동 보관', '보관방법: 냉동 보관'], [':ctn_gross_kg', '3.58', 'G/W 3.58kg'], [':manufacturer_name', '가상식품', '제조원: 가상식품'], [':food_type_kr', '떡류', '식품유형: 떡류'],
  [':net_content_value', '166g', '내용량: 166 g'], [':date_period', '6개월', '6개월'], [':units_per_ctn', '16', '16팩'], [':storage_text', '냉동', '냉동'], [':halal', '있음', '할랄 인증'], [':finished_country', '대한민국', '원산지: 대한민국'],
];
const blur = (k: number) => Array.from({ length: k }, (_, i) => `표시 ${i + 1}: ${U}`).join('\n');
for (const [key, value, ev] of vals) for (const k of [0, 1, 2, 3, 5, 9]) for (const shape of ['line', 'table', 'nextline', 'noev', 'shortev']) {
  const line = shape === 'table' ? `| ${ev.replace(': ', ' | ')} |` : shape === 'nextline' ? ev.replace(': ', ':\n') : ev;
  const evid = shape === 'noev' ? '' : shape === 'shortev' ? value : shape === 'nextline' ? ev.split(': ').pop()! : ev;
  const text = `[조각 1]\n제품명: ${P}\n식품유형: 떡볶이\n[조각 2]\n${blur(k)}\n${line}\n기타: 없음`;
  const scope = key === ':report_no' || key === ':manufacturer_name' || key === ':food_type_kr' ? undefined : P;
  let r; try { r = await run(text, [{ key: key.startsWith(':report') || key.startsWith(':manu') || key.startsWith(':food') ? `product:d1000000-0000-4000-8000-000000000001${key}` : key, scope, value, evidence: evid }]); } catch (e) { console.log('ERR', key, (e as Error).message); continue; }
  n++;
  const kk = key.startsWith(':report') || key.startsWith(':manu') || key.startsWith(':food') ? `product:d1000000-0000-4000-8000-000000000001${key}` : key;
  const heavy = r.warnings.some((w: string) => /값을 읽지 않음/.test(w));
  if (k >= 3 && r.pre(kk) && !heavy) L(`흐린 조각(${k}곳) 값 미리 체크 ${key}=${value} 모양=${shape} 근거='${evid}'`);
  if (k <= 2 && r.present(kk) && !r.pre(kk) && shape === 'line') FH(`또렷한 조각(${k}곳) 값 보류 ${key}=${value}: ${r.hold(kk)}`);
}
// C. 같은 값이 또렷한 조각에도 있으면 체크된다 / 조각 머리 없는 통사진
{
  const t = `[조각 1]\n제품명: ${P}\n소비기한: 12개월\n[조각 2]\n${blur(4)}\n소비기한: 12개월`;
  const r = await run(t, [{ key: ':date_period', scope: P, value: '12개월', evidence: '소비기한: 12개월' }]); n++;
  if (!r.pre(':date_period')) FH('또렷한 조각에도 있는 값이 보류됨: ' + r.hold(':date_period'));
  for (const k of [3, 5, 9]) { const t2 = `제품명: ${P}\n${blur(k)}\n소비기한: 12개월`; const r2 = await run(t2, [{ key: ':date_period', scope: P, value: '12개월', evidence: '소비기한: 12개월' }]); n++; if (r2.pre(':date_period')) L(`조각 머리 없는 통사진(판독 불가 ${k}곳) 값 미리 체크`); }
  const t3 = `[조각 1]\n제품명: ${P}\n${blur(4)}\n소비기한: 12개월`;
  const r3 = await run(t3, [{ key: ':date_period', scope: P, value: '12개월', evidence: '소비기한: 12개월' }], false); n++;
  if (!r3.pre(':date_period')) FH('글 자료(사진 아님)인데 흐린 조각 규칙으로 보류됨');
}
  assert.ok(n >= 400, `입력 ${n}개`);
  assert.deepEqual(leaks, []);
  assert.deepEqual(false_holds, []);
});

test('규칙 1: 표시가 든 원재료는 값을 남기되 보류한다 (사람이 고친 뒤 체크)', async () => {
  const ing = `쌀가루(태국산), ${U}, 정제소금`;
  const r = await run(`[조각 1]\n제품명: ${P}\n구성품: 조랭이떡\n원재료: ${ing}`, [{ key: ':ingredients', scope: '조랭이떡', value: ing, evidence: `원재료: ${ing}` }]);
  assert.equal(r.present(':ingredients'), true);
  assert.equal(r.pre(':ingredients'), false);
  assert.match(String(r.hold(':ingredients')), /판독 불가/);
});

test('규칙 3: 한국어 뜻은 지금 원문에서 만든 것만 (원문이 바뀌면 옛 번역을 쓰지 않음)', async () => {
  const { ko_text_of, needs_ko_fill } = await import('@/features/products/ko_text');
  const saved = { cooking: { from: 'Add water and boil', text: '물을 붓고 끓임', ai: true } };
  assert.equal(ko_text_of({ cooking_en: 'Add water and boil', caution_en: null, ko_texts: saved }, 'cooking')?.text, '물을 붓고 끓임');
  for (const now of ['Add water and boil for 3 minutes', 'Microwave 2 minutes', 'add water and boil.', 'Add milk and boil']) {
    const p = { cooking_en: now, caution_en: null, ko_texts: saved };
    assert.equal(ko_text_of(p, 'cooking'), null, now);
    assert.equal(needs_ko_fill(p), true, now);
  }
  // 원문이 한국어면 번역 없이 그대로 (AI 표시 없음), 비어 있으면 없음
  // 12/13: 본래 칸이 번역한 한국어와 같으면 저장된 줄을 그대로 둔다 (from = 영어 원문 보관). 다른 한국어면 그 글이 원문
  assert.equal(ko_text_of({ cooking_en: '물을 붓고 끓임', caution_en: null, ko_texts: saved }, 'cooking')?.text, '물을 붓고 끓임');
  assert.deepEqual(ko_text_of({ cooking_en: '물을 붓고 3분 끓임', caution_en: null, ko_texts: saved }, 'cooking'), { from: '물을 붓고 3분 끓임', text: '물을 붓고 3분 끓임', ai: false });
  assert.equal(ko_text_of({ cooking_en: '', caution_en: null, ko_texts: saved }, 'cooking'), null);
  assert.equal(ko_text_of({ cooking_en: null, caution_en: 'Keep frozen', ko_texts: saved }, 'caution'), null);
});

test('규칙 1: 못 읽은 자리 표시는 모르는 모양도 값이 되지 않고, 보통 값은 막지 않는다', async () => {
  const { import_value_issue } = await import('@/features/products/import_validation');
  const c = (value: string) => ({ key: 'product:p:manufacturer_name', value, label: '제조원', scope: '' }) as never;
  for (const m of [...marks, '[판독 불능]', '[ ? ]', '[??]', '□□□', 'illegible', '[Unreadable]', '판독 안 됨']) assert.ok(import_value_issue(c(`가상${m}식품`)), m);
  for (const ok of ['가상식품', '가상식품(주)', 'Virtual Foods Co.', '가상 F&B', '가상식품 [본사]', '가상? 식품', '가상■식품']) assert.equal(import_value_issue(c(ok)), undefined, ok);
});


test('규칙 4: 팔레트 자체 높이 · 무게는 저장한 값 = 다시 연 화면 = 다른 탭 통로, 다른 칸을 고칠 때 지워지지 않고, 0 이하 · 글자는 저장 전에 막힌다', async () => {
  const { save_product } = await import('@/features/products/save');
  const F = await import('@/features/products/form');
  const { get_shared_product } = await import('@/features/products/share');
  const CODE = 'demo-tteokbokki';
  const base = F.to_form((await get_product_detail(CODE))!);
  for (const [h, kg] of [['14.5', '18'], ['15', '20.25'], ['1,200', '0.5']]) {
    const before = F.to_form((await get_product_detail(CODE))!);
    const edit = structuredClone(before); edit.exp.pallet_h_cm = h; edit.exp.pallet_kg = kg;
    const saved = await save_product(edit, undefined, before); assert.ok(saved.ok, JSON.stringify(saved));
    const again = F.to_form((await get_product_detail(CODE))!);
    assert.equal(Number(again.exp.pallet_h_cm.replace(/,/g, '')), Number(h.replace(/,/g, ''))); assert.equal(Number(again.exp.pallet_kg), Number(kg));
    const shared = await get_shared_product(CODE) as { packs: { pallet: { h_cm: number; weight_kg: number } } };
    assert.equal(shared.packs.pallet.h_cm, Number(h.replace(/,/g, ''))); assert.equal(shared.packs.pallet.weight_kg, Number(kg));
    // 다른 칸만 고쳐 저장해도 그대로
    const other = structuredClone(again); other.exp.pallet_layers = '4';
    assert.ok((await save_product(other, undefined, again)).ok);
    assert.equal(Number(F.to_form((await get_product_detail(CODE))!).exp.pallet_kg), Number(kg));
  }
  for (const bad of ['0', '-3', '열다섯', '15cm', '1.2.3']) {
    const exp = { ...base.exp, pallet_h_cm: bad, pallet_kg: bad };
    const issues = F.export_issues(exp);
    assert.ok(issues.pallet_h_cm && issues.pallet_kg, bad);
  }
  await save_product(base, undefined, F.to_form((await get_product_detail(CODE))!));   // 예시 데이터를 되돌린다
});
