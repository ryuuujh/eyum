// PR #35 병합 후속(2026-12-05) 회귀 시험. 모든 제품은 가상 시험 입력이고 모델은 모의 함수다(외부 호출 없음).
//   ① 육류·동물성 유지 사실: AI가 사실·대상을 골라도 화면 문장은 검토된 질문, 저장 이력의 문구 출처도 실제 표시 문장과 같다.
//   ② 제품 관리 확인값 충돌(동물성 원료 ‘없음 · 확인됨’ + ‘확인됨’ 원재료의 알류 표시): 구성품 ID별로 감지해 ‘판정 대기 · 제품 정보 불일치’.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_pr35_followup_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist, checklist_split, row_waiting_questions } from '../src/features/regulations/checklist.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input, shown_wording, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { question_title } from '../src/features/regulations/question_title.ts';
import { build_fact_sheet, check_pick, fact_question_id, model_template, open_facts } from '../src/features/regulations/sg_rule_engine.ts';
import { resolve_pick, type PickCaller } from '../src/features/regulations/sg_next_question.ts';
import { sg_facts } from '../src/features/regulations/sg_rules.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const env = { key: 'test-key', model: 'mock-model' };

// 구성품: 동물성 원료 칸(확인됨 값 또는 미확인), 원재료 칸 상태(확인됨/미확인), 원재료 트리의 알류 표시
type Part = { id: string; name: string; animal: '있음' | '없음' | null; ingredients?: 'confirmed' | 'missing'; egg_allergen?: boolean; tree?: string };
function product(parts: Part[], code: string, name: string) {
  const fields: any[] = [];
  for (const part of parts) {
    const status = part.ingredients ?? 'confirmed';
    fields.push({ key: `component.${part.id}.animal_ingredient`, scope: 'component', component_id: part.id, component: part.name, field: 'animal_ingredient',
      value: part.animal, status: part.animal ? 'confirmed' : 'missing', status_label: part.animal ? '확인됨' : '미확인', usable: !!part.animal, wait_label: null });
    fields.push({ key: `component.${part.id}.ingredients`, scope: 'component', component_id: part.id, component: part.name, field: 'ingredients',
      value: part.tree ?? '원재료', status, status_label: status === 'confirmed' ? '확인됨' : '미확인', usable: status === 'confirmed', wait_label: null });
  }
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country', value: '대한민국',
    status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  const components = parts.map((part) => ({ id: part.id, name: part.name, amount: 50, unit: 'g', quantity: 1,
    ingredients: [{ name: part.tree ?? '원료', allergens: part.egg_allergen ? ['알류'] : [], children: [] }] }));
  return read_product({ code, name_ko: name, components, fields });
}
type P = ReturnType<typeof product>;
const rows = (p: P, answers: Record<string, any> = {}) => build_checklist(sg, p, answers).flatMap((group) => group.rows);
const row = (p: P, id: string, answers: Record<string, any> = {}) => rows(p, answers).find((item) => item.id === id)!;
const shape = (p: P, answers: Record<string, any>) => rows(p, answers).map(({ id, status, wait_kind, documents }) => ({ id, status, wait_kind, docs: documents?.map((doc) => doc.id) }));

// ───────── ① 육류·동물성 유지 질문 문장 ─────────
const chicken = () => product([{ id: 'k-noodle', name: '면', animal: '없음' }, { id: 'k-oil', name: '닭기름 소스', animal: '있음' }], 'test-chicken-oil', '시험 닭기름 면');
// 식물성 기름만 든 소스(동물성 원료는 우유라 ‘있음’으로 확인됨, 기름은 대두유)
const veg_oil = () => product([{ id: 'v-noodle', name: '면', animal: '없음' }, { id: 'v-sauce', name: '우유 크림 소스(대두유)', animal: '있음' }], 'test-veg-oil', '시험 대두유 크림면');
const model_says = (question: string, fact_id = 'meat_or_animal_fat', target = 'c2'): PickCaller => async ({ input }) => {
  const fact = JSON.parse(input).open_facts.find((item: any) => item.fact_id === fact_id && item.target === target);
  return { ...fact.choices[0], fact_id, target, question };
};
// 서버 선택 → 화면 재검사(use_sg_pick.ts get_pick과 같은 check_pick) → 화면 제목(question_title, 화면 컴포넌트와 같은 함수)
async function shown(p: P, call: PickCaller, answers: Record<string, any> = {}) {
  const sheet = build_fact_sheet(p, answers);
  const result = await resolve_pick(sheet, env, call);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') throw new Error('no pick');
  const again = check_pick(sheet, result.pick);
  assert.ok(again.ok);
  const chosen = { pick: again.pick, by: result.by };
  const id = fact_question_id(p, chosen.pick.fact_id, chosen.pick.target)!;
  const question = review_questions(p, 'sg', answers).find((item) => item.id === id)!;
  const view = question_title(question, { ...empty_input, answers }, chosen, id, p);
  return { result, question, view };
}
const wrong_sentences = [
  '{대상}에 육류나 식물성 기름이 들어가나요?',
  '{대상}에 육류나 기름이 들어가나요?',
  '{대상}에 육류나 동물성 기름이 주원료로 들어가나요?',
  '{대상}에 육류와 동물성 지방이 모두 들어가나요?',
  '{대상}에 육류나 동물성 기름이 없는 제품인가요?',
];

test('① 실제 resolve_pick + 모의 모델: 뜻이 다른 다섯 문장은 화면에 그대로 나오지 않고, 같은 사실·대상의 검토된 질문이 나온다(질문 ID·대상·선택지 유지, 문구 출처 base)', async () => {
  const p = chicken();
  const label = p.parts[1].label;
  for (const text of wrong_sentences) {
    const { result, question, view } = await shown(p, model_says(text));
    if (result.status !== 'ok') continue;
    assert.deepEqual([result.by, result.pick.fact_id, result.pick.target, result.pick.wording], ['ai', 'meat_or_animal_fat', 'c2', 'reviewed'], text);
    assert.equal(result.pick.question, model_template(sg_facts.meat_or_animal_fat), `${text}: 서버가 보내는 문장도 검토된 질문`);
    assert.equal(question.id, 'sg_meat_fat_k-oil', '질문 ID는 사실 + 구성품 ID 그대로');
    assert.notEqual(view.title, text.replace('{대상}', label), `${text}: 모델 문장이 화면 제목이 아님`);
    assert.equal(view.title, `${label}의 동물성 원료에 육류나 동물성 지방·기름 중 하나라도 들어가나요?`);
    // ㉠ 구성품 ㉡ 육류 또는 동물성 지방·기름 ㉢ 하나라도 — 주원료·함량·소량·식물성은 섞지 않는다
    assert.doesNotMatch(view.title, /식물성|주원료|함량|소량|모두|없는/);
    assert.deepEqual([view.source, view.notice, view.reviewed], ['base', 'ai', true], 'AI가 고른 사실이지만 문장은 검토된 문구 → 저장 출처 base');
    assert.deepEqual(question.options, sg_facts.meat_or_animal_fat.options, '선택지 그대로');
    assert.match(question.options.find((option) => option.value === 'yes')!.label, /하나라도 들어가요/);
    // 답하면 실제로 표시한 문장이 그 출처와 함께 저장되고, 이력에서도 AI 생성 문구로 보이지 않는다
    const input = apply_choice(empty_input, question.id, 'yes', { text: view.title, by: view.source });
    const saved = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(sg, p, input.answers, input.texts,
      (item) => shown_wording(input, item.id)?.text ?? item.title, (item) => shown_wording(input, item.id)?.by ?? 'unrecorded'))))!;
    const entry = saved.answers.find((item) => item.label.includes('동물성 원료 종류'))!;
    assert.deepEqual([entry.question, entry.wording], [view.title, 'base'], text);
  }
  // 대조: AI 문장을 쓰는 사실(달걀 원료)에서 의미 검증을 통과한 문장은 그대로 보이고 출처 ai
  const egg = await shown(p, model_says('{대상}에 계란이 원료로 쓰이나요?', 'egg_ingredient'), { 'sg_meat_fat_k-oil': 'no' });
  assert.deepEqual([egg.view.title, egg.view.source], [`${label}에 계란이 원료로 쓰이나요?`, 'ai']);
});

test('① 닭기름 소량 → 검토된 질문에 ‘예’ → 완제품 소량 확인 질문으로 이어지고, 한 번의 답으로 소량 사례 해당을 확정하지 않는다', async () => {
  const p = chicken();
  const { question } = await shown(p, model_says('{대상}에 육류나 식물성 기름이 들어가나요?'));
  const answers = { [question.id]: 'yes' };
  const qs = review_questions(p, 'sg', answers);
  assert.ok(qs.some((item) => item.id === 'sg_small_amount'), '후속: 완제품 소량 함유 사례 질문');
  assert.equal(answers.sg_small_amount, undefined);
  const before = row(p, 'sfa_meat_fat', answers);
  assert.equal(before.status, '판정 대기', '소량 사례 답 전에는 자동 확정하지 않음');
  assert.equal(before.documents, undefined);
  assert.equal(row(p, 'sfa_meat_fat', { ...answers, sg_small_amount: 'yes' }).documents!.length, 5, '소량 사례 ‘해당’을 따로 답해야 5종');
});

test('① 식물성 기름만 있는 소스 → 검토된 질문에 ‘아니오’ → 이 규칙의 SFA 자료 5종이 필수로 붙지 않는다', async () => {
  const p = veg_oil();
  const { question, view } = await shown(p, model_says('{대상}에 육류나 기름이 들어가나요?'));
  assert.doesNotMatch(view.title, /육류나 기름이/, '‘기름’만으로 묻는 모델 문장은 보이지 않음');
  assert.match(question.options.find((option) => option.value === 'no')!.label, /식물성 기름/);
  const answers = { [question.id]: 'no' };
  const meat = row(p, 'sfa_meat_fat', answers);
  assert.equal(meat.status, '해당 없음');
  assert.equal(meat.documents, undefined);
  assert.ok(!review_questions(p, 'sg', answers).some((item) => item.id === 'sg_small_amount'), '소량 질문도 없음');
});

test('① 잘못된 모델 문구 경로와 처음부터 검토된 문구 경로: 같은 답이면 화면 문장·후속 질문·체크리스트·저장 이력이 같다', async () => {
  const p = chicken();
  const wrong = await shown(p, model_says('{대상}에 육류나 동물성 기름이 주원료로 들어가나요?'));
  const reviewed = await shown(p, model_says(model_template(sg_facts.meat_or_animal_fat)));
  assert.equal(wrong.view.title, reviewed.view.title);
  assert.equal(wrong.question.id, reviewed.question.id);
  for (const small of ['yes', 'no', 'unknown']) {
    const run = (view: typeof wrong) => {
      let input: ReviewInput = apply_choice(empty_input, view.question.id, 'yes', { text: view.view.title, by: view.view.source });
      const next = review_questions(p, 'sg', input.answers).find((item) => item.id === 'sg_small_amount')!;
      input = apply_choice(input, next.id, small, { text: next.title, by: 'base' });
      return { input, questions: review_questions(p, 'sg', input.answers).map((item) => item.id), checklist: shape(p, input.answers),
        history: build_snapshot(sg, p, input.answers, input.texts, (item) => shown_wording(input, item.id)?.text ?? item.title,
          (item) => shown_wording(input, item.id)?.by ?? 'unrecorded').answers };
    };
    const a = run(wrong), b = run(reviewed);
    assert.deepEqual(a.input, b.input, small);
    assert.deepEqual(a.questions, b.questions, small);
    assert.deepEqual(a.checklist, b.checklist, small);
    assert.deepEqual(a.history, b.history, small);
  }
});

// ───────── ② 제품 관리 확인값 충돌 ─────────
const garnish = (animal: Part['animal'], extra: Partial<Part> = {}): Part => ({ id: 'g-egg', name: '지단 고명', animal, egg_allergen: true, ...extra });
const box = (part: Part, more: Part[] = []) => product([{ id: 'g-rice', name: '밥', animal: '없음' }, part, ...more], 'test-conflict-box', '시험 지단 도시락');
const conflict_text = /지단 고명의 ‘동물성 원료 없음’\(제품 관리 확인됨\)과 확인된 원재료의 ‘알류 포함’ 기록이 다릅니다\. 제품 관리에서 두 값을 확인해 주세요\./;

test('② 충돌(동물성 원료 없음 · 확인됨 + 확인된 원재료의 알류): read_product → 질문 생성 → build_checklist에서 구성품·두 값·재확인 안내, 가공란은 판정 대기 · 제품 정보 불일치', async () => {
  const p = box(garnish('없음'));
  assert.deepEqual(p.parts.map((part) => part.animal_egg_conflict), [false, true], '구성품 ID별 감지');
  // 질문: 충돌한 구성품은 묻지 않는다(검토자 답으로 덮어쓰지 않음). 모델도 부르지 않는다.
  assert.deepEqual(review_questions(p, 'sg', {}).map((q) => q.id), []);
  assert.deepEqual(open_facts(build_fact_sheet(p, {})), []);
  let called = 0;
  assert.deepEqual(await resolve_pick(build_fact_sheet(p, {}), env, async () => { called += 1; return null; }), { status: 'done' });
  assert.equal(called, 0);
  const egg = row(p, 'sfa_processed_egg');
  assert.equal(egg.status, '판정 대기', '해당 없음·필수로 바로 확정하지 않음');
  assert.equal(egg.wait_kind, 'conflict');
  assert.equal(egg.documents, undefined);
  assert.equal(egg.conflicts!.length, 1);
  assert.match(egg.conflicts![0], conflict_text);
  assert.match(egg.reason, conflict_text);
  assert.ok(egg.follow_ups!.some((item) => item.owner === '제품 담당자' && /지단 고명의 동물성 원료 칸\(없음 · 확인됨\)과 원재료의 알레르기 표시\(알류\)/.test(item.action)));
  assert.deepEqual(row_waiting_questions(egg, review_questions(p, 'sg', {})), [], '답으로 풀 질문이 없음');
  for (const id of ['animal', 'sfa_meat_fat']) {
    assert.deepEqual([row(p, id).status, row(p, id).wait_kind], ['판정 대기', 'conflict'], id);
    assert.match(row(p, id).conflicts![0], conflict_text);
  }
  // 기본 선적서류·국가 절차는 그대로 열린다
  for (const id of ['ci', 'pl', 'transport', 'ccp', 'uen', 'sfa']) assert.equal(row(p, id).status, '필수', id);
  assert.ok(checklist_split(rows(p))!.waiting.some((item) => item.id === 'sfa_processed_egg'));
  // 오래된 답(예: 충돌 전 초안)이 남아 있어도 확인값 충돌을 덮어쓰지 않는다
  const stale = { 'animal_g-egg': 'yes', 'sg_meat_fat_g-egg': 'no', 'sg_egg_item_g-egg': 'yes', 'sg_egg_preserved_g-egg': 'no', sg_egg_unit: 'yes' };
  assert.deepEqual([row(p, 'sfa_processed_egg', stale).status, row(p, 'sfa_processed_egg', stale).wait_kind], ['판정 대기', 'conflict']);
  assert.deepEqual(review_questions(p, 'sg', stale).map((q) => q.id), []);
});

test('② 대조: 동물성 원료 있음 + 확인된 알류는 기존 가공란 흐름, 없음 + 알류 근거 없음은 해당 없음, 미확인 원재료의 알류 표시는 충돌이 아니다', () => {
  const yes = box(garnish('있음'));
  assert.equal(yes.parts[1].animal_egg_conflict, false);
  assert.deepEqual(review_questions(yes, 'sg', {}).map((q) => q.id), ['sg_meat_fat_g-egg', 'sg_egg_item_g-egg'], '알류로 달걀 원료를 알아 형태부터 묻는다');
  assert.deepEqual([row(yes, 'sfa_processed_egg').status, row(yes, 'sfa_processed_egg').wait_kind, row(yes, 'sfa_processed_egg').conflicts], ['판정 대기', 'info', undefined]);
  const done = { 'sg_meat_fat_g-egg': 'no', 'sg_egg_item_g-egg': 'yes', 'sg_egg_preserved_g-egg': 'no', sg_egg_unit: 'yes' };
  assert.equal(row(yes, 'sfa_processed_egg', done).status, '필수');

  const none = box(garnish('없음', { egg_allergen: false }));
  assert.equal(none.parts[1].animal_egg_conflict, false);
  assert.deepEqual(review_questions(none, 'sg', {}).map((q) => q.id), []);
  assert.deepEqual([row(none, 'sfa_processed_egg').status, row(none, 'sfa_processed_egg').conflicts], ['해당 없음', undefined]);

  const unconfirmed = box(garnish('없음', { ingredients: 'missing' }));
  assert.equal(unconfirmed.parts[1].animal_egg_conflict, false, '원재료가 미확인이면 두 확인값 간 충돌이 아님');
  assert.deepEqual([row(unconfirmed, 'sfa_processed_egg').status, row(unconfirmed, 'sfa_processed_egg').wait_kind, row(unconfirmed, 'sfa_processed_egg').conflicts], ['해당 없음', undefined, undefined]);
  assert.equal(rows(unconfirmed).some((item) => item.conflicts), false);
});

// 같은 이름 ‘지단 고명’ 둘: A(g-a)는 충돌, B(g-b)는 동물성 원료 있음 + 확인된 알류
const twins = (a: Part['animal'], b_extra: Partial<Part> = {}, a_extra: Partial<Part> = {}) => product([
  { id: 'g-rice', name: '밥', animal: '없음' },
  { id: 'g-a', name: '지단 고명', animal: a, egg_allergen: true, ...a_extra },
  { id: 'g-b', name: '지단 고명', animal: '있음', egg_allergen: true, ...b_extra },
], 'test-conflict-twins', '시험 지단 두 고명 도시락');
const b_done = { 'sg_meat_fat_g-b': 'no', 'sg_egg_item_g-b': 'yes', 'sg_egg_preserved_g-b': 'no', sg_egg_unit: 'yes' };

test('② 같은 이름·다른 ID A·B 중 A만 충돌: B의 질문·답·준비 업무·서류는 유지되고 충돌 안내는 A만 가리킨다', () => {
  const p = twins('없음');
  assert.deepEqual(p.parts.map((part) => part.animal_egg_conflict), [false, true, false]);
  assert.deepEqual(review_questions(p, 'sg', {}).map((q) => q.id), ['sg_meat_fat_g-b', 'sg_egg_item_g-b'], 'B만 묻는다');
  assert.deepEqual(review_questions(p, 'sg', b_done).map((q) => q.id), ['sg_meat_fat_g-b', 'sg_egg_item_g-b', 'sg_egg_preserved_g-b', 'sg_egg_unit']);
  const egg = row(p, 'sfa_processed_egg', b_done);
  assert.equal(egg.status, '필수', 'B로 독립적으로 확인된 필수 항목 유지');
  assert.deepEqual(egg.documents!.map((doc) => [doc.id, doc.kind]), [['egg_health_certificate', 'submit'], ['egg_accredited_source', 'prep'], ['egg_label', 'prep']]);
  assert.match(egg.reason, /지단 고명 2번에 달걀이 자체 형태/);
  assert.equal(egg.conflicts!.length, 1);
  assert.match(egg.conflicts![0], /^지단 고명 1번의 ‘동물성 원료 없음’/);
  assert.ok(egg.follow_ups!.some((item) => item.action.startsWith('제출 서류:')) && egg.follow_ups!.some((item) => item.action.startsWith('준비 업무:')));
  assert.ok(egg.follow_ups!.some((item) => item.owner === '제품 담당자' && item.action.includes('지단 고명 1번')));
  assert.equal(row(p, 'sfa_meat_fat', b_done).wait_kind, 'conflict', '육류·유지는 A를 몰라 판정 대기 · 제품 정보 불일치');
  // 저장한 결과 이력은 저장 당시 상태(충돌 안내 포함)를 그대로 보존한다
  const saved = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(sg, p, b_done, {}))))!;
  const saved_egg = saved.groups.flatMap((group) => group.rows).find((item) => item.id === 'sfa_processed_egg')!;
  assert.deepEqual([saved_egg.status, saved_egg.conflicts], ['필수', egg.conflicts]);
});

test('② 충돌을 정정한 뒤 초안 복원: 안내가 풀리고 최신 사실로 다시 묻는다. 오래된 답은 살아나지 않고 B의 답은 유지, 저장 이력은 그대로', () => {
  const flow = { reached: 'traits', view: 'traits', current: 'sg_egg_item_g-b', index: 1 } as const;
  const roundtrip = (p: P, input: ReviewInput, at = '2026-12-05T03:00:00Z') => {
    const draft = JSON.parse(JSON.stringify({ ...encode_draft(p, 'sg', input, flow), seq: 1, client: 'x' }));
    return (next: P) => restore_drafts(next, [{ country: 'sg', draft, updated_at: at }]);
  };
  // 0) 충돌 전: A의 동물성 원료 칸이 미확인 → 알류로 ‘있음’. 검토자가 A·B 모두 답해 둔 초안
  const before = twins(null);
  const a_old = { 'sg_meat_fat_g-a': 'no', 'sg_egg_item_g-a': 'yes', 'sg_egg_preserved_g-a': 'no' };
  const input0: ReviewInput = { answers: { ...a_old, ...b_done }, texts: {} };
  assert.equal(row(before, 'sfa_processed_egg', input0.answers).status, '필수');
  const from0 = roundtrip(before, input0);
  // 1) 제품 관리에서 A를 ‘없음 · 확인됨’으로 입력 → 충돌. A의 옛 답은 쓰지 않고, B의 구성품 답은 유지
  const conflicted = twins('없음');
  const r1 = from0(conflicted);
  for (const id of Object.keys(a_old)) assert.equal(r1.input.answers[id], undefined, `${id}: 근거가 바뀐 A의 옛 답은 복원하지 않음`);
  for (const id of ['sg_meat_fat_g-b', 'sg_egg_item_g-b', 'sg_egg_preserved_g-b']) assert.equal(r1.input.answers[id], (b_done as any)[id], `${id}: B의 답 유지`);
  assert.equal(row(conflicted, 'sfa_processed_egg', r1.input.answers).conflicts!.length, 1);
  // 배합 근거가 바뀌어 완제품 질문(수입 단위)은 한 번 다시 묻는다(기존 규칙). 다시 답하면 B의 필수 서류가 그대로 돌아온다.
  assert.equal(r1.input.answers.sg_egg_unit, undefined);
  const answers1 = { ...r1.input.answers, sg_egg_unit: 'yes' };
  assert.equal(row(conflicted, 'sfa_processed_egg', answers1).status, '필수');
  const snapshot = JSON.parse(JSON.stringify(build_snapshot(sg, conflicted, answers1, {})));
  const from1 = roundtrip(conflicted, { answers: answers1, texts: {} }, '2026-12-05T04:00:00Z');
  // 2) 제품 관리에서 A를 ‘있음 · 확인됨’으로 정정 → 안내 해제, A는 최신 사실(달걀 원료 알고 있음)에 맞게 처음부터 묻는다
  const fixed = twins('있음');
  assert.equal(fixed.parts[1].animal_egg_conflict, false);
  for (const restored of [from1(fixed), from0(fixed)]) {
    const answers = restored.input.answers;
    for (const id of Object.keys(a_old)) assert.equal(answers[id], undefined, `${id}: 오래된 초안 답이 다시 살아나지 않음`);
    assert.equal(rows(fixed, answers).some((item) => item.conflicts), false, '충돌 안내 해제');
    const qs = review_questions(fixed, 'sg', answers).map((q) => q.id);
    assert.ok(qs.includes('sg_meat_fat_g-a') && qs.includes('sg_egg_item_g-a'), 'A의 질문을 다시 묻는다');
    assert.equal(answers['sg_egg_item_g-b'], 'yes', 'B의 답 유지');
    assert.equal(row(fixed, 'sfa_processed_egg', answers).status, '판정 대기', 'A의 답 전에는 A의 옛 답으로 판정하지 않음');
  }
  // 반대로 정정(알류 표시 삭제) → A는 동물성 원료 없음으로 판정
  const no_egg = twins('없음', {}, { egg_allergen: false, tree: '원료(알류 삭제)' });
  const r3 = from1(no_egg);
  assert.equal(rows(no_egg, r3.input.answers).some((item) => item.conflicts), false);
  assert.deepEqual(review_questions(no_egg, 'sg', { ...r3.input.answers, sg_egg_unit: 'yes' }).map((q) => q.id), ['sg_meat_fat_g-b', 'sg_egg_item_g-b', 'sg_egg_preserved_g-b', 'sg_egg_unit']);
  // 이미 저장한 결과 이력은 저장 당시(충돌 안내 포함) 그대로
  const saved = parse_snapshot(snapshot)!;
  assert.match(saved.groups.flatMap((group) => group.rows).find((item) => item.id === 'sfa_processed_egg')!.conflicts![0], /^지단 고명 1번의 ‘동물성 원료 없음’/);
});
