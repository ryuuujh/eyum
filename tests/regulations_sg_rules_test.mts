// 싱가포르 규칙 데이터 2건 + AI ‘다음 질문’ 선택 시험(2026-12-05). 모든 제품은 가상 시험 입력이고, 모델은 모의 함수다(외부 호출 없음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_rules_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { build_checklist, checklist_split } from '../src/features/regulations/checklist.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { apply_answer, review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { is_last_question, next_from_hs, next_question, start_flow } from '../src/features/regulations/review_flow.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import {
  build_fact_sheet, check_pick, default_pick, fact_question_id, model_template, open_facts, parse_fact_sheet, pick_input, sheet_signature, candidate_rules,
} from '../src/features/regulations/sg_rule_engine.ts';
import { resolve_pick, type PickCaller } from '../src/features/regulations/sg_next_question.ts';
import { sg_pick_store } from '../src/features/regulations/sg_pick_store.ts';
import { sg_facts, sg_rules, sg_sources } from '../src/features/regulations/sg_rules.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const env = { key: 'test-key', model: 'mock-model' };

type Part = { id: string; name: string; animal?: '있음' | '없음' | null; egg_allergen?: boolean; ingredients_status?: string };
function product(parts: Part[], code = 'test-sg', name = '시험 제품') {
  const fields: any[] = [];
  for (const part of parts) {
    const animal = part.animal ?? null;
    fields.push({ key: `component.${part.id}.animal_ingredient`, scope: 'component', component_id: part.id, component: part.name, field: 'animal_ingredient',
      value: animal, status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null });
    const status = part.ingredients_status ?? 'confirmed';
    fields.push({ key: `component.${part.id}.ingredients`, scope: 'component', component_id: part.id, component: part.name, field: 'ingredients',
      value: '원재료', status, status_label: status, usable: status === 'confirmed', wait_label: null });
  }
  fields.push({ key: 'product.finished_country', scope: 'product', component: null, field: 'finished_country', value: '대한민국', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  const components = parts.map((part) => ({ id: part.id, name: part.name, amount: 50, unit: 'g', quantity: 1,
    ingredients: [{ name: '원료', allergens: part.egg_allergen ? ['알류'] : [], children: [] }] }));
  return read_product({ code, name_ko: name, components, fields });
}
// 기존 싱가포르 사례: 테스트 떡볶이와 같은 형태(고명만 동물성 원료 미확인)
const tteokbokki = () => product([
  { id: 'p-rice', name: '조랭이떡', animal: '없음' }, { id: 'p-garnish', name: '대파 참깨 고명', animal: null }, { id: 'p-sauce', name: '사과 고추 소스', animal: '없음' },
], 'demo-tteokbokki', '테스트 떡볶이');
// 새 가상 제품(떡볶이 아님): 지단 고명의 원재료가 ‘확인됨’이고 알류 표시가 있다. 동물성 원료 칸은 미확인.
const egg_box = (name = '시험 비빔 도시락', code = 'test-bibim-box', overrides: Partial<Part> = {}) => product([
  { id: 'b-rice', name: '밥', animal: '없음' },
  { id: 'b-egg', name: '지단 고명', animal: null, egg_allergen: true, ...overrides },
  { id: 'b-sauce', name: '참기름 소스', animal: '없음' },
], code, name);
const rows = (p: ReturnType<typeof product>, answers: Record<string, any>) => build_checklist(sg, p, answers).flatMap((group) => group.rows);
const row = (p: ReturnType<typeof product>, answers: Record<string, any>, id: string) => rows(p, answers).find((item) => item.id === id);
const ids = (p: ReturnType<typeof product>, answers: Record<string, any> = {}) => review_questions(p, 'sg', answers).map((q) => q.id);
// 모의 모델: 열린 사실 중 마지막 것을 골라(기본 순서와 다르게) 사실별 문장으로 쓴다. 입력은 JSON 문자열 그대로 받는다.
const mock_model: PickCaller = async ({ input }) => {
  const data = JSON.parse(input);
  const fact = data.open_facts.at(-1);
  const subject = fact.target === 'product' ? '이 완제품' : '{대상}';
  const texts: Record<string, string> = {
    animal_ingredient: `${subject}의 원료 명세서에 동물성 원료가 적혀 있나요?`,
    meat_or_animal_fat: `${subject}의 원료 명세서에 고기나 동물성 기름이 있나요?`,
    egg_ingredient: `${subject}에 계란이 원료로 쓰이나요?`,
    egg_item_form: `${subject}에 계란이 삶은 계란이나 지단처럼 그대로의 형태로 들어가나요?`,
    egg_salted_preserved: `${subject}의 계란이 소금에 절이거나 보존 처리한 계란인가요?`,
    small_amount_case: '이 완제품에 육류나 유지가 소량만 들어간 사례인가요?',
  };
  const choice = fact.choices.at(-1); // 입력이 준 (규칙, 출처) 쌍 중 하나
  return { rule_id: choice.rule_id, source_id: choice.source_id, fact_id: fact.fact_id, target: fact.target, question: texts[fact.fact_id] };
};

test('육류·유지, 가공란, 섭취 전 가열 규칙이 각각의 사실·업무·공식 원문과 연결된다', () => {
  assert.deepEqual(sg_rules.map((rule) => rule.id), ['sg_meat_fat_small_amount', 'sg_processed_egg', 'sg_rte_heating']);
  for (const rule of sg_rules) {
    assert.ok(rule.version && rule.summary && rule.applies.scope && rule.applies.origin && rule.exceptions.length, rule.id);
    assert.ok(rule.expected.questions && rule.expected.documents && rule.expected.exceptions, `${rule.id} 기대 결과`);
    for (const doc of rule.documents) {
      assert.ok(doc.owner && doc.timing && doc.required_when, doc.id);
      for (const id of doc.source_ids) assert.ok(rule.sources.includes(id), `${doc.id} 출처 ${id}`);
    }
    for (const id of rule.sources) {
      const source = sg_sources[id];
      const authority = rule.id === 'sg_rte_heating' ? 'https://sso.agc.gov.sg' : 'https://www.sfa.gov.sg';
      assert.equal(new URL(source.url).origin, authority);
      assert.ok(source.section && source.quote.length && source.checked_on, id);
    }
    for (const fact_id of rule.facts) {
      const fact = sg_facts[fact_id];
      assert.ok(fact.source_ids.some((id) => rule.sources.includes(id)), `${fact_id}의 출처가 ${rule.id} 출처에 있다`);
      for (const doc of fact.affects) assert.ok(sg_rules.some((item) => item.documents.some((d) => d.id === doc)), `${fact_id} → ${doc}`);
      assert.deepEqual(fact.options.map((option) => option.value), ['yes', 'no', 'unknown']);
    }
  }
  // 원문에 없는 수치 기준을 규칙·사실 문장에 두지 않는다(출처 인용·표 추출 메모 제외)
  const judged = JSON.stringify({ rules: sg_rules.map(({ summary, exceptions, expected, documents }) => ({ summary, exceptions, expected, documents })), facts: sg_facts });
  assert.doesNotMatch(judged, /\d+\s*%/);
});

test('기존 사례(테스트 떡볶이)와 새 제품(비빔 도시락)은 다른 사실·질문·서류: 떡볶이는 고명의 동물성 원료, 도시락은 알류 표시로 달걀은 알고 형태를 묻는다', () => {
  const t = tteokbokki();
  assert.deepEqual(open_facts(build_fact_sheet(t, {})).map((item) => `${item.fact}@${item.target}`), ['animal_ingredient@c2']);
  assert.deepEqual(ids(t), ['animal_p-garnish']);
  const e = egg_box();
  assert.equal(e.parts[1].egg, 'yes', '원재료(확인됨)의 알류 표시 → 달걀 있음');
  assert.deepEqual(open_facts(build_fact_sheet(e, {})).map((item) => `${item.fact}@${item.target}`), ['meat_or_animal_fat@c2', 'egg_item_form@c2'],
    '동물성 원료·달걀 원료는 제품 정보로 알아 묻지 않는다');
  assert.deepEqual(ids(e), ['sg_meat_fat_b-egg', 'sg_egg_item_b-egg']);
  // 답별 결과: 떡볶이는 고명 ‘없음’이면 두 규칙 모두 해당 없음.
  assert.equal(row(t, { 'animal_p-garnish': 'no' }, 'sfa_processed_egg')!.status, '해당 없음');
  assert.equal(row(t, { 'animal_p-garnish': 'no' }, 'sfa_meat_fat')!.status, '해당 없음');
  // 2026-12-05 기대값 변경: 예전에는 도시락의 지단(달걀 자체·염장 아님)만으로 가공란 서류 3종이 ‘필수’였다.
  // SFA 품목별 수입 요건(Eggs & Egg Products)은 ‘Eggs & Egg Products’로 분류되는 수입 품목에 적용되고 분류는 SFA 분류 도구로 확인하라고 한다
  // (sg_sources.sfa_import_eggs, 2026-12-05 HTML 대조). 고명의 형태만으로 도시락 전체의 분류·서류를 정하지 않고 수입 단위를 묻는다.
  const done = { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no' };
  assert.ok(ids(e, done).includes('sg_egg_unit'), '수입 단위(완제품 기준)를 한 번 묻는다');
  const egg_row = row(e, done, 'sfa_processed_egg')!;
  assert.deepEqual([egg_row.status, egg_row.wait_kind, egg_row.documents], ['판정 대기', 'info', undefined]);
  const meal = row(e, { ...done, sg_egg_unit: 'no' }, 'sfa_processed_egg')!;
  assert.deepEqual([meal.status, meal.wait_kind, meal.documents], ['판정 대기', 'official', undefined], '조리된 식사의 구성품 → 현지 수입자/SFA 분류 확인');
  assert.equal(row(e, done, 'sfa_meat_fat')!.status, '해당 없음');
});

test('제품명·코드만 바꾸면 사실표·질문·판정이 같고, 같은 이름에서 판단에 필요한 사실(원재료 확인 상태·알류 표시·달걀 형태)을 바꾸면 질문·결과가 달라진다', () => {
  const a = egg_box('시험 비빔 도시락', 'test-bibim-box');
  const b = egg_box('다른 이름 도시락', 'test-other-code');
  assert.deepEqual(build_fact_sheet(b, {}), build_fact_sheet(a, {}));
  assert.deepEqual(open_facts(build_fact_sheet(b, {})), open_facts(build_fact_sheet(a, {})));
  const answers = (p: ReturnType<typeof product>) => ({ [fact_question_id(p, 'meat_or_animal_fat', 'c2')!]: 'no', [fact_question_id(p, 'egg_item_form', 'c2')!]: 'yes',
    [fact_question_id(p, 'egg_salted_preserved', 'c2')!]: 'no' });
  const shape = (p: ReturnType<typeof product>) => rows(p, answers(p)).map(({ id, status, documents, wait_kind }) => ({ id, status, docs: documents?.map((doc) => doc.id), wait_kind }));
  assert.deepEqual(shape(b), shape(a), '제품명만 다르면 체크리스트 상태·서류가 같다');
  // 같은 이름, 원재료가 아직 미확인 → 알류 표시를 쓰지 않아 동물성 원료부터 묻는다
  const unconfirmed = egg_box('시험 비빔 도시락', 'test-bibim-box', { ingredients_status: 'needs_check' });
  assert.deepEqual(open_facts(build_fact_sheet(unconfirmed, {})).map((item) => item.fact), ['animal_ingredient']);
  // 같은 이름, 알류 표시 없음(원재료 확인됨) → ‘없음’으로 보지 않고 동물성 원료부터 묻는다
  const no_allergen = egg_box('시험 비빔 도시락', 'test-bibim-box', { egg_allergen: false });
  assert.deepEqual(ids(no_allergen), ['animal_b-egg']);
  assert.deepEqual(ids(no_allergen, { 'animal_b-egg': 'yes' }), ['animal_b-egg', 'sg_meat_fat_b-egg', 'sg_egg_b-egg'], '달걀 원료를 직접 묻는다');
  // 같은 제품, 달걀이 반죽에 섞임 → 가공란 해당 없음 + 분류 확인 안내
  const mixed = row(a, { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'no' }, 'sfa_processed_egg')!;
  assert.equal(mixed.status, '해당 없음');
  assert.ok(mixed.follow_ups!.some((item) => /Processed Food/.test(item.action)));
  assert.equal(ids(a, { 'sg_egg_item_b-egg': 'no' }).includes('sg_egg_preserved_b-egg'), false, '섞였으면 염장 질문 없음');
});

test('제품 정보로 답이 정해지면 질문 0회(모델도 부르지 않음), 모르면 판정 대기, 염장·보존이면 현지 수입자/SFA 확인 필요', async () => {
  const none = product([{ id: 'n1', name: '쌀떡', animal: '없음' }, { id: 'n2', name: '간장 소스', animal: '없음' }]);
  assert.deepEqual(ids(none), []);
  let calls = 0;
  const counted: PickCaller = async (request, signal) => { calls++; return mock_model(request, signal); };
  assert.deepEqual(await resolve_pick(build_fact_sheet(none, {}), env, counted), { status: 'done' });
  assert.equal(calls, 0);
  assert.equal(row(none, {}, 'sfa_processed_egg')!.status, '해당 없음');
  const e = egg_box();
  const unknown = row(e, { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'unknown' }, 'sfa_processed_egg')!;
  assert.equal(unknown.status, '판정 대기'); assert.equal(unknown.wait_kind, 'info'); assert.equal(unknown.documents, undefined);
  const salted = row(e, { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'yes', sg_egg_unit: 'yes' }, 'sfa_processed_egg')!;
  assert.equal(salted.status, '판정 대기'); assert.equal(salted.wait_kind, 'official');
  assert.match(salted.name + salted.reason, /현지 수입자를 통해 SFA에 확인/);
});

test('범위 밖 제품(수산물 원료: 육류·유지도 달걀도 아님)은 ‘추가 조사 필요’, 필요한 서류 없음으로 보이지 않는다', () => {
  const fish = product([{ id: 'f1', name: '어묵', animal: '있음' }, { id: 'f2', name: '간장 소스', animal: '없음' }], 'test-fishcake', '시험 어묵탕');
  const answers = { sg_meat_fat_f1: 'no', sg_egg_f1: 'no' };
  const all = rows(fish, answers);
  const uncovered = all.find((item) => item.id === 'sg_uncovered_animal')!;
  assert.equal(uncovered.status, '판정 대기'); assert.equal(uncovered.wait_kind, 'research');
  assert.match(uncovered.reason, /어묵/);
  assert.match(uncovered.reason, /별도 품목 요건.*Fish & Fish Products/);
  assert.equal(all.find((item) => item.id === 'inspection')!.wait_kind, 'research', '수록 범위 밖 품목 요건 행은 항상 추가 조사');
  assert.equal(all.find((item) => item.id === 'sfa_meat_fat')!.status, '해당 없음');
  assert.equal(all.find((item) => item.id === 'sfa_processed_egg')!.status, '해당 없음');
  assert.equal(candidate_rules(build_fact_sheet(fish, answers)).length, 0, '열린 사실이 없어 관련 규칙 후보도 없다');
  assert.equal(rows(fish, { sg_meat_fat_f1: 'no' }).some((item) => item.id === 'sg_uncovered_animal'), false, '달걀 여부를 모르면 아직 범위 밖으로 단정하지 않는다');
});

test('AI 선택: 모의 모델이 기본 순서와 다른 미확인 사실을 고르고, 서버가 규칙·사실·대상·출처·문장을 검증한다. 모델 입력에 제품명·구성품 이름이 없다', async () => {
  const e = egg_box();
  const sheet = build_fact_sheet(e, {});
  const input = pick_input(sheet);
  for (const secret of ['시험 비빔 도시락', 'test-bibim-box', '지단 고명', '참기름 소스', 'b-egg', 'b-rice']) assert.ok(!input.includes(secret), `모델 입력에 ${secret} 없음`);
  assert.ok(!input.includes(sg_sources.sfa_classification_faq.quote[0]), '공식 페이지 원문을 통째로 보내지 않는다');
  const result = await resolve_pick(sheet, env, mock_model);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.equal(result.by, 'ai');
  assert.deepEqual([result.pick.rule_id, result.pick.fact_id, result.pick.target], ['sg_processed_egg', 'egg_item_form', 'c2']);
  assert.notEqual(result.pick.fact_id, default_pick(sheet)!.fact_id, '기본 순서(육류·유지)와 다른 사실을 골랐다');
  assert.match(result.pick.question, /\{대상\}에 계란이/);
  assert.ok(sg_facts.egg_item_form.source_ids.includes(result.pick.source_id));
  // 떡볶이에서는 같은 모의 모델이 다른 사실(고명의 동물성 원료)을 고른다
  const other = await resolve_pick(build_fact_sheet(tteokbokki(), {}), env, mock_model);
  assert.equal(other.status === 'ok' && other.pick.fact_id, 'animal_ingredient');
});

test('AI 실패·시간 초과·잘못된 응답이면 규칙이 연결된 기본 질문으로 진행하고, 필수 서류는 그대로 나온다', async () => {
  const e = egg_box();
  const sheet = build_fact_sheet(e, {});
  const expected = default_pick(sheet)!;
  assert.deepEqual([expected.rule_id, expected.fact_id, expected.target], ['sg_meat_fat_small_amount', 'meat_or_animal_fat', 'c2']);
  const base = { rule_id: 'sg_processed_egg', source_id: 'sfa_classification_table', fact_id: 'egg_item_form', target: 'c2', question: '{대상}에 달걀이 삶은 달걀처럼 자체 형태로 들어가나요?' };
  const cases: [string, PickCaller | null, string][] = [
    ['키 없음', null, 'key_missing'],
    ['API 오류', async () => { throw new Error('boom'); }, 'api_error'],
    ['시간 초과', () => new Promise(() => {}), 'timeout'],
    ['형식 아님', async () => 'text', 'invalid_not_object'],
    ['없는 사실', async () => ({ ...base, fact_id: 'halal' }), 'invalid_unknown_fact'],
    ['이미 아는 사실', async () => ({ ...base, fact_id: 'egg_ingredient', question: '{대상}에 달걀이 들어가나요?' }), 'invalid_already_answered'],
    ['열리지 않은 사실', async () => ({ ...base, fact_id: 'egg_salted_preserved', question: '{대상}의 달걀이 염장 달걀인가요?' }), 'invalid_not_open'],
    ['다른 규칙', async () => ({ ...base, rule_id: 'sg_meat_fat_small_amount' }), 'invalid_rule_mismatch'],
    ['다른 출처', async () => ({ ...base, source_id: 'sfa_classification_faq' }), 'invalid_source_mismatch'],
  ];
  for (const [name, call, reason] of cases) {
    const result = await resolve_pick(sheet, call ? env : { key: '', model: 'mock-model' }, call ?? mock_model, 30);
    assert.equal(result.status, 'ok', name);
    if (result.status !== 'ok') continue;
    assert.deepEqual([result.by, result.fallback], ['default', reason], name);
    assert.deepEqual(result.pick, expected, `${name}: 기본 질문`);
  }
  // PR #35 후속: 사실·대상·규칙·출처는 맞고 문장만 틀리면 기본 선택(첫 열린 사실)으로 바꾸지 않고, AI가 고른 사실·대상의 검토된 질문을 쓴다.
  // (예전 기대값: 아래 다섯 경우도 by default · 첫 열린 사실(육류·유지)이었다.)
  const reviewed = { ...base, question: model_template(sg_facts.egg_item_form), wording: 'reviewed' };
  const wording_cases: [string, string, string][] = [
    ['부정형', '{대상}에 달걀이 자체 형태로 들어가지 않나요?', 'wording_question_negative'],
    ['뜻 누락', '{대상}에 우유가 들어가나요?', 'wording_question_meaning'],
    ['수치 기준', '{대상}에 달걀이 5% 이상 자체 형태로 들어가나요?', 'wording_question_threshold'],
    ['결론 질문', '{대상}의 달걀 형태가 승인 대상인가요?', 'wording_question_conclusion'],
    ['자리표시자 없음', '지단 고명에 달걀이 자체 형태로 들어가나요?', 'wording_question_placeholder'],
  ];
  for (const [name, question, reason] of wording_cases) {
    const result = await resolve_pick(sheet, env, async () => ({ ...base, question }), 30);
    assert.equal(result.status, 'ok', name);
    if (result.status !== 'ok') continue;
    assert.deepEqual([result.by, result.fallback], ['ai', reason], name);
    assert.deepEqual(result.pick, reviewed, `${name}: AI가 고른 사실·대상(달걀 형태 c2)의 검토된 질문`);
  }
  // 기본 질문(육류·유지)부터 답해도 같은 답이면 같은 체크리스트: 독립 품목이면 필수 서류가 사라지지 않는다
  const answers = { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no', sg_egg_unit: 'yes' };
  assert.equal(row(e, answers, 'sfa_processed_egg')!.status, '필수');
  assert.equal(row(e, answers, 'sfa_processed_egg')!.documents!.length, 3);
});

test('답은 규칙·사실·구성품 ID로 저장: 질문 문장이 달라도 같은 답이면 같은 체크리스트, 스냅샷의 체크리스트 행도 같다', () => {
  const e = egg_box();
  const answers = { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no', sg_egg_unit: 'no' };
  const ai = build_snapshot(sg, e, answers, {}, (q) => q.id === 'sg_egg_item_b-egg' ? '지단 고명에 계란이 그대로의 형태로 들어가나요?' : q.title);
  const base = build_snapshot(sg, e, answers, {});
  assert.deepEqual(ai.groups, base.groups);
  assert.deepEqual(ai.tasks, base.tasks);
  assert.notDeepEqual(ai.answers, base.answers, '화면에 보인 질문 문장만 다르다');
  assert.ok(base.basis.some((item) => item.label === 'SFA 가공란' && /판정 대기/.test(item.value)), '조리된 식사의 구성품 → 판정 대기');
  // 예전 형식 스냅샷(판정 대기 종류·규칙 ID 없음)도 그대로 열린다
  const old = JSON.parse(JSON.stringify(base));
  for (const group of old.groups) for (const r of group.rows) { delete r.wait_kind; delete r.rule; }
  assert.ok(parse_snapshot(old));
});

test('의존 답 초기화: 동물성 원료·달걀 답을 바꾸면 그 구성품의 달걀 형태·염장 답이 비워진다(다른 구성품 답은 유지)', () => {
  let answers: any = { animal_x: 'yes', sg_egg_x: 'yes', sg_egg_item_x: 'yes', sg_egg_preserved_x: 'no', sg_meat_fat_x: 'no', sg_egg_y: 'yes', sg_egg_item_y: 'yes' };
  answers = apply_answer(answers, 'sg_egg_item_x', 'no');
  assert.equal(answers.sg_egg_preserved_x, undefined); assert.equal(answers.sg_egg_x, 'yes');
  answers = apply_answer(answers, 'sg_egg_x', 'no');
  assert.equal(answers.sg_egg_item_x, undefined);
  answers = apply_answer(answers, 'animal_x', 'no');
  assert.deepEqual(Object.keys(answers).sort(), ['animal_x', 'sg_egg_item_y', 'sg_egg_y'], '같은 구성품의 싱가포르 답만 비운다');
});

test('새로고침·이어서 검토: 달걀 답을 구성품 ID로 저장·복원, 예전 초안(달걀 답 없음)도 열리고 다음 미답 질문으로 이어진다. 동명 구성품도 ID로 구별', () => {
  const twin = () => product([
    { id: 't1', name: '고명', animal: null, egg_allergen: true }, { id: 't2', name: '고명', animal: null, egg_allergen: true }, { id: 't3', name: '소스', animal: '없음' },
  ], 'test-twin', '시험 동명');
  const p = twin();
  let input: ReviewInput = empty_input;
  for (const [id, value] of [['sg_meat_fat_t1', 'no'], ['sg_egg_item_t1', 'yes'], ['sg_egg_preserved_t1', 'no'], ['sg_meat_fat_t2', 'no'], ['sg_egg_item_t2', 'no'], ['sg_egg_unit', 'yes']] as const) {
    input = apply_choice(input, id, value);
  }
  const flow = { reached: 'result' as const, view: 'result' as const, current: null, index: 0 };
  const draft = JSON.parse(JSON.stringify(encode_draft(p, 'sg', input, flow)));
  assert.ok(draft.answers.some((item: any) => item.q === 'sg_egg_item' && item.part === 'id:t1' && item.value === 'yes'));
  assert.ok(draft.answers.some((item: any) => item.q === 'sg_egg_item' && item.part === 'id:t2' && item.value === 'no'));
  // 구성품 순서가 바뀌어도 ID로 같은 답
  const swapped = product([
    { id: 't2', name: '고명', animal: null, egg_allergen: true }, { id: 't1', name: '고명', animal: null, egg_allergen: true }, { id: 't3', name: '소스', animal: '없음' },
  ], 'test-twin', '시험 동명');
  const restored = restore_drafts(swapped, [{ country: 'sg', draft, updated_at: '2026-12-05T01:00:00Z' }]);
  assert.equal(restored.input.answers.sg_egg_item_t1, 'yes'); assert.equal(restored.input.answers.sg_egg_item_t2, 'no');
  assert.equal(row(swapped, restored.input.answers, 'sfa_processed_egg')!.status, '필수');
  assert.equal(restored.recheck.sg, undefined, '다시 확인할 답 없음');
  // 예전 초안: 달걀 답이 없는 v2 초안(육류·유지만 답함) → 열리고, 달걀 형태 질문이 미답으로 남는다
  const old = JSON.parse(JSON.stringify(encode_draft(p, 'sg', apply_choice(empty_input, 'sg_meat_fat_t1', 'no'), { reached: 'traits', view: 'traits', current: { q: 'sg_meat_fat', part: 'id:t1' } as any, index: 0 } as any)));
  old.answers = old.answers.filter((item: any) => !item.q.startsWith('sg_egg'));
  const back = restore_drafts(p, [{ country: 'sg', draft: old, updated_at: '2026-12-01T01:00:00Z' }]);
  assert.equal(back.input.answers.sg_meat_fat_t1, 'no');
  const questions = review_questions(p, 'sg', back.input.answers);
  assert.ok(questions.some((q) => q.id === 'sg_egg_item_t1' && !back.input.answers[q.id]), '새 규칙 질문은 미답');
});

test('흐름: AI가 고른 다음 질문(next_id)으로 ①→② 첫 질문과 ‘다음’이 이동하고, 미답이 없으면 목록 순서대로 ③', () => {
  const e = egg_box();
  const questions = review_questions(e, 'sg', {});
  const first = next_from_hs(start_flow, questions, 'sg_egg_item_b-egg', {});
  assert.equal(first.flow.current, 'sg_egg_item_b-egg');
  const answers = { 'sg_egg_item_b-egg': 'yes' } as const;
  const list = review_questions(e, 'sg', answers);
  const move = next_question(first.flow, list, answers, 'sg_meat_fat_b-egg')!;
  assert.equal(move.flow.current, 'sg_meat_fat_b-egg', '고른 미답 질문으로');
  const fallback = next_question(first.flow, list, answers, null)!;
  assert.equal(fallback.flow.current, 'sg_meat_fat_b-egg', '선택이 없으면 첫 미답 질문');
  const all = { 'sg_egg_item_b-egg': 'yes', 'sg_meat_fat_b-egg': 'no', 'sg_egg_preserved_b-egg': 'no', sg_egg_unit: 'no' } as const;
  const final = review_questions(e, 'sg', all);
  const last = { reached: 'traits' as const, view: 'traits' as const, current: final.at(-1)!.id, index: final.length - 1 };
  assert.equal(next_question(last, final, all, null)!.to, 'result');
});

test('제품 A/B 전환: 요청 보관소는 제품코드 + 사실표로 나눠 다른 제품의 질문을 섞지 않고, 같은 상태는 한 번만 요청한다', async () => {
  const calls: string[] = [];
  const store = sg_pick_store(async (sheet) => { calls.push(sheet_signature(sheet)); return { status: 'done' }; });
  const a = build_fact_sheet(egg_box(), {});
  const b = build_fact_sheet(egg_box('다른 이름 도시락', 'test-other-code'), {});
  store.need(`A|${sheet_signature(a)}`, a); store.need(`A|${sheet_signature(a)}`, a);
  store.need(`B|${sheet_signature(b)}`, b);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(calls.length, 2, '사실표가 같아도 제품이 다르면 따로, 같은 제품·상태는 한 번');
  assert.equal(store.state(`A|${sheet_signature(a)}`).status, 'ready');
  assert.equal(store.state(`C|x`).status, 'waiting');
  // 닫으면 진행 중 요청을 취소하고 결과를 남기지 않는다
  let aborted = false;
  const slow = sg_pick_store((_, signal) => new Promise((_, reject) => { signal.addEventListener('abort', () => { aborted = true; reject(new Error('abort')); }); }));
  slow.need('A|1', a); slow.close();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(aborted, true); assert.equal(slow.state('A|1').status, 'waiting');
});

test('서버 입력 검사: 형식이 다르거나 이름·알 수 없는 사실이 든 사실표는 거부하고, 서버 응답도 화면 사실표로 다시 검사한다', () => {
  const sheet = build_fact_sheet(egg_box(), {});
  assert.ok(parse_fact_sheet(JSON.parse(JSON.stringify(sheet))));
  assert.equal(parse_fact_sheet({ ...sheet, targets: ['지단 고명'] }), null);
  assert.equal(parse_fact_sheet({ ...sheet, known: [{ fact: 'halal', target: 'c1', value: 'yes', from: 'answer' }] }), null);
  assert.equal(parse_fact_sheet({ ...sheet, known: [{ fact: 'small_amount_case', target: 'c1', value: 'yes', from: 'answer' }] }), null);
  assert.equal(parse_fact_sheet({ ...sheet, known: [...sheet.known, sheet.known[0]] }), null, '같은 사실 중복');
  assert.equal(check_pick(sheet, default_pick(sheet)).ok, true, '기본 질문도 검사를 통과한다');
});

test('체크리스트 3구분: 현재 준비할 서류 / 정보 부족 판정 대기 / 수록 범위 밖 추가 조사. 프랑스(판정 대기 종류 없음)는 구분 요약을 쓰지 않는다', () => {
  const e = egg_box();
  const waiting = checklist_split(rows(e, { 'sg_meat_fat_b-egg': 'no' }))!;
  assert.ok(waiting.waiting.some((item) => item.id === 'sfa_processed_egg'), '달걀 형태 미답 → 판정 대기');
  assert.ok(!waiting.ready.some((item) => item.id === 'sfa_processed_egg'));
  assert.ok(waiting.research.some((item) => item.id === 'inspection'), '범위 밖 품목 요건은 항상 추가 조사');
  const done = checklist_split(rows(e, { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no', sg_egg_unit: 'yes' }))!;
  assert.ok(done.ready.some((item) => item.id === 'sfa_processed_egg' && item.documents?.length === 3));
  assert.ok(!done.waiting.some((item) => item.id === 'sfa_processed_egg'));
  const fr_rows = build_checklist({ code: 'fr', name: '프랑스' }, e, {}).flatMap((group) => group.rows);
  assert.equal(checklist_split(fr_rows), null);
});

test('AI 순서로 답한 경우: 목록 중간 질문에서 마지막 답을 하면 ‘다음’은 ③(체크리스트 보기), 프랑스처럼 next_id가 없으면 목록 순서', () => {
  // 격리 브라우저에서 발견: 달걀 형태(2/3) → 염장(3/3) → 육류·유지(1/3) 순서로 답한 뒤 ‘다음’이 이미 답한 2/3으로 갔다.
  const e = egg_box();
  const all = { 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no', 'sg_meat_fat_b-egg': 'no', sg_egg_unit: 'no' } as const;
  const list = review_questions(e, 'sg', all);
  assert.equal(list[0].id, 'sg_meat_fat_b-egg');
  const flow = { reached: 'traits' as const, view: 'traits' as const, current: list[0].id, index: 0 };
  assert.equal(next_question(flow, list, all, null)!.to, 'result');
  assert.equal(is_last_question(flow, list, all, null), true, '버튼 이름은 체크리스트 보기');
  assert.equal(next_question(flow, list, all)!.to, 'card', 'next_id 없음(다른 국가) → 기존처럼 다음 질문');
  assert.equal(is_last_question(flow, list, all), false);
});

test('알류 표시로 동물성 원료를 아는 구성품: 싱가포르 동물성 원료 행은 판정 대기로 남지 않고(질문도 없음), 프랑스는 기존처럼 질문·답 기준', () => {
  // 격리 브라우저에서 발견: 비빔 도시락의 ‘동물성 원료 관련 서류·평가 자료’ 행이 묻지 않는 질문을 기다리며 판정 대기로 남았다.
  const e = egg_box();
  const done = { 'sg_meat_fat_b-egg': 'no', 'sg_egg_item_b-egg': 'yes', 'sg_egg_preserved_b-egg': 'no' };
  const animal = row(e, done, 'animal')!;
  assert.equal(animal.wait_kind, 'official', '정보 부족이 아니라 원료 종류별 서류를 현지 수입자가 확인');
  assert.ok(!checklist_split(rows(e, done))!.waiting.some((item) => item.id === 'animal' && item.wait_kind === 'info'));
  assert.equal(row(egg_box('x', 'x', { egg_allergen: false }), {}, 'animal')!.wait_kind, 'info', '유무를 모르면 정보 부족');
  assert.match(animal.reason, /지단 고명에 동물성 원료가 있습니다/);
  assert.ok(!(animal.follow_ups ?? []).some((item) => /동물성 원료 유무를 확인/.test(item.action)));
  const fr_animal = build_checklist({ code: 'fr', name: '프랑스' }, e, {}).flatMap((group) => group.rows).find((item) => item.id === 'animal')!;
  assert.equal(fr_animal.status, '판정 대기', '프랑스는 동물성 원료 질문(animal_n)에 답하기 전까지 대기');
});

test('모델 입력의 choices: 열린 사실마다 서버 검증을 통과하는 (규칙, 출처) 쌍만 주고, 모든 쌍이 check_pick을 통과한다(두 규칙에 걸친 동물성 원료 포함)', async () => {
  // 격리 브라우저에서 발견: 동물성 원료(두 규칙 공통)에서 가공란 규칙 + 육류 FAQ 출처를 고르면 source_mismatch로 기본 질문이 됐다.
  for (const p of [tteokbokki(), egg_box()]) {
    const sheet = build_fact_sheet(p, {});
    const data = JSON.parse(pick_input(sheet));
    for (const fact of data.open_facts) {
      assert.ok(fact.choices.length > 0, fact.fact_id);
      for (const choice of fact.choices) {
        const question = fact.target === 'product' ? '이 완제품에 육류나 동물성 유지가 소량 함유된 사례인가요?' : undefined;
        const pick = { ...choice, fact_id: fact.fact_id, target: fact.target, question: question ?? default_pick({ ...sheet })!.question };
        if (fact.fact_id !== default_pick(sheet)!.fact_id) continue; // 문장 검사는 기본 질문 사실로만 확인
        assert.equal(check_pick(sheet, pick).ok, true, JSON.stringify(choice));
      }
    }
  }
  const t = JSON.parse(pick_input(build_fact_sheet(tteokbokki(), {})));
  assert.deepEqual([...new Set(t.open_facts[0].choices.map((c: any) => c.rule_id))].sort(), ['sg_meat_fat_small_amount', 'sg_processed_egg']);
  const result = await resolve_pick(build_fact_sheet(tteokbokki(), {}), env, mock_model);
  assert.deepEqual(result.status === 'ok' && [result.by, result.pick.rule_id, result.pick.fact_id], ['ai', 'sg_processed_egg', 'animal_ingredient'], '가공란 규칙 쪽 쌍으로도 AI 질문 통과');
});
