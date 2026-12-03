// 싱가포르 SFA 구성품별 질문 제목의 AI 문구 시험. 실제 API 키 없이 반복 실행한다(호출 함수는 시험 응답으로 대체).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sfa_wording_test.mts
// 제품은 모두 가상 시험 입력이며 등록된 시연 제품·seed 값은 쓰지 않는다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { apply_choice, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions, sfa_meat_fat_finding } from '../src/features/regulations/sfa_meat_fat.ts';
import {
  check_wording, question_title, resolve_wording, wording_base, wording_input, wording_notice_text, wording_question_ids, wording_view,
  type WordingCaller,
} from '../src/features/regulations/sfa_wording.ts';
import { screening_requests } from '../src/features/regulations/screening_requests.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
const good = '{구성품}에 육류나 동물성 유지가 하나라도 들어가나요?';

type Part = { name: string; animal: '있음' | '없음' | null };
function fixture(parts: Part[]) {
  const components = parts.map(({ name }) => ({ name, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ name, animal }) => ({
    key: `component.${name}.animal_ingredient`, scope: 'component', component: name, field: 'animal_ingredient', value: animal,
    status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null,
  }));
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country',
    value: '한국', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code: 'test-sfa-wording', name_ko: '시험용 국물 소스 떡', components, fields });
}
// 두 구성품이 대상이 되는 시험 제품: 육수 분말은 제품 관리에서 ‘있음’ 확인, 크림 토핑은 미확인(화면에서 ‘있어요’로 답함)
const two_parts = () => fixture([
  { name: '쌀떡', animal: '없음' },
  { name: '육수 분말', animal: '있음' },
  { name: '크림 토핑', animal: null },
]);

test('응답 검사: 뜻을 지킨 한 문장만 받고, 둘 다·단정·수치·결론·조사 문제는 기존 문구로 돌린다', () => {
  for (const text of [good, '{구성품}의 원료 중 육류나 동물성 지방이 들어가나요?', '{구성품}에 고기 또는 동물성 기름이 들어가나요?']) {
    assert.deepEqual(check_wording(text), { ok: true, text }, text);
  }
  const bad: [unknown, string][] = [
    [undefined, 'not_text'], [null, 'not_text'], ['', 'empty'], ['   ', 'empty'],
    ['{구성품}에 육류와 동물성 유지가 모두 들어가나요?', 'both_required'],
    ['{구성품}에 육류와 동물성 유지가 들어가나요?', 'both_required'],
    ['{구성품}에 들어간 육류나 동물성 유지는 어느 정도인가요?', 'assertive'],
    ['{구성품}에는 육류나 동물성 유지가 들어 있습니다.', 'not_one_question'],
    ['{구성품}에 육류나 동물성 유지가 1% 이상 들어가나요?', 'threshold'],
    ['{구성품}에 육류나 동물성 유지가 소량이라도 들어가나요?', 'threshold'],
    ['{구성품}에 육류나 동물성 유지가 들어가 승인이 필요한가요?', 'conclusion'],
    ['이 구성품에 육류나 동물성 유지가 들어가나요?', 'placeholder'],
    ['{구성품}에 육류나 {구성품}의 동물성 유지가 들어가나요?', 'placeholder'],
    ['{구성품}은 육류나 동물성 유지가 들어가나요?', 'particle'],
    ['{구성품}에 동물성 원료가 들어가나요?', 'meaning_missing'],
    ['Does {구성품} contain meat or animal fat?', 'not_korean'],
    ['{구성품}에 육류가 들어가나요? 동물성 유지도 들어가나요?', 'not_one_question'],
    ['{구성품}에 육류나 동물성 유지가 들어가나요?\n확인하세요', 'multi_line'],
    [`{구성품}에 ${'아주 '.repeat(30)}육류나 동물성 유지가 들어가나요?`, 'length'],
  ];
  for (const [text, reason] of bad) assert.deepEqual(check_wording(text), { ok: false, reason }, String(text));
  // 기존 기본 문장도 검사를 통과한다(기준 문장의 표현 범위 안)
  assert.equal(check_wording(wording_base).ok, true);
});

test('서버 호출 순서: 키·모델 없음은 호출 0건, 오류·시간 초과·빈 응답·부적절한 응답은 실패, 유효 응답만 문구로 쓴다', async () => {
  const calls: any[] = [];
  const reply = (value: unknown): WordingCaller => async (request) => { calls.push(request); return value; };
  assert.deepEqual(await resolve_wording({ key: '', model: 'm' }, reply(good)), { status: 'unavailable', reason: 'key_missing' });
  assert.deepEqual(await resolve_wording({ key: 'k', model: ' ' }, reply(good)), { status: 'unavailable', reason: 'model_missing' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, async () => { throw new Error('500 server error'); }), { status: 'failed', reason: 'api_error' });
  const started = Date.now();
  let aborted = false;
  const hang: WordingCaller = (_request, signal) => new Promise(() => { signal.addEventListener('abort', () => { aborted = true; }); });
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, hang, 30), { status: 'failed', reason: 'timeout' });
  assert.ok(Date.now() - started < 1000 && aborted);
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, reply('')), { status: 'failed', reason: 'invalid_empty' });
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, reply('{구성품}에 육류와 동물성 유지가 모두 들어가나요?')),
    { status: 'failed', reason: 'invalid_both_required' });
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, reply(`  ${good} `)), { status: 'ok', wording: good });
  // 모델에 보내는 내용: 자리표시자가 든 고정 문장과 선택지뿐, 제품·구성품 정보 없음
  const sent = JSON.stringify(calls.at(-1));
  assert.equal(calls.at(-1).input, wording_input());
  assert.match(sent, /\{구성품\}의 동물성 원료에 육류나 동물성 유지가 들어가나요/);
  for (const secret of ['육수 분말', '크림 토핑', '쌀떡', 'test-sfa-wording', '시험용 국물 소스 떡']) assert.doesNotMatch(sent, new RegExp(secret));
});

test('대상 질문: 싱가포르에서 기존 규칙이 띄울 때만, 구성품마다 자기 이름을 가리킨다. 프랑스·원료 없음은 요청 0건', () => {
  const product = two_parts();
  assert.deepEqual(wording_question_ids(product, 'sg', {}), ['sg_meat_fat_1']);
  assert.deepEqual(wording_question_ids(product, 'sg', { animal_2: 'yes' }), ['sg_meat_fat_1', 'sg_meat_fat_2']);
  assert.deepEqual(wording_question_ids(product, 'sg', { animal_2: 'no' }), ['sg_meat_fat_1']);
  assert.deepEqual(wording_question_ids(product, 'fr', { animal_2: 'yes' }), []);
  const none = fixture([{ name: '쌀떡', animal: '없음' }, { name: '채소 고명', animal: null }]);
  assert.deepEqual(wording_question_ids(none, 'sg', {}), []);
  assert.deepEqual(wording_question_ids(none, 'sg', { animal_1: 'no' }), []);
  // 완제품 소량 질문(sg_small_amount)은 대상이 아니다
  const answers = { animal_2: 'yes', sg_meat_fat_1: 'yes' } as const;
  assert.ok(review_questions(product, 'sg', answers).some((q) => q.id === 'sg_small_amount'));
  assert.ok(!wording_question_ids(product, 'sg', answers).includes('sg_small_amount'));

  const questions = review_questions(product, 'sg', { animal_2: 'yes' });
  const by_id = (id: string) => questions.find((q) => q.id === id)!;
  assert.deepEqual(question_title(by_id('sg_meat_fat_1'), product, good), { title: '육수 분말에 육류나 동물성 유지가 하나라도 들어가나요?', source: 'ai' });
  assert.deepEqual(question_title(by_id('sg_meat_fat_2'), product, good), { title: '크림 토핑에 육류나 동물성 유지가 하나라도 들어가나요?', source: 'ai' });
  // 실패(null)·부적절한 문구·대상 밖 질문은 기존 제목
  for (const wording of [null, undefined, '{구성품}에 육류와 동물성 유지가 모두 들어가나요?']) {
    assert.deepEqual(question_title(by_id('sg_meat_fat_1'), product, wording), { title: '육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', source: 'base' });
  }
  assert.equal(question_title(by_id('animal_2'), product, good).source, 'base');
});

test('기본 질문과 AI 질문 제목은 치환 기호가 있는 구성품 이름도 그대로 표시한다', () => {
  for (const name of ['R$&D 소스', 'A$$ 소스', "A$'B 소스", 'A$`B 소스']) {
    const product = fixture([{ name, animal: '있음' }]);
    const question = review_questions(product, 'sg', {}).find((q) => q.id === 'sg_meat_fat_0');
    assert.ok(question);
    assert.deepEqual(question_title(question, product), {
      title: `${name}의 동물성 원료에 육류나 동물성 유지가 들어가나요?`, source: 'base',
    });
    assert.deepEqual(question_title(question, product, good), {
      title: `${name}에 육류나 동물성 유지가 하나라도 들어가나요?`, source: 'ai',
    });
  }
});

test('늦게 도착한 문구: 질문이 사라지거나 다른 제품으로 넘어가 키가 빠지면 응답을 버린다', async () => {
  const pending: { key: string; resolve: (value: string) => void; signal: AbortSignal }[] = [];
  const store = screening_requests<string>((key, signal) => new Promise((resolve) => { pending.push({ key, resolve, signal }); }));
  store.select(['sg_meat_fat_1', 'sg_meat_fat_1']);
  store.select(['sg_meat_fat_1']);
  assert.equal(pending.length, 1); // 다시 그려도 같은 키는 한 번만 요청
  store.select([]); // 원료 답 변경·제품 전환·프랑스 전환
  assert.equal(pending[0].signal.aborted, true);
  pending[0].resolve(good);
  await Promise.resolve();
  assert.equal(store.snapshot().size, 0);
});

// 화면과 같은 순서로 답한다: 지금 보이는 질문 목록에서 ID와 선택지 문구로 고르고 apply_choice를 거친다.
type Mode = 'base' | 'ai_ok' | 'ai_failed';
type Step = [id: string, option_label: string];
function run(product: ReturnType<typeof fixture>, mode: Mode, steps: Step[]) {
  let input: ReviewInput = empty_input;
  const shown: string[] = [];
  for (const [id, label] of steps) {
    const question = review_questions(product, 'sg', input.answers).find((q) => q.id === id);
    assert.ok(question, `${mode}: ${id} 질문이 보여야 함`);
    const wording = mode === 'ai_ok' ? good : null; // ai_failed: 요청 실패 → 문구 없음
    const title = question_title(question, product, wording);
    if (id.startsWith('sg_meat_fat_')) {
      assert.equal(title.source, mode === 'ai_ok' ? 'ai' : 'base');
      shown.push(title.title);
    }
    const option = question.options.find((item) => item.label === label);
    assert.ok(option, `${mode}: ${label}`);
    input = apply_choice(input, id, option.value);
  }
  const groups = build_checklist(sg, product, input.answers, input.texts);
  const rows = groups.flatMap((group) => group.rows);
  const sfa = sfa_meat_fat_finding(product, input.answers);
  return {
    shown,
    result: {
      answers: input.answers,
      sfa: { status: sfa.status, title: sfa.title, documents: sfa.documents, follow_ups: sfa.follow_ups },
      rows: rows.map((row) => ({ id: row.id, status: row.status, documents: row.documents ?? null })),
      tasks: rows.flatMap((row) => row.follow_ups ?? []),
      unanswered: review_questions(product, 'sg', input.answers).filter((q) => !input.answers[q.id]).length,
      groups,
    },
  };
}

const cases: { name: string; steps: Step[]; sfa: string; documents: number }[] = [
  { name: '육류·유지 있음 + 완제품 소량 사례 해당', sfa: '필수', documents: 5, steps: [
    ['animal_2', '동물성 원료가 있어요'],
    ['sg_meat_fat_1', '육류 또는 동물성 유지가 들어가요'],
    ['sg_meat_fat_2', '들어가지 않아요 (우유·달걀 등만)'],
    ['sg_small_amount', '소량 함유 사례에 해당해요'],
  ] },
  { name: '우유만 포함해 육류·유지 없음', sfa: '해당 없음', documents: 0, steps: [
    ['animal_2', '동물성 원료가 있어요'],
    ['sg_meat_fat_1', '들어가지 않아요 (우유·달걀 등만)'],
    ['sg_meat_fat_2', '들어가지 않아요 (우유·달걀 등만)'],
  ] },
  { name: '공급처 확인 필요', sfa: '판정 대기', documents: 0, steps: [
    ['animal_2', '동물성 원료가 있어요'],
    ['sg_meat_fat_1', '공급처에 확인할게요'],
    ['sg_meat_fat_2', '들어가지 않아요 (우유·달걀 등만)'],
  ] },
];

for (const item of cases) {
  test(`같은 답변 → 같은 체크리스트: ${item.name} (기존 문구 · AI 문구 성공 · AI 실패 후 기본 문구)`, () => {
    const product = two_parts();
    const base = run(product, 'base', item.steps);
    const ai_ok = run(product, 'ai_ok', item.steps);
    const ai_failed = run(product, 'ai_failed', item.steps);
    // 제목만 다르다
    assert.deepEqual(base.shown, ['육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', '크림 토핑의 동물성 원료에 육류나 동물성 유지가 들어가나요?']);
    assert.deepEqual(ai_ok.shown, ['육수 분말에 육류나 동물성 유지가 하나라도 들어가나요?', '크림 토핑에 육류나 동물성 유지가 하나라도 들어가나요?']);
    assert.deepEqual(ai_failed.shown, base.shown);
    // 판정·자료·남은 확인 사항·다른 행 상태는 세 경로가 같다
    assert.deepEqual(ai_ok.result, base.result);
    assert.deepEqual(ai_failed.result, base.result);
    assert.equal(base.result.sfa.status, item.sfa);
    assert.equal(base.result.sfa.documents.length, item.documents);
    assert.equal(base.result.rows.find((row) => row.id === 'sfa_meat_fat')?.status, item.sfa);
    assert.equal(base.result.unanswered, 0);
  });
}

test('프랑스에서는 같은 제품이라도 SFA 질문과 문구 대상이 없다', () => {
  const product = two_parts();
  assert.ok(!review_questions(product, 'fr', { animal_2: 'yes' }).some((q) => q.id.startsWith('sg_meat_fat_')));
  assert.deepEqual(wording_question_ids(product, fr.code, { animal_2: 'yes' }), []);
});

test('제목 아래 안내: AI 문구일 때만 ai(data-wording=ai와 같은 조건), 실패가 확인되면 failed, 대기·대상 밖 질문은 없음', () => {
  const product = two_parts();
  const questions = review_questions(product, 'sg', { animal_2: 'yes', sg_meat_fat_1: 'yes' });
  const by_id = (id: string) => questions.find((q) => q.id === id)!;
  const meat = by_id('sg_meat_fat_1');
  assert.deepEqual(wording_view(meat, product, { status: 'waiting' }),
    { title: '육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', source: 'base', notice: null });
  assert.deepEqual(wording_view(meat, product, { status: 'ready', wording: good }),
    { title: '육수 분말에 육류나 동물성 유지가 하나라도 들어가나요?', source: 'ai', notice: 'ai' });
  assert.deepEqual(wording_view(meat, product, { status: 'failed' }),
    { title: '육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', source: 'base', notice: 'failed' });
  // 화면 검사를 통과하지 못한 문구가 ready로 와도 제목은 기본, 안내는 실패
  assert.equal(wording_view(meat, product, { status: 'ready', wording: '{구성품}에 육류와 동물성 유지가 모두 들어가나요?' }).notice, 'failed');
  // 공통 동물성 원료 질문·완제품 소량 질문은 어떤 상태여도 안내 없음
  for (const id of ['animal_2', 'sg_small_amount']) {
    for (const state of [{ status: 'waiting' }, { status: 'ready', wording: good }, { status: 'failed' }] as const) {
      assert.deepEqual(wording_view(by_id(id), product, state), { title: by_id(id).title, source: 'base', notice: null }, id);
    }
  }
  // 프랑스 질문도 안내 없음
  for (const q of review_questions(product, 'fr', { animal_2: 'yes' })) {
    assert.equal(wording_view(q, product, { status: 'failed' }).notice, null, q.id);
  }
  assert.equal(wording_notice_text.ai_link + wording_notice_text.ai_rest, 'SFA 공식 근거를 바탕으로 AI가 생성한 질문입니다.');
  assert.equal(wording_notice_text.failed, 'AI 문구를 적용하지 못해 기본 질문을 표시했어요. 그대로 답할 수 있어요.');
});

test('요청 상태: 실패는 failed로 남고, 취소한 요청은 늦게 실패해도 결과를 남기지 않는다(실패 안내 없음)', async () => {
  const pending: { key: string; reject: (error: Error) => void; signal: AbortSignal }[] = [];
  const store = screening_requests<string>((key, signal) => new Promise((_resolve, reject) => { pending.push({ key, reject, signal }); }));
  store.select(['sg_meat_fat_1', 'sg_meat_fat_2']);
  assert.equal(store.snapshot().size, 0); // 대기
  pending[0].reject(new Error('wording_unavailable'));
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(store.snapshot().get('sg_meat_fat_1'), { status: 'failed' });
  store.select(['sg_meat_fat_1']); // 크림 토핑 답 변경으로 질문 2가 사라짐
  assert.equal(pending[1].signal.aborted, true);
  pending[1].reject(new Error('AbortError'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(store.snapshot().has('sg_meat_fat_2'), false);
  store.select([]); // 제품·국가 전환
  assert.equal(store.snapshot().size, 0);
});

// PR #21 리뷰: 부정형 질문(‘들어가지 않나요?’)은 선택지 ‘들어가요 / 들어가지 않아요’와 뜻이 뒤집힌다.
// 문장 전체가 ‘이 구성품에 육류 또는 동물성 유지 중 하나라도 들어가는가’를 긍정형으로 묻는 형식일 때만 통과해야 한다.
const review_ok = '{구성품}에 고기나 동물성 기름이 들어가나요?';
const negative = '{구성품}에 육류나 동물성 유지가 들어가지 않나요?';
const positives = [
  review_ok, good, wording_base,
  '{구성품}의 원료 중 육류나 동물성 지방이 들어가나요?',
  '{구성품}에 고기 또는 동물성 기름이 들어가나요?',
  '{구성품}에 육류나 동물성 유지가 들어 있나요?',
  '{구성품}에 육류나 동물성 지방이 포함되나요?',
  '{구성품}에 육류나 동물성 유지 중 하나라도 들어가나요?',
];
const rejected = [
  negative,
  '{구성품}에 고기나 동물성 기름이 조금이라도 들어가지 않나요?',
  '{구성품}에 고기나 동물성 기름이 조금이라도 없나요?',
  '{구성품}에 육류나 동물성 유지가 없나요?',
  '{구성품}에 육류나 동물성 유지가 안 들어가나요?',
  '{구성품}에 육류나 동물성 유지가 들어가지는 않나요?',
  '{구성품}에 육류나 동물성 유지가 빠져 있나요?',
  '{구성품}에 육류나 동물성 유지가 들어가면 안 되나요?',
  '{구성품}에서 육류나 동물성 유지를 빼야 하나요?',
  '{구성품}에 육류나 동물성 유지가 없는지 확인했나요?',
  // ‘둘 다’로 뜻이 바뀐 문장
  '{구성품}에 육류도 동물성 유지도 들어가나요?',
  '{구성품}에 육류와 동물성 유지가 둘 다 들어가나요?',
  '{구성품}에 육류나 동물성 유지가 모두 들어가나요?',
  // 하나만 묻거나 다른 것을 묻는 문장
  '{구성품}에 육류만 들어가나요? 동물성 유지는요',
  '{구성품}에 육류는 없고 동물성 유지만 들어가나요?',
];

test('리뷰 회귀: 긍정형 ‘하나라도 들어가는가’ 문장만 통과하고, 부정형·둘 다·뜻이 바뀐 문장은 기존 문구로 돌린다', () => {
  for (const text of positives) assert.deepEqual(check_wording(text), { ok: true, text }, text);
  for (const text of rejected) assert.equal(check_wording(text).ok, false, text);
});

test('리뷰 회귀: 부정형 응답은 서버에서 실패, 화면은 기본 제목과 실패 안내', async () => {
  const reply = (value: unknown): WordingCaller => async () => value;
  assert.deepEqual(await resolve_wording({ key: 'k', model: 'm' }, reply(review_ok)), { status: 'ok', wording: review_ok });
  for (const text of [negative, '{구성품}에 육류나 동물성 유지가 없나요?', '{구성품}에 육류도 동물성 유지도 들어가나요?']) {
    const result = await resolve_wording({ key: 'k', model: 'm' }, reply(text));
    assert.equal(result.status, 'failed', text);
  }
  const product = two_parts();
  const meat = review_questions(product, 'sg', {}).find((q) => q.id === 'sg_meat_fat_1')!;
  const base_view = { title: '육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', source: 'base', notice: 'failed' };
  assert.deepEqual(wording_view(meat, product, { status: 'failed' }), base_view);
  // 서버 검사를 거치지 않은 응답이 화면에 와도 같은 검사로 막힌다
  assert.deepEqual(wording_view(meat, product, { status: 'ready', wording: negative }), base_view);
  assert.deepEqual(wording_view(meat, product, { status: 'ready', wording: review_ok }),
    { title: '육수 분말에 고기나 동물성 기름이 들어가나요?', source: 'ai', notice: 'ai' });
  assert.deepEqual(meat.options.map((o) => o.label), ['육류 또는 동물성 유지가 들어가요', '들어가지 않아요 (우유·달걀 등만)', '공급처에 확인할게요']);
});

// 화면과 같은 순서로 답하며 제목·안내·소량 질문 노출을 단계마다 기록한다.
function run_view(wording: string, steps: Step[]) {
  const product = two_parts();
  let input: ReviewInput = empty_input;
  const views: { id: string; title: string; source: string; notice: string | null }[] = [];
  const small_shown: boolean[] = [];
  for (const [id, label] of steps) {
    const questions = review_questions(product, 'sg', input.answers);
    small_shown.push(questions.some((q) => q.id === 'sg_small_amount'));
    const question = questions.find((q) => q.id === id)!;
    assert.ok(question, id);
    // 화면이 받는 상태: 검사를 통과하면 ready, 아니면 실패(get_wording이 던져 failed)
    const state = check_wording(wording).ok ? { status: 'ready', wording } as const : { status: 'failed' } as const;
    if (id.startsWith('sg_meat_fat_')) views.push({ id, ...wording_view(question, product, state) });
    input = apply_choice(input, id, question.options.find((o) => o.label === label)!.value);
  }
  const finish = review_questions(product, 'sg', input.answers);
  small_shown.push(finish.some((q) => q.id === 'sg_small_amount'));
  const sfa = sfa_meat_fat_finding(product, input.answers);
  const rows = build_checklist(sg, product, input.answers, input.texts).flatMap((group) => group.rows);
  return { views, result: {
    small_shown, answers: input.answers, unanswered: finish.filter((q) => !input.answers[q.id]).length,
    sfa: { status: sfa.status, title: sfa.title, documents: sfa.documents, follow_ups: sfa.follow_ups },
    rows: rows.map((row) => ({ id: row.id, status: row.status, documents: row.documents ?? null, follow_ups: row.follow_ups ?? [] })),
  } };
}

test('시연 문구의 ‘조금이라도’는 구성품의 포함 여부만 묻고 완제품 소량 판정은 답을 기다린다', async () => {
  const wording = '{구성품}에 고기나 동물성 기름이 조금이라도 들어가나요?';
  const reply = await resolve_wording({ key: 'k', model: 'm' }, async () => wording);
  assert.deepEqual(reply, { status: 'ok', wording });

  const steps: Step[] = [['sg_meat_fat_1', '육류 또는 동물성 유지가 들어가요']];
  const { views, result } = run_view(wording, steps);
  assert.equal(views[0].title, '육수 분말에 고기나 동물성 기름이 조금이라도 들어가나요?');
  assert.equal(views[0].notice, 'ai');
  assert.deepEqual(result, run_view(negative, steps).result);
  assert.deepEqual(result.small_shown, [false, true]);
  assert.equal(result.answers.sg_small_amount, undefined);
  assert.equal(result.sfa.status, '판정 대기');
  assert.equal(result.sfa.documents.length, 0);
});

for (const item of cases) {
  test(`리뷰 회귀: 정상 AI 문구와 부정형 거부(기본 질문)에서 같은 답 → 같은 결과: ${item.name}`, () => {
    const ok = run_view(review_ok, item.steps);
    const fallback = run_view(negative, item.steps);
    assert.deepEqual(ok.views.map((v) => [v.source, v.notice]), [['ai', 'ai'], ['ai', 'ai']]);
    assert.deepEqual(ok.views.map((v) => v.title), ['육수 분말에 고기나 동물성 기름이 들어가나요?', '크림 토핑에 고기나 동물성 기름이 들어가나요?']);
    assert.deepEqual(fallback.views.map((v) => [v.source, v.notice]), [['base', 'failed'], ['base', 'failed']]);
    assert.deepEqual(fallback.views.map((v) => v.title), ['육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', '크림 토핑의 동물성 원료에 육류나 동물성 유지가 들어가나요?']);
    // 소량 질문 노출 여부(단계별), 답, SFA 판정·준비자료·남은 확인 사항, 체크리스트 행이 같다
    assert.deepEqual(fallback.result, ok.result);
    assert.equal(ok.result.sfa.status, item.sfa);
    assert.equal(ok.result.sfa.documents.length, item.documents);
    assert.equal(ok.result.small_shown.at(-1), item.sfa === '필수');
    assert.equal(ok.result.unanswered, 0);
  });
}

// PR #21 재검토: 같은 공통 문구를 제품·구성품·전환마다 다시 요청하던 문제
import { sfa_wording_store } from '../src/features/regulations/sfa_wording_store.ts';

test('공통 문구 공유: 열린 화면에서 요청 1건, 진행 중 요청을 공유하고 성공 문구를 제품·구성품마다 이름만 바꿔 쓴다', async () => {
  const calls: { resolve: (text: string) => void; signal: AbortSignal }[] = [];
  const store = sfa_wording_store((signal) => new Promise((resolve) => { calls.push({ resolve, signal }); }));
  let notified = 0;
  store.subscribe(() => { notified++; });
  assert.deepEqual(store.snapshot(), { status: 'waiting' });
  store.need(); // 제품 A의 대상 질문이 처음 보임
  for (let i = 0; i < 7; i++) store.need(); // 진행 중 A ↔ B 전환 7번
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false); // 전환해도 공유 요청은 취소하지 않음
  calls[0].resolve(review_ok);
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(store.snapshot(), { status: 'ready', wording: review_ok });
  const snap = store.snapshot();
  for (let i = 0; i < 7; i++) store.need(); // 성공 후 전환 7번
  assert.equal(calls.length, 1);
  assert.equal(store.snapshot(), snap); // 같은 스냅샷(다시 그릴 필요 없음)
  assert.ok(notified >= 2);
  // 두 제품, 구성품 3개씩: 같은 문구에 각자의 구성품 이름
  const a = fixture([{ name: 'A 소고기 고명', animal: '있음' }, { name: 'A 닭 육수', animal: '있음' }, { name: 'R$&D 소스', animal: '있음' }]);
  const b = fixture([{ name: 'B 소고기 고명', animal: '있음' }, { name: 'B 닭 육수', animal: '있음' }, { name: 'B 버터 소스', animal: '있음' }]);
  const titles = (p: ReturnType<typeof fixture>) => review_questions(p, 'sg', {}).filter((q) => q.id.startsWith('sg_meat_fat_'))
    .map((q) => wording_view(q, p, store.snapshot())).map((v) => `${v.source}:${v.notice}:${v.title}`);
  assert.deepEqual(titles(a), ['ai:ai:A 소고기 고명에 고기나 동물성 기름이 들어가나요?', 'ai:ai:A 닭 육수에 고기나 동물성 기름이 들어가나요?', 'ai:ai:R$&D 소스에 고기나 동물성 기름이 들어가나요?']);
  assert.deepEqual(titles(b), ['ai:ai:B 소고기 고명에 고기나 동물성 기름이 들어가나요?', 'ai:ai:B 닭 육수에 고기나 동물성 기름이 들어가나요?', 'ai:ai:B 버터 소스에 고기나 동물성 기름이 들어가나요?']);
  // 프랑스·대상 질문 없음: 공유 문구가 있어도 안내 없음
  for (const q of review_questions(a, 'fr', {})) assert.equal(wording_view(q, a, store.snapshot()).notice, null, q.id);
});

test('공통 문구 공유: 실패는 이 화면에서 다시 요청하지 않고 기본 질문, 화면을 닫으면 진행 중 요청만 취소(실패로 남기지 않음)', async () => {
  let calls = 0;
  const failing = sfa_wording_store(async () => { calls++; throw new Error('wording_unavailable'); });
  failing.need();
  await Promise.resolve(); await Promise.resolve();
  assert.deepEqual(failing.snapshot(), { status: 'failed' });
  failing.need(); failing.need();
  assert.equal(calls, 1);
  const product = two_parts();
  const meat = review_questions(product, 'sg', {}).find((q) => q.id === 'sg_meat_fat_1')!;
  assert.deepEqual(wording_view(meat, product, failing.snapshot()),
    { title: '육수 분말의 동물성 원료에 육류나 동물성 유지가 들어가나요?', source: 'base', notice: 'failed' });

  type Pending = { resolve: (t: string) => void; reject: (e: Error) => void; signal: AbortSignal };
  const settle = async () => { for (let i = 0; i < 3; i++) await Promise.resolve(); };

  // 닫을 때 취소된 요청이 늦게 실패해도 실패로 남기지 않는다
  const aborted: Pending[] = [];
  const closed = sfa_wording_store((signal) => new Promise((resolve, reject) => { aborted.push({ resolve, reject, signal }); }));
  closed.need();
  closed.close(); // 규제 화면을 떠남
  assert.equal(aborted[0].signal.aborted, true);
  aborted[0].reject(new Error('AbortError'));
  await settle();
  assert.deepEqual(closed.snapshot(), { status: 'waiting' }); // 실패 안내 없음

  // 취소된 이전 요청이 아직 대기 중일 때 새 요청을 시작하고, 이전 응답이 먼저 성공해도 반영하지 않는다
  const pending: Pending[] = [];
  const closing = sfa_wording_store((signal) => new Promise((resolve, reject) => { pending.push({ resolve, reject, signal }); }));
  closing.need();
  closing.close(); // 이전 요청 취소(응답은 아직 오지 않음)
  closing.need(); // 다시 열어 새 요청
  assert.equal(pending.length, 2);
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(pending[1].signal.aborted, false);
  pending[0].resolve(good); // 이전 요청의 늦은 성공이 먼저 도착
  await settle();
  assert.deepEqual(closing.snapshot(), { status: 'waiting' });
  pending[1].resolve(review_ok); // 새 응답만 반영
  await settle();
  assert.deepEqual(closing.snapshot(), { status: 'ready', wording: review_ok });
});
