// 구성품 ID(제품 관리 PR #23)와 규제 검토 초안(PR #29)의 통합 회귀 시험.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_component_id_test.mts
// 화면과 같은 경로: 제품 응답 읽기(read_product) → 답변(apply_choice·apply_text, 질문 ID는 review_questions가 만든 것) → 초안 저장(encode_draft, JSON 왕복)
// → 복원(restore_drafts) → 체크리스트·저장 결과(build_snapshot). 구성품 ID·원재료·답은 가상 시험 입력이다.
// 구형 초안은 수정 후 인코더로 만들지 않고, 5c6b1e8 코드로 만든 저장 형식을 그대로 붙인 고정 fixture다(만든 방법은 작업 기록).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product, steam_question_id } from '../src/features/regulations/screening.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts, type StoredDraft } from '../src/features/regulations/review_draft.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { meat_fat_question_id, review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { fr_ids } from '../src/features/regulations/eu_composite.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
const tree = (names: string[]) => names.map((name) => ({ name, name_en: null, origin: null, is_organic: false, is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null, children: [] }));
type Comp = { name: string; id?: string; animal: '있음' | '없음' | null; tree: string[]; amount?: number; steamed?: 'missing' };
// 제품 관리 공유 응답 모양. reverse_fields: 구성품 칸(fields)의 순서만 뒤집는다(components 순서와 따로).
function product(comps: Comp[], { code = 'legacy-test', hs6 = null as string | null, reverse_fields = false } = {}) {
  const components = comps.map((c) => ({ ...(c.id ? { id: c.id } : {}), name: c.name, amount: c.amount ?? 10, unit: 'g', quantity: 1, ingredients: tree(c.tree) }));
  let fields: any[] = comps.flatMap((c) => {
    const base = { scope: 'component', component: c.name, ...(c.id ? { component_id: c.id } : {}), wait_label: null };
    const list: any[] = [{ ...base, key: `component.${c.id ?? c.name}.animal_ingredient`, field: 'animal_ingredient', value: c.animal,
      status: c.animal ? 'confirmed' : 'missing', status_label: c.animal ? '확인됨' : '미확인', usable: !!c.animal }];
    if (c.steamed) list.push({ ...base, key: `component.${c.id ?? c.name}.steamed`, field: 'steamed', value: null, status: 'missing', status_label: '미확인', usable: false });
    return list;
  });
  if (reverse_fields) fields = fields.reverse();
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(hs6 ? { key: 'export.hs6', value: '1901.90', raw: hs6, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null }
    : { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '구성품 ID 시험', components, fields } as any);
}
type P = ReturnType<typeof product>;
const part = (p: P, id: string) => p.parts.find((item) => item.id === id)!;
const row = (country: 'sg' | 'fr', draft: unknown, updated_at = '2026-12-04T01:00:00Z'): StoredDraft => ({ country, draft: JSON.parse(JSON.stringify(draft)), updated_at });
const status_of = (country: typeof sg | typeof fr, p: P, input: ReviewInput, id: string) =>
  build_snapshot(country, p, input.answers, input.texts).groups.flatMap((g) => g.rows).find((r) => r.id === id)?.status;
// 화면이 띄운 질문에만 답한다(질문 ID를 시험이 지어내지 않는다).
function answer(p: P, country: 'sg' | 'fr', input: ReviewInput, id: string, value: string): ReviewInput {
  assert.ok(review_questions(p, country, input.answers).some((q) => q.id === id), `화면 질문에 ${id}가 있다`);
  return apply_choice(input, id, value as any);
}
const result_flow = { reached: 'result', view: 'result', current: null, index: 0 } as const;

// ── 1. 동명 구성품 A/B: components·fields 순서를 각각 바꿔도 답은 원래 ID를 따른다 ──
const sauce_a: Comp = { name: '소스', id: 'sauce-a', animal: '있음', tree: ['간장', '닭기름'] };
const sauce_b: Comp = { name: '소스', id: 'sauce-b', animal: '있음', tree: ['고추장', '버터'] };
const rice: Comp = { name: '떡', id: 'rice', animal: '없음', tree: ['쌀'] };

test('1-SG: 동명 소스 A(닭기름)=육류·유지 있음, B(버터)=없음 저장 → components 순서·fields 순서를 각각 바꿔 복원해도 답은 원래 ID에, 표시 번호는 새 순서', () => {
  const before = product([rice, sauce_a, sauce_b]);
  assert.deepEqual([part(before, 'sauce-a').label.split(' (')[0], part(before, 'sauce-b').label.split(' (')[0]], ['소스 1번', '소스 2번']);
  let input = answer(before, 'sg', empty_input, meat_fat_question_id(part(before, 'sauce-a')), 'yes');
  input = answer(before, 'sg', input, meat_fat_question_id(part(before, 'sauce-b')), 'no');
  input = answer(before, 'sg', input, 'sg_small_amount', 'yes');
  assert.equal(status_of(sg, before, input, 'sfa_meat_fat'), '필수');
  const draft = encode_draft(before, 'sg', input, result_flow);
  for (const [label, after] of [['components 역순', product([sauce_b, sauce_a, rice])], ['fields 역순', product([rice, sauce_a, sauce_b], { reverse_fields: true })],
    ['둘 다', product([sauce_b, rice, sauce_a], { reverse_fields: true })]] as const) {
    const restored = restore_drafts(after, [row('sg', draft)]);
    assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sauce-a'))], 'yes', `${label}: A의 육류·유지 답은 A에`);
    assert.equal(restored.input.answers[meat_fat_question_id(part(after, 'sauce-b'))], 'no', `${label}: B의 답은 B에`);
    assert.equal(restored.input.answers.sg_small_amount, 'yes');
    assert.equal(restored.recheck.sg, undefined, `${label}: 재확인 없음`);
    assert.equal(status_of(sg, after, restored.input, 'sfa_meat_fat'), '필수');
    // 칸은 ID로 찾는다: 동물성 원료 확인값이 서로 바뀌지 않는다.
    assert.equal(part(after, 'sauce-a').animal, 'yes');
  }
  const swapped = product([sauce_b, sauce_a, rice]);
  assert.deepEqual([part(swapped, 'sauce-b').label.split(' (')[0], part(swapped, 'sauce-a').label.split(' (')[0]], ['소스 1번', '소스 2번'], '표시 번호는 지금 화면 순서');
});

test('1-FR: 동명 소스 A/B 봉지별 답·CN 코드·대조 근거·현재 질문이 순서를 바꿔도 같은 ID를 따른다', () => {
  const before = product([sauce_a, sauce_b, rice]);
  let input = empty_input;
  input = answer(before, 'fr', input, fr_ids.processed(part(before, 'sauce-a')), 'yes');
  input = answer(before, 'fr', input, fr_ids.processed(part(before, 'sauce-b')), 'yes');
  input = answer(before, 'fr', input, fr_ids.packaging, 'no');
  // 구성품별 포장이면 봉지별 식물성 질문(fr_plant_<ID>)이 생긴다(answer가 화면 질문에 있는지 확인한다).
  input = answer(before, 'fr', input, 'fr_plant_sauce-a', 'yes');
  input = answer(before, 'fr', input, 'fr_plant_sauce-b', 'no');
  input = apply_text(input, 'fr_cn_code_sauce-a', '2103 90 90');
  input = apply_text(input, 'fr_cn_basis_sauce-a', 'A 봉지 CN 대조(가상)');
  input = apply_text(input, 'fr_cn_basis_sauce-b', 'B 봉지 근거(가상)');
  const draft = encode_draft(before, 'fr', input, { reached: 'traits', view: 'traits', current: 'fr_plant_sauce-b', index: 4 });
  const after = product([rice, sauce_b, sauce_a], { reverse_fields: true });
  const restored = restore_drafts(after, [row('fr', draft)]);
  assert.equal(restored.input.answers['fr_plant_sauce-a'], 'yes');
  assert.equal(restored.input.answers['fr_plant_sauce-b'], 'no');
  assert.equal(restored.input.answers[fr_ids.processed(part(after, 'sauce-a'))], 'yes');
  assert.equal(restored.input.texts['fr_cn_code_sauce-a'], '2103 90 90');
  assert.equal(restored.input.texts['fr_cn_basis_sauce-a'], 'A 봉지 CN 대조(가상)');
  assert.equal(restored.input.texts['fr_cn_basis_sauce-b'], 'B 봉지 근거(가상)');
  assert.equal(restored.flows.fr?.current, 'fr_plant_sauce-b', '현재 질문도 B 봉지');
  assert.equal(restored.recheck.fr, undefined);
  // 체크리스트: 행마다 판정이 같다(설명 글의 봉지 나열 순서는 지금 구성품 순서를 따른다).
  const statuses = (p: P, i: ReviewInput) => Object.fromEntries(build_snapshot(fr, p, i.answers, i.texts).groups.flatMap((g) => g.rows).map((r) => [r.id, r.status]));
  assert.deepEqual(statuses(after, restored.input), statuses(before, input), '체크리스트 판정이 같다');
});

// ── 2. 같은 ID A의 원재료만 변경 / A 삭제 / 같은 이름의 새 ID로 교체 ──
test('2: A의 원재료만 바뀌면 A와 의존 판정만 재확인, B의 답·저장 이력은 유지. A 삭제·같은 이름 새 ID 교체 때도 A의 옛 답이 넘어가지 않는다', () => {
  const before = product([sauce_a, sauce_b]);
  let input = answer(before, 'sg', empty_input, meat_fat_question_id(part(before, 'sauce-a')), 'yes');
  input = answer(before, 'sg', input, meat_fat_question_id(part(before, 'sauce-b')), 'no');
  input = answer(before, 'sg', input, 'sg_small_amount', 'yes');
  const history = JSON.parse(JSON.stringify(build_snapshot(sg, before, input.answers, input.texts)));
  assert.equal(history.groups.flatMap((g: any) => g.rows).find((r: any) => r.id === 'sfa_meat_fat').status, '필수');
  const draft = encode_draft(before, 'sg', input, result_flow);

  const changed = product([{ ...sauce_a, tree: ['간장', '탈지분유'] }, sauce_b]);
  let restored = restore_drafts(changed, [row('sg', draft)]);
  assert.equal(restored.input.answers[meat_fat_question_id(part(changed, 'sauce-a'))], undefined, 'A는 다시 묻는다');
  assert.equal(restored.input.answers[meat_fat_question_id(part(changed, 'sauce-b'))], 'no', 'B는 유지');
  assert.equal(restored.input.answers.sg_small_amount, undefined, '의존 소량 답도 다시 묻는다');
  assert.equal(status_of(sg, changed, restored.input, 'sfa_meat_fat'), '판정 대기');
  assert.equal(restored.flows.sg?.current, meat_fat_question_id(part(changed, 'sauce-a')));
  assert.equal(parse_snapshot(history)!.groups.flatMap((g) => g.rows).find((r) => r.id === 'sfa_meat_fat')!.status, '필수', '저장 이력은 그대로');

  const deleted = product([sauce_b]);
  restored = restore_drafts(deleted, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { [meat_fat_question_id(part(deleted, 'sauce-b'))]: 'no' }, 'A 삭제: B만 남고 소량 답은 다시 묻는다');

  // A를 같은 이름·같은 원재료의 새 ID로 교체: 배합 해시가 같아도 옛 구성품이 없어졌으므로 완제품 답도 다시 묻는다.
  const replaced = product([{ ...sauce_a, id: 'sauce-a2' }, sauce_b]);
  restored = restore_drafts(replaced, [row('sg', draft)]);
  assert.equal(restored.input.answers[meat_fat_question_id(part(replaced, 'sauce-a2'))], undefined, '새 ID에 A의 옛 답을 붙이지 않는다');
  assert.equal(restored.input.answers[meat_fat_question_id(part(replaced, 'sauce-b'))], 'no');
  assert.equal(restored.input.answers.sg_small_amount, undefined);
  assert.equal(status_of(sg, replaced, restored.input, 'sfa_meat_fat'), '판정 대기');
});

// ── 3. 증숙 시연 조건(가상 테스트 떡볶이 · HS 190190)의 동명 조랭이떡 ──
const demo = { code: 'demo-tteokbokki', hs6: '190190' };
const cake_a: Comp = { name: '조랭이떡', id: 'cake-a', animal: '없음', tree: ['쌀'], steamed: 'missing' };
const cake_b: Comp = { name: '조랭이떡', id: 'cake-b', animal: '없음', tree: ['쌀', '소금'], amount: 20, steamed: 'missing' };
const sauce: Comp = { name: '소스', id: 'sauce', animal: '없음', tree: ['고추장'] };

test('3: 동명 조랭이떡 A=증숙, B=증숙 안 함 저장 → 역순 복원 후 질문·체크리스트·새 저장 결과에서 둘이 구분된다', () => {
  const before = product([cake_a, cake_b, sauce], demo);
  const steam_a = steam_question_id(before, part(before, 'cake-a'));
  const steam_b = steam_question_id(before, part(before, 'cake-b'));
  let input = answer(before, 'sg', empty_input, steam_a, 'yes');
  input = answer(before, 'sg', input, steam_b, 'no');
  const draft = encode_draft(before, 'sg', input, result_flow);
  const after = product([sauce, cake_b, cake_a], { ...demo, reverse_fields: true });
  const restored = restore_drafts(after, [row('sg', draft)]);
  const a_now = steam_question_id(after, part(after, 'cake-a'));
  const b_now = steam_question_id(after, part(after, 'cake-b'));
  assert.equal(restored.input.answers[a_now], 'yes');
  assert.equal(restored.input.answers[b_now], 'no');
  assert.equal(restored.recheck.sg, undefined);
  // 질문: 떡마다 지금 순서의 번호로 묻고, 답이 그 떡의 질문에 있다(B가 1번).
  const questions = review_questions(after, 'sg', restored.input.answers);
  assert.match(questions.find((q) => q.id === b_now)!.title, /조랭이떡 1번/);
  assert.match(questions.find((q) => q.id === a_now)!.title, /조랭이떡 2번/);
  // 체크리스트(현지 품목코드)와 새로 저장하는 결과: 구성품별 증숙 답이 맞게 나온다.
  const snapshot = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(sg, after, restored.input.answers, restored.input.texts))))!;
  assert.equal(snapshot.basis.find((b) => b.label === '현지 품목코드')!.value, '시연 후보 2개 · 증숙 여부 확인 필요');
  const lines = Object.fromEntries(snapshot.parts.map((item) => [item.name.split(' (')[0], item.lines]));
  assert.ok(lines['조랭이떡 2번'].includes('이번 검토 답변(증숙) · 증숙했어요'), 'A(지금 2번)는 증숙');
  assert.ok(lines['조랭이떡 1번'].includes('이번 검토 답변(증숙) · 증숙하지 않았어요'), 'B(지금 1번)는 증숙 안 함');
  // 둘 다 같은 답이면 후보가 하나로 줄어든다(구성품별 답이 판정에 들어간다).
  const both = apply_choice(restored.input, b_now, 'yes');
  assert.equal(build_snapshot(sg, after, both.answers, both.texts).basis.find((b) => b.label === '현지 품목코드')!.value, '시연 후보 1개 · 증숙한 떡');
});

test('3: 증숙 대상 1개 → 2개, 2개 → 1개: 근거가 같고 주인을 식별할 수 있는 답만 이어 쓴다', () => {
  // 1개 → 2개: A만 있을 때의 steam 답은 A의 구성품별 질문으로, 새 B는 미답
  const one = product([cake_a, sauce], demo);
  assert.equal(steam_question_id(one, part(one, 'cake-a')), 'steam');
  const draft1 = encode_draft(one, 'sg', answer(one, 'sg', empty_input, 'steam', 'yes'), result_flow);
  const two = product([cake_b, cake_a, sauce], demo);
  let restored = restore_drafts(two, [row('sg', draft1)]);
  assert.equal(restored.input.answers[steam_question_id(two, part(two, 'cake-a'))], 'yes');
  assert.equal(restored.input.answers[steam_question_id(two, part(two, 'cake-b'))], undefined);
  assert.equal(restored.input.answers.steam, undefined);
  // 2개 → 1개: B가 빠지면 A의 답은 steam으로, B의 답은 넘어가지 않는다
  let input = answer(two, 'sg', empty_input, steam_question_id(two, part(two, 'cake-a')), 'no');
  input = answer(two, 'sg', input, steam_question_id(two, part(two, 'cake-b')), 'yes');
  const draft2 = encode_draft(two, 'sg', input, result_flow);
  restored = restore_drafts(one, [row('sg', draft2)]);
  assert.deepEqual(Object.entries(restored.input.answers).filter(([id]) => id.startsWith('steam')), [['steam', 'no']]);
  // 증숙 기록(제품 관리 칸)이 바뀐 떡은 다시 묻는다
  const recorded = product([{ ...cake_a, steamed: undefined }, sauce], demo);
  restored = restore_drafts(recorded, [row('sg', draft1)]);
  assert.equal(restored.input.answers.steam, undefined);
  // ID 없는 동명 조랭이떡 둘: #23은 증숙 기록을 ‘구별 불가’로 보고 증숙 질문을 띄우지 않는다. 답이 있더라도 어느 떡의 답인지 가를 수 없어
  // 저장하지 않고(skipped) 되살리지 않는다.
  const no_id = product([{ ...cake_a, id: undefined }, { ...cake_b, id: undefined }, sauce], demo);
  const ids = no_id.steam_parts.map((item) => steam_question_id(no_id, item));
  assert.ok(!review_questions(no_id, 'sg', {}).some((q) => ids.includes(q.id)), 'ID 없는 동명 떡은 증숙 질문 없음');
  let blind = apply_choice(empty_input, ids[0], 'yes');
  blind = apply_choice(blind, ids[1], 'no');
  const draft3 = encode_draft(no_id, 'sg', blind, result_flow);
  assert.equal(draft3.skipped, 2);
  restored = restore_drafts(no_id, [row('sg', draft3)]);
  assert.ok(ids.every((id) => restored.input.answers[id] === undefined));
});

// ── 4. 5c6b1e8 저장 형식 고정 fixture ──
// 만든 입력(5c6b1e8 코드, 그때 화면 질문 ID는 순번): ID_SG·ID_FR = 떡(rice→c-rice) · 소스(c-sauce, 있음, 간장·닭기름)에 sg_meat_fat_1=예, sg_small_amount=예,
// fr_processed_1=예, fr_packaging=아니오, fr_plant_1=예, fr_cn_code_1·fr_cn_basis_1 입력, 프랑스 현재 질문 fr_plant_1.
const legacy = {
  id_sg: { v: 2, answers: [{ q: 'sg_meat_fat', part: 'id:c-sauce', value: 'yes' }, { q: 'sg_small_amount', value: 'yes' }], texts: [], parts: { 'id:c-rice': '27xr6mgit12', 'id:c-sauce': '12urk33qz16' }, steam: null, composition: 'atplvhga9z', flow: { reached: 'result', view: 'result', current: null, index: 0 }, skipped: 0 },
  id_fr: { v: 2, answers: [{ q: 'fr_processed', part: 'id:c-sauce', value: 'yes' }, { q: 'fr_packaging', value: 'no' }, { q: 'fr_plant', part: 'id:c-sauce', value: 'yes' }], texts: [{ q: 'fr_cn_code', part: 'id:c-sauce', value: '2103 90 90' }, { q: 'fr_cn_basis', part: 'id:c-sauce', value: '소스 봉지 CN 대조(가상)' }], parts: { 'id:c-rice': '27xr6mgit12', 'id:c-sauce': '12urk33qz16' }, steam: null, composition: 'atplvhga9z', flow: { reached: 'traits', view: 'traits', current: { q: 'fr_plant', part: 'id:c-sauce' }, index: 1 }, skipped: 0 },
  // ID 없는 구형 응답: 떡(미확인) · 소스(미확인, 간장·닭기름), animal_0=아니오, animal_1=예, sg_meat_fat_1=예, sg_small_amount=아니오, 현재 질문 sg_meat_fat_1
  name_sg: { v: 2, answers: [{ q: 'animal', part: 'name:떡', value: 'no' }, { q: 'animal', part: 'name:소스', value: 'yes' }, { q: 'sg_meat_fat', part: 'name:소스', value: 'yes' }, { q: 'sg_small_amount', value: 'no' }], texts: [], parts: { 'name:떡': '290hghzwu6q', 'name:소스': '2f16kq2ca81' }, steam: null, composition: '289ftiqis0c', flow: { reached: 'traits', view: 'traits', current: { q: 'sg_meat_fat', part: 'name:소스' }, index: 1 }, skipped: 0 },
  // ID 없는 동명 고명 둘 + 소스: 고명 답 3개는 저장하지 못함(skipped 3), 소스 답과 소량 답만 남음
  dup_sg: { v: 2, answers: [{ q: 'animal', part: 'name:소스', value: 'yes' }, { q: 'sg_meat_fat', part: 'name:소스', value: 'yes' }, { q: 'sg_small_amount', value: 'yes' }], texts: [], parts: { 'name:소스': '1jt7945k6gw' }, steam: null, composition: '1a62oi7e9io', flow: { reached: 'traits', view: 'traits', current: null, index: 1 }, skipped: 3 },
};
const c_rice: Comp = { name: '떡', id: 'c-rice', animal: '없음', tree: ['쌀'] };
const c_sauce: Comp = { name: '소스', id: 'c-sauce', animal: '있음', tree: ['간장', '닭기름'] };

test('4-①: 안정적인 ID 참조(id:…)는 예전 화면이 순번 ID였어도 지금 구성품 ID 질문으로 복원(답·글자 입력·현재 질문, 순서 바뀜 포함)', () => {
  const now = product([c_sauce, c_rice]);
  const restored = restore_drafts(now, [row('sg', legacy.id_sg, '2026-12-04T01:00:00Z'), row('fr', legacy.id_fr, '2026-12-04T02:00:00Z')]);
  assert.equal(restored.input.answers['sg_meat_fat_c-sauce'], 'yes');
  assert.equal(restored.input.answers.sg_small_amount, 'yes');
  assert.equal(restored.input.answers['fr_processed_c-sauce'], 'yes');
  assert.equal(restored.input.answers['fr_plant_c-sauce'], 'yes');
  assert.equal(restored.input.texts['fr_cn_code_c-sauce'], '2103 90 90');
  assert.equal(restored.input.texts['fr_cn_basis_c-sauce'], '소스 봉지 CN 대조(가상)');
  assert.equal(restored.flows.fr?.current, 'fr_plant_c-sauce');
  assert.ok(!Object.keys(restored.input.answers).some((id) => /_\d+$/.test(id)), '순번 ID로 되살리지 않는다');
  assert.equal(restored.recheck.sg, undefined);
  assert.equal(restored.recheck.fr, undefined);
  assert.equal(status_of(sg, now, restored.input, 'sfa_meat_fat'), '필수', '최종 판정도 같다');
  // 같은 ID라도 근거가 바뀌었으면 잇지 않는다
  const changed = restore_drafts(product([{ ...c_sauce, tree: ['간장'] }, c_rice]), [row('sg', legacy.id_sg)]);
  assert.equal(changed.input.answers['sg_meat_fat_c-sauce'], undefined);
  assert.equal(changed.input.answers.sg_small_amount, undefined);
});

test('4-②: 유일한 이름 참조(name:…)는 지금 그 이름이 하나뿐이고 근거가 같을 때만 복원', () => {
  const now = product([{ name: '떡', id: 'n-rice', animal: null, tree: ['쌀'] }, { name: '소스', id: 'n-sauce', animal: null, tree: ['간장', '닭기름'] }]);
  const restored = restore_drafts(now, [row('sg', legacy.name_sg)]);
  assert.deepEqual(restored.input.answers, { 'animal_n-rice': 'no', 'animal_n-sauce': 'yes', 'sg_meat_fat_n-sauce': 'yes', sg_small_amount: 'no' });
  assert.equal(restored.flows.sg?.current, 'sg_meat_fat_n-sauce');
  assert.equal(status_of(sg, now, restored.input, 'sfa_meat_fat'), '해당 없음', '소량 함유(아니오 → 해당) 답까지 그대로');
  // 이름이 지금 둘(같은 이름의 소스가 추가됨): 소스의 답과 의존 답은 다시 묻고, 떡 답은 유지
  const dup = product([{ name: '떡', id: 'n-rice', animal: null, tree: ['쌀'] }, { name: '소스', id: 'n-sauce', animal: null, tree: ['간장', '닭기름'] }, { name: '소스', id: 'n-sauce2', animal: null, tree: ['버터'] }]);
  const ambiguous = restore_drafts(dup, [row('sg', legacy.name_sg)]);
  assert.deepEqual(ambiguous.input.answers, { 'animal_n-rice': 'no' });
  assert.equal(ambiguous.flows.sg?.view, 'traits');
  assert.equal(status_of(sg, dup, ambiguous.input, 'sfa_meat_fat'), '판정 대기');
  // 근거가 다른 같은 이름(원재료 변경): 잇지 않는다
  const other = restore_drafts(product([{ name: '떡', id: 'n-rice', animal: null, tree: ['쌀'] }, { name: '소스', id: 'n-sauce', animal: null, tree: ['간장', '라드'] }]), [row('sg', legacy.name_sg)]);
  assert.equal(other.input.answers['animal_n-sauce'], undefined);
  assert.equal(other.input.answers['animal_n-rice'], 'no');
});

test('4-③: 순번만 남은 답·ID 없는 동명 구성품·같은 이름의 다른 ID로 교체는 잇지 않고, 구분 가능한 답은 유지, 확인이 필요한 질문과 판정 대기로 이어진다', () => {
  // ID 없는 동명 고명(skipped 3): 소스 답은 유지, 소량 답은 다시 묻기, ②의 첫 미답 고명 질문
  const dup_now = product([{ name: '고명', animal: null, tree: ['라드'] }, { name: '고명', animal: null, tree: ['버터'] }, { name: '소스', animal: null, tree: ['닭기름'] }]);
  let restored = restore_drafts(dup_now, [row('sg', legacy.dup_sg)]);
  assert.deepEqual(restored.input.answers, { [dup_now.parts[2].question_id]: 'yes', [meat_fat_question_id(dup_now.parts[2])]: 'yes' });
  assert.equal(restored.flows.sg?.current, dup_now.parts[0].question_id);
  assert.equal(status_of(sg, dup_now, restored.input, 'sfa_meat_fat'), '판정 대기');
  // 구성품 참조 없이 순번만 남은 답(형식상 가능한 손상·수동 입력): animal_0·sg_meat_fat_1·steam은 어느 구성품에도 붙이지 않는다
  const index_only = { ...legacy.id_sg, answers: [{ q: 'animal_0', value: 'yes' }, { q: 'sg_meat_fat_1', value: 'yes' }, { q: 'steam', value: 'yes' }, { q: 'sg_small_amount', value: 'yes' }] };
  const now = product([{ name: '떡', animal: null, tree: ['쌀'] }, c_sauce]);
  restored = restore_drafts(now, [row('sg', index_only)]);
  assert.equal(restored.input.answers[now.parts[0].question_id], undefined);
  assert.equal(restored.input.answers['sg_meat_fat_c-sauce'], undefined);
  assert.equal(restored.input.answers.sg_small_amount, undefined, '주인 모를 답에 의존할 수 있는 소량 답도 다시 묻는다');
  assert.ok((restored.recheck.sg?.unmatched ?? 0) >= 3);
  assert.equal(status_of(sg, now, restored.input, 'sfa_meat_fat'), '판정 대기');
  // 같은 이름 소스가 다른 ID로 교체됨: 옛 답을 새 ID로 옮기지 않는다
  const replaced = product([c_rice, { ...c_sauce, id: 'c-sauce-new' }]);
  restored = restore_drafts(replaced, [row('sg', legacy.id_sg)]);
  assert.deepEqual(restored.input.answers, {});
  assert.equal(status_of(sg, replaced, restored.input, 'sfa_meat_fat'), '판정 대기');
});
