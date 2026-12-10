// ② 제품 특성 카드 안의 표시 순서 회귀 시험(2026-12-07): 카드 본문·버튼 → 기본 서류 미리보기(열렸을 때) → 계정 연결 미설정 안내(마지막, 한 번).
//   1. 일반 질문 카드(QuestionCard)  2. ‘다음 질문을 고르는 중’ 대기 카드(QuestionWaitingCard) → 모의 AI 응답 완료 뒤 일반 질문 카드
// ‘기본 서류 먼저 보기’ 미리보기는 카드 안, ‘관련 서류와 판정 근거 펼치기’ 패널은 카드 밖(이 시험의 대상 아님)이다.
// 화면의 카드 컴포넌트를 서버 렌더링으로 그려 카드 안 직계 요소 순서와 문구 개수를 본다(미리보기 열림 = 화면이 넘기는 docs_panel이 있음).
// 대기→질문 전환은 실제 싱가포르 ‘다음 질문’ 보관소(sg_pick_store.ts)에 대기 중인 모의 응답을 맡기고, 화면과 같은 규칙으로 보일 카드를 고른다.
// 예시 제품 ‘테스트 떡볶이’(제품 관리 예시 데이터, DB 연결 없음). 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_traits_card_order_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY']) delete process.env[name];
const { get_shared_product } = await import('../src/features/products/share.ts');
const { read_product } = await import('../src/features/regulations/screening.ts');
const { review_questions } = await import('../src/features/regulations/sfa_meat_fat.ts');
const { empty_input } = await import('../src/features/regulations/review_input.ts');
const { question_title } = await import('../src/features/regulations/question_title.ts');
const { build_fact_sheet, default_pick, fact_question_id, sheet_signature } = await import('../src/features/regulations/sg_rule_engine.ts');
const { sg_pick_store } = await import('../src/features/regulations/sg_pick_store.ts');
const { account_notice } = await import('../src/features/regulations/use_review_account.ts');
const { AccountNote, BasicDocsPreview, QuestionCard, QuestionWaitingCard, question_finding } = await import('../src/features/regulations/regulation_review.tsx');

const sg = { code: 'sg', name: '싱가포르' } as const;
const product = read_product((await get_shared_product('demo-tteokbokki', { for: '규제', external: true })) as any);
const unconfigured = { mode: 'unconfigured', key: 'none' } as const;
const notice = account_notice.unconfigured;
const toggle = (open: boolean) => createElement('button', { type: 'button', id: 'basic_docs_toggle', 'aria-expanded': open }, open ? '기본 서류 미리보기 닫기' : '기본 서류 먼저 보기');
const preview = (open: boolean) => (open ? createElement(BasicDocsPreview, { country: sg as any, close: () => {} }) : false);
const note = createElement(AccountNote, { account: unconfigured as any });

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
const is_preview = (kid: { head: string }) => /id="basic_docs_preview"/.test(kid.head);
const count = (html: string, text: string) => html.split(text).length - 1;

function check_order(html: string, open: boolean, label: string) {
  assert.equal(count(html, notice), 1, `${label}: 안내 문구 한 번`);
  const kids = card_children(html);
  const last = kids[kids.length - 1];
  assert.ok(is_note(last), `${label}: 미리보기를 ${open ? '펼쳤을' : '닫았을'} 때 안내가 마지막이 아님 (마지막 요소: ${last.head.slice(0, 80)})`);
  assert.equal(kids.filter(is_note).length, 1, `${label}: 카드 안 안내 요소 한 개`);
  const at_preview = kids.findIndex(is_preview);
  if (open) {
    assert.ok(at_preview >= 0, `${label}: 미리보기가 같은 카드 안에 있음`);
    assert.equal(at_preview, kids.length - 2, `${label}: 미리보기 바로 다음이 안내`);
  } else assert.equal(at_preview, -1, `${label}: 닫으면 미리보기 없음`);
}

function question_card(question: any, open: boolean, chosen: any = null, chosen_id: string | null = null) {
  const { country, product: p, code, animal, sfa, egg, comp, steam } = question_finding(sg as any, product, {}, {});
  return renderToStaticMarkup(createElement(QuestionCard as any, {
    question, position: '질문 1/1', answer: undefined, texts: {}, view: question_title(question, empty_input, chosen, chosen_id, product), last: false, guide: false,
    finding: { country, product: p, code, animal, sfa, egg, comp, steam }, set_input: () => {}, previous: () => {}, next: () => {}, waiting_next: false,
    docs_toggle: toggle(open), docs_panel: preview(open), status: note,
  }) as ReactElement);
}
const waiting_card = (open: boolean) => renderToStaticMarkup(createElement(QuestionWaitingCard, { docs_toggle: toggle(open), docs_panel: preview(open), status: note }));

test('1. 일반 질문 카드: 미리보기를 펼치면 미리보기 → 미설정 안내(마지막·한 번), 닫아도 안내가 마지막에 한 번', () => {
  const [question] = review_questions(product, 'sg', {});
  check_order(question_card(question, true), true, '일반 질문·펼침');
  check_order(question_card(question, false), false, '일반 질문·닫음');
});

test('2. 질문 선택 대기 카드: 모의 AI 응답 대기 중 미리보기를 펼쳐도 안내가 마지막·한 번, 응답 완료 뒤 질문 카드에도 안내 한 번', async () => {
  const sheet = build_fact_sheet(product, {});
  const key = `${product.code}|${sheet_signature(sheet)}`;
  let resolve!: (value: any) => void;
  const picks = sg_pick_store(() => new Promise((done) => { resolve = done; }));
  picks.need(key, sheet);
  assert.equal(picks.state(key).status, 'waiting', '모의 AI 응답 대기 중');
  // 대기 중: 화면은 ②에 대기 카드를 그린다(규칙 밖 미답 질문이 없고 첫 질문을 고르는 중).
  check_order(waiting_card(true), true, '대기·펼침');
  check_order(waiting_card(false), false, '대기·닫음');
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
  for (const open of [true, false]) {
    const html = question_card(question, open, { pick: result.pick, by: 'ai' }, chosen_id);
    assert.ok(!html.includes('data-question-waiting'), '대기 카드가 질문 카드로 바뀜');
    check_order(html, open, `응답 뒤 질문·${open ? '펼침' : '닫음'}`);
  }
  picks.close();
});
