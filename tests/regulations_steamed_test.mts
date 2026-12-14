// 제품 관리 ‘공장 증숙 여부’(구성품 steamed) 연결 시험. 모든 값은 가상 입력이며 실제 제품 데이터·seed와 무관하다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_steamed_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { classification, product_questions, read_product, steam_answer, steam_label, type Answers } from '../src/features/regulations/screening.ts';
import { apply_answer, review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { fr_comp_finding } from '../src/features/regulations/eu_composite.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
const hs_190190 = { value: '1901.90', status: 'confirmed', status_label: '확인됨', usable: true, raw: '190190' };

// origin/feature/products share.ts 형식: key `component.<이름>.steamed`, value 예/아니오/해당 없음, raw는 값 그대로
type Steam = { value: string | null; status: string; usable?: boolean; wait_label?: string | null; wait_reason?: string | null };
const status_label: Record<string, string> = { confirmed: '확인됨', not_applicable: '해당 없음', needs_check: '확인 필요', missing: '미확인', on_hold: '보류' };
const steam_field = (component: string, steam: Steam) => ({
  key: `component.${component}.steamed`, scope: 'component', component, field: 'steamed', label: '공장 증숙 여부',
  value: steam.value, raw: steam.status === 'not_applicable' ? null : steam.value, status: steam.status, status_label: status_label[steam.status],
  usable: steam.usable ?? (steam.status === 'confirmed' || steam.status === 'not_applicable'), wait_reason: steam.wait_reason ?? null, wait_label: steam.wait_label ?? null,
});
// parts: components[] 순서. steams: fields에 넣는 증숙 칸(이 순서대로). extra: 그 밖의 칸
function make(parts: { name: string; animal: string }[], steams: [string, Steam][], opt: { code?: string; hs?: Record<string, unknown>; extra?: any[] } = {}) {
  const fields: any[] = parts.map(({ name, animal }) => ({
    key: `component.${name}.animal_ingredient`, scope: 'component', component: name, field: 'animal_ingredient',
    value: animal, raw: animal, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
  }));
  for (const [component, steam] of steams) fields.push(steam_field(component, steam));
  fields.push(...(opt.extra ?? []));
  fields.push({ key: 'export.hs6', scope: 'export', field: 'hs6', wait_label: null, ...(opt.hs ?? hs_190190) });
  return read_product({
    code: opt.code ?? 'demo-tteokbokki', name_ko: '가상 증숙 시험 제품', fields,
    components: parts.map(({ name }) => ({ name, amount: 100, unit: 'g', quantity: 1 })),
  });
}
const default_parts = [{ name: '조랭이떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }];
function product(steam: Steam | 'absent', opt: { code?: string; hs?: Record<string, unknown> } = {}) {
  return make(default_parts, steam === 'absent' ? [] : [['조랭이떡', steam]], opt);
}

const yes = product({ value: '예', status: 'confirmed' });
const no = product({ value: '아니오', status: 'confirmed' });
const na = product({ value: '해당 없음', status: 'not_applicable' });
const pending = {
  needs_check: product({ value: '예', status: 'needs_check', usable: false }),
  missing: product({ value: null, status: 'missing' }),
  on_hold: product({ value: null, status: 'on_hold', wait_label: '제조사에 확인 중' }),
  absent: product('absent'),
};
const qids = (p: ReturnType<typeof product>, country: 'sg' | 'fr', answers: Answers = {}) => review_questions(p, country, answers).map((q) => q.id);
const rows = (p: ReturnType<typeof product>, country: typeof sg | typeof fr, answers: Answers = {}) =>
  build_checklist(country, p, answers).flatMap((g) => g.rows).map((r) => [r.id, r.status, r.documents?.length ?? 0]);

test('동명 떡을 역순으로 보내도 미확인 떡의 ID별 질문과 후보가 유지된다', () => {
  const first = { id: 'a', name: '조랭이떡', amount: 100, unit: 'g' as const, quantity: 1 };
  const second = { ...first, id: 'b', amount: 150 };
  const read = (components: (typeof first)[], both_pending = false) => read_product({
    code: 'demo-tteokbokki', name_ko: '가상 증숙 시험',
    components,
    fields: [
      { key: 'export.hs6', scope: 'export', field: 'hs6', ...hs_190190 },
      { ...steam_field(first.name, { value: '예', status: both_pending ? 'needs_check' : 'confirmed' }), component_id: 'a' },
      { ...steam_field(second.name, { value: '예', status: 'needs_check' }), component_id: 'b' },
    ] as Parameters<typeof read_product>[0]['fields'],
  });
  for (const components of [[first, second], [second, first]]) {
    const p = read(components);
    const questions = product_questions(p).filter(({ id }) => id.startsWith('steam_'));
    assert.deepEqual(questions.map(({ id }) => id), ['steam_b']);
    // 번호는 제품 화면 순서(보낸 순서)를 따른다. 질문 ID는 구성품 ID라 순서가 바뀌어도 그대로다 (12/4)
    assert.match(questions[0].title, new RegExp(`${components.indexOf(second) + 1}번 \\(150 g`));
    assert.match(classification(p, steam_answer(p, {})).title, /후보 2개/);
    assert.equal(steam_answer(p, { steam_b: 'yes' }), 'yes');
    assert.equal(steam_answer(p, { steam_b: 'no' }), undefined);
    const both = product_questions(read(components, true)).filter(({ id }) => id.startsWith('steam_'));
    assert.equal(new Set(both.map(({ title }) => title)).size, 2);
    const answers = { animal_a: 'no', animal_b: 'yes', sg_meat_fat_b: 'yes', fr_processed_b: 'yes', fr_plant_b: 'yes' } as const;
    assert.deepEqual(p.parts.filter((part) => answers[part.question_id as keyof typeof answers] === 'yes').map(({ id }) => id), ['b']);
    assert.ok(review_questions(p, 'sg', answers).some(({ id }) => id === 'sg_meat_fat_b'));
    assert.ok(review_questions(p, 'fr', answers).some(({ id }) => id === 'fr_processed_b'));
    const updated = apply_answer(answers, 'animal_b', 'no');
    assert.equal(updated.animal_a, 'no');
    assert.equal(updated.sg_meat_fat_b, undefined);
    assert.equal(updated.fr_processed_b, undefined);
    assert.equal(updated.fr_plant_b, undefined);
  }
});

test('확인된 예: 증숙 질문을 생략하고 가공 상태 후보·체크리스트에 같은 확인값을 쓴다', () => {
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(yes, country).includes('steam'), country);
  assert.equal(yes.steam_part?.steamed.kind, 'confirmed');
  // 이전 검토 답이 남아 있어도 제품 관리 확인값이 우선한다
  assert.equal(steam_answer(yes, { steam: 'no' }), 'yes');
  const code = classification(yes, steam_answer(yes, { steam: 'no' }));
  assert.equal(code.title, '시연 후보 1개 · 증숙한 떡 (제품 관리 확인값)');
  assert.match(code.reason, /제품 관리의 조랭이떡 ‘공장 증숙 여부’ 확인값\(예\(증숙함\) · 확인됨\)/);
  assert.equal(code.follow_up, undefined);
});

test('확인된 아니오: 증숙 질문을 생략하고 ‘증숙하지 않은 떡’ 후보만 남긴다', () => {
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(no, country).includes('steam'), country);
  assert.equal(steam_answer(no, { steam: 'yes' }), 'no');
  assert.equal(classification(no, steam_answer(no, {})).title, '시연 후보 1개 · 증숙하지 않은 떡 (제품 관리 확인값)');
});

test('해당 없음: 질문을 생략하지만 ‘증숙하지 않음’으로 해석하지 않는다', () => {
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(na, country).includes('steam'), country);
  assert.equal(steam_answer(na, {}), undefined);
  assert.equal(steam_answer(na, { steam: 'no' }), undefined);
  const code = classification(na, steam_answer(na, { steam: 'no' }));
  assert.equal(code.title, '시연 후보 2개 · 제품 관리 증숙 여부 ‘해당 없음’');
  assert.doesNotMatch(code.title, /증숙하지 않은 떡/);
  assert.match(code.reason, /미증숙이나 떡이 아닌 구성품으로 해석하지 않음/);
  assert.match(code.follow_up!.action, /‘해당 없음’인 이유를 확인/);
  assert.doesNotMatch(steam_label(na.steam_part!.steamed), /떡이 아닌 구성품으로 기록/);
});

test('확인 필요·미확인·보류·필드 누락: 기존 흐름(가공 상태 후보)에서만 증숙 질문이 남고 답으로 후보를 줄인다', () => {
  for (const [kind, p] of Object.entries(pending)) {
    for (const country of ['sg', 'fr'] as const) assert.equal(qids(p, country)[0], 'steam', `${kind} ${country}`);
    // 확인 필요인 ‘예’를 확인값으로 쓰지 않는다
    assert.equal(steam_answer(p, {}), undefined, kind);
    assert.equal(classification(p, steam_answer(p, {})).title, '시연 후보 2개 · 증숙 여부 확인 필요', kind);
    assert.equal(classification(p, steam_answer(p, { steam: 'yes' })).title, '시연 후보 1개 · 증숙한 떡', kind);
  }
  const help = (p: ReturnType<typeof product>) => review_questions(p, 'sg', {}).find((q) => q.id === 'steam')!.help;
  assert.match(help(pending.needs_check), /제품 관리 기록은 ‘예 · 확인 필요’/);
  assert.match(help(pending.on_hold), /제품 관리 기록은 ‘보류 · 제조사에 확인 중’/);
  assert.match(help(pending.absent), /제품 관리 기록은 ‘제품 관리 응답에 없음’/);
  // 기존 흐름에서 증숙 여부가 필요 없는 제품(시연 후보 아님)은 확인값이 없어도 묻지 않는다
  for (const opt of [{ code: 'another-product' }, { hs: { value: null, status: 'missing', status_label: '미확인', usable: false, raw: null } }]) {
    const other = product({ value: null, status: 'missing' }, opt);
    assert.equal(other.steam_part, null);
    assert.ok(!qids(other, 'sg').includes('steam'));
    assert.ok(!qids(other, 'fr').includes('steam'));
  }
});

test('증숙 값은 가공 상태 확인에만 쓰인다: HS 6자리(싱가포르 8자리 후보 조회 입력)·CN·서류 필수 여부가 바뀌지 않는다', () => {
  const answers: Answers = { fr_processed_1: 'yes', fr_packaging: 'yes', fr_plant: 'yes', fr_character: 'yes', fr_temp: 'yes', fr_eu_purpose: 'yes', fr_first_entry: 'yes', fr_clearance: 'yes', fr_cn: 'yes', sg_meat_fat_1: 'yes', sg_small_amount: 'yes' };
  const texts = { fr_cn_code: '1901 90 99', fr_cn_basis: '가상 대조 근거' };
  const base = pending.absent;
  for (const p of [yes, no, na, ...Object.values(pending)]) {
    assert.equal(p.hs6, '190190');
    assert.deepEqual(p.hs, base.hs);
    for (const country of [sg, fr]) assert.deepEqual(rows(p, country, answers), rows(base, country, answers), country.code);
    const comp = fr_comp_finding(p, answers, texts);
    const comp_base = fr_comp_finding(base, answers, texts);
    assert.deepEqual([comp.status, comp.title, comp.units.map((u) => u.cn)], [comp_base.status, comp_base.title, comp_base.units.map((u) => u.cn)]);
    // 증숙 질문 외의 질문 목록도 같다
    for (const country of ['sg', 'fr'] as const) {
      assert.deepEqual(qids(p, country, answers).filter((id) => id !== 'steam'), qids(base, country, answers).filter((id) => id !== 'steam'));
    }
  }
});

// 보완: 같은 이름 구성품 두 개(A, B). 증숙 칸 키가 둘 다 component.조랭이떡.steamed라 응답만으로 주인을 가를 수 없다.
const twins = [{ name: '조랭이떡', animal: '없음' }, { name: '조랭이떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }];
const confirmed_yes: Steam = { value: '예', status: 'confirmed' };
const not_applicable: Steam = { value: '해당 없음', status: 'not_applicable' };
const assert_ambiguous = (p: ReturnType<typeof make>, records: number) => {
  for (const part of p.parts.filter((item) => item.name === '조랭이떡')) {
    assert.equal(part.steamed.kind, 'ambiguous');
    assert.match(steam_label(part.steamed), new RegExp(`같은 이름 구성품 2개 · 기록 ${records}건\\(.+\\)의 주인을 응답만으로 구별할 수 없음`));
  }
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(p, country).includes('steam'), country);
  for (const answers of [{}, { steam: 'yes' }, { steam: 'no' }] as Answers[]) assert.equal(steam_answer(p, answers), undefined);
  const code = classification(p, steam_answer(p, { steam: 'yes' }));
  assert.equal(code.title, '시연 후보 2개 · 같은 이름 구성품의 증숙 기록 구별 필요');
  assert.doesNotMatch(code.title, /1개|증숙한 떡|증숙하지 않은 떡/);
  assert.match(code.follow_up!.action, /같은 이름의 ‘조랭이떡’ 구성품 2개 각각의 공장 증숙 여부가 어느 구성품의 기록인지 확인/);
};

test('보완 ①: 동명 A는 증숙 칸이 없고 B만 ‘확인된 예’이면 순서로 붙이지 않고 후보 2개·구별 작업을 남긴다', () => {
  const p = make(twins, [['조랭이떡', confirmed_yes]]);
  assert_ambiguous(p, 1);
  // 이전 구현처럼 배열 순서로 붙였다면 A(첫 번째)가 ‘예’를 받았을 것이다
  assert.notEqual(p.parts[0].steamed.kind, 'confirmed');
});

test('보완 ①: 동명 A ‘해당 없음’·B ‘예’의 API 행 순서가 바뀌어도 어느 쪽에도 확인값을 붙이지 않는다', () => {
  const ab = make(twins, [['조랭이떡', not_applicable], ['조랭이떡', confirmed_yes]]);
  const ba = make(twins, [['조랭이떡', confirmed_yes], ['조랭이떡', not_applicable]]);
  assert_ambiguous(ab, 2);
  assert_ambiguous(ba, 2);
  assert.deepEqual(classification(ab, steam_answer(ab, {})), classification(ba, steam_answer(ba, {})));
  // 서류 행·질문 목록은 칸 없음과 같다(증숙 값은 가공 상태에만 쓰임)
  const none = make(twins, []);
  for (const country of [sg, fr]) assert.deepEqual(rows(ab, country), rows(none, country));
  // 기록이 수·상태·값까지 모두 같으면 주인과 무관하므로 그대로 쓴다
  const both = make(twins, [['조랭이떡', confirmed_yes], ['조랭이떡', confirmed_yes]]);
  assert.equal(steam_answer(both, {}), 'yes');
  // 이름이 하나뿐인 구성품은 기존처럼 읽는다
  assert.equal(steam_answer(yes, {}), 'yes');
});

test('보완 ②: 실제 떡의 증숙 칸을 사용자가 ‘해당 없음’으로 지정해도 질문은 생략하고 미증숙·비떡으로 해석하지 않는다', () => {
  const food_type = { key: 'component.조랭이떡.food_type_kr', scope: 'component', component: '조랭이떡', field: 'food_type_kr',
    value: '떡류', raw: '떡류', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null };
  const p = make(default_parts, [['조랭이떡', not_applicable]], { extra: [food_type] });
  assert.equal(p.steam_part?.steamed.kind, 'not_applicable');
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(p, country).includes('steam'), country);
  assert.equal(steam_answer(p, { steam: 'no' }), undefined);
  const label = steam_label(p.steam_part!.steamed);
  const code = classification(p, steam_answer(p, { steam: 'no' }));
  for (const text of [label, code.title, code.reason, code.follow_up!.action]) {
    assert.doesNotMatch(text, /떡이 아닌 구성품으로 기록|떡이 아닌 구성품이라|증숙하지 않은 떡|비떡/, text);
  }
  assert.equal(code.title, '시연 후보 2개 · 제품 관리 증숙 여부 ‘해당 없음’');
  assert.match(label, /미증숙·떡 여부로 해석하지 않음/);
  assert.match(code.reason, /미증숙이나 떡이 아닌 구성품으로 해석하지 않음/);
});

// 2차 보완: 테스트 떡볶이(HS 190190)에 같은 이름 ‘조랭이떡’ 두 개
const on_hold = (wait_reason: string, wait_label: string): Steam & { wait_reason: string } =>
  ({ value: null, status: 'on_hold', usable: false, wait_label, wait_reason });
const twin_cakes = (p: ReturnType<typeof make>) => p.parts.filter((item) => item.name === '조랭이떡');

test('2차 보완 ①: 동명 떡 둘 다 기록 없음·미확인이면 공통 증숙 질문을 생략하고, 저장된 예/아니오가 있어도 후보 2개와 구성품별 확인 작업을 유지', () => {
  const missing: Steam = { value: null, status: 'missing' };
  for (const [label, p] of [['기록 없음', make(twins, [])], ['둘 다 미확인', make(twins, [['조랭이떡', missing], ['조랭이떡', missing]])]] as const) {
    for (const part of twin_cakes(p)) assert.equal(part.steamed.kind, 'ambiguous', label);
    for (const country of ['sg', 'fr'] as const) assert.ok(!qids(p, country).includes('steam'), `${label} ${country}`);
    for (const saved of ['yes', 'no'] as const) {
      assert.equal(steam_answer(p, { steam: saved }), undefined, label);
      const code = classification(p, steam_answer(p, { steam: saved }));
      assert.equal(code.title, '시연 후보 2개 · 같은 이름 구성품의 증숙 기록 구별 필요', label);
      assert.match(code.follow_up!.action, /같은 이름의 ‘조랭이떡’ 구성품 2개 각각의 공장 증숙 여부/, label);
    }
  }
  const none = make(twins, []);
  assert.match(steam_label(none.steam_part!.steamed), /같은 이름 구성품 2개 · 증숙 기록 없음 · 어느 구성품의 답인지 구별할 수 없어 공통 질문을 하지 않음/);
  assert.match(classification(none, undefined).follow_up!.action, /구성품별로 확인하세요/);
});

test('2차 보완 ②: 동명 떡 둘 다 보류(공급처에 확인 중 / 아직 정하지 않음)이면 첫 사유로 합치지 않고 구별 불가로 표시, 행 순서와 무관', () => {
  const supplier = on_hold('asking_supplier', '제조사에 확인 중');
  const undecided = on_hold('undecided', '아직 정하지 않음');
  const ab = make(twins, [['조랭이떡', supplier], ['조랭이떡', undecided]]);
  const ba = make(twins, [['조랭이떡', undecided], ['조랭이떡', supplier]]);
  const expected = '같은 이름 구성품 2개 · 기록 2건(보류 · 공급처에 확인 중 / 보류 · 아직 정하지 않음)의 주인을 응답만으로 구별할 수 없음(확인값으로 쓰지 않음)';
  for (const p of [ab, ba]) {
    assert.deepEqual(twin_cakes(p).map((part) => steam_label(part.steamed)), [expected, expected]);
    for (const country of ['sg', 'fr'] as const) assert.ok(!qids(p, country).includes('steam'));
    assert.equal(classification(p, steam_answer(p, { steam: 'yes' })).title, '시연 후보 2개 · 같은 이름 구성품의 증숙 기록 구별 필요');
  }
  assert.deepEqual(classification(ab, undefined), classification(ba, undefined));
  // 사유가 같은 보류 두 건도 주인을 붙이지 않는다(보류는 확인값이 아님)
  const same = make(twins, [['조랭이떡', supplier], ['조랭이떡', supplier]]);
  assert.equal(twin_cakes(same)[0].steamed.kind, 'ambiguous');
});

test('2차 보완 대조: 동명 떡 둘 다 ‘확인됨 + 예’는 확인값을 쓰고, 이름이 하나인 떡은 기존 동작 그대로', () => {
  const both = make(twins, [['조랭이떡', { value: '예', status: 'confirmed' }], ['조랭이떡', { value: '예', status: 'confirmed' }]]);
  for (const part of twin_cakes(both)) assert.equal(steam_label(part.steamed), '예(증숙함) · 확인됨');
  for (const country of ['sg', 'fr'] as const) assert.ok(!qids(both, country).includes('steam'));
  assert.equal(classification(both, steam_answer(both, { steam: 'no' })).title, '시연 후보 1개 · 증숙한 떡 (제품 관리 확인값)');
  // 예와 아니오가 섞이면 구별 불가
  const mixed = make(twins, [['조랭이떡', { value: '예', status: 'confirmed' }], ['조랭이떡', { value: '아니오', status: 'confirmed' }]]);
  assert.equal(twin_cakes(mixed)[0].steamed.kind, 'ambiguous');
  // 이름이 하나: 미확인이면 질문이 남고 답으로 후보를 줄이며, 보류 사유도 그대로 보인다
  const single = make(default_parts, [['조랭이떡', { value: null, status: 'missing' }]]);
  assert.equal(qids(single, 'sg')[0], 'steam');
  assert.equal(classification(single, steam_answer(single, { steam: 'yes' })).title, '시연 후보 1개 · 증숙한 떡');
  const single_hold = make(default_parts, [['조랭이떡', on_hold('undecided', '아직 정하지 않음')]]);
  assert.equal(steam_label(single_hold.steam_part!.steamed), '보류 · 아직 정하지 않음');
  assert.equal(steam_answer(yes, {}), 'yes');
});
