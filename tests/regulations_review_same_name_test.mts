// 동명 구성품 보완 회귀 시험(2026-12-04): 중량 맞바꿈과 완제품 소량 답, 같은 이름 새 떡으로 교체 후 이어서 검토, 괄호가 든 동명 구성품의 번호 표시.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_same_name_test.mts
// 화면과 같은 경로: 제품 응답 읽기(read_product) → 화면 질문(review_questions)에 답 → 초안 저장(encode_draft, JSON 왕복) → 복원(restore_drafts) → 체크리스트·저장 결과(build_snapshot).
// 구성품 ID·원재료·중량은 가상 시험 입력이다. 같은 시험을 수정 전 코드에서도 실행해 실패를 확인했다(작업 기록).
// 예전 v2 초안 fixture는 수정 전 코드(a7b0ad8)의 인코더로 만든 저장 JSON을 그대로 붙였다(구성품별 중량 기록 없음).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product, steam_question_id } from '../src/features/regulations/screening.ts';
import { apply_choice, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts, type StoredDraft } from '../src/features/regulations/review_draft.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { meat_fat_question_id, review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { fr_ids } from '../src/features/regulations/eu_composite.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
const tree = (names: string[]) => names.map((name) => ({ name, name_en: null, origin: null, is_organic: false, is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null, children: [] }));
type Comp = { id: string; name: string; animal: '있음' | '없음' | null; tree: string[]; amount: number; steamed?: 'missing' };
function product(comps: Comp[], { code = 'mix-test', hs6 = null as string | null } = {}) {
  const components = comps.map((c) => ({ id: c.id, name: c.name, amount: c.amount, unit: 'g', quantity: 1, ingredients: tree(c.tree) }));
  const fields: any[] = comps.flatMap((c) => {
    const base = { scope: 'component', component: c.name, component_id: c.id, wait_label: null };
    const list: any[] = [{ ...base, key: `component.${c.id}.animal_ingredient`, field: 'animal_ingredient', value: c.animal,
      status: c.animal ? 'confirmed' : 'missing', status_label: c.animal ? '확인됨' : '미확인', usable: !!c.animal }];
    if (c.steamed) list.push({ ...base, key: `component.${c.id}.steamed`, field: 'steamed', value: null, status: 'missing', status_label: '미확인', usable: false });
    return list;
  });
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(hs6 ? { key: 'export.hs6', value: '1901.90', raw: hs6, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null }
    : { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '동명 구성품 시험', components, fields } as any);
}
type P = ReturnType<typeof product>;
const part = (p: P, id: string) => p.parts.find((item) => item.id === id)!;
const row = (country: 'sg' | 'fr', draft: unknown): StoredDraft => ({ country, draft: JSON.parse(JSON.stringify(draft)), updated_at: '2026-12-04T01:00:00Z' });
const rows_of = (country: typeof sg | typeof fr, p: P, input: ReviewInput) => build_snapshot(country, p, input.answers, input.texts).groups.flatMap((g) => g.rows);
const status_of = (country: typeof sg | typeof fr, p: P, input: ReviewInput, id: string) => rows_of(country, p, input).find((r) => r.id === id)?.status;
function answer(p: P, country: 'sg' | 'fr', input: ReviewInput, id: string, value: string): ReviewInput {
  assert.ok(review_questions(p, country, input.answers).some((q) => q.id === id), `화면 질문에 ${id}가 있다`);
  return apply_choice(input, id, value as any);
}
const result_flow = { reached: 'result', view: 'result', current: null, index: 0 } as const;
const saved_status = (history: unknown, id: string) => parse_snapshot(history)!.groups.flatMap((g) => g.rows).find((r) => r.id === id)!.status;

// ── 1. 동명 구성품끼리 중량 맞바꿈 ──
const sauce = (id: string, amount: number): Comp => ({ id, name: '소스', animal: '있음', tree: ['간장', '닭기름'], amount });

function saved_twins() {
  const before = product([sauce('sa', 1), sauce('sb', 100)]);
  let input = answer(before, 'sg', empty_input, meat_fat_question_id(part(before, 'sa')), 'yes');
  input = answer(before, 'sg', input, meat_fat_question_id(part(before, 'sb')), 'no');
  input = answer(before, 'sg', input, 'sg_small_amount', 'yes');
  assert.equal(status_of(sg, before, input, 'sfa_meat_fat'), '필수');
  const history = JSON.parse(JSON.stringify(build_snapshot(sg, before, input.answers, input.texts)));
  return { draft: encode_draft(before, 'sg', input, result_flow), history };
}

test('1-①: 이름·원재료가 같은 소스 A(1g)·B(100g)의 표시 순서만 뒤집으면 소량 답과 SFA 필수를 유지한다', () => {
  const { draft } = saved_twins();
  const after = product([sauce('sb', 100), sauce('sa', 1)]);
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.equal(restored.input.answers.sg_small_amount, 'yes');
  assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sa'))], 'yes');
  assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sb'))], 'no');
  assert.equal(status_of(sg, after, restored.input, 'sfa_meat_fat'), '필수');
  assert.equal(restored.recheck.sg, undefined);
});

test('1-②: 두 ID의 중량을 맞바꾸면(A 100g·B 1g) 개별 원료 답은 유지하고 완제품 소량 답만 비워 SFA 판정 대기. 저장 이력은 저장 당시 필수', () => {
  const { draft, history } = saved_twins();
  const after = product([sauce('sa', 100), sauce('sb', 1)]);
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sa'))], 'yes', 'A의 육류·유지 답 유지');
  assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sb'))], 'no', 'B의 답 유지');
  assert.equal(restored.input.answers.sg_small_amount, undefined, '배합이 바뀌어 소량 답만 다시 묻는다(중량으로 자동 판정하지 않음)');
  assert.equal(status_of(sg, after, restored.input, 'sfa_meat_fat'), '판정 대기');
  assert.equal(restored.flows.sg?.view, 'traits');
  assert.equal(restored.flows.sg?.current, 'sg_small_amount');
  assert.deepEqual(restored.recheck.sg, { changed: 1, unmatched: 0 });
  assert.equal(saved_status(history, 'sfa_meat_fat'), '필수', '이미 저장한 결과 이력은 저장 당시 필수');
});

// 예전 v2 초안(a7b0ad8 인코더, 구성품별 중량 기록 없음)
const legacy = {
  // 떡(r, 100g)·소스(s, 1g, 육류·유지 있음) · 소량 해당
  distinct: { v: 2, answers: [{ q: 'sg_meat_fat', part: 'id:s', value: 'yes' }, { q: 'sg_small_amount', value: 'yes' }], texts: [], parts: { 'id:r': '27xr6mgit12', 'id:s': '12urk33qz16' }, steam: null, steams: {}, composition: '2dkhpdxc4fk', flow: { reached: 'result', view: 'result', current: null, index: 0 }, skipped: 0 },
  // 소스 A(sa, 1g, 있음)·B(sb, 100g, 없음) · 소량 해당. 이름·원재료·확인값이 같아 예전 배합 해시로는 두 소스의 중량을 가를 수 없다.
  // 소스 A(sa, 20g, 있음)·B(sb, 20g, 없음) · 둘 다 1개 · 소량 해당. 근거가 같아도 양·단위·수량이 모두 같아 예전 배합 해시로 배합을 확인할 수 있다.
  equal_twins: { v: 2, answers: [{ q: 'sg_meat_fat', part: 'id:sa', value: 'yes' }, { q: 'sg_meat_fat', part: 'id:sb', value: 'no' }, { q: 'sg_small_amount', value: 'yes' }], texts: [], parts: { 'id:sa': '12urk33qz16', 'id:sb': '12urk33qz16' }, steam: null, steams: {}, composition: '5hjb6rhx07', flow: { reached: 'result', view: 'result', current: null, index: 0 }, skipped: 0 },
  twins: { v: 2, answers: [{ q: 'sg_meat_fat', part: 'id:sa', value: 'yes' }, { q: 'sg_meat_fat', part: 'id:sb', value: 'no' }, { q: 'sg_small_amount', value: 'yes' }], texts: [], parts: { 'id:sa': '12urk33qz16', 'id:sb': '12urk33qz16' }, steam: null, steams: {}, composition: 'x8dqmc7ec4', flow: { reached: 'result', view: 'result', current: null, index: 0 }, skipped: 0 },
};

test('1-③: 예전 v2 초안은 귀속·근거가 확실한 답을 복원하고, 배합을 확인할 수 없을 때만 의존 소량 답을 다시 묻는다', () => {
  // 근거가 서로 다른 구성품: 예전 배합 해시로 구성품별 중량을 확인할 수 있어 소량 답까지 복원
  const distinct = product([{ id: 'r', name: '떡', animal: '없음', tree: ['쌀'], amount: 100 }, { id: 's', name: '소스', animal: '있음', tree: ['간장', '닭기름'], amount: 1 }]);
  let restored = restore_drafts(distinct, [row('sg', legacy.distinct)]);
  assert.deepEqual(restored.input.answers, { [meat_fat_question_id(part(distinct, 's'))]: 'yes', sg_small_amount: 'yes' });
  assert.equal(restored.recheck.sg, undefined);
  assert.equal(status_of(sg, distinct, restored.input, 'sfa_meat_fat'), '필수');
  // 근거가 같은 동명 소스 둘: 예전 초안은 어느 소스가 몇 g이었는지 확인할 수 없다 → 개별 답은 ID로 복원, 소량 답만 다시 묻기
  const same = product([sauce('sa', 1), sauce('sb', 100)]);
  restored = restore_drafts(same, [row('sg', legacy.twins)]);
  assert.equal(restored.input.answers[meat_fat_question_id(part(same, 'sa'))], 'yes');
  assert.equal(restored.input.answers[meat_fat_question_id(part(same, 'sb'))], 'no');
  assert.equal(restored.input.answers.sg_small_amount, undefined);
  assert.equal(status_of(sg, same, restored.input, 'sfa_meat_fat'), '판정 대기');
  assert.equal(restored.flows.sg?.current, 'sg_small_amount');
});

// ── 2. 증숙 답을 끝낸 떡을 같은 이름의 새 구성품으로 교체 ──
const demo = { code: 'demo-tteokbokki', hs6: '190190' };
const cake = (id: string): Comp => ({ id, name: '조랭이떡', animal: '없음', tree: ['쌀'], amount: 100, steamed: 'missing' });
const garnish: Comp = { id: 'garnish', name: '대파 참깨 고명', animal: null, tree: ['대파', '참깨'], amount: 5 };

test('2: 조랭이떡 A(증숙 예)로 ③까지 저장 → A 삭제·같은 이름 새 ID B 추가 → B에 A의 답을 붙이지 않고 재확인 안내와 함께 ②의 B 증숙 질문에서 이어진다', () => {
  const before = product([cake('cake-a'), garnish], demo);
  let input = answer(before, 'sg', empty_input, steam_question_id(before, part(before, 'cake-a')), 'yes');
  input = answer(before, 'sg', input, part(before, 'garnish').question_id, 'no');
  assert.ok(review_questions(before, 'sg', input.answers).every((q) => input.answers[q.id]), '저장 전 미답 없음(③까지 진행)');
  const history = JSON.parse(JSON.stringify(build_snapshot(sg, before, input.answers, input.texts)));
  const draft = encode_draft(before, 'sg', input, result_flow);

  const after = product([cake('cake-b'), garnish], demo);
  const restored = restore_drafts(after, [row('sg', draft)]);
  const b_steam = steam_question_id(after, part(after, 'cake-b'));
  assert.equal(restored.input.answers[b_steam], undefined, 'B에 A의 증숙 답을 붙이지 않는다');
  assert.equal(restored.input.answers[part(after, 'garnish').question_id], 'no', '그대로 남은 고명의 답은 유지');
  const unanswered = review_questions(after, 'sg', restored.input.answers).filter((q) => !restored.input.answers[q.id]).map((q) => q.id);
  assert.deepEqual(unanswered, [b_steam], '유일한 미답은 B의 증숙 질문');
  assert.equal(restored.flows.sg?.view, 'traits', '③이 아니라 ②에서 이어진다');
  assert.equal(restored.flows.sg?.current, b_steam);
  assert.ok((restored.recheck.sg?.changed ?? 0) >= 1, '제품 정보가 바뀌어 다시 확인할 답 안내');
  // 기존 결과 이력은 저장 당시(A 증숙 → 후보 1개) 그대로
  assert.equal(parse_snapshot(history)!.basis.find((b) => b.label === '현지 품목코드')!.value, '시연 후보 1개 · 증숙한 떡');
});

// ── 3. 괄호가 든 동명 구성품 ──
const spicy = (id: string): Comp => ({ id, name: '소스 (매운맛)', animal: '있음', tree: ['고추장', '치즈'], amount: 20 });

test('3: ‘소스 (매운맛)’ 둘(중량까지 같음)은 질문·제품 정보·프랑스 봉지별 결과·새 저장 이력에서 1번·2번으로 구별되고 답은 ID를 따른다. 과거 이력은 그대로', () => {
  const p = product([spicy('x1'), spicy('x2'), { id: 'rice', name: '떡', animal: '없음', tree: ['쌀'], amount: 100 }]);
  // 싱가포르 질문 제목
  const sg_titles = review_questions(p, 'sg', {}).filter((q) => q.id.startsWith('sg_meat_fat_')).map((q) => q.title);
  assert.ok(sg_titles[0].includes('소스 (매운맛) 1번') && sg_titles[1].includes('소스 (매운맛) 2번'), sg_titles.join(' / '));
  // 프랑스: 봉지별 질문 제목이 구별되고 각각 다른 답
  let input = answer(p, 'fr', empty_input, fr_ids.processed(part(p, 'x1')), 'yes');
  input = answer(p, 'fr', input, fr_ids.processed(part(p, 'x2')), 'yes');
  input = answer(p, 'fr', input, fr_ids.packaging, 'no');
  const plants = review_questions(p, 'fr', input.answers).filter((q) => q.id === 'fr_plant_x1' || q.id === 'fr_plant_x2');
  const title = (id: string) => plants.find((q) => q.id === id)!.title;
  assert.match(title('fr_plant_x1'), /소스 \(매운맛\) 1번 봉지/);
  assert.match(title('fr_plant_x2'), /소스 \(매운맛\) 2번 봉지/);
  input = answer(p, 'fr', input, 'fr_plant_x1', 'yes');   // 1번 봉지: 식물성 원료 동반
  input = answer(p, 'fr', input, 'fr_plant_x2', 'no');    // 2번 봉지: 동물성 원료만
  // 체크리스트 봉지별 결과: 이름이 구별되고 각자 답에 맞는 결과
  const units = rows_of(fr, p, input).find((r) => r.id === 'eu_comp')!.units!;
  const unit = (n: number) => units.find((u) => u.name === `소스 (매운맛) ${n}번 봉지`);
  assert.ok(unit(1) && unit(2), JSON.stringify(units.map((u) => u.name)));
  assert.match(unit(2)!.note ?? '', /동물성 제품만/, '2번 봉지(아니오)는 동물성 제품만');
  assert.doesNotMatch(unit(1)!.note ?? '', /동물성 제품만/, '1번 봉지(예)는 다음 확인으로');
  // 새 저장 이력: 제품 정보·답변 목록에서 같은 이름과 번호
  const saved = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(fr, p, input.answers, input.texts))))!;
  assert.deepEqual(saved.parts.map((item) => item.name).slice(0, 2), ['소스 (매운맛) 1번', '소스 (매운맛) 2번']);
  const answered = Object.fromEntries(saved.answers.map((a) => [a.question, a.answer]));
  const by = (n: number) => Object.entries(answered).find(([q]) => q.includes(`소스 (매운맛) ${n}번 봉지`) && q.includes('식물성'))?.[1];
  assert.ok(by(1) && by(2) && by(1) !== by(2), JSON.stringify(answered));
  // 순서가 바뀌어도 답은 ID를 따르고, 번호는 새 순서(x2가 1번)
  const swapped = product([spicy('x2'), spicy('x1'), { id: 'rice', name: '떡', animal: '없음', tree: ['쌀'], amount: 100 }]);
  const restored = restore_drafts(swapped, [row('fr', encode_draft(p, 'fr', input, result_flow))]);
  assert.equal(restored.input.answers.fr_plant_x1, 'yes');
  assert.equal(restored.input.answers.fr_plant_x2, 'no');
  const now = review_questions(swapped, 'fr', restored.input.answers);
  assert.match(now.find((q) => q.id === 'fr_plant_x2')!.title, /소스 \(매운맛\) 1번 봉지/);
  // 과거 이력(예전 표시 이름 ‘소스’로 저장된 것)은 소급해 다시 쓰지 않는다
  const old = { ...saved, parts: saved.parts.map((item) => ({ ...item, name: '소스' })) };
  assert.deepEqual(parse_snapshot(JSON.parse(JSON.stringify(old)))!.parts.map((item) => item.name).slice(0, 2), ['소스', '소스']);
});

test('1-④ 짝 시험: 예전 v2 초안에서 근거가 같은 동명 구성품의 양·단위·수량이 모두 같으면(① A 20g·B 20g) 소량 답 유지, 다르면(② A 1g·B 100g) 소량 답만 재확인', () => {
  // ① A 20g·B 20g, 둘 다 1개, 제품 변경 없음 → 예전 배합 해시 일치 + 동명 구성품 양 모두 같음 → 소량 답과 SFA 필수 유지, 재확인 안내 없음
  const equal = product([sauce('sa', 20), sauce('sb', 20)]);
  let restored = restore_drafts(equal, [row('sg', legacy.equal_twins)]);
  assert.deepEqual(restored.input.answers, { [meat_fat_question_id(part(equal, 'sa'))]: 'yes', [meat_fat_question_id(part(equal, 'sb'))]: 'no', sg_small_amount: 'yes' });
  assert.equal(status_of(sg, equal, restored.input, 'sfa_meat_fat'), '필수');
  assert.equal(restored.recheck.sg, undefined, '재확인 안내 없음');
  assert.equal(restored.flows.sg?.view, 'result', '저장한 위치(③) 그대로');
  // ② A 1g·B 100g → 예전 기록으로 어느 ID가 몇 g인지 구분할 수 없음 → 개별 답 유지, 소량 답만 재확인
  const differ = product([sauce('sa', 1), sauce('sb', 100)]);
  restored = restore_drafts(differ, [row('sg', legacy.twins)]);
  assert.equal(restored.input.answers[meat_fat_question_id(part(differ, 'sa'))], 'yes');
  assert.equal(restored.input.answers[meat_fat_question_id(part(differ, 'sb'))], 'no');
  assert.equal(restored.input.answers.sg_small_amount, undefined);
  assert.equal(status_of(sg, differ, restored.input, 'sfa_meat_fat'), '판정 대기');
  assert.equal(restored.flows.sg?.current, 'sg_small_amount');
  assert.ok(restored.recheck.sg, '재확인 안내');
});
