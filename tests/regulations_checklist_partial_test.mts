// 제품 특성 질문에 답하기 전에도 체크리스트를 보여 주는 규칙의 시험(2026-12-03)
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_checklist_partial_test.mts
// 모든 사례는 가상 시험 입력이다. 테스트 떡볶이의 원료·HS·seed 값은 바꾸지 않는다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist, row_matches, row_waiting_questions } from '../src/features/regulations/checklist.ts';
import { apply_choice, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { read_product, type Answer } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
// 테스트 떡볶이 형태: 조랭이떡·소스는 동물성 원료 없음 확인, 고명만 미확인 → 질문 1개(animal_1)
function tteokbokki_like() {
  const parts = [['조랭이떡', '없음', 'confirmed'], ['대파 참깨 고명', null, 'missing'], ['사과 고추 소스', '없음', 'confirmed']] as const;
  const fields: any[] = parts.map(([name, value, status]) => ({ key: `component.${name}.animal_ingredient`, scope: 'component', component: name,
    field: 'animal_ingredient', value, status, status_label: status === 'confirmed' ? '확인됨' : '미확인', usable: status === 'confirmed', wait_label: null }));
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code: 'demo-tteokbokki', name_ko: '테스트 떡볶이',
    components: parts.map(([name]) => ({ name, amount: 1, unit: 'g', quantity: 1 })), fields });
}
const view = (country: any, product: ReturnType<typeof tteokbokki_like>, input: ReviewInput) => {
  const rows = build_checklist(country, product, input.answers, input.texts).flatMap((group) => group.rows);
  const questions = review_questions(product, country.code, input.answers);
  const unanswered = questions.filter((q) => !input.answers[q.id]);
  return { rows, unanswered, row: (id: string) => rows.find((r) => r.id === id)!,
    waiting: (id: string) => row_waiting_questions(rows.find((r) => r.id === id)!, unanswered, questions).map((need) => need.question) };
};
const pick = (input: ReviewInput, id: string, value: Answer) => apply_choice(input, id, value);

test('아무 답도 하지 않은 첫 화면: 기본 선적서류(CI·PL·B/L 또는 AWB)는 필수로 판단되고 질문에 의존하지 않는다', () => {
  const product = tteokbokki_like();
  for (const country of [sg, fr]) {
    const v = view(country, product, empty_input);
    // 프랑스는 운송 경로 질문(fr_eu_purpose, 2026-12-07)을 모든 제품에 묻는다
    assert.deepEqual(v.unanswered.map((q) => q.id), country.code === 'fr' ? ['animal_1', 'fr_eu_purpose'] : ['animal_1'], country.code);
    for (const id of ['ci', 'pl', 'transport']) {
      assert.equal(v.row(id).status, '필수', `${country.code} ${id}`);
      assert.deepEqual(v.waiting(id), [], `${country.code} ${id}`);
    }
    assert.match(v.row('transport').name, /B\/L 또는 AWB/);
    // 고명 답에 의존하는 행: 판정 대기 + 확인할 구성품·질문
    const dependent = country.code === 'sg' ? ['animal', 'sfa_meat_fat'] : ['animal', 'eu_comp'];
    for (const id of dependent) {
      assert.equal(v.row(id).status, '판정 대기', `${country.code} ${id}`);
      assert.deepEqual(v.waiting(id).map((q) => [q.id, q.label]), [['animal_1', '대파 참깨 고명의 원재료']], `${country.code} ${id}`);
    }
    // 싱가포르 고정 절차는 질문과 무관. 프랑스 세관 신고·EORI는 운송 경로에 따라 정한다(2026-12-07, 경로 미정이면 EU 판매·경유 질문으로)
    if (country.code === 'sg') for (const id of ['ccp', 'uen', 'sfa']) assert.deepEqual(v.waiting(id), []);
    else {
      for (const id of ['delta', 'eori']) assert.deepEqual(v.waiting(id).map((q) => q.id), ['fr_eu_purpose'], id);
      assert.equal(v.row('ens').status, '필수'); // EU로 들어오는 화물이면 경로와 관계없이 ENS
    }
  }
});

test('답을 고르거나 바꾸면 관련 행만 갱신되고 이미 판단한 행은 그대로', () => {
  const product = tteokbokki_like();
  const before = view(sg, product, empty_input);
  const stable = (v: ReturnType<typeof view>) => ['ci', 'pl', 'transport', 'ccp', 'uen', 'sfa', 'inspection'].map((id) => JSON.stringify(v.row(id)));
  // 없어요 → 동물성·SFA 행 해당 없음, 기다리는 질문 없음
  const no = view(sg, product, pick(empty_input, 'animal_1', 'no'));
  assert.equal(no.row('animal').status, '해당 없음');
  assert.equal(no.row('sfa_meat_fat').status, '해당 없음');
  assert.deepEqual(no.waiting('animal'), []);
  assert.deepEqual(stable(no), stable(before));
  // 있어요로 바꾸면 → 고명 질문은 답했으므로 동물성 행이 기다리는 질문은 없고, SFA 행은 새로 생긴 육류·유지 질문을 기다린다
  const yes_input = pick(pick(empty_input, 'animal_1', 'no'), 'animal_1', 'yes');
  const yes = view(sg, product, yes_input);
  assert.deepEqual(yes.waiting('animal'), []);
  assert.equal(yes.row('sfa_meat_fat').status, '판정 대기');
  assert.deepEqual(yes.waiting('sfa_meat_fat').map((q) => q.id), ['sg_meat_fat_1']);
  assert.match(yes.waiting('sfa_meat_fat')[0].label, /대파 참깨 고명/);
  assert.deepEqual(stable(yes), stable(before));
  // 프랑스도 같은 답으로 바뀐다(국가 전환은 답을 지우지 않음)
  const fr_yes = view(fr, product, yes_input);
  assert.deepEqual(fr_yes.waiting('eu_comp').map((q) => q.id), ['fr_processed_1']);
  assert.equal(fr_yes.row('ci').status, '필수');
});

test('필터: 행 상태 또는 판정 단위 상태로 거르고, 단위가 없는 행은 행 상태만 본다', () => {
  assert.equal(row_matches({ status: '필수' }, '전체'), true);
  assert.equal(row_matches({ status: '필수' }, '판정 대기'), false);
  assert.equal(row_matches({ status: '필수', units: [{ name: 'a', status: '판정 대기', note: '' }] }, '판정 대기'), true);
  assert.equal(row_matches({ status: '판정 대기', units: [{ name: 'a', status: '판정 대기', note: '' }] }, '해당 없음'), false);
});
