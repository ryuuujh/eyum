// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/product_save_grounding_1210_test.mts
// 12/10 채채: "제품 저장에 대해서 오류들이 많다. 다른 경우의 수까지 확인" — 자료 읽기 → 기본 선택까지를 실제 코드로 돌린다 (AI 응답만 고정. 가상 값, 팀 DB · 실제 AI 호출 없음)
// 불변식: AI가 어느 칸의 값이라고 답하든, 자료에서 근거 자리를 찾지 못했거나 다른 자리(다른 구성품 구역 · 다른 제품 이름 아래)의 값 · 자료에 없는 숫자 · 글자는 미리 체크되지 않는다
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
/** AI 응답을 고정하고 자료를 읽어, 기본 선택으로 들어가는 칸 키와 보류 이유를 돌려준다 */
async function run(text: string, fields: { key: string; scope?: string; value: string; evidence: string }[], opts: { new_components?: unknown[]; file?: string; mutate?: (f: ReturnType<typeof to_form>) => void } = {}) {
  const form = to_form(detail); opts.mutate?.(form);
  const cat = catalog_for(detail);
  const ids = fields.map((f) => { const c = cat.find((c) => c.key.endsWith(f.key) && (f.scope === undefined || c.scope === f.scope)); if (!c) throw Error('no field ' + f.key + ' ' + f.scope); return { id: c.id, value: f.value, evidence: f.evidence, key: c.key }; });
  (globalThis as never as { __reply: unknown }).__reply = () => ({ fields: ids.map(({ id, value, evidence }) => ({ id, value, evidence })), new_components: opts.new_components ?? [], extra_nutrients: [], mentioned_products: [] });
  process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'offline';
  let read;
  try { read = await read_material({ form }, text, {}, opts.file ?? '가상 자료.txt'); } finally { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; }
  const holds = find_holds([{ changes: read.changes, others: read.other_products ?? [] }])[0];
  const defaults = read.changes.filter((c: { key: string }) => !holds[c.key]);
  const accepted = validate_import_selection(form, [defaults]).accepted[0];
  return { read, selected: (key: string) => accepted.some((c: { key: string }) => c.key === ids.find((i) => i.key.endsWith(key))?.key), accepted, holds, keys: ids.map((i) => i.key), all: read.changes };
}

const P = '테스트 떡볶이';
const PID = 'product:d1000000-0000-4000-8000-000000000001';
type F = { key: string; scope?: string; value: string; evidence: string };

test('자료에 없는 값 · 다른 구성품 구역 · 다른 제품 이름 아래의 값은 어느 칸이든 미리 체크되지 않는다', async () => {
const leak: [string, string, F][] = [];
const heads = (o: string) => [`구성품: ${o}`, `[${o}]`, `■ ${o}`, `2. ${o}`, `시료명: ${o}`, `<${o}>`, `Sample: ${o}`, `- ${o} -`, `구성품2: ${o}`];
for (const o of ['대파 참깨 고명', '가상 토핑', '조랭이떡 전용 소스', '미니 조랭이떡']) for (const hd of heads(o)) for (const mh of ['구성품: 조랭이떡', '[조랭이떡]', '']) {
  const pre = [`제품명: ${P}`, mh, mh ? '식품유형: 떡류' : ''].filter(Boolean).join('\n');
  leak.push([`교차접촉 ${mh}/${hd}`, `${pre}\n${hd}\n교차접촉: 우유 사용 시설`, { key: ':cross_contact', scope: '조랭이떡', value: '우유', evidence: '교차접촉: 우유 사용 시설' }]);
  leak.push([`원재료 ${mh}/${hd}`, `${pre}\n${hd}\n원재료: 밀가루, 설탕\n알레르기: 밀`, { key: ':ingredients', scope: '조랭이떡', value: '밀가루, 설탕', evidence: '원재료: 밀가루, 설탕' }]);
  leak.push([`양 ${mh}/${hd}`, `${pre}\n${hd}\n내용량: 20 g`, { key: ':amount', scope: '조랭이떡', value: '20 g × 1', evidence: '내용량: 20 g' }]);
}
// 다른 제품 이름 아래
for (const nm of ['제품명: 가상 라면', '품목명: 가상 라면', '제품명 가상 라면', 'Product: Virtual Ramen', '적용 제품: 가상 라면', `제품명: ${P} 매운맛`, `제품명: ${P} 300g`, `제품명: 미니 ${P}`])
  for (const [k, v, e] of [[':date_period', '6개월', '소비기한: 6개월'], [':units_per_ctn', '16', '입수: 16팩'], [`${PID}:report_no`, '2026123456789', '품목보고번호: 2026123456789'], [':storage_text', '실온 보관', '보관방법: 실온 보관']])
    leak.push([`다른 제품 ${nm} ${k}`, `제품명: ${P}\n식품유형: 떡류\n\n${nm}\n${e}`, { key: k, scope: k.startsWith('product') ? undefined : P, value: v, evidence: e }]);
// 자료에 없는 값 · 다른 숫자
for (const [k, v, text, e] of [
  [':date_period', '18개월', '소비기한: 12개월', '소비기한: 12개월'], [':units_per_ctn', '61', '입수: 16팩', '입수: 16팩'], [':ctn_gross_kg', '35.8', 'G/W 3.58kg', 'G/W 3.58kg'], [':ctn_size', '45 × 30 × 20 cm', '박스 45×30×30cm', '박스 45×30×30cm'],
  [':pack_size', '143 × 134 × 98 mm', '1팩 143×143×98mm', '1팩 143×143×98mm'], [':pallet_ctn_count', '4단 82상자', '팔레트 4단 28상자', '팔레트 4단 28상자'], [':unit_gross_g', '108', '1팩 중량 180g', '1팩 중량 180g'], [':net_content_value', '116g', '내용량: 166g', '내용량: 166 g'],
  [`${PID}:report_no`, '2026123456798', '품목보고번호: 2026123456789', '품목보고번호: 2026123456789'], [':gtin', '8801234567839', '바코드: 8801234567893', '바코드: 8801234567893'], [`${PID}:manufacturer_name`, '가짜식품', '제조원: 가상식품', '제조원: 가상식품'],
  [`${PID}:food_type_kr`, '면류', '식품유형: 떡류', '식품유형: 떡류'], [':packaging', '용기 PS', '포장재질: 용기 PP', '포장재질: 용기 PP'], [':date_period', '12개월', '식품유형: 떡류', '소비기한: 12개월'], [':units_per_ctn', '16', '식품유형: 떡류', ''],
  [':ctn_net_kg', '3.58', 'CTN G.W: 3.58 kg', 'CTN G.W: 3.58 kg'], [':ctn_gross_kg', '1.76', 'N.W 1.76 kg', 'N.W 1.76 kg'], [':unit_gross_g', '166', '내용량: 166 g', '내용량: 166 g'], [':ctn_net_kg', '3.58', '박스 총중량 3.58kg', '박스 총중량 3.58kg'], [':net_content_value', '180g', '1팩 총중량(포장 포함) 180g', '1팩 총중량(포장 포함) 180g'],
] as const) leak.push([`값 다름 ${k} ${v}`, `제품명: ${P}\n${text}`, { key: k, scope: k.startsWith('product') ? undefined : P, value: v, evidence: e }]);
for (const [k, sc, v, text, e] of [[':ingredients', '조랭이떡', '쌀가루(태국산), 밀가루', '구성품: 조랭이떡\n원재료: 쌀가루(태국산), 정제소금', '원재료: 쌀가루(태국산), 정제소금'], [':cross_contact', '조랭이떡', '우유, 땅콩', '구성품: 조랭이떡\n교차접촉: 우유 사용 시설', '교차접촉: 우유 사용 시설'],
  [':amount', '조랭이떡', '200 g × 1', '구성품: 조랭이떡\n내용량: 120 g', '내용량: 120 g'], [':amount', '조랭이떡', '120 g × 3', '구성품: 조랭이떡\n내용량: 120 g', '내용량: 120 g'], [':unit_weight_g', '사과 고추 소스', '74', '구성품: 사과 고추 소스\n실중량: 47 g', '실중량: 47 g'],
  [':manufacturer_name', '조랭이떡', '가상 고명 공장', '구성품: 조랭이떡\n식품유형: 떡류', '제조원: 가상 고명 공장'], [':report_no', '조랭이떡', '2026000000001', '구성품: 조랭이떡\n품목보고번호: 2026123456789', '품목보고번호: 2026123456789']] as const)
  leak.push([`구성품 값 다름 ${k} ${v}`, `제품명: ${P}\n${text}`, { key: k, scope: sc, value: v, evidence: e }]);

  for (const [name, text, f] of leak) { const r = await run(text, [f]); assert.equal(r.selected(f.key), false, name); }
});

test('정상 자료(메일 · 표시사항 · 구성품 구역 · 표 · 꾸민 제목 · 줄여 적은 근거)의 값은 그대로 미리 체크된다', async () => {
const ok: [string, string, F[]][] = [
  ['포장 사양 메일', `안녕하세요. ${P} 포장 사양 보내드립니다.\n1팩 크기 143×143×98mm, 중량 180g\n16팩/CTN, 박스 크기 45×30×30cm\nN/W 1.76kg, G/W 3.58kg\n팔레트 110×110, 4단 28상자`,
    [{ key: ':units_per_ctn', scope: P, value: '16', evidence: '16팩/CTN, 박스 크기 45×30×30cm' }, { key: ':ctn_net_kg', scope: P, value: '1.76', evidence: 'N/W 1.76kg, G/W 3.58kg' }, { key: ':ctn_gross_kg', scope: P, value: '3.58', evidence: 'N/W 1.76kg, G/W 3.58kg' },
     { key: ':unit_gross_g', scope: P, value: '180', evidence: '1팩 크기 143×143×98mm, 중량 180g' }, { key: ':ctn_size', scope: P, value: '45 × 30 × 30 cm', evidence: '박스 크기 45×30×30cm' }, { key: ':pack_size', scope: P, value: '143 × 143 × 98 mm', evidence: '1팩 크기 143×143×98mm' }]],
  ['표시사항', `제품명: ${P}\n식품유형: 떡류\n품목보고번호: 2026123456789\n소비기한: 제조일로부터 12개월\n보관방법: -18℃ 이하 냉동 보관\n제조원: 가상식품(주)\n바코드: 8801234567893\n포장재질: 용기 PP, 뚜껑 PET`,
    [{ key: 'product:d1000000-0000-4000-8000-000000000001:food_type_kr', value: '떡류', evidence: '식품유형: 떡류' }, { key: 'product:d1000000-0000-4000-8000-000000000001:report_no', value: '2026123456789', evidence: '품목보고번호: 2026123456789' },
     { key: ':date_period', scope: P, value: '12개월', evidence: '소비기한: 제조일로부터 12개월' }, { key: ':storage_text', scope: P, value: '-18℃ 이하 냉동 보관', evidence: '보관방법: -18℃ 이하 냉동 보관' },
     { key: 'product:d1000000-0000-4000-8000-000000000001:manufacturer_name', value: '가상식품(주)', evidence: '제조원: 가상식품(주)' }, { key: ':gtin', scope: P, value: '8801234567893', evidence: '바코드: 8801234567893' }, { key: ':packaging', scope: P, value: '용기 PP, 뚜껑 PET', evidence: '포장재질: 용기 PP, 뚜껑 PET' }]],
  ['구성품 구역 자료', `제품명: ${P}\n\n구성품: 조랭이떡\n원재료: 쌀가루(태국산), 기장가루(프랑스산), 정제소금\n교차접촉: 밀, 대두 사용 시설\n내용량: 120 g\n\n구성품: 대파 참깨 고명\n식품유형: 기타가공품\n제조원: 가상 고명 공장`,
    [{ key: ':ingredients', scope: '조랭이떡', value: '쌀가루(태국산), 기장가루(프랑스산), 정제소금', evidence: '원재료: 쌀가루(태국산), 기장가루(프랑스산), 정제소금' }, { key: ':cross_contact', scope: '조랭이떡', value: '밀, 대두', evidence: '교차접촉: 밀, 대두 사용 시설' },
     { key: ':amount', scope: '조랭이떡', value: '120 g × 1', evidence: '내용량: 120 g' }, { key: ':food_type_kr', scope: '대파 참깨 고명', value: '기타가공품', evidence: '식품유형: 기타가공품' }, { key: ':manufacturer_name', scope: '대파 참깨 고명', value: '가상 고명 공장', evidence: '제조원: 가상 고명 공장' }]],
  ['한 줄에 구성품 이름', `제품명: ${P}\n조랭이떡 원재료: 쌀가루(태국산), 정제소금\n사과 고추 소스 한 포 실중량: 47 g\n대파 참깨 고명 교차접촉: 땅콩 사용 시설`,
    [{ key: ':ingredients', scope: '조랭이떡', value: '쌀가루(태국산), 정제소금', evidence: '조랭이떡 원재료: 쌀가루(태국산), 정제소금' }, { key: ':unit_weight_g', scope: '사과 고추 소스', value: '47', evidence: '사과 고추 소스 한 포 실중량: 47 g' }, { key: ':cross_contact', scope: '대파 참깨 고명', value: '땅콩', evidence: '대파 참깨 고명 교차접촉: 땅콩 사용 시설' }]],
  ['표(엑셀 꼴)', `제품명: ${P}\n구성품 | 원재료 | 교차접촉\n조랭이떡 | 쌀가루(태국산), 정제소금 | 밀\n대파 참깨 고명 | 건대파(대만산), 볶은 참깨(인도산) | 땅콩`,
    [{ key: ':ingredients', scope: '조랭이떡', value: '쌀가루(태국산), 정제소금', evidence: '조랭이떡 | 쌀가루(태국산), 정제소금 | 밀' }, { key: ':cross_contact', scope: '대파 참깨 고명', value: '땅콩', evidence: '대파 참깨 고명 | 건대파(대만산), 볶은 참깨(인도산) | 땅콩' }]],
  ['근거를 줄여 적음', `제품명: ${P}\n소비기한: 제조일로부터 12개월 (냉동 보관 시)\n입수: 16팩`, [{ key: ':date_period', scope: P, value: '12개월', evidence: '소비기한 제조일로부터 12개월' }, { key: ':units_per_ctn', scope: P, value: '16', evidence: '입수 16팩' }]],
  ['꾸민 제목 아래', `제품명: ${P}\n[표시사항]\n소비기한: 12개월\n■ 물류 정보\n입수: 16팩\n구성품: 조랭이떡\n[원재료 정보]\n원재료: 쌀가루(태국산)\n1. 알레르기\n교차접촉: 밀`,
    [{ key: ':date_period', scope: P, value: '12개월', evidence: '소비기한: 12개월' }, { key: ':units_per_ctn', scope: P, value: '16', evidence: '입수: 16팩' }, { key: ':ingredients', scope: '조랭이떡', value: '쌀가루(태국산)', evidence: '원재료: 쌀가루(태국산)' }, { key: ':cross_contact', scope: '조랭이떡', value: '밀', evidence: '교차접촉: 밀' }]],
];

  for (const [name, text, fields] of ok) { const r = await run(text, fields); for (const f of fields) assert.equal(r.selected(f.key), true, `${name} ${f.key} ${JSON.stringify(Object.values(r.holds))}`); }
});

test('영양값: 다른 제품 이름 아래 · 다른 기준 · 다른 줄의 값은 미리 체크되지 않고, 내 제품 아래 값은 체크된다', async () => {
const fat = (scope: string) => ({ key: ':nutrition.fat_g', scope, value: '3 g', evidence: '지방 3 g' });
const lab = { key: ':label_nutrition', scope: P, value: '100g당 지방 3 g', evidence: '지방 3 g' };
const want: [string, string, { key: string; scope: string; value: string; evidence: string }, boolean][] = [
  ['다른 제품 아래 구성품 영양', `제품명: ${P}\n식품유형: 떡류\n제품명: 가상 라면\n100g당\n지방 3 g`, fat('조랭이떡'), false],
  ['다른 제품 아래 구성품 영양(같은 구성품 이름)', `제품명: ${P}\n식품유형: 떡류\n제품명: 가상 라면\n구성품: 조랭이떡\n100g당\n지방 3 g`, fat('조랭이떡'), false],
  ['다른 제품 아래 완제품 영양', `제품명: ${P}\n식품유형: 떡류\n제품명: 가상 라면\n100g당\n지방 3 g`, lab, false],
  ['다른 제품 아래 완제품 영양(품목명)', `제품명: ${P}\n식품유형: 떡류\n품목명: 가상 라면\n영양정보 100g당\n지방 3 g`, lab, false],
  ['내 제품 아래 완제품 영양', `제품명: 가상 라면\n100g당\n지방 9 g\n제품명: ${P}\n100g당\n지방 3 g`, lab, true],
  ['완제품 정상', `제품명: ${P}\n영양정보 100g당\n지방 3 g`, lab, true],
  ['구성품 정상', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 3 g`, fat('조랭이떡'), true],
  ['1회 제공량 값을 100g 칸에', `제품명: ${P}\n구성품: 조랭이떡\n1회 제공량(50g)당\n지방 3 g`, fat('조랭이떡'), false],
  ['mL 구성품에 g 기준', `제품명: ${P}\n구성품: 사과 고추 소스\n100g당\n지방 3 g`, fat('사과 고추 소스'), false],
  ['% 영양성분 기준치', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 5 g 3 %`, fat('조랭이떡'), false],
  ['포화지방 줄', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n포화지방 3 g`, fat('조랭이떡'), false],
  ['지방 mg', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 3 mg`, fat('조랭이떡'), false],
  ['범위', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 3~5 g`, fat('조랭이떡'), false],
  ['불검출 옆 숫자', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 불검출 (검출한계 3 g)`, fat('조랭이떡'), false],
  ['규격 기준 값', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n항목 | 기준 | 결과\n지방 | 3 g 이하 | 0.5 g`, fat('조랭이떡'), false],
  ['전년도 값', `제품명: ${P}\n구성품: 조랭이떡\n100g당\n지방 (변경 전) 3 g\n지방 (변경 후) 0.5 g`, fat('조랭이떡'), false],
  ['두 제품 표', `항목 | ${P} | 가상 라면\n지방 | 0.5 g | 3 g`, lab, false],
];

  for (const [name, text, f, exp] of want) { const r = await run(text, [f]); assert.equal(r.selected(f.key), exp, `${name} ${JSON.stringify(Object.values(r.holds))}`); }
});

test('새 구성품의 값도 근거 자리를 본다 · 끝에 숫자가 붙은 한국어 구성품은 영어 이름과 자동으로 합치지 않는다', async () => {
  const nc = async (name: string, text: string, fields: { key: string; value: string; evidence: string }[]) => {
    const r = await run(text, [], { new_components: [{ name, fields }] });
    return r.all.filter((c: { key: string }) => !r.holds[c.key]).length;
  };
  assert.equal(await nc('가상 토핑', `제품명: ${P}\n구성품: 조랭이떡\n교차접촉: 우유 사용 시설\n구성품: 가상 토핑\n내용량: 10 g`, [{ key: 'cross_contact', value: '우유', evidence: '교차접촉: 우유 사용 시설' }]), 0);
  assert.equal(await nc('가상 토핑', `제품명: ${P}\n구성품: 가상 토핑\n내용량: 10 g`, [{ key: 'amount', value: '100 g × 1', evidence: '내용량: 10 g' }]), 0);
  assert.equal(await nc('가상 토핑', `제품명: ${P}\n구성품: 가상 토핑\n내용량: 10 g`, [{ key: 'ingredients', value: '밀가루, 설탕', evidence: '원재료: 밀가루, 설탕' }]), 0);
  assert.equal(await nc('가상 토핑', `제품명: ${P}\n구성품: 가상 토핑\n내용량: 10 g\n원재료: 밀가루, 설탕`, [{ key: 'amount', value: '10 g × 1', evidence: '내용량: 10 g' }, { key: 'ingredients', value: '밀가루, 설탕', evidence: '원재료: 밀가루, 설탕' }]), 2);
  const CM = await import('@/features/products/component_match');
  for (const [en, ko] of [['Leek Sesame Garnish', '대파 참깨 고명 2'], ['Sauce', '소스 12'], ['Rice Cakes', '조랭이떡 2']]) assert.equal(CM.name_match_score(en, ko), -Infinity, `${en} ⇄ ${ko}`);
  assert.ok(CM.name_match_score('Rice Cakes', '떡볶이떡-S') >= 2);
});

// 12/10 채채: "이름표 없이 꾸민 제목이 다른 제품인지 구분 못 하는 건 큰 오류 아니야?" — 제품명 이름표가 없는 제목 아래의 값
test('이름표 없는 다른 제목(꾸민 줄 · 규격이 적힌 줄 · 혼자 선 줄) 아래의 값은 미리 체크되지 않고, 흔한 문서 제목 · 이 제품 제목 아래 값은 체크된다', async () => {
  const titles = ['[가상 라면]', '■ 가상 라면', '2. 가상 라면', '- 가상 라면 -', '가상 라면', '가상 라면 120g', '가상 라면 120g 4입', '★ 가상 라면 ★', '가상 라면 (매운맛)', '<가상 라면 제품 정보>', '가상 라면 표시사항', '가상 라면 포장 사양', `${P} 매운맛`, `[${P} 300g]`, `${P} 2인분`, '【가상 라면 120g】', '*** 가상 라면 ***', '가상 라면 시험성적서','Virtual Ramen 120g','[Virtual Ramen]', '가상 라면:', '② 가상 라면', '가상 라면 / Virtual Ramen'];
  const ctx: [string, (t: string) => string][] = [['A', (t) => `제품명: ${P}\n식품유형: 떡류\n\n${t}\n`], ['B', (t) => `${P}\n식품유형: 떡류\n\n${t}\n`], ['C', (t) => `${t}\n`], ['D', (t) => `안녕하세요. ${P} 자료 보내드립니다.\n보관방법: 실온 보관\n\n${t}\n`]];
  const fs: F[] = [{ key: ':date_period', scope: P, value: '6개월', evidence: '소비기한: 6개월' }, { key: ':units_per_ctn', scope: P, value: '16', evidence: '입수: 16팩' }, { key: ':amount', scope: '조랭이떡', value: '120 g × 1', evidence: '조랭이떡 120 g' }];
  const body = '소비기한: 6개월\n입수: 16팩\n조랭이떡 120 g\n지방 3 g';
  for (const t of titles) for (const [cn, c] of ctx) for (const f of fs) { const r = await run(c(t) + body, [f]); assert.equal(r.selected(f.key), false, `${cn} ${t} ${f.key}`); }
  const oks = ['[표시사항]', '■ 포장 정보', '2. 보관 및 유통', `[${P}]`, `■ ${P} 166g`, '- 물류 -', '[조랭이떡]', '■ 제품 개요', '<수출 포장 사양>', '1. 일반 사항', '[기본 정보]', '■ 박스 정보', '[CTN]', '■ 팔레트', '[Packing]', '■ Shelf life', '[담당자 확인]', '2. 납품 조건'];
  for (const t of oks) for (const [cn, c] of ctx.filter((x) => x[0] !== 'C')) for (const f of fs.slice(0, 2)) { const r = await run(c(t) + body, [f]); assert.equal(r.selected(f.key), true, `정상 ${cn} ${t} ${f.key} ${r.holds[r.keys[0]] ?? ''}`); }
  const body2 = '소비기한: 6개월\n입수: 16팩';
  const docs: string[] = (() => { const body = body2; return [
 `가상식품\n\n안녕하세요. ${P} 포장 사양 보내드립니다.\n\n${body}\n\n감사합니다.\n홍길동 드림`,
 `가상식품 주식회사\n포장 사양서\n\n제품명: ${P}\n${body}`,
 `${P}\n\n포장 정보\n${body}`,
 `${P} 166g\n\n표시사항\n식품유형: 떡류\n\n유통 정보\n${body}`,
 `[${P}] 포장 사양\n\n1) 박스\n${body}`,
 `${P} 표시사항\n\n■ 기본\n식품유형: 떡류\n■ 유통\n${body}`,
 `${P} (조랭이떡, 소스 포함)\n${body}`,
 `수신: 혜윰\n제목: ${P} 자료 전달\n\n아래 내용 확인 부탁드립니다\n\n${body}`,
 `${P}\n맛있게 매콤한 떡볶이\n${body}`,
 `[조각 1]\n${P}\n맛있는 한 끼\n[조각 2]\n${body}`,
 `${P} 포장 사양\n\n수출용\n${body}`,
 `${P}\n\n확인 필요\n${body}`,
 `${P}\n\n대한민국\n${body}`,
 `${P}\n\n떡류\n${body}`,
 `${P} 166g × 16\n\n${body}`,
 `★ ${P} ★\n${body}`,
 `제품: ${P}\n\n※ 참고\n${body}`,
 `${P} 자료입니다.\n\n홍길동 과장\n${body}`,
 `안녕하세요\n\n${P} 건으로 연락드립니다\n\n가상물류 담당 김철수\n\n${body}`,
 `${P}\n\nCarton\n${body}`,
 `${P}\n\n외박스 (16입)\n${body}`,
 `${P}\n\n조랭이떡 120g\n고명 5g\n${body}`,
]; })();
  for (const d of docs) for (const f of fs.slice(0, 2)) { const r = await run(d, [f]); assert.equal(r.selected(f.key), true, `정상 자료 ${JSON.stringify(d).slice(0, 60)} ${f.key} ${r.holds[r.keys[0]] ?? ''}`); }
});

// 12/10 채채: "다른 큰 오류도 바로 수정" — 뜻으로 고르는 값
test('보관 조건 · 기한 종류 · 제조국 · 있음/없음 값은 근거 문장이 그 값을 뜻할 때만 미리 체크된다', async () => {
  const C = '조랭이떡';
  const bad: [string, string, string, string, string?][] = [
 [':storage_condition', '상온', '보관방법: 냉동 보관(-18℃ 이하)', '보관방법: 냉동 보관(-18℃ 이하)'], [':storage_condition', '냉장', '보관방법: 실온 보관. 개봉 후 냉장 보관', '보관방법: 실온 보관. 개봉 후 냉장 보관'],
 [':storage_condition', '냉동', '보관방법: 냉장 또는 냉동 보관', '보관방법: 냉장 또는 냉동 보관'], [':storage_condition', '상온', '식품유형: 떡류', '식품유형: 떡류'], [':storage_condition', '냉장', 'Keep frozen', 'Keep frozen'],
 [':date_type', '소비기한', '품질유지기한: 12개월', '품질유지기한: 12개월'], [':date_type', '품질유지기한', '소비기한: 6개월', '소비기한: 6개월'], [':date_type', '소비기한', '유통기한: 6개월', '유통기한: 6개월'], [':date_type', '소비기한', 'Best before: 12 months', 'Best before: 12 months'],
 [':finished_country', '대한민국', '원재료: 쌀(국산), 정제소금', '원재료: 쌀(국산), 정제소금'], [':finished_country', '대한민국', '제조국: 베트남', '제조국: 베트남'], [':finished_country', '베트남', 'Made in Korea', 'Made in Korea'],
 [':halal', '있음', '할랄 인증: 없음', '할랄 인증: 없음'], [':halal', '없음', 'HALAL 인증 제품', 'HALAL 인증 제품'], [':halal', '있음', '식품유형: 떡류', '식품유형: 떡류'],
 [':animal_ingredient', '없음', '원재료: 쌀, 쇠고기 엑기스', '원재료: 쌀, 쇠고기 엑기스', C], [':animal_ingredient', '있음', '동물성 원료: 없음', '동물성 원료: 없음', C],
 [':steamed', '예', '증숙 여부: 아니오', '증숙 여부: 아니오', C], [':steamed', '아니오', '공장에서 증숙하여 제조', '공장에서 증숙하여 제조', C], [':steamed', '예', '식품유형: 떡류', '식품유형: 떡류', C]];
  const good: typeof bad = [
 [':storage_condition', '상온', '보관방법: 실온 보관. 개봉 후 냉장 보관', '보관방법: 실온 보관. 개봉 후 냉장 보관'], [':storage_condition', '냉동', '보관방법: 냉동 보관(-18℃ 이하)', '보관방법: 냉동 보관(-18℃ 이하)'], [':storage_condition', '상온', '직사광선을 피해 서늘한 곳에 보관', '직사광선을 피해 서늘한 곳에 보관'], [':storage_condition', '냉장', 'Keep refrigerated (0~10℃)', 'Keep refrigerated (0~10℃)'],
 [':date_type', '소비기한', '소비기한: 6개월', '소비기한: 6개월'], [':date_type', '품질유지기한', 'Best before: 12 months', 'Best before: 12 months'],
 [':finished_country', '대한민국', '제조국: 대한민국', '제조국: 대한민국'], [':finished_country', '대한민국', 'Made in Korea', 'Made in Korea'], [':finished_country', '대한민국', '원산지: 한국', '원산지: 한국'],
 [':halal', '있음', 'HALAL 인증 제품', 'HALAL 인증 제품'], [':halal', '없음', '할랄 인증: 없음', '할랄 인증: 없음'],
 [':animal_ingredient', '없음', '동물성 원료: 없음', '동물성 원료: 없음', C], [':animal_ingredient', '있음', '동물성 원료: 쇠고기 엑기스 사용', '동물성 원료: 쇠고기 엑기스 사용', C],
 [':steamed', '예', '공장에서 증숙하여 제조', '공장에서 증숙하여 제조', C], [':steamed', '아니오', '증숙 여부: 아니오', '증숙 여부: 아니오', C]];
  for (const [list, want] of [[bad, false], [good, true]] as const) for (const [k, v, line, e, sc] of list) {
    const pre = sc ? `제품명: ${P}\n구성품: ${sc}\n` : `제품명: ${P}\n`;
    const r = await run(pre + line, [{ key: k, scope: sc ?? P, value: v, evidence: e }]);
    // 지금 값과 같아 바뀔 내용이 없는 칸은 목록에 없다 (정상 쪽에서만 건너뜀)
    if (want && !r.all.some((c: { key: string }) => c.key === r.keys[0])) continue;
    assert.equal(r.selected(k), want, `${k} ${v} | ${line} | ${r.holds[r.keys[0]] ?? ''}`);
  }
});


// 12/10 PR #50 6차(정현님) + 스스로 점검: 금지 · 신청 중 · 괄호 속 다른 나라 · 단위 환산 · 같은 줄의 두 이름표 · 추가 영양성분 구역 · 숫자 순서
test('금지 · 신청 중 · 다른 나라 · 무게가 아닌 칸의 1000배 · 다른 이름표 바로 뒤 숫자는 미리 체크되지 않고, 맞는 값은 체크된다', async () => {
  type R = [string, string, string, string?];
  const bad: R[] = [
 [':storage_condition','냉장','보관방법: 냉장 불가, 실온 보관'], [':storage_condition','냉동','Do not freeze. Store at room temperature'], [':storage_condition','냉동','냉동하지 마세요'], [':storage_condition','상온','실온 보관 금지, 냉장 보관'], [':storage_condition','냉장','Do not refrigerate'],
 [':halal','있음','할랄 인증 취득 예정'], [':halal','있음','Halal certification pending'], [':halal','있음','할랄 인증 진행 중'], [':halal','있음','할랄 심사 중'],
 [':finished_country','대한민국','Made in Vietnam (Korean packaging)'], [':finished_country','대한민국','제조국: 베트남, 판매원: 한국'], [':finished_country','대한민국','제조국 베트남 / 포장재 한국산'], [':finished_country','대한민국','Country of origin: Vietnam; distributor Korea'],
 [':units_per_ctn','16000','16팩/CTN'], [':units_per_ctn','1.6','16팩/CTN'], [':pallet_ctn_count','4단 28000상자','팔레트 4단 28상자'],
 [':ctn_net_kg','3.58','G.W 3.58kg / N.W 1.76kg'], [':ctn_gross_kg','1.76','순중량 1.76kg 총중량 3.58kg'], [':ctn_net_kg','3.58','Net 1.76 kg Gross 3.58 kg'], [':ctn_gross_kg','1.76','N/W: 1.76 kg | G/W: 3.58 kg'], [':ctn_net_kg','3.58','N.W/G.W 1.76/3.58 kg'],
];
  const good: R[] = [
 [':storage_condition','상온','보관방법: 냉장 불가, 실온 보관'], [':storage_condition','상온','Do not freeze. Store at room temperature'], [':storage_condition','냉장','실온 보관 금지, 냉장 보관'],
 [':halal','있음','할랄 인증 완료'], [':halal','있음','HALAL certified'],
 [':finished_country','베트남','Made in Vietnam (Korean packaging)'], [':finished_country','베트남','제조국: 베트남, 판매원: 한국'], [':finished_country','대한민국','제조국: 대한민국 (원료 일부 수입)'],
 [':units_per_ctn','16','16팩/CTN'], [':ctn_net_kg','1.76','N.W 1760g'], [':ctn_gross_kg','3.58','G.W 3,580 g'],
 [':ctn_net_kg','1.76','G.W 3.58kg / N.W 1.76kg'], [':ctn_gross_kg','3.58','순중량 1.76kg 총중량 3.58kg'], [':ctn_net_kg','1.76','Net 1.76 kg Gross 3.58 kg'], [':ctn_gross_kg','3.58','N/W: 1.76 kg | G/W: 3.58 kg'],
];
  for (const [list, want] of [[bad, false], [good, true]] as const) for (const [k, v, line, sc] of list) {
    const r = await run(`제품명: ${P}\n${line}`, [{ key: k, scope: sc ?? P, value: v, evidence: line }]);
    if (want && !r.all.some((c: { key: string }) => c.key === r.keys[0])) continue;
    assert.equal(r.selected(k), want, `${k} ${v} | ${line} | ${r.holds[r.keys[0]] ?? ''}`);
  }
});

test('추가 영양성분도 다른 구성품 · 완제품 · 다른 제목 아래 값이면 미리 체크되지 않는다', async () => {
  for (const [name, rows, want] of [
 ['완제품 아래 칼슘', ['구성품: 조랭이떡','나트륨 170 mg','완제품 영양정보','칼슘 120 mg'], false], ['[완제품] 아래', ['구성품: 조랭이떡','나트륨 170 mg','[완제품]','칼슘 120 mg'], false],
 ['가상 라면 120g 아래', ['구성품: 조랭이떡','나트륨 170 mg','','가상 라면 120g','칼슘 120 mg'], false], ['■ 가상 토핑', ['구성품: 조랭이떡','나트륨 170 mg','■ 가상 토핑','칼슘 120 mg'], false],
 ['떡 구역 칼슘(표)', ['구성품: 조랭이떡','나트륨 | 170 mg','칼슘 | 120 mg'], true], ['[조랭이떡] 칼슘', ['[조랭이떡]','칼슘 120 mg'], true]] as [string, string[], boolean][]) {
    const raw = [`제품명: ${P}`, '시험성적서 (100g당)', ...rows].join('\n');
    (globalThis as never as { __reply: unknown }).__reply = () => ({ fields: [], extra_nutrients: [{ component: '조랭이떡', name: '칼슘', value: 120, unit: 'mg', evidence: rows.at(-1)! }], new_components: [], mentioned_products: [] });
    process.env.OPENAI_API_KEY = 'offline'; process.env.OPENAI_MODEL = 'offline';
    let read;
    try { read = await read_material({ form: to_form(detail) }, raw, {}, '가상.txt'); } finally { delete process.env.OPENAI_API_KEY; delete process.env.OPENAI_MODEL; }
    const holds = find_holds([{ changes: read.changes, others: read.other_products ?? [] }])[0];
    const ch = read.changes.find((c: { extra_nutrient?: unknown }) => c.extra_nutrient);
    assert.ok(ch, name);
    assert.equal(!holds[ch.key], want, `${name} ${holds[ch.key] ?? ''}`);
  }
  const { name_match_score } = await import('@/features/products/component_match');
  assert.ok(name_match_score('Chili 5% Apple 2% Sauce', '고추 5% 사과 2% 소스') > 0);
  assert.equal(name_match_score('Apple 5% Chili 2% Sauce', '사과 2% 고추 5% 소스'), -Infinity);
});
