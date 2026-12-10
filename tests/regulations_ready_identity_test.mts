// ③ 준비 완료 체크의 대상 식별 회귀 시험(2026-12-07 2차 보완).
//   1. 프랑스 COMP: 같은 크림소스라도 완제품용 증명서와 봉지용 증명서는 다른 대상(양방향).
//   2. 초안 복원 중 대상이 바뀌어 풀린 체크를 사용자 입력 없이 그 국가 초안에만 저장(모의 저장소 요청 수·최종 값).
//   3. 구성품 ID가 없는 구형 응답: 같은 자리의 구성품 교체는 해제, 이름이 유일한 구성품의 순서만 바뀐 경우는 유지, 동명 구성품은 체크 칸 없음.
// 화면이 부르는 함수(restore_drafts·remember_loaded·changed_drafts·draft_saver·storage.ts·build_snapshot)와 이력 화면(SavedResult)을 거친다.
// 화면 흉내(Review)와 메모리 DB는 ready_sim_helpers.mts. 실제 팀 DB·계정·OpenAI 호출 없음, 제품은 가상 시험 제품이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_ready_identity_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import { meat_fat_question_id, small_amount_question_id } from '../src/features/regulations/sfa_meat_fat.ts';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import type { CountryCode } from '../src/features/regulations/review_draft.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { Review, setup } from './ready_sim_helpers.mts';

const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
const doc_of = (snapshot: ReviewSnapshot, row: string, doc: string) => rows_of(snapshot)[row]?.documents?.find((item) => item.id === doc);
const items_of = (review: Review, country: CountryCode) => review.snapshot(country).groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any)) as any[];
// 화면 체크 칸과 같은 기록(대상 범위 포함)으로 체크한다.
function check(review: Review, country: CountryCode, key: string, value = true) {
  const item = items_of(review, country).find((entry) => entry.key === key);
  assert.ok(item, `체크 칸 ${key}`);
  review.check(country, item.entry ?? item.key, value);
}
const text_of = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function history_line(snapshot: ReviewSnapshot, doc: string) {
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  const match = html.match(new RegExp(`<li data-doc="${doc}">([\\s\\S]*?)</li>`));
  assert.ok(match, `이력 서류 줄 ${doc}`);
  return text_of(match[1]);
}
async function saved(store: any, id: string, review: Review, country: CountryCode) {
  const summary = await store.save_result(id, review.snapshot(country));
  return parse_snapshot((await store.get_result(summary.id))!.snapshot)!;
}
// 저장 요청 기록: 국가별 초안 저장(save_draft) 호출 수
function count_saves(store: any) {
  const calls: string[] = [];
  const save = store.save_draft.bind(store);
  store.save_draft = (code: string, country: string, draft: unknown) => { calls.push(country); return save(code, country, draft); };
  return calls;
}

// ── 프랑스 질문 ──
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · 통관 대리인 확인 메일(가상)';
type Part = ReviewProduct['parts'][number];
const no = (part: Part) => part.question_id.replace(/^animal_/, '');
// 판정 단위(완제품 whole 또는 구성품 봉지)의 질문을 답하고 CN 근거를 입력한다.
function answer_unit(review: Review, unit: Part | 'whole', code: string) {
  const id = (base: string) => (unit === 'whole' ? `fr_${base}` : `fr_${base}_${no(unit)}`);
  for (const base of ['plant', 'character', 'temp', 'cn']) review.answer(id(base), 'yes');
  review.text(id('cn_code'), code);
  review.text(id('cn_basis'), BASIS);
  review.answer(id('cn_exists'), 'yes'); // 2026-12-07 2차: 수입 연도 EU CN 조회 답
}
function start_fr(review: Review, processed: Part[]) {
  review.open_result('fr');
  for (const part of processed) review.answer(`fr_processed_${no(part)}`, 'yes');
  // 2026-12-07: 예전 fr_eu_entry 대신 EU 판매 · 프랑스 최초 입국 · 프랑스 통관
  for (const id of ['fr_eu_purpose', 'fr_first_entry', 'fr_clearance']) review.answer(id, 'yes');
}
const cream_tteok = () => virtual_product('test-cream-tteok', '시험 크림떡', [{ name: '떡', animal: '없음', id: 'rice' }, { name: '크림소스', animal: '있음', id: 'cream' }]);

test('1-가. 프랑스 COMP 완제품 → 크림소스 봉지: 완제품에서 한 체크가 봉지 증명서에 붙지 않는다. CI 유지, 이력은 각각 그대로', async () => {
  const { store, saver } = setup();
  const review = new Review(cream_tteok(), store, saver);
  await review.load();
  const cream = review.product.parts[1];
  start_fr(review, [cream]);
  review.answer('fr_packaging', 'yes'); // 한 제품 안에 섞여 있어요
  answer_unit(review, 'whole', '19012000');
  const comp = rows_of(review.snapshot('fr')).eu_comp;
  assert.equal(comp.status, '필수');
  assert.deepEqual(comp.units!.map((unit) => [unit.name, unit.status]), [['완제품(시험 크림떡)', '필수']]);
  check(review, 'fr', 'eu_comp:comp_certificate');
  check(review, 'fr', 'ci');
  const first = await saved(store, 'req-whole', review, 'fr');
  assert.match(history_line(first, 'comp_certificate'), /· 완제품\(시험 크림떡\).*✓완료 ·/);

  review.answer('fr_packaging', 'no'); // 구성품마다 따로 포장돼 있어요
  answer_unit(review, cream, '19012000');
  const now = review.snapshot('fr');
  assert.deepEqual(rows_of(now).eu_comp.units!.map((unit) => [unit.name, unit.status]), [['크림소스 봉지', '필수']]);
  assert.match(doc_of(now, 'eu_comp', 'comp_certificate')!.name, /· 크림소스 봉지$/);
  assert.equal(doc_of(now, 'eu_comp', 'comp_certificate')!.ready, false, '봉지 증명서는 미체크');
  assert.equal(rows_of(now).ci.ready, true, 'CI 유지');
  const second = await saved(store, 'req-bag', review, 'fr');
  assert.match(history_line(second, 'comp_certificate'), /· 크림소스 봉지.*미완료 ·/);
  // 첫 이력은 저장 당시 그대로
  assert.match(history_line(parse_snapshot((await store.get_result('r1'))!.snapshot)!, 'comp_certificate'), /· 완제품\(시험 크림떡\).*✓완료 ·/);
  await saver.settle(''); saver.dispose();
});

test('1-나. 프랑스 COMP 크림소스 봉지 → 완제품: 봉지에서 한 체크가 완제품 증명서에 붙지 않는다. CI 유지', async () => {
  const { store, saver } = setup();
  const review = new Review(cream_tteok(), store, saver);
  await review.load();
  const cream = review.product.parts[1];
  start_fr(review, [cream]);
  review.answer('fr_packaging', 'no');
  answer_unit(review, cream, '19012000');
  assert.equal(rows_of(review.snapshot('fr')).eu_comp.status, '필수');
  check(review, 'fr', 'eu_comp:comp_certificate');
  check(review, 'fr', 'ci');
  review.answer('fr_packaging', 'yes');
  answer_unit(review, 'whole', '19012000');
  const now = review.snapshot('fr');
  assert.match(doc_of(now, 'eu_comp', 'comp_certificate')!.name, /· 완제품\(시험 크림떡\)$/);
  assert.equal(doc_of(now, 'eu_comp', 'comp_certificate')!.ready, false, '완제품 증명서는 미체크');
  assert.equal(rows_of(now).ci.ready, true, 'CI 유지');
  await saver.settle(''); saver.dispose();
});

// 떡 + 크림 + 치즈(구성품별 포장). cheese: 치즈의 동물성 원료 확인값(제품 관리).
const pouch = (cheese: '있음' | '없음') => virtual_product('test-pouch', '시험 두 봉지 떡', [
  { name: '떡', animal: '없음', id: 'rice' }, { name: '냉장 크림 소스', animal: '있음', id: 'cream' }, { name: '냉장 치즈 분말', animal: cheese, id: 'cheese' }]);

test('2. 복원 중 대상이 바뀌어 풀린 체크는 프랑스 초안에만 한 번 저장된다. 다시 열면 저장 0건, 두 봉지로 돌아와도 되살아나지 않는다', async () => {
  const { db, store, saver } = setup();
  const first = new Review(pouch('있음'), store, saver);
  await first.load();
  const [, cream, cheese] = first.product.parts;
  start_fr(first, [cream, cheese]);
  first.answer('fr_packaging', 'no');
  answer_unit(first, cream, '19012000');
  answer_unit(first, cheese, '19019099');
  assert.deepEqual(rows_of(first.snapshot('fr')).eu_comp.units!.map((unit) => unit.status), ['필수', '필수']);
  check(first, 'fr', 'eu_comp:comp_certificate');
  check(first, 'fr', 'eu_comp:comp_bcp_fr');
  // 싱가포르 초안도 있다(CI 체크)
  first.open_result('sg');
  check(first, 'sg', 'ci');
  await saver.settle('');
  saver.dispose();
  const fr_before = db.draft_of('test-pouch', 'FR');
  const sg_before = JSON.stringify(db.draft_of('test-pouch', 'SG'));
  assert.ok(fr_before.ready.some((entry: string) => entry.startsWith('eu_comp:comp_certificate')));

  // 제품 관리에서 치즈의 동물성 원료가 ‘있음 → 없음’. 규제 탭에 다시 들어와 아무것도 하지 않는다(불러오기 → 렌더 뒤 자동 임시 저장 effect).
  const saver2 = create_draft_saver<any>();
  const calls = count_saves(store);
  const second = new Review(pouch('없음'), store, saver2);
  await second.load();
  second.render_prune();
  second.persist();
  await saver2.settle('');
  const comp = rows_of(second.snapshot('fr')).eu_comp;
  assert.deepEqual(comp.units!.map((unit) => [unit.name, unit.status]), [['냉장 크림 소스 봉지', '필수']]);
  assert.equal(doc_of(second.snapshot('fr'), 'eu_comp', 'comp_certificate')!.ready, false, '화면: 크림 봉지만 대상이라 미체크');
  assert.deepEqual(calls.filter((code) => code === 'fr').length, 1, '프랑스 초안 갱신 1건');
  assert.deepEqual(calls.filter((code) => code === 'sg').length, 0, '싱가포르 초안 갱신 0건');
  assert.equal(saver2.state('test-pouch:fr').status, 'saved');
  // 최종 저장값: 증명서 체크만 빠지고, BCP 대비 체크·크림 봉지 답·CN 입력은 그대로. 싱가포르 초안은 바뀌지 않음.
  const fr_after = db.draft_of('test-pouch', 'FR');
  assert.ok(!fr_after.ready.some((entry: string) => entry.startsWith('eu_comp:comp_certificate')), 'DB 초안에서 증명서 체크 빠짐');
  assert.ok(fr_after.ready.includes('eu_comp:comp_bcp_fr'));
  const kept = (list: any[], q: string) => list.some((item) => item.q === q && item.part === 'id:cream');
  assert.ok(kept(fr_after.answers, 'fr_cn') && kept(fr_after.texts, 'fr_cn_code') && kept(fr_after.texts, 'fr_cn_basis'), '크림 봉지 답·CN 입력 보존');
  assert.equal(JSON.stringify(db.draft_of('test-pouch', 'SG')), sg_before);
  saver2.dispose();

  // 갱신된 초안을 다시 연다: 추가 저장 0건
  const saver3 = create_draft_saver<any>();
  const again = new Review(pouch('없음'), store, saver3);
  calls.length = 0;
  await again.load();
  again.render_prune();
  again.persist();
  await saver3.settle('');
  assert.deepEqual(calls, [], '다시 열 때 저장 0건');
  saver3.dispose();

  // 제품 정보가 다시 두 봉지 대상으로 돌아옴: 불러온 직후에도, 치즈 봉지 질문에 다시 답한 뒤에도 증명서 체크는 살아나지 않는다
  const saver4 = create_draft_saver<any>();
  const back = new Review(pouch('있음'), store, saver4);
  await back.load();
  back.render_prune();
  assert.notEqual(doc_of(back.snapshot('fr'), 'eu_comp', 'comp_certificate')?.ready, true);
  const cheese_now = back.product.parts[2];
  back.answer(`fr_processed_${no(cheese_now)}`, 'yes');
  answer_unit(back, cheese_now, '19019099');
  const both = back.snapshot('fr');
  assert.deepEqual(rows_of(both).eu_comp.units!.map((unit) => unit.status), ['필수', '필수']);
  assert.equal(doc_of(both, 'eu_comp', 'comp_certificate')!.ready, false, '두 봉지로 돌아와도 미체크');
  assert.equal(doc_of(both, 'eu_comp', 'comp_bcp_fr')!.ready, true, '다른 서류 체크 유지');
  assert.deepEqual(back.ready_of('sg'), ['ci']);
  await saver4.settle(''); saver4.dispose();
});

// ── 구성품 ID가 없는 구형 응답 ──
const legacy = (names: string[]) => virtual_product('test-legacy', '시험 구형 소스떡', [{ name: '떡', animal: '없음' }, ...names.map((name) => ({ name, animal: '있음' as const }))]);
const ORIGIN = 'sfa_meat_fat:meat_fat_origin_raw';

test('3-가. ID 없는 구성품 교체(같은 자리 소스 A → 소스 C): 복원 뒤 다시 답해도 C 원산지는 미체크. A의 이력과 CI는 그대로', async () => {
  const { store, saver } = setup();
  const before = new Review(legacy(['소스 A']), store, saver);
  await before.load();
  before.open_result('sg');
  before.answer(meat_fat_question_id(before.product.parts[1]), 'yes');
  before.answer(small_amount_question_id, 'yes');
  assert.equal(rows_of(before.snapshot('sg')).sfa_meat_fat.status, '필수');
  check(before, 'sg', ORIGIN);
  check(before, 'sg', 'ci');
  const history_a = await saved(store, 'req-a', before, 'sg');
  await saver.settle(''); saver.dispose();

  // 제품 정보 변경(같은 배열 위치의 ‘소스 A’ → ‘소스 C’) → 초안 복원 → 질문 재응답 → 현재 체크리스트·새 결과
  const saver2 = create_draft_saver<any>();
  const after = new Review(legacy(['소스 C']), store, saver2);
  await after.load();
  after.render_prune();
  after.persist();
  const c = after.product.parts[1];
  assert.equal(c.question_id, before.product.parts[1].question_id, '구형 응답이라 질문 ID(순번)가 같다');
  after.answer(meat_fat_question_id(c), 'yes');
  after.answer(small_amount_question_id, 'yes');
  const now = after.snapshot('sg');
  assert.equal(rows_of(now).sfa_meat_fat.status, '필수');
  assert.match(doc_of(now, 'sfa_meat_fat', 'meat_fat_origin_raw')!.name, /\(소스 C\)$/);
  assert.equal(doc_of(now, 'sfa_meat_fat', 'meat_fat_origin_raw')!.ready, false, '소스 C 원산지 미체크');
  assert.equal(rows_of(now).ci.ready, true, 'CI 유지');
  const history_c = await saved(store, 'req-c', after, 'sg');
  assert.match(history_line(history_c, 'meat_fat_origin_raw'), /\(소스 C\).*미완료 ·/);
  assert.match(history_line(history_a, 'meat_fat_origin_raw'), /\(소스 A\).*✓완료 ·/);
  assert.match(history_line(parse_snapshot((await store.get_result('r1'))!.snapshot)!, 'meat_fat_origin_raw'), /\(소스 A\).*✓완료 ·/);
  await saver2.settle(''); saver2.dispose();
});

test('3-나. 대조: ID 없이 이름이 유일하고 원료 근거가 같은 구성품은 순서만 바뀌면 체크 유지', async () => {
  const { store, saver } = setup();
  const before = new Review(legacy(['소스 A', '소스 B']), store, saver);
  await before.load();
  before.open_result('sg');
  const [, a, b] = before.product.parts;
  before.answer(meat_fat_question_id(a), 'yes');
  before.answer(meat_fat_question_id(b), 'no');
  before.answer(small_amount_question_id, 'yes');
  check(before, 'sg', ORIGIN);
  await saver.settle(''); saver.dispose();

  const saver2 = create_draft_saver<any>();
  const after = new Review(legacy(['소스 B', '소스 A']), store, saver2);
  await after.load();
  after.render_prune();
  const moved = after.product.parts[2];
  assert.equal(moved.name, '소스 A');
  assert.equal(after.input.answers[meat_fat_question_id(moved)], 'yes', '답은 이름으로 같은 구성품에 이어진다');
  const now = after.snapshot('sg');
  assert.match(doc_of(now, 'sfa_meat_fat', 'meat_fat_origin_raw')!.name, /\(소스 A\)$/);
  assert.equal(doc_of(now, 'sfa_meat_fat', 'meat_fat_origin_raw')!.ready, true, '순서만 바뀌면 유지');
  await saver2.settle(''); saver2.dispose();
});

test('3-다. 대조: ID 없는 동명 구성품(구별할 근거 없음)은 원산지 서류에 체크 칸을 두지 않고 예전 체크를 붙이지 않는다', async () => {
  const { store, saver } = setup();
  const review = new Review(legacy(['소스', '소스']), store, saver);
  await review.load();
  review.open_result('sg');
  const [, first, second] = review.product.parts;
  review.answer(meat_fat_question_id(first), 'yes');
  review.answer(meat_fat_question_id(second), 'no');
  review.answer(small_amount_question_id, 'yes');
  const doc = doc_of(review.snapshot('sg'), 'sfa_meat_fat', 'meat_fat_origin_raw');
  assert.ok(doc, '원산지 서류는 보인다');
  const keys = items_of(review, 'sg').map((item) => item.key);
  assert.ok(!keys.includes(ORIGIN), '원산지 체크 칸 없음');
  assert.ok(keys.includes('sfa_meat_fat:meat_fat_flow_chart'), '완제품 단위 서류는 체크 칸 있음');
  assert.notEqual(doc!.ready, true);
  await saver.settle(''); saver.dispose();
});

test('2-대조. 복원 정리 저장이 실패하면 기존 흐름대로 ‘failed’로 멈추고, 다시 시도하면 같은 정리 값이 저장된다(다른 국가 초안은 그대로)', async () => {
  const { db, store, saver } = setup();
  const first = new Review(pouch('있음'), store, saver);
  await first.load();
  const [, cream, cheese] = first.product.parts;
  start_fr(first, [cream, cheese]);
  first.answer('fr_packaging', 'no');
  answer_unit(first, cream, '19012000');
  answer_unit(first, cheese, '19019099');
  check(first, 'fr', 'eu_comp:comp_certificate');
  await saver.settle(''); saver.dispose();

  const saver2 = create_draft_saver<any>();
  const save = store.save_draft.bind(store);
  let fail = true;
  const calls: string[] = [];
  (store as any).save_draft = (code: string, country: string, draft: unknown) => {
    calls.push(country);
    if (fail) return Promise.reject(new Error('network (모의 실패)'));
    return save(code, country, draft);
  };
  const second = new Review(pouch('없음'), store, saver2);
  await second.load();
  second.render_prune();
  second.persist();
  await saver2.settle('');
  assert.deepEqual(calls, ['fr']);
  assert.equal(saver2.state('test-pouch:fr').status, 'failed');
  assert.ok(db.draft_of('test-pouch', 'FR').ready.some((entry: string) => entry.startsWith('eu_comp:comp_certificate')), '실패 동안 DB는 예전 값');
  // 같은 렌더가 다시 일어나도 같은 값이면 새로 보내지 않는다(무조건 다시 저장하지 않음)
  second.persist();
  await saver2.settle('');
  assert.deepEqual(calls, ['fr']);
  fail = false;
  saver2.retry('test-pouch:fr');
  await saver2.settle('');
  assert.deepEqual(calls, ['fr', 'fr']);
  assert.equal(saver2.state('test-pouch:fr').status, 'saved');
  assert.equal(db.draft_of('test-pouch', 'FR').ready, undefined, '남은 체크가 없으면 초안에 ready 필드 없음(미체크)');
  assert.ok(db.draft_of('test-pouch', 'FR').answers.some((item: any) => item.q === 'fr_cn' && item.part === 'id:cream'), '답 보존');
  assert.equal(db.draft_of('test-pouch', 'SG'), undefined, '싱가포르 초안은 만들지 않음');
  saver2.dispose();
});

test('4. ID 없는 소스 1개 → 동명 2개(대상 구별 불가) → 다시 1개: 원산지 완료 기록은 화면과 저장 초안에서 지워져 되살아나지 않는다. CI·첫 이력 유지', async () => {
  const { db, store, saver } = setup();
  const origin = (review: Review) => doc_of(review.snapshot('sg'), 'sfa_meat_fat', 'meat_fat_origin_raw');
  const has_origin = (ready: string[] | undefined) => (ready ?? []).some((entry) => entry.startsWith(ORIGIN));
  // 1. ID 없는 ‘소스’ 하나(육류·유지 포함) → 원산지 필수 → 원산지·CI 체크 → 초안 저장, 결과 저장
  const one = new Review(legacy(['소스']), store, saver);
  await one.load();
  one.open_result('sg');
  one.answer(meat_fat_question_id(one.product.parts[1]), 'yes');
  one.answer(small_amount_question_id, 'yes');
  assert.equal(rows_of(one.snapshot('sg')).sfa_meat_fat.status, '필수');
  check(one, 'sg', ORIGIN);
  check(one, 'sg', 'ci');
  const first = await saved(store, 'req-one', one, 'sg');
  await saver.settle(''); saver.dispose();
  assert.ok(has_origin(db.draft_of('test-legacy', 'SG').ready), '1단계 저장 초안에 원산지 체크');
  assert.ok(db.draft_of('test-legacy', 'SG').ready.includes('ci'));

  // 2. 같은 제품이 ID 없는 동명 ‘소스’ 두 개로 바뀜 → 복원 → 첫째 미포함·둘째 포함·완제품 소량 답
  const saver2 = create_draft_saver<any>();
  const two = new Review(legacy(['소스', '소스']), store, saver2);
  await two.load();
  two.render_prune();
  two.persist();
  const [, s1, s2] = two.product.parts;
  two.answer(meat_fat_question_id(s1), 'no');
  two.answer(meat_fat_question_id(s2), 'yes');
  two.answer(small_amount_question_id, 'yes');
  assert.equal(rows_of(two.snapshot('sg')).sfa_meat_fat.status, '필수', '원산지 서류는 여전히 필수');
  assert.ok(origin(two), '원산지 서류가 화면에 보인다');
  assert.ok(!items_of(two, 'sg').some((item) => item.key === ORIGIN), '대상을 구별할 수 없어 원산지 체크 칸 없음');
  assert.ok(!has_origin([...two.ready_of('sg')]), '화면 상태에서 원산지 기록 지움');
  assert.equal(rows_of(two.snapshot('sg')).ci.ready, true, '화면 CI 체크 유지');
  // 3. 자동 임시 저장이 끝난 뒤 모의 DB의 싱가포르 초안
  await saver2.settle(''); saver2.dispose();
  const stored = db.draft_of('test-legacy', 'SG');
  assert.ok(!has_origin(stored.ready), '저장된 초안에 이전 원산지 완료 기록 없음');
  assert.ok(stored.ready.includes('ci'), '저장된 초안에 CI 체크 유지');

  // 4. 다시 소스 하나 → 새 검토 화면에서 복원 → 필요한 질문 재응답(원산지 체크 칸은 조작하지 않음)
  const saver3 = create_draft_saver<any>();
  const back = new Review(legacy(['소스']), store, saver3);
  await back.load();
  back.render_prune();
  back.persist();
  back.answer(meat_fat_question_id(back.product.parts[1]), 'yes');
  back.answer(small_amount_question_id, 'yes');
  assert.ok(items_of(back, 'sg').some((item) => item.key === ORIGIN), '원산지 체크 칸이 다시 나타남');
  assert.equal(origin(back)!.ready, false, '원산지 미체크');
  assert.equal(rows_of(back.snapshot('sg')).ci.ready, true, 'CI 체크');
  // 5. 첫 이력은 당시 ‘준비 완료’ 그대로, 새 결과는 원산지 미체크
  const last = await saved(store, 'req-back', back, 'sg');
  assert.match(history_line(first, 'meat_fat_origin_raw'), /✓완료 ·/);
  assert.match(history_line(parse_snapshot((await store.get_result('r1'))!.snapshot)!, 'meat_fat_origin_raw'), /✓완료 ·/);
  assert.match(history_line(last, 'meat_fat_origin_raw'), /미완료 ·/);
  await saver3.settle(''); saver3.dispose();
  assert.ok(!has_origin(db.draft_of('test-legacy', 'SG').ready) && db.draft_of('test-legacy', 'SG').ready.includes('ci'));
});

test('4-대조. 판정 대기로 원산지 서류가 잠시 보이지 않을 때는 기록을 지우지 않는다(화면·저장 초안). 다시 필수가 되면 체크 그대로', async () => {
  const { db, store, saver } = setup();
  const review = new Review(legacy(['소스']), store, saver);
  await review.load();
  review.open_result('sg');
  const sauce = review.product.parts[1];
  review.answer(meat_fat_question_id(sauce), 'yes');
  review.answer(small_amount_question_id, 'yes');
  check(review, 'sg', ORIGIN);
  check(review, 'sg', 'ci');
  review.answer(meat_fat_question_id(sauce), 'unknown');
  const status = rows_of(review.snapshot('sg')).sfa_meat_fat.status;
  assert.notEqual(status, '필수', `원산지 서류가 보이지 않음(${status})`);
  assert.ok(!items_of(review, 'sg').some((item) => item.key === ORIGIN));
  await saver.settle('');
  assert.ok(review.ready_of('sg').some((entry) => entry.startsWith(ORIGIN)), '화면 상태에 기록 유지');
  assert.ok(db.draft_of('test-legacy', 'SG').ready.some((entry: string) => entry.startsWith(ORIGIN)), '저장 초안에 기록 유지');
  review.answer(meat_fat_question_id(sauce), 'yes');
  review.answer(small_amount_question_id, 'yes');
  assert.equal(doc_of(review.snapshot('sg'), 'sfa_meat_fat', 'meat_fat_origin_raw')!.ready, true);
  await saver.settle(''); saver.dispose();
});

// 2026-12-08: 준비 체크 도입 전 형식의 프랑스 COMP 이력(‘필수’, 하위 서류 있음, 서류 ID·ready 모두 없음)은 준비 상태 칸이 ‘기록 없음’이다(‘—’ 아님).
// 같은 이력의 체크 대상이 아닌 행은 ‘—’, 도입 후 명시적으로 해제한 서류는 ‘미완료’로 구분된다. 저장 형식은 바꾸지 않고 parse_snapshot → SavedResult로 연다.
test('5. 예전 프랑스 COMP 이력(서류 ID·ready 없음)은 ‘기록 없음’, 대상 아닌 행은 ‘—’, 도입 후 해제한 서류는 ‘미완료’', async () => {
  const { store, saver } = setup();
  const review = new Review(cream_tteok(), store, saver);
  await review.load();
  start_fr(review, [review.product.parts[1]]);
  review.answer('fr_packaging', 'yes');
  answer_unit(review, 'whole', '19012000');
  const now = review.snapshot('fr'); // 도입 후 형식: 아무것도 체크하지 않음 → 체크할 수 있는 항목은 모두 ready: false
  const comp_now = rows_of(now).eu_comp;
  assert.equal(comp_now.status, '필수');
  assert.ok(comp_now.documents!.length > 1 && comp_now.documents!.every((doc) => doc.id && doc.ready === false));
  const other = now.groups.flatMap((group) => group.rows).find((row) => row.status !== '필수' && !ready_items(row).length);
  assert.ok(other, '같은 이력에 체크 대상이 아닌 행이 있음');

  // 도입 전 형식: 모든 ready 필드와 COMP 서류 ID를 뺀 JSON(예전 저장 이력과 같은 모양)
  const old_json = JSON.parse(JSON.stringify(now, (key, value) => (key === 'ready' ? undefined : value)));
  for (const row of old_json.groups.flatMap((group: any) => group.rows)) if (row.id === 'eu_comp') for (const doc of row.documents) delete doc.id;
  const old = parse_snapshot(old_json)!;
  assert.ok(old, '예전 형식도 열린다');
  const old_comp = rows_of(old).eu_comp;
  assert.equal(old_comp.status, '필수');
  assert.ok(old_comp.documents!.length > 1 && old_comp.documents!.every((doc) => !doc.id && doc.ready === undefined), '파싱 뒤에도 서류 ID·ready 없음');

  const render = (snapshot: ReviewSnapshot) => renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  const cell = (html: string, id: string) => {
    const match = html.match(new RegExp(`data-ready-cell="${id}">([^]*?)</span></div>`));
    assert.ok(match, `준비 상태 칸 ${id}`);
    return { html: match[1], text: text_of(match[1]) };
  };
  const old_html = render(old);
  const comp_cell = cell(old_html, 'eu_comp');
  assert.equal(comp_cell.text, `기록 없음 · ${old_comp.name}`);
  assert.doesNotMatch(comp_cell.html, /data-ready-none|미완료|data-ready-count/);
  assert.match(cell(old_html, other!.id).html, /data-ready-none=/, '대상 아닌 행은 ‘—’');
  assert.match(cell(old_html, 'ci').text, /^기록 없음 · /);
  assert.doesNotMatch(old_html, /미완료/, '예전 이력에 ‘미완료’ 없음');
  assert.match(old_html, /data-ready-unrecorded="true"/, '기존 ‘기록 없음’ 안내 유지');

  // 도입 후 형식(명시적 해제): COMP는 ‘0/n 완료’, 서류마다 ‘미완료’, 대상 아닌 행은 ‘—’
  const new_html = render(saved_round(now));
  const new_comp = cell(new_html, 'eu_comp');
  assert.equal(new_comp.text, `0/${ready_items(comp_now).length} 완료 · ${comp_now.name}`);
  assert.equal(history_line(saved_round(now), 'comp_certificate').match(/미완료 ·/g)?.length, 1);
  assert.match(cell(new_html, other!.id).html, /data-ready-none=/);
  assert.match(cell(new_html, 'ci').text, /^미완료 · /);
  assert.doesNotMatch(new_html, /기록 없음/);
  await saver.settle(''); saver.dispose();
});
const saved_round = (snapshot: ReviewSnapshot) => parse_snapshot(JSON.parse(JSON.stringify(snapshot)))!;
