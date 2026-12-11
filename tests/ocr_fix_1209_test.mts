// node --no-warnings --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/ocr_fix_1209_test.mts
// 12/9 실제 전개도 측정 뒤 채채 결정 세 가지. AI 안 부름, 가상 값 · 공개 포장 인쇄값만
// ① 비운 조각에서도 끝자리 검증이 맞는 13자리 바코드 줄은 남긴다
// ② '[판독 불가](보이는 글자: A 또는 B)' 후보 중 등록된 이름이 있으면 그 후보로 읽는다
// ③ 표시사항 칸 이름 · 흔한 식품 낱말은 '확인할 낱말'로 잡지 않는다
// ④ (채채 카드 선택) 사진에 제품 이름이 하나뿐이고 등록 이름과 두 글자까지만 다르면 값을 읽고 이름 확인 경고를 띄운다
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('Offline test'); };
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  // 칸 뽑기 AI 응답은 시험이 정한 값을 그대로 돌려준다 (실제 호출 없음)
  if (name === 'openai') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('export default class Mock { responses = { parse: async () => ({ output_parsed: globalThis.__material_response() }) }; }') };
  return next(name, context);
} });
const { blank_heavy_pieces, heavy_unclear_pieces, resolve_known_unclear, skipped_pieces } = await import('@/features/products/read_compare');
const { find_suspect_words, similar_name } = await import('@/features/products/word_check');

const U = '[판독 불가]';
const heavy_piece = (extra: string) => ['CUP', ...Array.from({ length: 11 }, () => U), '[바코드]', extra, 'Mix well'].join('\n');

test('① 비운 조각에서 바코드 줄은 남고 끝자리가 틀린 13자리는 빠진다', () => {
  const ok = blank_heavy_pieces(`[조각 1]\n또렷한 글\n\n[조각 2]\n${heavy_piece('8 809990 915316')}`);
  assert.match(ok, /\[조각 2\]\n\[읽지 않은 조각 · 판독 불가 11곳\]\n바코드: 8809990915316/);
  assert.deepEqual(skipped_pieces(ok), [{ piece: 2, count: 11 }]);
  assert.deepEqual(heavy_unclear_pieces(ok), []);
  const bad = blank_heavy_pieces(`[조각 1]\n${heavy_piece('8 809990 915317')}`);
  assert.doesNotMatch(bad, /8809990915317|809990/);
  const labeled = blank_heavy_pieces(`[조각 1]\n${heavy_piece('바코드 8809990915316')}`);
  assert.match(labeled, /^바코드: 8809990915316$/m);
  // 줄 앞에 판독 불가 표시가 붙어도 숫자가 또렷하고 끝자리가 맞으면 남긴다
  const marked = blank_heavy_pieces(`[조각 1]\n${heavy_piece(`[${U}(보이는 글자: 바코드 또는 마크)] 8 809990 915316`)}`);
  assert.match(marked, /^바코드: 8809990915316$/m);
  assert.deepEqual(heavy_unclear_pieces(marked), []);
});

test('② 등록된 이름 후보로 판독 불가 자리를 바꾸고, 없으면 그대로 둔다', () => {
  const names = ['컵또떡', '떡볶이떡', '또떡파우더B'];
  assert.equal(resolve_known_unclear(`원재료명 | ${U}(보이는 글자: 또떡파우더B 또는 떡떡파우더B)[토마토분말]`, names), '원재료명 | 또떡파우더B[토마토분말]');
  assert.equal(resolve_known_unclear(`품목보고번호 | ${U}(보이는 글자: 또떡파우더B-202403737283 또는 떡떡파우더B-202403737283)`, names), '품목보고번호 | 또떡파우더B-202403737283');
  const keep = `제품명 | ${U}(보이는 글자: 컵떡?) | ${U}(보이는 글자: 50ml(…) 또는 60ml) | ${U}`;
  assert.equal(resolve_known_unclear(keep, names), keep);
  assert.equal(resolve_known_unclear(`${U}(보이는 글자: 컵또떡? 또는 컵떡)`, names), '컵또떡');
});

test('③ 소비기한 · 원재료명 · 떡볶이는 잡지 않고 컵떡 · 혜움은 그대로 잡는다', () => {
  const known = { names: ['컵또떡', '떡볶이떡', '또떡파우더B', '혜윰'] };
  const text = ['소비기한, 원재료명 함유 | 별도 표기일까지', '떡볶이 맛있게', '제품명 컵떡', '혜움 주식회사'].join('\n');
  const found = find_suspect_words(text, known).map((s) => `${s.found}:${s.reason}`);
  assert.ok(!found.some((f) => /^(소비기한|원재료명):unknown_allergen$/.test(f)), found.join(' '));
  assert.ok(!found.includes('떡볶이:similar_known'), found.join(' '));
  assert.ok(found.includes('컵떡:similar_known'), found.join(' '));
  assert.ok(found.includes('혜움:similar_known'), found.join(' '));
  assert.ok(find_suspect_words('알레르기: 대두, 땅콩버터 함유', known).some((s) => s.reason === 'unknown_allergen'));
});

test('④ 사진 제품명 두 글자 차이: 이름이 하나뿐이면 읽고 경고, 규격 · 맛이 다르거나 이름이 둘이거나 글 자료면 막는다', async () => {
  assert.equal(similar_name('컵떡볶이', '컵또떡'), false);
  assert.equal(similar_name('컵떡볶이', '컵또떡', { photo: true }), true);
  assert.equal(similar_name('컵떡볶', '컵또떡', { photo: true }), true);
  assert.equal(similar_name('컵또떡 매운맛', '컵또떡 순한맛', { photo: true }), false);
  assert.equal(similar_name('컵또떡 110g', '컵또떡 220g', { photo: true }), false);
  assert.equal(similar_name('또떡EZ', '컵또떡', { photo: true }), false);
  const F = await import('@/features/products/form');
  const { read_material } = await import('@/features/products/save');
  const form = F.to_form(null);
  form.p.name_ko = '컵또떡';
  const a = F.new_comp(); a.name = '떡볶이떡'; a.amount = '100';
  form.comps = [a];
  process.env.OPENAI_MODEL = 'offline-test'; process.env.OPENAI_API_KEY = 'offline-test';
  try {
    const run = async (mentioned: string[], text: string, file: string, photo: boolean) => {
      (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [], extra_nutrients: [], mentioned_products: mentioned, new_components: [] });
      return read_material({ form }, text, {}, file, undefined, photo, false);
    };
    for (const name of ['컵떡볶이', '컵떡볶']) {
      const r = await run([name], `제품명 | ${name}\n소비기한 | 별도 표기일까지`, '컵또떡_전개도.jpg', true);
      assert.equal(r.excluded_reason, undefined, name);
      assert.ok(r.warnings.some((w) => w.includes(`'${name}'`) && w.includes('이름 확인')), r.warnings.join(' / '));
    }
    // 잘못 읽은 이름으로 등록된 제품명을 바꾸자고 하지 않는다 (f1 = 제품명 칸)
    (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: 'f1', value: '컵떡볶이', evidence: '제품명 | 컵떡볶이' }], extra_nutrients: [], mentioned_products: ['컵떡볶이'], new_components: [] });
    const renamed = await read_material({ form }, '제품명 | 컵떡볶이\n소비기한 | 별도 표기일까지', {}, '컵또떡_전개도.jpg', undefined, true, false);
    assert.ok(!renamed.changes.some((c) => c.key.endsWith(':name_ko')), JSON.stringify(renamed.changes));
    // AI가 이름을 따로 알려 주지 않아도(mentioned 없음) 비슷하게 잘못 읽은 이름(컵떡떡)으로 바꾸자고 하지 않는다
    (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: 'f1', value: '컵떡떡', evidence: '제품명 | 컵떡떡' }], extra_nutrients: [], mentioned_products: [], new_components: [] });
    const quiet = await read_material({ form }, '제품명 | 컵떡떡\n소비기한 | 별도 표기일까지', {}, '컵또떡_전개도.jpg', undefined, true, false);
    assert.ok(!quiet.changes.some((c) => c.key.endsWith(':name_ko')), JSON.stringify(quiet.changes));
    const two = await run(['컵떡볶이', '또떡EZ'], '제품명 | 컵떡볶이\n또떡EZ\n소비기한 | 별도 표기일까지', '컵또떡_전개도.jpg', true);
    assert.ok(two.excluded_reason, two.warnings.join(' / '));
    const typed = await run(['컵떡볶이'], '제품명 | 컵떡볶이\n소비기한 | 별도 표기일까지', '컵또떡 메모.txt', false);
    assert.ok(typed.excluded_reason, typed.warnings.join(' / '));
  } finally { delete process.env.OPENAI_MODEL; delete process.env.OPENAI_API_KEY; }
});

test('⑤ 사진 영양값: 원문에 없는 숫자 · %와 안 맞는 숫자는 보류, 맞는 값 · kJ 원문은 그대로 (글 자료는 원문에 없는 숫자만 보류)', async () => {
  const { hold_unsupported_numbers } = await import('@/features/products/source_numbers');
  const { find_holds } = await import('@/features/products/holds');
  const label = (value: string) => ({ key: 'product:p1:label_nutrition', scope: '컵또떡', label: '완제품 표시 영양정보', current: null, value, answer: '' as const });
  const table = (fat: string) => ['[조각 1]', '영양정보 | 총 내용량 110g | 1회 제공량 1팩', '268kcal', '1일 영양성분 기준치에 대한 비율(%)은 2,000 kcal 기준이므로 개인의 필요 열량에 따라 다를 수 있습니다.', '탄수화물 | 60g | 18%', `지방 | ${fat} | 2%`, '포화지방 | 0g | 0%', '나트륨 | 480mg | 24%', '단백질 | 6g | 11%'].join('\n');
  const made_up = hold_unsupported_numbers([label('1팩(110g)당 열량 268 kcal, 탄수화물 60 g, 지방 1 g, 나트륨 480 mg')], table(`${U}(보이는 글자: 0.5g 또는 0.85g)`))[0];
  assert.match(made_up.hold ?? '', /지방 1g.*자료에 없는 숫자/);
  assert.equal(find_holds([{ changes: [made_up], others: [] }])[0][made_up.key], made_up.hold);
  const good = hold_unsupported_numbers([label('1팩(110g)당 열량 268 kcal, 탄수화물 60 g, 지방 0.85 g, 나트륨 480 mg')], table('0.85g'))[0];
  assert.equal(good.hold, undefined);
  const kj = hold_unsupported_numbers([label('100g당 열량 1,046 kJ, 지방 .85 g')], '100g당\n열량 1046 kJ\n지방 | 0.85g')[0];   // 12/10 PR #50 재검토: 읽은 기준(100g당)이 원문에 있어야 한다
  assert.equal(kj.hold, undefined);
  const off = hold_unsupported_numbers([label('1팩(110g)당 지방 0.5 g, 나트륨 480 mg')], table('0.5g'))[0];
  assert.match(off.hold ?? '', /지방 0\.5g.*맞지 않음\(2%면 약 1\.1g\)/);
  // 영양값이 아닌 칸은 보지 않는다
  const other = hold_unsupported_numbers([{ ...label('110 g'), key: 'product:p1:net_content_value', label: '총 내용량' }], '내용량 100g')[0];
  assert.equal(other.hold, undefined);
  // read_material: 사진 자료면 보류가 붙고, 글 자료면 붙지 않는다
  const F = await import('@/features/products/form');
  const { read_material } = await import('@/features/products/save');
  const { catalog_for } = await import('@/features/products/extract');
  const { get_product_detail } = await import('@/features/products/data');
  const S = await import('@/features/products/sample');
  const d0 = (await get_product_detail(S.sample_products[0].code))!;
  const field = catalog_for(d0).find((c) => c.key.endsWith(':label_nutrition'))!;
  process.env.OPENAI_MODEL = 'offline-test'; process.env.OPENAI_API_KEY = 'offline-test';
  try {
    (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: field.id, value: '1팩(110g)당 지방 1 g, 나트륨 480 mg', evidence: '지방 | 2%' }], extra_nutrients: [], mentioned_products: [], new_components: [] });
    const form = F.to_form(d0);
    const src = `제품명: ${form.p.name_ko}\n${table(`${U}(보이는 글자: 0.5g 또는 0.85g)`)}`;
    const photo = await read_material({ form }, src, {}, '가상 포장사진.jpg', undefined, true, false);
    assert.match(photo.changes.find((c) => c.key === field.key)?.hold ?? '', /자료에 없는 숫자/);
    // 12/10 PR #50 재검토: 글 자료도 원문에서 근거를 찾지 못한 영양값(원문 0.85 g ⇄ 읽은 값 1 g)은 미리 체크하지 않는다. 맞는 값은 그대로
    const typed = await read_material({ form }, `제품명: ${form.p.name_ko}\n${table('0.85g')}`, {}, '가상 포장사양서.txt', undefined, false, false);
    assert.match(typed.changes.find((c) => c.key === field.key)?.hold ?? '', /지방 1g.*자료에 없는 숫자\. 자료를 보고/);
    (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: field.id, value: '1팩(110g)당 지방 0.85 g, 나트륨 480 mg', evidence: '지방 | 0.85g | 2%' }], extra_nutrients: [], mentioned_products: [], new_components: [] });
    const typed_ok = await read_material({ form }, `제품명: ${form.p.name_ko}\n${table('0.85g')}`, {}, '가상 포장사양서.txt', undefined, false, false);
    assert.equal(typed_ok.changes.find((c) => c.key === field.key)?.hold, undefined);
  } finally { delete process.env.OPENAI_MODEL; delete process.env.OPENAI_API_KEY; }
});

test('⑥ 열량: 2,000kcal 기준 문장은 열량이 아니고, 탄수화물 · 단백질 · 지방 계산이 안 맞으면 영양정보 보류', async () => {
  const { check_nutrition } = await import('@/features/products/nutrition_check');
  const { hold_unsupported_numbers } = await import('@/features/products/source_numbers');
  const note = '1일 영양성분 기준치에 대한 비율(%)은 2,000kcal 기준이므로 개인의 필요 열량에 따라 다를 수 있습니다.';
  const ok_table = ['탄수화물 | 60g | 18%', '단백질 | 6g | 11%', '지방 | 0.85g | 2%', note, '268kcal'].join('\n');
  assert.deepEqual(check_nutrition(ok_table).filter((x) => /kcal/.test(x.found)), []);
  assert.deepEqual(check_nutrition(['탄수화물 | 60g', '단백질 | 6g', '지방 | 0.85g', '열량 2000 kcal 기준'].join('\n')).filter((x) => /kcal/.test(x.found)), []);
  const bad_table = ['총 내용량 110g | 268kcal', '나트륨 | 480mg | 24%', '탄수화물 | 63g | 19%', '지방 | 6g | 11%', '단백질 | 6g | 11%', note].join('\n');
  const hit = check_nutrition(bad_table).find((x) => /kcal/.test(x.found));
  assert.equal(hit?.found, '268kcal');
  assert.match(hit?.expected ?? '', /330kcal/);
  const label = { key: 'product:p1:label_nutrition', scope: '컵또떡', label: '완제품 표시 영양정보', current: null, value: '총 내용량 110 g 기준: 나트륨 480 mg, 탄수화물 63 g, 지방 6 g, 단백질 6 g', answer: '' as const };
  const held = hold_unsupported_numbers([label], bad_table)[0];
  assert.match(held.hold ?? '', /열량 268kcal과 탄수화물·단백질·지방 계산\(약 330kcal\)이 맞지 않음/);
  assert.equal(hold_unsupported_numbers([{ ...label, value: '탄수화물 60 g, 지방 0.85 g, 단백질 6 g' }], ok_table)[0].hold, undefined);
});
