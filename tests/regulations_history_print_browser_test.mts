// 내 검토 이력 ‘PDF 출력’ — 격리 브라우저에서 실제 화면으로 이력 A·B를 만들고, A·B 상세에서 두 종류 PDF를 만든다(2026-12-09).
//   1. 같은 제품·국가(싱가포르, 예시 데이터 ‘테스트 떡볶이’)로 A 저장: ② 첫 질문 ‘있어요’(후속 질문 미답), ③ CI 준비 완료 체크, CI 증빙 ‘A_상업송장_v1.pdf’.
//      B 저장: ② 답 ‘없어요’로 변경, ③ CI 해제·PL 체크, CI 증빙을 ‘B_상업송장_교체본.pdf’로 교체, 다른 제목.
//   2. 이력에서 A를 열고 필터 ‘필수’·행 하나 접기 → ‘PDF 출력’ 한 번(마우스 클릭 / 초점 두고 실제 Enter / 실제 Space, 2026-12-09 3차: 종류 선택 없음).
//      매번 출력 종류 메뉴 없이 인쇄 틀(iframe) 1개·그 틀의 print() 1번, 인쇄 뒤 같은 A 상세·필터 그대로, ‘PDF 출력’ 버튼에 초점, 결과 저장 요청 0건.
//   3. 인쇄 틀의 문서를 Chrome 인쇄 엔진(Page.printToPDF, 문서의 A4 @page)으로 PDF로 만들고 pdf.js(unpdf)로 글자를 뽑아 항목·순서·A/B 값 분리를 확인한다.
//      B도 열어 출력하고 A 값이 없는지 본다. 끝으로 상세에서 Esc → 이력 창 닫힘. PDF는 REG_PRINT_OUT(없으면 임시 폴더)에 남긴다.
// 필요: REG_BROWSER_URL(격리 화면, regulations_result_title_browser_test.mts와 같은 가짜 계정·localStorage 가짜 Supabase. Storage 올리기는 성공으로 답해야 함)과 Chrome.
// REG_BROWSER_URL=http://localhost:3931 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { extractText, getDocumentProxy } from 'unpdf';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const out = process.env.REG_PRINT_OUT ?? path.join(tmpdir(), 'eyum_history_print');
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const title_a = '이력 A · 바이어 1차 검토';
const title_b = '이력 B · 회신 반영';
const file_a = 'A_상업송장_v1.pdf';
const file_b = 'B_상업송장_교체본.pdf';
const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const save_btn = () => document.getElementById('review_save_result');
  const note = () => document.querySelector('[data-result-note]')?.innerText ?? '';
  const cb = (k) => document.querySelector('#review_result [data-ready-item="' + k + '"] input');
  const requests = () => JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]');
  const detail = () => document.querySelector('[data-history-detail]');
`;
// 탭이 보이고, 켜져 있고, React가 붙은 뒤 한 번 누르고 그 단계 본문이 보일 때까지 기다린다(고정 시간 대기 없음).
async function step(b: Browser, stage: 'traits' | 'result') {
  const id = `step_tab_${stage}`;
  await b.until(`(() => { const t = document.getElementById('${id}'); return t && !t.disabled && t.getBoundingClientRect().width > 0
    && Object.keys(t).some((k) => k.startsWith('__reactProps$')) && !document.body.innerText.includes('진행 상태를 불러오는 중'); })()`, 90000);
  await b.evaluate(`const t = document.getElementById('${id}'); if (t.getAttribute('aria-selected') !== 'true') t.click(); return 1;`);
  await b.until(`document.getElementById('${id}').getAttribute('aria-selected') === 'true' && document.getElementById('review_${stage}')?.getBoundingClientRect().height > 0`);
}
async function answer_first(b: Browser, value: 'yes' | 'no') {
  await step(b, 'traits');
  await b.until(`document.querySelector('#review_traits input[type=radio][name^="animal_"][value=${value}]')`);
  await b.evaluate(`document.querySelector('#review_traits input[type=radio][name^="animal_"][value=${value}]').click(); return 1;`);
  await b.until(`document.querySelector('#review_traits input[type=radio][name^="animal_"][value=${value}]').checked`);
}
async function set_ready(b: Browser, key: string, value: boolean) {
  await b.evaluate(`${H} if (cb('${key}').checked !== ${value}) cb('${key}').click(); await until(() => cb('${key}').checked === ${value}); return 1;`);
}
async function attach(b: Browser, file: string) {
  await b.set_files('#review_result [data-evidence="ci"] input[type=file]', [path.join(out, 'files', file)]);
  // 올리기가 끝나 파일 열기 버튼이 생기고 저장 버튼이 다시 켜질 때까지(‘올리는 중’ 글자로 판단하지 않는다)
  await b.until(`document.querySelector('#review_result [data-evidence="ci"] [data-evidence-open]')?.title === ${JSON.stringify(file)}
    && !document.getElementById('review_save_result').disabled`);
}
async function save(b: Browser, title: string, count: number) {
  await b.evaluate(`${H} save_btn().click(); const input = await until(() => document.querySelector('[data-result-title-form] input'));
    input.focus(); input.select(); return 1;`);
  await b.insert_text(title);
  await b.evaluate(`${H} document.querySelector('[data-result-title-submit]').click(); await until(() => note().startsWith('저장됨') && requests().length === ${count}); return 1;`);
}
// 이력 창에서 제목으로 항목을 연다.
async function open_item(b: Browser, title: string) {
  await b.evaluate(`${H} if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click();
    if (detail()) document.querySelector('[data-history-back]').click();
    const item = await until(() => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === ${JSON.stringify(title)}));
    item.click(); await until(() => detail()?.querySelector('[data-history-print]')); return 1;`);
}
// ‘PDF 출력’ 한 번(마우스 클릭 또는 초점을 두고 Enter/Space 실제 키) → 바로 체크리스트 인쇄. 인쇄 틀의 문서와 print() 호출 수,
// 그동안 출력 종류 메뉴가 한 번이라도 생겼는지, 인쇄 뒤 화면 상태를 돌려준다.
type Printed = { html: string; printed: number; frames: number; menu_seen: boolean; expanded: boolean; detail: string; filter: string; focus: boolean;
  frame_left: boolean; requests: number; title_back: boolean };
async function print_once(b: Browser, how: 'click' | 'Enter' | ' ') {
  await b.evaluate(`${H}
    window.__before_title = document.title; window.__before_detail = detail().dataset.historyDetail;
    window.__print_docs = []; window.__printed = 0; window.__menu_seen = false;
    window.__mo?.disconnect();
    window.__mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType === 1 && (n.matches('[data-history-print-menu],[data-history-print-kind]') || n.querySelector('[data-history-print-menu],[data-history-print-kind]'))) window.__menu_seen = true;
      if (n.id === 'regulation_history_print_frame') {
        window.__print_docs.push(n.srcdoc);
        // 시험 전용: 인쇄 틀의 print()를 세는 것으로 바꾼다(헤드리스에는 인쇄 창이 없다). 저장·취소는 사람 확인 항목.
        n.contentWindow.print = () => { window.__printed += 1; };
      }
    } });
    window.__mo.observe(document.querySelector('dialog[open]'), { subtree: true, childList: true });
    document.querySelector('[data-history-print]').focus(); return 1;`);
  if (how === 'click') await b.evaluate(`document.querySelector('[data-history-print]').click(); return 1;`);
  else await b.press(how);
  return b.evaluate<Printed>(`${H}
    await until(() => window.__print_docs.length >= 1 && window.__printed >= 1);
    await until(() => !document.getElementById('regulation_history_print_frame'), 5000);
    await wait(300); // 늦게 생기는 두 번째 인쇄·메뉴가 없는지 잠시 더 본다
    window.__mo.disconnect();
    const button = document.querySelector('[data-history-print]');
    return { html: window.__print_docs[0], printed: window.__printed, frames: window.__print_docs.length, menu_seen: window.__menu_seen || !!document.querySelector('[data-history-print-menu],[data-history-print-kind]'),
      expanded: button.hasAttribute('aria-expanded'), detail: detail()?.dataset.historyDetail === window.__before_detail ? window.__before_detail : 'changed',
      filter: [...detail().querySelectorAll('[aria-label="적용 상태 필터"] button')].find((x) => x.getAttribute('aria-pressed') === 'true')?.innerText ?? '',
      focus: document.activeElement === button, frame_left: !!document.getElementById('regulation_history_print_frame'),
      requests: requests().length, title_back: document.title === window.__before_title };`);
}
function check_printed(name: string, result: Printed, filter: RegExp) {
  assert.equal(result.printed, 1, `${name}: print() 1번`);
  assert.equal(result.frames, 1, `${name}: 인쇄 틀 1개`);
  assert.equal(result.menu_seen, false, `${name}: 출력 종류 메뉴 없음`);
  assert.equal(result.expanded, false, `${name}: 버튼에 aria-expanded 없음`);
  assert.notEqual(result.detail, 'changed', `${name}: 같은 상세로 돌아옴`);
  assert.match(result.filter, filter, `${name}: 화면 필터 그대로`);
  assert.equal(result.focus, true, `${name}: ‘PDF 출력’ 버튼에 초점`);
  assert.equal(result.frame_left, false, `${name}: 인쇄 틀 정리`);
  assert.equal(result.title_back, true, `${name}: 탭 제목 되돌림`);
  assert.equal(result.requests, 2, `${name}: 결과 저장 요청 추가 0건`);
}
const html_text = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
async function to_pdf(b: Browser, html: string, name: string) {
  const file = path.join(out, `${name}.html`);
  writeFileSync(file, html);
  await b.open(pathToFileURL(file).href);
  const pdf = await b.print_pdf();
  writeFileSync(path.join(out, `${name}.pdf`), pdf);
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { text, totalPages } = await extractText(doc, { mergePages: false });
  return { pages: totalPages, text: (text as string[]).map((page) => page.replace(/\s+/g, ' ')), all: (text as string[]).join(' ').replace(/\s+/g, ' ') };
}
function in_order(text: string, parts: string[]) {
  let at = -1;
  for (const part of parts) { const next = text.indexOf(part, at + 1); assert.ok(next > at, `순서: ‘${part}’ (앞 위치 ${at}, 찾은 위치 ${next})`); at = next; }
}

test('이력 A·B를 화면으로 만들고 ‘PDF 출력’ 한 번(클릭·Enter·Space)으로 바로 체크리스트 인쇄, A·B PDF를 실제로 만든다', { skip, timeout: 300000 }, async () => {
  mkdirSync(path.join(out, 'files'), { recursive: true });
  writeFileSync(path.join(out, 'files', file_a), '%PDF-1.4\n% virtual A\n');
  writeFileSync(path.join(out, 'files', file_b), '%PDF-1.4\n% virtual B\n');
  const b = await launch_browser(9581);
  try {
    await b.viewport(1280, 900);
    await b.open(`${base}/regulations?country=sg&demo_user=a`);
    // A
    await answer_first(b, 'yes');
    await step(b, 'result');
    await set_ready(b, 'ci', true);
    await set_ready(b, 'pl', false);
    await attach(b, file_a);
    await save(b, title_a, 1);
    // B: 답·준비 체크·증빙 파일명 변경, 다른 제목
    await answer_first(b, 'no');
    await step(b, 'result');
    await set_ready(b, 'ci', false);
    await set_ready(b, 'pl', true);
    await attach(b, file_b);
    await save(b, title_b, 2);

    // A 상세: 필터 ‘필수’, 펼쳐 있던 행 하나 접기
    await open_item(b, title_a);
    const shown = await b.evaluate<{ rows: number; open_before: number; open_after: number; title: string }>(`${H}
      const d = detail(); const rows_all = d.querySelectorAll('[data-row]').length;
      // 전체에서 펼쳐 있던 행(답이 필요한 질문이 있는 행 등)을 접고, 필터를 ‘필수’로 바꾼다.
      const open_before = d.querySelectorAll('details[data-row][open]').length;
      d.querySelector('details[data-row][open] > summary').click(); await wait(150);
      const open_after = d.querySelectorAll('details[data-row][open]').length;
      [...d.querySelectorAll('[aria-label="적용 상태 필터"] button')].find((x) => x.innerText.startsWith('필수')).click(); await wait(150);
      return { rows: d.querySelectorAll('[data-row]').length < rows_all ? d.querySelectorAll('[data-row]').length : -1, open_before,
        open_after, title: d.querySelector('[data-history-title]').innerText };`);
    assert.equal(shown.title, title_a);
    assert.ok(shown.rows > 0, '필터로 일부 행만 보임');
    assert.equal(shown.open_after, shown.open_before - 1, '행 하나 접음');

    // 마우스 클릭, 키보드 Enter, 키보드 Space 각각 ‘PDF 출력’ 한 번
    const clicked = await print_once(b, 'click');
    check_printed('클릭', clicked, /^필수/);
    const entered = await print_once(b, 'Enter');
    check_printed('Enter', entered, /^필수/);
    const spaced = await print_once(b, ' ');
    check_printed('Space', spaced, /^필수/);
    // 세 번 모두 같은 문서(출력 시각 줄 제외)
    const no_time = (html: string) => html.replace(/출력 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/, '');
    assert.equal(no_time(entered.html), no_time(clicked.html));
    assert.equal(no_time(spaced.html), no_time(clicked.html));
    await open_item(b, title_b);
    const b_print = await print_once(b, 'click');
    check_printed('B 클릭', b_print, /^전체/);

    // 저장 당시 준비 상태: A는 CI 완료·PL 미완료, B는 CI 미완료·PL 완료
    const ready = (html: string, id: string) => html_text(html.match(new RegExp(`data-print-row="${id}">([^]*?)</tr>`))![1]).trim();
    assert.match(ready(clicked.html, 'ci'), /✓ 완료$/); assert.match(ready(clicked.html, 'pl'), /미완료$/);
    assert.match(ready(b_print.html, 'ci'), /미완료$/); assert.match(ready(b_print.html, 'pl'), /✓ 완료$/);

    // 상세에서 Esc: 이력 창이 닫히고 창을 연 버튼으로 초점(PDF 만들기 전에 — to_pdf가 같은 창에서 파일을 연다)
    await b.evaluate(`document.querySelector('[data-history-print]').focus(); return 1;`);
    await b.press('Escape');
    await b.until(`!document.querySelector('dialog[open]')`, 5000);
    await b.until(`document.activeElement === document.querySelector('[data-history-open]')`, 5000);
    assert.equal(await b.evaluate<number>(`return JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]').length`), 2, 'Esc로 닫아도 저장 요청 0');
    // 실제 PDF
    const pa = await to_pdf(b, clicked.html, 'history_A_checklist');
    const pb = await to_pdf(b, b_print.html, 'history_B_checklist');
    writeFileSync(path.join(out, 'pages.json'), JSON.stringify({ A_checklist: pa.pages, B_checklist: pb.pages }));
    for (const [pdf, title] of [[pa, title_a], [pb, title_b]] as const) {
      const first = pdf.text[0];
      assert.ok(first.includes(title), '첫 쪽에 선택한 이력 제목');
      assert.ok(first.includes('상업송장 (CI)') && first.includes('포장명세서 (PL)'), '첫 쪽에서 CI·PL을 바로 찾을 수 있음');
    }
    // A: 상단 정보 다음 바로 ③. ③ 안의 검토에 사용한 정보·판단 근거는 있고 ①·② 독립 섹션은 없다
    in_order(pa.all, [title_a, '제품명', '테스트 떡볶이', '수출국', '싱가포르', '저장 일시', '체크리스트', '남은 확인 사항', '검토에 사용한 정보', '판단 근거',
      '서류·절차 체크리스트', '상업송장 (CI)', '필수', '완료', file_a]);
    for (const absent of ['1차 스크리닝', '2차 스크리닝', '검토에 사용한 답변', '제품 관리에서 가져온 정보', '전체 검토 보고서', title_b, file_b])
      assert.ok(!pa.all.includes(absent), `A PDF에 없음: ${absent}`);
    assert.ok(pa.all.includes('포장명세서 (PL)'));
    assert.ok(pa.all.includes('판정 대기'), 'A PDF: 판정 대기 행 포함(화면 필터 ‘필수’·접은 행과 무관)');
    // B: B 값만
    assert.ok(pb.all.includes(title_b) && pb.all.includes(file_b), 'B 제목·파일명');
    for (const value of [title_a, file_a]) assert.ok(!pb.all.includes(value), `B PDF: A 값 없음 ${value}`);
    // 마지막 쪽에 끝 표시(마지막 서류 뒤) — 잘리지 않고 끝까지 출력
    for (const doc of [pa, pb]) assert.match(doc.text.at(-1)!, /끝/, '마지막 쪽에 끝 표시');

  } finally { b.close(); }
});
