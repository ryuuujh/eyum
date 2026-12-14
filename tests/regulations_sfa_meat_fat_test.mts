// 싱가포르 SFA 규칙 1건(소량의 육류·동물성 유지 포함 식품 평가) 시험
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sfa_meat_fat_test.mts
// 닭기름·우유 사례는 가상 시험 입력이다. 테스트 떡볶이의 원료와 HS 값은 바꾸지 않는다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { animal_finding, read_product } from '../src/features/regulations/screening.ts';
import { apply_answer, review_questions, sfa_meat_fat_finding } from '../src/features/regulations/sfa_meat_fat.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;

type Part = { name: string; animal: '있음' | '없음' | null; status?: string; usable?: boolean };
function fixture(parts: Part[], code = 'test-sfa') {
  const components = parts.map(({ name }) => ({ name, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ name, animal, status = 'confirmed', usable = true }) => ({
    key: `component.${name}.animal_ingredient`, scope: 'component', component: name,
    field: 'animal_ingredient', value: animal, status, status_label: status, usable, wait_label: null,
  }));
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country',
    value: '한국', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '시험 입력', components, fields });
}
// 테스트 떡볶이와 같은 형태: 조랭이떡·소스는 없음 확인, 고명은 공급처 확인 중(미확인)
const tteokbokki_like = () => fixture([
  { name: '조랭이떡', animal: '없음' },
  { name: '대파 참깨 고명', animal: null, status: 'missing', usable: false },
  { name: '사과 고추 소스', animal: '없음' },
], 'demo-tteokbokki');
// 닭기름 즉석면 시험 입력: 유성스프에 동물성 원료가 있다고 제품 관리에서 확인됨
const chicken_oil_noodle = () => fixture([
  { name: '건면', animal: '없음' },
  { name: '유성스프', animal: '있음' },
]);
// 우유만 들어간 시험 입력: 크림 소스에 동물성 원료 있음(우유)
const milk_only = () => fixture([
  { name: '떡', animal: '없음' },
  { name: '크림 소스', animal: '있음' },
]);
const sfa_row = (product: ReturnType<typeof fixture>, answers: Record<string, any>, country: any = sg) =>
  build_checklist(country, product, answers).flatMap((group) => group.rows).find((row) => row.id === 'sfa_meat_fat');

test('① 원료 미확인이면 판정 대기, 무엇을 더 확인할지 표시', () => {
  const product = tteokbokki_like();
  const finding = sfa_meat_fat_finding(product, {});
  assert.equal(finding.status, '판정 대기');
  assert.match(finding.reason, /대파 참깨 고명/);
  assert.ok(finding.follow_ups.some((item) => /육류·동물성 유지/.test(item.action)));
  assert.equal(finding.documents.length, 0);
  // 확인된 사실(조랭이떡·소스 없음)은 다시 묻지 않는다
  const ids = review_questions(product, 'sg', {}).map((q) => q.id);
  assert.deepEqual(ids, ['animal_1']);
  // 동물성 원료 ‘있음’만으로는 정해지지 않는다: 종류를 묻는 질문이 바로 뒤에 붙고 판정 대기
  const yes = { animal_1: 'yes' } as const;
  assert.deepEqual(review_questions(product, 'sg', yes).map((q) => q.id), ['animal_1', 'sg_meat_fat_1', 'sg_egg_1']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
  assert.equal(sfa_meat_fat_finding(product, yes).status, '판정 대기');
  assert.equal(sfa_meat_fat_finding(product, { ...yes, sg_meat_fat_1: 'unknown' }).status, '판정 대기');
  assert.equal(sfa_row(product, {})?.status, '판정 대기');
});

test('② 모든 구성품에서 해당 원료 없음이면 이 규칙만 해당 없음, 다른 항목은 기존 기준 유지', () => {
  const product = tteokbokki_like();
  const answers = { animal_1: 'no' } as const;
  assert.equal(sfa_meat_fat_finding(product, answers).status, '해당 없음');
  const rows = build_checklist(sg, product, answers).flatMap((group) => group.rows);
  const status = Object.fromEntries(rows.map((row) => [row.id, row.status]));
  assert.equal(status.sfa_meat_fat, '해당 없음');
  assert.equal(status.inspection, '판정 대기');
  for (const id of ['ci', 'pl', 'transport', 'ccp', 'uen', 'sfa']) assert.equal(status[id], '필수');
  assert.equal(rows.find((row) => row.id === 'sfa_meat_fat')?.documents, undefined);
});

test('③ 소량의 닭기름 포함 확인 → SFA 평가·승인용 자료 5종 표시, 승인 여부는 별도', () => {
  const product = chicken_oil_noodle();
  // 유성스프의 동물성 원료 ‘있음’은 제품 관리에서 확인됨 → 다시 묻지 않고 종류만 묻는다
  const questions = review_questions(product, 'sg', {});
  assert.deepEqual(questions.map((q) => q.id), ['sg_meat_fat_1', 'sg_egg_1']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
  assert.match(questions[0].title, /유성스프.*육류나 동물성 지방·기름 중 하나라도/); // PR #35 후속: 검토된 기본 질문에 ‘하나라도’를 명시
  assert.equal(sfa_meat_fat_finding(product, {}).status, '판정 대기');

  // 육류·유지가 들어간다는 답만으로는 필수가 아니다(소량 함유 사례 여부를 이어서 묻는다)
  assert.deepEqual(review_questions(product, 'sg', { sg_meat_fat_1: 'yes' }).map((q) => q.id), ['sg_meat_fat_1', 'sg_egg_1', 'sg_small_amount']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
  const row = sfa_row(product, { sg_meat_fat_1: 'yes', sg_small_amount: 'yes' });
  assert.ok(row);
  assert.equal(row.status, '필수');
  assert.equal(row.official, true);
  assert.match(row.name, /SFA 평가·승인용 자료 준비/);
  const docs = row.documents!.map((doc) => doc.name).join(' | ');
  for (const needed of [/완제품 원산지/, /육류·동물성 유지 원료의 원산지 \(유성스프\)/, /열처리 온도와 시간.*공정도/, /육류·동물성 유지 비율.*배합/, /UEN과 SFA 면허번호/]) {
    assert.match(docs, needed);
  }
  assert.equal(row.documents!.length, 5);
  // 자료 준비와 승인은 다르다
  assert.match(row.approval!, /아직 확인되지 않음/);
  assert.match(row.reason, /자료 준비는 승인이 아닙니다/);
  assert.equal(row.source.checked_on, '2026-12-05'); // 2026-12-05 원문 재대조(규칙 데이터 sg_rules.ts)
  assert.match(row.source.url, /classification-of-general-food-food-products$/);
  // 원문에 없는 ‘소량’ 퍼센트 기준을 만들지 않는다
  assert.doesNotMatch(JSON.stringify(row), /\d+\s*%/);
});

test('④ 우유만 포함 → 이 규칙이 잘못 적용되지 않음 (기존 동물성 원료 항목은 그대로)', () => {
  const product = milk_only();
  const answers = { sg_meat_fat_1: 'no' } as const;
  const row = sfa_row(product, answers);
  assert.equal(row?.status, '해당 없음');
  assert.equal(row?.documents, undefined);
  // ‘동물성 원료 있음’만으로는 필수가 되지 않는다
  assert.notEqual(sfa_row(product, {})?.status, '필수');
  // 기존 동물성 원료 항목은 자기 기준(판정 대기) 유지
  assert.equal(animal_finding(product, answers).status, '판정 대기');
});

test('⑤ 프랑스로 바꾸면 SFA 질문과 항목이 사라지고 공통 답변은 유지된다', () => {
  const product = tteokbokki_like();
  const answers = { animal_1: 'yes', sg_meat_fat_1: 'yes', sg_small_amount: 'yes' } as const;
  assert.equal(sfa_row(product, answers)?.status, '필수');
  // 프랑스에는 SFA 질문이 없고 공통 질문(animal_1)은 남는다. 프랑스 전용 질문(fr_*)은 eu_composite 시험에서 확인한다.
  const fr_ids_now = review_questions(product, 'fr', answers).map((q) => q.id);
  assert.ok(fr_ids_now.includes('animal_1'));
  assert.ok(!fr_ids_now.some((id) => id.startsWith('sg_')));
  const fr_rows = build_checklist(fr, product, answers).flatMap((group) => group.rows);
  assert.ok(!fr_rows.some((row) => row.id === 'sfa_meat_fat' || (row.official && row.official_label !== 'EU 공식 규칙')));
  // 같은 답변 객체에서 공통 동물성 원료 판정은 두 나라가 같다
  assert.equal(fr_rows.find((row) => row.id === 'animal')?.status, animal_finding(product, answers).status);
  // 다시 싱가포르로 돌아오면 남아 있던 SFA 답변으로 같은 결과
  assert.equal(sfa_row(product, answers)?.status, '필수');
  // 동물성 원료를 ‘없음’으로 고치면 남아 있던 SFA 답변은 쓰지 않는다
  assert.equal(sfa_meat_fat_finding(product, { ...answers, animal_1: 'no' }).status, '해당 없음');
});

// ── 커밋 전 보완 회귀 시험 ─────────────────────────────────────────────

test('보완 1: 육류·유지 포함만 확인되고 소량 함유 사례 여부를 모르면 판정 대기, 사례로 확인되면 필수', () => {
  const product = chicken_oil_noodle();
  for (const scope of [undefined, 'unknown'] as const) {
    const finding = sfa_meat_fat_finding(product, { sg_meat_fat_1: 'yes', sg_small_amount: scope });
    assert.equal(finding.status, '판정 대기');
    assert.equal(finding.title, '완제품 소량 함유 사례 여부 확인 필요');
    assert.equal(finding.documents.length, 0);
    assert.ok(finding.follow_ups.some((item) => /완제품 배합표의 육류·유지 비율을 SFA FAQ 예시와 비교/.test(item.action)));
  }
  const confirmed = sfa_row(product, { sg_meat_fat_1: 'yes', sg_small_amount: 'yes' });
  assert.equal(confirmed?.status, '필수');
  assert.equal(confirmed?.documents?.length, 5);
  // 소량 함유 사례가 아니라고 답하면 이 규칙은 적용하지 않고, 육류 제품 요건 확인을 남긴다
  const not_small = sfa_meat_fat_finding(product, { sg_meat_fat_1: 'yes', sg_small_amount: 'no' });
  assert.equal(not_small.status, '해당 없음');
  assert.ok(not_small.follow_ups.some((item) => /Meat & Meat Products/.test(item.action)));
  // 사용자 안내: 무엇을 근거로 답할지 적고, 원문에 없는 수치 기준이나 ‘포함량과 관계없이’ 문구는 쓰지 않는다
  const scope_question = review_questions(product, 'sg', { sg_meat_fat_1: 'yes' }).find((q) => q.id === 'sg_small_amount');
  assert.ok(scope_question);
  assert.match(scope_question.help, /완제품 배합표/);
  assert.match(scope_question.help, /닭기름이 든 즉석면/);
  const texts = JSON.stringify([
    review_questions(product, 'sg', { sg_meat_fat_1: 'yes' }), confirmed, not_small,
    sfa_meat_fat_finding(product, { sg_meat_fat_1: 'yes' }),
  ]);
  assert.doesNotMatch(texts, /\d+(\.\d+)?\s*%/);
  assert.doesNotMatch(texts, /포함량과 관계없이|양과 관계없이|조금이라도/);
});

test('보완 2: 완제품 제조국은 참고값으로만 보이고 제출용 원산지 확인으로 표시하지 않는다', () => {
  const row = sfa_row(chicken_oil_noodle(), { sg_meat_fat_1: 'yes', sg_small_amount: 'yes' });
  const origin = row!.documents![0];
  assert.equal(origin.name, '완제품 원산지');
  assert.equal(origin.reference, '제조국 참고값 · 한국 (제출용 원산지는 별도 확인)');
  assert.ok(row!.documents!.every((doc) => !/확인값|확인됨/.test(JSON.stringify(doc))));
});

test('보완 3: A는 적용 확인, B는 원료 종류 미확인이면 자료 준비와 B 공급처 확인이 함께 남는다', () => {
  const product = fixture([
    { name: '닭기름 유성스프', animal: '있음' },
    { name: '분말스프', animal: '있음' },
  ]);
  const answers = { sg_meat_fat_0: 'yes', sg_small_amount: 'yes' } as const;
  const finding = sfa_meat_fat_finding(product, answers);
  assert.equal(finding.status, '필수');
  assert.deepEqual(finding.present, ['닭기름 유성스프']);
  const actions = finding.follow_ups.map((item) => `${item.owner}: ${item.action}`);
  assert.ok(actions.some((a) => /^수출자·제조사: 완제품 원산지, 닭기름 유성스프 원료 원산지, 열처리 공정도, 육류·유지 비율 배합 자료 4종을 준비하세요\.$/.test(a)));
  assert.ok(actions.some((a) => /^원료 공급처: 분말스프의 동물성 원료가 육류·동물성 유지인지/.test(a)));
  assert.match(finding.reason, /분말스프은\(는\) 동물성 원료가 있지만 육류·동물성 유지인지 확인되지 않았습니다/);
  // 체크리스트 행의 남은 확인 사항에도 둘 다 들어간다
  const row = sfa_row(product, answers);
  const row_actions = row!.follow_ups!.map((item) => item.action).join(' | ');
  assert.match(row_actions, /배합 자료 4종을 준비하세요/);
  assert.match(row_actions, /분말스프의 동물성 원료가 육류·동물성 유지인지/);
});

// ── 완제품 기준 소량 판단 · 답변 변경 시 의존 답 초기화 ─────────────────────

// 화면과 같은 답변 변경 로직(apply_answer)을 차례로 거친다.
const answer_steps = (steps: [string, 'yes' | 'no' | 'unknown'][], start: Record<string, any> = {}) =>
  steps.reduce((answers, [id, value]) => apply_answer(answers, id, value), start);

test('회귀 1: 닭기름 소스와 닭고기 패티가 모두 포함이어도 완제품 소량 질문은 한 번, 답 전에는 판정 대기', () => {
  const product = fixture([
    { name: '건면', animal: '없음' },
    { name: '닭기름 소스', animal: '있음' },
    { name: '닭고기 패티', animal: '있음' },
  ]);
  const both = answer_steps([['sg_meat_fat_1', 'yes'], ['sg_meat_fat_2', 'yes']]);
  const ids = review_questions(product, 'sg', both).map((q) => q.id);
  assert.deepEqual(ids, ['sg_meat_fat_1', 'sg_egg_1', 'sg_meat_fat_2', 'sg_egg_2', 'sg_small_amount']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
  assert.equal(ids.filter((id) => id.startsWith('sg_small_amount')).length, 1);
  const small_q = review_questions(product, 'sg', both).at(-1)!;
  assert.match(small_q.title, /이 완제품/);
  assert.match(small_q.help, /닭기름 소스, 닭고기 패티/);
  assert.match(small_q.help, /완제품 배합표/);
  assert.match(small_q.help, /공식 FAQ/);
  assert.doesNotMatch(JSON.stringify(small_q), /\d+(\.\d+)?\s*%/);

  const before = sfa_row(product, both);
  assert.equal(before?.status, '판정 대기');
  assert.equal(before?.documents, undefined);
  assert.equal(sfa_row(product, answer_steps([['sg_small_amount', 'unknown']], both))?.status, '판정 대기');

  const small = sfa_row(product, answer_steps([['sg_small_amount', 'yes']], both));
  assert.equal(small?.status, '필수');
  assert.equal(small?.documents?.[1].name, '육류·동물성 유지 원료의 원산지 (닭기름 소스, 닭고기 패티)');
  assert.equal(small?.documents?.[0].reference, '제조국 참고값 · 한국 (제출용 원산지는 별도 확인)');

  const not_small = sfa_row(product, answer_steps([['sg_small_amount', 'no']], both));
  assert.equal(not_small?.status, '해당 없음');
  assert.equal(not_small?.documents, undefined);
  assert.ok(not_small?.follow_ups?.some((item) => /Meat & Meat Products/.test(item.action)));
  assert.ok(!not_small?.follow_ups?.some((item) => /자료 5종/.test(item.action)));
});

test('회귀 1-보충: 한 구성품만 포함 확인되고 다른 구성품이 미확인이면 완제품 해당 시 필수 + 공급처 확인이 남는다', () => {
  const product = fixture([
    { name: '닭기름 소스', animal: '있음' },
    { name: '분말스프', animal: '있음' },
  ]);
  const answers = answer_steps([['sg_meat_fat_0', 'yes'], ['sg_small_amount', 'yes']]);
  const finding = sfa_meat_fat_finding(product, answers);
  assert.equal(finding.status, '필수');
  assert.deepEqual(finding.present, ['닭기름 소스']);
  assert.ok(finding.follow_ups.some((item) => /^분말스프의 동물성 원료가 육류·동물성 유지인지/.test(item.action)));
});

test('회귀 2: 원료 답을 없음 → 있음으로 바꾸면 소량 답이 비워지고 다시 답하기 전까지 판정 대기', () => {
  const product = tteokbokki_like(); // 고명(animal_1)이 미확인
  let answers = answer_steps([['animal_1', 'yes'], ['sg_meat_fat_1', 'yes'], ['sg_small_amount', 'yes']]);
  assert.equal(sfa_row(product, answers)?.status, '필수');
  answers = answer_steps([['animal_1', 'no'], ['animal_1', 'yes']], answers);
  assert.equal(answers.sg_small_amount, undefined);
  assert.equal(answers.sg_meat_fat_1, undefined);
  assert.equal(sfa_row(product, answers)?.status, '판정 대기');
  assert.equal(sfa_row(product, answers)?.documents, undefined);
  // 육류·유지 답만 다시 해도 소량 답은 비어 있으므로 판정 대기
  answers = answer_steps([['sg_meat_fat_1', 'yes']], answers);
  assert.equal(answers.sg_small_amount, undefined);
  assert.equal(sfa_row(product, answers)?.status, '판정 대기');
  assert.deepEqual(review_questions(product, 'sg', answers).map((q) => q.id), ['animal_1', 'sg_meat_fat_1', 'sg_egg_1', 'sg_small_amount']); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’인 구성품은 달걀 원료(sg_egg_n)도 묻는다
});

test('회귀 2-보충: 육류·유지 답만 바뀌면 소량 답만 비우고, 다른 구성품 답과 같은 답 재선택은 유지한다', () => {
  const product = fixture([
    { name: 'A 소스', animal: null, status: 'missing', usable: false },
    { name: 'B 패티', animal: null, status: 'missing', usable: false },
  ]);
  const done = answer_steps([['animal_0', 'yes'], ['sg_meat_fat_0', 'yes'], ['animal_1', 'yes'], ['sg_meat_fat_1', 'yes'], ['sg_small_amount', 'yes']]);
  assert.equal(sfa_meat_fat_finding(product, done).status, '필수');
  // 같은 답을 다시 고르면 아무것도 비우지 않는다
  assert.equal(apply_answer(done, 'animal_1', 'yes'), done);
  // B의 육류·유지 답만 바꿈 → 소량 답만 비움, A·B의 동물성 답과 A의 육류·유지 답은 유지
  const kind_changed = apply_answer(done, 'sg_meat_fat_1', 'unknown');
  assert.equal(kind_changed.sg_small_amount, undefined);
  assert.deepEqual([kind_changed.animal_0, kind_changed.sg_meat_fat_0, kind_changed.animal_1], ['yes', 'yes', 'yes']);
  // B의 동물성 원료 답을 바꿈 → B의 육류·유지 답과 소량 답만 비움, A의 답은 유지
  const animal_changed = apply_answer(done, 'animal_1', 'no');
  assert.equal(animal_changed.sg_meat_fat_1, undefined);
  assert.equal(animal_changed.sg_small_amount, undefined);
  assert.equal(animal_changed.sg_meat_fat_0, 'yes');
  assert.equal(sfa_meat_fat_finding(product, animal_changed).status, '판정 대기');
});

test('회귀 2-국가: 원료 답을 수정하지 않은 국가 전환은 답을 유지하고, 프랑스에서 공통 원료 답을 고치면 이전 판정이 되살아나지 않는다', () => {
  const product = tteokbokki_like();
  const done = answer_steps([['animal_1', 'yes'], ['sg_meat_fat_1', 'yes'], ['sg_small_amount', 'yes']]);
  // 싱가포르 → 프랑스 → 싱가포르: 답변 객체를 바꾸지 않으므로 그대로 필수
  const fr_now = review_questions(product, 'fr', done).map((q) => q.id);
  assert.ok(fr_now.includes('animal_1') && !fr_now.some((id) => id.startsWith('sg_')));
  assert.equal(sfa_row(product, done)?.status, '필수');
  // 프랑스 화면에서 공통 질문(고명 동물성 원료) 답을 고침 → 싱가포르로 돌아와도 필수가 아니다
  const in_france = answer_steps([['animal_1', 'unknown']], done);
  assert.equal(in_france.sg_meat_fat_1, undefined);
  assert.equal(in_france.sg_small_amount, undefined);
  assert.equal(sfa_row(product, in_france)?.status, '판정 대기');
  const back_to_yes = answer_steps([['animal_1', 'yes']], in_france);
  assert.equal(sfa_row(product, back_to_yes)?.status, '판정 대기');
  assert.equal(sfa_row(product, back_to_yes)?.documents, undefined);
});

// 2026-12-03: 준비 지시의 개수·담당자를 담당자별로 맞춘다. 전체 준비 자료는 5종 그대로, 승인 여부는 따로.
test('SFA 준비 지시: 수출자·제조사 4종(해당 원료 구성품 이름 포함) + 현지 수입자 UEN·SFA 면허번호와 제출, 전체 자료 5종·승인 별도', () => {
  const product = fixture([{ name: '닭기름 유성스프', animal: '있음' }, { name: '라드 양념', animal: '있음' }]);
  const answers = { sg_meat_fat_0: 'yes', sg_meat_fat_1: 'yes', sg_small_amount: 'yes' } as const;
  const finding = sfa_meat_fat_finding(product, answers);
  assert.equal(finding.status, '필수');
  const by_owner = Object.fromEntries(finding.follow_ups.map((item) => [item.owner, item.action]));
  assert.equal(by_owner['수출자·제조사'], '완제품 원산지, 닭기름 유성스프, 라드 양념 원료 원산지, 열처리 공정도, 육류·유지 비율 배합 자료 4종을 준비하세요.');
  assert.match(by_owner['현지 수입자'], /^수입자 UEN과 SFA 면허번호를 준비하고, 자료 5종\(위 4종 \+ UEN·SFA 면허번호\)을 SFA Online Feedback Form으로 제출해 평가를 요청하세요\./);
  assert.match(by_owner['현지 수입자'], /실제 승인 여부는 확인되지 않은 상태/);
  // 수출자·제조사 지시에 수입자 몫(UEN·면허번호)이 섞이지 않고, ‘5종’이라고 세지 않는다
  assert.doesNotMatch(by_owner['수출자·제조사'], /UEN|면허|5종/);
  // 체크리스트 행: 자료는 5종(마지막이 현지 수입자의 UEN·SFA 면허번호), 승인 여부는 별도 표시
  const row = sfa_row(product, answers)!;
  assert.equal(row.documents!.length, 5);
  assert.deepEqual(row.documents!.map((doc) => doc.owner), ['수출자', '원료 공급처·수출자', '제조사', '제조사', '현지 수입자']);
  assert.match(row.documents![1].name, /\(닭기름 유성스프, 라드 양념\)$/);
  assert.equal(row.approval, 'SFA 승인 · 아직 확인되지 않음 (SFA 회신 전)');
});
