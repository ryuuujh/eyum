// 임시 저장 안내 배치 — 격리 브라우저 회귀 시험(2026-12-10)
//   평소(조치할 안내 없음): 단계 탭과 본문 사이 저장 안내 줄(#review_save_line)을 그리지 않는다.
//   ‘임시 저장 중…’·‘임시 저장됨 · 시각’·첫 입력 전 안내·‘이어서 검토’: 단계 제목 줄(배지 바로 왼쪽)에, 한 줄에 들어가지 않으면 카드 맨 아래에 한 번.
//   ① 저장 중→완료: ①·②·③ 각각, 1280px·390px에서 제목(h2)·카드 위치와 안내 자리가 그대로.
//   ② 실패 후 재시도: 실패 안내와 ‘다시 시도’는 상단 줄, 그동안 저장 상태는 숨김. 누르면 저장됨 → 상단 줄 사라짐.
//   ③ 재확인과 저장 완료 동시: 재확인은 상단 줄에 한 번, 저장 완료는 제목 줄이나 카드 아래에 한 번(상단 줄에는 없음).
//   ④ 세부 내용(details)을 모두 펼쳐도 카드 아래 안내는 한 번, 카드의 마지막 요소.
//   ⑤ (2026-12-10 후속) 실제 저장 중→완료 전환 전후 단계 설명의 줄 수·제목·카드 세로 위치가 같다: 500px ①·②, 540px ③(예전에는 설명이
//      1줄→2줄·1줄→3줄로 늘어 카드가 약 19px·38px 내려갔다). 1280px는 배지 바로 왼쪽, 390px는 카드 맨 아래에 정확히 한 번.
// 필요: 격리 화면 주소(REG_BROWSER_URL)와 Chrome. 격리 사본의 가짜 Supabase(localStorage ‘eyum_fake_db’)는 초안 저장을
//   ‘eyum_fake_draft_delay_ms’만큼 늦추고 ‘eyum_fake_fail_drafts’만큼 실패시킨다(이 가짜 계정·클라이언트는 저장소에 넣지 않는다. validation.md 참고).
// REG_BROWSER_URL=http://localhost:3967 node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_save_notice_browser_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_BROWSER_URL;
const skip = !base ? 'REG_BROWSER_URL 없음(격리 화면을 띄운 뒤 실행)' : !chrome_path ? 'Chrome 없음' : false;
type Browser = Awaited<ReturnType<typeof launch_browser>>;
const section = { hs: 'review_hs', traits: 'review_traits', result: 'review_result' } as const;
type Stage = keyof typeof section;
type View = { line: string | null; failed: boolean; recheck: number; statuses: { kind: string; slot: string; text: string }[]; h2: number; card: number;
  foot_last: boolean | null; foot_in_card: boolean | null; lines: number; badge_next: boolean | null };
// 지금 화면: 상단 줄 글, 저장 상태 요소(종류·자리), 제목·카드 위치(페이지 기준), 카드 아래 안내가 카드의 마지막 요소인지
const view = (b: Browser, stage: Stage) => b.evaluate<View>(`
  const sec = document.getElementById('${section[stage]}'); const line = document.getElementById('review_save_line');
  const statuses = [...document.querySelectorAll('[data-save-status]')].map((el) => ({ kind: el.dataset.saveStatus, slot: el.closest('[data-save-slot]')?.dataset.saveSlot ?? 'none', text: el.innerText }));
  const foot = sec.querySelector('[data-save-slot=foot]'); const card = foot?.parentElement;
  return { line: line?.innerText ?? null, failed: !!line?.querySelector('[data-save-failed]'), recheck: line ? line.querySelectorAll('[data-recheck]').length : 0, statuses,
    h2: sec.querySelector('h2').getBoundingClientRect().top + scrollY, card: sec.querySelector('[data-section-head]').nextElementSibling.getBoundingClientRect().top + scrollY,
    foot_last: foot ? card.lastElementChild === foot : null, foot_in_card: foot ? /card/.test(card.className) : null,
    lines: (() => { const p = sec.querySelector('[data-section-head] > div > p'); return Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)); })(),
    badge_next: (() => { const head = sec.querySelector('[data-save-slot=head]'); return head ? head.nextElementSibling?.hasAttribute('data-head-badge') ?? false : null; })() };`);
const ready = (stage: Stage) => `(() => { const t = document.getElementById('step_tab_${stage}'); if (!t || t.disabled) return false;
  return Object.keys(t).some((k) => k.startsWith('__reactProps$')) && !document.body.innerText.includes('진행 상태를 불러오는 중'); })()`;
async function go(b: Browser, stage: Stage) {
  await b.until(ready(stage), 60000);
  await b.evaluate(`const t = document.getElementById('step_tab_${stage}'); if (t.getAttribute('aria-selected') !== 'true') t.click(); return 1;`);
  await b.until(`document.getElementById('step_tab_${stage}').getAttribute('aria-selected') === 'true' && document.getElementById('${section[stage]}')`);
}
const set = (b: Browser, key: string, value: string) => b.evaluate(`localStorage.setItem('${key}', '${value}'); return 1;`);
async function fresh(b: Browser, width: number) {
  await b.viewport(width, 900);
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await b.evaluate(`localStorage.clear(); return 1;`);
  await b.open(`${base}/regulations?country=sg&demo_user=a`);
  await go(b, 'hs');
}
// 저장 중과 저장됨 화면을 각각 잡는다(저장을 늦춰 저장 중을 본다).
async function saving_then_saved(b: Browser, stage: Stage, act: () => Promise<unknown>) {
  await set(b, 'eyum_fake_draft_delay_ms', '1500');
  await act();
  await b.until(`document.querySelector('[data-save-status=saving]')`, 10000);
  const saving = await view(b, stage);
  await b.until(`document.querySelector('[data-save-status=saved]')`, 10000);
  const saved = await view(b, stage);
  await set(b, 'eyum_fake_draft_delay_ms', '0');
  return { saving, saved };
}
const one_status = (v: View, kind: string, where: string) => {
  assert.equal(v.statuses.length, 1, `${where}: 저장 상태 한 번 ${JSON.stringify(v.statuses)}`);
  assert.equal(v.statuses[0].kind, kind, `${where}: ${kind}`);
  assert.notEqual(v.statuses[0].slot, 'none', `${where}: 제목 줄이나 카드 아래`);
  if (v.statuses[0].slot === 'foot') assert.ok(v.foot_last && v.foot_in_card, `${where}: 카드 아래 안내는 카드의 마지막 요소`);
};

for (const width of [1280, 390]) {
  test(`${width}px: 평소 상단 줄 없음, ①·②·③ 저장 중→완료에 제목·카드 그대로, 실패 후 재시도, 재확인과 저장 완료 동시, 펼쳐도 아래 안내 한 번`, { skip, timeout: 600000 }, async () => {
    const b = await launch_browser(9700 + (width === 390 ? 1 : 0));
    const log: Record<string, unknown> = {};
    try {
      await fresh(b, width);
      // 첫 입력 전: 상단 줄 없음, 자동 저장 안내 한 번
      const first = await view(b, 'hs');
      assert.equal(first.line, null, '평소 상단 저장 안내 줄 없음');
      one_status(first, 'hint', '① 첫 입력 전');
      log.first = first;

      // ① 저장 중→완료: 단계를 넘기면 자동 임시 저장된다. 넘긴 뒤의 ②·③·① 화면에서 저장 중→저장됨을 각각 본다.
      const steps: [Stage, Stage][] = [['hs', 'traits'], ['traits', 'result'], ['result', 'hs']];
      for (const [from, to] of steps) {
        await go(b, from);
        await b.until(`!document.querySelector('[data-save-status=saving]')`, 10000);
        const { saving, saved } = await saving_then_saved(b, to, () => go(b, to));
        for (const [name, v] of [['saving', saving], ['saved', saved]] as const) {
          assert.equal(v.line, null, `${to} ${name}: 상단 줄 없음`);
          one_status(v, name, `${to} ${name}`);
        }
        assert.equal(saving.statuses[0].slot, saved.statuses[0].slot, `${to}: 저장 중과 저장됨이 같은 자리`);
        assert.ok(Math.abs(saving.h2 - saved.h2) < 0.5 && Math.abs(saving.card - saved.card) < 0.5, `${to}: 제목·카드가 움직이지 않음 ${saving.h2}/${saved.h2} ${saving.card}/${saved.card}`);
        assert.match(saved.statuses[0].text, /^임시 저장됨 · \d\d\. \d\d\. (오전|오후) \d\d:\d\d$/, `${to}: 문구·시각 형식 그대로`);
        log[`${to}_${width}`] = { saving, saved };
      }

      // ② 실패 후 재시도
      await go(b, 'hs');
      await set(b, 'eyum_fake_fail_drafts', '1');
      await go(b, 'traits');
      await b.until(`document.querySelector('#review_save_line [data-save-failed]')`, 15000);
      const failed = await view(b, 'traits');
      assert.ok(failed.failed && /임시 저장하지 못했어요\. 입력은 이 화면에 그대로 있어요\. 다시 시도/.test(failed.line ?? ''), '실패 안내와 다시 시도는 상단 줄');
      assert.equal(failed.statuses.length, 0, '실패 중에는 저장 상태를 따로 보이지 않음');
      await b.evaluate(`[...document.querySelectorAll('#review_save_line button')].find((x) => x.innerText.includes('다시 시도')).click(); return 1;`);
      await b.until(`!document.getElementById('review_save_line') && document.querySelector('[data-save-status=saved]')`, 15000);
      const retried = await view(b, 'traits');
      assert.equal(retried.line, null, '재시도 성공 뒤 상단 줄 없음');
      one_status(retried, 'saved', '재시도 뒤');
      log.failed = failed; log.retried = retried;

      // ③ 재확인과 저장 완료 동시: ②에서 답한 구성품의 저장 근거를 바꿔(제품 정보가 바뀐 것과 같다) 새로고침 → 재확인. 단계를 넘겨 저장.
      await b.evaluate(`document.querySelector('#review_question input[type=radio]').click(); return 1;`);
      await b.until(`document.querySelector('[data-save-status=saved]') && JSON.parse(localStorage.getItem('eyum_fake_db') ?? '{}').regulation_review_drafts?.[0]?.draft?.answers?.length`, 15000);
      await b.evaluate(`const db = JSON.parse(localStorage.getItem('eyum_fake_db')); const row = db.regulation_review_drafts[0];
        const part = row.draft.answers[0].part; row.draft.parts[part] = 'changed_basis'; localStorage.setItem('eyum_fake_db', JSON.stringify(db)); return 1;`);
      await b.open(`${base}/regulations?country=sg&demo_user=a`);
      await b.until(`document.querySelector('#review_save_line [data-recheck=changed]')`, 30000);
      await go(b, 'result');
      await b.until(`document.querySelector('[data-save-status=saved]')`, 15000);
      const both = await view(b, 'result');
      assert.equal(both.recheck, 1, '재확인은 상단 줄에 한 번');
      assert.ok(!(both.line ?? '').includes('임시 저장됨'), '상단 줄에 저장 완료 없음');
      one_status(both, 'saved', '재확인과 함께');
      assert.equal(await b.evaluate<number>(`return document.body.innerText.split('다시 확인할 답').length - 1;`), 1, '재확인 문구 한 번');
      log.both = both;

      // ④ 세부 내용을 모두 펼쳐도 카드 아래 안내는 한 번
      for (const stage of ['hs', 'result'] as const) {
        await go(b, stage);
        await b.evaluate(`for (const d of document.getElementById('${section[stage]}').querySelectorAll('details')) d.open = true; return 1;`);
        await new Promise((r) => setTimeout(r, 300));
        const opened = await view(b, stage);
        one_status(opened, 'saved', `${stage} 펼친 뒤`);
        log[`open_${stage}`] = opened;
      }
    } finally {
      b.close();
      if (process.env.REG_SAVE_NOTICE_LOG) console.log(JSON.stringify(log));
    }
  });
}

// ⑤ 저장 중→완료 전환 전후 비교(실제 저장, 지연 스위치로 저장 중 화면을 잡는다). 단계를 넘기면 자동 임시 저장된다.
const transitions: { width: number; stages: Stage[]; slot?: 'head' | 'foot' }[] = [
  { width: 1280, stages: ['hs', 'traits', 'result'], slot: 'head' },
  { width: 390, stages: ['hs', 'traits', 'result'], slot: 'foot' },
  { width: 500, stages: ['hs', 'traits'] },
  { width: 540, stages: ['result'] },
];
const before: Record<Stage, Stage> = { hs: 'result', traits: 'hs', result: 'traits' };
test('저장 중→완료 전환: 단계 설명 줄 수·제목·카드 세로 위치가 같고 안내는 한 번(1280 배지 왼쪽, 390 카드 맨 아래, 500 ①·②, 540 ③)', { skip, timeout: 900000 }, async () => {
  const b = await launch_browser(9705);
  const log: Record<string, unknown> = {};
  try {
    for (const { width, stages, slot } of transitions) {
      await fresh(b, width);
      for (const stage of stages) {
        await go(b, before[stage]);
        await b.until(`!document.querySelector('[data-save-status=saving]')`, 10000);
        const { saving, saved } = await saving_then_saved(b, stage, () => go(b, stage));
        const where = `${width}px ${stage}`;
        log[`${width}_${stage}`] = { saving: { slot: saving.statuses[0]?.slot, lines: saving.lines, h2: saving.h2, card: saving.card },
          saved: { slot: saved.statuses[0]?.slot, lines: saved.lines, h2: saved.h2, card: saved.card } };
        for (const [name, v] of [['saving', saving], ['saved', saved]] as const) {
          assert.equal(v.line, null, `${where} ${name}: 상단 줄 없음`);
          one_status(v, name, `${where} ${name}`);
          if (slot) assert.equal(v.statuses[0].slot, slot, `${where} ${name}: ${slot === 'head' ? '제목 줄' : '카드 맨 아래'}`);
          if (v.statuses[0].slot === 'head') assert.ok(v.badge_next, `${where} ${name}: 배지 바로 왼쪽`);
        }
        assert.equal(saving.statuses[0].slot, saved.statuses[0].slot, `${where}: 저장 중과 저장됨이 같은 자리`);
        assert.equal(saving.lines, saved.lines, `${where}: 단계 설명 줄 수 같음 ${saving.lines}→${saved.lines}`);
        assert.ok(Math.abs(saving.h2 - saved.h2) < 0.5, `${where}: 제목 세로 위치 같음 ${saving.h2}→${saved.h2}`);
        assert.ok(Math.abs(saving.card - saved.card) < 0.5, `${where}: 카드 세로 위치 같음 ${saving.card}→${saved.card}`);
      }
    }
  } finally {
    b.close();
    if (process.env.REG_SAVE_NOTICE_LOG) console.log('TRANSITIONS ' + JSON.stringify(log));
  }
});
