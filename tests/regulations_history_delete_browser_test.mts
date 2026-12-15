// 내 검토 이력 한 건 삭제(2026-12-10, 보완) 화면 시험. 격리 화면(가짜 계정·localStorage 가짜 Supabase, 삭제도 계정별 행만)에서 1280px·390px 각각
//   1. 같은 제품·국가(싱가포르, 예시 ‘테스트 떡볶이’)로 이력 A·B·C를 저장한다. 셋 다 같은 CI 증빙 파일(교체 없음)과 CI 준비 완료 체크.
//      ③은 마지막에 저장한 C의 ‘저장됨’ 안내. 다른 계정(b)의 이력 한 건을 가짜 DB에 넣어 둔다(이 계정에는 보이지 않음).
//   2. A 상세 → ‘이력 삭제’ → “이력 ‘A 제목’을 삭제할까요?” → ‘취소’: 같은 상세, 삭제 요청 0건. 확인 칸에서 Esc도 같은 상세.
//   3. 삭제 실패(가짜 저장소 1번 실패, 다시 조회하니 아직 있음): 상세에 “이력은 그대로 있어요”와 ‘다시 시도’ → 다시 시도 → 목록에서 A만 사라짐.
//      ③이 표시 중인 C가 아니라 이전 이력 A를 지웠으므로 ③의 ‘저장됨’ 안내는 그대로.
//   4. C 상세를 연 사이 ‘다른 창’이 D를 저장(가짜 DB에 직접 한 건) → C 삭제: 응답만 유실(DB에서는 지워짐) → 다시 조회해 지워졌음을 확인하고 목록으로.
//      서버에서 다시 읽은 목록에 D·B가 있고 C는 없다. ③은 표시 중이던 C가 지워졌으므로 ‘검토 결과 저장’ 상태로 돌아간다.
//   5. 새로고침 → 계정 복원이 끝난 뒤(‘내 검토 이력’ 버튼 data-account-mode=ready) 이력 창: D·B. ③ CI 준비 완료 체크 그대로.
//      B·D 상세의 CI 증빙 열기 → A와 같은 파일(같은 파일 ID). 진행 초안·증빙 연결 정보·올린 파일 기록 그대로.
//   6. B 삭제: 삭제 요청 실패 + 다시 조회도 실패 → “삭제 결과를 확인하지 못했어요” → 다시 시도 → 목록 D. D 삭제 → 빈 목록 안내. 새로고침 뒤에도 빈 목록.
//      다른 계정(b)의 이력은 끝까지 그대로, 삭제 요청은 모두 이 계정(owner_id=a) 조건.
// 필요: REG_BROWSER_URL(격리 화면)과 Chrome.
// REG_BROWSER_URL=http://localhost:3967 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_delete_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const out = process.env.REG_PRINT_OUT ?? path.join(tmpdir(), 'eyum_history_delete');
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const title_a = '삭제 시험 A · 첫 검토';
const title_b = '삭제 시험 B · 같은 증빙';
const title_c = '삭제 시험 C · ③에 표시 중';
const title_d = '삭제 시험 D · 다른 창에서 저장';
const title_other = '다른 계정 b의 이력';
const file_ci = '공통_상업송장.pdf';
const empty_text = '아직 저장한 검토 결과가 없어요.';
const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const note = () => document.querySelector('[data-result-note]')?.innerText ?? '';
  const cb = (k) => document.querySelector('#review_result [data-ready-item="' + k + '"] input');
  const requests = () => JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]');
  const deletes = () => JSON.parse(localStorage.getItem('eyum_fake_result_deletes') ?? '[]');
  const detail = () => document.querySelector('[data-history-detail]');
  const titles = () => [...document.querySelectorAll('[data-history-item-title]')].map((x) => x.innerText);
  const fake = () => JSON.parse(localStorage.getItem('eyum_fake_db') ?? '{}');
  const result_button = () => document.getElementById('review_save_result')?.innerText.trim();
`;
async function step(b: Browser, stage: 'traits' | 'result') {
  const id = `step_tab_${stage}`;
  // 계정 복원 직전의 임시 화면에 답하면 계정 초안을 불러올 때 선택이 사라진다.
  await b.until(`(() => { const t = document.getElementById('${id}'); return t && !t.disabled && t.getBoundingClientRect().width > 0
    && document.querySelector('[data-history-open][data-account-mode="ready"]')
    && Object.keys(t).some((k) => k.startsWith('__reactProps$')) && !document.body.innerText.includes('진행 상태를 불러오는 중'); })()`, 90000);
  await b.evaluate(`const t = document.getElementById('${id}'); if (t.getAttribute('aria-selected') !== 'true') t.click(); return 1;`);
  await b.until(`document.getElementById('${id}').getAttribute('aria-selected') === 'true' && document.getElementById('review_${stage}')?.getBoundingClientRect().height > 0`);
}
async function reload_and_resume(b: Browser) {
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await b.until("document.querySelector('dialog[open] [data-draft-resume]:enabled')", 60000);
  await b.evaluate("document.querySelector('[data-draft-resume]').click(); return 1;");
  await b.until("!document.querySelector('[data-draft-resume]') && document.querySelector('#step_tab_result:enabled')");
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
async function save(b: Browser, title: string, count: number) {
  await b.evaluate(`${H} document.getElementById('review_save_result').click(); const input = await until(() => document.querySelector('[data-result-title-form] input'));
    input.focus(); input.select(); return 1;`);
  await b.insert_text(title);
  await b.evaluate(`${H} document.querySelector('[data-result-title-submit]').click(); await until(() => note().startsWith('저장됨') && requests().length === ${count}); return 1;`);
}
// 계정 복원(로그인 확인·저장소 준비)이 끝나 ‘내 검토 이력’ 버튼이 ready 계정으로 다시 그려진 뒤에 누른다. 목록(또는 빈 안내)이 다 그려질 때까지.
async function open_list(b: Browser) {
  await b.evaluate(`${H}
    await until(() => { const x = document.querySelector('[data-history-open][data-account-mode="ready"]'); return x && Object.keys(x).some((k) => k.startsWith('__reactProps$')); }, 90000);
    if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click();
    if (detail()) document.querySelector('[data-history-back]').click();
    // 열자마자 남아 있던 이전 목록 대신, 이번에 불러온 목록(불러오는 중이 끝난 뒤)을 본다
    await wait(150); await until(() => !(document.querySelector('dialog[open]')?.innerText ?? '').includes('이력을 불러오는 중'));
    await until(() => !detail() && (document.querySelector('[data-history-item]') || document.querySelector('dialog[open]')?.innerText.includes(${JSON.stringify(empty_text)}))); return 1;`);
  return b.evaluate<string[]>(`${H} return titles();`);
}
async function open_item(b: Browser, title: string) {
  await open_list(b);
  await b.evaluate(`${H} const item = await until(() => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === ${JSON.stringify(title)}));
    item.querySelector('[data-history-item-open]').click(); await until(() => detail()?.querySelector('[data-history-print]')); return 1;`);
}
// 확인 칸을 열고 ‘삭제’를 누른다.
const press_delete = `document.querySelector('[data-history-delete]').click(); await until(() => document.querySelector('[data-history-delete-go]'));
  document.querySelector('[data-history-delete-go]').click();`;
// 이력 상세의 CI 증빙 열기 → 열린 주소(가짜 서명 주소 = 파일 경로)
async function open_ci(b: Browser) {
  return b.evaluate<{ href: string; failed: boolean }>(`${H}
    const tab = { opener: 1, closed: false, close() { this.closed = true; }, location: { href: '' } };
    window.open = () => tab;
    const button = await until(() => detail().querySelector('[data-evidence="ci"] [data-evidence-open]'));
    button.click();
    await until(() => tab.location.href || tab.closed);
    return { href: decodeURIComponent(tab.location.href), failed: /열 수 없어요|열지 못했어요/.test(detail().innerText) };`);
}
// 가짜 DB에서 지우지 않아야 하는 것: 진행 초안·증빙 연결 정보·올린 파일 기록
const kept = `${H} const db = fake(); return JSON.stringify({ drafts: db.regulation_review_drafts ?? [], evidence: db.regulation_evidence_files ?? [], uploads: JSON.parse(localStorage.getItem('eyum_fake_uploads') ?? '[]') });`;

for (const width of [1280, 390]) {
  test(`이력 삭제 ${width}px: 취소·Esc 유지, 실패 뒤 다시 시도, ③ 안내는 표시 중인 이력을 지울 때만 거둠, 다른 창 저장분 유지(서버 재조회), 응답 유실·확인 실패, 다른 이력 증빙 열기, 빈 목록`,
    { skip, timeout: 420000 }, async () => {
      const dir = path.join(out, String(width));
      mkdirSync(path.join(dir, 'files'), { recursive: true });
      writeFileSync(path.join(dir, 'files', file_ci), '%PDF-1.4\n% virtual shared CI\n');
      const b = await launch_browser(width === 1280 ? 9591 : 9592);
      try {
        await b.viewport(width, 900);
        await b.open(`${base}/regulations?country=sg&demo_user=a`);
        // 1. A·B·C 저장(같은 CI 파일·CI 준비 완료)
        await answer_first(b, 'yes');
        await step(b, 'result');
        await set_ready(b, 'ci', true);
        await b.set_files('#review_result [data-evidence="ci"] input[type=file]', [path.join(dir, 'files', file_ci)]);
        await b.until(`document.querySelector('#review_result [data-evidence="ci"] [data-evidence-open]')?.title === ${JSON.stringify(file_ci)}
          && !document.getElementById('review_save_result').disabled`);
        await save(b, title_a, 1);
        await answer_first(b, 'no');
        await step(b, 'result');
        await save(b, title_b, 2);
        await set_ready(b, 'pl', true);
        await save(b, title_c, 3);
        const owner = await b.evaluate<string>(`${H} return fake().regulation_review_results[0].owner_id;`);
        // 다른 계정의 이력(이 계정에는 보이지 않는다)
        await b.evaluate(`${H} const db = fake(); const row = db.regulation_review_results[0];
          db.regulation_review_results.push({ ...row, id: crypto.randomUUID(), request_id: crypto.randomUUID(), owner_id: 'b', title: ${JSON.stringify(title_other)} });
          localStorage.setItem('eyum_fake_db', JSON.stringify(db)); return 1;`);
        const evidence_ids = await b.evaluate<string[]>(`${H} return fake().regulation_review_results.filter((r) => r.owner_id === ${JSON.stringify(owner)})
          .map((r) => r.snapshot.groups.flatMap((g) => g.rows).find((x) => x.id === 'ci').evidence?.id);`);
        assert.equal(evidence_ids.length, 3);
        assert.ok(evidence_ids[0] && evidence_ids.every((id) => id === evidence_ids[0]), 'A·B·C가 같은 CI 증빙 파일을 가리킨다');
        const before = await b.evaluate<string>(kept);
        assert.deepEqual(await open_list(b), [title_c, title_b, title_a], '다른 계정 이력은 보이지 않음');

        // 2. 취소·Esc
        await open_item(b, title_a);
        const asked = await b.evaluate<{ question: string; focus: string; buttons: string[] }>(`${H}
          document.querySelector('[data-history-delete]').click();
          const box = await until(() => document.querySelector('[data-history-delete-confirm="confirm"]'));
          await until(() => document.activeElement?.hasAttribute('data-history-delete-cancel'));
          return { question: box.querySelector('[id^="history_delete_question"]').innerText, focus: document.activeElement.innerText, buttons: [...box.querySelectorAll('button')].map((x) => x.innerText) };`);
        assert.deepEqual(asked, { question: `이력 ‘${title_a}’을 삭제할까요?`, focus: '취소', buttons: ['취소', '삭제'] });
        writeFileSync(path.join(dir, 'confirm.png'), await b.screenshot());
        const cancelled = await b.evaluate<{ detail: string; confirm: boolean; deletes: number; focus: boolean }>(`${H}
          document.querySelector('[data-history-delete-cancel]').click(); await until(() => !document.querySelector('[data-history-delete-confirm]'));
          return { detail: detail()?.querySelector('[data-history-title]').innerText, confirm: !!document.querySelector('[data-history-delete-confirm]'), deletes: deletes().length,
            focus: document.activeElement === document.querySelector('[data-history-delete]') };`);
        assert.deepEqual(cancelled, { detail: title_a, confirm: false, deletes: 0, focus: true }, '취소: 같은 상세, 삭제 요청 0건');
        await b.evaluate(`${H} document.querySelector('[data-history-delete]').click(); await until(() => document.activeElement?.hasAttribute('data-history-delete-cancel')); return 1;`);
        await b.press('Escape');
        await b.until(`!document.querySelector('[data-history-delete-confirm]')`, 5000);
        assert.deepEqual(await b.evaluate(`${H} return { open: !!document.querySelector('dialog[open]'), detail: detail()?.querySelector('[data-history-title]').innerText, deletes: deletes().length };`),
          { open: true, detail: title_a, deletes: 0 }, 'Esc: 확인 칸만 닫힘');
        assert.deepEqual(await open_list(b), [title_c, title_b, title_a], '취소 뒤 목록 그대로');

        // 3. 이전 이력 A: 실패(아직 있음) → 다시 시도 → A만 사라짐, ③ ‘저장됨’(C) 그대로
        await open_item(b, title_a);
        const failed = await b.evaluate<{ kind: string; alert: string; detail: string; still: boolean }>(`${H}
          localStorage.setItem('eyum_fake_fail_deletes', '1');
          ${press_delete}
          const alert = await until(() => document.querySelector('[data-history-delete-failed]'));
          return { kind: alert.dataset.historyDeleteFailed, alert: alert.innerText, detail: detail()?.querySelector('[data-history-title]').innerText,
            still: fake().regulation_review_results.some((r) => r.title === ${JSON.stringify(title_a)}) };`);
        assert.equal(failed.kind, 'failed');
        assert.match(failed.alert, /이력을 삭제하지 못했어요\. 이력은 그대로 있어요\./);
        assert.deepEqual({ detail: failed.detail, still: failed.still }, { detail: title_a, still: true });
        writeFileSync(path.join(dir, 'failed.png'), await b.screenshot());
        const removed_a = await b.evaluate<{ list: string[]; notice: string; focus: boolean; note: string; button: string }>(`${H}
          document.querySelector('[data-history-delete-retry]').click();
          await until(() => !detail() && document.querySelector('[data-history-notice]') && document.querySelector('[data-history-item]'));
          return { list: titles(), notice: document.querySelector('[data-history-notice]').innerText, focus: document.activeElement === document.querySelector('[data-history-notice]'),
            note: note(), button: result_button() };`);
        assert.deepEqual(removed_a.list, [title_c, title_b], '다시 시도 성공: A만 사라짐');
        assert.equal(removed_a.notice, `이력 ‘${title_a}’을 삭제했어요.`);
        assert.equal(removed_a.focus, true);
        assert.match(removed_a.note, /^저장됨/, '이전 이력을 지우면 ③의 저장 안내(C) 그대로');
        assert.equal(removed_a.button, '다시 저장');

        // 4. C 상세를 연 사이 다른 창에서 D 저장 → C 삭제(응답 유실) → 다시 조회로 확인, 서버 목록에 D·B. ③은 ‘검토 결과 저장’
        await open_item(b, title_c);
        await b.evaluate(`${H} const db = fake(); const row = db.regulation_review_results.find((r) => r.title === ${JSON.stringify(title_c)});
          db.regulation_review_results.push({ ...row, id: crypto.randomUUID(), request_id: crypto.randomUUID(), title: ${JSON.stringify(title_d)}, saved_at: new Date().toISOString() });
          localStorage.setItem('eyum_fake_db', JSON.stringify(db)); return 1;`);
        const removed_c = await b.evaluate<{ list: string[]; notice: string; note: string; button: string; rows: string[] }>(`${H}
          localStorage.setItem('eyum_fake_lost_deletes', '1');
          ${press_delete}
          await until(() => !detail() && document.querySelector('[data-history-notice]') && document.querySelector('[data-history-item]'));
          await until(() => result_button() === '검토 결과 저장');
          return { list: titles(), notice: document.querySelector('[data-history-notice]').innerText, note: note(), button: result_button(),
            rows: fake().regulation_review_results.map((r) => r.title) };`);
        assert.deepEqual(removed_c.list, [title_d, title_b], '응답 유실: 다시 조회해 지워졌음을 확인, 서버에서 다시 읽은 목록에 다른 창의 D가 있다');
        assert.equal(removed_c.notice, `이력 ‘${title_c}’을 삭제했어요.`);
        assert.ok(!removed_c.rows.includes(title_c));
        assert.equal(removed_c.button, '검토 결과 저장', '표시 중이던 C를 지우면 ③은 ‘검토 결과 저장’');
        assert.doesNotMatch(removed_c.note, /저장됨/);
        assert.equal(await b.evaluate<string>(kept), before, '진행 초안(준비 완료 체크)·증빙 연결 정보·올린 파일 그대로');

        // 5. 새로고침 후 초안에서 이어서 검토 → 목록 D·B, CI 준비 완료 체크 그대로, B·D 증빙이 A와 같은 파일로 열림
        await reload_and_resume(b);
        await step(b, 'result');
        assert.equal(await b.evaluate<boolean>(`${H} await until(() => cb('ci')); return cb('ci').checked;`), true, '새로고침 뒤 CI 준비 완료 체크 그대로');
        assert.deepEqual(await open_list(b), [title_d, title_b], '새로고침 뒤 목록 = D·B');
        for (const title of [title_b, title_d]) {
          await open_item(b, title);
          const opened = await open_ci(b);
          assert.equal(opened.failed, false, `${title}: 증빙 열기 안내 없음`);
          assert.ok(opened.href.endsWith(`/${evidence_ids[0]}`), `${title}: A와 같은 파일로 열림 ${opened.href}`);
        }

        // 6. B: 삭제 요청 실패 + 다시 조회도 실패 → 확인 못함 → 다시 시도 → 목록 D. D 삭제 → 빈 목록
        await open_item(b, title_b);
        const unknown = await b.evaluate<{ kind: string; alert: string; detail: string }>(`${H}
          localStorage.setItem('eyum_fake_fail_deletes', '1'); localStorage.setItem('eyum_fake_fail_gets', '1');
          ${press_delete}
          const alert = await until(() => document.querySelector('[data-history-delete-failed]'));
          return { kind: alert.dataset.historyDeleteFailed, alert: alert.innerText, detail: detail()?.querySelector('[data-history-title]').innerText };`);
        assert.equal(unknown.kind, 'unknown');
        assert.match(unknown.alert, /^삭제 결과를 확인하지 못했어요/);
        assert.equal(unknown.detail, title_b, '확인 못함: 상세에 머묾');
        const removed_b = await b.evaluate<string[]>(`${H} document.querySelector('[data-history-delete-retry]').click();
          await until(() => !detail() && document.querySelector('[data-history-notice]')); return titles();`);
        assert.deepEqual(removed_b, [title_d]);
        await open_item(b, title_d);
        const emptied = await b.evaluate<{ list: string[]; text: string }>(`${H} ${press_delete}
          await until(() => !detail() && document.querySelector('[data-history-notice]') && document.querySelector('dialog[open]').innerText.includes(${JSON.stringify(empty_text)}));
          return { list: titles(), text: document.querySelector('dialog[open]').innerText };`);
        assert.deepEqual(emptied.list, []);
        assert.ok(emptied.text.includes(`이력 ‘${title_d}’을 삭제했어요.`));
        writeFileSync(path.join(dir, 'empty_after_delete.png'), await b.screenshot());
        assert.equal(await b.evaluate<string>(kept), before, '마지막 건 삭제 뒤에도 초안·증빙 그대로');
        await reload_and_resume(b);
        assert.deepEqual(await open_list(b), [], '새로고침 뒤에도 빈 목록');
        // 본인 이력만: 다른 계정 이력 그대로, 모든 삭제 요청이 이 계정 조건
        const left = await b.evaluate<{ rows: { owner: string; title: string }[]; owners: string[] }>(`${H}
          return { rows: fake().regulation_review_results.map((r) => ({ owner: r.owner_id, title: r.title })), owners: [...new Set(deletes().map((d) => d.owner_id))] };`);
        assert.deepEqual(left.rows, [{ owner: 'b', title: title_other }], '다른 계정 이력만 남음');
        assert.deepEqual(left.owners, [owner], '삭제 요청은 모두 이 계정(owner_id) 조건');
      } finally {
        b.close();
      }
    });
}
