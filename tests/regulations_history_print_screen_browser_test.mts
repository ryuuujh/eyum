// 이력 ‘PDF 출력’ = 공유용 ‘수출 준비 서류 목록’(2026-12-09 5차) — 격리 브라우저 시험.
//   ① 같은 이력은 화면 필터·펼침을 바꿔도 같은 목록: 싱가포르 A·프랑스 COMP 혼합 이력을 상세로 열고
//      처음 상태 / 모든 행 접기 / 모든 행 펼치기 / 필터 ‘필수’ / 필터 ‘판정 대기’ 각각 ‘PDF 출력’ → 인쇄 틀 문서가 모두 같다(화면 상태는 그대로 유지).
//   ② 실제 PDF(Chrome 인쇄 엔진, A4 세로): CI·PL 모두, 진행 표시 없음, 한글 글자 추출, 쪽 수. 예시 PDF를 REG_PRINT_OUT(없으면 임시 폴더)에 남긴다.
//   ③ 긴 목록(가상 이력 · 필수 60행): 글자 크기 그대로 여러 쪽, 쪽마다 열 제목 반복, 모든 행 한 번씩.
// 이력은 가상 스냅샷을 격리 화면의 localStorage 가짜 Supabase(eyum_fake_db)에 넣어 만든다. 실제 팀 DB·Storage·기업 원본 없음.
// REG_BROWSER_URL=http://localhost:3967 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_screen_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { extractImages, extractText, getDocumentProxy } from 'unpdf';
import { chrome_path, launch_browser } from './browser_cdp.mts';
import { export_list, history_print_frame_id, history_print_html } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { fr_both_snapshot, fr_mixed_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const out = process.env.REG_PRINT_OUT ?? path.join(tmpdir(), 'eyum_history_print');
type Browser = Awaited<ReturnType<typeof launch_browser>>;

const records: { id: string; name: string; title: string; saved_at: string; snapshot: ReviewSnapshot }[] = [
  { id: 'rec-sg-a', name: 'sg', title: '싱가포르 · 선적 전 서류 검토', saved_at: '2026-12-11T06:20:00.000Z', snapshot: sg_ready_snapshot('A') },
  { id: 'rec-fr', name: 'fr', title: '프랑스 · 복합식품 봉지별 검토', saved_at: '2026-12-09T07:40:00.000Z', snapshot: fr_mixed_snapshot() },
  { id: 'rec-fr-both', name: 'fr_both', title: '프랑스 복합식품 검토 · 냉장 크림 소스와 상온 치즈 분말 봉지의 공식 증명서와 사적증명서, 사전통지와 국경검사 서류를 함께 확인한 기록 · 현지 수입자 및 통관 대리인 협의 반영, 포장 단위별 수입 요건 최종 검토',
    saved_at: '2026-12-09T08:40:00.000Z', snapshot: fr_both_snapshot() },
];
const squeeze = (text: string) => text.replace(/\s+/g, '');

const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const detail = () => document.querySelector('[data-history-detail]');
  const filter_buttons = () => [...(detail()?.querySelectorAll('[aria-label="적용 상태 필터"] button') ?? [])];
  const filter_now = () => filter_buttons().find((x) => x.getAttribute('aria-pressed') === 'true')?.innerText ?? '';
  const pick = async (label) => { filter_buttons().find((x) => x.innerText.startsWith(label)).click(); await until(() => filter_now().startsWith(label)); };
  const view = () => ({ filter: filter_now(), rows: [...detail().querySelectorAll('[data-row-line]')].map((x) => x.dataset.rowLine).join(','),
    open: [...detail().querySelectorAll('details[data-row][open]')].map((x) => x.dataset.row).join(',') });
  const stored = () => JSON.stringify(['eyum_fake_db', 'eyum_fake_result_requests', 'eyum_fake_uploads'].map((k) => localStorage.getItem(k)));
`;
async function seed(b: Browser) {
  const rows = records.map((item) => ({
    owner_id: 'demo-a', id: item.id, request_id: item.id, product_code: item.snapshot.product.code, product_name: item.snapshot.product.name,
    country_code: item.snapshot.country.code.toUpperCase(), pending_count: item.snapshot.pending_count,
    saved_at: item.saved_at, snapshot: item.snapshot, snapshot_version: 1, title: item.title,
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
    item.querySelector('[data-history-item-open]').click(); await until(() => document.querySelector('[data-history-print]') && filter_buttons().length); return 1;`);
}
// 화면 상태를 바꾼 뒤 ‘PDF 출력’ 한 번 → 인쇄 틀 문서와 인쇄 전·후 화면 상태(print()는 헤드리스라 세는 것으로 바꾼다)
async function print_in(b: Browser, setup: string) {
  return b.evaluate<{ html: string; printed: number; stored_same: boolean; before: object; after: object }>(`${H}
    ${setup}
    await wait(150);
    const before = view(); const s = stored();
    window.__docs = []; window.__printed = 0;
    const mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.id === ${JSON.stringify(history_print_frame_id)}) {
      window.__docs.push(n.srcdoc); n.contentWindow.print = () => { window.__printed += 1; };
    } });
    mo.observe(document.querySelector('dialog[open]'), { subtree: true, childList: true });
    document.querySelector('[data-history-print]').click();
    await until(() => window.__docs.length === 1 && window.__printed === 1);
    await until(() => !document.getElementById(${JSON.stringify(history_print_frame_id)}), 5000);
    mo.disconnect();
    return { html: window.__docs[0], printed: window.__printed, stored_same: stored() === s, before, after: view() };`);
}
// 인쇄 틀과 같은 조건: 화면과 같은 출처 문서에 같은 인쇄 문서를 쓰고(Pretendard를 같은 출처에서 받음) 글꼴을 기다린 뒤 PDF로 저장.
// (file:// 로 열면 다른 출처라 글꼴이 막혀 맑은 고딕으로 찍힌다.)
async function to_pdf(page: Browser, html: string, name: string) {
  writeFileSync(path.join(out, `${name}.html`), html);
  await page.open(`${base}/fonts/pretendard/LICENSE.txt`);
  const loaded = await page.evaluate<string[]>(`document.open(); document.write(${JSON.stringify(html)}); document.close();
    const logo = document.querySelector('img[data-print-logo]');
    await logo.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 25;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(logo, 0, 0, 100, 25);
    const alpha = (x, y) => ctx.getImageData(x, y, 1, 1).data[3];
    if (alpha(0, 0) !== 0 || alpha(23, 12) !== 0 || alpha(4, 12) < 250) throw Error('워드마크 바깥·콜론 사이 투명도 또는 글자 불투명도 오류');
    await Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(w + ' 10pt Pretendard', '가나다')));
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'Pretendard').map((f) => f.status);`);
  assert.deepEqual([...new Set(loaded)], ['loaded'], `${name}: Pretendard 불러옴`);
  const pdf = await page.print_pdf();
  writeFileSync(path.join(out, `${name}.pdf`), pdf);
  const proxy = await getDocumentProxy(new Uint8Array(pdf));
  await check_page_bounds(proxy, name);
  const { text, totalPages } = await extractText(proxy, { mergePages: false });
  const sizes = await page.evaluate<string[]>(`return [...new Set([...document.querySelectorAll('tbody.single th, tbody.single td, tr.sub th, tr.sub td')].map((x) => getComputedStyle(x).fontSize))];`);
  // 글자를 실제로 그린 글꼴(문서의 모든 글자 요소, 한글 포함). PDF 안 가변 글꼴은 이름 없는 Type3이고,
  // 대체 글꼴(맑은 고딕 등)로 찍히면 /BaseFont 이름이 PDF에 남으므로 그것도 0개인지 본다.
  const fonts = await page.platform_fonts('h1, dt, dd, p, th, td, h2, li, small, b, span');
  const named = [...new Set([...pdf.toString('latin1').matchAll(/\/BaseFont\s*\/(?:[A-Z]{6}\+)?([\w-]+)/g)].map((m) => m[1]))];
  assert.deepEqual(named, [], `${name}: PDF에 이름 있는 대체 글꼴 없음`);
  return { pages: totalPages, text: text as string[], sizes, fonts };
}
// A4 세로 페이지의 실제 글자 좌표를 확인한다. 글꼴의 소수점 반올림은 1pt까지 허용한다.
async function check_page_bounds(proxy: Awaited<ReturnType<typeof getDocumentProxy>>, name: string) {
  for (let index = 1; index <= proxy.numPages; index++) {
    const pdf_page = await proxy.getPage(index);
    const [, , width, height] = pdf_page.view;
    assert.ok(Math.abs(width - 595.3) < 1 && Math.abs(height - 841.9) < 1, name + ': A4 세로');
    const images = await extractImages(proxy, index);
    assert.equal(images.length, index === 1 ? 1 : 0, name + ': 첫 페이지에만 워드마크 이미지 한 개');
    const items = (await pdf_page.getTextContent()).items;
    let footer = '';
    let has_body = false;
    for (const item of items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const [, , , , x, y] = item.transform;
      if (y < 15 * 72 / 25.4) footer += item.str;
      else has_body = true;
      assert.ok(x >= -1 && x + item.width <= width + 1 && y >= -1 && y + item.height <= height + 1,
        name + ' ' + index + '쪽 글자 범위: ' + item.str);
    }
    const counter = String(index).padStart(2, '0') + '/' + String(proxy.numPages).padStart(2, '0');
    assert.ok(has_body && squeeze(footer).includes(counter), name + ': 본문과 쪽 번호 ' + counter);
  }
}

const states: { name: string; setup: string }[] = [
  { name: '처음 상태', setup: '' },
  { name: '모든 행 접기', setup: `for (const d of detail().querySelectorAll('details[data-row]')) d.open = false;` },
  { name: '모든 행 펼치기', setup: `for (const d of detail().querySelectorAll('details[data-row]')) d.open = true;` },
  { name: '필터 필수', setup: `await pick('필수');` },
  { name: '필터 판정 대기 + 하나만 펼침', setup: `await pick('판정 대기'); detail().querySelectorAll('details[data-row]').forEach((d, i) => { d.open = i === 0; });` },
];

test('수출 준비 서류 목록: 화면 필터·펼침과 무관하게 같은 목록, 싱가포르·프랑스 예시 PDF, 긴 목록의 쪽 나눔', { skip, timeout: 600000 }, async () => {
  mkdirSync(out, { recursive: true });
  const b = await launch_browser(9631);
  const page = await launch_browser(9632);
  const pages: Record<string, number> = {};
  const fonts: Record<string, Record<string, number>> = {};
  const sizes: Record<string, string[]> = {};
  // 여러 쪽 목록: 쪽마다 열 제목, 가상 서류 누락·중복 없음
  const check_rows = (pdf: Awaited<ReturnType<typeof to_pdf>>, name: string, labels: string[]) => {
    for (const [index, page_text] of pdf.text.entries()) {
      if (index > 0 && !squeeze(page_text).includes(squeeze('가상 서류'))) continue;
      assert.ok(squeeze(page_text).includes(squeeze('준비할 서류 담당자 준비 시점')), `${name} ${index + 1}쪽 열 제목`);
    }
    const all = squeeze(pdf.text.join(''));
    for (const label of labels) assert.equal(all.split(squeeze(label)).length - 1, 1, `${name}: ${label} 한 번`);
  };
  let printed_doc = '';
  try {
    await b.viewport(1280, 1000);
    await seed(b);
    for (const record of records) {
      await open_item(b, record.title);
      const docs: string[] = [];
      const views = new Set<string>();
      for (const state of states) {
        const printed = await print_in(b, state.setup);
        assert.equal(printed.printed, 1, `${record.name} ${state.name}: print() 1회`);
        assert.ok(printed.stored_same, `${record.name} ${state.name}: 저장 요청 0`);
        assert.deepEqual(printed.after, printed.before, `${record.name} ${state.name}: 인쇄 뒤 화면 필터·펼침 그대로`);
        views.add(JSON.stringify(printed.before));
        docs.push(printed.html);
      }
      assert.equal(views.size, states.length, `${record.name}: 전제 — 다섯 화면 상태가 서로 다르다`);
      for (const [index, html] of docs.entries()) assert.equal(html, docs[0], `${record.name}: ‘${states[index].name}’ 출력 = 처음 상태 출력`);
      // 이력 상세를 통해 출력한 머리말과 본문이 저장한 메타데이터·스냅샷으로 만든 문서와 일치한다.
      const body = (html: string) => html.slice(html.indexOf('<body'));
      const summary = { id: record.id, product_code: record.snapshot.product.code, product_name: record.snapshot.product.name,
        country: record.snapshot.country.code, pending_count: record.snapshot.pending_count, saved_at: record.saved_at, title: record.title };
      assert.equal(body(docs[0]), body(history_print_html(summary, record.snapshot)));

      printed_doc = docs[0];
      const pdf = await to_pdf(page, docs[0], `export_${record.name}`);
      pages[record.name] = pdf.pages;
      const text = squeeze(pdf.text.join(''));
      const first = squeeze(pdf.text[0]);
      const heading = squeeze(record.snapshot.country.name + ' 수출 준비 체크리스트');
      assert.ok(first.includes(heading) && first.indexOf(squeeze(record.title)) > first.indexOf(heading), record.name + ': 국가 제목 뒤 이력 제목');
      assert.doesNotMatch(first, /byhyeyum/i);
      const rule_date = docs[0].match(/<dd data-print-rule-date>([^<]+)<\/dd>/)?.[1];
      assert.ok(rule_date);
      const saved_date = new Date(record.saved_at).toLocaleDateString('sv-SE');
      for (const expected of [record.snapshot.product.name, '저장 일시', saved_date, '규칙 확인일(저장 당시)', rule_date]) {
        assert.ok(first.includes(squeeze(expected)), record.name + ': ' + expected);
      }
      // 항목을 줄이거나 말줄임해 한 쪽에 맞추는 회귀를 실제 출력에서 잡는다.
      const list = export_list(record.snapshot);
      assert.ok(text.includes(squeeze(list.official_note)), list.official_note);
      for (const group of list.sections) {
        assert.ok(text.includes(squeeze(group.title)), group.title);
        for (const item of group.items) {
          if (item.official) assert.ok(text.includes(squeeze(item.official)), item.official);
          if (item.kind === 'bundle') {
            assert.ok(text.includes(squeeze(item.name)), item.name);
            for (const value of [item.timing_note, item.split_note]) {
              if (value) assert.ok(text.includes(squeeze(value)), value);
            }
            for (const line of [...item.docs, ...item.tasks]) {
              for (const value of [line.name, line.owner]) assert.ok(text.includes(squeeze(value)), value);
              if (record.snapshot.country.code === 'sg' && line.timing !== '—')
                assert.ok(text.includes(squeeze(line.timing)), line.timing);
            }
          } else {
            for (const value of [item.line.name, item.line.owner, item.line.timing])
              assert.ok(text.includes(squeeze(value)), value);
          }
        }
      }
      for (const check of list.checks) {
        for (const value of [check.name, check.owner, check.why, check.official].filter((v): v is string => !!v))
          assert.ok(text.includes(squeeze(value)), value);
      }
      assert.ok(text.includes(squeeze('준비할 서류 담당자 준비 시점')));
      for (const name of ['상업송장 (CI)', '포장명세서 (PL)', '적용 여부 확인 필요']) assert.ok(text.includes(squeeze(name)), `${record.name}: ${name}`);
      for (const absent of ['완료', '✓', '/5', '.pdf', '해당 없음', '자료 확인일']) assert.ok(!text.includes(absent), `${record.name}: ${absent} 없음`);
      assert.equal(pdf.pages, 1, `${record.name}: 한 장`);
      if (record.name === 'fr_both') {
        const comp = record.snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'eu_comp')!;
        assert.deepEqual(comp.units?.map((unit) => unit.status), ['필수', '필수']);
        assert.equal([...record.title].length, 120, '최대 길이의 이력 제목');
        for (const doc of comp.documents!) assert.equal(text.split(squeeze(doc.name)).length - 1, 1, doc.name);
        const basic_at = text.indexOf(squeeze('기본 선적서류'));
        const table_at = text.indexOf(squeeze('준비할 서류 담당자 준비 시점'), basic_at);
        assert.ok(basic_at > text.indexOf(squeeze(comp.documents!.at(-1)!.name)) && table_at > basic_at);
        const last = record.snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'inspection')!;
        assert.ok(text.includes(squeeze(last.name)), '마지막 확인 항목까지 출력');
        assert.deepEqual(pdf.sizes, sizes.fr, '다른 프랑스 이력과 본문 글자 크기가 같다');
      }
      assert.ok(Object.keys(pdf.fonts).length > 0 && Object.keys(pdf.fonts).every((font) => /^Pretendard/.test(font)), `${record.name}: 글자를 그린 글꼴은 Pretendard만 — ${JSON.stringify(pdf.fonts)}`);
      fonts[record.name] = pdf.fonts;
      sizes[record.name] = pdf.sizes;
    }

    // 긴 목록: 필수 60행(가상) → 여러 쪽, 쪽마다 열 제목, 글자 크기 그대로, 행마다 한 번
    const long = sg_ready_snapshot('A');
    const ci = long.groups[1].rows[0];
    long.groups.push({ title: '가상 긴 목록', rows: Array.from({ length: 60 }, (_, i) => ({ ...ci, id: `long_${i + 1}`, name: `가상 서류 ${String(i + 1).padStart(2, '0')}호 · 쪽 나눔 확인`, owner: '가상 담당자', timing: '선적별' })) });
    // 실제 인쇄 문서와 같은 글꼴 선언(화면에서 읽은 @font-face)과 주소 기준을 넣는다
    const font = { css: /<style>([^]*?)<\/style>/.exec(printed_doc)![1], base_href: /<base href="([^"]*)">/.exec(printed_doc)![1].replace(/&amp;/g, '&') };
    const long_html = history_print_html({ product_name: '긴 목록 시험', country: 'sg', saved_at: '2026-12-09T00:00:00Z' } as never, long, font);
    const long_pdf = await to_pdf(page, long_html, 'export_long_list');
    pages.long_list = long_pdf.pages;
    assert.ok(long_pdf.pages >= 2, '여러 쪽');
    // 35행(가상, 7행마다 두 줄 이름): 머리말 로고 한 번, 서류 누락·중복 없음
    const rows35 = sg_ready_snapshot('A');
    rows35.groups.push({ title: '가상 긴 목록', rows: Array.from({ length: 35 }, (_, i) => ({ ...ci, id: `long_${i + 1}`, name: `가상 서류 ${i + 1}호${i % 7 === 0 ? ' · 긴 이름으로 두 줄이 되도록 설명을 덧붙인 가상 서류 이름 시험용 문구입니다 더 길게 늘려 줄바꿈' : ''}`, owner: '가상 담당자', timing: '선적별' })) });
    const rows35_pdf = await to_pdf(page, history_print_html({ product_name: '35행 시험', country: 'sg', saved_at: '2026-12-09T00:00:00Z' } as never, rows35, font), 'export_rows_35');
    pages.rows_35 = rows35_pdf.pages;
    assert.ok(rows35_pdf.pages >= 2, '35행 여러 쪽');
    check_rows(rows35_pdf, 'rows_35', Array.from({ length: 35 }, (_, i) => `가상 서류 ${i + 1}호`));
    assert.deepEqual(rows35_pdf.sizes.filter((size) => !sizes.sg.includes(size)), [], '35행도 글자 크기 그대로');
    check_rows(long_pdf, 'long_list', Array.from({ length: 60 }, (_, i) => '가상 서류 ' + String(i + 1).padStart(2, '0') + '호'));
    assert.deepEqual(long_pdf.sizes.filter((size) => !sizes.sg.includes(size)), [], '긴 목록도 한 장 문서와 같은 글자 크기(축소 없음)');
  } finally {
    b.close(); page.close();
    writeFileSync(path.join(out, 'export_pages.json'), JSON.stringify({ pages, fonts, sizes }));
  }
});
