// 이력 PDF 출력 보완(2026-12-09 2차) — 격리 브라우저 시험.
//   1. (2026-12-09 3차) ‘PDF 출력’ 한 번 = 체크리스트 인쇄 바로. 실제 Enter 키, 빠른 두 번 클릭 각각 메뉴 없이 인쇄 틀 1개·print() 1회,
//      같은 상세·필터 그대로·‘PDF 출력’ 버튼에 초점·가짜 DB와 요청 기록 변화 0. 이어서 실제 Esc → 상세 창 닫힘(메뉴용 Esc 시험은 메뉴와 함께 정리).
//   2. 인쇄 실패 → 안내·초점 복귀, 같은 이력에서 재시도.
//   (4차부터 PDF 내용 = 화면 체크리스트 그대로는 regulations_history_print_screen_browser_test.mts에서 본다)
// 이력은 가상 스냅샷을 격리 화면의 localStorage 가짜 Supabase(eyum_fake_db)에 넣어 만든다. 실제 팀 DB·Storage·기업 원본 없음.
// REG_BROWSER_URL=http://localhost:3931 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_keys_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';
import { history_print_frame_id } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { fr_both_snapshot, fr_mixed_snapshot, sg_source_snapshot, strip_source_details } from './history_print_fixtures.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
type Browser = Awaited<ReturnType<typeof launch_browser>>;

const A = { section: '한국 행의 달걀 열', note: '표의 열 정렬은 원본 PDF에서 사람이 대조해야 한다.' };
const long_note = 'B 저장 당시 주의사항 · ' + Array.from({ length: 9 }, (_, i) =>
  `${i + 1}) PDF 글자 추출로 읽은 열 순서(Shell 비방사·Shell 방사·Shell 살균·Processed·Salted/Preserved)를 원본 PDF 표와 사람이 한 칸씩 대조하고, 새 판이 나오면 한국 행 표시가 바뀌었는지 다시 본다.`).join(' ') + ' 끝까지 출력됨.';
const B = { section: 'B 저장 당시 · 41행 SOUTH KOREA의 Processed 열', note: long_note };
const records: { id: string; title: string; snapshot: ReviewSnapshot }[] = [
  { id: 'rec-fr-mixed', title: '이력 FR · 봉지별 판정 다름', snapshot: fr_mixed_snapshot() },
  { id: 'rec-fr-both', title: '이력 FR · 두 봉지 필수', snapshot: fr_both_snapshot() },
  { id: 'rec-sg-a', title: '이력 SG A · 출처 문구', snapshot: sg_source_snapshot(A) },
  { id: 'rec-sg-b', title: '이력 SG B · 긴 주의사항', snapshot: sg_source_snapshot(B) },
  { id: 'rec-sg-old', title: '이력 SG 예전 · 출처 필드 없음', snapshot: strip_source_details(sg_source_snapshot(A)) },
];

const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const detail = () => document.querySelector('[data-history-detail]');
  const print_button = () => document.querySelector('[data-history-print]');
  const filter_now = () => [...(detail()?.querySelectorAll('[aria-label="적용 상태 필터"] button') ?? [])].find((x) => x.getAttribute('aria-pressed') === 'true')?.innerText ?? '';
  const stored = () => JSON.stringify(['eyum_fake_db', 'eyum_fake_result_requests', 'eyum_fake_uploads'].map((k) => localStorage.getItem(k)));
`;
async function seed(b: Browser) {
  const now = Date.now();
  const rows = records.map((item, index) => ({
    owner_id: 'demo-a', id: item.id, request_id: item.id, product_code: item.snapshot.product.code, product_name: item.snapshot.product.name,
    country_code: item.snapshot.country.code.toUpperCase(), pending_count: item.snapshot.pending_count,
    saved_at: new Date(now - index * 60000).toISOString(), snapshot: item.snapshot, snapshot_version: 1, title: item.title,
  }));
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await b.evaluate(`localStorage.clear(); localStorage.setItem('eyum_fake_db', ${JSON.stringify(JSON.stringify({ regulation_review_drafts: [], regulation_review_results: rows, regulation_evidence_files: [] }))}); return 1;`);
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  // 계정 복원이 끝나 ready 계정으로 다시 그려진 ‘내 검토 이력’ 버튼을 누른다(복원 전 버튼은 계정이 바뀌며 새로 만들어져 열린 창이 사라진다).
  await b.until(`(() => { const x = document.querySelector('[data-history-open][data-account-mode="ready"]'); return x && Object.keys(x).some((k) => k.startsWith('__reactProps$')); })()`, 90000);
}
async function open_item(b: Browser, title: string) {
  await b.evaluate(`${H} if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click();
    if (detail()) document.querySelector('[data-history-back]').click();
    const item = await until(() => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === ${JSON.stringify(title)}));
    item.querySelector('[data-history-item-open]').click(); await until(() => print_button()); return 1;`);
}
// 인쇄 틀 생성과 print() 호출을 센다(헤드리스에는 인쇄 창이 없다).
async function watch_print(b: Browser, fail_first = false) {
  await b.evaluate(`window.__frames = 0; window.__printed = 0; window.__print_docs = [];
    window.__mo?.disconnect();
    window.__mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.id === ${JSON.stringify(history_print_frame_id)}) {
      window.__frames += 1; window.__print_docs.push(n.srcdoc); n.contentWindow.print = () => {
        window.__printed += 1;
        if (${fail_first} && window.__printed === 1) throw new Error('가상 인쇄 오류');
      };
    } });
    window.__mo.observe(document.body, { subtree: true, childList: true }); return 1;`);
}
type State = { dialog_open: boolean; detail: string | null; menu: boolean; expanded: boolean; focus_on_button: boolean; filter: string; frames: number; printed: number; stored: string };
const state = (b: Browser) => b.evaluate<State>(`${H} return { dialog_open: !!document.querySelector('dialog[open]'), detail: detail()?.dataset.historyDetail ?? null,
  menu: !!document.querySelector('[data-history-print-menu],[data-history-print-kind]'), expanded: !!print_button()?.hasAttribute('aria-expanded'),
  focus_on_button: !!print_button() && document.activeElement === print_button(), filter: filter_now(),
  frames: window.__frames, printed: window.__printed, stored: stored() };`);

test('‘PDF 출력’ 한 번: 키보드 Enter·빠른 두 번 클릭 모두 메뉴 없이 인쇄 1회, 같은 상세·필터·초점 유지, 이어서 Esc로 상세 창 닫힘', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9601);
  try {
    await b.viewport(1280, 900);
    await seed(b);
    for (const how of ['Enter', 'double_click'] as const) {
      await open_item(b, records[0].title);
      // 필터 ‘판정 대기’를 고른 상태에서 시작
      await b.evaluate(`${H} [...detail().querySelectorAll('[aria-label="적용 상태 필터"] button')].find((x) => x.innerText.startsWith('판정 대기')).click();
        await until(() => filter_now().startsWith('판정 대기')); print_button().focus(); return 1;`);
      await watch_print(b);
      const before = await state(b);
      assert.ok(before.focus_on_button && !before.menu && !before.expanded, `${how}: 시작 상태`);
      if (how === 'Enter') await b.press('Enter');
      // 사람이 빠르게 두 번 누른 경우: 같은 작업(이벤트 루프 한 번) 안의 클릭 두 번
      else await b.evaluate(`${H} print_button().click(); print_button().click(); return 1;`);
      await b.until(`window.__printed >= 1 && !document.getElementById(${JSON.stringify(history_print_frame_id)})`, 10000);
      await b.evaluate(`await new Promise((d) => setTimeout(d, 400)); return 1;`);
      const after = await state(b);
      assert.equal(after.printed, 1, `${how}: print() 1회`);
      assert.equal(after.frames, 1, `${how}: 인쇄 틀 1개`);
      assert.equal(after.menu, false, `${how}: 출력 종류 메뉴 없음`);
      assert.equal(after.dialog_open, true, `${how}: 상세 창 유지`);
      assert.equal(after.detail, before.detail, `${how}: 같은 이력 상세`);
      assert.ok(after.filter.startsWith('판정 대기'), `${how}: 필터 유지(${after.filter})`);
      assert.equal(after.focus_on_button, true, `${how}: ‘PDF 출력’ 버튼으로 초점`);
      assert.equal(after.stored, before.stored, `${how}: 가짜 DB·결과 저장 요청·올리기 기록 변화 0`);
      // 상세에서 Esc: 기존처럼 창을 닫는다
      await b.press('Escape');
      await b.until(`!document.querySelector('dialog[open]')`, 5000);
      const closed = await state(b);
      assert.equal(closed.dialog_open, false, `${how}: Esc로 창 닫힘`);
      assert.equal(closed.printed, 1, `${how}: 닫을 때 인쇄 추가 없음`);
      assert.equal(closed.stored, before.stored, `${how}: 닫은 뒤에도 저장 요청 0`);
      // dialog close 이벤트(비동기)에서 창을 연 버튼으로 초점이 돌아간다
      await b.until(`document.activeElement === document.querySelector('[data-history-open]')`, 5000);
    }
  } finally { b.close(); }
});

test('인쇄 실패 후 제목·초점 복귀, 같은 이력에서 재시도 1회와 저장 요청 0건', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9639);
  try {
    await seed(b);
    await open_item(b, records[0].title);
    await watch_print(b, true);
    const before = await state(b);
    const title = await b.evaluate<string>('return document.title;');
    const no_frame = `!document.getElementById(${JSON.stringify(history_print_frame_id)})`;
    const alert = 'document.querySelector("[data-history-detail] [role=alert]")';

    await b.evaluate(`${H} print_button().click(); return true;`);
    await b.until(`window.__printed === 1 && ${no_frame} && ${alert}?.textContent.includes('다시 눌러')`, 10000);
    const failed = await state(b);
    assert.equal(failed.frames, 1);
    assert.equal(failed.focus_on_button, true);
    assert.equal(failed.detail, before.detail);
    assert.equal(failed.stored, before.stored);
    assert.equal(await b.evaluate('return document.title;'), title);

    await b.evaluate(`${H} print_button().click(); print_button().click(); return true;`);
    await b.until(`window.__printed === 2 && ${no_frame} && !${alert}`, 10000);
    const retried = await state(b);
    assert.equal(retried.frames, 2);
    assert.equal(retried.printed, 2);
    assert.equal(retried.focus_on_button, true);
    assert.equal(retried.detail, before.detail);
    assert.equal(retried.filter, before.filter);
    assert.equal(retried.stored, before.stored);
    assert.equal(await b.evaluate('return document.title;'), title);
  } finally { b.close(); }
});
