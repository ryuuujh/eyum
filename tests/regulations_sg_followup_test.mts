// 싱가포르 ‘AI 다음 질문’ 커밋 전 검토 4건의 회귀 시험(2026-12-05). 모든 제품은 가상 시험 입력이고 모델은 모의 함수다(외부 호출 없음).
//   ① 가공란 판정을 실제 수입 품목(독립 품목/조리된 식사의 구성품) 기준으로  ② AI 질문 문장과 사실·선택지의 의미 일치
//   ③ 질문 번호·이전·다음·체크리스트 버튼을 실제 방문 순서로  ④ 답할 때 보인 질문 문구를 저장 이력까지
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_followup_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input, shown_wording, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import {
  is_last_question, needs_pick, next_from_hs, next_question, previous_question, prune_trail, question_position, start_flow, type ReviewFlow,
} from '../src/features/regulations/review_flow.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { build_fact_sheet, check_pick, check_question, default_pick, fact_question_id } from '../src/features/regulations/sg_rule_engine.ts';
import { resolve_pick, type PickCaller } from '../src/features/regulations/sg_next_question.ts';
import { sg_facts, sg_sources } from '../src/features/regulations/sg_rules.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const env = { key: 'test-key', model: 'mock-model' };

type Part = { id: string; name: string; animal?: '있음' | '없음' | null; egg_allergen?: boolean };
function product(parts: Part[], code: string, name: string, made_in: string | null = '대한민국') {
  const fields: any[] = [];
  for (const part of parts) {
    const animal = part.animal ?? null;
    fields.push({ key: `component.${part.id}.animal_ingredient`, scope: 'component', component_id: part.id, component: part.name, field: 'animal_ingredient',
      value: animal, status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null });
    fields.push({ key: `component.${part.id}.ingredients`, scope: 'component', component_id: part.id, component: part.name, field: 'ingredients',
      value: '원재료', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  }
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country', value: made_in,
    status: made_in ? 'confirmed' : 'missing', status_label: made_in ? '확인됨' : '미확인', usable: !!made_in, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  const components = parts.map((part) => ({ id: part.id, name: part.name, amount: 50, unit: 'g', quantity: 1,
    ingredients: [{ name: '원료', allergens: part.egg_allergen ? ['알류'] : [], children: [] }] }));
  return read_product({ code, name_ko: name, components, fields });
}
type P = ReturnType<typeof product>;
const egg_row = (p: P, answers: Record<string, any>) => build_checklist(sg, p, answers).flatMap((g) => g.rows).find((r) => r.id === 'sfa_processed_egg')!;
// 독립 품목 가공란: 지단 단독 제품(구성품 하나, 원재료 알류 표시 확인됨)
const omelette = (made_in: string | null = '대한민국') => product([{ id: 'o-egg', name: '지단채', animal: null, egg_allergen: true }], 'test-omelette', '시험 지단채', made_in);
// 지단이 든 비빔 도시락
const bibim = () => product([
  { id: 'b-rice', name: '밥', animal: '없음' }, { id: 'b-egg', name: '지단 고명', animal: null, egg_allergen: true }, { id: 'b-sauce', name: '참기름 소스', animal: '없음' },
], 'test-bibim-box', '시험 비빔 도시락');
// 별도 포장 세트: 밥 + 별도 포장 삶은 달걀
const egg_set = () => product([{ id: 's-rice', name: '주먹밥', animal: '없음' }, { id: 's-egg', name: '별도 포장 삶은 달걀', animal: null, egg_allergen: true }],
  'test-egg-set', '시험 달걀 세트');
const form_yes = (p: P, target: string) => ({ [fact_question_id(p, 'meat_or_animal_fat', target)!]: 'no', [fact_question_id(p, 'egg_item_form', target)!]: 'yes',
  [fact_question_id(p, 'egg_salted_preserved', target)!]: 'no' });

// ───────── ① 가공란 ─────────
test('① 단독으로 수입하는 가공란 제품 + 적용 조건 확인 → 근거가 있는 위생증명서(제출 서류)와 준비 업무(시설 승인 확인·표시 준수)', () => {
  const p = omelette();
  const answers = { ...form_yes(p, 'c1'), sg_egg_unit: 'yes' };
  const row = egg_row(p, answers);
  assert.equal(row.status, '필수');
  const by_kind = (kind: string) => row.documents!.filter((doc) => doc.kind === kind).map((doc) => doc.id);
  assert.deepEqual(by_kind('submit'), ['egg_health_certificate'], '위생증명서는 제출 서류');
  assert.deepEqual(by_kind('prep'), ['egg_accredited_source', 'egg_label'], '시설 승인 확인·표시 준수는 준비 업무');
  assert.equal(row.source.url, sg_sources.sfa_import_eggs.url);
  assert.ok(sg_sources.sfa_import_eggs.quote.some((q) => /Eggs & Egg Products’ such as/.test(q)), '적용 범위(분류된 수입 품목) 원문');
  assert.ok(sg_sources.sfa_import_eggs.quote.some((q) => /health certificate issued by the Competent Authority/.test(q)), '위생증명서 원문');
  assert.match(row.documents!.find((doc) => doc.id === 'egg_accredited_source')!.reference!, /한국 가공란 열이 ‘A1’.*원본 대조 전.*확인 필요/, '한국 생산 → A1 안내(확정 표시 아님)');
  assert.match(row.approval!, /아직 확인되지 않음/);
  assert.ok(row.follow_ups!.some((item) => item.action.startsWith('제출 서류:')) && row.follow_ups!.some((item) => item.action.startsWith('준비 업무:')));
});

test('① 지단이 든 비빔 도시락 → 지단의 형태·염장 여부만으로 도시락 전체의 가공란 서류가 ‘필수’가 되지 않는다', () => {
  const p = bibim();
  const answers = form_yes(p, 'c2');
  const before_unit = egg_row(p, answers);
  assert.notEqual(before_unit.status, '필수');
  assert.equal(before_unit.documents, undefined);
  assert.ok(review_questions(p, 'sg', answers).some((q) => q.id === 'sg_egg_unit'), '포장·거래 자료로 답할 수 있는 수입 단위를 묻는다');
  assert.match(review_questions(p, 'sg', answers).find((q) => q.id === 'sg_egg_unit')!.title, /독립 품목으로 수입하나요, 아니면 조리된 식사의 구성품/);
  const meal = egg_row(p, { ...answers, sg_egg_unit: 'no' });
  assert.deepEqual([meal.status, meal.wait_kind, meal.documents], ['판정 대기', 'official', undefined]);
  assert.match(meal.reason, /고명의 형태만으로 완제품의 분류를 정할 수 없어/);
  assert.ok(meal.follow_ups!.some((item) => /분류 도구/.test(item.action)));
});

test('① 별도 포장 세트의 수입 단위·분류 불명확 → ‘현지 수입자/SFA 확인 필요’로 남고 ‘해당 없음’으로 사라지지 않는다', () => {
  const p = egg_set();
  const row = egg_row(p, { ...form_yes(p, 'c2'), sg_egg_unit: 'unknown' });
  assert.equal(row.status, '판정 대기');
  assert.equal(row.wait_kind, 'official');
  assert.match(row.title ?? row.name, /가공란/);
  assert.match(row.reason, /정하지 못했다고 답했습니다/);
  const split = build_checklist(sg, p, { ...form_yes(p, 'c2'), sg_egg_unit: 'unknown' }).flatMap((g) => g.rows);
  assert.ok(split.some((r) => r.id === 'sfa_processed_egg' && r.status !== '해당 없음'));
});

test('① 생산국 미확인·제3국 → 한국 전용 승인 조건(A1·o)이 붙지 않는다', () => {
  for (const made_in of [null, '베트남']) {
    const p = omelette(made_in);
    for (const salted of ['no', 'yes'] as const) {
      const answers = { ...form_yes(p, 'c1'), [fact_question_id(p, 'egg_salted_preserved', 'c1')!]: salted, sg_egg_unit: 'yes' };
      const row = egg_row(p, answers);
      const text = JSON.stringify({ reason: row.reason, docs: row.documents, follow: row.follow_ups });
      assert.doesNotMatch(text, /A1|‘o’|한국 (가공란|염장)/, `${made_in ?? '미확인'}·염장 ${salted}`);
      assert.match(text, made_in ? /베트남\)의 행을 SFA 승인 수출국 목록에서 대조/ : /완제품 제조국이 확인되지 않아/);
    }
  }
});

// ───────── ② AI 질문 의미 ─────────
const chicken = () => product([{ id: 'k-noodle', name: '면', animal: '없음' }, { id: 'k-oil', name: '닭기름 소스', animal: '있음' }], 'test-chicken', '시험 닭기름 면');
const model_says = (question: string, fact_id = 'meat_or_animal_fat', target = 'c2'): PickCaller => async ({ input }) => {
  const fact = JSON.parse(input).open_facts.find((item: any) => item.fact_id === fact_id && item.target === target);
  return { ...fact.choices[0], fact_id, target, question };
};

// PR #35 후속(2026-12-05): 육류·유지 사실은 검토된 문구만 쓴다(wording reviewed). 예전 기대값 ‘하나라도 문장은 AI 문구로 통과’,
// ‘문장만 틀리면 기본 선택(by default)’은 ‘AI가 고른 사실·대상 + 검토된 기본 질문(by ai · wording reviewed)’으로 바꿨다.
// 새 회귀 시험은 tests/regulations_sg_pr35_followup_test.mts.
test('② ‘모두 들어가나요’·‘없는 제품인가요’·‘하나라도’ 문장 모두 화면에 쓰지 않고, 같은 사실·대상의 검토된 질문을 쓴다', async () => {
  const p = chicken();
  const sheet = build_fact_sheet(p, {});
  const base = default_pick(sheet)!;
  assert.equal(base.fact_id, 'meat_or_animal_fat');
  for (const text of ['{대상}에 육류와 동물성 지방이 모두 들어가나요?', '{대상}에 육류나 동물성 기름이 없는 제품인가요?', '{대상}에 육류나 동물성 유지 중 하나라도 들어가나요?']) {
    const result = await resolve_pick(sheet, env, model_says(text));
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') continue;
    assert.equal(result.by, 'ai', text);
    assert.deepEqual(result.pick, base, `${text}: 같은 사실·대상의 검토된 기본 질문`);
  }
  // 다른 사실의 ‘와/과’ 결합(‘둘 다’로 읽힘)은 계속 거부
  assert.equal(check_question(sg_facts.egg_item_form, 'c2', '{대상}에 달걀과 지단이 모두 들어가나요?').ok, false);
});

test('② 달걀 원료 유무를 물어야 할 때 염장 여부 등 다른 사실을 묻는 문장은 ‘달걀’이 들어 있어도 거부된다', async () => {
  const p = product([{ id: 'n1', name: '면', animal: '없음' }, { id: 'n2', name: '고명', animal: '있음' }], 'test-egg-fact', '시험 고명 면');
  const sheet = build_fact_sheet(p, { sg_meat_fat_n2: 'no' });
  for (const text of ['{대상}의 달걀이 소금에 절인 달걀인가요?', '{대상}에 달걀이 지단 형태로 들어가나요?', '{대상}에 달걀이 다른 원료에 섞여 들어가나요?']) {
    const result = await resolve_pick(sheet, env, model_says(text, 'egg_ingredient'));
    // PR #35 후속: 사실·대상이 맞고 문장만 틀리면 by ai · wording reviewed(예전 기대값 by default)
    assert.deepEqual(result.status === 'ok' && [result.by, result.pick.wording, result.fallback?.startsWith('wording_')], ['ai', 'reviewed', true], text);
    assert.equal(result.status === 'ok' && result.pick.fact_id, 'egg_ingredient', 'AI가 고른 사실은 그대로, 문장만 기본 질문');
  }
  assert.equal(check_question(sg_facts.egg_ingredient, 'c2', '{대상}에 계란이 원료로 쓰이나요?').ok, true);
  // 판단형·양자택일 사실은 AI가 고를 수 있지만 문장은 검토된 기본 질문
  const reviewed = check_question(sg_facts.egg_import_unit, 'product', '이 완제품에 달걀이 있나요?');
  assert.deepEqual(reviewed.ok && [reviewed.wording, reviewed.text.startsWith('이 완제품에서 달걀 제품을 독립 품목으로')], ['reviewed', true]);
});

test('② 닭기름만 든 제품: AI 성공·질문 검증 실패 두 경로 모두, 표시된 질문에 같은 뜻으로 답하면 후속 질문과 체크리스트가 같다(실제 선택 경로)', async () => {
  const p = chicken();
  const sheet = build_fact_sheet(p, {});
  const name = p.parts[1].label;
  const shown = async (call: PickCaller) => {
    const result = await resolve_pick(sheet, env, call);
    assert.equal(result.status, 'ok');
    if (result.status !== 'ok') throw new Error('no pick');
    // 화면도 서버 응답을 다시 검사한다(use_sg_pick.ts get_pick)
    const again = check_pick(sheet, result.pick);
    assert.equal(again.ok, true);
    const question = review_questions(p, 'sg', {}).find((q) => q.id === fact_question_id(p, result.pick.fact_id, result.pick.target))!;
    const title = result.by === 'ai' && result.pick.wording === 'ai' ? result.pick.question.replace('{대상}', name) : question.title;
    return { result, question, title };
  };
  const ai = await shown(model_says('{대상}에 육류나 동물성 유지 중 하나라도 들어가나요?'));
  const failed = await shown(model_says('{대상}에 육류와 동물성 지방이 모두 들어가나요?'));
  // PR #35 후속: 두 경로 모두 AI가 고른 사실 + 검토된 질문(예전 기대값 ['ai', 'default'])
  assert.deepEqual([ai.result.by, failed.result.by, ai.result.pick.wording, failed.result.pick.wording], ['ai', 'ai', 'reviewed', 'reviewed']);
  assert.equal(ai.title, failed.title);
  assert.equal(ai.question.id, failed.question.id);
  for (const view of [ai, failed]) assert.doesNotMatch(view.title, /모두|없/, view.title);
  // 닭기름만 있으면 두 화면 질문 모두 뜻이 ‘하나라도 들어감’ → 정직한 답은 ‘예(들어가요)’. 선택지의 yes 문구도 같은 뜻이다.
  assert.match(ai.question.options.find((o) => o.value === 'yes')!.label, /육류나 동물성 지방·기름 중 하나라도 들어가요/);
  const answer = (view: typeof ai) => apply_choice(empty_input, view.question.id, 'yes', { text: view.title, by: view.result.pick.wording === 'ai' ? 'ai' : 'base' });
  const a = answer(ai), b = answer(failed);
  assert.deepEqual(a.answers, b.answers);
  assert.deepEqual(review_questions(p, 'sg', a.answers).map((q) => q.id), review_questions(p, 'sg', b.answers).map((q) => q.id));
  assert.ok(review_questions(p, 'sg', a.answers).some((q) => q.id === 'sg_small_amount'), '후속 질문: 완제품 소량 함유 사례');
  const shape = (input: ReviewInput) => build_checklist(sg, p, input.answers).flatMap((g) => g.rows).map(({ id, status, wait_kind }) => ({ id, status, wait_kind }));
  assert.deepEqual(shape(a), shape(b));
  // 수정 전에는 ‘모두’ 문장이 채택돼, 닭기름만 있는 제품에 정확히 답하면(‘아니요’) 정반대 사실(no)이 저장됐다 → 결과가 달라지는 것을 확인
  const wrong = apply_choice(empty_input, ai.question.id, 'no');
  assert.notDeepEqual(shape(wrong), shape(a));
});

// ───────── ③ 방문 순서 ─────────
// 동물성 원료 미확인 구성품 둘 → 질문 목록 [A, B]
const two = () => product([{ id: 'qa', name: '고명 A', animal: null }, { id: 'qb', name: '고명 B', animal: null }], 'test-two', '시험 두 고명');

test('③ 목록 [A, B]에서 AI가 B를 먼저 고름: B가 질문 1/2, B의 ‘이전’은 ①, B 답 뒤 ‘다음’은 A(2/2), A의 ‘이전’은 B, 마지막 답 뒤에만 ‘체크리스트 보기’', () => {
  const p = two();
  const [A, B] = review_questions(p, 'sg', {}).map((q) => q.id);
  assert.deepEqual([A, B], ['animal_qa', 'animal_qb']);
  let answers: Record<string, any> = {};
  let qs = review_questions(p, 'sg', answers);
  const first = next_from_hs(start_flow, qs, B, answers).flow;
  assert.equal(first.current, B);
  assert.deepEqual(question_position(first, qs, true), { no: 1, total: 2 }, 'B는 질문 1/2');
  assert.equal(previous_question(first, qs, true).to, 'hs', 'B의 이전은 HS');
  assert.equal(next_question(first, qs, answers, A), null, '답 없으면 이동하지 않음(선택지는 자동으로 넘기지 않음)');
  answers = { [B]: 'no' };
  qs = review_questions(p, 'sg', answers);
  assert.equal(is_last_question(first, qs, answers, A), false, '미답 A가 남아 있으면 버튼은 다음');
  const at_a = next_question(first, qs, answers, A)!;
  assert.equal(at_a.flow.current, A);
  assert.deepEqual(question_position(at_a.flow, qs, true), { no: 2, total: 2 });
  const back = previous_question(at_a.flow, qs, true);
  assert.deepEqual([back.to, back.flow.current], ['card', B], 'A의 이전은 실제 직전 질문 B');
  assert.equal(answers[B], 'no', '답은 유지');
  // B에서 다시 ‘다음’: 이미 연 A로(AI 응답을 기다리지 않음)
  assert.equal(needs_pick(back.flow, qs, answers), false);
  assert.equal(next_question(back.flow, qs, answers, null)!.flow.current, A);
  answers = { [B]: 'no', [A]: 'no' };
  qs = review_questions(p, 'sg', answers);
  assert.equal(is_last_question(at_a.flow, qs, answers, null), true, '마지막 필요한 답을 마치면 체크리스트 보기');
  assert.equal(next_question(at_a.flow, qs, answers, null)!.to, 'result');
  // 프랑스(목록 순서 흐름)는 예전처럼 목록 순번
  assert.deepEqual(question_position(at_a.flow, qs, false), { no: 1, total: 2 });
});

test('③ 앞선 답을 바꿔 후속 질문이 사라지면 방문 기록에서도 뺀다. 국가별 기록이 섞이지 않고, 이어서 검토로 복원해도 이전·다음이 같다', () => {
  const p = two();
  let input: ReviewInput = empty_input;
  let qs = review_questions(p, 'sg', input.answers);
  let flow: ReviewFlow = next_from_hs(start_flow, qs, 'animal_qb', input.answers).flow;
  input = apply_choice(input, 'animal_qb', 'yes');
  qs = review_questions(p, 'sg', input.answers);
  flow = next_question(flow, qs, input.answers, 'sg_meat_fat_qb')!.flow;
  assert.deepEqual(flow.trail, ['animal_qb', 'sg_meat_fat_qb']);
  input = apply_choice(input, 'sg_meat_fat_qb', 'no');
  qs = review_questions(p, 'sg', input.answers);
  flow = next_question(flow, qs, input.answers, 'animal_qa')!.flow;
  assert.deepEqual(flow.trail, ['animal_qb', 'sg_meat_fat_qb', 'animal_qa']);
  // B를 ‘없음’으로 바꾸면 육류·유지(후속) 질문이 사라진다 → 기록에서 제외, A의 이전은 B
  input = apply_choice(input, 'animal_qb', 'no');
  qs = review_questions(p, 'sg', input.answers);
  flow = prune_trail(flow, qs);
  assert.deepEqual(flow.trail, ['animal_qb', 'animal_qa']);
  assert.equal(previous_question(flow, qs, true).flow.current, 'animal_qb');
  // 다시 ‘있음’으로 바꿔 후속 질문이 다시 생겨도 예전 방문 위치로 되살아나지 않는다(미답, 기록 밖)
  const again = apply_choice(input, 'animal_qb', 'yes');
  assert.deepEqual(prune_trail(flow, review_questions(p, 'sg', again.answers)).trail, ['animal_qb', 'animal_qa']);
  // 국가 전환: 프랑스 흐름은 따로(처음 방문은 ①부터), 싱가포르 기록은 그대로
  const flows = { sg: flow, fr: start_flow };
  assert.equal(flows.fr.trail, undefined);
  // 이어서 검토: 초안 저장 → 복원 → 같은 기록·같은 이전/다음
  const draft = JSON.parse(JSON.stringify(encode_draft(p, 'sg', input, flow)));
  assert.ok(Array.isArray(draft.flow.trail) && draft.flow.trail.every((key: any) => key.part?.startsWith('id:')), '방문 기록도 구성품 ID로 저장');
  const restored = restore_drafts(p, [{ country: 'sg', draft, updated_at: '2026-12-05T02:00:00Z' }]);
  const rflow = restored.flows.sg!;
  const rqs = review_questions(p, 'sg', restored.input.answers);
  assert.deepEqual(rflow.trail, flow.trail);
  assert.deepEqual(question_position(rflow, rqs, true), question_position(flow, qs, true));
  assert.equal(previous_question(rflow, rqs, true).flow.current, 'animal_qb');
  // 구성품 순서가 바뀌어도 ID로 같은 기록(제품 정보 순서와 무관)
  const swapped = product([{ id: 'qb', name: '고명 B', animal: null }, { id: 'qa', name: '고명 A', animal: null }], 'test-two', '시험 두 고명');
  assert.deepEqual(restore_drafts(swapped, [{ country: 'sg', draft, updated_at: '2026-12-05T02:00:00Z' }]).flows.sg!.trail, ['animal_qb', 'animal_qa']);
  // 기록 없는 예전 초안: 지금 질문만으로 번호를 매기고, 이전은 ①
  delete draft.flow.trail;
  const old = restore_drafts(p, [{ country: 'sg', draft, updated_at: '2026-12-05T02:00:00Z' }]).flows.sg!;
  assert.deepEqual(question_position(old, rqs, true), { no: 1, total: 2 });
  assert.equal(previous_question(old, rqs, true).to, 'hs');
});

// ───────── ④ 답할 때 보인 문구 ─────────
// 화면(regulation_review.tsx title_of)과 같은 규칙: 답한 질문은 기록 문구, 없으면 기본 제목. 저장 이력 문구 출처는 기록이 없으면 unrecorded.
const snapshot_of = (p: P, input: ReviewInput) => build_snapshot(sg, p, input.answers, input.texts,
  (q) => shown_wording(input, q.id)?.text ?? q.title, (q) => shown_wording(input, q.id)?.by ?? 'unrecorded');
const roundtrip = (p: P, input: ReviewInput, flow: ReviewFlow) => {
  const draft = JSON.parse(JSON.stringify({ ...encode_draft(p, 'sg', input, flow), seq: 1, client: 'x' }));
  return restore_drafts(p, [{ country: 'sg', draft, updated_at: '2026-12-05T03:00:00Z' }]);
};

// PR #35 후속: 육류·유지 질문은 AI 문장을 쓰지 않으므로, AI 문구로 답하는 질문을 달걀 원료(checked 사실)로 옮겼다.
test('④ AI 문구로 답 → 다음 질문 → 임시저장 → 새로고침·이어서 검토 → 결과 저장 → 이력: 처음 답한 문구와 답이 끝까지 남는다', () => {
  const p = chicken();
  const ai_text = '닭기름 소스에 계란이 원료로 쓰이나요?';
  const meat_title = review_questions(p, 'sg', {}).find((q) => q.id === 'sg_meat_fat_k-oil')!.title;
  const egg_title = review_questions(p, 'sg', {}).find((q) => q.id === 'sg_egg_k-oil')!.title;
  assert.notEqual(ai_text, egg_title, '기본 제목과 확실히 다른 AI 문구');
  assert.equal(check_question(sg_facts.egg_ingredient, 'c2', '{대상}에 계란이 원료로 쓰이나요?').ok, true, '의미 검증을 통과하는 AI 문구');
  let input = apply_choice(empty_input, 'sg_meat_fat_k-oil', 'yes', { text: meat_title, by: 'base' });
  let flow = next_from_hs(start_flow, review_questions(p, 'sg', {}), 'sg_meat_fat_k-oil', {}).flow;
  flow = next_question(flow, review_questions(p, 'sg', input.answers), input.answers, 'sg_egg_k-oil')!.flow;   // 다음 질문(달걀 원료)
  input = apply_choice(input, 'sg_egg_k-oil', 'no', { text: ai_text, by: 'ai' });
  assert.equal(shown_wording(input, 'sg_egg_k-oil')!.text, ai_text, '답한 뒤에도 기본 제목으로 돌아가지 않음');
  // 같은 질문을 다시 열어 같은 답을 고르면 기록 유지
  assert.equal(apply_choice(input, 'sg_egg_k-oil', 'no', { text: egg_title, by: 'base' }), input);
  // 새로고침·이어서 검토
  const restored = roundtrip(p, input, flow);
  input = restored.input;
  assert.deepEqual(input.shown!['sg_egg_k-oil'], { text: ai_text, by: 'ai' });
  assert.deepEqual(input.shown!['sg_meat_fat_k-oil'], { text: meat_title, by: 'base' });
  assert.equal(restored.flows.sg!.current, 'sg_egg_k-oil');
  input = apply_choice(input, 'sg_small_amount', 'yes', { text: review_questions(p, 'sg', input.answers).find((q) => q.id === 'sg_small_amount')!.title, by: 'base' });
  const qs = review_questions(p, 'sg', input.answers);
  // 결과 저장(스냅샷은 DB에 JSON으로 들어갔다 나온다) → 내 검토 이력
  const saved = parse_snapshot(JSON.parse(JSON.stringify(snapshot_of(p, input))))!;
  const egg = saved.answers.find((item) => item.label.includes(sg_facts.egg_ingredient.label))!;
  assert.deepEqual([egg.question, egg.answer, egg.wording], [ai_text, '달걀이 들어가지 않아요', 'ai']);
  const meat = saved.answers.find((item) => item.label.includes('동물성 원료 종류'))!;
  assert.deepEqual([meat.question, meat.answer, meat.wording], [meat_title, '육류나 동물성 지방·기름 중 하나라도 들어가요', 'base']);
  assert.equal(qs.every((q) => input.answers[q.id]), true);
});

test('④ 답을 실제로 바꾸면 그때 문구로 갱신, 선행 답 변경으로 무효화된 답은 문구도 정리. AI 실패(기본 문구) 답은 기본 문장으로 남는다', () => {
  const p = chicken();
  const base_title = review_questions(p, 'sg', {}).find((q) => q.id === 'sg_meat_fat_k-oil')!.title;
  let input = apply_choice(empty_input, 'sg_meat_fat_k-oil', 'yes', { text: base_title, by: 'base' });
  assert.deepEqual(snapshot_of(p, input).answers[0].wording, 'base');
  assert.equal(snapshot_of(p, input).answers[0].question, base_title);
  input = apply_choice(input, 'sg_small_amount', 'no', { text: '완제품 질문', by: 'base' });
  input = apply_choice(input, 'sg_meat_fat_k-oil', 'no', { text: '다시 연 화면의 문구', by: 'base' });
  assert.deepEqual(input.shown!['sg_meat_fat_k-oil'], { text: '다시 연 화면의 문구', by: 'base' }, '답을 바꾸면 그때 문구');
  assert.equal(input.answers.sg_small_amount, undefined);
  assert.equal(input.shown!.sg_small_amount, undefined, '무효화된 답의 문구도 정리');
});

test('④ 같은 이름 구성품 둘에 서로 다른 문구·답 → 구성품 ID로 따로 저장·복원·이력', () => {
  const p = product([{ id: 'tw1', name: '고명', animal: '있음' }, { id: 'tw2', name: '고명', animal: '있음' }], 'test-twin-wording', '시험 동명 고명');
  assert.notEqual(p.parts[0].label, p.parts[1].label, '화면 이름은 번호로 구별');
  // PR #35 후속: AI 문구를 쓸 수 있는 달걀 원료 질문으로 옮겼다(육류·유지는 검토된 문구만)
  let input = apply_choice(empty_input, 'sg_egg_tw1', 'yes', { text: `${p.parts[0].label}에 계란이 원료로 쓰이나요?`, by: 'ai' });
  input = apply_choice(input, 'sg_egg_tw2', 'no', { text: review_questions(p, 'sg', input.answers).find((q) => q.id === 'sg_egg_tw2')!.title, by: 'base' });
  const restored = roundtrip(p, input, { reached: 'traits', view: 'traits', current: 'sg_egg_tw2', index: 1 }).input;
  assert.deepEqual(restored.shown, input.shown);
  const saved = snapshot_of(p, restored).answers.filter((item) => item.label.includes(sg_facts.egg_ingredient.label));
  assert.deepEqual(saved.map((item) => [item.question.startsWith(p.parts[0].label), item.answer, item.wording]),
    [[true, '달걀이 들어가요', 'ai'], [false, '달걀이 들어가지 않아요', 'base']]);
});

test('④ 새 필드가 없는 예전 v2 초안·예전 저장 이력도 열리고, 기록되지 않은 AI 문구를 추정해 채우지 않는다', () => {
  const p = chicken();
  const input = apply_choice(empty_input, 'sg_meat_fat_k-oil', 'yes', { text: 'AI 문구', by: 'ai' });
  const draft = JSON.parse(JSON.stringify(encode_draft(p, 'sg', input, { reached: 'traits', view: 'traits', current: 'sg_meat_fat_k-oil', index: 0 })));
  delete draft.shown; delete draft.flow.trail;
  const restored = restore_drafts(p, [{ country: 'sg', draft, updated_at: '2026-12-01T00:00:00Z' }]);
  assert.equal(restored.input.answers['sg_meat_fat_k-oil'], 'yes');
  assert.equal(restored.input.shown, undefined);
  const entry = snapshot_of(p, restored.input).answers[0];
  assert.equal(entry.wording, 'unrecorded');
  assert.equal(entry.question, review_questions(p, 'sg', restored.input.answers)[0].title, '기본 제목(AI 문구 추정 없음)');
  assert.notEqual(entry.question, 'AI 문구');
  // 예전 저장 이력(문구 출처 없음)도 그대로 열린다
  const old = JSON.parse(JSON.stringify(snapshot_of(p, input)));
  for (const item of old.answers) delete item.wording;
  for (const group of old.groups) for (const r of group.rows) for (const doc of r.documents ?? []) delete doc.kind;
  assert.ok(parse_snapshot(old));
  assert.equal(parse_snapshot(old)!.answers[0].question, 'AI 문구', '저장 당시 스냅샷 그대로');
});
