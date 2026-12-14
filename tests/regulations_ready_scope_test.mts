// ③ 준비 완료 체크 보완(2026-12-07): 대상이 바뀐 서류만 체크 해제(싱가포르 원료 원산지·프랑스 COMP), 순서만 바뀐 대조 사례,
// 한 서류 줄에 ‘준비 필요’와 ‘준비 완료’가 함께 보이지 않음. 화면과 같은 함수(toggle_ready·prune_for·build_snapshot·encode_draft·restore_drafts)와
// 화면 컴포넌트(ChecklistView·SavedResult, 서버 렌더 문자열)를 쓴다. 제품은 가상 시험 제품이고 외부 호출은 없다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_ready_scope_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { read_product, type ReviewProduct } from '../src/features/regulations/screening.ts';
import { meat_fat_question_id, small_amount_question_id } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import * as ready_mod from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { ChecklistView } from '../src/features/regulations/checklist_result.tsx';
import { SavedResult } from '../src/features/regulations/review_history.tsx';

const { no_ready, ready_items, toggle_ready } = ready_mod;
// 수정 전 코드에는 정리 함수가 없다(그때는 체크를 그대로 둔다).
const prune_for: (country: 'sg' | 'fr', product: ReviewProduct, answers: any, texts: any, keys: readonly string[]) => readonly string[] =
  (ready_mod as any).prune_for ?? ((_c: unknown, _p: unknown, _a: unknown, _t: unknown, keys: readonly string[]) => keys);
type Keys = readonly string[];
const countries = { sg: { code: 'sg', name: '싱가포르' }, fr: { code: 'fr', name: '프랑스' } } as const;

type Part = { name: string; animal: '있음' | '없음'; id?: string };
function fixture(parts: Part[], code = 'test-scope') {
  const components = parts.map(({ name, id }) => ({ name, amount: 50, unit: 'g', quantity: 1, ...(id ? { id } : {}) }));
  const fields: any[] = parts.map(({ name, animal, id }) => ({
    key: `component.${id ?? name}.animal_ingredient`, scope: 'component', component: name, ...(id ? { component_id: id } : {}),
    field: 'animal_ingredient', value: animal, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
  }));
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '냉동', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '시험 소스 세트', components, fields } as any);
}
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
// 화면 체크 칸과 같은 기록(대상 범위 포함)으로 체크한다.
function check(product: ReviewProduct, country: 'sg' | 'fr', input: ReviewInput, keys: Keys, key: string, value = true): Keys {
  const rows = build_snapshot(countries[country], product, input.answers, input.texts).groups.flatMap((group) => group.rows);
  const item = rows.flatMap((row) => ready_items(row as any)).find((entry: any) => entry.key === key) as any;
  assert.ok(item, `체크 칸 ${key}`);
  return toggle_ready(keys, item.entry ?? item.key, value);
}
const snap = (product: ReviewProduct, country: 'sg' | 'fr', input: ReviewInput, keys: Keys) =>
  build_snapshot(countries[country], product, input.answers, input.texts, undefined, undefined, keys);
const saved = (snapshot: ReviewSnapshot) => parse_snapshot(JSON.parse(JSON.stringify(snapshot)))!;
const text_of = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const doc_line = (html: string, doc: string) => {
  const match = html.match(new RegExp(`<li data-doc="${doc}">([\\s\\S]*?)</li>`));
  assert.ok(match, `서류 줄 ${doc}`);
  return { html: match[1], text: text_of(match[1]) };
};
const live_html = (snapshot: ReviewSnapshot) => renderToStaticMarkup(createElement(ChecklistView, { snapshot, filter: '전체', set_filter: () => {}, set_ready: () => {} }));
const history_html = (snapshot: ReviewSnapshot) => renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
const flow = { reached: 'result', view: 'result', current: null, index: 0 } as const;

// 소스 A·B(동물성 원료 있음 확인). A만 육류·유지 포함 → A+B 포함.
const sauces = () => fixture([{ name: '떡', animal: '없음', id: 'rice' }, { name: '소스 A', animal: '있음', id: 'sa' }, { name: '소스 B', animal: '있음', id: 'sb' }]);
function sauce_answers(product: ReviewProduct, both: boolean) {
  const [, a, b] = product.parts;
  let input = apply_choice(empty_input, meat_fat_question_id(a), 'yes');
  input = apply_choice(input, meat_fat_question_id(b), both ? 'yes' : 'no');
  return apply_choice(input, small_amount_question_id, 'yes');
}
const ORIGIN = 'sfa_meat_fat:meat_fat_origin_raw';

test('1-SG. 소스 A → A·B: 원료 원산지 체크만 해제, CI·공정도는 유지. 첫 이력은 ‘소스 A · 준비 완료’ 그대로, 새 결과는 원산지 미체크', () => {
  const product = sauces();
  const only_a = sauce_answers(product, false);
  assert.equal(rows_of(snap(product, 'sg', only_a, no_ready)).sfa_meat_fat.status, '필수');
  let keys: Keys = no_ready;
  keys = check(product, 'sg', only_a, keys, ORIGIN);
  keys = check(product, 'sg', only_a, keys, 'sfa_meat_fat:meat_fat_flow_chart');
  keys = check(product, 'sg', only_a, keys, 'ci');
  const first = saved(snap(product, 'sg', only_a, keys));
  const origin_a = rows_of(first).sfa_meat_fat.documents!.find((doc) => doc.id === 'meat_fat_origin_raw')!;
  assert.match(origin_a.name, /\(소스 A\)$/);
  assert.equal(origin_a.ready, true);

  // ②로 돌아가 소스 B도 포함(후속 질문까지 답함). 화면은 렌더할 때 지금 답으로 체크를 정리한다(prune_for).
  const both = sauce_answers(product, true);
  const now = prune_for('sg', product, both.answers, both.texts, keys);
  const second = saved(snap(product, 'sg', both, now));
  const sfa = rows_of(second).sfa_meat_fat;
  const origin_ab = sfa.documents!.find((doc) => doc.id === 'meat_fat_origin_raw')!;
  assert.match(origin_ab.name, /\(소스 A, 소스 B\)$/);
  assert.equal(origin_ab.ready, false, '대상이 늘어난 원료 원산지는 미체크');
  assert.equal(sfa.documents!.find((doc) => doc.id === 'meat_fat_flow_chart')!.ready, true, '대상 범위가 없는 공정도는 유지');
  assert.equal(rows_of(second).ci.ready, true, 'CI 유지');
  assert.equal(sfa.status, '필수');
  // 현재 체크리스트 화면: 원산지 체크 칸 미체크, CI 체크
  const live = live_html(snap(product, 'sg', both, now));
  assert.doesNotMatch(doc_line(live, 'meat_fat_origin_raw').html, /checked/);
  assert.match(doc_line(live, 'meat_fat_flow_chart').html, /checked/);
  // 이력: 첫 결과는 ‘소스 A’ 원산지가 준비 완료, 두 번째는 ‘소스 A, 소스 B’ 원산지가 체크 안 함
  assert.match(doc_line(history_html(first), 'meat_fat_origin_raw').text, /^육류·동물성 유지 원료의 원산지 \(소스 A\).*✓완료 ·/);
  assert.match(doc_line(history_html(second), 'meat_fat_origin_raw').text, /^육류·동물성 유지 원료의 원산지 \(소스 A, 소스 B\).*미완료 ·/);

  // 해제된 체크는 되살아나지 않는다: (가) 정리 전 기록이 초안에 남아 있어도 복원하면 빠진다. (나) 대상이 A로 돌아와도 되살아나지 않는다.
  const restored = restore_drafts(product, [{ country: 'sg', draft: JSON.parse(JSON.stringify(encode_draft(product, 'sg', both, flow, keys))), updated_at: '2026-12-07T01:00:00Z' }]);
  const restored_keys = restored.ready.sg ?? no_ready;
  assert.ok(!restored_keys.some((entry) => entry.startsWith(ORIGIN)), '복원한 초안에 원산지 체크 없음');
  assert.ok(restored_keys.includes('ci'));
  const back_to_a = prune_for('sg', product, only_a.answers, only_a.texts, now);
  assert.equal(rows_of(snap(product, 'sg', only_a, back_to_a)).sfa_meat_fat.documents!.find((doc) => doc.id === 'meat_fat_origin_raw')!.ready, false);
});

test('1-SG 대조. 같은 이름 구성품(ID 다름)의 순서·번호만 바뀌면 원산지 체크 유지, 한쪽이 다른 ID로 바뀌면 해제', () => {
  const twins = (ids: string[]) => fixture([{ name: '떡', animal: '없음', id: 'rice' }, ...ids.map((id) => ({ name: '소스', animal: '있음' as const, id }))], 'test-twins');
  const before = twins(['x1', 'x2']);
  const answers_of = (product: ReviewProduct) => {
    let input = empty_input;
    for (const part of product.parts.slice(1)) input = apply_choice(input, meat_fat_question_id(part), 'yes');
    return apply_choice(input, small_amount_question_id, 'yes');
  };
  const input = answers_of(before);
  const keys = check(before, 'sg', input, no_ready, ORIGIN);
  const draft = () => [{ country: 'sg' as const, draft: JSON.parse(JSON.stringify(encode_draft(before, 'sg', input, flow, keys))), updated_at: '2026-12-07T01:00:00Z' }];
  // 순서만 바뀜(소스 1번 ↔ 2번): 복원해도 체크, 화면에서도 체크
  const swapped = twins(['x2', 'x1']);
  assert.deepEqual(swapped.parts.slice(1).map((part) => [part.id, part.display_name]), [['x2', '소스 1번'], ['x1', '소스 2번']]);
  const restored = restore_drafts(swapped, draft());
  const kept = restored.ready.sg ?? no_ready;
  assert.equal(rows_of(snap(swapped, 'sg', restored.input, kept)).sfa_meat_fat.documents!.find((doc) => doc.id === 'meat_fat_origin_raw')!.ready, true);
  assert.deepEqual(prune_for('sg', swapped, restored.input.answers, restored.input.texts, kept), kept);
  // 한쪽 구성품이 같은 이름의 다른 ID로 바뀜: 대상이 달라 해제
  const replaced = twins(['x1', 'x3']);
  const replaced_input = answers_of(replaced);
  assert.equal(rows_of(snap(replaced, 'sg', replaced_input, prune_for('sg', replaced, replaced_input.answers, replaced_input.texts, keys)))
    .sfa_meat_fat.documents!.find((doc) => doc.id === 'meat_fat_origin_raw')!.ready, false);
});

test('1-FR. COMP 대상 봉지가 하나 → 둘로 늘면 COMP 증명서 체크만 해제, BCP 대비·CI는 유지', () => {
  // 떡 + 냉장 크림 소스 봉지 + 냉장 치즈 분말 봉지(구성품별 별도 포장, 둘 다 상온 보관 불가)
  const set = fixture([{ name: '떡', animal: '없음', id: 'rice' }, { name: '냉장 크림 소스', animal: '있음', id: 'cream' }, { name: '냉장 치즈 분말', animal: '있음', id: 'cheese' }], 'test-fr-pouch');
  const [, cream, cheese] = set.parts;
  const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · 통관 대리인 확인 메일(가상)';
  const fr_id = (base: string, part: typeof cream) => `fr_${base}_${part.question_id.replace(/^animal_/, '')}`;
  let one = empty_input;
  for (const [id, value] of [[fr_id('processed', cream), 'yes'], [fr_id('processed', cheese), 'yes'], ['fr_packaging', 'no'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'],
    ...[cream, cheese].flatMap((part) => [[fr_id('plant', part), 'yes'], [fr_id('character', part), 'yes'], [fr_id('temp', part), 'yes']])] as [string, any][]) one = apply_choice(one, id, value);
  const cn = (input: ReviewInput, part: typeof cream, code: string) =>
    apply_choice(apply_text(apply_text(apply_choice(input, fr_id('cn', part), 'yes'), fr_id('cn_code', part), code), fr_id('cn_basis', part), BASIS), fr_id('cn_exists', part), 'yes');
  one = cn(one, cream, '19012000');
  const comp_one = rows_of(snap(set, 'fr', one, no_ready)).eu_comp;
  assert.equal(comp_one.status, '필수');
  assert.deepEqual(comp_one.units!.map((unit) => unit.status), ['필수', '판정 대기']);
  let keys: Keys = no_ready;
  keys = check(set, 'fr', one, keys, 'eu_comp:comp_certificate');
  keys = check(set, 'fr', one, keys, 'eu_comp:comp_bcp_fr');
  keys = check(set, 'fr', one, keys, 'ci');
  const two = cn(one, cheese, '19019099');
  const now = prune_for('fr', set, two.answers, two.texts, keys);
  const comp_two = rows_of(snap(set, 'fr', two, now)).eu_comp;
  assert.deepEqual(comp_two.units!.map((unit) => unit.status), ['필수', '필수']);
  const doc = (id: string) => comp_two.documents!.find((item) => item.id === id)!;
  assert.match(doc('comp_certificate').name, /냉장 크림 소스 봉지, 냉장 치즈 분말 봉지$/);
  assert.equal(doc('comp_certificate').ready, false, '대상 봉지가 늘어난 COMP 증명서는 미체크');
  assert.equal(doc('comp_bcp_fr').ready, true, '봉지와 무관한 BCP 대비는 유지');
  assert.equal(rows_of(snap(set, 'fr', two, now)).ci.ready, true);
});

test('3. 현재 SFA 목록은 서류명·담당·참고값을 한 번씩 보여 주고 저장 이력은 당시 준비 시점과 상태를 보존한다', () => {
  const product = sauces();
  product.made_in = { ...product.storage!, key: 'product.finished_country', field: 'finished_country', value: '대한민국' };
  const input = sauce_answers(product, false);
  const keys = check(product, 'sg', input, no_ready, 'sfa_meat_fat:meat_fat_flow_chart');
  const snapshot = snap(product, 'sg', input, keys);
  assert.equal(rows_of(snapshot).sfa_meat_fat.status, '필수');
  const head = '열처리 온도와 시간이 담긴 제조 공정도제조사 · 수입 전 · SFA 평가 요청 때';
  const live = live_html(snapshot);
  for (const doc of rows_of(snapshot).sfa_meat_fat.documents!) {
    const line = doc_line(live, doc.id!);
    assert.equal(line.text.split(doc.name).length - 1, 1);
    assert.ok(line.text.includes(doc.owner), doc.name);
    assert.doesNotMatch(line.text, /수입 전 · SFA 평가 요청 때|준비 필요|준비 완료/);
  }
  assert.match(doc_line(live, 'meat_fat_origin_final').text, /제조국 참고값 · 대한민국 \(제출용 원산지는 별도 확인\)/);
  // 저장 이력: 한 줄 전체
  const history = doc_line(history_html(saved(snapshot)), 'meat_fat_flow_chart');
  assert.equal(history.text, `${head}✓완료 · 열처리 온도와 시간이 담긴 제조 공정도 (SFA 평가·승인용 자료 준비 (육류·동물성 유지 포함 식품))`);
  // 미체크 서류도 같은 줄에 ‘준비 필요’를 두지 않는다(체크 칸·‘체크 안 함’이 상태를 말한다). 참고값은 그대로.
  const origin_final = doc_line(history_html(saved(snapshot)), 'meat_fat_origin_final');
  assert.doesNotMatch(origin_final.text, /준비 필요/);
  assert.match(origin_final.text, /^완제품 원산지수출자 · 수입 전 · SFA 평가 요청 때 · 제조국 참고값 · 대한민국 \(제출용 원산지는 별도 확인\)미완료 ·/);
  // 준비 상태 기록이 없는 옛 이력: 그대로 열리고 예전처럼 ‘준비 필요’만 보인다(저장 데이터는 바꾸지 않는다).
  const old = saved(build_snapshot(countries.sg, product, input.answers, input.texts));
  const old_line = doc_line(history_html(old), 'meat_fat_flow_chart');
  assert.equal(old_line.text, `${head} · 준비 필요`);
});

test('4. SFA 서류의 준비 시점이 다르면 각 서류에 해당 시점을 표시한다', () => {
  const product = sauces();
  const snapshot = snap(product, 'sg', sauce_answers(product, false), no_ready);
  const docs = rows_of(snapshot).sfa_meat_fat.documents!;
  docs.find((doc) => doc.id === 'meat_fat_importer')!.timing = '가상 제출일';
  const live = live_html(snapshot);
  const heading = live.match(/<h4>준비 자료 · <span data-prep-count="true">0\/5 완료<\/span><\/h4>([\s\S]*?)<ul\b/);
  assert.ok(heading);
  assert.doesNotMatch(text_of(heading[1]), /수입 전 · SFA 평가 요청 때|가상 제출일/);
  for (const doc of docs) {
    assert.ok(doc_line(live, doc.id!).text.includes(doc.timing!), doc.name);
  }
});

test('5. 구별할 수 없는 동명 구성품의 원료 원산지는 목록에 남고 해당 서류에만 체크 칸이 없다', () => {
  const product = fixture([{ name: '떡', animal: '없음' }, { name: '소스', animal: '있음' }, { name: '소스', animal: '있음' }]);
  const snapshot = snap(product, 'sg', sauce_answers(product, false), no_ready);
  const live = live_html(snapshot);
  const docs = rows_of(snapshot).sfa_meat_fat.documents!;
  assert.equal(docs.length, 5);
  for (const doc of docs) {
    const line = doc_line(live, doc.id!);
    assert.ok(line.text.includes(doc.name), doc.name);
    assert.equal(/type="checkbox"/.test(line.html), doc.id !== 'meat_fat_origin_raw', doc.name);
  }
});
