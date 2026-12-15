// 검토 결과 보관함(2026-12-10) 격리 브라우저 시험. 1280px(표)·390px(카드) 각각.
//   이력: 같은 날 저장한 A·B(싱가포르, 직접 붙인 제목), 프랑스 이력(제목 칸 이전 → 기본 제목), 지난주 싱가포르 이력, 다른 계정 이력 1건(보이면 안 됨).
//   1. 기본: 모든 국가·최신순, ‘전체 4건’, 열 순서 ‘이력 제목 | 제품 | 수출국 | 저장 일시 | 판정 대기 | 작업’(1280), 기본 제목 이력도 보임.
//   2. 검색(실제 글자 입력)·국가 필터 조합과 정렬 양방향, 건수, ‘검색 조건에 맞는 결과가 없어요’와 ‘조건 초기화’.
//   3. (2026-12-11) 목록 행의 작업은 ‘열기’ 하나. 싱가포르·오래된순으로 바꾼 뒤 누른 행의 ‘열기’ → 그 이력 상세,
//      상세의 ‘PDF 출력’ → 그 이력 제목의 인쇄 1회·저장 변화 없음, ‘목록으로’ → 같은 조건·순서.
//      다른 행(가운데)을 열어 상세의 ‘이력 삭제’ → 그 이력 제목의 확인 → 취소·Esc는 같은 상세 → 삭제하면 같은 조건의 목록으로 돌아가 그 이력만 빠지고 건수가 준다.
//   4. 1280: 작업 칸 폭 = ‘열기’ 폭, 표 머리와 열이 맞음. 390: 카드에 ‘열기’ 하나(44px 이상), 가로 스크롤 없음, 실제 마우스로 누름.
// 이력은 가상 스냅샷을 격리 화면의 localStorage 가짜 Supabase(eyum_fake_db)에 넣어 만든다. 실제 팀 DB·Storage·기업 원본 없음.
// REG_BROWSER_URL=http://localhost:3967 REG_BOX_OUT=<캡처 폴더> node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_box_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chrome_path, launch_browser } from './browser_cdp.mts';
import { history_print_frame_id } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { fr_mixed_snapshot, sg_source_snapshot } from './history_print_fixtures.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const out = process.env.REG_BOX_OUT ?? path.join(tmpdir(), 'eyum_history_box');
const open_border = 'rgb(220, 222, 220)';
type Browser = Awaited<ReturnType<typeof launch_browser>>;

const named = (snapshot: ReviewSnapshot, name: string): ReviewSnapshot => ({ ...snapshot, product: { ...snapshot.product, name } });
const A = { id: 'box-a', title: '같은 날 A 검토', product: '유자차', saved_at: '2026-12-10T01:00:00.000Z', snapshot: sg_source_snapshot({}) };
const B = { id: 'box-b', title: '같은 날 B 검토', product: '김치 볶음밥', saved_at: '2026-12-10T05:00:00.000Z', snapshot: sg_source_snapshot({}) };
const F = { id: 'box-fr', title: null, product: '김치 볶음밥', saved_at: '2026-12-09T03:00:00.000Z', snapshot: fr_mixed_snapshot() };
const O = { id: 'box-old', title: '지난주 싱가포르 검토', product: '유자 드레싱', saved_at: '2026-12-03T03:00:00.000Z', snapshot: sg_source_snapshot({}) };
const F_title = '김치 볶음밥 · 프랑스 · 2026-12-09';
const mine = [A, B, F, O];

const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const box = () => document.querySelector('dialog[open] [data-history-box]');
  const detail = () => document.querySelector('[data-history-detail]');
  const titles = () => [...document.querySelectorAll('[data-history-item-title]')].map((x) => x.innerText);
  const row = (title) => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === title);
  const fake = () => JSON.parse(localStorage.getItem('eyum_fake_db') ?? '{}');
  const control = (name) => document.querySelector('[data-history-' + name + ']');
  const set_value = (el, value) => { const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
  const view = () => ({ titles: titles(), count: control('count')?.innerText ?? '', empty: document.querySelector('[data-history-empty]')?.getAttribute('data-history-empty') ?? '',
    empty_text: document.querySelector('[data-history-empty]')?.innerText ?? '', query: control('search')?.value, country: control('country')?.value, sort: control('sort')?.value });
`;
type Row = { buttons: string[]; icons: number; inside: boolean; height: number; cell_w: number; open_w: number; hit: boolean; look: string };
type View = { titles: string[]; count: string; empty: string; empty_text: string; query: string; country: string; sort: string };

type Seed = { id: string; title: string | null; product: string; saved_at: string; snapshot: ReviewSnapshot };
async function seed(b: Browser, list: Seed[] = mine) {
  const rows = list.map((item) => ({
    owner_id: 'demo-a', id: item.id, request_id: item.id, archive_version: crypto.randomUUID(),
    product_code: item.snapshot.product.code, product_name: item.product,
    country_code: item.snapshot.country.code.toUpperCase(), pending_count: item.snapshot.pending_count,
    saved_at: item.saved_at, snapshot: named(item.snapshot, item.product), snapshot_version: 1, title: item.title,
  }));
  rows.push({ ...rows[0], owner_id: 'demo-b', id: 'box-other', request_id: 'box-other', title: '다른 계정 이력', saved_at: '2026-12-10T07:00:00.000Z' });
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await b.evaluate(`localStorage.clear(); localStorage.setItem('eyum_fake_db', ${JSON.stringify(JSON.stringify({ regulation_review_drafts: [], regulation_review_results: rows, regulation_evidence_files: [] }))}); return 1;`);
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await b.until(`(() => { const x = document.querySelector('[data-history-open][data-account-mode="ready"]'); return x && Object.keys(x).some((k) => k.startsWith('__reactProps$')); })()`, 90000);
}
const get_view = (b: Browser) => b.evaluate<View>(`${H} return view();`);
async function set_query(b: Browser, text: string) {
  // 실제 글자 입력(입력기 경로). 지울 때는 값만 비운다.
  await b.evaluate(`${H} const x = control('search'); x.focus(); x.select(); ${text ? '' : "set_value(x, '');"} return 1;`);
  if (text) await b.insert_text(text);
  await b.evaluate(`${H} await until(() => control('search').value === ${JSON.stringify(text)}); await wait(60); return 1;`);
}
async function set_select(b: Browser, name: 'country' | 'sort', value: string) {
  await b.evaluate(`${H} set_value(control('${name}'), ${JSON.stringify(value)}); await until(() => control('${name}').value === ${JSON.stringify(value)}); await wait(60); return 1;`);
}
// 실제 마우스로 그 행의 버튼을 누른다(화면에 보이는 자리)
async function click_row(b: Browser, title: string, kind: 'open' = 'open') {
  const point = await b.evaluate<{ x: number; y: number }>(`${H} const el = row(${JSON.stringify(title)}).querySelector('[data-history-item-${kind}]');
    el.scrollIntoView({ block: 'center' }); await wait(50); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
  await b.mouse_click(point.x, point.y);
}

for (const [width, port] of [[1280, 9611], [390, 9612]] as const) test(`검토 결과 보관함 ${width}px: 검색·필터·정렬·건수, 누른 행을 열어 상세의 PDF 출력·삭제, 조건 유지`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(port);
  const dir = path.join(out, String(width));
  mkdirSync(dir, { recursive: true });
  try {
    await b.viewport(width, 900);
    await seed(b);
    // 이름: 여는 버튼과 창 제목
    const names = await b.evaluate<{ opener: string; heading: string }>(`${H} const opener = document.querySelector('[data-history-open]').innerText;
      document.querySelector('[data-history-open]').click(); await until(() => box() && titles().length === 4);
      return { opener, heading: document.getElementById('review_history_title').innerText };`);
    assert.deepEqual(names, { opener: '검토 결과 보관함', heading: '검토 결과 보관함' });

    // 1. 기본
    assert.deepEqual(await get_view(b), { titles: [B.title, A.title, F_title, O.title], count: '전체 4건', empty: '', empty_text: '', query: '', country: '', sort: 'new' },
      '기본: 모든 국가·최신순, 기본 제목 이력 포함, 다른 계정 이력 없음');
    const layout = await b.evaluate<{ head: string[]; head_shown: boolean; aligned: boolean; scroll: boolean; rows: Row[] }>(`${H}
      const head = [...document.querySelectorAll('[role=columnheader]')];
      const head_shown = head.length > 0 && head[0].getBoundingClientRect().height > 0;
      const first = document.querySelector('[data-history-item] [role=row]');
      const cells = [...first.querySelectorAll('[role=cell]')];
      const aligned = !head_shown || head.every((h, i) => Math.abs(h.getBoundingClientRect().left - cells[i].getBoundingClientRect().left) < 2);
      const d = document.querySelector('dialog[open]');
      // 보이는 폭(세로 스크롤바 제외)을 기준으로 본다. 창 오른쪽 끝도 그 안에 있어야 한다.
      const seen = document.documentElement.clientWidth;
      const scroll = d.scrollWidth > d.clientWidth + 1 || document.documentElement.scrollWidth > seen + 1 || d.getBoundingClientRect().right > seen + 1;
      const rows = [...document.querySelectorAll('[data-history-item]')].map((r) => {
        r.scrollIntoView({ block: 'center' });
        const cell = r.querySelector('[data-history-actions]'); const btns = [...cell.querySelectorAll('button')]; const open = btns[0];
        const or = open.getBoundingClientRect(), sr = open.querySelector('span').getBoundingClientRect(), cr = cell.getBoundingClientRect();
        const c = getComputedStyle(open.querySelector('span'));
        return { buttons: btns.map((x) => x.innerText.trim()), icons: cell.querySelectorAll('svg').length + r.querySelectorAll('[data-history-item-print],[data-history-item-delete]').length,
          inside: or.left >= 0 && or.right <= seen, height: Math.round(or.height), cell_w: Math.round(cr.width), open_w: Math.round(sr.width),
          hit: open.contains(document.elementFromPoint(or.left + or.width / 2, or.top + or.height / 2)), look: c.borderTopWidth + ' ' + c.borderTopStyle + ' ' + c.borderTopColor };
      });
      d.scrollTop = 0;
      return { head: head.map((h) => h.innerText.trim()), head_shown, aligned, scroll, rows };`);
    assert.deepEqual(layout.head, ['이력 제목', '제품', '수출국', '저장 일시', '판정 대기', '작업'], '열 순서');
    assert.equal(layout.scroll, false, '가로 스크롤 없음');
    for (const r of layout.rows) {
      assert.deepEqual(r.buttons, ['열기'], `행의 작업은 ‘열기’ 하나 ${JSON.stringify(r)}`);
      assert.equal(r.icons, 0, 'PDF 출력·삭제 아이콘 없음');
      assert.ok(r.inside && r.hit, '‘열기’가 화면 안에 있고 눌림');
      assert.equal(r.look, `1px solid ${open_border}`, '‘열기’ 옅은 테두리');
      assert.ok(r.height >= (width <= 550 ? 44 : 32), `‘열기’ 높이 ${r.height}`);
      if (width > 550) assert.equal(r.cell_w, r.open_w, `1280: 작업 칸 폭 = ‘열기’ 폭 (${r.cell_w} / ${r.open_w})`);
    }
    assert.equal(layout.head_shown, width > 550, width > 550 ? '1280: 표' : '390: 카드(표 머리 없음)');
    if (width > 550) assert.ok(layout.aligned, '1280: 표 머리와 열이 맞음');
    assert.deepEqual(await b.ax(`[data-history-item="${A.id}"] [data-history-item-open]`), { name: '열기', role: 'button' }, '화면 읽기 이름');
    writeFileSync(path.join(dir, 'list.png'), await b.screenshot(false));

    // 2. 검색·필터·정렬 조합
    const cases: [string, string, string, string[], string][] = [
      ['김치', '', 'new', [B.title, F_title], '검색 결과 2건 (전체 4건)'],
      ['김치', 'sg', 'new', [B.title], '검색 결과 1건 (전체 4건)'],
      ['김치', 'fr', 'new', [F_title], '검색 결과 1건 (전체 4건)'],
      ['같은 날', '', 'new', [B.title, A.title], '검색 결과 2건 (전체 4건)'],
      ['같은 날', '', 'old', [A.title, B.title], '검색 결과 2건 (전체 4건)'],
      ['유자', 'sg', 'old', [O.title, A.title], '검색 결과 2건 (전체 4건)'],
      ['2026-12-09', '', 'new', [F_title], '검색 결과 1건 (전체 4건)'],
      ['', 'sg', 'new', [B.title, A.title, O.title], '검색 결과 3건 (전체 4건)'],
      ['', '', 'old', [O.title, F_title, A.title, B.title], '전체 4건'],
    ];
    for (const [query, country, sort, expect, count] of cases) {
      await set_query(b, query);
      await set_select(b, 'country', country);
      await set_select(b, 'sort', sort);
      const now = await get_view(b);
      assert.deepEqual([now.titles, now.count], [expect, count], `검색 ‘${query}’ · 국가 ‘${country || '모든 국가'}’ · ${sort}`);
    }
    await set_query(b, '같은 날');
    await set_select(b, 'country', 'fr');
    const none = await get_view(b);
    assert.deepEqual([none.titles, none.count, none.empty, none.empty_text.split('\n')[0]], [[], '검색 결과 0건 (전체 4건)', 'no_match', '검색 조건에 맞는 결과가 없어요.'], '조건에 맞는 결과 없음');
    await b.evaluate(`${H} document.querySelector('[data-history-reset]').click(); await until(() => titles().length === 4); return 1;`);
    assert.deepEqual(await get_view(b), { titles: [B.title, A.title, F_title, O.title], count: '전체 4건', empty: '', empty_text: '', query: '', country: '', sort: 'new' }, '조건 초기화');

    // 3. 싱가포르·오래된순으로 바꾼 뒤 누른 행
    await set_select(b, 'country', 'sg');
    await set_select(b, 'sort', 'old');
    const sg_old = { titles: [O.title, A.title, B.title], count: '검색 결과 3건 (전체 4건)', empty: '', empty_text: '', query: '', country: 'sg', sort: 'old' };
    assert.deepEqual(await get_view(b), sg_old);
    writeFileSync(path.join(dir, 'filtered.png'), await b.screenshot(false));
    const stored_before = await b.evaluate<string>(`return localStorage.getItem('eyum_fake_db');`);
    await b.evaluate(`window.__frames = 0; window.__printed = 0; window.__print_docs = [];
      window.__mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.id === ${JSON.stringify(history_print_frame_id)}) {
        window.__frames += 1; window.__print_docs.push(n.srcdoc); n.contentWindow.print = () => { window.__printed += 1; }; } });
      window.__mo.observe(document.body, { childList: true, subtree: true }); return 1;`);
    // 마지막 행(B) 열기 → 상세의 PDF 출력
    await click_row(b, B.title);
    const opened = await b.evaluate<{ id: string; title: string }>(`${H} const d = await until(() => detail()?.querySelector('[data-history-print]') && detail());
      return { id: d.getAttribute('data-history-detail'), title: d.querySelector('[data-history-title]').innerText };`);
    assert.deepEqual(opened, { id: B.id, title: B.title }, '누른 행(B)의 상세');
    await b.evaluate(`${H} detail().querySelector('[data-history-print]').click(); return 1;`);
    await b.until(`window.__printed >= 1 && !document.getElementById(${JSON.stringify(history_print_frame_id)})`, 15000);
    const printed = await b.evaluate<{ frames: number; printed: number; title: string; detail: string; focus: boolean; stored: string }>(`${H} await wait(300);
      const doc = new DOMParser().parseFromString(window.__print_docs[0], 'text/html');
      return { frames: window.__frames, printed: window.__printed, title: doc.querySelector('[data-print-history-title]')?.textContent ?? '',
        detail: detail()?.getAttribute('data-history-detail') ?? '', focus: document.activeElement === detail()?.querySelector('[data-history-print]'), stored: localStorage.getItem('eyum_fake_db') };`);
    assert.deepEqual({ ...printed, stored: printed.stored === stored_before }, { frames: 1, printed: 1, title: B.title, detail: B.id, focus: true, stored: true },
      '상세의 PDF 출력: 그 이력(B)의 저장 내용으로 인쇄 1회, 같은 상세·‘PDF 출력’에 초점, 저장 변화 없음');
    await b.evaluate(`${H} document.querySelector('[data-history-back]').click(); await wait(150); await until(() => box() && titles().length === 3); return 1;`);
    assert.deepEqual(await get_view(b), sg_old, '상세에서 돌아와도 같은 조건·순서');

    // 가운데 행(A) 열기 → 상세의 이력 삭제: 취소 → Esc → 삭제
    await click_row(b, A.title);
    await b.evaluate(`${H} await until(() => detail()?.getAttribute('data-history-detail') === ${JSON.stringify(A.id)} && detail().querySelector('[data-history-delete]')); return 1;`);
    const ask = async () => {
      await b.evaluate(`${H} detail().querySelector('[data-history-delete]').click(); return 1;`);
      return b.evaluate<{ question: string; target: string; focus: boolean }>(`${H} const c = await until(() => document.querySelector('[data-history-delete-confirm="confirm"]'));
        await until(() => document.activeElement === c.querySelector('[data-history-delete-cancel]'));
        return { question: c.querySelector('[id^="history_delete_question"]').innerText, target: c.getAttribute('data-history-delete-for'), focus: true };`);
    };
    assert.deepEqual(await ask(), { question: `이력 ‘${A.title}’을 삭제할까요?`, target: A.id, focus: true }, '상세의 삭제 확인: 그 이력(A) 제목·대상, ‘취소’에 초점');
    assert.deepEqual(await b.ax(`[data-history-delete-for="${A.id}"]`), { name: `이력 ‘${A.title}’을 삭제할까요?`, role: 'alertdialog' }, '화면 읽기: A의 확인');
    await b.evaluate(`${H} document.querySelector('[data-history-delete-cancel]').click(); await until(() => !document.querySelector('[data-history-delete-confirm]')); return 1;`);
    const after_cancel = await b.evaluate<{ detail: string; focus: boolean }>(`${H} return { detail: detail()?.getAttribute('data-history-detail') ?? '', focus: document.activeElement === detail().querySelector('[data-history-delete]') };`);
    assert.deepEqual(after_cancel, { detail: A.id, focus: true }, '취소: 같은 상세, ‘이력 삭제’에 초점');
    await ask();
    await b.press('Escape');
    const after_esc = await b.evaluate<{ confirm: boolean; detail: string }>(`${H} await wait(200); return { confirm: !!document.querySelector('[data-history-delete-confirm]'), detail: detail()?.getAttribute('data-history-detail') ?? '' };`);
    assert.deepEqual(after_esc, { confirm: false, detail: A.id }, 'Esc: 확인만 닫히고 같은 상세');
    await ask();
    await b.evaluate(`${H} document.querySelector('[data-history-delete-go]').click(); return 1;`);
    const deleted = await b.evaluate<{ notice: string; focus: boolean; db: string[] }>(`${H} await until(() => !detail() && box() && document.querySelector('[data-history-notice]') && !row(${JSON.stringify(A.title)}));
      await wait(200); return { notice: document.querySelector('[data-history-notice]').innerText, focus: document.activeElement === document.querySelector('[data-history-notice]'),
        db: fake().regulation_review_results.map((r) => r.id).sort() };`);
    assert.deepEqual(deleted, { notice: `이력 ‘${A.title}’을 삭제했어요.`, focus: true, db: ['box-b', 'box-fr', 'box-old', 'box-other'] }, '그 이력(A)만 삭제(다른 계정 행 포함 나머지 그대로)');
    assert.deepEqual(await get_view(b), { ...sg_old, titles: [O.title, B.title], count: '검색 결과 2건 (전체 3건)' }, '삭제 뒤 같은 조건의 목록·건수');
    writeFileSync(path.join(dir, 'after_delete.png'), await b.screenshot(false));
    // 조건을 풀면 남은 3건(프랑스 포함)
    await set_select(b, 'country', '');
    assert.deepEqual((await get_view(b)).titles, [O.title, F_title, B.title], '모든 국가·오래된순');
  } finally {
    b.close();
  }
});

// 확인창 이력별 연결(상세): B 상세에서 삭제를 늦춘 채 창을 닫고 다시 열어, 검색으로 찾은 A 상세의 ‘이력 삭제’ → A 제목을 읽고 A의 ‘취소’에 초점.
// B 삭제가 끝나면 B만 빠지고 A 상세는 그대로. Esc는 확인을 먼저 닫고, 다음 Esc는 보관함을 닫는다.
for (const [width, port] of [[1280, 9613], [390, 9614]] as const) test(`검토 결과 보관함 ${width}px: 다른 이력 삭제 중에도 상세의 삭제 확인은 그 이력 제목·‘취소’ 초점`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(port);
  try {
    await b.viewport(width, 900);
    await seed(b);
    const open_box = () => b.evaluate(`${H} if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click(); await wait(150); await until(() => box() && titles().length >= 3); return 1;`);
    await open_box();
    // B: 삭제를 4초 늦추고 확인 → 삭제 → 닫기
    await b.evaluate(`localStorage.setItem('eyum_fake_delete_delay_ms', '4000'); return 1;`);
    await click_row(b, B.title);
    await b.evaluate(`${H} await until(() => detail()?.getAttribute('data-history-detail') === ${JSON.stringify(B.id)} && detail().querySelector('[data-history-delete]'));
      detail().querySelector('[data-history-delete]').click(); (await until(() => document.querySelector('[data-history-delete-go]'))).click();
      await until(() => document.querySelector('[data-history-delete-confirm="deleting"]')); document.querySelector('[data-history-close]').click(); await until(() => !document.querySelector('dialog[open]')); return 1;`);
    // 다시 열어 검색 ‘유자’ + 오래된순으로 A를 찾아 연다(B는 아직 지우는 중)
    await open_box();
    await set_query(b, '유자');
    await set_select(b, 'sort', 'old');
    assert.deepEqual((await get_view(b)).titles, [O.title, A.title], '검색·정렬 뒤 목록');
    await click_row(b, A.title);
    await b.evaluate(`${H} await until(() => detail()?.getAttribute('data-history-detail') === ${JSON.stringify(A.id)} && detail().querySelector('[data-history-delete]'));
      detail().querySelector('[data-history-delete]').click(); return 1;`);
    const state = await b.evaluate<{ target: string; focus_label: string; focus_in: boolean; ids_unique: boolean; b_left: boolean }>(`${H}
      const c = await until(() => document.querySelector('[data-history-delete-confirm="confirm"]')); await wait(150);
      const ids = [...document.querySelectorAll('dialog[open] [id]')].map((x) => x.id);
      return { target: c.getAttribute('data-history-delete-for'), focus_label: document.activeElement?.innerText ?? '', focus_in: c.contains(document.activeElement),
        ids_unique: new Set(ids).size === ids.length, b_left: fake().regulation_review_results.some((r) => r.id === ${JSON.stringify(B.id)}) };`);
    const ax = await b.ax(`[data-history-delete-for="${A.id}"]`);
    assert.deepEqual({ ...state, ax }, { target: A.id, focus_label: '취소', focus_in: true, ids_unique: true, b_left: true, ax: { name: `이력 ‘${A.title}’을 삭제할까요?`, role: 'alertdialog' } },
      'B 삭제 중 A 상세의 확인: A 제목을 읽고 A의 ‘취소’에 초점');
    // B 삭제가 끝나도 A 상세·확인은 그대로
    await b.evaluate(`${H} await until(() => !fake().regulation_review_results.some((r) => r.id === ${JSON.stringify(B.id)}), 15000); await wait(400); localStorage.removeItem('eyum_fake_delete_delay_ms'); return 1;`);
    const after_b = await b.evaluate<{ detail: string; confirm: string }>(`${H} return { detail: detail()?.getAttribute('data-history-detail') ?? '', confirm: document.querySelector('[data-history-delete-confirm]')?.getAttribute('data-history-delete-for') ?? '' };`);
    assert.deepEqual(after_b, { detail: A.id, confirm: A.id }, 'B 삭제 완료 뒤에도 A 상세와 A 확인');
    // Esc: 확인 닫힘 → 다시 Esc: 보관함 닫힘
    await b.press('Escape');
    const first = await b.evaluate<{ open: boolean; confirm: boolean }>(`${H} await wait(200); return { open: !!document.querySelector('dialog[open]'), confirm: !!document.querySelector('[data-history-delete-confirm]') };`);
    assert.deepEqual(first, { open: true, confirm: false }, '첫 Esc: 확인만 닫힘');
    await b.press('Escape');
    assert.equal(await b.evaluate<boolean>(`${H} await wait(250); return !document.querySelector('dialog[open]');`), true, '다음 Esc: 보관함 닫힘');
    await open_box();
    assert.deepEqual((await get_view(b)).titles, [A.title, F_title, O.title], 'B만 삭제, A는 남음');
  } finally {
    b.close();
  }
});

// 3차(2026-12-10): 목록 화면 크기·스크롤·작업 버튼 모양. 긴 목록(같은 날 A·B + 이력 40건, 긴 제목 포함).
const long_title = '수출 준비 서류 재검토용 아주 긴 이력 제목 ' + '가나다라마바사아자차카타파하'.repeat(5) + ' LONGUNBROKENTOKEN'.repeat(3);
const many: Seed[] = [A, B, F, O, ...Array.from({ length: 40 }, (_, n) => ({
  id: `box-many-${n}`, title: n === 0 ? long_title : `목록 스크롤 이력 ${String(n + 1).padStart(2, '0')}`, product: n % 2 ? '유자차' : '김치 볶음밥',
  saved_at: new Date(Date.parse('2026-11-30T03:00:00.000Z') - n * 3600000).toISOString(), snapshot: sg_source_snapshot({}),
}))];
many[4] = { ...many[4], saved_at: '2026-12-10T09:00:00.000Z' }; // 긴 제목 이력을 맨 위로
const rect = `(x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }`;

test('검토 결과 보관함 1280px: CoA 보관함과 같은 창 크기, 검색 전후 창·검색창 위치 그대로, 목록만 스크롤, 열기 버튼 크기·키보드 초점', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9617);
  const dir = path.join(out, '1280');
  mkdirSync(dir, { recursive: true });
  try {
    await b.viewport(1280, 900);
    // CoA 보관함 창의 실제 크기(같은 격리 화면)
    await b.open(`${base}/certificates?demo_user=a`);
    const coa = await b.evaluate<number[]>(`${H}
      const open = await until(() => [...document.querySelectorAll('.top_bar button:enabled')]
        .find((x) => /^보관함\\s*\\d*$/.test(x.textContent.trim()) && x.checkVisibility()), 90000);
      open.click();
      const d = await until(() => [...document.querySelectorAll('dialog[open]')].find((x) => x.innerText.includes('CoA 보관함')));
      await wait(200); return (${rect})(d);`);
    await seed(b, many);
    await b.evaluate(`${H} document.querySelector('[data-history-open]').click(); await wait(150); await until(() => box() && titles().length === 44); return 1;`);
    const frame = () => b.evaluate<{ dialog: number[]; head: number[]; search: number[]; count: number[]; scroll_top: number; body_scrolls: boolean }>(`${H}
      const d = document.querySelector('dialog[open]');
      return { dialog: (${rect})(d), head: (${rect})(document.getElementById('review_history_title')), search: (${rect})(control('search')), count: (${rect})(control('count')),
        scroll_top: document.querySelector('[data-history-scroll]').scrollTop, body_scrolls: d.scrollHeight > d.clientHeight + 1 };`);
    const start = await frame();
    assert.deepEqual(start.dialog.slice(2), coa.slice(2), `창 너비·높이 = CoA 보관함 ${JSON.stringify(coa)}`);
    assert.deepEqual(start.dialog.slice(2), [1024, 792], 'min(64rem, 100vw - 2rem) × min(88vh, 52rem)');
    assert.equal(start.body_scrolls, false, '창 전체는 스크롤되지 않음');
    // 검색: 여러 건 → 1건 → 0건, 국가로 0건
    const sizes: Record<string, unknown> = {};
    for (const [query, country, count] of [['같은 날', '', '검색 결과 2건 (전체 44건)'], ['같은 날 A', '', '검색 결과 1건 (전체 44건)'], ['없는 이력', '', '검색 결과 0건 (전체 44건)'], ['', 'fr', '검색 결과 1건 (전체 44건)'], ['같은 날', 'fr', '검색 결과 0건 (전체 44건)']] as const) {
      await set_query(b, query);
      await set_select(b, 'country', country);
      const now = await frame();
      assert.equal((await get_view(b)).count, count);
      sizes[`${query}/${country}`] = now;
      assert.deepEqual([now.dialog, now.head, now.search, now.count], [start.dialog, start.head, start.search, start.count], `‘${query}’·‘${country}’: 창 크기·제목·검색창·건수 위치 그대로`);
    }
    await set_query(b, '');
    await set_select(b, 'country', '');
    // 긴 목록을 끝까지 내림: 위(제목·닫기·검색·건수)는 그대로, 마지막 행의 작업 버튼이 목록 칸 안에 보임
    const scrolled = await b.evaluate<{ top: number; max: number; last_inside: boolean; last_hit: boolean }>(`${H}
      const sc = document.querySelector('[data-history-scroll]'); sc.scrollTop = sc.scrollHeight; await wait(150);
      const last = [...document.querySelectorAll('[data-history-item]')].at(-1); const box_r = sc.getBoundingClientRect();
      const btns = [...last.querySelectorAll('[data-history-actions] button')].map((x) => x.getBoundingClientRect());
      return { top: sc.scrollTop, max: sc.scrollHeight - sc.clientHeight, last_inside: btns.every((r) => r.top >= box_r.top && r.bottom <= box_r.bottom),
        last_hit: [...last.querySelectorAll('[data-history-actions] button')].every((x, i) => x.contains(document.elementFromPoint(btns[i].left + btns[i].width / 2, btns[i].top + btns[i].height / 2))) };`);
    assert.ok(scrolled.top > 0 && Math.abs(scrolled.top - scrolled.max) <= 1, `목록 칸이 끝까지 스크롤 ${JSON.stringify(scrolled)}`);
    assert.ok(scrolled.last_inside && scrolled.last_hit, '마지막 행의 ‘열기’가 보이고 눌림');
    const bottom = await frame();
    assert.deepEqual([bottom.dialog, bottom.head, bottom.search, bottom.count, bottom.body_scrolls], [start.dialog, start.head, start.search, start.count, false], '내려도 상단 그대로');
    writeFileSync(path.join(dir, 'scrolled.png'), await b.screenshot(false));
    // 작업 칸에 표시되는 ‘열기’의 테두리·크기와 칸 폭을 확인한다.
    await b.evaluate(`${H} document.querySelector('[data-history-scroll]').scrollTop = 0; await wait(100); return 1;`);
    const actions = await b.evaluate<{ buttons: string[]; open: Record<string, string | number>; cell_w: number; head_w: number }>(`${H}
      const cell = document.querySelector('[data-history-item] [data-history-actions]'); const span = cell.querySelector('[data-history-item-open] span'); const c = getComputedStyle(span);
      const r = span.getBoundingClientRect();
      return { buttons: [...cell.querySelectorAll('button')].map((x) => x.innerText.trim()),
        open: { border: c.borderTopColor, width: c.borderTopWidth, radius: c.borderTopLeftRadius, w: Math.round(r.width), h: Math.round(r.height), font: c.fontSize, color: c.color },
        cell_w: Math.round(cell.getBoundingClientRect().width), head_w: Math.round([...document.querySelectorAll('[role=columnheader]')].at(-1).getBoundingClientRect().width) };`);
    assert.deepEqual(actions, {
      buttons: ['열기'],
      open: { border: open_border, width: '1px', radius: '999px', w: 80, h: 32, font: '12px', color: 'rgb(28, 33, 31)' },
      cell_w: 80, head_w: 80,
    }, '작업 칸과 ‘열기’ 폭은 5rem, 버튼 높이는 32px');
    // 키보드 초점: 정렬 다음 Tab → 첫 행 ‘열기’ → 둘째 행 ‘열기’. 보이는 글자 상자에 2px 선명한 초점 테두리 한 겹
    await b.evaluate(`${H} control('sort').focus(); return 1;`);
    const rings: Record<string, string>[] = [];
    for (let n = 0; n < 2; n += 1) {
      await b.press('Tab');
      rings.push(await b.evaluate<Record<string, string>>(`${H} const x = document.activeElement; const shown = x.querySelector('span') ?? x;
        const c = getComputedStyle(shown); const own = getComputedStyle(x);
        return { name: x.innerText.trim(), row: String([...document.querySelectorAll('[data-history-item]')].indexOf(x.closest('[data-history-item]'))),
          visible: String(x.matches(':focus-visible')), ring: c.outlineStyle + ' ' + c.outlineWidth + ' ' + c.outlineColor, rings: String(own.outlineStyle === 'none' ? 1 : 2) };`));
      if (n === 0) writeFileSync(path.join(dir, 'focus_open.png'), await b.shot_area(await b.evaluate(`${H} const r = document.activeElement.closest('[data-history-item]').getBoundingClientRect(); return { x: r.left - 4, y: r.top - 4, width: r.width + 8, height: r.height + 8 };`)));
    }
    assert.deepEqual(rings, [0, 1].map((row) => ({ name: '열기', row: String(row), visible: 'true', ring: 'solid 2px rgb(40, 114, 88)', rings: '1' })),
      '키보드: 행마다 ‘열기’ 하나, 규제 탭 공통과 같은 2px 진한 초록 초점 한 겹');
    const area = await b.evaluate<{ x: number; y: number; width: number; height: number }>(`${H} (document.activeElement).blur();
      const t = document.querySelector('[data-history-scroll]').getBoundingClientRect(); return { x: t.left, y: t.top, width: t.width, height: Math.min(t.height, 260) };`);
    writeFileSync(path.join(dir, 'actions_list.png'), await b.shot_area(area));
    writeFileSync(path.join(dir, 'box_long.png'), await b.screenshot(false));
  } finally {
    b.close();
  }
});

test('검토 결과 보관함 390px: 전체 화면 카드, 긴 제목에도 ‘열기’ 하나가 온전히, 44px 이상, 가로 스크롤 없음', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9618);
  const dir = path.join(out, '390');
  mkdirSync(dir, { recursive: true });
  try {
    await b.viewport(390, 844);
    await seed(b, many);
    await b.evaluate(`${H} document.querySelector('[data-history-open]').click(); await wait(150); await until(() => box() && titles().length === 44); return 1;`);
    const check = await b.evaluate<{ full: boolean; scroll: boolean; long_first: boolean; bad: unknown[] }>(`${H}
      const d = document.querySelector('dialog[open]'); const seen = document.documentElement.clientWidth; const dr = d.getBoundingClientRect();
      const bad = [];
      for (const row of document.querySelectorAll('[data-history-item]')) {
        row.scrollIntoView({ block: 'center' }); await wait(5);
        const card = row.getBoundingClientRect();
        const btns = [...row.querySelectorAll('[data-history-actions] button')];
        const rs = btns.map((x) => x.getBoundingClientRect());
        const ok = btns.length === 1 && btns[0].innerText.trim() === '열기' && !row.querySelector('svg') && rs.every((r) => r.left >= card.left && r.right <= card.right && r.right <= seen && r.width >= 44 && r.height >= 44)
          && btns.every((x, i) => x.contains(document.elementFromPoint(rs[i].left + rs[i].width / 2, rs[i].top + rs[i].height / 2)));
        if (!ok) bad.push({ title: row.querySelector('[data-history-item-title]').innerText.slice(0, 20), rs: rs.map((r) => [r.left, r.top, r.width, r.height].map(Math.round)) });
      }
      d.scrollTop = 0; document.querySelector('[data-history-scroll]').scrollTop = 0;
      return { full: Math.round(dr.left) === 0 && Math.round(dr.top) === 0 && Math.round(dr.width) === seen && Math.round(dr.height) === innerHeight,
        scroll: d.scrollWidth > d.clientWidth + 1 || document.documentElement.scrollWidth > seen + 1 || [...d.querySelectorAll('*')].some((x) => x.getBoundingClientRect().right > seen + 1),
        long_first: titles()[0].startsWith('수출 준비 서류 재검토용 아주 긴'), bad };`);
    assert.deepEqual(check, { full: true, scroll: false, long_first: true, bad: [] }, '전체 화면, 가로 스크롤 없음, 모든 카드(긴 제목 포함)에 ‘열기’ 하나가 온전히·44px 이상·눌림, 아이콘 없음');
    writeFileSync(path.join(dir, 'box_long.png'), await b.screenshot(false));
    const area = await b.evaluate<{ x: number; y: number; width: number; height: number }>(`${H}
      const r = document.querySelector('[data-history-item]').getBoundingClientRect(); return { x: r.left, y: r.top + scrollY, width: r.width, height: r.height };`);
    writeFileSync(path.join(dir, 'actions_long_title.png'), await b.shot_area(area));
  } finally {
    b.close();
  }
});

