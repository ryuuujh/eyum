// PR #35 후속 마지막 항목(2026-12-06): 같은 이름 구성품의 순서가 바뀐 뒤 ‘이어서 검토 → 답변 수정’의 질문 문구.
//   - 편집 화면: 지금 제품 관리 순서의 번호로 질문 제목·구성품 표시를 만든다(question_title, 구성품 ID 기준).
//   - 저장 이력: 답한 순간의 문장과 출처를 그대로 남긴다(history_title). 답을 실제로 바꿀 때만 그때 편집 화면의 문장으로 갱신한다.
// 모든 제품은 가상 시험 입력이고 모델은 모의 함수다(외부 호출 없음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_reorder_wording_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input, shown_wording, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { edit_target, open_target, question_position, type ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { build_fact_sheet } from '../src/features/regulations/sg_rule_engine.ts';
import { resolve_pick, type PickCaller } from '../src/features/regulations/sg_next_question.ts';
import { history_title, question_title, type ChosenPick } from '../src/features/regulations/question_title.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const env = { key: 'test-key', model: 'mock-model' };

type Part = { id: string; name: string };
// 이름·원재료·중량이 같은 구성품들(동물성 원료 ‘있음’ 확인됨). 순서는 배열 순서다(제품 관리 화면 순서).
function product(parts: Part[], code = 'test-twin-sauce', name = '시험 매운 소스 세트') {
  const fields: any[] = [];
  for (const part of parts) {
    fields.push({ key: `component.${part.id}.animal_ingredient`, scope: 'component', component_id: part.id, component: part.name, field: 'animal_ingredient',
      value: '있음', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
    fields.push({ key: `component.${part.id}.ingredients`, scope: 'component', component_id: part.id, component: part.name, field: 'ingredients',
      value: '원재료', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  }
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country', value: '대한민국',
    status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  const components = parts.map((part) => ({ id: part.id, name: part.name, amount: 50, unit: 'g', quantity: 1,
    ingredients: [{ name: '원료', allergens: [], children: [] }] }));
  return read_product({ code, name_ko: name, components, fields });
}
type P = ReturnType<typeof product>;

const ai_template = '{대상}에 계란이 원료로 쓰이나요?';
// 모의 모델: 달걀 원료 사실의 대상(c1·c2)을 고르고 의미 검증을 통과하는 AI 문장을 보낸다.
const model_says = (target: string): PickCaller => async ({ input }) => {
  const fact = JSON.parse(input).open_facts.find((item: any) => item.fact_id === 'egg_ingredient' && item.target === target);
  return { ...fact.choices[0], fact_id: 'egg_ingredient', target, question: ai_template };
};
const question = (p: P, input: ReviewInput, id: string) => review_questions(p, 'sg', input.answers).find((q) => q.id === id)!;
// 화면 QuestionCard와 같은 경로: 편집 카드 제목(TitleView)으로 답을 고른다(그 순간 제목·출처·템플릿이 기록된다).
function answer(p: P, input: ReviewInput, id: string, value: string, chosen: ChosenPick = null, chosen_id: string | null = null) {
  const view = question_title(question(p, input, id), input, chosen, chosen_id, p);
  return apply_choice(input, id, value as any, { text: view.title, by: view.source, ...(view.template ? { template: view.template } : {}) });
}
// 편집 카드(화면): 질문 제목, 구성품 표시(kicker = question.label), 답
function card(p: P, input: ReviewInput, id: string) {
  const q = question(p, input, id);
  const view = question_title(q, input, null, null, p);
  return { title: view.title, label: q.label, source: view.source, answer: input.answers[id] };
}
// 결과 저장(화면 save_result와 같은 함수) → DB JSON → 내 검토 이력
const save = (p: P, input: ReviewInput): ReviewSnapshot => parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(sg, p, input.answers, input.texts,
  (q) => history_title(q, input, null, null, p), (q) => shown_wording(input, q.id)?.by ?? 'unrecorded'))))!;
const entry = (snapshot: ReviewSnapshot, label_part: string) => snapshot.answers.filter((item) => item.label.includes('달걀 원료') && item.label.includes(label_part));
// 자동 임시저장 → 새로고침 → 이어서 검토(실제 초안 형식·복원 함수)
function resume(p: P, input: ReviewInput, flow: ReviewFlow, at = '2026-12-06T01:00:00Z') {
  const draft = JSON.parse(JSON.stringify({ ...encode_draft(p, 'sg', input, flow), seq: 1, client: 'x' }));
  return restore_drafts(p, [{ country: 'sg', draft, updated_at: at }]);
}

// 순서 [A, B]에서 A는 AI 문구로 ‘예’, B는 기본 문구로 ‘아니오’. 육류·유지는 둘 다 기본 문구로 ‘아니오’.
async function answered_twins(name = '소스 (매운맛)') {
  const ab = product([{ id: 'A', name }, { id: 'B', name }]);
  const ba = product([{ id: 'B', name }, { id: 'A', name }]);
  let input = answer(ab, empty_input, 'sg_meat_fat_A', 'no');
  input = answer(ab, input, 'sg_meat_fat_B', 'no');
  const result = await resolve_pick(build_fact_sheet(ab, input.answers), env, model_says('c1'));
  assert.equal(result.status === 'ok' && result.pick.wording, 'ai', '의미 검증을 통과한 AI 문구');
  const chosen: ChosenPick = result.status === 'ok' ? { pick: result.pick, by: result.by } : null;
  input = answer(ab, input, 'sg_egg_A', 'yes', chosen, 'sg_egg_A');
  input = answer(ab, input, 'sg_egg_B', 'no');
  const flow: ReviewFlow = { reached: 'result', view: 'result', current: 'sg_egg_B', index: 3, trail: ['sg_meat_fat_A', 'sg_meat_fat_B', 'sg_egg_A', 'sg_egg_B'] };
  return { ab, ba, input, flow, a1: ab.parts[0].label, b2: ab.parts[1].label };
}

test('재정렬 후 편집: [A, B]에 답·저장 → [B, A] → 이어서 검토 → 답변 수정. A 카드는 현재 2번·A의 답, B 카드는 현재 1번·B의 답', async () => {
  const { ab, ba, input, flow, a1, b2 } = await answered_twins();
  assert.equal(a1, '소스 (매운맛) 1번 (50 g × 1)');
  const before = save(ab, input);
  assert.deepEqual(entry(before, '1번').map((item) => [item.question, item.answer, item.wording]), [[`${a1}에 계란이 원료로 쓰이나요?`, '달걀이 들어가요', 'ai']]);

  const restored = resume(ba, input, flow);
  const now = restored.input;
  assert.equal(now.answers.sg_egg_A, 'yes');
  assert.equal(now.answers.sg_egg_B, 'no');
  const a2 = ba.parts[1].label;
  const b1 = ba.parts[0].label;
  assert.deepEqual([a2, b1], ['소스 (매운맛) 2번 (50 g × 1)', '소스 (매운맛) 1번 (50 g × 1)']);
  // ‘답변 수정’(모두 답했으면 첫 질문) → 체크리스트·질문 버튼으로 A를 연다
  const qs = review_questions(ba, 'sg', now.answers);
  // A의 ‘예’로 생긴 A의 후속 질문(지단 형태)이 첫 미답 질문 → 그 질문도 지금 2번으로 보인다
  assert.equal(edit_target(qs, now.answers), 'q_sg_egg_item_A');
  assert.ok(question_title(question(ba, now, 'sg_egg_item_A'), now, null, null, ba).title.startsWith('소스 (매운맛) 2번'));
  const open_a = open_target(restored.flows.sg!, qs, 'q_sg_egg_A')!;
  assert.equal(open_a.flow.current, 'sg_egg_A');
  const a = card(ba, now, 'sg_egg_A');
  assert.deepEqual(a, { title: `${a2}에 계란이 원료로 쓰이나요?`, label: `${a2} · 구성품의 달걀 원료 유무 · 싱가포르 SFA`, source: 'ai', answer: 'yes' },
    'A: 제목·구성품 표시 모두 지금 2번, 답은 A의 ‘예’, 출처는 답할 때의 AI 문구');
  const b = card(ba, now, 'sg_egg_B');
  assert.equal(b.title, question(ba, now, 'sg_egg_B').title, 'B: 지금 기본 제목');
  assert.ok(b.title.startsWith(b1) && b.label.startsWith(b1), 'B: 제목·구성품 표시 모두 지금 1번');
  assert.deepEqual([b.source, b.answer], ['base', 'no']);
  // 카드 위 ‘질문 n/N’은 방문 순서(구성품 번호와 별개): A의 달걀 질문은 세 번째로 연 질문
  assert.deepEqual(question_position(open_a.flow, qs, true), { no: 3, total: qs.length });
  // 기록 자체는 답한 순간 그대로(현재 번호로 덮어쓰지 않음)
  assert.equal(now.shown!.sg_egg_A!.text, `${a1}에 계란이 원료로 쓰이나요?`);
  assert.equal(now.shown!.sg_egg_B!.text, `${b2}에 달걀(계란·메추리알 등 가금류의 알)이 원료로 들어가나요?`);
});

test('보기만 한 경우: 재정렬 → 질문 열고 닫기(같은 답 다시 고르기) → 자동 임시저장 → 새로고침 → 결과 저장 → 이력. 편집 화면은 현재 번호, 이력은 답한 당시 문구·출처', async () => {
  const { ba, input, flow, a1, b2 } = await answered_twins();
  let now = resume(ba, input, flow).input;
  const qs = review_questions(ba, 'sg', now.answers);
  let moved = open_target(flow, qs, 'q_sg_egg_A')!.flow;
  // 같은 답을 다시 고르면(화면 onChange가 불려도) 입력은 그대로
  assert.equal(answer(ba, now, 'sg_egg_A', 'yes'), now);
  moved = open_target(moved, qs, 'q_sg_egg_B')!.flow;
  assert.equal(answer(ba, now, 'sg_egg_B', 'no'), now);
  // 자동 임시저장 → 새로고침 두 번(초안이 다시 저장돼도 기록이 바뀌지 않는다)
  now = resume(ba, now, moved, '2026-12-06T02:00:00Z').input;
  now = resume(ba, now, moved, '2026-12-06T03:00:00Z').input;
  assert.equal(card(ba, now, 'sg_egg_A').title, `${ba.parts[1].label}에 계란이 원료로 쓰이나요?`, '편집 화면은 현재 2번');
  assert.ok(card(ba, now, 'sg_egg_B').title.startsWith(ba.parts[0].label), '편집 화면은 현재 1번');
  const saved = save(ba, now);
  const rows = saved.answers.filter((item) => item.label.includes('달걀 원료')).map((item) => [item.question, item.answer, item.wording]);
  assert.deepEqual(rows, [
    // 이력 순서는 지금 질문 순서(B, A). 문장은 답한 당시(B=2번 기본, A=1번 AI)
    [`${b2}에 달걀(계란·메추리알 등 가금류의 알)이 원료로 들어가나요?`, '달걀이 들어가지 않아요', 'base'],
    [`${a1}에 계란이 원료로 쓰이나요?`, '달걀이 들어가요', 'ai'],
  ]);
  const meat = saved.answers.filter((item) => item.label.includes('동물성 원료 종류')).map((item) => item.question.slice(0, '소스 (매운맛) 1번'.length));
  assert.deepEqual(meat, ['소스 (매운맛) 2번', '소스 (매운맛) 1번'], '육류·유지(기본 문구)도 답한 당시 문장');
});

test('답을 바꾼 경우: 재정렬 후 A만 ‘아니오’로 → 새 이력에서 A만 방금 본 2번 문구(AI)로 갱신. B 기록·재정렬 전 이력은 그대로', async () => {
  const { ab, ba, input, flow, a1, b2 } = await answered_twins();
  const old_saved = JSON.stringify(save(ab, input));
  let now = resume(ba, input, flow).input;
  const shown_view = card(ba, now, 'sg_egg_A');
  now = answer(ba, now, 'sg_egg_A', 'no');
  assert.deepEqual(now.shown!.sg_egg_A, { text: shown_view.title, by: 'ai', template: ai_template }, '바꾼 순간 편집 화면의 제목·출처');
  now = resume(ba, now, flow, '2026-12-06T04:00:00Z').input;   // 자동 임시저장·새로고침
  const saved = save(ba, now);
  const a = entry(saved, ba.parts[1].label)[0];
  assert.deepEqual([a.question, a.answer, a.wording], [`${ba.parts[1].label}에 계란이 원료로 쓰이나요?`, '달걀이 들어가지 않아요', 'ai']);
  const b = saved.answers.find((item) => item.label.includes('달걀 원료') && item.question.startsWith(b2))!;
  assert.deepEqual([b.answer, b.wording], ['달걀이 들어가지 않아요', 'base'], 'B는 답한 당시(2번) 기본 문장 그대로');
  assert.equal(JSON.stringify(save(ab, input)), old_saved, '재정렬 전 이력은 그대로');
  assert.ok(old_saved.includes(`${a1}에 계란이 원료로 쓰이나요?`));
});

test('문구·호환성: 이름 자체에 ‘1번’·괄호가 있는 구성품, 기본 문구로 답한 A, 템플릿 없는 AI 기록(12-05 초안), 문구 기록 없는 구형 초안', async () => {
  // 원래 이름에 ‘1번’과 괄호: 저장 문장을 정규식으로 고치지 않으므로 이름은 그대로, 붙는 번호만 지금 순서
  const odd = await answered_twins('소스 1번 (매운맛)');
  assert.equal(odd.a1, '소스 1번 (매운맛) 1번 (50 g × 1)');
  const odd_now = resume(odd.ba, odd.input, odd.flow).input;
  assert.equal(card(odd.ba, odd_now, 'sg_egg_A').title, '소스 1번 (매운맛) 2번 (50 g × 1)에 계란이 원료로 쓰이나요?');
  assert.ok(card(odd.ba, odd_now, 'sg_egg_B').title.startsWith('소스 1번 (매운맛) 1번 (50 g × 1)에 달걀'));
  assert.equal(entry(save(odd.ba, odd_now), '2번')[0].question, '소스 1번 (매운맛) 1번 (50 g × 1)에 계란이 원료로 쓰이나요?', 'A 이력은 당시 문장');

  // 기본 문구로 답한 A: 편집 화면은 지금 기본 제목(2번), 이력은 당시 기본 제목(1번)
  const ab = product([{ id: 'A', name: '소스 (매운맛)' }, { id: 'B', name: '소스 (매운맛)' }]);
  const ba = product([{ id: 'B', name: '소스 (매운맛)' }, { id: 'A', name: '소스 (매운맛)' }]);
  const base_a = answer(ab, empty_input, 'sg_meat_fat_A', 'yes');
  const flow: ReviewFlow = { reached: 'traits', view: 'traits', current: 'sg_meat_fat_A', index: 0, trail: ['sg_meat_fat_A'] };
  const base_now = resume(ba, base_a, flow).input;
  assert.deepEqual(card(ba, base_now, 'sg_meat_fat_A'), { title: question(ba, base_now, 'sg_meat_fat_A').title, label: question(ba, base_now, 'sg_meat_fat_A').label,
    source: 'base', answer: 'yes' });
  assert.ok(card(ba, base_now, 'sg_meat_fat_A').title.startsWith('소스 (매운맛) 2번'));
  const base_saved = save(ba, base_now).answers.find((item) => item.label.startsWith('소스 (매운맛) 2번'))!;
  assert.ok(base_saved.question.startsWith('소스 (매운맛) 1번') && base_saved.wording === 'base');

  // 템플릿 없는 AI 기록(2026-12-05 형식 초안): 편집은 지금 기본 제목(과거 AI 문장을 고쳐 쓰지 않음), 이력은 기록 문장·ai 그대로
  const twins = await answered_twins();
  const draft = JSON.parse(JSON.stringify({ ...encode_draft(twins.ab, 'sg', twins.input, twins.flow), seq: 1, client: 'x' }));
  for (const item of draft.shown) delete item.template;
  const legacy = restore_drafts(twins.ba, [{ country: 'sg', draft, updated_at: '2026-12-05T09:00:00Z' }]).input;
  assert.deepEqual(legacy.shown!.sg_egg_A, { text: `${twins.a1}에 계란이 원료로 쓰이나요?`, by: 'ai' });
  const legacy_card = card(twins.ba, legacy, 'sg_egg_A');
  assert.deepEqual([legacy_card.title, legacy_card.source], [question(twins.ba, legacy, 'sg_egg_A').title, 'base']);
  assert.ok(legacy_card.title.startsWith('소스 (매운맛) 2번') && !legacy_card.title.includes('1번'));
  assert.deepEqual(entry(save(twins.ba, legacy), '2번').map((item) => [item.question, item.wording]), [[`${twins.a1}에 계란이 원료로 쓰이나요?`, 'ai']]);
  // 그 상태에서 답을 바꾸면 그때 보인 기본 제목(2번)·base로 기록
  const changed = answer(twins.ba, legacy, 'sg_egg_A', 'no');
  assert.deepEqual(changed.shown!.sg_egg_A, { text: legacy_card.title, by: 'base' });

  // 문구 기록 없는 구형 v2 초안: 편집은 지금 기본 제목, 이력은 지금 기본 제목 + unrecorded(AI 문구 추정 없음)
  const old = JSON.parse(JSON.stringify(encode_draft(twins.ab, 'sg', twins.input, twins.flow)));
  delete old.shown; delete old.flow.trail;
  const older = restore_drafts(twins.ba, [{ country: 'sg', draft: old, updated_at: '2026-12-01T00:00:00Z' }]).input;
  assert.equal(older.shown, undefined);
  assert.equal(card(twins.ba, older, 'sg_egg_A').title, question(twins.ba, older, 'sg_egg_A').title);
  const old_entry = entry(save(twins.ba, older), '2번')[0];
  assert.deepEqual([old_entry.question, old_entry.wording], [question(twins.ba, older, 'sg_egg_A').title, 'unrecorded']);
});
