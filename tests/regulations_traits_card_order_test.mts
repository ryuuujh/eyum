// ①·②의 진행 버튼, 접힌 제품 정보와 ② 카드 하단의 계정 연결 미설정 안내를 검증한다.
// 대기→질문 전환은 실제 싱가포르 ‘다음 질문’ 보관소(sg_pick_store.ts)에 대기 중인 모의 응답을 맡기고, 화면과 같은 규칙으로 보일 카드를 고른다.
// 예시 제품 ‘테스트 떡볶이’(제품 관리 예시 데이터, DB 연결 없음). 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_traits_card_order_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ChosenPick } from '../src/features/regulations/question_title.ts';
import type { Question } from '../src/features/regulations/screening.ts';
import { countries, virtual_product } from './screen_sim_helpers.mts';

for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY']) delete process.env[name];
const { get_shared_product } = await import('../src/features/products/share.ts');
const { read_product } = await import('../src/features/regulations/screening.ts');
const { review_questions } = await import('../src/features/regulations/sfa_meat_fat.ts');
const { empty_input } = await import('../src/features/regulations/review_input.ts');
const { question_title } = await import('../src/features/regulations/question_title.ts');
const { build_fact_sheet, default_pick, fact_question_id, sheet_signature } = await import('../src/features/regulations/sg_rule_engine.ts');
const { sg_pick_store } = await import('../src/features/regulations/sg_pick_store.ts');
const { sg_hs_view } = await import('../src/features/regulations/sg_hs_view.ts');
const { account_notice } = await import('../src/features/regulations/use_review_account.ts');
const { AccountNote, ProductFacts, RegulationReview, QuestionCard, QuestionWaitingCard, question_finding } = await import('../src/features/regulations/regulation_review.tsx');

const sg = { code: 'sg', name: '싱가포르' } as const;
const product = read_product((await get_shared_product('demo-tteokbokki', { for: '규제', external: true })) as any);
const unconfigured = { mode: 'unconfigured', key: 'none' } as const;
const notice = account_notice.unconfigured;
const note = createElement(AccountNote, { account: unconfigured });
const footer = (question_id?: string) => createElement(Fragment, null,
  createElement(ProductFacts, { country: sg, product, answers: {}, href: '/products/demo-tteokbokki', question_id }), note);
const preview = /basic_docs_(toggle|preview)|data-basic-doc|기본 서류 먼저 보기|미리보기 닫기/;

test('① 싱가포르·프랑스에서 기본 서류 미리보기 없이 제품 관리와 다음 단계 버튼을 표시한다', () => {
  for (const country of [sg, { code: 'fr', name: '프랑스' }] as const) {
    const picks = sg_pick_store(() => new Promise(() => {}));
    const html = renderToStaticMarkup(createElement(RegulationReview, {
      country, product, active: true, reload_detail() {}, sg_view: sg_hs_view(product.hs6, 'loading'), retry_hs() {},
      picks, account: unconfigured, entry: null, register: () => () => {}, report() {}, user_step() {}, user_edit() {},
    }));
    picks.close();
    assert.match(html, /제품 관리 열기.*data-flow="hs_next"/, country.name);
    assert.equal(count(html, '제품 관리에서 가져온 정보'), 1);
    assert.doesNotMatch(html, /aria-current="true"|<details[^>]*\bopen\b/);
    assert.doesNotMatch(html, preview, country.name);
  }
});

// 카드(id="review_question")의 직계 요소를 순서대로 읽는다. 서버 렌더링 결과는 한 줄 HTML이라 여는·닫는 태그 깊이로 나눈다.
function card_children(html: string) {
  const start = html.indexOf('<div id="review_question"');
  assert.ok(start >= 0, '질문 카드 없음');
  const open_end = html.indexOf('>', start) + 1;
  const kids: { tag: string; head: string }[] = [];
  const tag_re = /<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>/g;
  tag_re.lastIndex = open_end;
  const voids = new Set(['input', 'br', 'img', 'hr', 'meta', 'link']);
  let depth = 0; let match: RegExpExecArray | null;
  while ((match = tag_re.exec(html))) {
    const [whole, closing, tag, , self] = match;
    if (closing) { if (depth === 0) break; depth--; continue; }
    if (depth === 0) kids.push({ tag, head: whole });
    if (!self && !voids.has(tag.toLowerCase())) depth++;
  }
  return kids;
}
const is_note = (kid: { head: string }) => /data-account-notice="unconfigured"/.test(kid.head);
const count = (html: string, text: string) => html.split(text).length - 1;

function check_order(html: string, label: string) {
  assert.doesNotMatch(html, preview, label);
  assert.equal(count(html, notice), 1, `${label}: 안내 문구 한 번`);
  const kids = card_children(html);
  const last = kids[kids.length - 1];
  assert.ok(is_note(last), `${label}: 미설정 안내가 카드 마지막`);
  assert.equal(kids.filter(is_note).length, 1, `${label}: 카드 안 안내 요소 한 개`);
  assert.equal(count(html, '제품 관리에서 가져온 정보'), 1);
  assert.match(kids.at(-2)!.head, /^<details\b[^>]*data-product-facts/);
  assert.doesNotMatch(kids.at(-2)!.head, /\bopen\b/);
  if (html.includes('data-question-waiting')) {
    assert.equal(kids.at(-3)?.tag, 'p', '대기 설명과 제품 정보 사이에 빈 버튼 줄이 없다');
    assert.equal(count(html, 'aria-current="true"'), 0);
  } else {
    assert.match(html, /data-flow="previous".*data-flow="next".*id="review_question_need"/, label);
  }
}

function question_card(question: Question, chosen: ChosenPick = null, chosen_id: string | null = null) {
  return renderToStaticMarkup(createElement(QuestionCard, {
    question, position: '질문 1/1', answer: undefined, texts: {}, view: question_title(question, empty_input, chosen, chosen_id, product), last: false, guide: false,
    finding: question_finding(sg, product, {}, {}), set_input() {}, previous() {}, next() {}, waiting_next: false,
    footer: footer(question.id),
  }));
}

test('② 일반 질문 카드에서 이전·다음 버튼 뒤에 미설정 안내를 한 번 표시한다', () => {
  const [question] = review_questions(product, 'sg', {});
  check_order(question_card(question), '일반 질문');
});

// 이름, 용량, 수량까지 같은 두 구성품을 제품 등록 순서대로 표시한다.
const twins = virtual_product('example-twins', '시험용 제품', [
  { name: '소스', id: 'z-last', animal: null },
  { name: '소스', id: 'a-first', animal: '있음' },
]);
function highlighted(code: 'sg' | 'fr', question_id?: string, item = twins) {
  const html = renderToStaticMarkup(createElement(ProductFacts, {
    product: item, answers: {}, country: countries[code], href: '/products/example', question_id,
  }));
  assert.match(html, /^<details[^>]*><summary>제품 관리에서 가져온 정보<\/summary>/);
  assert.doesNotMatch(html, /^<details[^>]*\bopen\b/);
  const rows = [...html.matchAll(/<li([^>]*)>(.*?)<\/li>/g)];
  assert.deepEqual(rows.map(([, , row]) => row.match(/<strong>(.*?)<\/strong>/)?.[1]), item.parts.map((part) => part.display_name));
  const current = rows.flatMap(([, attrs, row], index) => {
    const active = attrs.includes('aria-current="true"');
    assert.equal(row.includes('현재 질문'), active, '색 외에 글자로도 대상 표시');
    return active ? [index] : [];
  });
  return current;
}

test('② 싱가포르 동명 구성품의 원재료·유지·가공란 질문은 해당 행 하나만 강조한다', () => {
  for (const id of ['animal_z-last', 'sg_meat_fat_a-first', 'sg_egg_a-first', 'sg_egg_item_a-first', 'sg_egg_preserved_a-first']) {
    assert.deepEqual(highlighted('sg', id), [id === 'animal_z-last' ? 0 : 1], id);
  }
  for (const id of ['sg_small_amount', 'sg_egg_unit', 'sg_heating_purpose', 'unknown', undefined]) {
    assert.deepEqual(highlighted('sg', id), [], id);
  }
});

test('② 프랑스의 개별 봉지 질문과 완제품·운송 경로 질문을 구별한다', () => {
  const answers = { 'fr_processed_a-first': 'yes', fr_packaging: 'no' } as const;
  const questions = review_questions(twins, 'fr', answers);
  for (const id of ['animal_z-last', 'fr_processed_a-first', 'fr_plant_a-first']) {
    assert.ok(questions.some(q => q.id === id), id);
    assert.deepEqual(highlighted('fr', id), [id === 'animal_z-last' ? 0 : 1], id);
  }
  for (const id of ['fr_temp_a-first', 'fr_cn_a-first', 'fr_cn_exists_a-first']) assert.deepEqual(highlighted('fr', id), [1], id);
  for (const id of ['fr_temp', 'fr_plant', 'fr_packaging', 'fr_eu_purpose', 'fr_first_entry', undefined]) {
    assert.deepEqual(highlighted('fr', id), [], id);
  }
});

test('② 단일 증숙 질문은 대상 떡만, 증숙 대상이 여러 개면 지목한 떡만 강조한다', () => {
  for (const code of ['sg', 'fr'] as const) {
    const single = { ...twins, steam_parts: [twins.parts[1]] };
    assert.deepEqual(highlighted(code, 'steam', single), [1]);
    assert.deepEqual(highlighted(code, 'steam_z-last', { ...twins, steam_parts: twins.parts }), [0]);
    assert.deepEqual(highlighted(code, 'steam', twins), []);
  }
});

test('② 다음 질문 선택 대기와 응답 완료 후 모두 미리보기 없이 미설정 안내가 마지막에 한 번 나온다', async () => {
  const sheet = build_fact_sheet(product, {});
  const key = `${product.code}|${sheet_signature(sheet)}`;
  let resolve!: (value: any) => void;
  const picks = sg_pick_store(() => new Promise((done) => { resolve = done; }));
  picks.need(key, sheet);
  assert.equal(picks.state(key).status, 'waiting', '모의 AI 응답 대기 중');
  // 대기 중: 화면은 ②에 대기 카드를 그린다(규칙 밖 미답 질문이 없고 첫 질문을 고르는 중).
  const waiting = renderToStaticMarkup(createElement(QuestionWaitingCard, { footer: footer() }));
  assert.match(waiting, /data-question-waiting/);
  check_order(waiting, '대기');
  // 모의 AI 응답 완료(규칙이 고르는 첫 질문과 같은 사실·대상). 화면과 같이 그 사실의 질문을 카드에 그린다.
  const pick = default_pick(sheet)!;
  resolve({ status: 'ok', pick, by: 'ai' });
  await new Promise((done) => setTimeout(done, 0));
  const state = picks.state(key);
  assert.equal(state.status, 'ready');
  const result = (state as any).result;
  const chosen_id = fact_question_id(product, result.pick.fact_id, result.pick.target);
  const question = review_questions(product, 'sg', {}).find((item) => item.id === chosen_id)!;
  assert.ok(question, '응답이 고른 질문');
  const html = question_card(question, { pick: result.pick, by: 'ai' }, chosen_id);
  assert.ok(!html.includes('data-question-waiting'), '대기 카드가 질문 카드로 바뀜');
  check_order(html, '응답 뒤 질문');
  picks.close();
});
