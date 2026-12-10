// 검토 결과 보관함(2026-12-10) 격리 브라우저 시험. 1280px(표)·390px(카드) 각각.
//   이력: 같은 날 저장한 A·B(싱가포르, 직접 붙인 제목), 프랑스 이력(제목 칸 이전 → 기본 제목), 지난주 싱가포르 이력, 다른 계정 이력 1건(보이면 안 됨).
//   1. 기본: 모든 국가·최신순, ‘전체 4건’, 열 순서 ‘이력 제목 | 제품 | 수출국 | 저장 일시 | 판정 대기 | 작업’(1280), 기본 제목 이력도 보임.
//   2. 검색(실제 글자 입력)·국가 필터 조합과 정렬 양방향, 건수, ‘검색 조건에 맞는 결과가 없어요’와 ‘조건 초기화’.
//   3. 싱가포르·오래된순으로 바꾼 뒤: 누른 행의 ‘열기’ → 그 이력 상세, ‘목록으로’ → 같은 조건·순서.
//      누른 행의 ‘PDF 출력’ → 상세 없이 그 이력 제목의 인쇄 1회, 같은 조건, 그 행 ‘PDF 출력’에 초점, 가짜 DB 변화 없음.
//      누른 행의 ‘삭제’ → “이력 ‘제목’을 삭제할까요?” → 취소·Esc는 같은 목록·그 행 ‘삭제’에 초점 → 삭제하면 그 이력만 빠지고 같은 조건의 목록·건수.
//   4. 버튼 이름: ‘열기’·‘PDF 출력’·‘삭제’(접근성 트리), 1280의 삭제는 휴지통 아이콘 + 마우스 title ‘삭제’, 390은 ‘삭제’ 글자.
//      390: 가로 스크롤 없음, 카드마다 세 버튼이 한 줄·화면 안·높이 44px 이상, 실제 마우스로 누름.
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
type Row = { order: number[]; same_line: boolean; inside: boolean; sizes: number[][]; hit: boolean; texts: string[]; titles: string[]; svg: boolean[]; looks: { bg: string; border: string; color: string }[] };
type View = { titles: string[]; count: string; empty: string; empty_text: string; query: string; country: string; sort: string };

async function seed(b: Browser) {
  const rows = mine.map((item) => ({
    owner_id: 'demo-a', id: item.id, request_id: item.id, product_code: item.snapshot.product.code, product_name: item.product,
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
async function click_row(b: Browser, title: string, kind: 'open' | 'print' | 'delete') {
  const point = await b.evaluate<{ x: number; y: number }>(`${H} const el = row(${JSON.stringify(title)}).querySelector('[data-history-item-${kind}]');
    el.scrollIntoView({ block: 'center' }); await wait(50); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };`);
  await b.mouse_click(point.x, point.y);
}

for (const [width, port] of [[1280, 9611], [390, 9612]] as const) test(`검토 결과 보관함 ${width}px: 검색·필터·정렬·건수, 누른 행의 열기·PDF 출력·삭제, 조건 유지`, { skip, timeout: 300000 }, async () => {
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
        const btns = ['open', 'print', 'delete'].map((k) => r.querySelector('[data-history-item-' + k + ']'));
        r.scrollIntoView({ block: 'center' });
        const rects = btns.map((x) => x.getBoundingClientRect());
        const look = (x) => { const c = getComputedStyle(x); return { bg: c.backgroundColor, border: c.borderTopWidth + ' ' + c.borderTopStyle, color: c.color }; };
        return { order: btns.map((x) => [...x.parentElement.children].indexOf(x)),
          same_line: rects.every((x) => Math.abs(x.top + x.height / 2 - (rects[0].top + rects[0].height / 2)) < 2), inside: rects.every((x) => x.left >= 0 && x.right <= seen),
          sizes: rects.map((x) => [Math.round(x.width), Math.round(x.height)]),
          hit: btns.every((x, i) => x.contains(document.elementFromPoint(rects[i].left + rects[i].width / 2, rects[i].top + rects[i].height / 2))),
          texts: btns.map((x) => x.innerText.trim()), titles: btns.map((x) => x.title), svg: btns.map((x) => !!x.querySelector('svg')), looks: btns.map((x, i) => look(i === 0 ? x.querySelector('span') : x)) };
      });
      d.scrollTop = 0;
      return { head: head.map((h) => h.innerText.trim()), head_shown, aligned, scroll, rows };`);
    assert.deepEqual(layout.head, ['이력 제목', '제품', '수출국', '저장 일시', '판정 대기', '작업'], '열 순서');
    assert.equal(layout.scroll, false, '가로 스크롤 없음');
    const min = width <= 550 ? 44 : 28;
    for (const r of layout.rows) {
      assert.ok(r.same_line && r.inside && r.hit, `세 버튼 한 줄·화면 안·누를 수 있음 ${JSON.stringify(r)}`);
      assert.deepEqual(r.order, [0, 1, 2], '열기 · PDF 출력 · 삭제 순서');
      assert.deepEqual(r.texts, ['열기', '', ''], '‘열기’만 글자, PDF 출력·삭제는 아이콘');
      assert.deepEqual(r.titles, ['', 'PDF 출력', '삭제'], '아이콘 툴팁');
      assert.deepEqual(r.svg, [false, true, true], '프린터·휴지통 아이콘');
      assert.ok(r.looks[0].border === '1px solid' && r.looks[0].bg === 'rgb(255, 255, 255)', `‘열기’는 테두리 버튼(글자 상자) ${JSON.stringify(r.looks[0])}`);
      for (const look of r.looks.slice(1)) {
        assert.equal(look.bg, 'rgba(0, 0, 0, 0)', '아이콘: 배경 없음');
        assert.ok(look.border.startsWith('0px'), `아이콘: 테두리 없음 ${look.border}`);
        assert.equal(look.color, 'rgb(100, 116, 139)', '아이콘: 회색 선');
      }
      assert.ok(r.sizes.slice(1).every(([w, h]) => w >= min && h >= min), `아이콘 누르는 영역 ${min}×${min} 이상 ${JSON.stringify(r.sizes)}`);
      assert.ok(r.sizes[0][1] >= min, `‘열기’ 높이 ${min} 이상 ${JSON.stringify(r.sizes)}`);
    }
    assert.equal(layout.head_shown, width > 550, width > 550 ? '1280: 표' : '390: 카드(표 머리 없음)');
    if (width > 550) assert.ok(layout.aligned, '1280: 표 머리와 열이 맞음');
    // 작업 버튼 부분 캡처(모든 행의 작업 칸, 2배율)
    const area = await b.evaluate<{ x: number; y: number; width: number; height: number }>(`${H}
      const cells = [...document.querySelectorAll('[data-history-item] [data-history-actions]')].map((x) => x.getBoundingClientRect());
      const x = Math.min(...cells.map((r) => r.left)) - 8, y = Math.min(...cells.map((r) => r.top)) - 8;
      return { x: x + scrollX, y: y + scrollY, width: Math.max(...cells.map((r) => r.right)) + 8 - x, height: Math.max(...cells.map((r) => r.bottom)) + 8 - y };`);
    writeFileSync(path.join(dir, 'actions.png'), await b.shot_area(area));
    for (const kind of ['open', 'print', 'delete'] as const) {
      const ax = await b.ax(`[data-history-item="${A.id}"] [data-history-item-${kind}]`);
      assert.deepEqual(ax, { name: { open: '열기', print: 'PDF 출력', delete: '삭제' }[kind], role: 'button' }, `화면 읽기 이름 ${kind}`);
    }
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
    // 열기: 가운데 행(A)
    await click_row(b, A.title, 'open');
    const opened = await b.evaluate<{ id: string; title: string }>(`${H} const d = await until(() => detail()?.querySelector('[data-history-print]') && detail());
      return { id: d.getAttribute('data-history-detail'), title: d.querySelector('[data-history-title]').innerText };`);
    assert.deepEqual(opened, { id: A.id, title: A.title }, '누른 행(A)의 상세');
    await b.evaluate(`${H} document.querySelector('[data-history-back]').click(); await wait(150); await until(() => box() && titles().length === 3); return 1;`);
    assert.deepEqual(await get_view(b), sg_old, '상세에서 돌아와도 같은 조건·순서');

    // PDF 출력: 마지막 행(B), 상세를 거치지 않음
    const stored_before = await b.evaluate<string>(`return localStorage.getItem('eyum_fake_db');`);
    await b.evaluate(`window.__frames = 0; window.__printed = 0; window.__print_docs = []; window.__detail_seen = false;
      window.__mo = new MutationObserver((list) => { if (document.querySelector('[data-history-detail]')) window.__detail_seen = true;
        for (const m of list) for (const n of m.addedNodes) if (n.id === ${JSON.stringify(history_print_frame_id)}) {
        window.__frames += 1; window.__print_docs.push(n.srcdoc); n.contentWindow.print = () => { window.__printed += 1; }; } });
      window.__mo.observe(document.body, { childList: true, subtree: true }); return 1;`);
    await click_row(b, B.title, 'print');
    await b.until(`window.__printed >= 1 && !document.getElementById(${JSON.stringify(history_print_frame_id)})`, 15000);
    const printed = await b.evaluate<{ frames: number; printed: number; title: string; detail: boolean; focus: boolean; stored: string }>(`${H} await wait(300);
      const doc = new DOMParser().parseFromString(window.__print_docs[0], 'text/html');
      return { frames: window.__frames, printed: window.__printed, title: doc.querySelector('[data-print-history-title]')?.textContent ?? '',
        detail: window.__detail_seen || !!detail(), focus: document.activeElement === row(${JSON.stringify(B.title)})?.querySelector('[data-history-item-print]'),
        stored: localStorage.getItem('eyum_fake_db') };`);
    assert.deepEqual({ ...printed, stored: printed.stored === stored_before }, { frames: 1, printed: 1, title: B.title, detail: false, focus: true, stored: true },
      '누른 행(B)의 저장 내용으로 인쇄 1회, 상세 없음, 그 행 ‘PDF 출력’에 초점, 가짜 DB 변화 없음');
    assert.deepEqual(await get_view(b), sg_old, '인쇄 뒤에도 같은 조건·순서');

    // 삭제: 가운데 행(A). 취소 → Esc → 삭제
    await click_row(b, A.title, 'delete');
    const asked = await b.evaluate<{ question: string; focus: boolean; in_row: boolean }>(`${H} const c = await until(() => document.querySelector('[data-history-delete-confirm="confirm"]'));
      await wait(50); return { question: c.querySelector('[id^="history_delete_question"]').innerText, focus: document.activeElement === c.querySelector('[data-history-delete-cancel]'),
        in_row: row(${JSON.stringify(A.title)}).contains(c) };`);
    assert.deepEqual(asked, { question: `이력 ‘${A.title}’을 삭제할까요?`, focus: true, in_row: true }, '그 행에 제목을 넣어 확인');
    if (width <= 550) writeFileSync(path.join(dir, 'confirm.png'), await b.screenshot(false));
    await b.evaluate(`${H} document.querySelector('[data-history-delete-cancel]').click(); await until(() => !document.querySelector('[data-history-delete-confirm]')); return 1;`);
    const after_cancel = await b.evaluate<{ focus: boolean; open: boolean }>(`${H} return { focus: document.activeElement === row(${JSON.stringify(A.title)}).querySelector('[data-history-item-delete]'), open: !!box() };`);
    assert.deepEqual(after_cancel, { focus: true, open: true }, '취소: 같은 목록, 그 행 ‘삭제’에 초점');
    assert.deepEqual(await get_view(b), sg_old, '취소 뒤 같은 조건·순서');
    await click_row(b, A.title, 'delete');
    await b.evaluate(`${H} await until(() => document.activeElement === document.querySelector('[data-history-delete-cancel]')); return 1;`);
    await b.press('Escape');
    const after_esc = await b.evaluate<{ confirm: boolean; open: boolean; focus: boolean }>(`${H} await wait(200);
      return { confirm: !!document.querySelector('[data-history-delete-confirm]'), open: !!box(), focus: document.activeElement === row(${JSON.stringify(A.title)}).querySelector('[data-history-item-delete]') };`);
    assert.deepEqual(after_esc, { confirm: false, open: true, focus: true }, 'Esc: 확인만 닫히고 목록 그대로');
    await click_row(b, A.title, 'delete');
    await b.evaluate(`${H} (await until(() => document.querySelector('[data-history-delete-go]'))).click(); return 1;`);
    const deleted = await b.evaluate<{ notice: string; focus: boolean; db: string[] }>(`${H} await until(() => !row(${JSON.stringify(A.title)}) && document.querySelector('[data-history-notice]'));
      await wait(200); return { notice: document.querySelector('[data-history-notice]').innerText, focus: document.activeElement === document.querySelector('[data-history-notice]'),
        db: fake().regulation_review_results.map((r) => r.id).sort() };`);
    assert.deepEqual(deleted, { notice: `이력 ‘${A.title}’을 삭제했어요.`, focus: true, db: ['box-b', 'box-fr', 'box-old', 'box-other'] }, '그 이력만 삭제(다른 계정 행 포함 나머지 그대로)');
    assert.deepEqual(await get_view(b), { ...sg_old, titles: [O.title, B.title], count: '검색 결과 2건 (전체 3건)' }, '삭제 뒤 같은 조건의 목록·건수');
    writeFileSync(path.join(dir, 'after_delete.png'), await b.screenshot(false));
    // 조건을 풀면 남은 3건(프랑스 포함)
    await set_select(b, 'country', '');
    assert.deepEqual((await get_view(b)).titles, [O.title, F_title, B.title], '모든 국가·오래된순');
  } finally {
    b.close();
  }
});

// 확인창 이력별 연결: B 삭제 중 A의 확인창 → A 제목을 읽고 A의 ‘취소’에 초점. 확인 중인 행이 검색·국가 필터로 사라지면 확인 해제 → Esc 한 번에 보관함 닫힘.
for (const [width, port] of [[1280, 9613], [390, 9614]] as const) test(`검토 결과 보관함 ${width}px: 삭제 확인창의 제목·‘취소’ 초점은 이력별, 필터로 사라진 행의 확인은 해제`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(port);
  const dir = path.join(out, String(width));
  mkdirSync(dir, { recursive: true });
  try {
    await b.viewport(width, 900);
    await seed(b);
    const open_box = () => b.evaluate(`${H} if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click(); await wait(150); await until(() => box() && titles().length >= 3); return 1;`);
    await open_box();
    // B 삭제를 4초 늦춘다
    await b.evaluate(`localStorage.setItem('eyum_fake_delete_delay_ms', '4000'); return 1;`);
    await click_row(b, B.title, 'delete');
    await b.evaluate(`${H} (await until(() => row(${JSON.stringify(B.title)}).querySelector('[data-history-delete-go]'))).click();
      await until(() => row(${JSON.stringify(B.title)}).querySelector('[data-history-delete-confirm="deleting"]')); return 1;`);
    await click_row(b, A.title, 'delete');
    const a_confirm = `[data-history-item="${A.id}"] [role=alertdialog]`;
    const state = await b.evaluate<{ focus_in_a: boolean; focus_label: string; ids_unique: boolean; b_deleting: boolean }>(`${H}
      await until(() => row(${JSON.stringify(A.title)}).querySelector('[data-history-delete-confirm="confirm"]')); await wait(150);
      const ids = [...document.querySelectorAll('dialog[open] [id]')].map((x) => x.id);
      return { focus_in_a: row(${JSON.stringify(A.title)}).querySelector('[data-history-delete-cancel]') === document.activeElement,
        focus_label: document.activeElement?.innerText ?? '', ids_unique: new Set(ids).size === ids.length,
        b_deleting: !!row(${JSON.stringify(B.title)})?.querySelector('[data-history-delete-confirm="deleting"]') };`);
    const ax = await b.ax(a_confirm);
    assert.deepEqual({ ...state, ax }, { focus_in_a: true, focus_label: '취소', ids_unique: true, b_deleting: true, ax: { name: `이력 ‘${A.title}’을 삭제할까요?`, role: 'alertdialog' } },
      'B 삭제 중 A 확인창: A 제목을 읽고 A의 ‘취소’에 초점');
    writeFileSync(path.join(dir, 'confirm_two.png'), await b.screenshot(false));
    // A 취소 → A ‘삭제’에 초점. B 삭제가 끝나면 B만 빠짐
    await b.evaluate(`${H} row(${JSON.stringify(A.title)}).querySelector('[data-history-delete-cancel]').click(); await wait(100); return 1;`);
    assert.equal(await b.evaluate<boolean>(`${H} return document.activeElement === row(${JSON.stringify(A.title)}).querySelector('[data-history-item-delete]');`), true, 'A 취소 → A 삭제 버튼');
    await b.evaluate(`${H} await until(() => !row(${JSON.stringify(B.title)}), 15000); localStorage.removeItem('eyum_fake_delete_delay_ms'); return 1;`);
    assert.deepEqual((await get_view(b)).titles, [A.title, F_title, O.title], 'B만 삭제');

    // 검색으로 확인 중인 행(A)이 사라짐 → 확인 해제 → Esc 한 번에 닫힘
    for (const how of ['search', 'country'] as const) {
      await open_box();
      await click_row(b, A.title, 'delete');
      await b.evaluate(`${H} await until(() => document.querySelector('[data-history-delete-confirm="confirm"]')); return 1;`);
      if (how === 'search') await set_query(b, '김치');
      else await set_select(b, 'country', 'fr');
      const hidden = await b.evaluate<{ titles: string[]; confirm: boolean; open: boolean }>(`${H} await wait(150); return { titles: titles(), confirm: !!document.querySelector('[data-history-delete-confirm]'), open: !!document.querySelector('dialog[open]') };`);
      assert.deepEqual(hidden, { titles: [F_title], confirm: false, open: true }, `${how}: A가 사라지면 확인도 없음`);
      await b.press('Escape');
      const closed = await b.evaluate<boolean>(`${H} await wait(250); return !document.querySelector('dialog[open]');`);
      assert.equal(closed, true, `${how}: Esc 한 번에 보관함 닫힘`);
      // 다시 열면 A는 그대로(삭제 안 됨)
      await open_box();
      assert.ok((await get_view(b)).titles.includes(A.title), `${how}: A는 남아 있음`);
      await b.evaluate(`${H} document.querySelector('[data-history-close]').click(); await until(() => !document.querySelector('dialog[open]')); return 1;`);
    }
  } finally {
    b.close();
  }
});

