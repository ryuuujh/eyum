// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr46_review12_1209_test.mts
// 12/9 11차 뒤 채채 결정 두 가지. 예시 데이터 모드, 가상 값만
// ① '최대 30 CTN'처럼 최대 · 최소 · 한도로 적힌 값은 숫자 칸에 넣지 않는다 (보류 → 직접 입력)
// ② 값에서 멀리 떨어져 따로 적힌 오차 · 범위는 값을 막지 않고, 해당할 수 있는 값을 짚어 안내만 남긴다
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
const { get_product_detail } = await import('@/features/products/data');
const F = await import('@/features/products/form');
const S = await import('@/features/products/sample');
const V = await import('@/features/products/import_validation');
const { pallet_carton_count } = await import('@/features/products/packaging_values');
const d0 = (await get_product_detail(S.sample_products[0].code))!;

const LABEL: Record<string, string> = { pallet_ctn_count: '팔레트 적재', units_per_ctn: '입수', ctn_net_kg: 'CTN 순중량', ctn_gross_kg: 'CTN 총중량', unit_gross_g: '낱개 중량', ctn_size: 'CTN 크기' };
const change = (field: string, value: string, evidence: string) => ({ key: `product:${d0.product.id}:${field}`, scope: '시험', label: LABEL[field] ?? field, current: null, value, answer: '' as const, evidence }) as never;
const widened = (c: never, material: string) => V.widen_nutrition_evidence([c], [material])[0];
const held = (c: never, material: string) => V.import_value_issue(widened(c, material));
const P = 'pallet_ctn_count';

test("① '최대 30 CTN' · 'max 30' · 'up to 30' · '30 CTN까지'처럼 한도로 적힌 값은 근거를 어떻게 잘라 적어도 넣지 않는다", () => {
  for (const material of [
    '적재: 최대 30 CTN', '팔레트 적재 수량 최대 30 CTN', 'Cartons per pallet: max 30 CTN', 'Cartons per pallet: Max. 30 CTN', 'MAX: 30 CTN', 'Cartons per pallet (maximum): 30 CTN', 'Pallet: up to 30 CTN',
    'Pallet: not exceeding 30 CTN', 'Pallet: not to exceed 30 CTN', 'Pallet limit: 30 CTN', 'Pallet: 30 CTN or less', '적재: 30 CTN까지', '적재: 30 CTN 이내', '적재 한도: 30 CTN', '적재 상한 30 CTN', '적재: 최소 30 CTN',
    'Pallet: min 30 CTN', 'Pallet: minimum 30 CTN', '적재(최대): 30 CTN', '적재: 30 CTN (최대)', 'Pallet: 30 CTN max.', '최대 적재 | 30 CTN', '적재 | 30 CTN | 최대', '최대 적재\t30 CTN', '제조일: 2026-12-30\n적재: 최대 30 CTN',
  ]) for (const [value, evidence] of [['30 CTN', material.split('\n').at(-1)!], ['30 CTN', '30 CTN'], ['30', '30'], ['30', '']]) {
    assert.equal(held(change(P, value, evidence), material), V.LIMIT_HOLD_REASON, `${material} / ${value} / ${evidence}`);
  }
  for (const [value, evidence] of [['30', 'Pallet: 30 max'], ['30', '30'], ['30', '']]) assert.equal(held(change(P, value, evidence), 'Pallet: 30 max'), V.LIMIT_HOLD_REASON, evidence);
  // '이하' · 'more than'처럼 11차에서 이미 막던 표현과 겹치는 것은 어느 쪽 사유든 보류면 된다
  for (const material of ['Pallet: not more than 30 CTN', 'Pallet: no more than 30 CTN', '적재: 최대 30 CTN 이하', 'Pallet: at most 30 CTN', '적재: 최대 약 30 CTN'])
    for (const [value, evidence] of [['30 CTN', material], ['30 CTN', '30 CTN'], ['30', '']]) assert.notEqual(held(change(P, value, evidence), material), undefined, `${material} / ${value} / ${evidence}`);
  // 표 머리에 최대 · 최소 칸: 그 칸의 값만 보류, 기준 칸 값은 쓴다. 칸 수가 머리와 다르면 어느 칸인지 몰라 보류
  for (const [value, material, want] of [
    ['30 CTN', '항목 | 기준 | 최대\n적재 수량 | 28 CTN | 30 CTN', V.LIMIT_HOLD_REASON], ['28 CTN', '항목 | 기준 | 최대\n적재 수량 | 28 CTN | 30 CTN', undefined],
    ['30 CTN', '항목 | 최대\n적재 수량 | 30 CTN', V.LIMIT_HOLD_REASON], ['30 CTN', 'Item\tStandard\tMax\nPallet\t28 CTN\t30 CTN', V.LIMIT_HOLD_REASON], ['28 CTN', 'Item\tStandard\tMax\nPallet\t28 CTN\t30 CTN', undefined],
    ['28 CTN', '항목 | 기준 | 최대\n적재 수량 | 28 CTN', V.LIMIT_HOLD_REASON], ['28 CTN', '항목 | 기준 | 최대\nN/W | 1.76 kg | 1.8 kg\n적재 수량 | 28 CTN | 30 CTN', undefined], ['30', '항목 | 기준 | 최대\nN/W | 1.76 kg | 1.8 kg\n적재 수량 | 28 CTN | 30 CTN', V.LIMIT_HOLD_REASON],
  ] as const) for (const evidence of [value, '']) assert.equal(held(change(P, value, evidence), material), want, `${material} / ${value} / ${evidence}`);
  // 다른 숫자 칸도 같다
  for (const [field, value, material] of [['ctn_gross_kg', '3.7 kg', 'G/W: 최대 3.7 kg'], ['ctn_net_kg', '1.76 kg', 'N/W max 1.76 kg'], ['units_per_ctn', '16', '입수: 최대 16팩'], ['unit_gross_g', '190 g', '낱개 중량: 190 g 이내'], ['ctn_gross_kg', '3.7 kg', 'G/W | 3.7 kg | 상한']] as const)
    assert.equal(held(change(field, value, value), material), V.LIMIT_HOLD_REASON, material);
  // 값 자체가 한도 글이면 숫자로 읽지 않는다
  for (const text of ['최대 30 CTN', 'max 30 CTN', 'up to 30 CTN', '30 CTN까지', '30 CTN 이내', '한도 30 CTN', '최소 26 CTN', '30 CTN or less', 'not more than 30 CTN']) {
    assert.equal(pallet_carton_count(text), null, text);
    assert.notEqual(V.import_value_issue(change(P, text, text)), undefined, text);
  }
});

test('① 한도가 다른 값의 것이거나 한도 표시가 아니면 그대로 쓴다', () => {
  for (const [field, value, evidence, material] of [
    [P, '28 CTN', '28 CTN', 'Cartons per pallet: 28 CTN'], ['ctn_net_kg', '1.76 kg', 'N/W 1.76 kg', 'N/W 1.76 kg, 최대 적재 4단'], [P, '28 CTN', '28 CTN', '적재: 28 CTN, 최대 30 CTN'],
    [P, '28 CTN', '28 CTN', 'Cartons per pallet: 28 CTN\n최대 적재 단수: 4단'], [P, '28 CTN', '적재 28 CTN', '조리: 3 min\n적재: 28 CTN'], [P, '28 CTN', '28 CTN', '적재: 28 CTN (조리 3 min 참고)'],
    [P, '28 CTN', '28 CTN', '최고급 포장 28 CTN'], [P, '28 CTN', '28 CTN', '최대한 눕혀 적재 28 CTN'], [P, '28 CTN', '28 CTN', 'Orange flavor: 28 CTN'], [P, '28 CTN', '28 CTN', 'Orange | 28 CTN'], [P, '28', '28', '최대 적재 단수 | 4\n적재 수량 | 28 CTN'], [P, '28 CTN', '28 CTN', '항목 | 값\n최대 적재 단수 | 4\n적재 수량 | 28 CTN'],
    ['ctn_size', '45 × 30 × 30 cm', '45 × 30 × 30 cm', '외박스: 45 × 30 × 30 cm\n최대 적재 단수: 4단'],
  ]) assert.equal(held(change(field, value, evidence), material), undefined, `${field} ${value} / ${evidence} / ${material}`);
  // '28 CTN, 최대 30 CTN'에서 30을 고르면 보류
  assert.equal(held(change(P, '30 CTN', '30 CTN'), '적재: 28 CTN, 최대 30 CTN'), V.LIMIT_HOLD_REASON);
  for (const text of ['28 CTN', '28', '1,200 CTN', '28 상자']) assert.notEqual(pallet_carton_count(text), null, text);
});

test('② 따로 적힌 오차 · 범위: 값은 막지 않고, 해당할 수 있는 값을 짚어 안내한다 (두 줄 넘게 떨어짐 · 맨 아래 주석 · 다른 표)', () => {
  const warn = (material: string, ...cs: never[]) => V.far_tolerance_warning(cs.map((c) => widened(c, material)), [material]);
  const pallet = change(P, '28 CTN', 'Cartons per pallet: 28 CTN'); const net = change('ctn_net_kg', '1.76 kg', 'N/W 1.76 kg'); const size = change('ctn_size', '45 × 30 × 30 cm', '45 × 30 × 30 cm');
  for (const material of [
    'Cartons per pallet: 28 CTN\nPallet size: 1100 x 1100 mm\n허용오차: 2 CTN',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nG/W 3.58 kg\n\n※ 수량은 ±2 CTN 오차가 있을 수 있음',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nNote: tolerance ±2 CTN applies to pallet quantity',
    '항목 | 값\n팔레트 적재 | 28 CTN\n비고\n항목 | 허용오차\n팔레트 적재 | 2 CTN',
    'Cartons per pallet: 28 CTN\n규격 45 × 30 × 30 cm\n허용 범위: 26~30 CTN',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n1. 허용오차 ±5%',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n* 모든 수량에는 오차가 있을 수 있습니다',
  ]) {
    assert.equal(held(pallet, material), undefined, `막지는 않는다: ${material}`);
    const w = warn(material, pallet)!;
    assert.match(w ?? '', /오차 · 범위가 따로 적혀 있음.*팔레트 적재 28 CTN.*원문 확인/, material);
  }
  // 단위로 종류를 가린다: 'CTN' 오차는 수량 값에만, 'kg' 오차는 무게 값에만, %나 단위 없는 오차는 모두에
  const m1 = 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n외박스: 45 × 30 × 30 cm\n비고\n허용오차: 2 CTN';
  assert.match(warn(m1, pallet, net, size)!, /팔레트 적재 28 CTN/); assert.doesNotMatch(warn(m1, pallet, net, size)!, /순중량|CTN 크기/);
  assert.equal(warn(m1, net, size), undefined);
  const m2 = 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n비고\n중량 허용오차: ±0.05 kg';
  assert.match(warn(m2, pallet, net)!, /CTN 순중량 1.76 kg/); assert.doesNotMatch(warn(m2, pallet, net)!, /팔레트/);
  const m3 = 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n비고\n허용오차 ±5%';
  assert.match(warn(m3, pallet, net)!, /팔레트 적재 28 CTN, CTN 순중량 1.76 kg/);
});

test('② 안내하지 않는 경우: 오차가 없거나, 숫자 뒤에 붙어 그 숫자의 것이거나, 이미 보류된 값에 붙었거나, 숫자 칸과 상관없는 범위', () => {
  const warn = (material: string, ...cs: never[]) => V.far_tolerance_warning(cs.map((c) => widened(c, material)), [material]);
  const pallet = change(P, '28 CTN', 'Cartons per pallet: 28 CTN'); const net = change('ctn_net_kg', '1.76 kg', 'N/W 1.76 kg');
  for (const material of [
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nG/W 3.58 ± 0.1 kg', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nPallet size 1100 x 1100 mm (tolerance 10 mm)',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n적용 범위: 전 제품', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n보관 온도 범위: 1~35℃', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n허용오차: 없음', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nTolerance: N/A',
    'Cartons per pallet: 28 CTN\nN/W 1.76 kg\n소비기한 범위: 제조일로부터 12~18개월', 'Cartons per pallet: 28 CTN\nN/W 1.76 kg\nFlavor: Orange 2 EA',
  ]) assert.equal(warn(material, pallet, net), undefined, material);
  // 값 바로 다음 줄의 오차는 그 값을 보류하고(11차), 다른 값에는 다시 알리지 않는다
  const next = 'Cartons per pallet: 28 CTN\n허용오차: 2 CTN\n입수: 16팩';
  assert.equal(held(pallet, next), V.TOLERANCE_HOLD);
  assert.equal(warn(next, pallet, change('units_per_ctn', '16', '입수: 16팩')), undefined);
  // 보류된 값뿐이면 안내도 없다
  assert.equal(warn('적재: 28 CTN, 허용오차 2 CTN', change(P, '28 CTN', '28 CTN')), undefined);
});

test('①② 자료 읽기 → 적용까지: 최대 30 CTN은 기존 값 그대로, 멀리 떨어진 오차는 값이 들어가고 안내가 같이 온다 (AI 응답 재생)', async () => {
  const { read_material } = await import('@/features/products/save');
  const { apply_all } = await import('@/features/products/apply_changes');
  const { catalog_for } = await import('@/features/products/extract');
  process.env.OPENAI_MODEL = 'offline-test'; process.env.OPENAI_API_KEY = 'offline-test';
  try {
    const field = catalog_for(d0).find((c) => c.key.endsWith(':pallet_ctn_count'))!;
    const far = /오차 · 범위가 따로 적혀 있음/;
    for (const [source, value, evidence, expected, warned] of [
      ['Cartons per pallet: 최대 30 CTN', '30 CTN', '최대 30 CTN', '20', false], ['Cartons per pallet: 최대 30 CTN', '30 CTN', '30 CTN', '20', false], ['Cartons per pallet: max 30 CTN', '30', '30', '20', false],
      ['Cartons per pallet: up to 30 CTN', '30 CTN', 'Cartons per pallet: 30 CTN', '20', false], ['항목 | 기준 | 최대\n팔레트 적재 | 28 CTN | 30 CTN', '30 CTN', '30 CTN', '20', false],
      ['항목 | 기준 | 최대\n팔레트 적재 | 28 CTN | 30 CTN', '28 CTN', '28 CTN', '28', false],
      ['Cartons per pallet: 28 CTN\nPallet size: 1100 x 1100 mm\n허용오차: 2 CTN', '28 CTN', '28 CTN', '28', true], ['Cartons per pallet: 28 CTN\nN/W 1.76 kg\n※ 수량은 ±2 CTN 오차가 있을 수 있음', '28 CTN', '28 CTN', '28', true],
      ['Cartons per pallet: 28 CTN\nN/W 1.76 kg', '28 CTN', '28 CTN', '28', false], ['Cartons per pallet: 28 CTN\n허용오차: 2 CTN', '28 CTN', '28 CTN', '20', false],
    ] as const) {
      const form = F.to_form(d0);
      form.exp.pallet_ctn_count = '20';
      (globalThis as { __material_response?: unknown }).__material_response = () => ({ fields: [{ id: field.id, value, evidence }], extra_nutrients: [], mentioned_products: [], new_components: [] });
      const read = await read_material({ form }, `제품명: ${form.p.name_ko}\n${source}`, {}, '가상 포장사양서.txt');
      apply_all(form, V.validate_import_selection(form, [read.changes]).accepted[0]);
      assert.equal(form.exp.pallet_ctn_count, expected, `${source} / ${value} / ${evidence}`);
      assert.equal(read.warnings.some((w) => far.test(w)), warned, `${source} → ${read.warnings.join(' / ')}`);
    }
  } finally { delete process.env.OPENAI_MODEL; delete process.env.OPENAI_API_KEY; }
});
