// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review13_1209_test.mts
// 12/9 채채: "정현님이 찾아내는 오류 같은 부분이 없는지 다시 확인" — 고친 네 곳 주변을 다른 표기 · 다른 모양으로 넣어 스스로 찾은 것. 예시 데이터 모드, 가상 값만
// ① 숫자 칸: 어림 · 미정 · 변동 · 둘 중 하나로 적힌 값 ② 소비기한: 범위 · 어림 ③ 판독 불가 표시가 이름표 없는 값 줄에서 풀리던 것
// ④ 판독 불가 표시를 조금 다르게 적은 것 ⑤ 묶음 수: '3팩 기획' · '트리플 팩' · 'pack of three' · '2+1' ⑥ 알레르기: 상위 원료 줄이 안 적힌 옛 입력
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE = '1';
globalThis.fetch = async () => { throw Error('Offline test'); };
registerHooks({ resolve(name, context, next) {
  if (name === 'next/cache' || name === 'next/cache.js') return { url: 'data:text/javascript,export function revalidatePath(){}', shortCircuit: true };
  if (name === 'openai') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('export default class Mock { responses = { parse: async () => ({ output_parsed: globalThis.__material_response() }) }; }') };
  return next(name, context);
} });
const { get_product_detail } = await import('@/features/products/data');
const F = await import('@/features/products/form');
const S = await import('@/features/products/sample');
const V = await import('@/features/products/import_validation');
const W = await import('@/features/products/word_check');
const R = await import('@/features/products/read_compare');
const d0 = (await get_product_detail(S.sample_products[0].code))!;
const change = (field: string, value: string, evidence: string) => ({ key: `product:${d0.product.id}:${field}`, scope: '시험', label: field, current: null, value, answer: '' as const, evidence }) as never;
const held = (field: string, value: string, evidence: string, material: string) => V.import_value_issue(V.widen_nutrition_evidence([change(field, value, evidence)], [material])[0]);
const P = 'pallet_ctn_count';
const M = (seen: string) => `[판독 불가](보이는 글자: ${seen})`;

test('① 숫자 칸: 어림 · 미정 · 변동 · 가감 · 둘 중 하나로 적힌 값은 근거를 잘라 적어도 넣지 않는다', () => {
  for (const [value, material] of [
    ['28', '적재: 28 CTN쯤'], ['28', '적재: 28 CTN 가량'], ['28', '적재: 28 CTN 전후'], ['28', '적재: 28여 CTN'], ['28', '적재: 28 CTN 남짓'], ['28', '적재: 28 CTN 수준'],
    ['28', 'Pallet: roughly 28 CTN'], ['28', 'Pallet: circa 28 CTN'], ['28', 'Pallet: ca. 28 CTN'], ['28', 'Pallet: est. 28 CTN'], ['28', 'Pallet: estimated 28 CTN'], ['28', 'Pallet: 28 CTN (approx)'],
    ['28', '적재: 28 CTN (예상)'], ['28', '적재: 28 CTN (추정)'], ['28', '적재: 28 CTN (잠정)'], ['28', '적재: 28 CTN (예정)'], ['28', '적재: 28 CTN (미확정)'], ['28', '적재: 28 CTN (TBD)'], ['28', '적재: 28 CTN (확인 필요)'], ['28', '적재: 28 CTN?'],
    ['28', '적재: 28 CTN (변동 가능)'], ['28', '적재: 28 CTN, 달라질 수 있음'], ['28', 'Pallet: 28 CTN (may vary)'], ['28', 'Pallet: 28 CTN, subject to change'],
    ['28', '적재: 28 CTN (2 CTN 가감)'], ['2', '적재: 28 CTN (2 CTN 가감)'], ['28', '적재: 28 CTN, 증감 2 CTN'], ['28', 'Pallet: 28 CTN plus or minus 2'], ['2', 'Pallet: 28 CTN plus or minus 2'], ['28', 'Pallet: 28 CTN give or take 2'],
    ['28', '적재: 28 CTN 플러스 마이너스 2'], ['28', '적재: 28 CTN 위아래 2'], ['28', 'Pallet: 28 CTN (+2, -2)'],
    ['28', '적재: 28 CTN 또는 30 CTN'], ['30', '적재: 28 CTN 또는 30 CTN'], ['28', 'Pallet: 28 or 30 CTN'], ['30', '적재: 28 CTN 혹은 30 CTN'], ['30', '적재: 26 내지 30 CTN'], ['30', '적재: 26 CTN → 30 CTN'], ['30', 'Pallet: 26 thru 30 CTN'], ['30', 'Pallet: 26 through 30 CTN'],
  ]) for (const [v, evidence] of [[`${value} CTN`, `${value} CTN`], [value, value], [value, '']]) if (evidence !== `${value} CTN` || material.includes(evidence)) assert.notEqual(held(P, v, evidence, material), undefined, `${material} / ${v} / ${evidence}`);
  for (const [field, value, material] of [['ctn_gross_kg', '3.6 kg', 'G/W: 3.6 kg 전후'], ['unit_gross_g', '180 g', '낱개 중량 180 g (예상)'], ['units_per_ctn', '16', '입수: 16 또는 18'], ['ctn_net_kg', '1.76 kg', 'N/W 1.76 kg (TBD)']] as const)
    assert.notEqual(held(field, value, value, material), undefined, material);
  // 정해진 값은 그대로 쓴다 (새 낱말이 다른 값 · 다른 줄 · 낱말 속 글자일 때도)
  for (const [field, value, material] of [
    [P, '28 CTN', 'Cartons per pallet: 28 CTN'], [P, '28 CTN', '입고 예정일: 2026-12-28\nCartons per pallet: 28 CTN'], [P, '28 CTN', '팔레트: 110 × 110 cm, 4단, 28 CTN'], [P, '28 CTN', 'Storage: keep frozen\nPallet: 28 CTN'],
    ['ctn_net_kg', '1.76 kg', 'N/W 1.76 kg, G/W 3.58 kg'], ['units_per_ctn', '16', '입수: 16팩 / CTN'], ['ctn_size', '45 × 30 × 30 cm', '외박스: 45 × 30 × 30 cm (AB골)'], [P, '28 CTN', 'Forest brand pallet: 28 CTN'], [P, '28 CTN', 'Calcium est 5\n적재: 28 CTN'],
  ] as const) assert.equal(held(field, value, value, material), undefined, `${field} / ${material}`);
});

test('② 소비기한: 범위의 한쪽 끝 · 어림으로 적힌 기한은 넣지 않고, 날짜 · 보관 온도 조건이 붙은 기한은 그대로 쓴다', () => {
  for (const [value, evidence, material] of [
    ['18개월', '18개월', '소비기한: 12~18개월'], ['12개월', '12개월', '소비기한: 12~18개월'], ['12~18개월', '12~18개월', '소비기한: 12~18개월'], ['12개월', '소비기한 12개월', '소비기한: 약 12개월'], ['12개월', '', '소비기한: 12개월 내외'],
    ['12개월', '12개월', '소비기한: 제조일로부터 12개월 (예정)'], ['18 months', '18 months', 'Shelf life: 12 to 18 months'], ['12 months', '12 months', 'Shelf life: approx. 12 months'], ['18개월', '18개월', '소비기한: 12개월 또는 18개월'], ['12개월', '12개월', '소비기한: 12개월 정도'],
  ]) assert.equal(held('date_period', value, evidence, material), V.PERIOD_HOLD, `${material} / ${value}`);
  for (const [value, evidence, material] of [
    ['제조일로부터 12개월', '제조일로부터 12개월', '소비기한: -18℃ 이하 냉동 보관 시 제조일로부터 12개월'], ['2027.12.01까지', '2027.12.01까지', '소비기한: 2027.12.01까지'], ['2027-12-01', '2027-12-01', 'EXP 2027-12-01'],
    ['제조일로부터 12개월', '12개월', '소비기한: 제조일로부터 12개월 (별도 표기일까지)'], ['18개월', '18개월', '소비기한: 18개월\n보관: 1~35℃'], ['12개월', '12개월', '제조일: 2026-12-01\n소비기한: 12개월'], ['6개월', '소비기한: 6개월', '소비기한: 6개월'],
  ]) assert.equal(held('date_period', value, evidence, material), undefined, `${material} / ${value}`);
});

test('③ 판독 불가 표시: 조리법 · 주의 문구로 확인되는 줄만 풀고, 이름표 없이 값이 적힌 줄(제조원 · 원산지 · 교차접촉 · 원재료 · 제품명 · 보관)은 풀지 않는다', () => {
  for (const line of [
    `본 제품은 ${M('가상식품')}에서 만들었습니다`, `${M('가상식품')} 제조 · 가상유통 판매`, `이 제품은 ${M('가상국')}에서 제조되었습니다`, `쌀은 ${M('가상국')}산을 사용합니다`, `떡 100 g, 소스 ${M('삼십')} g`,
    `Manufactured by ${M('Gasang Foods')} Co.`, `Distributed by ${M('Gasang Trading')} Seoul`, `Made in ${M('Gasangland')}`, `Product of ${M('Gasangland')}`, `수입자 ${M('가상무역')} 서울`,
    `${M('캐슈넛')} 사용 제품과 같은 시설에서 제조`, `이 제품은 ${M('호두')}를 사용한 시설에서 제조합니다`, `Contains ${M('sesame')} and soy`, `Halal certified by ${M('Gasang')} Council`, `Keep ${M('frozen')} at all times`,
    `떡볶이떡 ${M('쌀')} 정제소금 주정`, `가상 ${M('떡볶이')} 매운맛`, `주의: 본 제품은 ${M('가상국')}산 쌀을 사용합니다`, `안내: 제조원 ${M('가상식품')} 문의`, `조리방법\n끓는 물에 넣고 끓입니다\n\n${M('가상식품')} 고객센터 안내`,
  ]) assert.deepEqual(R.relax_unclear(line), { text: line, relaxed: 0 }, line);
  for (const [line, want] of [
    [`조리방법: 끓는 물에 ${M('떡과')} 소스를 넣고 저어 주세요`, '조리방법: 끓는 물에 떡과 소스를 넣고 저어 주세요'], [`조리방법\n끓는 물에 ${M('떡과')} 소스를 넣고\n약한 불에서 ${M('저어')} 가며 끓입니다`, '조리방법\n끓는 물에 떡과 소스를 넣고\n약한 불에서 저어 가며 끓입니다'],
    [`주의: 개봉 후에는 ${M('빨리')} 드세요`, '주의: 개봉 후에는 빨리 드세요'], [`Directions\nAdd ${M('rice cakes')} and stir well`, 'Directions\nAdd rice cakes and stir well'], [`전자레인지에 ${M('데워')} 드시면 더 맛있습니다`, '전자레인지에 데워 드시면 더 맛있습니다'],
  ]) assert.equal(R.relax_unclear(line).text, want, line);
});

test("④ 판독 불가 표시를 조금 다르게 적어도('[판독불가]' · '【판독 불가】' · '[ 판독 불가 : 글자 ]') 같은 표시로 맞춘다", () => {
  for (const [raw, want] of [
    ['제조국: [판독불가]', '제조국: [판독 불가]'], ['제조국: 【판독 불가】', '제조국: [판독 불가]'], ['제조국: [ 판독 불가 ]', '제조국: [판독 불가]'], ['제조국: [판독불가: 가상국]', '제조국: [판독 불가: 가상국]'],
    ['제조국: [ 판독 불가 : 가상국 ]', '제조국: [판독 불가: 가상국]'], ['제조국: ［판독 불가］', '제조국: [판독 불가]'], ['제조국: [판독 불가: 가상국]', '제조국: [판독 불가: 가상국]'], ['제조국: 가상국', '제조국: 가상국'],
  ]) assert.equal(W.normalize_unclear(raw), want, raw);
  // 맞춘 뒤에는 두 번 읽기 비교가 둘째의 표시를 알아본다
  const merged = R.merge_reads('제조국: 가상국\n검사일: 2026-12-01', W.normalize_unclear('제조국: [판독불가]\n검수일: 2026-12-01')).text;
  assert.match(merged.split('\n')[0], /\[판독 불가\]/, merged);
});

test("⑤ 묶음 수: '3팩 기획' · '트리플 팩' · 'pack of three' · '2+1' · '3개 묶음' · '세트 (3개)' · '3 per pack'도 2팩 제품과 다른 규격으로 본다", async () => {
  const mine = '가상 떡볶이 100g × 2';
  for (const line of ['가상 떡볶이 3팩 기획', '가상 떡볶이 트리플 팩', '가상 떡볶이 트리플', '가상 떡볶이 pack of three', '가상 떡볶이 Pack of 3', '가상 떡볶이 Three-Pack', '가상 떡볶이 100g 2+1', '가상 떡볶이 100g x 2 + 1', '가상 떡볶이 2팩+1팩',
    '가상 떡볶이 100g 3개 묶음', '가상 떡볶이 100g 세트 (3개)', '가상 떡볶이 100g, 3 per pack', '가상 떡볶이 100g 3 개 입', '가상 떡볶이 3EA/Pack', '가상 떡볶이 100g ╳ 3', '가상 떡볶이 3팩 증정 행사', '가상 떡볶이 Value Pack 3 pcs', '가상 떡볶이 100g × 3 선물 세트'])
    assert.equal(W.other_variant_name(line, mine), true, line);
  for (const line of ['가상 떡볶이 100g × 2', '가상 떡볶이 2팩 기획', '가상 떡볶이 트윈 팩', '가상 떡볶이 더블 팩 100g', '가상 떡볶이 pack of two', '가상 떡볶이 1+1', '가상 떡볶이 100g 2개 묶음', '가상 떡볶이 100g × 2 Family Pack', '가상 떡볶이 100g+100g', '가상 떡볶이', '가상 치즈 떡볶이 3팩'])
    assert.equal(W.other_variant_name(line, mine), false, line);
  // 자료 읽기 → 적용: 제목이 이런 표기여도 3팩 자료의 소비기한이 2팩 제품에 들어가지 않는다
  const { read_material } = await import('@/features/products/save');
  const { apply_all } = await import('@/features/products/apply_changes');
  const { catalog_for } = await import('@/features/products/extract');
  process.env.OPENAI_MODEL = 'offline-test'; process.env.OPENAI_API_KEY = 'offline-test';
  try {
    for (const [title, expected] of [['가상 떡볶이 3팩 기획', null], ['가상 떡볶이 트리플 팩', null], ['가상 떡볶이 2+1', null], ['가상 떡볶이 pack of three', null], ['가상 떡볶이 2팩 기획', '6개월']] as const) {
      const form = F.to_form(d0);
      form.p.name_ko = '가상 떡볶이 2팩'; form.p.name_en = ''; form.p.date_period = '';
      const field = catalog_for(d0).find((c) => c.key.endsWith(':date_period'))!;
      (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: field.id, value: '6개월', evidence: '소비기한: 6개월' }], extra_nutrients: [], mentioned_products: [], new_components: [] });
      const r = await read_material({ form }, `${title}\n소비기한: 6개월`, {}, '가상 포장사진.jpg', undefined, true, false);
      const copy = structuredClone(form);
      apply_all(copy, V.validate_import_selection(copy, [r.changes]).accepted[0]);
      assert.equal(F.to_rows(copy, d0).product.date_period, expected, title);
    }
  } finally { delete process.env.OPENAI_MODEL; delete process.env.OPENAI_API_KEY; }
});

test('⑥ 알레르기: 상위 원료 줄이 안 적힌 옛 입력은, 같은 이름의 하위 원료가 서로 다른 상위 원료 아래에 있고 값이 다르면 차례로 잇지 않는다', () => {
  const text = (a: string, b: string) => `시험베이스(${a}) [시험조미분말]\n시험베이스(${b}) [시험조미분말]`;
  const first = F.parse_ingredients(text('한국산', '태국산'), 'c1', []);
  const kids = first.filter((i) => i.parent_id);
  const found = F.allergen_entries(first, {});
  // 11차 전 모양의 입력: full은 있고 under는 없다
  const old = Object.fromEntries(kids.map((i, n) => [found.get(i.id)!.key, { allergens: n === 0 ? '밀' : '', none: n === 1, confirmed_line: F.allergen_line(i), full: found.get(i.id)!.full }]));
  for (const [a, b] of [['한국산', '태국산'], ['태국산', '한국산']]) {
    const now = F.parse_ingredients(text(a, b), 'c1', []);
    const got = F.allergen_entries(now, old as never);
    for (const i of now.filter((x) => x.parent_id)) {
      const status = F.allergen_status(got.get(i.id)!.entry, F.allergen_line(i));
      assert.ok(status === 'needs_check' || status === 'missing', `${a}·${b}: ${status}`);
      assert.equal(got.get(i.id)!.entry?.allergens ?? '', '', `${a}·${b}`);
    }
  }
  // 값이 모두 같으면 어느 쪽이든 같으므로 그대로 잇는다
  const same = Object.fromEntries(kids.map((i) => [found.get(i.id)!.key, { allergens: '밀', none: false, confirmed_line: F.allergen_line(i), full: found.get(i.id)!.full }]));
  const swapped = F.parse_ingredients(text('태국산', '한국산'), 'c1', []);
  for (const i of swapped.filter((x) => x.parent_id)) assert.equal(F.allergen_entries(swapped, same as never).get(i.id)!.entry?.allergens, '밀');
});
