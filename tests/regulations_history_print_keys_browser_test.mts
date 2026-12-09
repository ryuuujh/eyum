// 이력 PDF 출력 보완(2026-12-09 2차) — 격리 브라우저 시험.
//   1. 첫 Esc는 출력 메뉴만: 실제 키 입력(Input.dispatchKeyEvent)으로 ① ‘PDF 출력’에서 Enter → 바로 Esc, ② Enter → Tab(선택지로) → Esc.
//      두 경우 모두 메뉴만 닫힘·같은 상세·필터 그대로·‘PDF 출력’ 버튼에 초점·인쇄 틀/print() 0회·가짜 DB와 요청 기록 변화 0. 이어서 Esc 한 번 더 → 상세 창 닫힘.
//   2. 화면의 ‘PDF 출력’으로 두 종류를 실제 PDF로 만들고(Chrome Page.printToPDF) 글자를 뽑아 확인한다.
//      프랑스 COMP(냉장 소스 봉지 필수 + 상온 분말 봉지 판정 대기): 건수 요약 바로 다음 이유 한 줄, COMP 서류 행 한 번. 두 봉지 모두 필수인 이력은 설명 없음.
//      싱가포르 가공란 ‘SFA 승인 수출국 목록’: A·B에 저장한 근거 위치·주의사항이 그 출처 다음에 각자 것만. B는 긴 주의사항(쪽 경계 확인용). 예전 이력은 라벨 없음.
// 이력은 가상 스냅샷을 격리 화면의 localStorage 가짜 Supabase(eyum_fake_db)에 넣어 만든다. 실제 팀 DB·Storage·기업 원본 없음.
// REG_BROWSER_URL=http://localhost:3931 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_keys_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';
import { chrome_path, launch_browser } from './browser_cdp.mts';
import { history_print_frame_id } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { approved_title, fr_both_snapshot, fr_mixed_snapshot, sg_source_snapshot, strip_source_details } from './history_print_fixtures.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const out = process.env.REG_PRINT_OUT ?? path.join(tmpdir(), 'eyum_history_print');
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
const COMP_NOTE = 'EU 복합식품 반입 증명은 봉지별 판정이 달라 ‘필수’와 ‘판정 대기’에 모두 포함됩니다. 전체 건수에서는 한 건으로 셉니다.';
const squeeze = (text: string) => text.replace(/\s+/g, '');
const count = (text: string, part: string) => squeeze(text).split(squeeze(part)).length - 1;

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
  await b.until(`(() => { const x = document.querySelector('[data-history-open]'); return x && Object.keys(x).some((k) => k.startsWith('__reactProps$')); })()`, 90000);
}
async function open_item(b: Browser, title: string) {
  await b.evaluate(`${H} if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click();
    if (detail()) document.querySelector('[data-history-back]').click();
    const item = await until(() => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === ${JSON.stringify(title)}));
    item.click(); await until(() => print_button()); return 1;`);
}
// 인쇄 틀 생성과 print() 호출을 센다(헤드리스에는 인쇄 창이 없다).
async function watch_print(b: Browser) {
  await b.evaluate(`window.__frames = 0; window.__printed = 0; window.__print_docs = [];
    window.__mo?.disconnect();
    window.__mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.id === ${JSON.stringify(history_print_frame_id)}) {
      window.__frames += 1; window.__print_docs.push(n.srcdoc); n.contentWindow.print = () => { window.__printed += 1; };
    } });
    window.__mo.observe(document.body, { subtree: true, childList: true }); return 1;`);
}
type State = { dialog_open: boolean; detail: string | null; menu: boolean; expanded: string | null; focus_on_button: boolean; focus_in_menu: boolean; filter: string; frames: number; printed: number; stored: string };
const state = (b: Browser) => b.evaluate<State>(`${H} return { dialog_open: !!document.querySelector('dialog[open]'), detail: detail()?.dataset.historyDetail ?? null,
  menu: !!document.querySelector('[data-history-print-menu]'), expanded: print_button()?.getAttribute('aria-expanded') ?? null,
  focus_on_button: !!print_button() && document.activeElement === print_button(),
  focus_in_menu: !!document.activeElement?.closest('[data-history-print-menu]'), filter: filter_now(),
  frames: window.__frames, printed: window.__printed, stored: stored() };`);

test('첫 Esc는 출력 메뉴만 닫는다: ① Enter → Esc, ② Enter → Tab → Esc, 이어서 Esc는 상세 창을 닫는다', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9601);
  try {
    await b.viewport(1280, 900);
    await seed(b);
    for (const scenario of ['enter_esc', 'enter_tab_esc'] as const) {
      await open_item(b, records[0].title);
      // 필터 ‘판정 대기’를 고른 상태에서 시작
      await b.evaluate(`${H} [...detail().querySelectorAll('[aria-label="적용 상태 필터"] button')].find((x) => x.innerText.startsWith('판정 대기')).click();
        await until(() => filter_now().startsWith('판정 대기')); print_button().focus(); return 1;`);
      await watch_print(b);
      const before = await state(b);
      assert.ok(before.focus_on_button && !before.menu && before.expanded === 'false', `${scenario}: 시작 상태`);
      await b.press('Enter');
      await b.until(`!!document.querySelector('[data-history-print-menu]')`);
      const opened = await state(b);
      assert.equal(opened.expanded, 'true');
      if (scenario === 'enter_tab_esc') {
        await b.press('Tab');
        const tabbed = await state(b);
        assert.ok(tabbed.focus_in_menu, '② Tab으로 출력 선택지에 초점');
        assert.equal(await b.evaluate<string>(`return document.activeElement.dataset.historyPrintKind ?? ''`), 'full');
      } else assert.ok(opened.focus_on_button, '① 초점은 아직 버튼');
      await b.press('Escape');
      // 메뉴가 닫히거나(기대) 창이 닫힐 때(수정 전 동작)까지
      await b.until(`!document.querySelector('[data-history-print-menu]') || !document.querySelector('dialog[open]')`, 5000);
      const after = await state(b);
      assert.equal(after.dialog_open, true, `${scenario}: 상세 창 유지`);
      assert.equal(after.detail, before.detail, `${scenario}: 같은 이력 상세`);
      assert.equal(after.menu, false, `${scenario}: 메뉴 닫힘`);
      assert.equal(after.expanded, 'false');
      assert.equal(after.focus_on_button, true, `${scenario}: ‘PDF 출력’ 버튼으로 초점`);
      assert.ok(after.filter.startsWith('판정 대기'), `${scenario}: 필터 유지(${after.filter})`);
      assert.equal(after.frames, 0, `${scenario}: 인쇄 틀 0`);
      assert.equal(after.printed, 0, `${scenario}: print() 0회`);
      assert.equal(after.stored, before.stored, `${scenario}: 가짜 DB·결과 저장 요청·올리기 기록 변화 0`);
      // 메뉴가 닫힌 뒤의 Esc: 기존처럼 상세 창을 닫는다
      await b.press('Escape');
      await b.until(`!document.querySelector('dialog[open]')`, 5000);
      const closed = await state(b);
      assert.equal(closed.dialog_open, false, `${scenario}: 두 번째 Esc로 창 닫힘`);
      assert.equal(closed.printed, 0);
      assert.equal(closed.stored, before.stored, `${scenario}: 닫은 뒤에도 저장 요청 0`);
      // dialog close 이벤트(비동기)에서 창을 연 버튼으로 초점이 돌아간다
      await b.until(`document.activeElement === document.querySelector('[data-history-open]')`, 5000);
    }
  } finally { b.close(); }
});

async function print_kind(b: Browser, kind: 'full' | 'checklist') {
  await watch_print(b);
  return b.evaluate<{ html: string; printed: number; stored_same: boolean }>(`${H} const s = stored();
    print_button().click(); (await until(() => document.querySelector('[data-history-print-kind="${kind}"]'))).click();
    await until(() => window.__print_docs.length === 1); await until(() => !document.getElementById(${JSON.stringify(history_print_frame_id)}), 5000);
    return { html: window.__print_docs[0], printed: window.__printed, stored_same: stored() === s };`);
}
async function to_pdf(page: Browser, html: string, name: string) {
  const file = path.join(out, `${name}.html`);
  writeFileSync(file, html);
  await page.open(pathToFileURL(file).href);
  const pdf = await page.print_pdf();
  writeFileSync(path.join(out, `${name}.pdf`), pdf);
  const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: false });
  return { pages: totalPages, text: (text as string[]).join('\n') };
}
const html_text = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

test('화면의 ‘PDF 출력’으로 만든 실제 PDF: 프랑스 COMP 겹침 설명, 싱가포르 출처 근거 위치·주의사항(A·B·예전)', { skip, timeout: 400000 }, async () => {
  mkdirSync(out, { recursive: true });
  const b = await launch_browser(9602);
  const page = await launch_browser(9603);
  const pages: Record<string, number> = {};
  try {
    await b.viewport(1280, 900);
    await seed(b);
    const pdfs: Record<string, string> = {};
    const docs: Record<string, string> = {};
    for (const [record, tag] of [[records[0], 'fr_mixed'], [records[1], 'fr_both'], [records[2], 'sg_a'], [records[3], 'sg_b'], [records[4], 'sg_old']] as const) {
      await open_item(b, record.title);
      for (const kind of ['full', 'checklist'] as const) {
        const result = await print_kind(b, kind);
        assert.equal(result.printed, 1, `${tag} ${kind}: print() 1회`);
        assert.ok(result.stored_same, `${tag} ${kind}: 저장 요청 0`);
        docs[`${tag}_${kind}`] = html_text(result.html);
        const pdf = await to_pdf(page, result.html, `detail_${tag}_${kind}`);
        pages[`${tag}_${kind}`] = pdf.pages;
        pdfs[`${tag}_${kind}`] = pdf.text;
      }
    }
    for (const kind of ['full', 'checklist']) {
      // 1. 프랑스 COMP
      const mixed = pdfs[`fr_mixed_${kind}`];
      const s = squeeze(mixed);
      const counts = squeeze('전체 10건 · 필수 7 · 판정 대기 4 · 해당 없음 0 · 저장된 전체 항목을 펼쳐 출력했어요(이력 화면의 필터·접힘과 무관).');
      assert.ok(s.includes(counts + squeeze(COMP_NOTE)), `${kind}: 건수 요약 바로 다음 설명`);
      assert.equal(count(mixed, COMP_NOTE), 1);
      // COMP 서류 이름: PDF 글자 수 = 인쇄 문서 글자 수(문서에는 행 머리줄 한 번 — 단위 시험), 설명 줄 때문에 늘지 않는다
      const comp_name = 'EU 복합식품 반입 증명 (COMP·사적증명서·TRANSIT-COMP)';
      assert.equal(count(mixed, comp_name), count(docs[`fr_mixed_${kind}`], comp_name), `${kind}: COMP 이름 횟수 PDF = 문서`);
      assert.equal(count(docs[`fr_mixed_${kind}`].slice(docs[`fr_mixed_${kind}`].indexOf('서류·절차 체크리스트')), comp_name), 1, `${kind}: 서류 목록에서 COMP 행 한 번`);
      assert.ok(s.includes(squeeze('냉장 크림 소스 봉지')) && s.includes(squeeze('상온 치즈 분말 봉지')));
      assert.ok(!squeeze(pdfs[`fr_both_${kind}`]).includes(squeeze('모두 포함됩니다')), `${kind}: 겹침 없는 이력은 설명 없음`);
      // 2. 싱가포르 출처
      const a = squeeze(pdfs[`sg_a_${kind}`]);
      const at = a.indexOf(squeeze(approved_title));
      assert.ok(at > 0);
      const after_a = a.slice(at, at + 600);
      assert.ok(after_a.includes(squeeze(`근거 위치 ${A.section}확인 시 주의사항 ${A.note}`)), `${kind}: A 출처 바로 아래 근거 위치·주의사항`);
      assert.ok(!a.includes(squeeze(B.section)) && !a.includes(squeeze('B 저장 당시 주의사항')), `${kind}: A에 B 문구 없음`);
      const bb = squeeze(pdfs[`sg_b_${kind}`]);
      const bt = bb.indexOf(squeeze(approved_title));
      assert.ok(bb.slice(bt).startsWith(squeeze(approved_title)) && bb.slice(bt, bt + 3000).includes(squeeze(`근거 위치 ${B.section}확인 시 주의사항 ${B.note}`)), `${kind}: B 긴 주의사항 끝까지`);
      assert.ok(!bb.includes(squeeze(A.section)) && !bb.includes(squeeze(A.note)), `${kind}: B에 A 문구 없음`);
      const old = squeeze(pdfs[`sg_old_${kind}`]);
      assert.ok(old.includes(squeeze(approved_title)) && !old.includes('근거위치') && !old.includes('확인시주의사항'), `${kind}: 예전 이력은 라벨 없음`);
      for (const text of Object.values(pdfs)) assert.match(squeeze(text), /끝$/);
    }
  } finally {
    b.close(); page.close();
    writeFileSync(path.join(out, 'detail_pages.json'), JSON.stringify(pages));
  }
});
