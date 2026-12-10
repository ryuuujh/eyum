import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProductDetail } from '../src/features/products/data.ts';
import { sample_components, sample_products, sample_status } from '../src/features/products/sample.ts';
import { to_shared, type SharedField } from '../src/features/products/share.ts';
import { build_checklist, row_waiting_questions } from '../src/features/regulations/checklist.ts';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { next_from_hs, start_flow, type ReviewFlow } from '../src/features/regulations/review_flow.ts';
import { apply_choice, empty_input } from '../src/features/regulations/review_input.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { read_product, type Answers } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { countries, memory_db } from './screen_sim_helpers.mts';

const question_id = 'sg_heating_purpose';
const row_id = 'sg_rte_heating';
const finished: ReviewFlow = { reached: 'result', view: 'result', current: question_id, index: 0 };

function field(key: string, value: string, status: SharedField['status'] = 'confirmed'): SharedField {
  const [scope, item, name] = key.split('.');
  return { key, scope: scope as SharedField['scope'], component: null,
    ...(scope === 'component' ? { component_id: item } : {}), field: name ?? item, value, raw: value, status,
    usable: status === 'confirmed', doc_key: null, label: '', status_label: '', wait_reason: null, wait_label: null, note: null, uses: [] };
}

function product({ code = 'sample-A', name = '시험 제품', rice_type = '떡류', type_status = 'confirmed',
  steamed = '예', storage = '상온', cooking = '온수를 붓는다', amount = 80, reverse = false }:
  { code?: string; name?: string; rice_type?: string; type_status?: SharedField['status'];
    steamed?: string; storage?: string; cooking?: string; amount?: number; reverse?: boolean } = {}) {
  const components = [
    { id: 'a', name: '구성품 A', amount, unit: 'g', quantity: 1, ingredients: [{ name: '쌀', children: [] }] },
    { id: 'b', name: '구성품 B', amount: 12, unit: 'g', quantity: 1, ingredients: [{ name: '소금', children: [] }] },
  ];
  return read_product({ code, name_ko: name, components: reverse ? components.reverse() : components, fields: [
    field('component.a.food_type_kr', rice_type, type_status), field('component.b.food_type_kr', '복합조미식품'),
    field('component.a.animal_ingredient', '없음'), field('component.b.animal_ingredient', '없음'),
    field('component.a.ingredients', '쌀'), field('component.b.ingredients', '소금'),
    field('component.a.steamed', steamed), field('product.storage_condition', storage), field('product.cooking_en', cooking),
  ] });
}

function heating_row(p: ReturnType<typeof product>, answers: Answers = {}, country: 'sg' | 'fr' = 'sg') {
  return build_checklist(countries[country], p, answers).flatMap((group) => group.rows).find((row) => row.id === row_id);
}

test('동물성 원료가 없는 등록 제품은 확인된 떡류 구성품이 있을 때만 SG ②에서 안전 가열 목적을 한 번 묻는다', () => {
  const p = product();
  const questions = review_questions(p, 'sg', {});
  assert.deepEqual(questions.map((q) => q.id), [question_id]);
  assert.equal(next_from_hs(start_flow, questions).flow.current, question_id);
  assert.deepEqual(questions[0].options.map((option) => option.value).sort(), ['no', 'unknown', 'yes']);
  const waiting = heating_row(p)!;
  assert.equal(waiting.status, '판정 대기');
  assert.deepEqual(row_waiting_questions(waiting, questions).map((item) => item.target), ['q_' + question_id]);
  for (const other of [product({ rice_type: '면류', name: '떡볶이' }), product({ type_status: 'needs_check' })]) {
    assert.ok(!review_questions(other, 'sg', {}).some((question) => question.id === question_id));
    assert.equal(heating_row(other), undefined);
  }
  assert.ok(!review_questions(p, 'fr', {}).some((q) => q.id === question_id));
  assert.equal(heating_row(p, {}, 'fr'), undefined);
});

test('가열 목적 답변은 즉석섭취 기준 확인과 미확정 상태를 구분하며 시험성적서 제출을 일괄 요구하지 않는다', () => {
  const p = product();
  for (const [value, expected] of [['no', '필수'], ['yes', '판정 대기'], ['unknown', '판정 대기']] as const) {
    const row = heating_row(p, { [question_id]: value })!;
    assert.equal(row.status, expected);
    assert.equal(row.official, true);
    assert.ok(!row.documents?.some((doc) => doc.kind === 'submit'));
    if (value === 'no') assert.ok(row.documents?.some((doc) => doc.kind === 'prep'));
    if (value === 'yes') assert.equal(row.wait_kind, 'official');
    if (value === 'unknown') assert.deepEqual(row.needs, [question_id]);
  }
});

test('SG 초안은 국가와 제품별로 분리되고 답변 당시 문구와 체크리스트를 이력에 보존한다', async () => {
  const a = product();
  const b = product({ code: 'sample-B' });
  const store = supabase_review_store(memory_db().client, 'user-a');
  const question = review_questions(a, 'sg', {}).find((q) => q.id === question_id)!;
  const input = apply_choice(empty_input, question_id, 'no', { text: question.title, by: 'base' });
  await store.save_draft(a.code, 'sg', encode_draft(a, 'sg', input, finished));
  const fr_draft = encode_draft(a, 'fr', input);
  assert.deepEqual(fr_draft.answers, []);
  assert.equal(fr_draft.heating_basis, undefined);
  await store.save_draft(a.code, 'fr', fr_draft);
  const rows = await store.load_drafts(a.code);
  const restored = restore_drafts(product({ reverse: true }), rows);
  assert.equal(restored.input.answers[question_id], 'no');
  assert.equal(restored.input.shown?.[question_id]?.text, question.title);
  assert.equal(restored.flows.sg?.view, 'result');
  assert.equal(restore_drafts(b, await store.load_drafts(b.code)).input.answers[question_id], undefined);
  const saved = JSON.stringify(build_snapshot(countries.sg, a, input.answers, {}, () => question.title, () => 'base'));
  const after = apply_choice(input, question_id, 'yes');
  assert.equal(heating_row(a, after.answers)?.status, '판정 대기');
  const history = parse_snapshot(JSON.parse(saved))!;
  assert.deepEqual(history.answers.map(({ question, answer }) => [question, answer]),
    [[question.title, question.options.find((o) => o.value === 'no')!.label]]);
  assert.equal(history.basis.find((item) => item.label === '섭취 전 가열 목적')?.value, history.answers[0].answer);
  assert.equal(history.groups.flatMap((group) => group.rows).find((row) => row.id === row_id)?.status, '필수');
});

test('배합이나 가열 판단 근거를 수정한 경우에만 유효하던 가열 답과 문구를 다시 묻는다', () => {
  const before = product();
  const reply = apply_choice(empty_input, question_id, 'no', { text: '답할 당시 질문', by: 'base' });
  const draft = encode_draft(before, 'sg', reply, finished);
  const rows = [{ country: 'sg' as const, draft, updated_at: '2026-12-08T00:00:00Z' }];
  for (const after of [product({ amount: 90 }), product({ steamed: '아니오' }), product({ storage: '냉장' }),
    product({ cooking: '제조사의 조리 안내 변경' })]) {
    const restored = restore_drafts(after, rows);
    assert.equal(restored.input.answers[question_id], undefined);
    assert.equal(restored.input.shown?.[question_id], undefined);
    assert.equal(restored.flows.sg?.current, question_id);
    assert.equal(restored.flows.sg?.view, 'traits');
    assert.equal(heating_row(after, restored.input.answers)?.status, '판정 대기');
  }
  assert.equal(restore_drafts(product({ rice_type: '면류' }), rows).input.answers[question_id], undefined);
  const unrelated = restore_drafts(product({ name: '표시 제품명 변경' }), rows);
  assert.equal(unrelated.input.answers[question_id], 'no');
});

test('가열 규칙 이전에 마친 v2 초안은 결과 화면에서 새 항목만 미답으로 표시한다', () => {
  const p = product();
  const old = encode_draft(p, 'sg', empty_input, { ...finished, current: null });
  assert.equal(old.heating_basis, undefined);
  const restored = restore_drafts(p, [{ country: 'sg', draft: old, updated_at: '2026-12-07T00:00:00Z' }]);
  assert.equal(restored.flows.sg?.view, 'result');
  assert.equal(restored.input.answers[question_id], undefined);
  assert.deepEqual(heating_row(p, restored.input.answers)?.needs, [question_id]);
});

test('제품 관리 규제용 외부 응답에서 조리 안내만 바뀌면 가열 답을 지우고 다른 구성품의 원료 답은 복원한다', () => {
  const base = sample_products[0];
  const [rice, garnish] = sample_components;
  const detail: ProductDetail = {
    product: { ...base, code: 'sample-share', cooking_en: 'Warm before serving.' },
    components: [rice, garnish].map((component, i) => ({ component, nutrition: null, amount: 10, unit: 'g', quantity: 1, sort_order: i + 1 })),
    ingredients: [], exportInfo: null, packaging: [], labelTexts: [],
    statuses: [
      ...sample_status.map((row) => row.entity_id === rice.id && row.field_key === 'food_type_kr' ? { ...row, status: 'confirmed' as const } : row),
      { ...sample_status[0], entity_type: 'product', entity_id: base.id, field_key: 'cooking_en', status: 'confirmed' },
    ],
  };
  function read_external(d: ProductDetail) {
    const shared = to_shared(d, { for: '규제', external: true });
    assert.equal(shared.fields.find((f) => f.key === 'product.cooking_en')?.value, d.product.cooking_en);
    return read_product(shared);
  }
  const before = read_external(detail);
  const other_id = 'animal_' + garnish.id;
  const replies = apply_choice(apply_choice(empty_input, other_id, 'no'), question_id, 'no', { text: '답할 때 보인 가열 질문', by: 'base' });
  const draft = encode_draft(before, 'sg', replies, finished);
  const rows = [{ country: 'sg' as const, draft, updated_at: '2026-12-08T00:00:00Z' }];
  assert.equal(restore_drafts(read_external(detail), rows).input.answers[question_id], 'no');
  const after = read_external({ ...detail, product: { ...detail.product, cooking_en: 'Cook thoroughly before serving.' } });
  const restored = restore_drafts(after, rows);
  assert.deepEqual(restored.input.answers, { [other_id]: 'no' });
  assert.equal(restored.input.shown?.[question_id], undefined);
  assert.equal(restored.recheck.sg?.changed, 1);
  assert.equal(restored.flows.sg?.current, question_id);
  assert.equal(heating_row(after, restored.input.answers)?.status, '판정 대기');
});

test('가열 기준 확인 체크와 증빙은 배합·조리 지침이 같을 때만 이어지고 구성품 순서 변경은 허용한다', () => {
  const before = product();
  const answers = { [question_id]: 'no' } as const;
  const key = ready_items(heating_row(before, answers)!)[0].entry;
  const file = { id: '11111111-1111-4111-8111-111111111111', name: '가상 기준 확인.pdf' };
  function saved_preparation(p: typeof before) {
    const snapshot = build_snapshot(countries.sg, p, answers, {}, undefined, undefined, [key], new Map([[key, file]]));
    return snapshot.groups.flatMap((g) => g.rows).find((row) => row.id === row_id)!.documents![0];
  }
  const original = saved_preparation(before);
  assert.equal(original.ready, true);
  assert.deepEqual(original.evidence, file);
  const reordered = product({ reverse: true });
  assert.equal(ready_items(heating_row(reordered, answers)!)[0].entry, key);
  assert.deepEqual(saved_preparation(reordered).evidence, file);
  for (const replacement of [product({ amount: 90 }), product({ cooking: '새로운 가열 지침' })]) {
    assert.notEqual(ready_items(heating_row(replacement, answers)!)[0].entry, key);
    const changed = saved_preparation(replacement);
    assert.equal(changed.ready, false);
    assert.equal(changed.evidence, undefined);
  }
  const ambiguous = { ...before.parts[1], id: undefined };
  const with_twins = { ...before, parts: [before.parts[0], ambiguous, { ...ambiguous }] };
  assert.deepEqual(ready_items(heating_row(with_twins, answers)!), []);
  assert.deepEqual(original.evidence, file);
});
