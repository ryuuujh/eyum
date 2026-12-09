// 내 검토 이력 ‘PDF 출력’ — 격리 브라우저에서 실제 화면으로 이력 A·B를 만들고, A·B 상세에서 두 종류 PDF를 만든다(2026-12-09).
//   1. 같은 제품·국가(싱가포르, 예시 데이터 ‘테스트 떡볶이’)로 A 저장: ② 첫 질문 ‘있어요’(후속 질문 미답), ③ CI 준비 완료 체크, CI 증빙 ‘A_상업송장_v1.pdf’.
//      B 저장: ② 답 ‘없어요’로 변경, ③ CI 해제·PL 체크, CI 증빙을 ‘B_상업송장_교체본.pdf’로 교체, 다른 제목.
//   2. 이력에서 A를 열고 필터 ‘필수’·행 하나 접기 → ‘PDF 출력’ → 전체 검토 보고서 / 체크리스트만. 각각 인쇄 틀(iframe)이 만들어지고 그 틀의 print()가 불린다.
//      인쇄 뒤에도 같은 A 상세·필터 그대로, ‘PDF 출력’ 버튼에 초점, 결과 저장 요청 0건.
//   3. 인쇄 틀의 문서를 Chrome 인쇄 엔진(Page.printToPDF, 문서의 A4 @page)으로 PDF로 만들고 pdf.js(unpdf)로 글자를 뽑아 항목·순서·A/B 값 분리를 확인한다.
//      B도 열어 전체 보고서를 만들고 A 값이 없는지 본다. PDF는 REG_PRINT_OUT(없으면 임시 폴더)에 남긴다.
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
// ‘PDF 출력’ → 종류 선택. 인쇄 틀의 문서와 print() 호출 수, 인쇄 뒤 화면 상태를 돌려준다.
async function print_from_detail(b: Browser, kind: 'full' | 'checklist') {
  return b.evaluate<{ html: string; printed: number; detail: string; filter: string; focus: boolean; frame_left: boolean; requests: number; menu_closed: boolean; title_back: boolean }>(`${H}
    const before_title = document.title;
    window.__print_docs = []; window.__printed = 0;
    const mo = new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n.id === 'regulation_history_print_frame') {
      window.__print_docs.push(n.srcdoc);
      // 시험 전용: 인쇄 틀의 print()를 세는 것으로 바꾼다(헤드리스에는 인쇄 창이 없다). 저장·취소는 사람 확인 항목.
      n.contentWindow.print = () => { window.__printed += 1; };
      n.addEventListener('load', () => { try { if (n.contentWindow.print.toString().includes('__printed') === false) n.contentWindow.print = () => { window.__printed += 1; }; } catch {} });
    } });
    mo.observe(document.querySelector('dialog[open]'), { subtree: true, childList: true });
    const id = detail().dataset.historyDetail;
    document.querySelector('[data-history-print]').click();
    const option = await until(() => document.querySelector('[data-history-print-kind="${kind}"]'));
    option.click();
    await until(() => window.__print_docs.length === 1);
    await until(() => !document.getElementById('regulation_history_print_frame'), 5000);
    mo.disconnect();
    return { html: window.__print_docs[0], printed: window.__printed, detail: detail()?.dataset.historyDetail === id ? id : 'changed',
      filter: [...detail().querySelectorAll('[aria-label="적용 상태 필터"] button')].find((x) => x.getAttribute('aria-pressed') === 'true')?.innerText ?? '',
      focus: document.activeElement === document.querySelector('[data-history-print]'), frame_left: !!document.getElementById('regulation_history_print_frame'),
      requests: requests().length, menu_closed: !document.querySelector('[data-history-print-menu]'), title_back: document.title === before_title };`);
}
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

test('이력 A·B를 화면으로 만들고 A 상세에서 두 PDF, B 상세에서 전체 PDF를 실제로 만든다', { skip, timeout: 300000 }, async () => {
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

    const full = await print_from_detail(b, 'full');
    const only = await print_from_detail(b, 'checklist');
    for (const [name, result] of [['전체', full], ['체크리스트', only]] as const) {
      assert.equal(result.printed, 1, `${name}: 인쇄 틀의 print() 1번`);
      assert.notEqual(result.detail, 'changed', `${name}: 같은 A 상세로 돌아옴`);
      assert.match(result.filter, /^필수/, `${name}: 화면 필터 그대로`);
      assert.equal(result.focus, true, `${name}: ‘PDF 출력’ 버튼에 초점`);
      assert.equal(result.frame_left, false, `${name}: 인쇄 틀 정리`);
      assert.equal(result.menu_closed, true);
      assert.equal(result.title_back, true, `${name}: 탭 제목 되돌림`);
      assert.equal(result.requests, 2, `${name}: 결과 저장 요청 추가 0건`);
    }
    await open_item(b, title_b);
    const b_full = await print_from_detail(b, 'full');
    assert.equal(b_full.printed, 1);
    const b_only = await print_from_detail(b, 'checklist');

    // 실제 PDF
    const pa = await to_pdf(b, full.html, 'history_A_full');
    const pc = await to_pdf(b, only.html, 'history_A_checklist');
    const pb = await to_pdf(b, b_full.html, 'history_B_full');
    const pbc = await to_pdf(b, b_only.html, 'history_B_checklist');
    writeFileSync(path.join(out, 'pages.json'), JSON.stringify({ A_full: pa.pages, A_checklist: pc.pages, B_full: pb.pages, B_checklist: pbc.pages }));

    // A 전체 보고서: 제목·질문·답·판정·준비 상태·증빙 파일명, ①→②→③ 순서
    in_order(pa.all, [title_a, '제품명', '테스트 떡볶이', '수출국', '싱가포르', '저장 일시',
      'HS 코드', 'HS 6자리', '현지 품목코드', '제품 특성', '검토에 사용한 답변', '동물성 원료가 들어가나요?', '동물성 원료가 있어요',
      '답하지 않은 질문', '미답', '체크리스트', '남은 확인 사항', '검토에 사용한 정보', '판단 근거', '서류·절차 체크리스트', '상업송장 (CI)', '필수', '완료', file_a]);
    assert.ok(pa.all.includes('포장명세서 (PL)'));
    for (const value of [title_b, file_b, '동물성 원료가 없어요']) assert.ok(!pa.all.includes(value), `A 전체 PDF에 B 값 없음: ${value}`);
    // 필터·접힘과 무관하게 필수 아닌 행도 들어감
    assert.ok(pa.all.includes('판정 대기'), 'A 전체 PDF: 판정 대기 행 포함(화면 필터 ‘필수’와 무관)');
    // A 체크리스트만: 상단 정보 다음 바로 ③
    in_order(pc.all, [title_a, '제품명', '수출국', '저장 일시', '체크리스트', '남은 확인 사항', '검토에 사용한 정보', '서류·절차 체크리스트', '상업송장 (CI)', file_a]);
    for (const absent of ['HS 코드 1차 스크리닝', '검토에 사용한 답변', '제품 특성 2차 스크리닝', title_b, file_b]) assert.ok(!pc.all.includes(absent), `A 체크리스트 PDF에 없음: ${absent}`);
    assert.ok(pc.all.includes('판정 대기'));
    // B: B 값만
    for (const [name, doc] of [['B 전체', pb], ['B 체크리스트', pbc]] as const) {
      assert.ok(doc.all.includes(title_b) && doc.all.includes(file_b), `${name}: B 제목·파일명`);
      for (const value of [title_a, file_a]) assert.ok(!doc.all.includes(value), `${name}: A 값 없음 ${value}`);
    }
    assert.ok(pb.all.includes('동물성 원료가 없어요') && !pb.all.includes('동물성 원료가 있어요'), 'B 답');
    // 마지막 쪽에 끝 표시(마지막 서류 뒤) — 잘리지 않고 끝까지 출력
    for (const doc of [pa, pc, pb, pbc]) assert.match(doc.text.at(-1)!, /끝/, '마지막 쪽에 끝 표시');
  } finally { b.close(); }
});
