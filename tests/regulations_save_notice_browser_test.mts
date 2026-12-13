// 초안 선택·자동 저장. REG_BROWSER_URL은 가짜 계정과 localStorage의 eyum_fake_db를 쓰는 격리 사본 전용.
// 저장 상태를 화면에 표시하지 않으므로 실제 저장 여부와 시점은 가짜 DB의 저장값으로 대조한다.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const out = process.env.REG_DRAFT_OUT;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const section = { hs: 'review_hs', traits: 'review_traits', result: 'review_result' } as const;
type Stage = keyof typeof section;
type View = { line: string | null; failed: boolean; recheck: number; statuses: number; h2: number; card: number; lines: number };
const draft = `JSON.parse(localStorage.getItem('eyum_fake_db') ?? '{}').regulation_review_drafts?.find(row =>
  row.product_code === document.getElementById('review_product')?.value && row.country_code === document.getElementById('export_country')?.value.toUpperCase())?.draft`;
const wait_saved = (b: Browser, stage: Stage) => b.until(`(${draft})?.flow.view === '${stage}'`, 15000);
const choice = `document.querySelector('dialog[data-draft-choice]:modal')`;
const resume = `${choice}?.querySelector('[data-draft-resume]')`;
const restart = `${choice}?.querySelector('[data-draft-restart]')`;
const cancel = `${choice}?.querySelector('[data-draft-cancel]')`;
const confirm = `${choice}?.querySelector('[data-draft-confirm]')`;
async function choose_resume(b: Browser) {
  await b.until(resume);
  await b.evaluate(`${resume}.click(); return 1;`);
  await b.until(`!${choice}`);
}
async function capture(b: Browser, name: string) {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await b.evaluate(`await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); return 1;`);
  writeFileSync(path.join(out, `${name}.png`), await b.screenshot(false));
}
const view = (b: Browser, stage: Stage) => b.evaluate<View>(`
  const sec = document.getElementById('${section[stage]}'); const line = document.getElementById('review_save_line');
  const statuses = document.querySelectorAll('[data-save-status],[data-resumed],[data-save-slot],[data-draft-choice]').length;
  return { line: line?.innerText ?? null, failed: !!line?.querySelector('[data-save-failed]'), recheck: line ? line.querySelectorAll('[data-recheck]').length : 0, statuses,
    h2: sec.querySelector('h2').getBoundingClientRect().top + scrollY, card: sec.querySelector('[data-section-head]').nextElementSibling.getBoundingClientRect().top + scrollY,
    lines: (() => { const p = sec.querySelector('[data-section-head] > div > p'); return Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)); })() };`);
const ready = (stage: Stage) => `(() => { const t = document.getElementById('step_tab_${stage}'); if (!t || t.disabled) return false;
  return Object.keys(t).some((k) => k.startsWith('__reactProps$')) && !document.body.innerText.includes('진행 상태를 불러오는 중'); })()`;
async function go(b: Browser, stage: Stage) {
  await b.until(ready(stage), 60000);
  await b.evaluate(`const t = document.getElementById('step_tab_${stage}'); if (t.getAttribute('aria-selected') !== 'true') t.click(); return 1;`);
  await b.until(`document.getElementById('step_tab_${stage}').getAttribute('aria-selected') === 'true' && document.getElementById('${section[stage]}')`);
}
const set = (b: Browser, key: string, value: string) => b.evaluate(`localStorage.setItem('${key}', '${value}'); return 1;`);
async function check_notice(b: Browser, stage: Stage, width: number) {
  const info = await b.evaluate<{ inline: boolean; below: boolean; unique: boolean; overflow: boolean }>(`
    const head = document.querySelector('#${section[stage]} [data-section-head]');
    const line = head.querySelector(':scope > #review_save_line');
    const badge = head.querySelector('[data-head-badge]');
    const rect = line.getBoundingClientRect(), right = badge.getBoundingClientRect();
    return {
      inline: rect.right <= right.left && Math.abs((rect.top + rect.bottom - right.top - right.bottom) / 2) < 1,
      below: rect.top >= right.bottom,
      unique: line.nextElementSibling === badge && document.querySelectorAll('#review_save_line').length === 1,
      overflow: head.scrollWidth > head.clientWidth || line.scrollWidth > line.clientWidth || document.documentElement.scrollWidth > innerWidth
    };`);
  assert.equal(info.unique, true, '단계 제목 안에서 배지 직전에 한 번만 표시');
  assert.equal(width === 1280 ? info.inline : info.below, true, `${width}px ${stage} 안내 정렬`);
  assert.equal(info.overflow, false, '가로 넘침 없음');
}
async function fresh(b: Browser, width: number, country: 'sg' | 'fr' = 'sg') {
  await b.viewport(width, 900);
  await b.open(`${base}/regulations?country=${country}&demo_user=a`);
  await b.evaluate(`localStorage.clear(); return 1;`);
  await b.open(`${base}/regulations?country=${country}&demo_user=a`);
  await go(b, 'hs');
}
for (const width of [1280, 390]) {
  test(`${width}px: 정상 저장은 조용하게, 실패 후 재시도·복원 후 재확인은 단계 제목에 한 번`, { skip, timeout: 180000 }, async () => {
    const b = await launch_browser(9700 + (width === 390 ? 1 : 0));
    try {
      await fresh(b, width);
      const first = await view(b, 'hs');
      assert.equal(first.line, null);
      assert.equal(first.statuses, 0);
      await set(b, 'eyum_fake_fail_drafts', '1');
      await go(b, 'traits');
      await b.until(`document.querySelector('#review_save_line [data-save-failed]')`, 15000);
      const failed = await view(b, 'traits');
      assert.ok(failed.failed && failed.line?.includes('임시 저장 실패 · 입력 내용은 유지돼요. 다시 시도'), '실패 안내와 다시 시도는 제목 줄');
      await check_notice(b, 'traits', width);
      assert.equal(failed.statuses, 0, '실패 중에는 저장 상태를 따로 보이지 않음');
      await b.evaluate(`[...document.querySelectorAll('#review_save_line button')].find((x) => x.innerText.includes('다시 시도')).click(); return 1;`);
      await wait_saved(b, 'traits');
      await b.until(`!document.getElementById('review_save_line')`);
      const recovered = await view(b, 'traits');
      assert.equal(recovered.statuses, 0);
      if (width === 1280) assert.ok(Math.abs(failed.card - recovered.card) < 0.5, '저장 실패와 복구 사이에 카드가 밀리지 않음');
      await b.until(`document.querySelector('#review_question input[type=radio]')`);
      await b.evaluate(`document.querySelector('#review_question input[type=radio]').click(); return 1;`);
      await b.until(`(${draft})?.answers?.length`, 15000);
      // 가상 제품의 원료 정보가 바뀌면, 이어서 볼 때 기존 재확인 안내가 유지된다.
      await b.evaluate(`const db = JSON.parse(localStorage.getItem('eyum_fake_db'));
        const row = db.regulation_review_drafts.find(r => r.product_code === document.getElementById('review_product').value && r.country_code === 'SG');
        const part = row.draft.answers[0].part; if (!part) throw new Error('첫 질문이 구성품인 가상 제품을 사용하세요.');
        row.draft.parts[part] = 'changed_basis'; localStorage.setItem('eyum_fake_db', JSON.stringify(db)); return 1;`);
      await b.open(`${base}/regulations?country=sg&demo_user=a`);
      await choose_resume(b);
      await b.until(`document.querySelector('#review_save_line [data-recheck=changed]')`, 30000);
      await check_notice(b, 'traits', width);
      await go(b, 'result');
      await wait_saved(b, 'result');
      const both = await view(b, 'result');
      assert.equal(both.recheck, 1);
      assert.equal(both.statuses, 0);
      assert.equal(await b.evaluate<number>(`return document.body.innerText.split('다시 확인할 답').length - 1;`), 1);
      for (const stage of ['hs', 'result'] as const) {
        await go(b, stage);
        await check_notice(b, stage, width);
        await b.evaluate(`for (const d of document.getElementById('${section[stage]}').querySelectorAll('details')) d.open = true; return 1;`);
        await wait_saved(b, stage);
        assert.equal((await view(b, stage)).statuses, 0);
      }
    } finally { b.close(); }
  });

  for (const country of ['sg', 'fr'] as const) {
    test(`${width}px ${country}: 초안 선택 팝업의 초점·배경·Esc, 이어서 검토와 새로 시작 취소·확정`, { skip, timeout: 180000 }, async () => {
      const b = await launch_browser(9710 + (width === 390 ? 2 : 0) + (country === 'fr' ? 1 : 0));
      const url = `${base}/regulations?country=${country}&demo_user=a`;
      try {
        await fresh(b, width, country);
        await go(b, 'result');
        const ci = `document.querySelector('[data-ready-item="ci"] input')`;
        await b.until(ci);
        await b.evaluate(`${ci}.click(); return 1;`);
        await b.until(`(${draft})?.ready?.length === 1`);
        const original = await b.evaluate(`return ${draft};`);
        await b.open(url);
        await b.until(`document.activeElement === ${resume}`);
        const info = await b.evaluate<{ title: string; resume: string; restart: string; locked: boolean; overflow: boolean; blur: string; background: boolean }>(`
          const card = ${choice}, rect = card.getBoundingClientRect();
          const content = document.querySelector('#review_hs, #review_traits, #review_result');
          return { title: card.innerText, resume: card.querySelector('[data-draft-resume]').innerText.trim(),
            restart: card.querySelector('[data-draft-restart]').innerText,
            background: !!content?.getBoundingClientRect().height && getComputedStyle(content).visibility === 'visible',
            blur: getComputedStyle(card, '::backdrop').backdropFilter,
            locked: getComputedStyle(document.documentElement).overflowY === 'hidden'
              && ['hs', 'traits', 'result'].every(step => document.getElementById('step_tab_' + step)?.disabled),
            overflow: document.documentElement.scrollWidth > innerWidth || card.scrollWidth > card.clientWidth
              || rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight };`);
        await capture(b, `draft_${country}_${width}`);
        assert.match(info.title, country === 'fr' ? /프랑스/ : /싱가포르/);
        assert.match(info.title, /3단계 체크리스트/);
        assert.equal(info.resume, '이어서 검토');
        assert.equal(info.restart, '새로 시작');
        assert.equal(info.background, true, '팝업 뒤의 단계 본문을 숨기지 않음');
        assert.match(info.blur, /blur\([1-9][\d.]*px\)/);
        assert.equal(info.locked, true);
        assert.equal(info.overflow, false);
        await b.press('Escape');
        assert.equal(await b.evaluate(`return !!${resume};`), true, '첫 팝업에서 Esc로 선택하지 않음');
        await b.mouse_click(5, 5);
        assert.equal(await b.evaluate(`return !!${resume};`), true, '배경 클릭으로 선택하지 않음');
        assert.deepEqual(await b.evaluate(`return ${draft};`), original);
        await choose_resume(b);
        await b.until(`${ci}?.checked && !${choice}`);
        assert.notEqual(await b.evaluate(`return getComputedStyle(document.documentElement).overflowY;`), 'hidden');
        assert.deepEqual(await b.evaluate(`return ${draft};`), original);
        await b.open(url);
        await b.until(`document.activeElement === ${resume}`);
        for (const action of ['escape', 'cancel', 'confirm']) {
          await b.evaluate(`${restart}.click(); return 1;`);
          await b.until(`document.activeElement === ${cancel} && ${confirm}`);
          assert.equal(await b.evaluate(`return document.querySelectorAll('dialog:modal').length;`), 1);
          assert.match(await b.evaluate<string>(`return ${choice}.innerText;`), /보관함 이력/);
          if (action === 'confirm') {
            await capture(b, `draft_confirm_${country}_${width}`);
            await b.evaluate(`${confirm}.click(); return 1;`);
          } else {
            await b.press(action === 'escape' ? 'Escape' : 'Enter');
            await b.until(`${restart} && ${resume} && !${confirm}`);
            assert.deepEqual(await b.evaluate(`return ${draft};`), original);
          }
        }
        await b.until(`!${choice}`);
        await wait_saved(b, 'hs');
        await b.until(ready('hs'));
        assert.equal(await b.evaluate(`return (${draft}).ready?.length ?? 0;`), 0);
        await b.open(url);
        await b.until(ready('hs'));
        assert.equal(await b.evaluate(`return !!${choice}`), false, '초기화 후 새로고침해도 선택창이 뜨지 않는다');
      } finally { b.close(); }
    });
  }
}

const transitions: { width: number; stages: Stage[] }[] = [
  { width: 1280, stages: ['hs', 'traits', 'result'] },
  { width: 390, stages: ['hs', 'traits', 'result'] },
  { width: 500, stages: ['hs', 'traits'] },
  { width: 540, stages: ['result'] },
];
const before: Record<Stage, Stage> = { hs: 'result', traits: 'hs', result: 'traits' };
test('저장 중·완료 전환에서 제목과 카드 위치 및 설명 줄 수 유지(1280·390·500·540px)', { skip, timeout: 300000 }, async () => {
  const b = await launch_browser(9705);
  try {
    for (const { width, stages } of transitions) {
      await fresh(b, width);
      for (const stage of stages) {
        await go(b, before[stage]);
        await wait_saved(b, before[stage]);
        await set(b, 'eyum_fake_draft_delay_ms', '1500');
        await go(b, stage);
        assert.equal(await b.evaluate(`return (${draft}).flow.view`), before[stage], '이전 값이 남은 저장 중 상태');
        const saving = await view(b, stage);
        await wait_saved(b, stage);
        const saved = await view(b, stage);
        await set(b, 'eyum_fake_draft_delay_ms', '0');
        const where = `${width}px ${stage}`;
        for (const current of [saving, saved]) {
          assert.equal(current.line, null, where);
          assert.equal(current.statuses, 0, where);
        }
        assert.equal(saving.lines, saved.lines, where);
        assert.ok(Math.abs(saving.h2 - saved.h2) < 0.5, where);
        assert.ok(Math.abs(saving.card - saved.card) < 0.5, where);
      }
    }
  } finally { b.close(); }
});
