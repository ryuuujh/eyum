// 프랑스(EU) 복합식품 반입 증명(COMP·사적증명서·TRANSIT-COMP) 시험. 경로별 사례는 tests/regulations_fr_route_test.mts
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_eu_composite_test.mts
// 모든 사례는 가상 시험 입력이다. 테스트 떡볶이의 원료·HS·seed 값은 바꾸지 않는다.
// 입력은 화면과 같은 변경 함수(review_input.ts의 apply_choice·apply_text)를 차례로 거친다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { fr_comp_finding } from '../src/features/regulations/eu_composite.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions, sfa_meat_fat_finding } from '../src/features/regulations/sfa_meat_fat.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;

type Part = { name: string; animal: '있음' | '없음' | null; status?: string; usable?: boolean };
function fixture(parts: Part[], options: { code?: string; name?: string; storage?: string; hs6?: string } = {}) {
  const { code = 'test-eu-comp', name = '시험 입력', storage = '냉동', hs6 } = options;
  const components = parts.map(({ name: part }) => ({ name: part, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ name: part, animal, status = 'confirmed', usable = true }) => ({
    key: `component.${part}.animal_ingredient`, scope: 'component', component: part,
    field: 'animal_ingredient', value: animal, status, status_label: status, usable, wait_label: null,
  }));
  const product_field = (field: string, value: string) => ({ key: `product.${field}`, scope: 'product', component: null, field,
    value, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(product_field('storage_condition', storage), product_field('finished_country', '태국'));
  fields.push(hs6
    ? { key: 'export.hs6', value: `${hs6.slice(0, 4)}.${hs6.slice(4)}`, raw: hs6, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null }
    : { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: name, components, fields });
}
type A = 'yes' | 'no' | 'unknown' | 'managed';
type Step = [string, A] | [string, string, 'text'];
const run = (list: Step[], start: ReviewInput = empty_input) =>
  list.reduce((input, step) => step[2] === 'text' ? apply_text(input, step[0], step[1]) : apply_choice(input, step[0], step[1] as A), start);
type P = ReturnType<typeof fixture>;
const finding = (product: P, input: ReviewInput) => fr_comp_finding(product, input.answers, input.texts);
const comp_row = (product: P, input: ReviewInput, country: any = fr) =>
  build_checklist(country, product, input.answers, input.texts).flatMap((group) => group.rows).find((row) => row.id === 'eu_comp');
const ids = (product: P, input: ReviewInput, country: 'fr' | 'sg' = 'fr') => review_questions(product, country, input.answers).map((q) => q.id);
const cn = (suffix: string, code: string, basis: string, scope: A): Step[] =>
  // 2026-12-07 2차: 수입 연도 EU CN 조회 답(fr_cn_exists)도 CN 확인 완료 조건이라 함께 답한다.
  [[`fr_cn${suffix}`, scope], [`fr_cn_code${suffix}`, code, 'text'], [`fr_cn_basis${suffix}`, basis, 'text'], [`fr_cn_exists${suffix}`, 'yes']];
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · 통관 대리인 확인 메일(가상, 2026-12-01)';

// 떡(동물성 없음) + 치즈 소스(동물성 있음), 한 제품으로 섞임, HS 미등록
const cheese_sauce = (hs6?: string) => fixture([{ name: '떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }], { name: '치즈 소스 떡볶이', hs6 });
const mixed_base: Step[] = [['fr_processed_1', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes']];
const mixed_all: Step[] = [...mixed_base, ...cn('', '1901 90 99', BASIS, 'yes')];
const tteokbokki_like = () => fixture([
  { name: '조랭이떡', animal: '없음' },
  { name: '대파 참깨 고명', animal: null, status: 'missing', usable: false },
  { name: '사과 고추 소스', animal: '없음' },
], { code: 'demo-tteokbokki', name: '테스트 떡볶이' });
// 떡 + 소스 봉지 + 분말 봉지(구성품별 별도 포장)
const two_pouch = () => fixture([{ name: '떡', animal: '없음' }, { name: '냉장 크림 소스', animal: '있음' }, { name: '상온 치즈 분말', animal: '있음' }], { name: '떡볶이 세트' });
const two_pouch_base: Step[] = [
  ['fr_processed_1', 'yes'], ['fr_processed_2', 'yes'], ['fr_packaging', 'no'],
  ['fr_plant_1', 'yes'], ['fr_character_1', 'yes'], ['fr_temp_1', 'yes'],
  ['fr_plant_2', 'yes'], ['fr_character_2', 'yes'], ['fr_temp_2', 'no'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'],
];

test('회귀 ①: ‘목록에 해당’만 고르면 판정 대기, CN 8자리와 근거를 모두 입력해야 필수 · 입력값 보존 · 봉지별 입력 유지', () => {
  const product = cheese_sauce();
  // 다른 조건 충족 + ‘목록에 해당’만 선택
  let input = run([...mixed_base, ['fr_cn', 'yes']]);
  assert.equal(comp_row(product, input)?.status, '판정 대기');
  assert.match(finding(product, input).units[0].note, /적용 품목 범위\(CN\) 확인 미완료 · CN 8자리·대조 근거 입력 필요/);
  // 코드만 입력 → 여전히 판정 대기(근거 없음)
  input = run([['fr_cn_code', '1901 90 99', 'text']], input);
  assert.equal(comp_row(product, input)?.status, '판정 대기');
  assert.match(finding(product, input).units[0].note, /대조 근거 입력 필요/);
  // 근거까지 입력해도 수입 연도 EU CN 조회 답 전에는 판정 대기(2026-12-07 2차: 형식·유효성·목록 해당을 따로 본다)
  input = run([['fr_cn_basis', BASIS, 'text']], input);
  assert.equal(comp_row(product, input)?.status, '판정 대기');
  assert.match(finding(product, input).units[0].note, /수입 연도 EU CN 조회 입력 필요/);
  // 조회 답까지 → 필수. 입력값을 그대로 보존해 표시한다
  input = run([['fr_cn_exists', 'yes']], input);
  const row = comp_row(product, input)!;
  assert.equal(row.status, '필수');
  assert.equal(row.units![0].cn, `CN 1901 90 99 · 2026년 EU CN 유효(조회 답·앱 목록) · 제20조 목록 해당 · 근거: ${BASIS}`);
  assert.equal(input.texts.fr_cn_code, '1901 90 99');
  assert.match(row.reason, /완제품\(치즈 소스 떡볶이\): 상온 보관 불가 .*\(CN 1901 90 99/);
  assert.match(row.scope_basis!, /HS 6자리 참고값 없음/);
  // 근거를 지우면 이전 대조 결과(범위 선택)가 비워져 판정 대기, 근거를 다시 써도 범위를 다시 골라야 한다
  const erased = run([['fr_cn_basis', '', 'text']], input);
  assert.equal(erased.answers.fr_cn, undefined);
  assert.equal(comp_row(product, erased)?.status, '판정 대기');
  const rewritten = run([['fr_cn_basis', BASIS, 'text']], erased);
  assert.equal(comp_row(product, rewritten)?.status, '판정 대기');
  // 유효한 코드를 다른 코드로 바꾸면 범위 선택이 비워진다
  const recoded = run([['fr_cn_code', '19012000', 'text']], input);
  assert.equal(recoded.answers.fr_cn, undefined);
  assert.equal(comp_row(product, recoded)?.status, '판정 대기');
  // 형식이 틀린 코드(7자리)는 CN 확인 미완료
  const short = run([...mixed_base, ...cn('', '1901909', BASIS, 'yes')]);
  assert.match(finding(product, short).units[0].note, /CN 8자리 형식\(숫자 8자리\)/);
  // HS 6자리가 있어도 참고값일 뿐, CN 입력 없이는 판정 대기
  assert.equal(finding(cheese_sauce('190190'), run([...mixed_base, ['fr_cn', 'yes']])).status, '판정 대기');
  assert.equal(finding(cheese_sauce('190190'), run([...mixed_base, ['fr_cn', 'yes']])).scope_basis, 'HS 6자리 참고값 190190(제품 관리 확인됨)');
  // 별도 포장: 봉지별로 코드·근거를 입력하고, 한 봉지의 코드를 고쳐도 다른 봉지의 입력은 유지
  const set = two_pouch();
  const pouches = run([...two_pouch_base, ...cn('_1', '19012000', BASIS, 'yes'), ...cn('_2', '0901 21 00', '통관 대리인 확인서(가상)', 'unknown')]);
  assert.deepEqual(finding(set, pouches).units.map((u) => u.cn), [
    `CN 1901 20 00 · 2026년 EU CN 유효(조회 답·앱 목록) · 제20조 목록 해당 · 근거: ${BASIS}`,
    'CN 0901 21 00 · 2026년 EU CN 유효(조회 답·앱 목록) · 범위 모름 · 근거: 통관 대리인 확인서(가상)',
  ]);
  const one_edited = run([['fr_cn_code_1', '19019099', 'text']], pouches);
  assert.equal(one_edited.answers.fr_cn_1, undefined);
  assert.deepEqual([one_edited.texts.fr_cn_code_2, one_edited.texts.fr_cn_basis_2, one_edited.answers.fr_cn_2], ['0901 21 00', '통관 대리인 확인서(가상)', 'unknown']);
});

test('회귀 ②: CN 목록 밖(유효한 코드·근거)이면 온도가 상온 가능이든 불가든 원료 요건(853/2004 제6조(4)) 작업이 남고 COMP 자료는 없다 · 선행 0 보존(0406 10 30)', () => {
  const product = cheese_sauce();
  const outside = (temp: A) => run([...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', temp], ...cn('', '0406 10 30', BASIS, 'no')]);
  for (const temp of ['no', 'yes'] as const) {
    const row = comp_row(product, outside(temp))!;
    assert.equal(row.status, '해당 없음', temp);
    assert.equal(row.documents, undefined);
    assert.ok(row.follow_ups!.some((f) => /포함된 가공 동물성 원료가 규정 \(EC\) 853\/2004 제6조\(4\)의 요건을 충족하는지 확인/.test(f.action)), temp);
    assert.ok(!row.follow_ups!.some((f) => /사적 증명서|공식 증명서\(COMP\) 발급/.test(f.action)), temp);
    assert.equal(finding(product, outside(temp)).title, 'CN 목록 밖 · 가공 동물성 원료 요건(853/2004 제6조(4)) 확인');
    assert.equal(row.units![0].cn, `CN 0406 10 30 · 2026년 EU CN 유효(조회 답·앱 목록) · 제20조 목록 밖 · 근거: ${BASIS}`, temp);
    assert.equal(outside(temp).texts.fr_cn_code, '0406 10 30', temp);
    assert.ok(row.follow_ups!.some((t) => /CN 0406 10 30로 제20조 목록 밖임을 확인/.test(t.action)), temp);
  }
  // 근거 없이 ‘목록 밖’만 고르면 확인 미완료: 상온 가능이면 CN 확인을 먼저 하라는 안내, 원료 요건 작업으로 확정하지 않는다
  const unproven = run([...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'no'], ['fr_cn', 'no']]);
  const f = finding(product, unproven);
  assert.ok(f.follow_ups.some((t) => /EU CN 8자리를 확정해 수입 연도 EU CN\(TARIC·RITA\)에 있는 코드인지 조회하고, 위임규정 \(EU\) 2022\/2292 제20조 CN 목록과 대조.*목록에 해당하면 상온 복합식품의 증명서 종류/.test(t.action)));
  assert.ok(!f.follow_ups.some((t) => /제20조 목록 밖임을 확인했습니다/.test(t.action)));
});

test('회귀 ③: 품질 목적 온도 관리의 최저온도 +4°C·0°C·-1°C·미확인, 답 수정 시 이전 상온 예외가 남지 않음', () => {
  const product = cheese_sauce();
  const managed = (min?: string) => run([
    ...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'managed'],
    ...(min === undefined ? [] : [['fr_min_temp', min, 'text'] as Step]),
    ...cn('', '19019099', BASIS, 'yes'),
  ]);
  // +4°C, 정확히 0°C → 상온 제품 경로. CN 목록 해당이라 육제품·초유 포함 여부를 물어 증명서 종류를 정한다(2026-12-07 변경:
  // 예전에는 ‘증명서 유형 별도 확인’에서 멈췄다). 답 전에는 판정 대기, 육제품 없음·첨가물만 아님이면 사적증명서 필수.
  for (const min of ['+4', '4°C', '0']) {
    const f = finding(product, managed(min));
    assert.equal(f.status, '판정 대기', min);
    assert.equal(f.units[0].check, 'certificate_type', min);
    assert.match(f.units[0].note, /품질·기술 목적 온도 관리 · 최저 \d+°C\(0°C 이상\)/);
    assert.deepEqual(f.needs, ['fr_meat'], min);
    assert.ok(f.follow_ups.some((t) => /육제품\(정제 동물성 지방 포함\)·초유 제품이 있는지/.test(t.action)));
    const private_only = finding(product, run([['fr_meat', 'no'], ['fr_minor', 'no']], managed(min)));
    assert.equal(private_only.status, '필수', min);
    assert.equal(private_only.units[0].certificate, '사적증명서', min);
  }
  // -1°C, 미확인 → 예외만으로 확정하지 않음(필수도 해당 없음도 아님), 무엇을 확인할지 표시
  const below = finding(product, managed('-1'));
  assert.equal(below.status, '판정 대기');
  assert.match(below.units[0].note, /최저 -1°C\(영하\) · Q&A 1.11 예외 적용 불가/);
  assert.ok(below.follow_ups.some((t) => /0°C 미만.*영하로 관리하는 이유/.test(t.action)));
  for (const missing of [undefined, '']) {
    const f = finding(product, managed(missing));
    assert.equal(f.status, '판정 대기');
    assert.match(f.units[0].note, /최저 운송·보관 온도 미확인/);
    assert.ok(f.follow_ups.some((t) => /실제 최저 운송·보관 온도\(°C\)를 확인해 입력/.test(t.action)));
  }
  // 0°C에서 -1°C·미확인으로 수정 → 이전 상온 예외(증명서 유형 확인)가 남지 않고 온도 확인으로 바뀐다
  const zero = managed('0');
  assert.equal(finding(product, zero).units[0].check, 'certificate_type');
  for (const min of ['-1', '']) {
    const edited = finding(product, run([['fr_min_temp', min, 'text']], zero));
    assert.equal(edited.status, '판정 대기', min);
    assert.equal(edited.units[0].check, undefined, min);
    assert.match(edited.units[0].note, /영하|최저 운송·보관 온도 미확인/, min);
  }
  // 온도 선택을 바꾸면 최저온도 입력도 비워져, 다시 ‘품질 목적’으로 돌아와도 이전 0°C가 되살아나지 않음
  const toggled = run([['fr_temp', 'yes'], ['fr_temp', 'managed']], zero);
  assert.equal(toggled.texts.fr_min_temp, undefined);
  assert.equal(finding(product, toggled).status, '판정 대기');
  // 일반 상온·비상온 제품에는 최저온도 입력이 보이지 않는다(‘품질 목적’ 선택 때만)
  const temp_q = review_questions(product, 'fr', run(mixed_base).answers).find((q) => q.id === 'fr_temp')!;
  assert.deepEqual(temp_q.inputs?.map((i) => [i.id, i.when]), [['fr_min_temp', ['managed']]]);
  // 별도 포장이면 그 봉지에만 반영: 분말 봉지만 품질 목적 0°C, 소스 봉지는 그대로 필수
  const set = two_pouch();
  const pouches = run([...two_pouch_base.filter(([id]) => id !== 'fr_temp_2'), ['fr_temp_2', 'managed'], ['fr_min_temp_2', '0', 'text'],
    ...cn('_1', '19012000', BASIS, 'yes'), ...cn('_2', '19019099', BASIS, 'yes')]);
  const f = finding(set, pouches);
  assert.equal(f.status, '필수');
  // 분말 봉지(상온 제품 경로 · CN 목록 해당)는 판정 대기 · 증명서 유형 별도 확인(2026-12-03 변경)
  assert.deepEqual(f.units.map((u) => [u.status, u.check]), [['필수', undefined], ['판정 대기', 'certificate_type']]);
  const pouch_below = run([['fr_min_temp_2', '-1', 'text']], pouches);
  assert.deepEqual(finding(set, pouch_below).units.map((u) => [u.status, u.check]), [['필수', undefined], ['판정 대기', undefined]]);
  assert.equal(pouch_below.answers.fr_temp_1, 'yes');
});

test('리뷰(이전) ②: 식물성 동반만으로 복합식품을 확정하지 않는다 — 허브 치즈와 별도 봉지 즉석면', () => {
  const herb_cheese = fixture([{ name: '허브 치즈', animal: '있음' }], { name: '허브 치즈' });
  const base: Step[] = [['fr_processed_0', 'yes'], ['fr_plant', 'yes']];
  // 운송 경로 질문(fr_eu_purpose)은 모든 프랑스 제품에 묻고, 2026-12-07 2차부터 경로에 따라 달라지는 단위 질문보다 먼저 묻는다(예전 기대값: 마지막)
  assert.deepEqual(ids(herb_cheese, run(base)), ['fr_processed_0', 'fr_eu_purpose', 'fr_plant', 'fr_character']);
  assert.equal(finding(herb_cheese, run(base)).status, '판정 대기');
  const dairy = run([['fr_character', 'no']], run(base));
  assert.ok(!ids(herb_cheese, dairy).some((id) => /fr_temp|fr_cn|fr_meat|fr_first_entry|fr_clearance/.test(id)));
  assert.equal(finding(herb_cheese, dairy).title, '복합식품 아님 · 동물성 제품 요건 별도 확인');
  const composite = run([['fr_character', 'yes'], ['fr_temp', 'yes'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'], ...cn('', '19019099', BASIS, 'yes')], run(base));
  assert.equal(finding(herb_cheese, composite).status, '필수');
  const noodle = fixture([{ name: '면', animal: '없음' }, { name: '건조 허브', animal: '없음' }, { name: '치즈 분말 파우치', animal: '있음' }], { name: '즉석면' });
  const nf = finding(noodle, run([['fr_processed_2', 'yes'], ['fr_packaging', 'no'], ['fr_plant_2', 'no']]));
  assert.equal(nf.status, '해당 없음');
  assert.equal(nf.documents.length, 0);
});

test('리뷰(이전) ③: 냉장·상온 두 봉지는 각자의 판정을 유지하고 한쪽 답 수정이 다른 쪽에 번지지 않는다', () => {
  const set = two_pouch();
  const input = run([...two_pouch_base, ...cn('_1', '19012000', BASIS, 'yes')]);
  const f = finding(set, input);
  assert.equal(f.status, '필수');
  assert.deepEqual(f.composite, ['냉장 크림 소스 봉지']);
  // 상온 봉지는 CN을 입력하지 않아 ‘해당 없음’이 아니라 판정 대기 · CN 확인 먼저(2026-12-03 변경)
  assert.deepEqual(f.units.map((u) => [u.name, u.status, u.check]), [['냉장 크림 소스 봉지', '필수', undefined], ['상온 치즈 분말 봉지', '판정 대기', 'cn_first']]);
  assert.match(f.documents[0].name, /· 냉장 크림 소스 봉지$/);
  const powder = run([['fr_temp_2', 'unknown']], input);
  assert.deepEqual(finding(set, powder).units.map((u) => u.status), ['필수', '판정 대기']);
  const sauce = run([['fr_cn_code_1', '19019099', 'text']], input);
  assert.deepEqual(finding(set, sauce).units.map((u) => u.status), ['판정 대기', '판정 대기']);
  assert.equal(sauce.answers.fr_temp_2, 'no');
  assert.deepEqual(ids(cheese_sauce(), run(mixed_all)).filter((id) => id.startsWith('fr_temp')), ['fr_temp']);
});

test('② 테스트 떡볶이 형태: 기존 제품값을 쓰고, 부족한 정보와 이유를 표시', () => {
  const product = tteokbokki_like();
  assert.deepEqual(ids(product, empty_input), ['animal_1', 'fr_eu_purpose']);
  const f = finding(product, empty_input);
  assert.equal(f.status, '판정 대기');
  assert.match(f.reason, /적용 품목 범위\(CN\)/);
  const none = finding(product, run([['animal_1', 'no']]));
  assert.equal(none.status, '해당 없음');
  const rows = build_checklist(fr, product, run([['animal_1', 'no']]).answers).flatMap((group) => group.rows);
  assert.equal(rows.find((row) => row.id === 'inspection')?.status, '판정 대기');
  assert.doesNotMatch(JSON.stringify(rows), /모든 위생서류 불필요|위생서류가 필요 없/);
});

test('④ 필수 판정 후 근거가 된 원료·포장 답을 바꾸면 의존 판정이 초기화된다', () => {
  const product = cheese_sauce();
  const done = run(mixed_all);
  assert.equal(comp_row(product, done)?.status, '필수');
  const ingredient = run([['fr_processed_1', 'no'], ['fr_processed_1', 'yes']], done);
  assert.equal(ingredient.answers.fr_character, undefined);
  assert.equal(comp_row(product, ingredient)?.status, '판정 대기');
  const packaging = run([['fr_packaging', 'no'], ['fr_packaging', 'yes']], done);
  assert.equal(packaging.answers.fr_plant, undefined);
  assert.equal(comp_row(product, packaging)?.status, '판정 대기');
  assert.equal(finding(product, run([['fr_temp', 'unknown']], done)).status, '판정 대기');
  assert.equal(apply_choice(done, 'fr_packaging', 'yes'), done);
  assert.equal(apply_text(done, 'fr_cn_basis', BASIS), done);
});

// 2026-12-07 변경: 예전 테스트는 fr_eu_entry ‘아니에요’(경유·다른 회원국 최초 입국)를 ‘해당 없음’으로 기대했다.
// 그 답은 네덜란드 최초 입국·프랑스 판매(같은 COMP 필수)와 경유(TRANSIT-COMP)를 구별하지 못해 필요한 증명서를 빠뜨렸다.
// 경로별 기대값은 tests/regulations_fr_route_test.mts에서 본다. 여기서는 경유만으로 이 규칙이 비지 않음을 확인한다.
test('경유(제3국행)여도 비상온 복합식품은 ‘해당 없음’이 아니라 TRANSIT-COMP 필수', () => {
  // 2026-12-07 2차: 육상 경유로 답해야 TRANSIT-COMP로 확정한다(환적·미정은 판정 대기, tests/regulations_fr_route_test.mts ③)
  const f = finding(cheese_sauce(), run([['fr_eu_purpose', 'no'], ['fr_transit_mode', 'yes']], run(mixed_all)));
  assert.equal(f.status, '필수');
  assert.equal(f.units[0].certificate, 'TRANSIT-COMP');
});

test('⑤ 프랑스 → 싱가포르 전환: 프랑스 전용 질문·서류가 사라지고 SFA 흐름이 동작한다', () => {
  const product = tteokbokki_like();
  const fr_done = run([['animal_1', 'yes'], ['fr_processed_1', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'], ...cn('', '19019099', BASIS, 'yes')]);
  assert.equal(comp_row(product, fr_done)?.status, '필수');
  const sg_ids = ids(product, fr_done, 'sg');
  assert.deepEqual(sg_ids, ['animal_1', 'sg_meat_fat_1', 'sg_egg_1']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
  assert.ok(!build_checklist(sg, product, fr_done.answers, fr_done.texts).flatMap((g) => g.rows).some((row) => row.id === 'eu_comp'));
  const sg_done = run([['sg_meat_fat_1', 'yes'], ['sg_small_amount', 'yes']], fr_done);
  assert.equal(sfa_meat_fat_finding(product, sg_done.answers).status, '필수');
  assert.equal(comp_row(product, sg_done)?.status, '필수');
  assert.equal(sg_done.texts.fr_cn_code, '19019099');
});

// 2026-12-03: 상온 보관 가능 복합식품이 ‘준비할 증명서 없음’으로 보이지 않게 한다.
// 2026-12-07 변경: 예전에는 CN 목록 해당 상온 단위를 ‘증명서 유형 별도 확인’에서 멈췄다. 이제 육제품·초유 포함 여부(fr_meat)를 물어
// 2022/2292 제21·22조대로 COMP 또는 사적증명서를 정하고, 그 사실이 없을 때만 판정 대기로 둔다.
test('상온 복합식품: CN 목록 해당 → 육제품 여부 답 전 판정 대기, 육제품 있으면 COMP·없으면 사적증명서 · CN 미확인 → CN 먼저 · 목록 밖 → 원료 요건', async () => {
  const { row_matches } = await import('../src/features/regulations/checklist.ts');
  const product = cheese_sauce();
  const shelf = (extra: Step[]) => run([...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'no'], ...extra]);
  const inside = shelf(cn('', '1901 90 99', BASIS, 'yes'));
  const row = comp_row(product, inside)!;
  assert.equal(row.status, '판정 대기');
  assert.equal(finding(product, inside).title, '상온 보관 가능 · 제20조 CN 목록 해당 · 증명서 유형 별도 확인');
  assert.equal(row.units![0].check, 'certificate_type');
  assert.match(row.units![0].note, /상온 보관 가능 · 육제품·초유 제품 포함 여부 확인 필요/);
  assert.deepEqual(row.needs, ['fr_meat']);
  assert.equal(row.documents, undefined);
  assert.equal(row.approval, undefined);
  assert.equal(row_matches(row, '판정 대기'), true);
  assert.equal(row_matches(row, '해당 없음'), false);
  assert.doesNotMatch(`${row.reason} ${row.units![0].note}`, /필요 없|불필요|해당 없음/);
  // 육제품 있음 → COMP·BCP 검사(면제 없음)
  const meat = comp_row(product, run([['fr_meat', 'yes']], inside))!;
  assert.equal(meat.status, '필수');
  assert.equal(meat.units![0].certificate, 'COMP');
// 2026-12-07 3차: 국경검사 필수(COMP) 단위가 있는 EU 판매는 화물 책임 사업자의 TRACES 사전통지·CHED-P 서류(comp_chedp_<입국지>)가 붙는다.
  assert.deepEqual(meat.documents!.map((d) => d.id), ['comp_certificate', 'comp_origin', 'comp_residue', 'comp_bcp_fr', 'comp_chedp_fr']);
  assert.match(meat.units![0].bcp!, /프랑스 입국 BCP 검사 필요\(면제 없음\)/);
  // 육제품 없음 → 첨가물·비타민 D3만인지 묻고, 아니면 사적증명서(수입 식품사업자 서명), COMP 서류는 없다
  assert.ok(ids(product, run([['fr_meat', 'no']], inside)).includes('fr_minor'));
  const dairy = comp_row(product, run([['fr_meat', 'no'], ['fr_minor', 'no']], inside))!;
  assert.equal(dairy.status, '필수');
  assert.deepEqual(dairy.documents!.map((d) => d.id), ['private_attestation', 'comp_origin', 'comp_residue', 'comp_bcp_fr']);
  assert.match(dairy.documents![0].owner, /EU에 설립된 수입 식품사업자 대표 서명/);
  assert.match(dairy.approval!, /^사적증명서/);
  assert.match(dairy.units![0].bcp!, /2021\/630 면제 목록 해당 시에만 목적지 검사/);
  // CN 목록 해당 + 미확인 상태(코드·근거 없음): 코드와 대조 근거 확인을 먼저 안내하고 육제품은 아직 묻지 않는다
  const unproven = finding(product, shelf([['fr_cn', 'yes']]));
  assert.equal(unproven.status, '판정 대기');
  assert.equal(unproven.units[0].check, 'cn_first');
  assert.match(unproven.units[0].note, /적용 품목 범위\(CN\) 확인 미완료 · CN 8자리·대조 근거 입력 필요/);
  assert.ok(!unproven.needs.includes('fr_meat'));
  assert.doesNotMatch(unproven.title, /증명서 유형/);
  // 유효한 근거로 CN 목록 밖: 원료 요건 안내와 별도 행 유지
  const out_input = shelf(cn('', '0406 10 30', BASIS, 'no'));
  const outside = comp_row(product, out_input)!;
  assert.equal(outside.status, '해당 없음');
  assert.ok(outside.follow_ups!.some((t) => /853\/2004 제6조\(4\)의 요건을 충족하는지 확인/.test(t.action)));
  assert.ok(!outside.units!.some((u) => u.check));
  const ppao = build_checklist(fr, product, out_input.answers, out_input.texts).flatMap((g) => g.rows).find((r) => r.id === 'eu_ppao');
  assert.equal(ppao?.status, '필수');
});

test('한 제품 안의 비상온 봉지 COMP 필수 + 상온 봉지 증명서 유형 별도 확인 → 육제품 없음이면 두 증명서가 각자의 봉지에', async () => {
  const { row_matches } = await import('../src/features/regulations/checklist.ts');
  const set = two_pouch();
  const input = run([...two_pouch_base, ...cn('_1', '19012000', BASIS, 'yes'), ...cn('_2', '19019099', BASIS, 'yes')]);
  const row = comp_row(set, input)!;
  assert.equal(row.status, '필수');
  assert.deepEqual(row.units!.map((u) => [u.name, u.status, u.check]), [
    ['냉장 크림 소스 봉지', '필수', undefined], ['상온 치즈 분말 봉지', '판정 대기', 'certificate_type']]);
  assert.equal(finding(set, input).title, 'EU 공식 증명서(COMP) 준비');
  assert.match(row.documents![0].name, /· 냉장 크림 소스 봉지$/);
  assert.ok(row.follow_ups!.some((t) => /^상온 치즈 분말 봉지의 가공 동물성 원료에 육제품/.test(t.action)));
  assert.equal(row_matches(row, '필수'), true);
  assert.equal(row_matches(row, '판정 대기'), true);
  assert.equal(row_matches(row, '해당 없음'), false);
  const both = comp_row(set, run([['fr_meat_2', 'no'], ['fr_minor_2', 'no']], input))!;
  assert.equal(finding(set, run([['fr_meat_2', 'no'], ['fr_minor_2', 'no']], input)).title, 'EU 공식 증명서(COMP) 준비 · 사적증명서(부속서 V) 준비');
// 2026-12-07 3차: 국경검사 필수(COMP) 단위가 있는 EU 판매는 화물 책임 사업자의 TRACES 사전통지·CHED-P 서류(comp_chedp_<입국지>)가 붙는다.
  assert.deepEqual(both.documents!.map((d) => d.id), ['comp_certificate', 'private_attestation', 'comp_origin', 'comp_residue', 'comp_bcp_fr', 'comp_chedp_fr']);
  assert.match(both.documents![0].name, /· 냉장 크림 소스 봉지$/);
  assert.match(both.documents![1].name, /· 상온 치즈 분말 봉지$/);
  assert.equal(both.timing, '선적 전 발급 · 선적 전 작성(배치마다)');
});

// 2026-12-03 보완: COMP 행의 ‘답이 필요한 질문’은 판정에 실제로 부족한 입력만, 담당자·준비 시점은 판정에 맞춘다.
const comp_needs = async (product: P, input: ReviewInput) => {
  const { row_waiting_questions } = await import('../src/features/regulations/checklist.ts');
  const questions = review_questions(product, 'fr', input.answers);
  const row = comp_row(product, input)!;
  return { row, unanswered: questions.filter((q) => !input.answers[q.id]).map((q) => q.id),
    targets: row_waiting_questions(row, questions.filter((q) => !input.answers[q.id]), questions).map((need) => need.target) };
};
const no_issue = (row: any) => !/관할 당국/.test(row.owner) && !row.follow_ups.some((t: any) => /관할 당국에 EU 공식 증명서\(COMP\) 발급/.test(t.action));

test('부족한 입력 ①: CN 목록 밖(유효한 코드·근거) 단일 제품 → 해당 없음, 온도·EU 입국은 COMP 행의 필요한 질문이 아님, 원료 요건 업무 유지', async () => {
  const product = cheese_sauce();
  // 경로 미정이면 경유(TRANSIT-COMP는 CN과 무관)일 수 있어 판정 대기 · EU 판매·경유를 묻는다(2026-12-07)
  const open = run([['fr_processed_1', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ...cn('', '0406 10 30', BASIS, 'no')]);
  const open_row = (await comp_needs(product, open)).row;
  assert.equal(open_row.status, '판정 대기');
  assert.deepEqual(open_row.needs, ['fr_temp', 'fr_eu_purpose']); // 경유라면 온도에 따라 TRANSIT-COMP가 갈린다
  const input = run([['fr_eu_purpose', 'yes']], open);
  const { row, unanswered, targets } = await comp_needs(product, input);
  assert.equal(row.status, '해당 없음');
  assert.ok(unanswered.includes('fr_temp') && unanswered.includes('fr_first_entry')); // 질문 목록에는 남아 있지만
  assert.deepEqual(row.needs, []);
  assert.deepEqual(targets, []); // COMP 행은 묻지 않는다
  assert.ok(row.follow_ups!.some((t) => /CN 0406 10 30로 제20조 목록 밖임을 확인.*853\/2004 제6조\(4\)의 요건을 충족하는지 확인/.test(t.action)));
  assert.ok(no_issue(row));
});

test('부족한 입력 ②: CN 목록 해당 + 유효한 8자리, 대조 근거 비어 있음 → 판정 대기, 그 제품·봉지의 근거 입력란으로 이동', async () => {
  const product = cheese_sauce();
  const input = run([...mixed_base, ['fr_cn', 'yes'], ['fr_cn_code', '1901 90 99', 'text'], ['fr_cn_exists', 'yes']]);
  const { row, targets } = await comp_needs(product, input);
  assert.equal(row.status, '판정 대기');
  assert.deepEqual(row.needs, ['fr_cn_basis']);
  assert.deepEqual(targets, ['input_fr_cn_basis']);
  assert.equal(row.timing, '선적 전 CN 코드·근거 확인');
  assert.ok(no_issue(row));
  // 별도 포장: 근거가 빈 봉지(분말)의 입력란만
  const set = two_pouch();
  const pouches = run([...two_pouch_base.filter(([id]) => id !== 'fr_temp_2'), ['fr_temp_2', 'yes'], ...cn('_1', '19012000', BASIS, 'yes'), ['fr_cn_2', 'yes'], ['fr_cn_code_2', '19019099', 'text'], ['fr_cn_exists_2', 'yes']]);
  const pouch = await comp_needs(set, pouches);
  assert.equal(pouch.row.status, '필수'); // 소스 봉지는 필수 확정
  assert.deepEqual(pouch.targets, ['input_fr_cn_basis_2']);
  assert.match(pouch.row.units![1].note, /대조 근거 입력 필요/);
  // 근거를 넣으면 부족한 입력이 사라지고 두 봉지 모두 필수
  const filled = await comp_needs(set, run([['fr_cn_basis_2', BASIS, 'text']], pouches));
  assert.deepEqual(filled.targets, []);
  assert.deepEqual(filled.row.units!.map((u) => u.status), ['필수', '필수']);
});

test('부족한 입력 ③: 품질 목적 냉장 + 최저온도 비어 있음 → 판정 대기, 온도 입력란으로 이동, 0°C 입력 시 기존 온도 판정대로 갱신', async () => {
  const product = cheese_sauce();
  const input = run([...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'managed'], ...cn('', '19019099', BASIS, 'yes')]);
  const { row, targets } = await comp_needs(product, input);
  assert.equal(row.status, '판정 대기');
  assert.deepEqual(targets, ['input_fr_min_temp']);
  assert.match(row.units![0].note, /최저 운송·보관 온도 미확인/);
  // 형식 오류도 부족한 입력, 영하는 입력은 있으므로 이동 대상이 아님(판단 문제)
  assert.deepEqual((await comp_needs(product, run([['fr_min_temp', '영상', 'text']], input))).targets, ['input_fr_min_temp']);
  assert.deepEqual((await comp_needs(product, run([['fr_min_temp', '-1', 'text']], input))).targets, []);
  // 0°C → 상온 제품 경로(Q&A 1.11) · CN 목록 해당 → 증명서 유형 별도 확인
  const zero = await comp_needs(product, run([['fr_min_temp', '0', 'text']], input));
  assert.equal(zero.row.status, '판정 대기');
  assert.equal(zero.row.units![0].check, 'certificate_type');
  assert.deepEqual(zero.targets, ['q_fr_meat']); // 2026-12-07: 상온 경로면 증명서 종류를 정할 육제품 여부를 묻는다
  assert.equal(zero.row.timing, '선적 전 증명서 유형 확인');
});

test('담당자·준비 시점: 상온 증명서 유형 미정 / CN 미확인 / 혼합(비상온 필수 + 상온 별도 확인), 관할 당국 발급은 필수 단위에만', () => {
  const product = cheese_sauce();
  const shelf = (extra: Step[]) => run([...mixed_base.filter(([id]) => id !== 'fr_temp'), ['fr_temp', 'no'], ...extra]);
  const cert = comp_row(product, shelf(cn('', '19019099', BASIS, 'yes')))!;
  assert.equal(cert.timing, '선적 전 증명서 유형 확인');
  assert.equal(cert.owner, '원료 공급처·제조사'); // 2026-12-07: 증명서 종류를 정할 사실(육제품 여부)을 원료 명세서로 확인
  assert.ok(no_issue(cert));
  const cn_missing = comp_row(product, shelf([['fr_cn', 'yes']]))!;
  assert.equal(cn_missing.timing, '선적 전 CN 코드·근거 확인');
  assert.equal(cn_missing.owner, '현지 수입자·통관 대리인');
  assert.ok(no_issue(cn_missing));
  // 비상온 단일 제품 필수: 기존 발급 안내
  const required = comp_row(product, run(mixed_all))!;
  assert.equal(required.timing, '선적 전 발급');
  assert.equal(required.owner, '수출자·생산국 관할 당국·화물 책임 사업자(현지 수입자·통관 대리인)');
  // 혼합: 소스 봉지 필수(발급) + 분말 봉지 증명서 유형 확인 → 두 업무 모두
  const set = two_pouch();
  const mixed = comp_row(set, run([...two_pouch_base, ...cn('_1', '19012000', BASIS, 'yes'), ...cn('_2', '19019099', BASIS, 'yes')]))!;
  assert.equal(mixed.status, '필수');
  assert.equal(mixed.timing, '선적 전 발급 · 선적 전 증명서 유형 확인');
  const actions = mixed.follow_ups!.map((t) => t.action);
  const issue = actions.filter((a) => /관할 당국에 EU 공식 증명서\(COMP\) 발급/.test(a));
  assert.equal(issue.length, 1);
  assert.match(issue[0], /^냉장 크림 소스 봉지에 대해 생산국 관할 당국에/);
  assert.doesNotMatch(issue[0], /상온 치즈 분말/);
  assert.ok(actions.some((a) => /^상온 치즈 분말 봉지의 가공 동물성 원료에 육제품/.test(a)));
  // 판정 대기·해당 없음에는 관할 당국 발급 지시가 없다
  for (const row of [cert, cn_missing]) assert.equal(row.approval, undefined);
});
