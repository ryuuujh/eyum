// 이력 PDF 출력 보완(2026-12-09 2차) — 격리 브라우저 시험.
//   1. (2026-12-09 3차) ‘PDF 출력’ 한 번 = 체크리스트 인쇄 바로. 실제 Enter 키, 빠른 두 번 클릭 각각 메뉴 없이 인쇄 틀 1개·print() 1회,
//      같은 상세·필터 그대로·‘PDF 출력’ 버튼에 초점·가짜 DB와 요청 기록 변화 0. 이어서 실제 Esc → 상세 창 닫힘(메뉴용 Esc 시험은 메뉴와 함께 정리).
//   2. 화면의 ‘PDF 출력’으로 체크리스트를 실제 PDF로 만들고(Chrome Page.printToPDF) 글자를 뽑아 확인한다.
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

async function print_once(b: Browser) {
  await watch_print(b);
  return b.evaluate<{ html: string; printed: number; menu: boolean; stored_same: boolean }>(`${H} const s = stored();
    print_button().click();
    await until(() => window.__print_docs.length === 1 && window.__printed === 1); await until(() => !document.getElementById(${JSON.stringify(history_print_frame_id)}), 5000);
    return { html: window.__print_docs[0], printed: window.__printed, menu: !!document.querySelector('[data-history-print-menu],[data-history-print-kind]'), stored_same: stored() === s };`);
}
async function to_pdf(page: Browser, html: string, name: string) {
  const file = path.join(out, `${name}.html`);
  writeFileSync(file, html);
  await page.open(pathToFileURL(file).href);
  const pdf = await page.print_pdf();
  writeFileSync(path.join(out, `${name}.pdf`), pdf);
  const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: false });
  // 한 출처의 주의사항이 다음 쪽에 이어질 때 삽입되는 상세 표 머리글만 제외하고 전문을 대조한다.
  const pages = (text as string[]).map((page_text, index) => index === 0 ? page_text
    : page_text.replace(/^서류·항목 규제 판정 담당자 준비 상태\r?\n/, ''));
  return { pages: totalPages, text: pages.join('\n') };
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
      const kind = 'checklist';
      {
        const result = await print_once(b);
        assert.equal(result.printed, 1, `${tag}: print() 1회`);
        assert.equal(result.menu, false, `${tag}: 메뉴 없음`);
        assert.ok(result.stored_same, `${tag}: 저장 요청 0`);
        docs[`${tag}_${kind}`] = html_text(result.html);
        // 수정 전 문서와 비교할 수 있게 받은 문서와 그 이력을 남긴다(시험 밖 비교 스크립트용)
        const row = await b.evaluate<unknown>(`return JSON.parse(localStorage.getItem('eyum_fake_db')).regulation_review_results.find((x) => x.id === ${JSON.stringify(record.id)});`);
        writeFileSync(path.join(out, `detail_${tag}_record.json`), JSON.stringify(row));
        const pdf = await to_pdf(page, result.html, `detail_${tag}_${kind}`);
        pages[`${tag}_${kind}`] = pdf.pages;
        pdfs[`${tag}_${kind}`] = pdf.text;
      }
    }
    for (const kind of ['checklist']) {
      // 1. 프랑스 COMP
      const mixed = pdfs[`fr_mixed_${kind}`];
      const s = squeeze(mixed);
      const counts = squeeze('전체 10건 · 필수 7 · 판정 대기 4 · 해당 없음 0');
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
