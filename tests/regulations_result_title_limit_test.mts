// 이력 제목 120자 기준 통일(2026-12-09 후속) 회귀 시험. 기준: 공백·제어 문자를 정리한 뒤 유니코드 코드 포인트 120자 이하(DB char_length와 같음).
//   ② 긴 제품명: 기본 제목이 120자를 넘으면 제품명만 줄이고 ‘…’(1자)을 붙인다. 국가·구분자·날짜는 그대로이고 기본값 그대로 저장된다.
//   ③ 직접 입력: 한글 120자는 120/120자로 보이고 원문 그대로 저장된다. 121자는 저장할 값이 없다(자르지 않음). 연속 공백이 있어도 안내 글자 수 = 저장할 문자열 길이.
//   ④ 그림 문자: ‘🍡’ 120개는 120자, 입력칸에 UTF-16 단위 maxLength가 없다. 121개는 저장할 값이 없다.
//   제출 버튼·실제 붙여넣기·저장 요청 0건·국가 왕복은 격리 브라우저 시험(regulations_result_title_browser_test.mts)이 맡는다.
// 저장은 화면 저장 함수(send_result_save) → 실제 storage.ts → 메모리 가짜 Supabase. 행의 title은 마이그레이션 check와 같은 조건으로 확인한다.
// 실제 팀 DB·OpenAI 호출 없음. 제품은 가상 시험 제품이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_result_title_limit_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as titles from '../src/features/regulations/result_title.ts';
import { ResultTitleForm } from '../src/features/regulations/result_title_form.tsx';
import { send_result_save, result_state_key } from '../src/features/regulations/result_save.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { Review, memory_server } from './ready_sim_helpers.mts';

const { default_result_title, clean_result_title, result_title_max } = titles;
const date = new Date(2026, 11, 9, 10, 0);
const tail = ' · 싱가포르 · 2026-12-09';
const cp = (text: string) => [...text].length;
const text_of = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// 마이그레이션 check: char_length(title) between 1 and 120 and title = btrim(title)
const db_ok = (title: string) => cp(title) >= 1 && cp(title) <= 120 && title === title.replace(/^ +| +$/g, '');
// 제목 입력 화면(서버 렌더)의 안내 글자와 입력칸
function form(initial: string) {
  const html = renderToStaticMarkup(createElement(ResultTitleForm, { id: 't', initial, on_submit: () => {}, on_cancel: () => {} }));
  const hint = html.match(/<small[^>]*data-result-title-hint[^>]*>([^]*?)<\/small>/);
  const input = html.match(/<input[^>]*id="t"[^>]*>/);
  assert.ok(hint && input);
  return { hint: text_of(hint[1]), input: input[0] };
}
const count_of = (hint: string) => Number(hint.match(/\((\d+)\/120자\)/)?.[1]);

test('폭 없는 문자만 입력하면 빈 제목이고 글자가 있는 이모지·언어 조합은 그대로다', () => {
  for (const blank of ['\u200b', '\u200c\u200d', ' \u2060 \ufe0f\ufeff ', '\u3164', '\u202a\u202c']) {
    assert.equal(clean_result_title(blank), null);
    assert.equal(count_of(form(blank).hint), 0);
  }
  for (const title of ['👩‍💻', '❤️', '👨‍👩‍👧 검토', '품목\u200b검토', 'می\u200cروم']) {
    assert.equal(clean_result_title(title), title);
    assert.equal(count_of(form(title).hint), cp(title));
  }
});
// 화면의 ‘이 제목으로 저장’과 같은 경로로 한 건 저장하고, 새 저장 모듈(새로고침)로 다시 읽은 제목을 돌려준다.
async function save_and_reopen(product_name: string, title: string) {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const saver = create_draft_saver<any>();
  const review = new Review(virtual_product('test-long-tteok', product_name, [{ name: '쌀떡', animal: '없음', id: 'c1' }]), store, saver);
  review.open_result('sg');
  const key = result_state_key(review.product.code, 'sg', review.input, review.ready_of('sg'), new Map());
  const saved = await send_result_save({ store, evidence_load: 'ready', save: { status: 'idle' }, country: 'sg', key, title,
    build: () => review.snapshot('sg'), on_state: () => {} });
  assert.equal(saved?.status, 'saved');
  assert.equal(server.log.result_inserts.length, 1, '저장 요청 1건');
  const row = server.tables.regulation_review_results[0];
  assert.ok(db_ok(row.title), `DB check 조건 통과(${cp(row.title)}자)`);
  const fresh = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const [item] = await fresh.list_results();
  const reopened = (await fresh.get_result(item.id))!.title;
  saver.dispose();
  return { stored: row.title as string, listed: item.title, reopened };
}

test('② 긴 제품명 100자: 기본 제목이 정확히 120자로 원문 그대로이고, 손대지 않고 그대로 저장된다', async () => {
  const name = '떡'.repeat(100);
  const title = default_result_title(name, '싱가포르', date);
  assert.equal(title, `${name}${tail}`, '제품명·국가·날짜 원문 그대로');
  assert.equal(cp(title), 120);
  assert.equal(clean_result_title(title), title, '기본 제목은 제출 검증을 그대로 통과');
  const shown = form(title);
  assert.equal(count_of(shown.hint), 120, '120/120자');
  assert.doesNotMatch(shown.input, /aria-invalid/);
  const saved = await save_and_reopen(name, clean_result_title(title)!);
  assert.deepEqual(saved, { stored: title, listed: title, reopened: title });
});

test('② 긴 제품명 101자: 제품명만 ‘…’으로 줄어 120자이고 국가·구분자·날짜는 그대로, 기본값 그대로 저장된다', async () => {
  const name = '떡'.repeat(101);
  const title = default_result_title(name, '싱가포르', date);
  assert.equal(cp(title), 120, `120자(지금 ${cp(title)}자)`);
  assert.equal(title, `${'떡'.repeat(99)}…${tail}`, '제품명 99자 + ‘…’ + 국가·날짜');
  assert.ok(title.endsWith(tail), '국가·구분자·날짜 보존');
  assert.equal(clean_result_title(title), title, '기본 제목은 제출 검증을 그대로 통과');
  assert.equal(count_of(form(title).hint), 120);
  const saved = await save_and_reopen(name, clean_result_title(title)!);
  assert.deepEqual(saved, { stored: title, listed: title, reopened: title });
  // 그림 문자·프랑스·제품명 안 연속 공백도 같은 규칙(코드 포인트로 자르고 정리한 값)
  const emoji = default_result_title('🍡'.repeat(130), '프랑스', date);
  assert.equal(emoji, `${'🍡'.repeat(100)}… · 프랑스 · 2026-12-09`);
  assert.equal(cp(emoji), 120);
  assert.equal(clean_result_title(emoji), emoji);
  const spaced = default_result_title(`  컵또떡   ${'가'.repeat(120)}`, '싱가포르', date);
  assert.equal(cp(spaced), 120);
  assert.equal(clean_result_title(spaced), spaced, '제품명의 연속 공백도 정리된 기본 제목');
});

test('③ 직접 입력 한글 120자: 120/120자로 보이고 원문 그대로 저장된다', async () => {
  const title = '가'.repeat(120);
  const shown = form(title);
  assert.equal(count_of(shown.hint), 120);
  assert.match(shown.hint, /\(120\/120자\)/);
  assert.doesNotMatch(shown.input, /aria-invalid/);
  assert.equal(clean_result_title(title), title);
  const saved = await save_and_reopen('컵또떡', clean_result_title(title)!);
  assert.deepEqual(saved, { stored: title, listed: title, reopened: title });
});

test('③ 직접 입력 한글 121자: 자르지 않고 저장할 값이 없으며 화면에 초과 안내가 보인다', () => {
  const title = '가'.repeat(121);
  assert.equal(clean_result_title(title), null, '잘라서 저장하지 않음');
  const shown = form(title);
  assert.match(shown.hint, /120자 이하로 적어 주세요\. \(121\/120자\)/);
  assert.match(shown.input, /aria-invalid="true"/);
  assert.match(shown.input, new RegExp(`value="${title}"`), '입력값도 자르지 않음');
});

test('③ 연속 공백이 있는 제목: 안내 글자 수와 실제 저장할 문자열 길이가 같다', async () => {
  // 정리 전 124자, 정리 후 120자(저장 가능)
  const raw = `  ${'가'.repeat(60)}   ${'나'.repeat(59)}  `;
  const clean = clean_result_title(raw);
  assert.ok(clean);
  assert.equal(cp(clean), 120);
  assert.equal(count_of(form(raw).hint), cp(clean), '안내 글자 수 = 저장할 문자열 길이');
  assert.doesNotMatch(form(raw).input, /aria-invalid/, '저장할 수 있는 제목에 오류 표시 없음');
  // 탭·줄바꿈·연속 공백이 섞인 짧은 제목
  const mixed = ' 컵또떡\t\t1차 \n 검토   ';
  assert.equal(count_of(form(mixed).hint), cp(clean_result_title(mixed)!));
  assert.equal(clean_result_title(mixed), '컵또떡 1차 검토');
  // 정리 후 121자면 공백이 섞여도 초과
  const over = `${'가'.repeat(60)}   ${'나'.repeat(60)}`;
  assert.equal(clean_result_title(over), null);
  assert.match(form(over).hint, /\(121\/120자\)/);
  const saved = await save_and_reopen('컵또떡', clean);
  assert.equal(saved.stored, clean);
});

test('④ 그림 문자 ‘🍡’: 120개는 120자로 저장되고 121개는 저장할 값이 없다. 입력칸에 UTF-16 maxLength가 없다', async () => {
  const ok = '🍡'.repeat(120);
  const shown = form(ok);
  assert.doesNotMatch(shown.input, /maxlength/i, 'maxLength(UTF-16 단위)는 ‘🍡’ 70개에서 자른다');
  assert.equal(count_of(shown.hint), 120);
  assert.equal(clean_result_title(ok), ok);
  const saved = await save_and_reopen('컵또떡', clean_result_title(ok)!);
  assert.deepEqual(saved, { stored: ok, listed: ok, reopened: ok });
  assert.equal(cp(saved.reopened!), 120);
  const bad = '🍡'.repeat(121);
  assert.equal(clean_result_title(bad), null);
  assert.match(form(bad).hint, /\(121\/120자\)/);
  assert.equal(result_title_max, 120);
});
