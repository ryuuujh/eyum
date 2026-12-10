// 내 검토 이력 삭제의 경합(2026-12-10, 3차 보완) 화면 시험. 격리 화면(가짜 계정·localStorage 가짜 Supabase)에서 지연·실패를 일부러 만든다.
//   1. 삭제 중 창 닫기: A 삭제 응답을 늦추고 ‘닫기’로 닫은 뒤 바로 다시 연다 → 다시 연 목록에서 A가 저절로 사라지고 B·C는 남는다.
//      B 삭제 중 Esc로 닫고 다시 열어 C 상세를 연 뒤 PDF 출력 버튼에 초점 → 삭제가 끝나도 C 상세·초점 그대로, 목록으로 돌아가면 B 없음.
//   2. 늦은 저장 응답: ③에서 S를 저장하는데 DB에는 먼저 들어가고 응답만 늦게 온다. 그사이 이력 창에서 S를 지운다 → 응답이 온 뒤에도
//      ③은 ‘검토 결과 저장’. 이어서 새로 저장한 이력은 ‘저장됨’이고 목록에 있다.
//   3. 이미 삭제된 이력 + 목록 재조회 실패: 다른 창이 T를 이미 지움(가짜 DB에서 직접) → T 삭제(0건) 때 목록 조회만 1번 실패 →
//      ‘목록을 불러오지 못했어요’와 ‘다시 시도’, ‘목록을 새로 불러왔어요’는 없음 → 다시 시도 성공 뒤에만 ‘목록을 새로 불러왔어요’.
// 필요: REG_BROWSER_URL(격리 화면, 가짜 저장소의 eyum_fake_delete_delay_ms·eyum_fake_result_reply_delay_ms·eyum_fake_fail_lists 스위치)과 Chrome.
// REG_BROWSER_URL=http://localhost:3967 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_delete_race_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
const width = Number(process.env.REG_RACE_WIDTH ?? 1280);
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const H = `
  const wait = (ms) => new Promise((d) => setTimeout(d, ms));
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await wait(80); } throw new Error('timeout ' + fn); };
  const note = () => document.querySelector('[data-result-note]')?.innerText ?? '';
  const cb = (k) => document.querySelector('#review_result [data-ready-item="' + k + '"] input');
  const requests = () => JSON.parse(localStorage.getItem('eyum_fake_result_requests') ?? '[]');
  const detail = () => document.querySelector('[data-history-detail]');
  const titles = () => [...document.querySelectorAll('[data-history-item-title]')].map((x) => x.innerText);
  const fake = () => JSON.parse(localStorage.getItem('eyum_fake_db') ?? '{}');
  const result_button = () => document.getElementById('review_save_result')?.innerText.trim();
  const dialog_text = () => document.querySelector('dialog[open]')?.innerText ?? '';
`;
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
// 제목을 넣어 저장 요청을 보낸다. wait_saved면 ‘저장됨’까지 기다린다.
async function save(b: Browser, title: string, count: number, wait_saved = true) {
  await b.evaluate(`${H} document.getElementById('review_save_result').click(); const input = await until(() => document.querySelector('[data-result-title-form] input'));
    input.focus(); input.select(); return 1;`);
  await b.insert_text(title);
  await b.evaluate(`${H} document.querySelector('[data-result-title-submit]').click();
    await until(() => requests().length === ${count} && fake().regulation_review_results?.some((r) => r.title === ${JSON.stringify(title)}));
    ${wait_saved ? `await until(() => note().startsWith('저장됨'));` : ''} return 1;`);
}
async function open_list(b: Browser) {
  await b.evaluate(`${H}
    await until(() => { const x = document.querySelector('[data-history-open][data-account-mode="ready"]'); return x && Object.keys(x).some((k) => k.startsWith('__reactProps$')); }, 90000);
    if (!document.querySelector('dialog[open]')) document.querySelector('[data-history-open]').click();
    if (detail()) document.querySelector('[data-history-back]').click();
    // 열자마자 남아 있던 이전 목록 대신, 이번에 불러온 목록(불러오는 중이 끝난 뒤)을 본다
    await wait(150); await until(() => !(document.querySelector('dialog[open]')?.innerText ?? '').includes('이력을 불러오는 중'));
    await until(() => !detail() && (document.querySelector('[data-history-item]') || dialog_text().includes('아직 저장한 검토 결과가 없어요'))); return 1;`);
  return b.evaluate<string[]>(`${H} return titles();`);
}
async function open_item(b: Browser, title: string) {
  await open_list(b);
  await b.evaluate(`${H} const item = await until(() => [...document.querySelectorAll('[data-history-item]')].find((x) => x.querySelector('[data-history-item-title]').innerText === ${JSON.stringify(title)}));
    item.querySelector('[data-history-item-open]').click(); await until(() => detail()?.querySelector('[data-history-print]')); return 1;`);
}
const press_delete = `document.querySelector('[data-history-delete]').click(); await until(() => document.querySelector('[data-history-delete-go]'));
  document.querySelector('[data-history-delete-go]').click();`;
// 이력 세 건(답·준비 체크를 바꿔 내용이 다르다)
async function three(b: Browser, names: [string, string, string]) {
  await b.viewport(width, 900);
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await answer_first(b, 'yes');
  await step(b, 'result');
  await save(b, names[0], 1);
  await answer_first(b, 'no');
  await step(b, 'result');
  await save(b, names[1], 2);
  await set_ready(b, 'ci', true);
  await save(b, names[2], 3);
}

// gap: 닫은 뒤 다시 열기까지(0 = 닫기와 같은 순간, 창의 close 이벤트보다 먼저 다시 엶 / 300ms = 사람이 바로 다시 누름)
for (const gap of [300, 0]) test(`1. 삭제 중 창을 닫고 ${gap}ms 뒤 다시 열어도 삭제가 끝나면 목록에서 그 이력만 사라진다. 그사이 연 다른 상세와 초점은 그대로 (${width}px)`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(gap ? 9601 : 9604);
  try {
    const [a, bb, c] = ['경합 A', '경합 B', '경합 C'];
    await three(b, [a, bb, c]);
    // A: 삭제 응답 2.5초 지연 → ‘닫기’ → 바로 다시 열기
    await open_item(b, a);
    await b.evaluate(`${H} localStorage.setItem('eyum_fake_delete_delay_ms', '2500'); ${press_delete}
      await until(() => document.querySelector('[data-history-delete-confirm="deleting"]'));
      document.querySelector('[data-history-close]').click(); await until(() => !document.querySelector('dialog[open]'));
      await wait(${gap}); document.querySelector('[data-history-open]').click(); await until(() => document.querySelector('dialog[open]')); return 1;`);
    const reopened = await b.evaluate<{ first: string[]; after: string[]; rows: string[] }>(`${H}
      await until(() => document.querySelector('[data-history-item]'));
      const first = titles();
      await until(() => !fake().regulation_review_results.some((r) => r.title === ${JSON.stringify(a)}), 10000);
      await until(() => !titles().includes(${JSON.stringify(a)}), 6000).catch(() => null);
      return { first, after: titles(), rows: fake().regulation_review_results.map((r) => r.title) };`);
    assert.ok(!reopened.rows.includes(a), '서버에서 A 삭제됨');
    assert.deepEqual(reopened.after, [c, bb], `다시 연 목록에서 A가 저절로 사라지고 B·C는 남음(다시 연 직후 목록: ${reopened.first.join(', ')})`);

    // B: 삭제 응답 2.5초 지연 → Esc → 다시 열어 C 상세 → PDF 출력 버튼 초점
    await open_item(b, bb);
    await b.evaluate(`${H} ${press_delete} await until(() => document.querySelector('[data-history-delete-confirm="deleting"]')); return 1;`);
    await b.press('Escape');
    await b.until(`!document.querySelector('dialog[open]')`, 5000);
    await open_item(b, c);
    const kept = await b.evaluate<{ detail: string; focus: boolean; alert: boolean; notice: boolean }>(`${H}
      document.querySelector('[data-history-print]').focus();
      await until(() => !fake().regulation_review_results.some((r) => r.title === ${JSON.stringify(bb)}), 10000);
      await wait(800);
      return { detail: detail()?.querySelector('[data-history-title]').innerText, focus: document.activeElement === document.querySelector('[data-history-print]'),
        alert: !!document.querySelector('[data-history-delete-failed]'), notice: !!document.querySelector('[data-history-notice]') };`);
    assert.deepEqual(kept, { detail: c, focus: true, alert: false, notice: false }, 'B 삭제가 끝나도 C 상세·초점 그대로');
    await b.evaluate(`localStorage.removeItem('eyum_fake_delete_delay_ms'); return 1;`);
    assert.deepEqual(await open_list(b), [c], '목록으로 돌아가면 B 없음, C 남음');
  } finally {
    b.close();
  }
});

test(`1-2. 삭제 중 창을 닫고 같은 이력 A의 상세를 다시 열면, 삭제가 끝났을 때 목록으로 돌아가 A가 없다(상세·‘PDF 출력’ 남지 않음) (${width}px)`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9605);
  try {
    const [a, bb, c] = ['같은 상세 A', '같은 상세 B', '같은 상세 C'];
    await three(b, [a, bb, c]);
    await open_item(b, a);
    await b.evaluate(`${H} localStorage.setItem('eyum_fake_delete_delay_ms', '3000'); ${press_delete}
      await until(() => document.querySelector('[data-history-delete-confirm="deleting"]'));
      document.querySelector('[data-history-close]').click(); await until(() => !document.querySelector('dialog[open]')); return 1;`);
    // 삭제가 끝나기 전에 같은 A 상세를 다시 연다
    await open_item(b, a);
    const reopened = await b.evaluate<{ detail: string; deleted_yet: boolean }>(`${H}
      return { detail: detail()?.querySelector('[data-history-title]').innerText, deleted_yet: !fake().regulation_review_results.some((r) => r.title === ${JSON.stringify(a)}) };`);
    assert.deepEqual(reopened, { detail: a, deleted_yet: false }, '삭제가 끝나기 전에 같은 A 상세를 다시 엶');
    const after = await b.evaluate<{ detail: boolean; print: boolean; list: string[]; notice: string; focus: boolean }>(`${H}
      await until(() => !fake().regulation_review_results.some((r) => r.title === ${JSON.stringify(a)}), 10000);
      await until(() => !detail(), 5000).catch(() => null);
      await wait(300);
      return { detail: !!detail(), print: !!document.querySelector('[data-history-print]'), list: titles(),
        notice: document.querySelector('[data-history-notice]')?.innerText ?? '', focus: document.activeElement === document.querySelector('[data-history-notice]') };`);
    assert.deepEqual(after, { detail: false, print: false, list: [c, bb], notice: `이력 ‘${a}’을 삭제했어요.`, focus: true },
      '삭제가 끝나면 지금 보고 있던 A 상세에서 목록으로, A 없음, 안내에 초점');
  } finally {
    b.close();
  }
});

test(`2. 저장 응답이 삭제 완료 뒤에 와도 ③은 ‘검토 결과 저장’. 이어서 새로 저장한 이력은 ‘저장됨’ (${width}px)`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9602);
  try {
    const [s, next] = ['늦은 응답 S', '새로 저장 N'];
    await b.viewport(width, 900);
    await b.open(`${base}/regulations?country=sg&demo_user=a`);
    await answer_first(b, 'yes');
    await step(b, 'result');
    await b.evaluate(`localStorage.setItem('eyum_fake_result_reply_delay_ms', '5000'); return 1;`);
    await save(b, s, 1, false);
    const during = await b.evaluate<string>(`${H} return result_button();`);
    assert.match(during, /저장 중/, `응답을 기다리는 중(${during})`);
    // 그사이 이력 창에서 S 삭제(DB에는 이미 들어가 있다)
    await open_item(b, s);
    await b.evaluate(`${H} ${press_delete} await until(() => !detail() && document.querySelector('[data-history-notice]')); document.querySelector('[data-history-close]').click(); return 1;`);
    const late = await b.evaluate<{ button: string; note: string }>(`${H}
      await until(() => !/저장 중/.test(result_button()), 15000);
      await wait(500);
      return { button: result_button(), note: note() };`);
    assert.equal(late.button, '검토 결과 저장', `늦은 응답 뒤에도 ‘검토 결과 저장’(${late.note})`);
    assert.doesNotMatch(late.note, /^저장됨/);
    await b.evaluate(`localStorage.removeItem('eyum_fake_result_reply_delay_ms'); return 1;`);
    await save(b, next, 2);
    const after = await b.evaluate<{ button: string; note: string }>(`${H} return { button: result_button(), note: note() };`);
    assert.match(after.note, /^저장됨/, '새로 저장한 이력은 저장됨');
    assert.equal(after.button, '다시 저장');
    assert.deepEqual(await open_list(b), [next]);
  } finally {
    b.close();
  }
});

test(`3. 이미 삭제된 이력 + 목록 재조회 실패: ‘목록을 불러오지 못했어요’와 ‘다시 시도’, 재조회에 성공한 뒤에만 ‘목록을 새로 불러왔어요’ (${width}px)`, { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9603);
  try {
    const [t, u, v] = ['이미 삭제 T', '남는 U', '남는 V'];
    await three(b, [t, u, v]);
    await open_item(b, t);
    const failed = await b.evaluate<{ text: string; retry: boolean; notice: string }>(`${H}
      const db = fake(); db.regulation_review_results = db.regulation_review_results.filter((r) => r.title !== ${JSON.stringify(t)}); localStorage.setItem('eyum_fake_db', JSON.stringify(db));
      localStorage.setItem('eyum_fake_fail_lists', '1');
      ${press_delete}
      await until(() => !detail() && document.querySelector('[data-history-notice]'));
      await wait(300);
      const box = document.querySelector('[data-history-list-failed]') ?? [...document.querySelectorAll('dialog[open] [role=alert]')].at(-1);
      return { text: dialog_text(), retry: !!box?.querySelector('button'), notice: document.querySelector('[data-history-notice]').innerText };`);
    assert.ok(failed.text.includes('목록을 불러오지 못했어요'), `목록 실패 안내: ${failed.text}`);
    assert.equal(failed.retry, true, '다시 시도 버튼');
    assert.ok(!failed.text.includes('목록을 새로 불러왔어요'), `재조회 실패 때 ‘새로 불러왔어요’ 없음: ${failed.notice}`);
    const retried = await b.evaluate<{ text: string; list: string[] }>(`${H}
      (document.querySelector('[data-history-list-failed] button') ?? [...document.querySelectorAll('dialog[open] [role=alert] button')].at(-1)).click();
      await until(() => document.querySelector('[data-history-item]'));
      return { text: dialog_text(), list: titles() };`);
    assert.deepEqual(retried.list, [v, u]);
    assert.ok(retried.text.includes('목록을 새로 불러왔어요'), '재조회 성공 뒤 갱신 안내');
    assert.ok(!retried.text.includes('목록을 불러오지 못했어요'));
  } finally {
    b.close();
  }
});
