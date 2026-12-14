// ① 싱가포르 HS 후보 패널의 키보드 초점 — 격리 브라우저 회귀 시험(2026-12-08)
//   1. 패널 제목이 화면 밖(1280×900): 펼치기 버튼 Enter → 제목에 초점 → Tab 한 번 → 패널 ‘닫기’ → Enter → 패널 접힘·펼치기 버튼에 초점
//   2. 제목이 처음부터 보임(1280×1100): Enter로 펼쳐도 스크롤 위치·펼치기 버튼 초점 유지
//   3. ② ‘관련 서류와 판정 근거 펼치기’는 이번 변경과 무관: 스크롤돼도 초점은 펼치기 버튼에 남는다
// 시험은 제목·‘닫기’에 직접 초점을 주지 않는다. 각 키를 누른 직후 document.activeElement를 읽는다.
// 시작 전 펼치기 버튼에만 한 번 초점을 둔다(키보드 사용자가 그 버튼에 와 있는 상태).
// 필요: 실행 중인 화면 주소(REG_BROWSER_URL, 예: http://localhost:3917)와 Chrome. 화면의 싱가포르 첫 검토 제품에 확인된 HS가 있고
// 가상 HS 후보가 2개 이상이어야 한다(원본 환경 파일·실제 HS 자료 없이 가상 자료로 띄운 격리 사본 기준). 없으면 건너뛴다.
// REG_BROWSER_URL=http://localhost:3917 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_hs_focus_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { chrome_path, launch_browser, sleep } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const url = `${base}/regulations?country=sg`;
// 키를 누른 직후 React가 렌더·effect를 마칠 만큼만 기다린다(초점을 직접 옮기지 않는다).
const after_key = () => sleep(120);
const active = `(() => { const el = document.activeElement; return { id: el?.id ?? '', close: el?.hasAttribute('data-sg-hs-close') ?? false, text: (el?.textContent ?? '').trim().slice(0, 30) }; })()`;

async function ready(browser: Awaited<ReturnType<typeof launch_browser>>, width: number, height: number) {
  await browser.viewport(width, height);
  await browser.open(url);
  await browser.until(`document.getElementById('sg_hs_list_toggle')`);
  await sleep(500);
  await browser.evaluate(`scrollTo(0, 0); document.getElementById('sg_hs_list_toggle').focus({ preventScroll: true }); return 1;`);
}

test('1. 제목이 화면 밖: Enter → 제목 → Tab → 닫기 → Enter → 펼치기 버튼', { skip }, async () => {
  const browser = await launch_browser(9341);
  try {
    await ready(browser, 1280, 900);
    const before = await browser.evaluate<{ scroll: number; card_bottom: number; vh: number }>(`
      const card = document.getElementById('review_hs_next').closest('[class*="card"]');
      return { scroll: scrollY, card_bottom: card.getBoundingClientRect().bottom, vh: innerHeight };`);
    assert.ok(before.card_bottom > before.vh - 40, `전제: 패널 제목이 첫 화면 밖(카드 끝 ${before.card_bottom}, 화면 ${before.vh})`);

    await browser.press('Enter');
    await after_key();
    const on_title = await browser.evaluate<{ id: string }>(`return ${active};`);
    assert.equal(on_title.id, 'sg_hs_list_title', 'Enter 직후 초점이 패널 제목');
    assert.equal(await browser.evaluate(`return document.getElementById('sg_hs_list_toggle').getAttribute('aria-expanded');`), 'true');
    await sleep(700);
    const scrolled = await browser.evaluate<{ scroll: number; title_top: number; title_bottom: number; bar: number; vh: number }>(`
      const rect = document.getElementById('sg_hs_list_title').getBoundingClientRect();
      return { scroll: scrollY, title_top: rect.top, title_bottom: rect.bottom, vh: innerHeight,
        bar: document.getElementById('review_step_bar')?.getBoundingClientRect().bottom ?? 0 };`);
    assert.ok(scrolled.scroll > before.scroll, '기존 자동 스크롤 실행');
    // 페이지 끝에 닿으면 탭 줄 바로 아래까지는 못 가므로, 탭 줄 아래 화면 안에 제목 전체가 보이는지만 본다.
    assert.ok(scrolled.title_top >= scrolled.bar && scrolled.title_bottom <= scrolled.vh,
      `제목이 화면 안(제목 ${scrolled.title_top}~${scrolled.title_bottom}, 탭 줄 ${scrolled.bar}, 화면 ${scrolled.vh})`);

    await browser.press('Tab');
    await after_key();
    const on_close = await browser.evaluate<{ close: boolean; text: string }>(`return ${active};`);
    assert.equal(on_close.close, true, `Tab 한 번 뒤 초점이 패널 ‘닫기’(지금: ${on_close.text})`);

    await browser.press('Enter');
    await after_key();
    const back = await browser.evaluate<{ id: string }>(`return ${active};`);
    assert.equal(back.id, 'sg_hs_list_toggle', '닫기 Enter 직후 초점이 펼치기 버튼');
    assert.equal(await browser.evaluate(`return document.getElementById('sg_hs_list').hidden;`), true, '패널 접힘');
    assert.equal(await browser.evaluate(`return document.getElementById('sg_hs_list_toggle').getAttribute('aria-expanded');`), 'false');
  } finally { browser.close(); }
});

test('2. 제목이 처음부터 보임: Enter로 펼쳐도 스크롤·펼치기 버튼 초점 유지', { skip }, async () => {
  const browser = await launch_browser(9342);
  try {
    await ready(browser, 1280, 1100);
    await browser.press('Enter');
    await after_key();
    const right_after = await browser.evaluate<{ id: string }>(`return ${active};`);
    assert.equal(right_after.id, 'sg_hs_list_toggle', 'Enter 직후 초점이 펼치기 버튼에 남음');
    await sleep(700);
    const state = await browser.evaluate<{ scroll: number; open: boolean; title_top: number; vh: number; focus: string }>(`
      const title = document.getElementById('sg_hs_list_title');
      return { scroll: scrollY, open: !document.getElementById('sg_hs_list').hidden, title_top: title.getBoundingClientRect().top, vh: innerHeight,
        focus: document.activeElement?.id ?? '' };`);
    assert.equal(state.open, true, '패널 열림');
    assert.ok(state.title_top < state.vh, '전제: 제목이 화면 안');
    assert.equal(state.scroll, 0, '스크롤 위치 그대로');
    assert.equal(state.focus, 'sg_hs_list_toggle', '초점 그대로');
  } finally { browser.close(); }
});

test('3. ② 근거 패널: 스크롤돼도 초점은 펼치기 버튼에 남는다(이번 변경 범위 밖)', { skip }, async () => {
  const browser = await launch_browser(9343);
  try {
    await ready(browser, 1280, 500);
    await browser.evaluate(`document.getElementById('review_hs_next').click(); return 1;`);
    await browser.until(`document.getElementById('review_evidence_toggle')`);
    await sleep(500);
    await browser.evaluate(`scrollTo(0, 0); document.getElementById('review_evidence_toggle').focus({ preventScroll: true }); return 1;`);
    const before = await browser.evaluate<number>(`return scrollY;`);
    await browser.press('Enter');
    await after_key();
    const focus = await browser.evaluate<{ id: string }>(`return ${active};`);
    assert.equal(focus.id, 'review_evidence_toggle', '② 펼치기 버튼에 초점 유지');
    await sleep(700);
    const after = await browser.evaluate<{ scroll: number; open: boolean }>(`return { scroll: scrollY, open: !document.getElementById('review_evidence').hidden };`);
    assert.equal(after.open, true);
    assert.ok(after.scroll > before, '전제: 500px 높이에서 근거 패널 제목이 화면 밖이라 스크롤됨');
  } finally { browser.close(); }
});
