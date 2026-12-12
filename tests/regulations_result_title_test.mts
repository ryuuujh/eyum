// 검토 결과 저장의 이력 제목과 여러 건 이력(2026-12-09) 회귀 시험.
//   - 기본 제목 ‘제품명 · 수출국명 · 저장일’(기기 현지 날짜), 제목 정리 규칙, 제목 입력 화면(ResultTitleForm 서버 렌더).
//   - 화면 저장 함수(send_result_save) → 실제 저장 모듈(storage.ts supabase_review_store) → 메모리 가짜 Supabase(여러 계정, RLS 흉내).
//     같은 제품·국가를 두 번 저장하면 두 건, 각각 저장 당시 체크로 열린다. 고친 제목으로 목록에 보인다. ‘다시 시도’는 같은 요청·제목.
//   - 새로고침: 새 저장 모듈(같은 계정)로 다시 목록·단건을 읽는다. ‘새 검토 시작’: 체크가 비고 이전 이력은 그대로 열린다.
//   - 시연 계정 두 개: 같은 함수·권한으로 각자 저장·조회하고 서로의 이력은 보이지 않는다.
// 실제 팀 DB·시연 계정·OpenAI 호출 없음. 제품은 가상 시험 제품이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_result_title_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { default_result_title, clean_result_title, local_date, result_title_max, title_of } from '../src/features/regulations/result_title.ts';
import { ResultTitleForm } from '../src/features/regulations/result_title_form.tsx';
import { send_result_save, result_state_key, type ResultSave } from '../src/features/regulations/result_save.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { restart_country } from '../src/features/regulations/review_draft.ts';
import { no_ready } from '../src/features/regulations/ready_checks.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { Review, memory_server } from './ready_sim_helpers.mts';

const cup = () => virtual_product('test-cup-tteok', '컵또떡', [{ name: '쌀떡', animal: '없음', id: 'c1' }, { name: '시험 소스', animal: null, id: 'c2' }]);
const text_of = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// 이력 화면의 한 행 준비 상태 칸 글자
const ready_text = (snapshot: ReviewSnapshot, id: string) => {
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  const match = html.match(new RegExp(`data-ready-cell="${id}">([^]*?)</span></div>`));
  assert.ok(match, `준비 상태 칸 ${id}`);
  return text_of(match[1]);
};
// 화면의 ‘이 제목으로 저장’과 같은 순서: 지금 국가의 저장 상태·내용 열쇠로 send_result_save를 부른다.
function screen(review: Review) {
  const saves: Partial<Record<'sg' | 'fr', ResultSave>> = {};
  return {
    saves,
    async save(country: 'sg' | 'fr', title?: string) {
      const key = result_state_key(review.product.code, country, review.input, review.ready_of(country), new Map());
      return send_result_save({
        store: review.store, evidence_load: 'ready', save: saves[country] ?? { status: 'idle' }, country, key, title,
        build: () => review.snapshot(country), on_state: (next) => { saves[country] = next; },
      });
    },
  };
}
function account(server: ReturnType<typeof memory_server>, user: string) {
  const store = supabase_review_store(server.client_for(user), user);
  const saver = create_draft_saver<any>();
  return { store, saver, review: new Review(cup(), store, saver) };
}

test('1. 기본 제목은 ‘제품명 · 수출국명 · 저장일’이고 날짜는 기기 현지 날짜다', () => {
  assert.equal(default_result_title('컵또떡', '싱가포르', new Date(2026, 11, 8, 15, 0)), '컵또떡 · 싱가포르 · 2026-12-08');
  // 자정 직후·연말·한 자리 월일도 현지 날짜(UTC로 바꾸지 않음)
  assert.equal(local_date(new Date(2026, 11, 9, 0, 5)), '2026-12-09');
  assert.equal(local_date(new Date(2026, 0, 3, 23, 59)), '2026-01-03');
  // 저장하는 날의 날짜: 지금 시각으로 만들면 오늘 현지 날짜가 들어간다
  const now = new Date();
  assert.equal(default_result_title('컵또떡', '프랑스', now), `컵또떡 · 프랑스 · ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
});

test('2. 제목 정리: 앞뒤·연속 공백, 제어 문자, 빈 제목·길이 제한', () => {
  assert.equal(clean_result_title('  컵또떡   1차\t검토 \n'), '컵또떡 1차 검토');
  assert.equal(clean_result_title('   '), null);
  assert.equal(clean_result_title(''), null);
  assert.equal(clean_result_title('가'.repeat(result_title_max)), '가'.repeat(result_title_max));
  assert.equal(clean_result_title('가'.repeat(result_title_max + 1)), null);
  assert.equal(clean_result_title('🍡'.repeat(result_title_max)), '🍡'.repeat(result_title_max), '그림 문자는 한 글자로 센다(DB char_length와 같음)');
  // 예전 이력(title 없음)은 같은 형식으로 저장 시각의 날짜(현지)를 넣는다
  const saved_at = new Date(2026, 11, 5, 10, 0).toISOString();
  assert.equal(title_of({ title: null, product_name: '컵또떡', country: 'sg', saved_at }), '컵또떡 · 싱가포르 · 2026-12-05');
  assert.equal(title_of({ title: '바이어 공유용', product_name: '컵또떡', country: 'fr', saved_at }), '바이어 공유용');
});

test('3. 제목 입력 화면: 이력 제목 칸에 기본 제목이 채워지고 저장·취소 버튼이 있다', () => {
  const html = renderToStaticMarkup(createElement(ResultTitleForm, { id: 't', initial: '컵또떡 · 싱가포르 · 2026-12-08', on_submit: () => {}, on_cancel: () => {} }));
  assert.match(html, /<label id="t_label" for="t">이력 제목<\/label>/);
  assert.match(html, /<input[^>]*id="t"[^>]*value="컵또떡 · 싱가포르 · 2026-12-08"/);
  assert.match(html, /aria-describedby="t_hint"/);
  assert.match(text_of(html), /저장할 때마다 별도 이력이 돼요\. \(23\/120자\)/);
  assert.match(html, /<button type="button"[^>]*data-result-title-cancel[^>]*>취소<\/button>/);
  assert.match(html, /<button type="submit"[^>]*data-result-title-submit[^>]*>이 제목으로 저장<\/button>/);
});

test('4. 같은 제품·국가를 두 번 저장하면 두 건이고, 고친 제목과 각자의 체크로 열린다(새로고침 뒤에도)', async () => {
  const server = memory_server();
  const { saver, review } = account(server, 'demo-a');
  const ui = screen(review);
  review.answer(review.product.parts[0].question_id, 'no');
  review.open_result('sg');
  review.check('sg', 'ci', true);
  const first = await ui.save('sg', clean_result_title('컵또떡 · 싱가포르 · 2026-12-08')!);
  assert.equal(first?.status, 'saved');
  // 체크를 바꾸고 제목을 고쳐 두 번째 저장
  review.check('sg', 'ci', false);
  review.check('sg', 'pl', true);
  const second = await ui.save('sg', clean_result_title('  컵또떡 싱가포르   바이어 회신 반영 ')!);
  assert.equal(second?.status, 'saved');
  assert.equal(server.tables.regulation_review_results.length, 2, '두 건');
  assert.deepEqual(server.tables.regulation_review_results.map((row) => [row.product_code, row.country_code, row.title]), [
    ['test-cup-tteok', 'SG', '컵또떡 · 싱가포르 · 2026-12-08'], ['test-cup-tteok', 'SG', '컵또떡 싱가포르 바이어 회신 반영'],
  ]);
  // 진행 초안은 계정·제품·국가마다 1건 그대로
  await saver.settle('');
  assert.equal(server.tables.regulation_review_drafts.filter((row) => row.owner_id === 'demo-a' && row.product_code === 'test-cup-tteok' && row.country_code === 'SG').length, 1);

  // 새로고침: 같은 계정의 새 저장 모듈로 다시 읽는다
  const fresh = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const list = await fresh.list_results();
  assert.deepEqual(list.map((item) => title_of(item)), ['컵또떡 싱가포르 바이어 회신 반영', '컵또떡 · 싱가포르 · 2026-12-08'], '최신순·고친 제목');
  const open = async (id: string) => parse_snapshot((await fresh.get_result(id))!.snapshot)!;
  const [newest, oldest] = list;
  assert.equal(ready_text(await open(oldest.id), 'ci'), '✓완료 · 상업송장 (CI)');
  assert.equal(ready_text(await open(oldest.id), 'pl'), '미완료 · 포장명세서 (PL)');
  assert.equal(ready_text(await open(newest.id), 'ci'), '미완료 · 상업송장 (CI)');
  assert.equal(ready_text(await open(newest.id), 'pl'), '✓완료 · 포장명세서 (PL)');
  assert.equal((await fresh.get_result(oldest.id))!.title, '컵또떡 · 싱가포르 · 2026-12-08');
  saver.dispose();
});

test('5. 응답만 잃은 저장의 ‘다시 시도’는 같은 요청 ID·제목으로 한 건만 남는다', async () => {
  const server = memory_server();
  const { saver, review } = account(server, 'demo-a');
  const ui = screen(review);
  review.open_result('sg');
  server.faults.results_lost = 1;
  const failed = await ui.save('sg', '첫 제목');
  assert.equal(failed?.status, 'failed');
  assert.equal(failed?.status === 'failed' && failed.title, '첫 제목');
  // 화면의 ‘다시 시도’는 제목 입력을 다시 열지 않고 보낸다(title 인자 없음 → 실패한 요청의 제목)
  const retried = await ui.save('sg');
  assert.equal(retried?.status, 'saved');
  assert.equal(server.tables.regulation_review_results.length, 1);
  assert.equal(server.tables.regulation_review_results[0].title, '첫 제목');
  assert.equal(retried?.status === 'saved' && retried.summary.title, '첫 제목');
  saver.dispose();
});

test('6. ‘새 검토 시작’: 체크리스트가 빈 상태로 시작하고 이전 이력은 그대로 열린다', async () => {
  const server = memory_server();
  const { store, saver, review } = account(server, 'demo-a');
  const ui = screen(review);
  review.open_result('sg');
  review.check('sg', 'ci', true);
  review.check('sg', 'pl', true);
  await ui.save('sg', '새 검토 전');
  // 화면 restart()와 같은 변경: 그 국가 답 초기화(restart_country), 그 국가 체크 삭제, 진행 처음부터, 초안 저장
  review.input = restart_country(review.input, 'sg', false);
  const next = { ...review.ready }; delete next.sg; review.ready = next;
  review.flows = { ...review.flows, sg: { reached: 'hs', view: 'hs', current: null, index: 0 } as any };
  review.persist();
  await saver.settle('');
  assert.deepEqual(review.ready_of('sg'), no_ready);
  assert.equal(review.snapshot('sg').groups.flatMap((g) => g.rows).find((row) => row.id === 'ci')!.ready, false, '현재 체크리스트 CI 미완료');
  // 다시 불러와도(재진입) 빈 체크
  const again = new Review(cup(), store, saver);
  await again.load();
  assert.deepEqual(again.ready_of('sg'), no_ready);
  // 이전 이력은 그대로
  const [item] = await store.list_results();
  assert.equal(title_of(item), '새 검토 전');
  const old = parse_snapshot((await store.get_result(item.id))!.snapshot)!;
  assert.equal(ready_text(old, 'ci'), '✓완료 · 상업송장 (CI)');
  assert.equal(ready_text(old, 'pl'), '✓완료 · 포장명세서 (PL)');
  saver.dispose();
});

test('7. 시연 계정 두 개: 같은 기능으로 각자 저장·조회하고 서로의 이력은 보이지 않는다', async () => {
  const server = memory_server();
  const a = account(server, 'demo-a');
  const b = account(server, 'demo-b');
  for (const [who, acc] of [['A', a], ['B', b]] as const) {
    acc.review.open_result('sg');
    acc.review.check('sg', 'ci', true);
    const saved = await screen(acc.review).save('sg', `컵또떡 · 싱가포르 · 2026-12-08 (${who})`);
    assert.equal(saved?.status, 'saved', `${who} 저장`);
  }
  const list_a = await a.store.list_results();
  const list_b = await b.store.list_results();
  assert.deepEqual(list_a.map(title_of), ['컵또떡 · 싱가포르 · 2026-12-08 (A)']);
  assert.deepEqual(list_b.map(title_of), ['컵또떡 · 싱가포르 · 2026-12-08 (B)']);
  for (const [store, own] of [[a.store, list_a[0]], [b.store, list_b[0]]] as const) {
    assert.equal(ready_text(parse_snapshot((await store.get_result(own.id))!.snapshot)!, 'ci'), '✓완료 · 상업송장 (CI)');
  }
  assert.equal(await a.store.get_result(list_b[0].id), null, 'A는 B의 이력을 열 수 없다');
  assert.equal(await b.store.get_result(list_a[0].id), null, 'B는 A의 이력을 열 수 없다');
  // 저장한 행: CI·PL 수출 건 번호 등 다른 탭 값 없이 규제 탭 칸만
  for (const row of server.tables.regulation_review_results) {
    assert.deepEqual(Object.keys(row).sort(), ['archive_version', 'country_code', 'id', 'owner_id', 'pending_count', 'product_code', 'product_name', 'request_id', 'saved_at', 'snapshot', 'snapshot_version', 'title']);
  }
  a.saver.dispose(); b.saver.dispose();
});

test('8. 제목 없이 저장한 호출(예전 화면·시험)은 title 칸 없이 저장되고 목록은 기본 형식으로 보인다', async () => {
  const server = memory_server();
  const { store, saver, review } = account(server, 'demo-a');
  const summary = await store.save_result('req-old', review.snapshot('sg'));
  assert.equal(summary.title, null);
  assert.equal('title' in server.tables.regulation_review_results[0], false);
  assert.match(title_of(summary), /^컵또떡 · 싱가포르 · \d{4}-\d{2}-\d{2}$/);
  saver.dispose();
});

test('보이는 글자가 없는 제목은 직접 저장해도 쓰기 0건, 이미 저장된 제목은 목록·상세에서 기본 제목', async () => {
  const server = memory_server();
  const { store, saver, review } = account(server, 'demo-a');
  const snapshot = review.snapshot('sg');
  const invisible = '\u200b\u2060\ufe0f';
  await assert.rejects(store.save_result('req-invalid', snapshot, invisible), /invalid_result_title/);
  assert.equal(server.log.result_inserts.length, 0);
  const old = await store.save_result('req-legacy', snapshot);
  const old_row = server.tables.regulation_review_results[0];
  old_row.title = invisible;
  const expected = title_of(old);
  assert.equal(title_of((await store.list_results())[0]), expected);
  assert.equal(title_of((await store.get_result(old.id))!), expected);
  assert.equal(old_row.title, invisible);
  saver.dispose();
});
