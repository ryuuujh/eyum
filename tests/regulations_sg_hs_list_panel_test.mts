// ① 싱가포르 HS 8자리 후보 목록 패널 회귀 시험(2026-12-08)
//   - 오른쪽 요약 칸: 후보 수·안내·출처·전체 후보와 AI 추천 버튼(표는 없음). 펼친 표는 카드 밖 패널에 있다.
//   - 후보 수·순서·코드·품명·단위·출처를 조회 결과 그대로 보인다.
//   - 제품·국가·HS를 바꾸거나 ① 단계를 떠나면 열린 목록이 따라오지 않는다(sg_hs_list_key·sg_hs_list_open).
//   - HS 미등록·조회 중·실패·자료 없음·후보 0개면 패널을 만들지 않는다. 후보 1개는 요약 칸에서도 바로 보인다.
// 긴 영문 품명이 있는 가상 후보 10개(실제 기업 자료·로컬 HS 파일을 쓰지 않음). 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_hs_list_panel_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { sg_hs_list_key, sg_hs_list_open, sg_hs_view, type SgHsListState } from '../src/features/regulations/sg_hs_view.ts';
import { SgHsListPanel, SgHsSummary } from '../src/features/regulations/sg_hs_candidates.tsx';
import { HsCandidatePanel } from '../src/features/regulations/hs_comparison_panel.tsx';

const source = { source_name: '시험 자료', source_url: 'https://example.invalid/sg-hs', file_name: 'virtual_hs.xls', checked_on: '2026-12-01' };
const long = 'Other food preparations of flour, groats, meal, starch or malt extract, not containing cocoa or containing less than 40 % by weight of cocoa calculated on a totally defatted basis, not elsewhere specified or included';
export const virtual_rows = Array.from({ length: 10 }, (_, i) => ({
  code: `190190${String(i * 7 + 11).padStart(2, '0')}`,
  description: i % 3 === 0 ? `${long} — variant ${i + 1} (virtual)` : `Virtual candidate ${i + 1} for testing`,
  unit: i % 2 ? 'KGM' : 'LTR',
}));
const ok = (candidates: typeof virtual_rows) => ({ status: 'ok' as const, hs6: '190190', candidates, ...source });
const ids = { ai: 'ai', toggle: 't', panel: 'p', title: 'pt' };
const noop = () => {};
const summary = (view: ReturnType<typeof sg_hs_view>, has_panel: boolean, open = false) =>
  renderToStaticMarkup(createElement(SgHsSummary, { view, retry: noop, has_panel, active_view: open ? 'all' : null, ai_status: 'disabled', toggle: noop, ids }));
const panel = (view: ReturnType<typeof sg_hs_view>, open: boolean) => view.kind !== 'list' ? '' :
  renderToStaticMarkup(createElement(HsCandidatePanel, { catalog: { country: 'sg', view }, active_view: open ? 'all' : null, close: noop, ids,
    comparison: { result: null, loading: false, error: '', async compare() {}, remaining_open: false, set_remaining_open() {} } }));
const decode = (html: string) => html.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

test('후보 10개: 요약 칸에는 표가 없고 두 버튼만, 패널 제목에 실제 개수', () => {
  const view = sg_hs_view('190190', ok(virtual_rows));
  const key = sg_hs_list_key('sg', 'P-1', view);
  assert.equal(key, 'sg:P-1:190190');
  const closed = summary(view, true, false);
  assert.match(closed, /후보 10개/);
  assert.match(closed, /전체 후보 보기/);
  assert.match(closed, /✨<\/span> AI 후보 추천/);
  assert.equal(closed.match(/aria-expanded="false" aria-controls="p"/g)?.length, 2);
  assert.match(closed, /disabled="" data-hs-view="ai"/, '로그인 전 추천 불가');
  assert.match(closed, /href="https:\/\/example.invalid\/sg-hs"/, '요약 칸에 출처 링크');
  assert.doesNotMatch(closed, /<table|<ol/, '요약 칸에 후보 표·목록 없음');
  const opened = summary(view, true, true);
  assert.match(opened, /aria-expanded="true" aria-controls="p" data-hs-view="all"/);
  assert.match(opened, /aria-expanded="false" aria-controls="p" disabled="" data-hs-view="ai"/);
  // 펼치기 전후 요약 칸의 요소 구성이 같다(글자만 바뀜) → 오른쪽 칸 높이·카드 안 버튼 위치가 바뀌지 않는다.
  const shape = (html: string) => html.replace(/>[^<]*</g, '><').replace(/aria-expanded="(true|false)"/, '');
  assert.equal(shape(closed), shape(opened));

  const hidden = panel(view, false);
  assert.match(hidden, /<section id="p"[^>]*hidden=""/, '접혀 있어도 aria-controls 대상은 문서에 있고 숨김');
  assert.doesNotMatch(hidden, /<table/);
  const shown = panel(view, true);
  assert.match(shown, /싱가포르 HS 8자리 후보 <!-- -->10<!-- -->개|싱가포르 HS 8자리 후보 10개/);
  assert.match(shown, /data-sg-hs-close/);
  assert.doesNotMatch(shown, /data-hs-view/, '패널 안에 보기 전환 버튼을 중복하지 않는다');
  assert.doesNotMatch(shown, /<select|data-hs-page-size|HS 후보 표시 개수/);
  assert.equal(shown.split('data-sg-hs-row=').length - 1, 10);
  assert.doesNotMatch(shown, /data-hs-next|data-hs-prev/);
  assert.match(shown, /<th scope="col">HS 코드<\/th><th scope="col">영문 원문<\/th><th scope="col">단위<\/th>/, '번역이 없는 목록은 3열 머리 줄');
  assert.match(shown, /data-sg-hs-columns="3"/);
  assert.doesNotMatch(shown, /한국어 번역|data-sg-hs-ko/, '번역 열·안내 없음');
});

test('패널 표는 조회 결과의 수·순서·코드·품명(긴 품명 전체)·단위·출처를 그대로 보인다', () => {
  const view = sg_hs_view('190190', ok(virtual_rows));
  const html = decode(renderToStaticMarkup(createElement(SgHsListPanel, { view })));
  const rows = [...html.matchAll(/<tr data-sg-hs-row="(\d{8})"><th[^>]*>([^<]+)<\/th><td[^>]*><span lang="en"[^>]*>([^<]+)<\/span><\/td><td[^>]*><span[^>]*>단위 <\/span>([^<]+)<\/td><\/tr>/g)];
  assert.equal(rows.length, 10, '후보 10행');
  rows.forEach((row, i) => {
    const want = virtual_rows[i];
    assert.equal(row[1], want.code, `${i + 1}행 코드·순서`);
    assert.equal(row[2], `${want.code.slice(0, 4)}.${want.code.slice(4, 6)}.${want.code.slice(6, 8)}`);
    assert.equal(row[3], want.description, `${i + 1}행 품명 전체(자르지 않음)`);
    assert.equal(row[4], want.unit);
  });
  assert.match(html, /파일 virtual_hs.xls/);
  assert.match(html, /<time dateTime="2026-12-01">2026-12-01<\/time>/);
});

test('제품·국가·HS 전환과 단계 이동: 열린 목록이 따라오지 않는다', () => {
  const view = sg_hs_view('190190', ok(virtual_rows));
  const a = sg_hs_list_key('sg', 'A-001', view);
  const b = sg_hs_list_key('sg', 'B-002', view);
  const opened: SgHsListState = { key: a, open: true };
  assert.equal(sg_hs_list_open(opened, a, true), true, 'A에서 펼침');
  assert.notEqual(a, b, '같은 HS라도 제품이 다르면 다른 열쇠');
  assert.equal(sg_hs_list_open(opened, b, true), false, 'B로 바꾸면 접힘');
  assert.equal(sg_hs_list_open(opened, a, false), false, 'A가 화면에서 빠지거나 ①을 떠나면 접힘');
  assert.equal(sg_hs_list_key('fr', 'A-001', view), null, '프랑스에는 패널 없음(CN 흐름 그대로)');
  assert.equal(sg_hs_list_open(opened, sg_hs_list_key('fr', 'A-001', view), true), false);
  const other = sg_hs_view('190590', { ...ok(virtual_rows), hs6: '190590' });
  assert.equal(sg_hs_list_open(opened, sg_hs_list_key('sg', 'A-001', other), true), false, 'HS가 바뀌면 접힘');
  // 화면은 접힌 뒤 지금 열쇠로 {open:false}를 기록하므로, 같은 제품으로 돌아와도 접힌 채 시작한다.
  assert.equal(sg_hs_list_open({ key: a, open: false }, a, true), false, 'A로 돌아와도 접힌 채');
});

test('HS 미등록·조회 중·실패·자료 없음·후보 0개: 패널·토글을 만들지 않는다', () => {
  const cases = [
    ['HS 미등록', sg_hs_view(null, 'loading')],
    ['조회 중', sg_hs_view('190190', 'loading')],
    ['요청 실패', sg_hs_view('190190', 'request_failed')],
    ['자료 없음', sg_hs_view('190190', { status: 'unavailable', reason: 'file_missing' })],
    ['후보 0개', sg_hs_view('190190', ok([]))],
  ] as const;
  for (const [label, view] of cases) {
    const key = sg_hs_list_key('sg', 'P-1', view);
    assert.equal(key, null, `${label}: 패널 열쇠 없음`);
    assert.equal(sg_hs_list_open({ key: 'sg:P-1:190190', open: true }, key, true), false, `${label}: 이전 열림 상태가 남지 않음`);
    const html = summary(view, key !== null);
    assert.doesNotMatch(html, /전체 후보 보기|AI 후보 추천|aria-controls/, `${label}: 토글 없음`);
  }
  const empty = sg_hs_view('190190', ok([]));
  assert.equal(panel(empty, true), '', '후보 0개 패널은 그리지 않음');
  assert.match(summary(empty, false), /후보 0개/);
  assert.match(summary(empty, false), /href="https:\/\/example.invalid\/sg-hs"/, '0개도 출처는 요약 칸에');
});

test('후보 1개: 요약 칸에서도 보이고 패널에서 페이지 이동 없이 비교 가능', () => {
  const view = sg_hs_view('190190', ok(virtual_rows.slice(0, 1)));
  assert.equal(sg_hs_list_key('sg', 'P-1', view), 'sg:P-1:190190');
  const html = decode(summary(view, true));
  assert.match(html, /1901\.90\.11/);
  assert.ok(html.includes(virtual_rows[0].description));
  assert.match(html, /전체 후보 보기/);
  assert.doesNotMatch(panel(view, true), /data-hs-next|data-hs-prev/);
});

// 펼친 뒤 초점(2026-12-08 보완): 화면 객체를 흉내 내 reveal_hs_list_title만 시험한다. 실제 Enter·Tab 입력은
// tests/regulations_sg_hs_focus_browser_test.mts(격리 브라우저)에서 본다.
function fake_screen(title_top: number) {
  const calls: string[] = [];
  const title = { getBoundingClientRect: () => ({ top: title_top, bottom: title_top + 24 }),
    focus: (opt: FocusOptions) => calls.push(`focus:${opt?.preventScroll === true}`) };
  const bar = { getBoundingClientRect: () => ({ top: 0, bottom: 60 }) };
  const g = globalThis as Record<string, unknown>;
  const saved = { document: g.document, window: g.window };
  g.document = { getElementById: (id: string) => (id === 'sg_hs_list_title' ? title : id === 'review_step_bar' ? bar : null) };
  g.window = { innerHeight: 900, matchMedia: () => ({ matches: false }), scrollBy: (opt: ScrollToOptions) => calls.push(`scroll:${opt.top}`) };
  return { calls, restore: () => { g.document = saved.document; g.window = saved.window; } };
}

test('패널 제목이 화면 밖이면 스크롤하고 제목에 초점(preventScroll), 이미 보이면 화면·초점을 그대로 둔다', async () => {
  const { reveal_hs_list_title } = await import('../src/features/regulations/regulation_review.tsx');
  const below = fake_screen(1000);
  try {
    assert.equal(reveal_hs_list_title(), true);
    assert.deepEqual(below.calls, ['scroll:932', 'focus:true'], '스크롤 한 번 → preventScroll 초점');
  } finally { below.restore(); }
  const visible = fake_screen(400);
  try {
    assert.equal(reveal_hs_list_title(), false);
    assert.deepEqual(visible.calls, [], '보이면 스크롤·초점 없음');
  } finally { visible.restore(); }
  const hidden_under_bar = fake_screen(30);
  try {
    assert.equal(reveal_hs_list_title(), true, '탭 줄에 가린 제목도 화면 밖');
    assert.deepEqual(hidden_under_bar.calls, ['scroll:-38', 'focus:true']);
  } finally { hidden_under_bar.restore(); }
});
