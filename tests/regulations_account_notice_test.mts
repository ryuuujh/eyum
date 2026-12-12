// 계정 연결 미설정 안내 위치와 상단 저장 안내 줄의 회귀 시험(2026-12-07, 2026-12-10 배치 정리).
//   - 미설정(unconfigured): 상단 저장 안내 줄을 그리지 않고, ① 카드 맨 아래에 안내를 한 번만 보인다.
//   - 상단에 남는 안내(조치 필요): 임시 저장 실패와 ‘다시 시도’(실제 자동 저장 대기열 draft_saver.ts로 실패→재시도 성공),
//     재확인할 답(제품 정보 변경·동명 구성품), 초안 불러오기 건너뜀, 로그인 전(signed_out)의 로그인 링크.
//   - 상단 줄에서 뺀 안내: 임시 저장 중·저장됨·첫 입력 전 자동 저장 안내·이어서 검토(save_status → 단계 제목 줄 또는 카드 맨 아래).
// 예시 제품 ‘테스트 떡볶이’(제품 관리 예시 데이터, DB 연결 없음)와 가상 저장 함수만 쓴다. 외부 호출 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_account_notice_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'PRODUCT_WRITE_SERVICE_KEY']) delete process.env[name];
const { get_shared_product } = await import('../src/features/products/share.ts');
const { read_product } = await import('../src/features/regulations/screening.ts');
const { sg_pick_store } = await import('../src/features/regulations/sg_pick_store.ts');
const { sg_hs_view } = await import('../src/features/regulations/sg_hs_view.ts');
const { create_draft_saver } = await import('../src/features/regulations/draft_saver.ts');
const { account_notice } = await import('../src/features/regulations/use_review_account.ts');
const { RegulationReview, SaveBar, save_status, default_place, save_texts, format_time } = await import('../src/features/regulations/regulation_review.tsx');

const sg = { code: 'sg', name: '싱가포르' } as const;
const product = read_product((await get_shared_product('demo-tteokbokki', { for: '규제', external: true })) as any);
const unconfigured_text = account_notice.unconfigured;
const count = (html: string, text: string) => html.split(text).length - 1;

function review_html(account: any) {
  return renderToStaticMarkup(createElement(RegulationReview, {
    country: sg as any, product, active: true, reload_detail: () => {}, sg_view: sg_hs_view(null, 'loading'), retry_hs: () => {},
    picks: sg_pick_store(() => new Promise(() => {})), account, entry: null, register: () => () => {}, report: () => {}, user_step: () => {}, user_edit: () => {},
  }));
}

// 요소 트리를 펼쳐(함수 컴포넌트는 직접 호출) 조건에 맞는 요소를 찾는다. SaveBar·SaveLine에는 훅이 없다.
function find(node: ReactNode, match: (element: ReactElement<any>) => boolean): ReactElement<any>[] {
  const found: ReactElement<any>[] = [];
  const walk = (item: ReactNode) => {
    if (Array.isArray(item)) { item.forEach(walk); return; }
    if (!isValidElement(item)) return;
    const element = item as ReactElement<any>;
    if (typeof element.type === 'function') { walk((element.type as any)(element.props)); return; }
    if (match(element)) found.push(element);
    walk(element.props.children);
  };
  walk(node);
  return found;
}

const ready = (saver: any) => ({ mode: 'ready', key: 'k', user_id: 'user-a', store: {} as any, saver });
const loaded = (recheck?: any) => ({ status: 'ready', resumed: {}, recheck: recheck ? { sg: recheck } : {} }) as any;
const bar = (props: any) => createElement(SaveBar, { country: sg as any, retry: () => {}, state: { status: 'idle' }, ...props });

test('미설정: 상단 저장 상태 줄 없음, ① HS 카드 맨 아래에 안내 한 번', () => {
  const html = review_html({ mode: 'unconfigured', key: 'none' });
  assert.equal(count(html, unconfigured_text), 1, '안내 한 번');
  assert.ok(!html.includes('id="review_save_line"'), '상단 저장 상태 줄 없음');
  // 안내는 ① 단계 카드 안, 제품 관리 정보(마지막 내용) 다음, 카드가 닫히기 직전
  const section = html.slice(html.indexOf('id="review_hs"'));
  assert.match(section, /제품 관리에서 원자료 보기<\/a><\/details><p class="account_note" data-account-notice="unconfigured">[^<]+<\/p><\/div><\/section>/);
  assert.ok(html.indexOf(unconfigured_text) > html.indexOf('id="review_hs"'), '본문 위가 아니라 단계 안');
  assert.equal(renderToStaticMarkup(bar({ account: { mode: 'unconfigured', key: 'none' }, load: { status: 'off' } })), '', '보일 내용이 없으면 줄 자체를 그리지 않음');
});

test('로그인 전(signed_out): 상단 줄에 로그인 안내·링크 유지, 카드 하단 미설정 안내 없음', () => {
  const html = review_html({ mode: 'signed_out', key: 'out' });
  const top = html.slice(0, html.indexOf('id="review_hs"'));
  assert.match(top, /id="review_save_line"/);
  assert.ok(top.includes(account_notice.signed_out));
  assert.match(top, /<a href="\/login_management\?country=sg">로그인<\/a>/);
  assert.equal(count(html, unconfigured_text), 0);
  assert.ok(!html.includes('data-account-notice="unconfigured"'));
});

test('다른 창이 먼저 저장하면 상단에 최신 초안 불러오기만 보이고 저장됨·다시 시도는 숨긴다', () => {
  const account = ready(create_draft_saver());
  const state = { status: 'conflict' } as const;
  const html = renderToStaticMarkup(bar({ account, load: loaded(), state }));
  assert.match(html, /role="alert" data-save-conflict/);
  assert.match(html, /다른 창에서 먼저 저장/);
  assert.equal(count(html, '최신 초안 불러오기'), 1);
  assert.doesNotMatch(html, /다시 시도|임시 저장됨/);
  assert.equal(save_status(account, loaded(), state, '2026-12-12T10:00:00Z').kind, null);
});

test('임시 저장 실패: 상단 줄에 실패 안내와 ‘다시 시도’, 누르면 같은 초안을 다시 보내 저장됨 → 상단 줄은 사라지고 저장됨은 제목 줄 상태', async () => {
  const saver = create_draft_saver<any>({ choice_delay: 0, text_delay: 0 });
  saver.start();
  const sent: any[] = [];
  let fail = true;
  const write = async (payload: any) => { sent.push(payload); if (fail) throw new Error('mock save failed'); return { updated_at: '2026-12-07T10:00:00Z' }; };
  saver.schedule('demo-tteokbokki:sg', write, { seq: 1 }, 'choice');
  for (let i = 0; i < 50 && saver.state('demo-tteokbokki:sg').status !== 'failed'; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(saver.state('demo-tteokbokki:sg').status, 'failed');
  const element = bar({ account: ready(saver), load: loaded(), state: saver.state('demo-tteokbokki:sg'), retry: () => saver.retry('demo-tteokbokki:sg') });
  const html = renderToStaticMarkup(element);
  assert.match(html, /^<div id="review_save_line"[^>]*data-save-state="failed"/);
  assert.match(html, /data-save-failed/);
  assert.ok(html.includes('임시 저장하지 못했어요'));
  // 실패 중에는 제목 줄·카드 아래에 저장 상태를 보이지 않는다(상단 실패 안내 하나)
  assert.equal(save_status(ready(saver), loaded(), saver.state('demo-tteokbokki:sg')).status, null);
  assert.equal(count(html, unconfigured_text), 0);
  const [button] = find(element, (e) => e.type === 'button' && /다시 시도/.test(String(e.props.children)));
  assert.ok(button, '다시 시도 버튼');
  fail = false;
  button.props.onClick();
  for (let i = 0; i < 50 && saver.state('demo-tteokbokki:sg').status !== 'saved'; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(saver.state('demo-tteokbokki:sg').status, 'saved');
  assert.deepEqual(sent, [{ seq: 1 }, { seq: 1 }], '같은 초안을 다시 보냄');
  const after = renderToStaticMarkup(bar({ account: ready(saver), load: loaded(), state: saver.state('demo-tteokbokki:sg') }));
  assert.equal(after, '', '조치할 안내가 없으면 상단 줄 없음(빈 줄 없음)');
  const shown = save_status(ready(saver), loaded(), saver.state('demo-tteokbokki:sg'));
  assert.equal(shown.kind, 'short');
  assert.match(renderToStaticMarkup(shown.status as any), /data-saved="true" data-save-status="saved">임시 저장됨 · /);
  saver.dispose();
});

test('복원 후 재확인과 저장 완료 동시: 상단에는 재확인, 단계에는 현재 저장 완료만 표시', () => {
  const recheck = { changed: 2, unmatched: 1 };
  const state = { status: 'saved', saved_at: '2026-12-07T10:00:00Z' } as any;
  const html = renderToStaticMarkup(bar({ account: ready(create_draft_saver()), load: loaded(recheck), recheck, resumed_at: '2026-12-07T09:00:00Z', state }));
  assert.match(html, /^<div id="review_save_line"[^>]*data-save-state="saved"/);
  assert.match(html, /data-recheck="changed">[^<]*다시 확인할 답 2개/);
  assert.match(html, /data-recheck="unmatched">[^<]*복원하지 않은 답 1개/);
  assert.ok(!html.includes('임시 저장됨') && !html.includes('이어서 검토'), '상단 줄에 저장 완료·이어서 검토 없음');
  assert.equal(count(html, unconfigured_text), 0);
  const shown = save_status(ready(create_draft_saver()), loaded(recheck), state, '2026-12-07T09:00:00Z');
  assert.equal(count(renderToStaticMarkup(shown.status), '임시 저장됨 · '), 1);
  assert.equal(shown.resumed, null);
  assert.deepEqual(default_place(shown.kind), { status: true, resumed: false, width: 0 });
  // 초안 불러오기를 건너뛴 경우(불러오기 실패 뒤 ‘저장하지 않고 검토’)의 안내는 상단에 남고, 저장 상태는 보이지 않는다.
  const skipped = renderToStaticMarkup(bar({ account: ready(create_draft_saver()), load: { status: 'skipped' } }));
  assert.match(skipped, /data-save-state="skipped"/);
  assert.ok(skipped.includes('진행 상태를 불러오지 못해'));
  assert.equal(save_status(ready(create_draft_saver()), { status: 'skipped' } as any, { status: 'idle' } as any).kind, null);
});

test('저장 상태 종류: 저장 중·저장됨은 같은 자리, 새 검토에는 자동 저장 안내, 로그인 전·미설정은 상태 없음', () => {
  const account = ready(create_draft_saver());
  const of = (state: any) => save_status(account, loaded(), state);
  assert.equal(of({ status: 'waiting' }).kind, 'short');
  assert.equal(of({ status: 'saving' }).kind, 'short');
  assert.equal(of({ status: 'saved', saved_at: '2026-12-07T10:00:00Z' }).kind, 'short');
  assert.equal(renderToStaticMarkup(of({ status: 'saving' }).status as any), '<span role="status" data-save-status="saving">임시 저장 중…</span>');
  assert.equal(of({ status: 'idle' }).kind, 'hint');
  assert.equal(renderToStaticMarkup(of({ status: 'idle' }).status as any), `<span role="status" data-save-status="hint">${save_texts.hint}</span>`);
  assert.equal(save_texts.hint, '진행 상황은 자동으로 임시 저장돼요.');
  assert.deepEqual(default_place('hint'), { status: false, resumed: false, width: 0 }, '긴 안내는 측정 전 기본이 카드 아래');
  for (const mode of ['signed_out', 'unconfigured', 'error']) assert.equal(save_status({ mode, key: mode } as any, { status: 'off' } as any, { status: 'idle' } as any).status, null, mode);
});

test('초안 복원 직후에는 저장 시각 하나만 보이고, 변경 후에는 현재 저장 상태가 대신 표시된다', () => {
  const account = ready(create_draft_saver());
  const at = '2026-12-10T08:21:00Z';
  const restored = save_status(account, loaded(), { status: 'idle' }, at);
  assert.equal(restored.status, null, '자동 저장 설명을 함께 표시하지 않는다');
  assert.equal(renderToStaticMarkup(restored.resumed).replace(/<[^>]+>/g, ''), `이어서 검토 · ${format_time(at)} 저장`);
  for (const status of ['waiting', 'saving'] as const) {
    const updating = save_status(account, loaded(), { status }, at);
    assert.equal(updating.resumed, null);
    assert.match(renderToStaticMarkup(updating.status), /임시 저장 중…/);
  }
});
