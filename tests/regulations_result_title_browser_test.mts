// 이력 제목 입력 — 격리 브라우저 회귀 시험(2026-12-09 후속)
//   ① 국가 왕복: SG에서 제목 입력을 열어 고친 뒤 제출하지 않고 FR → SG로 돌아오면 입력창 없음·aria-expanded=false·결과 저장 요청 0건.
//      버튼을 다시 누르면 SG 기본 제목으로 새로 열린다. FR의 실패한 저장(‘다시 시도’)과 SG 체크(진행 초안)는 그대로다.
//   ③ 직접 입력: 한글 121자는 121/120자 초과 안내·저장 요청 0건, 120자는 120/120자·원문 그대로 저장. 연속 공백이 있어도 안내 글자 수 = 저장된 길이.
//   ④ 그림 문자: 실제 붙여넣기(클립보드 + Ctrl+V)로 ‘🍡’ 120개가 끝까지 들어가고 120/120자, 저장 뒤 이력을 다시 열어도(새로고침 뒤에도) 120개.
//      121개는 잘리지 않은 채 초과 안내·저장 요청 0건.
// 글자는 CDP 실제 입력(Input.insertText·붙여넣기)으로 넣는다. 값을 직접 바꾸지 않는다. 버튼·탭·국가 선택은 요소 click·change.
// 필요: 실행 중인 격리 화면 주소(REG_BROWSER_URL, 예: http://localhost:3931)와 Chrome. 그 화면은 원본 환경 파일·실제 Supabase 없이
//   예시 데이터 제품으로 뜨고, 계정 훅이 주소의 demo_user로 가짜 로그인 계정과 localStorage 가짜 Supabase를 쓰는 격리 사본이어야 한다.
//   가짜 Supabase는 결과 저장 요청을 localStorage ‘eyum_fake_result_requests’에 남기고, ‘eyum_fake_fail_results’만큼 실패시킨다.
//   (이 가짜 계정·클라이언트는 저장소에 넣지 않는다. validation.md 참고) 주소가 없으면 건너뛴다.
// REG_BROWSER_URL=http://localhost:3931 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_result_title_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { chrome_path, launch_browser, sleep } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const cp = (text: string) => [...text].length;
const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const save_btn = () => document.getElementById('review_save_result');
  const form = () => document.querySelector('[data-result-title-form]');
  const input = () => form()?.querySelector('input');
  const hint = () => form()?.querySelector('[data-result-title-hint]');
  const note = () => document.querySelector('[data-result-note]')?.innerText ?? '';
  const cb = (k) => document.querySelector('[data-ready-item="' + k + '"] input');
  const requests = () => JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]');
`;
const state = `{
  url: location.search, form: !!form(), value: input()?.value ?? null, hint: hint()?.innerText ?? null, alert: form()?.querySelector('[role=alert]')?.innerText ?? null,
  invalid: input()?.getAttribute('aria-invalid') ?? null, maxlength: input()?.getAttribute('maxlength') ?? null,
  button: save_btn()?.innerText.trim() ?? null, expanded: save_btn()?.getAttribute('aria-expanded') ?? null, controls: save_btn()?.getAttribute('aria-controls') ?? null,
  note: note(), requests: requests(), ci: cb('ci')?.checked ?? null }`;
type State = { url: string; form: boolean; value: string | null; hint: string | null; alert: string | null; invalid: string | null; maxlength: string | null;
  button: string | null; expanded: string | null; controls: string | null; note: string; requests: { request_id: string; title: string | null; country: string }[]; ci: boolean | null };
const read = (b: Browser) => b.evaluate<State>(`${H} return ${state};`);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ③ 체크리스트까지: 주소로 열거나(open) 국가 선택으로 바꾼 뒤(pick) 세 번째 단계 탭을 누르고 저장 버튼을 기다린다.
// 고정 시간으로 기다리지 않는다(2026-12-09 후속). 새 서버 첫 화면은 서버 렌더 HTML에 탭이 먼저 보이고 React가 붙기 전이라,
// 그때 누르면 아무 일도 일어나지 않아 시간 초과가 났다. 그래서:
//   1. ③ 탭(#step_tab_result)이 문서에 붙어 있고, 화면에 보이고(크기 있음), disabled가 아니고, React가 붙어 클릭 처리기가 있고
//      (요소의 __reactProps$ 키 = 수화 완료), 진행 초안 불러오기 안내가 사라질 때까지 기다린다.
//   2. 아직 선택 전이면 한 번만 누른다(실패해도 다시 누르지 않는다). 이미 ③이면(국가를 돌아온 경우) 누르지 않는다.
//   3. ③이 열렸다고 보는 기준: 탭 aria-selected=true, 탭 패널(#product_regulation_review)의 aria-labelledby가 ③ 탭,
//      ③ 본문 #review_result가 보이고 그 안에 준비 상태 칸([data-ready-item])과 사용할 수 있는 ‘검토 결과 저장’ 버튼이 있다.
const tab_ready = `(() => { const tab = document.getElementById('step_tab_result'); if (!tab || !tab.isConnected || tab.disabled) return false;
  const box = tab.getBoundingClientRect(); if (!box.width || !box.height) return false;
  const props = Object.keys(tab).find((key) => key.startsWith('__reactProps$'));
  return !!props && typeof tab[props].onClick === 'function' && !document.body.innerText.includes('진행 상태를 불러오는 중'); })()`;
const checklist_open = `(() => { const tab = document.getElementById('step_tab_result'); const panel = document.getElementById('product_regulation_review');
  const body = document.getElementById('review_result'); const btn = document.getElementById('review_save_result');
  return tab?.getAttribute('aria-selected') === 'true' && panel?.getAttribute('aria-labelledby') === 'step_tab_result'
    && !!body && body.getBoundingClientRect().height > 0 && !!body.querySelector('[data-ready-item]')
    && !!btn && body.contains(btn) && !btn.disabled; })()`;
async function to_checklist(b: Browser) {
  await b.until(tab_ready, 60000);
  await b.evaluate(`const tab = document.getElementById('step_tab_result'); if (tab.getAttribute('aria-selected') !== 'true') tab.click(); return 1;`);
  await b.until(checklist_open);
}
async function open_country(b: Browser, code: 'sg' | 'fr') {
  await b.viewport(1280, 900);
  await b.open(`${base}/regulations?country=${code}&demo_user=a`);
  await to_checklist(b);
}
async function pick(b: Browser, code: 'sg' | 'fr') {
  await b.evaluate(`const s = document.getElementById('export_country'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${code}');
    s.dispatchEvent(new Event('change', { bubbles: true })); return 1;`);
  await b.until(`location.search.includes('country=${code}') && document.getElementById('export_country').value === '${code}'`);
  await to_checklist(b);
}
// 저장 버튼을 눌러 제목 입력을 연다(입력칸에 초점·전체 선택이 된 상태가 된다).
const open_form = (b: Browser) => b.evaluate(`${H} save_btn().click(); await until(() => input() && document.activeElement === input()); await wait(100); return 1;`);
const submit = (b: Browser) => b.evaluate(`${H} form().querySelector('[data-result-title-submit]').click(); await wait(400); return 1;`);
// 입력칸 전체 선택(키보드 Ctrl+A와 같은 상태) 뒤 실제 입력으로 바꾼다.
async function type_over(b: Browser, text: string, how: 'insert' | 'paste') {
  await b.evaluate(`${H} window.__pastes = 0; input().addEventListener('paste', () => { window.__pastes += 1; }, { once: true }); input().focus(); input().select(); return 1;`);
  if (how === 'paste') await b.paste(text); else await b.insert_text(text);
  await sleep(200);
  if (how === 'paste') assert.equal(await b.evaluate<number>(`return window.__pastes;`), 1, '브라우저 붙여넣기 이벤트 1번');
}
async function history_titles(b: Browser) {
  return b.evaluate<{ items: string[]; detail: string }>(`${H} document.querySelector('[data-history-open]').click();
    await until(() => document.querySelector('[data-history-item]'));
    const items = [...document.querySelectorAll('[data-history-item-title]')].map((x) => x.innerText);
    document.querySelector('[data-history-item] [data-history-item-open]').click(); const d = await until(() => document.querySelector('[data-history-title]'));
    const detail = d.innerText; document.querySelector('[data-history-close]').click(); await wait(150); return { items, detail };`);
}

test('① 국가 왕복: SG 제목 수정 → FR → SG로 돌아와도 입력창 없음, aria-expanded=false, 저장 요청 0건, 다시 누르면 SG 기본 제목', { skip }, async () => {
  const b = await launch_browser(9551);
  try {
    // FR: 결과 저장을 한 번 실패시켜 ‘다시 시도’ 상태를 만든다(입력창을 닫아도 이 상태가 남는지 본다).
    await open_country(b, 'fr');
    await b.evaluate(`localStorage.setItem('eyum_fake_fail_results', '1'); return 1;`);
    await open_form(b);
    const fr_default = (await read(b)).value!;
    assert.match(fr_default, new RegExp(` · 프랑스 · ${today()}$`));
    await submit(b);
    await b.until(`document.getElementById('review_save_result').innerText.includes('다시 시도')`);
    const fr_failed = await read(b);
    assert.equal(fr_failed.requests.length, 1);
    assert.equal(fr_failed.requests[0].title, fr_default);

    // SG: CI 체크(진행 초안) → 저장 버튼 → 제목을 ‘왕복 시험 제목’으로 고치고 제출하지 않는다.
    await pick(b, 'sg');
    await b.evaluate(`${H} if (!cb('ci').checked) cb('ci').click(); await wait(200); return 1;`);
    await open_form(b);
    assert.equal((await read(b)).expanded, 'true');
    await type_over(b, '왕복 시험 제목', 'insert');
    const edited = await read(b);
    assert.equal(edited.value, '왕복 시험 제목');
    assert.equal(edited.ci, true);

    // FR로 이동: 입력창 없음, FR의 ‘다시 시도’는 그대로
    await pick(b, 'fr');
    const at_fr = await read(b);
    assert.equal(at_fr.form, false, 'FR에 입력창 없음');
    assert.equal(at_fr.button, '다시 시도', 'FR 실패한 저장의 재시도 상태 유지');

    // SG로 돌아옴: 입력창 없음·접힘·요청 그대로·CI 체크 그대로
    await pick(b, 'sg');
    await sleep(300);
    const back = await read(b);
    assert.equal(back.form, false, '돌아와도 입력창이 다시 열리지 않음');
    assert.equal(back.expanded, 'false', 'aria-expanded=false');
    assert.equal(back.controls, null);
    assert.equal(back.button, '검토 결과 저장');
    assert.equal(back.requests.length, 1, 'SG 결과 저장 요청 0건(FR의 실패 1건만)');
    assert.equal(back.ci, true, 'SG 진행 초안(CI 체크) 유지');

    // 버튼을 직접 누르면 SG 기본 제목으로 새로 열린다(고친 제목이 남아 있지 않다).
    await open_form(b);
    const reopened = await read(b);
    assert.equal(reopened.expanded, 'true');
    assert.equal(reopened.value, fr_default.replace(/ · 프랑스 · /, ' · 싱가포르 · '), 'SG 기본 제목');
    assert.equal(reopened.requests.length, 1);

    // FR의 ‘다시 시도’는 같은 요청 ID·제목으로 저장된다.
    await b.evaluate(`${H} form().querySelector('[data-result-title-cancel]').click(); return 1;`);
    await pick(b, 'fr');
    await b.evaluate(`${H} save_btn().click(); await until(() => note().startsWith('저장됨')); return 1;`);
    const retried = await read(b);
    assert.equal(retried.form, false, '다시 시도는 입력창을 열지 않음');
    assert.equal(retried.requests.length, 2);
    assert.equal(retried.requests[1].request_id, retried.requests[0].request_id, '같은 요청 ID');
    assert.equal(retried.requests[1].title, fr_default, '같은 제목');
  } finally { b.close(); }
});

test('폭 없는 문자만 입력하면 저장 요청 0건, 조합 이모지는 그대로 저장하고 목록·상세에 표시', { skip }, async () => {
  const b = await launch_browser(9554);
  try {
    await open_country(b, 'sg');
    await open_form(b);
    await type_over(b, ' \u200b\u200d\u2060 ', 'insert');
    assert.match((await read(b)).hint!, /\(0\/120자\)/);
    await submit(b);
    const refused = await read(b);
    assert.equal(refused.alert, '제목을 적어 주세요.');
    assert.equal(refused.invalid, 'true');
    assert.equal(refused.requests.length, 0);
    const title = '👩‍💻 ❤️ 검토';
    await type_over(b, title, 'insert');
    await submit(b);
    await b.until(`(document.querySelector('[data-result-note]')?.innerText ?? '').startsWith('저장됨')`);
    const saved = await read(b);
    assert.deepEqual(saved.requests.map((item) => item.title), [title]);
    assert.deepEqual(await history_titles(b), { items: [title], detail: title });
  } finally { b.close(); }
});

test('③ 직접 입력: 한글 121자는 초과 안내·저장 요청 0건, 120자는 120/120자로 원문 그대로 저장', { skip }, async () => {
  const b = await launch_browser(9552);
  try {
    await open_country(b, 'sg');
    await open_form(b);
    await type_over(b, '가'.repeat(121), 'insert');
    const over = await read(b);
    assert.equal(cp(over.value!), 121, '입력값을 자르지 않음');
    assert.match(over.hint!, /\(121\/120자\)/);
    assert.equal(over.invalid, 'true');
    await submit(b);
    const refused = await read(b);
    assert.equal(refused.form, true, '입력창 유지');
    assert.match(refused.alert ?? '', /120자 이하로 적어 주세요/);
    assert.equal(refused.requests.length, 0, '저장 요청 0건');

    await type_over(b, '가'.repeat(120), 'insert');
    const ok = await read(b);
    assert.match(ok.hint!, /\(120\/120자\)/);
    assert.equal(ok.invalid, null);
    await submit(b);
    await b.until(`(document.querySelector('[data-result-note]')?.innerText ?? '').startsWith('저장됨')`);
    const saved = await read(b);
    assert.equal(saved.requests.length, 1);
    assert.equal(saved.requests[0].title, '가'.repeat(120), '원문 그대로 저장');

    // 연속 공백: 정리 전 124자, 안내 글자 수 = 실제로 저장된 문자열 길이(120)
    await open_form(b);
    await type_over(b, `  ${'가'.repeat(60)}   ${'나'.repeat(59)}  `, 'insert');
    const spaced = await read(b);
    const shown = Number(spaced.hint!.match(/\((\d+)\/120자\)/)?.[1]);
    await submit(b);
    await b.until(`JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]').length === 2`);
    const stored = (await read(b)).requests[1].title!;
    assert.equal(stored, `${'가'.repeat(60)} ${'나'.repeat(59)}`);
    assert.equal(shown, cp(stored), `안내 ${shown}자 = 저장 ${cp(stored)}자`);
  } finally { b.close(); }
});

test('④ 그림 문자: ‘🍡’ 120개 붙여넣기 → 120/120자·그대로 저장·다시 열어도 120개, 121개는 초과 안내·저장 요청 0건', { skip }, async () => {
  const b = await launch_browser(9553);
  try {
    await open_country(b, 'sg');
    await open_form(b);
    await type_over(b, '🍡'.repeat(120), 'paste');
    const pasted = await read(b);
    assert.equal(pasted.maxlength, null, 'UTF-16 maxLength 없음');
    assert.equal(pasted.value, '🍡'.repeat(120), `붙여넣은 ‘🍡’가 끝까지 들어감(지금 ${cp(pasted.value ?? '')}개)`);
    assert.match(pasted.hint!, /\(120\/120자\)/);
    await submit(b);
    await b.until(`(document.querySelector('[data-result-note]')?.innerText ?? '').startsWith('저장됨')`);
    const saved = await read(b);
    assert.equal(saved.requests.length, 1);
    assert.equal(saved.requests[0].title, '🍡'.repeat(120));
    const listed = await history_titles(b);
    assert.deepEqual(listed, { items: ['🍡'.repeat(120)], detail: '🍡'.repeat(120) }, '이력 목록·상세 120개');
    // 새로고침 뒤에는 ③으로 이동하며 저장된 초안에서 이어서 검토를 선택한다.
    await b.open(`${base}/regulations?country=sg&demo_user=a`);
    await b.until("document.querySelector('[data-draft-resume]')", 60000);
    await b.evaluate("document.querySelector('[data-draft-resume]').click(); return 1;");
    await to_checklist(b);
    const again = await history_titles(b);
    assert.equal(again.items[0], '🍡'.repeat(120));
    assert.equal(cp(again.detail), 120);

    // 121개: 잘리지 않고 초과 안내, 제출해도 저장 요청 없음
    await open_form(b);
    await type_over(b, '🍡'.repeat(121), 'paste');
    const over = await read(b);
    assert.equal(over.value, '🍡'.repeat(121), '잘리지 않음');
    assert.match(over.hint!, /\(121\/120자\)/);
    await submit(b);
    const refused = await read(b);
    assert.equal(refused.form, true);
    assert.match(refused.alert ?? '', /120자 이하로 적어 주세요/);
    assert.equal(refused.requests.length, 1, '추가 저장 요청 0건');
  } finally { b.close(); }
});
