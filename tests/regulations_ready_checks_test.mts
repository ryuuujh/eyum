// ③ 체크리스트 ‘준비 완료’ 체크(2026-12-07) 회귀 시험. 서류별 독립성·제품 전환·국가 전환·이어서 검토·저장 이력·이전 자료 호환.
//   - 화면(regulation_review.tsx)이 부르는 함수를 그대로 거친다: toggle_ready(체크·해제), changed_drafts(자동 임시 저장할 국가 초안),
//     draft_saver(저장 대기열), storage.ts(실제 저장 모듈), restore_drafts·remember_loaded(이어서 검토), build_snapshot(결과 저장),
//     ChecklistView·SavedResult(화면 렌더링, 서버 렌더 문자열).
//   - 화면은 제품마다 검토(RegulationReview)를 따로 마운트하고, 그 안에서 국가별 체크를 둔다. 아래 Review가 같은 구조를 흉내 낸다.
//   - DB는 메모리 가짜 Supabase 클라이언트다(실제 팀 DB·계정·OpenAI 호출 없음). 제품은 가상 시험 제품이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_ready_checks_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { review_questions, meat_fat_question_id, small_amount_question_id } from '../src/features/regulations/sfa_meat_fat.ts';
import { apply_choice, empty_input } from '../src/features/regulations/review_input.ts';
import type { ReviewFlow } from '../src/features/regulations/review_flow.ts';
import {
  changed_drafts, encode_draft, parse_draft, remember_loaded, restore_drafts, type CountryCode, type StoredDraft,
} from '../src/features/regulations/review_draft.ts';
import { no_ready, parse_ready, ready_items, toggle_ready, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { virtual_product } from './screen_sim_helpers.mts';
import { Review, setup } from './ready_sim_helpers.mts';

const countries = { sg: { code: 'sg', name: '싱가포르' }, fr: { code: 'fr', name: '프랑스' } } as const;
// 미답 질문이 있는 가상 제품(동물성 원료 미확인 구성품 → 질문이 생긴다). 두 제품 모두 같은 CI·PL·운송서류 행을 갖는다.
const cup = () => virtual_product('test-cup-tteok', '시험 컵떡', [{ name: '쌀떡', animal: '없음', id: 'c1' }, { name: '시험 소스', animal: null, id: 'c2' }]);
const other = () => virtual_product('test-other', '시험 국물떡', [{ name: '떡', animal: null, id: 'd1' }]);


// 렌더링 결과에서 한 행(data-row-line)의 HTML과 보이는 글자 전체
function row_html(html: string, id: string) {
  const start = html.indexOf(`<div class="row_line" data-row-line="${id}">`);
  assert.ok(start >= 0, `행 ${id}이 그려짐`);
  let depth = 0;
  const tag = /<(\/?)div\b[^>]*>/g;
  tag.lastIndex = start;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, match.index + match[0].length);
  }
  throw new Error('행 끝을 찾지 못함');
}
const text_of = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const checked_items = (html: string) => [...html.matchAll(/data-ready-item="([^"]+)"><input type="checkbox"([^>]*)>/g)].map((m) => [m[1], /\bchecked=""/.test(m[2])] as const);
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));

test('1. 서류별 독립성: 미답 질문이 있어도 CI만 체크된다. 판정은 ‘필수’ 그대로, 해제해도 다른 서류·답은 그대로', () => {
  const { store, saver } = setup();
  const review = new Review(cup(), store, saver);
  review.answer(review.product.parts[0].question_id, 'no');
  const answers_before = review.input;
  assert.ok(review_questions(review.product, 'sg', review.input.answers).some((q) => !review.input.answers[q.id]), '미답 질문이 남아 있음');
  review.open_result('sg');
  review.check('sg', 'ci', true);
  let rows = rows_of(review.snapshot('sg'));
  assert.equal(rows.ci.status, '필수');
  assert.equal(rows.ci.ready, true);
  assert.equal(rows.pl.ready, false);
  assert.equal(rows.transport.ready, false);
  // 판정 대기 행은 체크 칸이 없다
  assert.equal(rows.animal.status, '판정 대기');
  assert.equal(rows.animal.ready, undefined);
  // 화면: CI 체크 칸만 체크됨, 필수 표시는 그대로. 체크 칸 이름에 서류명이 붙어 서로 구별된다.
  const html = review.render('sg');
  const ci = row_html(html, 'ci');
  assert.match(ci, /data-status="필수">필수</);
  // 2026-12-08 표시 정리: 체크 칸 이름 ‘준비 완료 · 서류명’, 보이는 글자는 체크 여부에 따라 ‘완료’/‘미완료’
  assert.match(ci, /aria-label="준비 완료 · 상업송장 \(CI\)"/);
  assert.match(row_html(html, 'pl'), /aria-label="준비 완료 · 포장명세서 \(PL\)"/);
  assert.match(text_of(ci), /필수수출자[\s\S]*완료$/);
  assert.doesNotMatch(text_of(ci), /미완료/);
  assert.match(text_of(row_html(html, 'pl')), /미완료$/);
  assert.match(ci, /data-ready-state="done" data-ready-item="ci"/);
  assert.match(row_html(html, 'pl'), /data-ready-state="open" data-ready-item="pl"/);
  const items = Object.fromEntries(checked_items(html));
  assert.equal(items.ci, true);
  assert.equal(items.pl, false);
  assert.equal(items.transport, false);
  // 체크 칸은 펼치는 줄(summary) 밖에 있다(눌러도 행이 접히거나 펼쳐지지 않는다)
  assert.doesNotMatch(ci.match(/<summary[\s\S]*?<\/summary>/)![0], /checkbox/);
  // 해제: 다른 서류·답은 그대로
  review.check('sg', 'pl', true);
  review.check('sg', 'ci', false);
  rows = rows_of(review.snapshot('sg'));
  assert.equal(rows.ci.ready, false);
  assert.equal(rows.pl.ready, true);
  assert.equal(rows.ci.status, '필수');
  assert.equal(review.input, answers_before, '답(입력)은 체크로 바뀌지 않음');
  // 화면: CI는 미완료로 돌아오고 PL만 완료, 두 행 모두 ‘필수’. 체크 대상이 없는 판정 대기 행은 ‘—’
  const after_html = review.render('sg');
  const ready_text = (id: string) => text_of(row_html(after_html, id).match(/data-ready-cell="[^"]+">([\s\S]*)<\/span><\/div>$/)![1]);
  assert.equal(ready_text('ci'), '미완료');
  assert.equal(ready_text('pl'), '완료');
  assert.deepEqual(Object.fromEntries(checked_items(after_html)).ci, false);
  assert.deepEqual(Object.fromEntries(checked_items(after_html)).pl, true);
  assert.match(row_html(after_html, 'ci'), /data-status="필수">필수</);
  assert.match(row_html(after_html, 'pl'), /data-status="필수">필수</);
  assert.equal(ready_text('animal'), '—준비 상태 체크 대상 아님 · ' + rows.animal.name);
  assert.doesNotMatch(row_html(after_html, 'animal'), /checkbox|data-ready-count/);
  // 열 제목
  assert.match(after_html, /data-col-head[^>]*>[\s\S]*?서류·항목[\s\S]*?규제 판정[\s\S]*?담당자[\s\S]*?준비 상태/);
  saver.dispose();
});

test('1-2. 한 규칙의 여러 준비 서류(SFA 평가 자료 5종)는 서류마다 따로 체크된다', () => {
  const { store, saver } = setup();
  const product = cup();
  const review = new Review(product, store, saver);
  const sauce = product.parts[1];
  review.answer(sauce.question_id, 'yes');
  review.answer(meat_fat_question_id(sauce), 'yes');
  review.answer(small_amount_question_id, 'yes');
  const row = rows_of(review.snapshot('sg')).sfa_meat_fat;
  assert.equal(row.status, '필수');
  const keys = ready_items(row).map((item) => item.key);
  assert.equal(keys.length, 5);
  assert.ok(keys.every((key) => key.startsWith('sfa_meat_fat:')));
  review.check('sg', 'sfa_meat_fat:meat_fat_flow_chart', true);
  const after = rows_of(review.snapshot('sg')).sfa_meat_fat;
  assert.deepEqual(after.documents!.map((doc) => [doc.id, doc.ready]), [
    ['meat_fat_origin_final', false], ['meat_fat_origin_raw', false], ['meat_fat_flow_chart', true], ['meat_fat_composition', false], ['meat_fat_importer', false],
  ]);
  assert.equal(after.ready, undefined, '서류 단위 행은 행 체크가 없다');
  const html = row_html(review.render('sg'), 'sfa_meat_fat');
  const detail = html.match(/<details\b[^>]*>([\s\S]*?)<\/details>/)![1];
  assert.match(text_of(detail.match(/<h4>[\s\S]*?<\/h4>/)![0]), /^준비 자료 · 1\/5 완료$/);
  // 접힌 행에서도 보이는 상위 칸은 진행 수만(체크 칸 없음). 분모는 체크할 수 있는 하위 서류 수
  const cell = html.match(/data-ready-cell="sfa_meat_fat">([\s\S]*?)<\/span><\/div>$/)![1];
  assert.equal(text_of(cell), '1/5 완료 · SFA 평가·승인용 자료 준비 (육류·동물성 유지 포함 식품)');
  assert.doesNotMatch(cell, /checkbox/);
  assert.equal(text_of(detail).split('수입 전 · SFA 평가 요청 때').length - 1, 1);
  const labels = [...detail.matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)];
  assert.deepEqual(labels.map(([, content]) => text_of(content)), after.documents!.map((doc) => `${doc.name}${doc.ready ? '완료' : '미완료'}`));
  for (const [index, [, content]] of labels.entries()) {
    const doc = after.documents![index];
    const input = content.match(/<input\b[^>]*>/)?.[0];
    assert.ok(input, `서류명과 같은 라벨 안에 체크 칸이 있음: ${doc.name}`);
    assert.match(input, /\btype="checkbox"/);
    assert.equal(/\bchecked=""/.test(input), doc.ready);
    const accessible_name = input.match(/\baria-label="([^"]+)"/)?.[1] ?? text_of(content);
    assert.ok(accessible_name.includes(doc.name), `체크 칸 이름에 전체 서류명 포함: ${doc.name}`);
  }
  assert.doesNotMatch(text_of(detail), /준비 완료/);
  // 하나 더 체크 → 2/5, 해제 → 1/5(상위 칸과 펼친 목록 제목이 같은 수)
  const count_of = () => { const h = row_html(review.render('sg'), 'sfa_meat_fat'); return [text_of(h.match(/data-ready-count="sfa_meat_fat"[^>]*>([\s\S]*?)<span/)![1]), text_of(h.match(/data-prep-count[^>]*>([\s\S]*?)<\/span>/)![1])]; };
  review.check('sg', 'sfa_meat_fat:meat_fat_importer', true);
  assert.deepEqual(count_of(), ['2/5 완료', '2/5 완료']);
  review.check('sg', 'sfa_meat_fat:meat_fat_importer', false);
  assert.deepEqual(count_of(), ['1/5 완료', '1/5 완료']);
  saver.dispose();
});

test('2. 제품 전환: 싱가포르 A의 CI 체크가 B로 복사되지 않고, B의 PL 체크가 A로 넘어가지 않는다(저장·재진입 포함)', async () => {
  const { db, store, saver } = setup();
  const a = new Review(cup(), store, saver);
  const b = new Review(other(), store, saver);
  await Promise.all([a.load(), b.load()]);
  a.open_result('sg');
  a.check('sg', 'ci', true);
  // 제품 B로 전환: B의 CI는 미체크
  b.open_result('sg');
  assert.equal(rows_of(b.snapshot('sg')).ci.ready, false);
  b.check('sg', 'pl', true);
  // A로 돌아오면 A에는 CI만
  assert.deepEqual(a.ready_of('sg'), ['ci']);
  assert.deepEqual(b.ready_of('sg'), ['pl']);
  await saver.settle('');
  assert.deepEqual(db.draft_of('test-cup-tteok', 'SG').ready, ['ci']);
  assert.deepEqual(db.draft_of('test-other', 'SG').ready, ['pl']);
  // 새로고침(새 화면)으로 다시 불러와도 같다
  const saver2 = create_draft_saver<any>();
  const a2 = new Review(cup(), store, saver2);
  const b2 = new Review(other(), store, saver2);
  await Promise.all([a2.load(), b2.load()]);
  assert.deepEqual(a2.ready_of('sg'), ['ci']);
  assert.deepEqual(b2.ready_of('sg'), ['pl']);
  saver.dispose(); saver2.dispose();
});

test('3. 국가 전환: 싱가포르 CI 체크가 프랑스로 복사되지 않고, 양국을 오가도 각 체크가 유지된다', async () => {
  const { db, store, saver } = setup();
  const review = new Review(cup(), store, saver);
  await review.load();
  review.answer(review.product.parts[1].question_id, 'no'); // 공통 답(국가 간 공유, 제품 관리 미확인 구성품)
  review.open_result('sg');
  review.check('sg', 'ci', true);
  review.open_result('fr');
  assert.equal(rows_of(review.snapshot('fr')).ci.ready, false, '프랑스 CI는 미체크');
  review.check('fr', 'transport', true);
  review.check('fr', 'eori', true);
  // 왕복
  assert.deepEqual(rows_of(review.snapshot('sg')).ci.ready, true);
  assert.deepEqual(rows_of(review.snapshot('sg')).transport.ready, false);
  assert.deepEqual(rows_of(review.snapshot('fr')).transport.ready, true);
  assert.deepEqual(rows_of(review.snapshot('fr')).ci.ready, false);
  await saver.settle('');
  assert.deepEqual(db.draft_of('test-cup-tteok', 'SG').ready, ['ci']);
  assert.deepEqual(db.draft_of('test-cup-tteok', 'FR').ready, ['eori', 'transport']);
  // 공통 답은 그대로 두 초안에 같이 있다(체크만 국가별)
  const saver2 = create_draft_saver<any>();
  const again = new Review(cup(), store, saver2);
  await again.load();
  assert.deepEqual(again.ready_of('sg'), ['ci']);
  assert.deepEqual(again.ready_of('fr'), ['eori', 'transport']);
  assert.equal(again.input.answers[again.product.parts[1].question_id], 'no');
  saver.dispose(); saver2.dispose();
});

test('4. 이어서 검토: 체크·해제 모두 복원되고, 답을 바꾸지 않고 체크만 바꿔도 저장된다. 체크 직후 제품을 바꾸거나 화면을 떠나도 마지막 값이 남는다', async () => {
  const { db, store, saver } = setup();
  const review = new Review(cup(), store, saver);
  await review.load();
  review.open_result('sg');
  await saver.settle('');
  const before = db.draft_of('test-cup-tteok', 'SG');
  assert.equal(before.ready, undefined);
  // 답을 바꾸지 않고 체크만
  review.check('sg', 'ci', true);
  await saver.settle('');
  assert.deepEqual(db.draft_of('test-cup-tteok', 'SG').ready, ['ci']);
  assert.deepEqual(db.draft_of('test-cup-tteok', 'SG').answers, before.answers);
  // 재진입: 체크 복원(+ 이어서 검토 안내 대상)
  let saver2 = create_draft_saver<any>();
  let again = new Review(cup(), store, saver2);
  const restored = await again.load();
  assert.deepEqual(again.ready_of('sg'), ['ci']);
  assert.ok(restored.resumed.sg);
  // 해제 → 재진입: 해제가 복원된다(예전 체크가 되살아나지 않음)
  again.check('sg', 'ci', false);
  await saver2.settle('');
  assert.equal(db.draft_of('test-cup-tteok', 'SG').ready, undefined);
  saver2.dispose();
  saver2 = create_draft_saver<any>();
  again = new Review(cup(), store, saver2);
  await again.load();
  assert.deepEqual(again.ready_of('sg'), []);
  // 체크 직후 바로 다른 제품으로 전환(화면: 제품 전환 때 flush, 응답을 기다리지 않음) → 원래 제품 초안에 남는다
  const b = new Review(other(), store, saver2);
  await b.load();
  again.check('sg', 'pl', true);
  saver2.flush('test-cup-tteok:sg');
  b.open_result('sg');
  assert.deepEqual(b.ready_of('sg'), []);
  // 체크 직후 화면을 떠남(dispose: 보내지 않은 값을 한 번 보낸다)
  again.check('sg', 'transport', true);
  saver2.dispose();
  const saver3 = create_draft_saver<any>();
  const third = new Review(cup(), store, saver3);
  const third_b = new Review(other(), store, saver3);
  await Promise.all([third.load(), third_b.load()]);
  assert.deepEqual(third.ready_of('sg'), ['pl', 'transport']);
  assert.deepEqual(third_b.ready_of('sg'), []);
  saver.dispose(); saver3.dispose();
});

test('5. 저장 이력: CI 체크 직후(임시 저장 응답 전) 첫 결과, 해제 뒤 두 번째 결과. 이력의 CI 한 줄 전체가 각각 체크·미체크', async () => {
  const { db, store, saver } = setup();
  const review = new Review(cup(), store, saver);
  await review.load();
  review.open_result('sg');
  await saver.settle('');
  review.check('sg', 'ci', true);
  // 자동 임시 저장 응답이 오기 전(대기열에 있음)에 결과 저장
  assert.notEqual(saver.state('test-cup-tteok:sg').status, 'saved');
  const first = await store.save_result('req-1', review.snapshot('sg'));
  review.check('sg', 'ci', false);
  const second = await store.save_result('req-2', review.snapshot('sg'));
  await saver.settle('');
  assert.equal(db.tables.regulation_review_results.length, 2);
  // 이력을 다시 열어(get_result → parse_snapshot) 이력 화면(SavedResult)으로 그린다
  const show = async (id: string) => {
    const saved = await store.get_result(id);
    const snapshot = parse_snapshot(saved!.snapshot)!;
    return renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  };
  const first_html = await show(first.id);
  const second_html = await show(second.id);
  const ci_first = text_of(row_html(first_html, 'ci'));
  const ci_second = text_of(row_html(second_html, 'ci'));
  // 화면에 보이는 CI 한 줄 전체(행 이름·판정·담당·준비 시점·사유·출처 + 준비 완료 표시)
  const ci_line = '›상업송장 (CI)필수수출자준비 시점 선적별품명·수량과 거래 금액을 기재하는 상업 수출의 기본 서류입니다.싱가포르 세관 · 통관 서류 ↗ · 자료 확인일 2026-11-30';
  assert.equal(ci_first, `${ci_line}✓완료 · 상업송장 (CI)`);
  assert.equal(ci_second, `${ci_line}미완료 · 상업송장 (CI)`);
  assert.doesNotMatch(ci_second, /✓/);
  // 읽기 전용: 이력에는 체크 칸이 없다
  assert.doesNotMatch(first_html, /type="checkbox"/);
  assert.match(text_of(row_html(first_html, 'pl')), /미완료 · 포장명세서 \(PL\)$/);
  // 이후 같은 서류를 다시 체크해도 이전 이력은 그대로
  review.check('sg', 'ci', true);
  assert.equal(text_of(row_html(await show(second.id), 'ci')), ci_second);
  assert.equal(text_of(row_html(await show(first.id), 'ci')), ci_first);
  saver.dispose();
});

test('6. 이전 자료 호환: ready 필드가 없는 초안·이력이 열리고 답·판정이 유지된다. 이력은 ‘준비하지 않음’으로 단정하지 않는다', () => {
  const product = cup();
  const input = apply_choice(empty_input, product.parts[1].question_id, 'no');
  const flow: ReviewFlow = { reached: 'result', view: 'result', current: null, index: 0 };
  // 예전 초안(ready 필드 없음)
  const old_draft = JSON.parse(JSON.stringify(encode_draft(product, 'sg', input, flow)));
  assert.equal('ready' in old_draft, false);
  const restored = restore_drafts(product, [{ country: 'sg', draft: old_draft, updated_at: '2026-12-05T01:00:00Z' } satisfies StoredDraft]);
  assert.deepEqual(restored.input.answers, input.answers);
  assert.deepEqual(restored.ready, {});
  assert.equal(restored.flows.sg?.view, 'result');
  // 손상된 ready 값은 버린다(형식이 맞는 키만)
  assert.deepEqual(parse_draft({ ...old_draft, ready: ['ci', 3, 'CI', 'ci', 'pl', '<b>'] })!.ready, ['ci', 'pl']);
  assert.equal(parse_draft({ ...old_draft, ready: 'ci' })!.ready, undefined);
  assert.equal(parse_ready(null), undefined);
  // 예전 초안을 불러온 뒤 아무것도 바꾸지 않으면 다시 보내지 않는다(같은 값)
  const known = new Map<CountryCode, string>();
  remember_loaded(product, [{ country: 'sg', draft: old_draft, updated_at: '2026-12-05T01:00:00Z' }], restored, known);
  assert.equal(changed_drafts(product, restored.input, restored.flows, known, restored.ready).length, 0);
  // 예전 이력(준비 완료 기록 없음)
  const old_snapshot = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(countries.sg, product, input.answers, input.texts))))!;
  const new_snapshot = build_snapshot(countries.sg, product, input.answers, input.texts, undefined, undefined, []);
  const strip = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row.status]);
  assert.deepEqual(strip(old_snapshot), strip(new_snapshot), '판정은 같다');
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot: old_snapshot, filter: '전체', set_filter: () => {} }));
  assert.doesNotMatch(html, /미완료|✓|type="checkbox"|data-ready-count|data-ready-state/);
  assert.match(html, /data-ready-unrecorded/);
  // 체크할 수 있던 행은 ‘기록 없음’, 체크 대상이 아닌 행은 ‘—’
  assert.match(text_of(row_html(html, 'ci')), /기록 없음 · 상업송장 \(CI\)$/);
  assert.match(row_html(html, 'animal'), /data-ready-none="animal"/);
  assert.match(text_of(row_html(html, 'ci')), /필수/);
  // 새 이력에는 기록 없음 안내가 없다
  const new_html = renderToStaticMarkup(createElement(SavedResult, { snapshot: new_snapshot, filter: '전체', set_filter: () => {} }));
  assert.doesNotMatch(new_html, /data-ready-unrecorded/);
  assert.match(text_of(row_html(new_html, 'ci')), /미완료 · 상업송장 \(CI\)$/);
});

test('7. 키 형식: 체크는 표시 이름이 아닌 행·서류 ID이고, 같은 키를 두 번 체크해도 하나다', () => {
  let keys: ReadyKeys = no_ready;
  keys = toggle_ready(keys, 'ci', true);
  const same = toggle_ready(keys, 'ci', true);
  assert.equal(same, keys, '변화 없으면 같은 배열');
  keys = toggle_ready(keys, 'eu_comp:comp_certificate', true);
  assert.deepEqual(keys, ['ci', 'eu_comp:comp_certificate']);
  assert.equal(toggle_ready(keys, '상업송장 (CI)', true), keys, '표시 이름은 키가 아님');
  // 프랑스 COMP 서류에도 안정적인 서류 ID가 있다(서류명에는 봉지 이름이 붙어 바뀔 수 있다)
  const row = { id: 'eu_comp', name: 'COMP', status: '필수' as const, documents: [{ id: 'comp_certificate', name: 'COMP · 소스', owner: '' }, { name: 'ID 없는 서류', owner: '' }] };
  assert.deepEqual(ready_items(row).map((item) => item.key), ['eu_comp:comp_certificate']);
  assert.deepEqual(ready_items({ ...row, status: '판정 대기' }), []);
});
