// 내 검토 이력 ‘검토에 사용한 답변’ 표시(2026-12-06): 답변 당시 질문 원문과 ‘결과 저장 시점 구성품’을 한 행에서 구별한다.
//   동명·동일 중량 ‘소스 (매운맛)’ A/B를 [A, B]에서 답하고 초안 저장 → [B, A]에서 복원 → 답을 바꾸지 않고 결과 저장 → 실제 이력 컴포넌트(SavedResult)로 렌더링.
//   페이지 전체 문자열이 아니라 답변 행(li[data-saved-answer]) 하나하나 안에서 검사한다(A·B가 뒤바뀌면 실패하도록).
// 모든 제품은 가상 시험 입력이고 모델은 모의 함수다(외부 호출 없음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_history_view_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input, shown_wording, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import type { ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { build_fact_sheet } from '../src/features/regulations/sg_rule_engine.ts';
import { resolve_pick, type PickCaller } from '../src/features/regulations/sg_next_question.ts';
import { history_title, question_title, type ChosenPick } from '../src/features/regulations/question_title.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';

const sg = { code: 'sg', name: '싱가포르' } as const;
const env = { key: 'test-key', model: 'mock-model' };
const NAME = '소스 (매운맛)';

function product(ids: string[]) {
  const fields: any[] = [];
  for (const id of ids) {
    fields.push({ key: `component.${id}.animal_ingredient`, scope: 'component', component_id: id, component: NAME, field: 'animal_ingredient',
      value: '있음', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
    fields.push({ key: `component.${id}.ingredients`, scope: 'component', component_id: id, component: NAME, field: 'ingredients',
      value: '원재료', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  }
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country', value: '대한민국',
    status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  const components = ids.map((id) => ({ id, name: NAME, amount: 50, unit: 'g', quantity: 1, ingredients: [{ name: '원료', allergens: [], children: [] }] }));
  return read_product({ code: 'test-twin-sauce', name_ko: '시험 매운 소스 세트', components, fields });
}
type P = ReturnType<typeof product>;
const ab = product(['A', 'B']);
const ba = product(['B', 'A']);
const label = (p: P, id: string) => p.parts.find((part) => part.id === id)!.label;

const model_says = (target: string): PickCaller => async ({ input }) => {
  const fact = JSON.parse(input).open_facts.find((item: any) => item.fact_id === 'egg_ingredient' && item.target === target);
  return { ...fact.choices[0], fact_id: 'egg_ingredient', target, question: '{대상}에 계란이 원료로 쓰이나요?' };
};
// 화면 질문 카드와 같은 경로로 답한다(그 순간 제목·출처가 기록된다)
function answer(p: P, input: ReviewInput, id: string, value: string, chosen: ChosenPick = null) {
  const question = review_questions(p, 'sg', input.answers).find((q) => q.id === id)!;
  const view = question_title(question, input, chosen, chosen ? id : null, p);
  return apply_choice(input, id, value as any, { text: view.title, by: view.source, ...(view.template ? { template: view.template } : {}) });
}
// 결과 저장(화면 save_result와 같은 함수) → DB JSON → 내 검토 이력에서 읽기
const save = (p: P, input: ReviewInput): ReviewSnapshot => parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(sg, p, input.answers, input.texts,
  (q) => history_title(q, input, null, null, p), (q) => shown_wording(input, q.id)?.by ?? 'unrecorded'))))!;
// 이력 화면 렌더링 → ‘검토에 사용한 답변’ 행마다 보이는 글자
function rendered_rows(snapshot: ReviewSnapshot) {
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  const rows = [...html.matchAll(/<li data-saved-answer="true">([\s\S]*?)<\/li>/g)].map((match) => match[1]);
  assert.ok(rows.length > 0, '검토에 사용한 답변 행이 그려짐');
  const text = (part: string) => part.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
  return rows.map((row) => ({
    text: text(row),
    question: text(row.match(/<strong data-saved-question="true">([\s\S]*?)<\/strong>/)?.[1] ?? ''),
    part: row.match(/<p data-saved-part="true">([\s\S]*?)<\/p>/) ? text(row.match(/<p data-saved-part="true">([\s\S]*?)<\/p>/)![1]) : null,
    reply: text(row.match(/<p data-saved-reply="true">([\s\S]*?)<\/p>/)?.[1] ?? row.match(/<p>(답 · [\s\S]*?)<\/p>/)?.[1] ?? ''),
    wording: row.match(/data-saved-wording="(\w+)"/)?.[1] ?? 'base',
  }));
}
const egg_row = (rows: ReturnType<typeof rendered_rows>, question_part: string) => {
  const found = rows.filter((row) => row.question.startsWith(`${question_part}에 계란`));
  assert.equal(found.length, 1, `${question_part} 달걀 질문 행은 하나`);
  return found[0];
};

// [A, B]에서 A 달걀 ‘예’(AI 문구), B 달걀 ‘아니오’(AI 문구), A 육류·유지 ‘예’ → 완제품 소량 함유 질문, B 육류·유지 ‘아니오’. 그 순서로 초안 저장.
async function twins() {
  let input = answer(ab, empty_input, 'sg_meat_fat_A', 'yes');
  input = answer(ab, input, 'sg_meat_fat_B', 'no');
  input = answer(ab, input, 'sg_small_amount', 'unknown');
  for (const [id, target, value] of [['sg_egg_A', 'c1', 'yes'], ['sg_egg_B', 'c2', 'no']] as const) {
    const result = await resolve_pick(build_fact_sheet(ab, input.answers), env, model_says(target));
    assert.equal(result.status === 'ok' && result.pick.wording, 'ai');
    input = answer(ab, input, id, value, result.status === 'ok' ? { pick: result.pick, by: result.by } : null);
  }
  const flow: ReviewFlow = { reached: 'result', view: 'result', current: 'sg_egg_B', index: 0,
    trail: ['sg_meat_fat_A', 'sg_meat_fat_B', 'sg_small_amount', 'sg_egg_A', 'sg_egg_B'] };
  const draft = JSON.parse(JSON.stringify({ ...encode_draft(ab, 'sg', input, flow), seq: 1, client: 'x' }));
  return { input, draft };
}

test('[B, A]로 재정렬 → 복원 → 답을 바꾸지 않고 저장한 이력: A 행 = 질문 1번·저장 시점 구성품 2번·예, B 행 = 질문 2번·저장 시점 구성품 1번·아니오', async () => {
  const { draft } = await twins();
  const restored = restore_drafts(ba, [{ country: 'sg', draft, updated_at: '2026-12-06T01:00:00Z' }]).input;
  assert.deepEqual([restored.answers.sg_egg_A, restored.answers.sg_egg_B], ['yes', 'no']);
  const rows = rendered_rows(save(ba, restored));
  const one = `${NAME} 1번 (50 g × 1)`, two = `${NAME} 2번 (50 g × 1)`;
  assert.deepEqual([label(ba, 'A'), label(ba, 'B')], [two, one]);

  const a = egg_row(rows, one);
  assert.equal(a.question, `${one}에 계란이 원료로 쓰이나요?`, 'A 행: 답변 당시 질문 원문(1번)');
  assert.equal(a.part, `결과 저장 시점 구성품 · ${two}`, 'A 행: 결과 저장 시점 구성품은 2번');
  assert.equal(a.reply, '답 · 달걀이 들어가요', 'A 행: A의 예');
  assert.equal(a.wording, 'ai', 'A 행: 문구 출처 안내 유지');
  assert.match(a.text, /구성품의 달걀 원료 유무 · 싱가포르 SFA/, 'A 행: 질문 분류·출처 유지');
  assert.ok(!a.text.includes(`${two} · 구성품의 달걀`), 'A 행: 설명 없는 2번 구성품 이름이 질문 옆에 붙지 않음');

  const b = egg_row(rows, two);
  assert.equal(b.question, `${two}에 계란이 원료로 쓰이나요?`, 'B 행: 답변 당시 질문 원문(2번)');
  assert.equal(b.part, `결과 저장 시점 구성품 · ${one}`, 'B 행: 결과 저장 시점 구성품은 1번');
  assert.equal(b.reply, '답 · 달걀이 들어가지 않아요', 'B 행: B의 아니오');

  // 육류·유지(기본 문구) 행도 같은 규칙: A는 당시 1번 질문 + 저장 시점 2번
  const meat_a = rows.find((row) => row.question.startsWith(`${one}의 동물성 원료에`))!;
  assert.deepEqual([meat_a.part, meat_a.reply], [`결과 저장 시점 구성품 · ${two}`, '답 · 육류나 동물성 지방·기름 중 하나라도 들어가요']);
  // 완제품 질문에는 구성품 표시가 없다
  const whole = rows.find((row) => row.text.includes('완제품의 SFA 소량 함유 사례 여부'))!;
  assert.equal(whole.part, null);
  assert.ok(!whole.text.includes('구성품 ·'));
});

test('재정렬 전에 저장한 이력은 이후 순서가 바뀌어도 A = 질문 1번·저장 시점 구성품 1번 그대로, 예전 형식 이력은 라벨을 예전처럼 보인다', async () => {
  const { input } = await twins();
  const saved_json = JSON.stringify(save(ab, input));   // [A, B]에서 저장(DB에 남은 값)
  // 이후 제품 순서가 [B, A]로 바뀐 뒤 이력을 다시 연다(스냅샷만 읽고 지금 제품으로 다시 계산하지 않는다)
  void ba;
  const rows = rendered_rows(parse_snapshot(JSON.parse(saved_json))!);
  const one = `${NAME} 1번 (50 g × 1)`, two = `${NAME} 2번 (50 g × 1)`;
  const a = egg_row(rows, one);
  assert.deepEqual([a.part, a.reply], [`결과 저장 시점 구성품 · ${one}`, '답 · 달걀이 들어가요']);
  const b = egg_row(rows, two);
  assert.deepEqual([b.part, b.reply], [`결과 저장 시점 구성품 · ${two}`, '답 · 달걀이 들어가지 않아요']);
  const whole = rows.find((row) => row.text.includes('완제품의 SFA 소량 함유 사례 여부'))!;
  assert.equal(whole.part, null, '완제품 질문에는 구성품 표시 없음');

  // 예전 형식(part·topic 없음) 이력: 저장 당시 라벨을 그대로, 구성품 설명은 붙이지 않는다
  const legacy = JSON.parse(saved_json);
  for (const item of legacy.answers) { delete item.part; delete item.topic; }
  const old_rows = rendered_rows(parse_snapshot(legacy)!);
  const old_a = egg_row(old_rows, one);
  assert.equal(old_a.part, null);
  assert.ok(old_a.text.includes(`${one} · 구성품의 달걀 원료 유무 · 싱가포르 SFA`), '예전 라벨 그대로');
  assert.equal(old_a.reply, '답 · 달걀이 들어가요');
});
