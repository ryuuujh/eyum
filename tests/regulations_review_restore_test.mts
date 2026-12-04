// 규제 검토 진행 초안 복원: 저장 뒤 제품 관리 정보가 바뀐 경우(재현 사례 ①②), 동명 떡의 증숙 답, 구형(이름) → 신형(구성품 ID) 응답 전환.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_restore_test.mts
// 원재료(닭기름·탈지분유·라드)와 구성품 ID는 가상 시험 입력이다. 같은 입력으로 수정 전 코드에서도 실행해 실패를 확인했다(작업 기록).
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { read_product } from '../src/features/regulations/screening.ts';
import { apply_choice, empty_input } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts, type StoredDraft } from '../src/features/regulations/review_draft.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { meat_fat_question_id } from '../src/features/regulations/sfa_meat_fat.ts';
import { fr_ids } from '../src/features/regulations/eu_composite.ts';
import { steam_question_id } from '../src/features/regulations/screening.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
type Comp = { name: string; id?: string; animal: '있음' | '없음' | null; tree?: string[]; amount?: number; steamed?: 'missing' | '예' };
const tree = (names: string[]) => names.map((name) => ({ name, name_en: null, origin: null, is_organic: false, is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null, children: [] }));
// ids: 신형 응답(PR #23)처럼 components[].id·fields[].component_id·key component.<id>.<field>를 쓴다. 없으면 구형(이름 key).
function product(comps: Comp[], { code = 'sfa-test', hs6 = null as string | null } = {}) {
  const components = comps.map((c) => ({ ...(c.id ? { id: c.id } : {}), name: c.name, amount: c.amount ?? 10, unit: 'g', quantity: 1, ingredients: tree(c.tree ?? []) }));
  const fields: any[] = [];
  for (const c of comps) {
    const key = (field: string) => `component.${c.id ?? c.name}.${field}`;
    const extra = c.id ? { component_id: c.id } : {};
    fields.push({ key: key('animal_ingredient'), scope: 'component', component: c.name, ...extra, field: 'animal_ingredient', value: c.animal,
      status: c.animal ? 'confirmed' : 'missing', status_label: c.animal ? '확인됨' : '미확인', usable: !!c.animal, wait_label: null });
    if (c.steamed) fields.push({ key: key('steamed'), scope: 'component', component: c.name, ...extra, field: 'steamed', value: c.steamed === '예' ? '예' : null,
      status: c.steamed === '예' ? 'confirmed' : 'missing', status_label: c.steamed === '예' ? '확인됨' : '미확인', usable: c.steamed === '예', wait_label: null });
  }
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(hs6 ? { key: 'export.hs6', value: '1901.90', raw: hs6, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null }
    : { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '시험 제품', components, fields } as any);
}
const row = (country: 'sg' | 'fr', draft: unknown, updated_at = '2026-12-04T01:00:00Z'): StoredDraft => ({ country, draft: JSON.parse(JSON.stringify(draft)), updated_at });
const result_flow = { reached: 'result', view: 'result', current: null, index: 0 } as const;
const sfa_status = (p: any, answers: any) => build_snapshot(sg, p, answers, {}).groups.flatMap((g) => g.rows).find((r) => r.id === 'sfa_meat_fat')!.status;
const total = (r: any) => r === undefined ? 0 : typeof r === 'number' ? r : r.changed + r.unmatched;
const answer = (input: any, pairs: [string, string][]) => pairs.reduce((acc, [id, value]) => apply_choice(acc, id, value as any), input);
// 질문 ID는 화면과 같은 생성 함수로 만든다(#23: 구성품 ID가 있으면 animal_<ID>·sg_meat_fat_<ID>, 없으면 순번).
const part = (p: any, key: string | number) => typeof key === 'number' ? p.parts[key] : p.parts.find((item: any) => item.id === key);
const animal_q = (p: any, key: string | number) => part(p, key).question_id as string;
const meat_q = (p: any, key: string | number) => meat_fat_question_id(part(p, key));
const processed_q = (p: any, key: string | number) => fr_ids.processed(part(p, key));

test('재현 ①: 같은 ID 소스의 원재료가 닭기름 → 탈지분유 단독(동물성 원료는 둘 다 있음)이면 육류·유지·소량 답을 되살리지 않고 다시 묻는다', () => {
  const before = product([{ name: '떡', id: 'c-rice', animal: '없음' }, { name: '소스', id: 'c-sauce', animal: '있음', tree: ['간장', '닭기름'] }]);
  const input = answer(empty_input, [[meat_q(before, 'c-sauce'), 'yes'], ['sg_small_amount', 'yes']]);
  assert.equal(sfa_status(before, input.answers), '필수');
  const draft = encode_draft(before, 'sg', input, result_flow);
  const saved_history = JSON.parse(JSON.stringify(build_snapshot(sg, before, input.answers, {})));

  const after = product([{ name: '떡', id: 'c-rice', animal: '없음' }, { name: '소스', id: 'c-sauce', animal: '있음', tree: ['간장', '탈지분유'] }]);
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.equal(restored.input.answers[meat_q(after, 'c-sauce')], undefined, '앱이 원재료 글자를 보고 답을 정하지 않고(없음 아님) 다시 묻는다');
  assert.equal(restored.input.answers.sg_small_amount, undefined, '의존하는 완제품 소량 답도 다시 묻는다');
  assert.equal(sfa_status(after, restored.input.answers), '판정 대기', '확인 전에는 SFA가 판정 대기');
  assert.equal(restored.flows.sg?.view, 'traits', '최신 제품 정보로 ②를 다시 연다');
  assert.equal(restored.flows.sg?.current, meat_q(after, 'c-sauce'), '바뀐 구성품의 질문부터');
  assert.equal(total(restored.recheck.sg), 2);
  // 이미 저장한 결과 이력은 저장 당시 그대로 열린다.
  const reopened = parse_snapshot(saved_history)!;
  assert.equal(reopened.groups.flatMap((g) => g.rows).find((r) => r.id === 'sfa_meat_fat')!.status, '필수');
});

test('재현 ②: 육류·유지가 든 A+B로 검토한 뒤 A를 삭제하면 이전 배합의 완제품 소량 답은 다시 묻고, B의 답은 유지한다', () => {
  const before = product([{ name: '닭기름 소스', id: 'a', animal: '있음', tree: ['닭기름'] }, { name: '라드 고명', id: 'b', animal: '있음', tree: ['라드'] }]);
  const input = answer(empty_input, [[meat_q(before, 'a'), 'yes'], [meat_q(before, 'b'), 'yes'], ['sg_small_amount', 'yes']]);
  const draft = encode_draft(before, 'sg', input, result_flow);
  const after = product([{ name: '라드 고명', id: 'b', animal: '있음', tree: ['라드'] }]);
  const restored = restore_drafts(after, [row('sg', draft)]);
  assert.equal(restored.input.answers[meat_q(after, 'b')], 'yes', '남은 B(지금 첫 구성품)의 답은 유지');
  assert.equal(restored.input.answers[meat_q(before, 'a')], undefined, '삭제된 A의 답은 어디에도 붙지 않는다');
  assert.equal(restored.input.answers.sg_small_amount, undefined, '배합이 바뀌어 완제품 소량 답은 다시 묻는다');
  assert.equal(sfa_status(after, restored.input.answers), '판정 대기');
  assert.equal(restored.flows.sg?.current, 'sg_small_amount');
  assert.equal(total(restored.recheck.sg), 1);
});

test('구성품 순서만 바뀌면 같은 ID 구성품의 답과 완제품 답을 모두 유지한다(재확인 없음)', () => {
  const comps: Comp[] = [{ name: '닭기름 소스', id: 'a', animal: '있음', tree: ['닭기름'] }, { name: '라드 고명', id: 'b', animal: '있음', tree: ['라드'] }];
  const before = product(comps);
  const input = answer(empty_input, [[meat_q(before, 'a'), 'yes'], [meat_q(before, 'b'), 'no'], ['sg_small_amount', 'yes']]);
  const draft = encode_draft(before, 'sg', input, result_flow);
  const reordered = product([comps[1], comps[0]]);
  const restored = restore_drafts(reordered, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { [meat_q(reordered, 'a')]: 'yes', [meat_q(reordered, 'b')]: 'no', sg_small_amount: 'yes' });
  assert.equal(restored.flows.sg?.view, 'result');
  assert.equal(total(restored.recheck.sg), 0);
});

test('양만 바뀌어도(배합 변경) 구성품 답은 유지하고 완제품 소량 답만 다시 묻는다', () => {
  const before = product([{ name: '떡', id: 'r', animal: '없음' }, { name: '소스', id: 's', animal: '있음', tree: ['닭기름'], amount: 5 }]);
  const input = answer(empty_input, [[meat_q(before, 's'), 'yes'], ['sg_small_amount', 'yes']]);
  const draft = encode_draft(before, 'sg', input, result_flow);
  const restored = restore_drafts(product([{ name: '떡', id: 'r', animal: '없음' }, { name: '소스', id: 's', animal: '있음', tree: ['닭기름'], amount: 50 }]), [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { [meat_q(before, 's')]: 'yes' });
});

test('재현 ④: 동명 조랭이떡 A에 한 증숙 답은 B·A 순서로 다시 열어도 A의 증숙 질문에 남고 B에 붙지 않는다(#23: 떡마다 증숙 질문)', () => {
  const opts = { code: 'demo-tteokbokki', hs6: '190190' };
  const a: Comp = { name: '조랭이떡', id: 'cake-a', animal: '없음', steamed: 'missing' };
  const b: Comp = { name: '조랭이떡', id: 'cake-b', animal: '없음', steamed: 'missing' };
  const before = product([a, b], opts);
  const steam_a = steam_question_id(before, part(before, 'cake-a'));
  const steam_b = steam_question_id(before, part(before, 'cake-b'));
  assert.notEqual(steam_a, steam_b, '떡마다 증숙 질문이 따로 있다');
  const input = answer(empty_input, [[steam_a, 'yes']]);
  const draft = encode_draft(before, 'sg', input, result_flow);
  const reordered = product([b, a], opts);
  const restored = restore_drafts(reordered, [row('sg', draft)]);
  assert.equal(restored.input.answers[steam_question_id(reordered, part(reordered, 'cake-a'))], 'yes', 'A의 답은 A에');
  assert.equal(restored.input.answers[steam_question_id(reordered, part(reordered, 'cake-b'))], undefined, 'A의 답을 B에 붙이지 않는다');
  assert.equal(total(restored.recheck.sg), 0, '주인을 알 수 있어 재확인 없음(B는 원래 미답)');
});

test('구형 응답(ID 없음, 이름 하나뿐)으로 저장한 초안을 신형 응답(구성품 ID)에서 열면 같은 구성품의 답을 이어 쓴다', () => {
  const old_api = product([{ name: '떡', animal: '없음' }, { name: '소스', animal: null, tree: ['닭기름'] }]);
  const input = answer(empty_input, [[animal_q(old_api, 1), 'yes'], [meat_q(old_api, 1), 'yes'], ['sg_small_amount', 'no']]);
  const draft = encode_draft(old_api, 'sg', input, result_flow);
  const new_api = product([{ name: '떡', id: 'c1', animal: '없음' }, { name: '소스', id: 'c2', animal: null, tree: ['닭기름'] }]);
  const restored = restore_drafts(new_api, [row('sg', draft)]);
  assert.deepEqual(restored.input.answers, { [animal_q(new_api, 'c2')]: 'yes', [meat_q(new_api, 'c2')]: 'yes', sg_small_amount: 'no' });
  assert.equal(total(restored.recheck.sg), 0);
});

test('구형 이름 답을 확신할 수 없으면(신형에 같은 이름 구성품이 둘) 그 답과 의존 답만 다시 묻고, 재확인 건수는 질문마다 한 번', () => {
  const old_api = product([{ name: '떡', animal: null }, { name: '소스', animal: null, tree: ['닭기름'] }]);
  let input = answer(empty_input, [[animal_q(old_api, 0), 'no'], [animal_q(old_api, 1), 'yes'], [meat_q(old_api, 1), 'yes'], ['sg_small_amount', 'yes']]);
  const sg_draft = encode_draft(old_api, 'sg', input, result_flow);
  input = answer(input, [[processed_q(old_api, 1), 'yes']]);
  const fr_draft = encode_draft(old_api, 'fr', input, { reached: 'traits', view: 'traits', current: processed_q(old_api, 1), index: 1 });
  const new_api = product([{ name: '떡', id: 'c1', animal: null }, { name: '소스', id: 'c2', animal: null, tree: ['닭기름'] }, { name: '소스', id: 'c3', animal: null, tree: ['라드'] }]);
  const restored = restore_drafts(new_api, [row('sg', sg_draft, '2026-12-04T02:00:00Z'), row('fr', fr_draft, '2026-12-04T01:00:00Z')]);
  assert.equal(restored.input.answers[animal_q(new_api, 'c1')], 'no', '확신할 수 있는 떡의 답은 유지');
  for (const id of [...['c2', 'c3'].flatMap((key) => [animal_q(new_api, key), meat_q(new_api, key), processed_q(new_api, key)]), 'sg_small_amount']) {
    assert.equal(restored.input.answers[id], undefined, `${id}를 어느 소스에도 붙이지 않는다`);
  }
  // 싱가포르: 소스 원재료·육류·유지·소량 = 3건, 프랑스: 소스 원재료·가공 원료 = 2건(공통 원재료 답을 두 번 세지 않음)
  assert.equal(total(restored.recheck.sg), 3);
  assert.equal(total(restored.recheck.fr), 2);
});

test('재현(2026-12-04 추가): ID 없는 ‘고명’·‘고명’·‘소스’의 육류·유지 예·아니오·예 + 소량 ‘해당’ 저장 → 복원하면 두 고명 답과 소량 답을 비우고 소스 답만 유지, SFA 판정 대기', () => {
  const p = product([{ name: '고명', animal: '있음', tree: ['라드'] }, { name: '고명', animal: '있음', tree: ['버터'] }, { name: '소스', animal: '있음', tree: ['닭기름'] }]);
  const input = answer(empty_input, [[meat_q(p, 0), 'yes'], [meat_q(p, 1), 'no'], [meat_q(p, 2), 'yes'], ['sg_small_amount', 'yes']]);
  assert.equal(sfa_status(p, input.answers), '필수');
  const draft = encode_draft(p, 'sg', input, result_flow);
  assert.equal(draft.skipped, 2, '두 고명의 답은 어느 고명인지 가를 수 없어 저장하지 않는다');
  const saved_history = JSON.parse(JSON.stringify(build_snapshot(sg, p, input.answers, {})));

  const restored = restore_drafts(p, [row('sg', draft)]);
  assert.equal(restored.input.answers.sg_meat_fat_0, undefined);
  assert.equal(restored.input.answers.sg_meat_fat_1, undefined);
  assert.equal(restored.input.answers.sg_meat_fat_2, 'yes', '구분할 수 있는 소스의 답은 유지');
  assert.equal(restored.input.answers.sg_small_amount, undefined, '빠진 고명 답에 의존한 완제품 소량 답도 다시 묻는다');
  assert.equal(sfa_status(p, restored.input.answers), '판정 대기');
  assert.deepEqual(restored.recheck.sg, { changed: 0, unmatched: 3 }, '고명 2 + 소량 1(질문마다 한 번)');
  assert.equal(restored.flows.sg?.view, 'traits');
  assert.equal(restored.flows.sg?.current, 'sg_meat_fat_0');
  // 명시적으로 저장한 검토 이력은 당시 결과(필수) 그대로
  assert.equal(parse_snapshot(saved_history)!.groups.flatMap((g) => g.rows).find((r) => r.id === 'sfa_meat_fat')!.status, '필수');
});
