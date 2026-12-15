// 격리 화면은 tests/hs_switch_fixture.mts 참고. 이 주소에서만 브라우저의 AI 응답을 직접 제어한다.
// $env:REG_HS_SWITCH_URL='http://127.0.0.1:3987'; node --test tests/regulations_hs_switch_browser_test.mts
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { chrome_path, launch_browser } from './browser_cdp.mts';

const base = process.env.REG_HS_SWITCH_URL;
const skip = !base ? 'REG_HS_SWITCH_URL 격리 서버 없음' : !chrome_path ? 'Chrome 없음' : false;
const panel = '#sg_hs_list';
const all = '[data-hs-view="all"]';
const ai = '[data-hs-view="ai"]';
const result = '[data-hs-result]';
const remaining = '[data-hs-remaining]';
const choice = 'input[type="checkbox"][aria-label$="검토 후보로 선택"]';
type Browser = Awaited<ReturnType<typeof launch_browser>>;

async function open(b: Browser, country: string, width: number) {
  assert.match(base!, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  await b.viewport(width, width === 390 ? 844 : 900);
  await b.open(`${base}/regulations?country=${country}`);
  await b.until(`document.querySelector('${all}') && document.querySelector('${ai}:enabled') && document.querySelector('#review_product option[value="hs-many"]')`, 60000);
  await check_buttons(b, 'AI 후보 추천', null);
  // 지연 시간을 추정하지 않고 응답 시점을 지정한다. 중복·취소된 요청도 전부 기록한다.
  await b.evaluate(`
    window.hs_calls = [];
    window.hs_resolve = [];
    const original = window.fetch;
    window.fetch = (url, init) => {
      if (new URL(url, location.href).pathname !== '/api/regulations/hs_comparison') return original(url, init);
      hs_calls.push({ method: init.method, ...JSON.parse(init.body) });
      return new Promise(resolve => hs_resolve.push((data, status) => resolve(Response.json(data, { status }))));
    };
  `);
}

async function check_buttons(b: Browser, label: string, active: 'ai' | 'all' | null) {
  const state = await b.evaluate(`
    const buttons = [...document.querySelectorAll('[data-hs-view]')];
    const group = buttons[0].closest('aside');
    await document.fonts.ready;
    const rects = buttons.map(button => button.getBoundingClientRect());
    const single_line = buttons.every(button => {
      const text = [...button.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      if (!text) return false;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getClientRects().length === 1;
    });
    return {
      one_panel: document.querySelectorAll('[data-sg-hs-panel]').length === 1
        && document.querySelector('${panel}').hidden === ${active === null},
      in_card: !!group && buttons.every(button => group.contains(button) && button.checkVisibility()),
      touch_height: innerWidth > 720 || rects.every(rect => rect.height >= 44),
      single_line,
      fits: buttons.every(button => button.scrollWidth <= button.clientWidth && button.scrollHeight <= button.clientHeight),
      side_by_side: Math.abs(rects[0].top - rects[1].top) < 1 && rects[0].right < rects[1].left,
      controls: buttons.map(button => button.getAttribute('aria-controls')),
      names: buttons.map(button => button.textContent.replace(/[▲▼]/g, '').trim()),
      expanded: buttons.filter(button => button.getAttribute('aria-expanded') === 'true').map(button => button.dataset.hsView)
    };`);
  assert.deepEqual(state, { one_panel: true, in_card: true, side_by_side: true, touch_height: true, single_line: true, fits: true, controls: ['sg_hs_list', 'sg_hs_list'],
    names: ['전체 후보 보기', '✨ ' + label], expanded: active ? [active] : [] });
}

// 패널이 열릴 때의 자동 스크롤과 무관하게 안내 상자 안에서 두 버튼의 자리가 유지되는지 본다.
const button_layout = (b: Browser) => b.evaluate(`
  await document.fonts.ready;
  return [...document.querySelectorAll('[data-hs-view]')].map(button => {
    const card = button.closest('aside').getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    return [rect.left - card.left, rect.top - card.top, rect.width, rect.height].map(Math.round);
  });`);

async function click(b: Browser, selector: string) {
  await b.until(`document.querySelector('${selector}')?.checkVisibility() && !document.querySelector('${selector}').disabled`, 5000);
  await b.evaluate(`document.querySelector('${selector}').click()`);
}
async function view(b: Browser, selector: string) {
  await click(b, selector);
  await b.until(`document.querySelector('${selector}').getAttribute('aria-expanded') === 'true'`, 5000);
}
async function reopen(b: Browser) {
  const selected = await b.evaluate<string>(`return document.querySelector('[data-hs-view][aria-expanded="true"]').id;`);
  await click(b, '[data-sg-hs-close]');
  await b.until(`document.querySelector('${panel}').hidden`);
  await b.until(`document.activeElement.id === '${selected}'`, 3000);
  await view(b, '#' + selected);
}
async function switch_product(b: Browser) {
  await b.evaluate(`const p = document.querySelector('#review_product'); p.value = 'hs-many'; p.dispatchEvent(new Event('change', { bubbles: true }));`);
  await b.until(`document.querySelector('#product_regulation_review')?.dataset.product === 'hs-many'`);
  await view(b, all);
}
function displayed(code: string) {
  return [code.slice(0, 4), code.slice(4, 6), code.slice(6)].join('.');
}
function codes(n: number, hs = '190190') {
  return Array.from({ length: n }, (_, i) => hs + String(i + 1).padStart(2, '0'));
}
async function resolve_ai(b: Browser, ordered: string[], priority = ordered.length, status = 200) {
  const rows = ordered.map((code, index) => ({
    code, status: index < priority ? '우선 검토' : '추가 확인 필요', official: 'Test preparation ' + code,
    short_name: '시험 조제품 ' + code.slice(6), reason: '품목표 대조 ' + code,
    ingredient: null, evidence: null, composition_check: code + '의 제품 규격과 구성 조건을 확인하세요.',
  }));
  await b.evaluate(`hs_resolve.shift()(${JSON.stringify({ rows, unavailable: false })}, ${status});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));`);
}
async function check_rows(b: Browser, mode: 'all' | 'ai', expected: string[], checked: string[], expanded?: boolean) {
  const section = mode === 'all' ? 'table' : result;
  const state = await b.evaluate<{
    labels: string[]; checked: string[]; comparison: string[][];
    tables: number; results: number; overflow: number; paging: number; expanded?: boolean;
  }>(`
    const panel = document.querySelector('${panel}');
    const choices = [...panel.querySelectorAll('${section} ${choice}')].filter(e => e.checkVisibility());
    const labels = inputs => inputs.map(e => e.getAttribute('aria-label').split(' ')[0]);
    const comparison = '${mode}' === 'ai' ? choices.map(e => {
      const row = e.closest('li');
      return [...row.querySelectorAll('p, ul > li')].filter(el => el.checkVisibility()).map(el => el.innerText);
    }) : [];
    return { labels: labels(choices), checked: labels(choices.filter(e => e.checked)), comparison,
      paging: panel.querySelectorAll('select, [data-hs-page-size], [data-hs-next], [data-hs-prev], [aria-label="HS 후보 페이지"]').length,
      expanded: panel.querySelector('${remaining}')?.closest('details')?.open,
      tables: panel.querySelectorAll('table').length, results: panel.querySelectorAll('${result}').length,
      overflow: Math.max(panel.scrollWidth - panel.clientWidth, document.documentElement.scrollWidth - innerWidth) };`);
  assert.deepEqual(state.labels, expected.map(displayed));
  if (mode === 'ai') {
    assert.deepEqual(state.comparison, expected.map(code => ['품목표 대조 ' + code, code + '의 제품 규격과 구성 조건을 확인하세요.']));
  }
  assert.equal(state.paging, 0, '표시 개수와 쪽 이동 조작이 없다');
  assert.equal(state.expanded, expanded, '나머지 후보 접힘·펼침');
  assert.deepEqual(state.checked, expected.filter(c => checked.includes(c)).map(displayed));
  assert.equal(state.tables, mode === 'all' ? 1 : 0);
  assert.equal(state.results, mode === 'ai' ? 1 : 0);
  assert.ok(state.overflow <= 1, `${mode} 가로 넘침 ${state.overflow}px`);
}

async function capture(b: Browser, name: string, target = panel) {
  const dir = process.env.REG_HS_SCREENSHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  // 카드 전체가 보이도록 캡처할 때만 세로 길이를 늘린다. 검증은 본래 높이에서 한다.
  const [width, height, full] = await b.evaluate<number[]>(`
    await document.fonts.ready;
    return [innerWidth, innerHeight, document.documentElement.scrollHeight];`);
  await b.viewport(width, full + 80);
  try {
    const rect = await b.evaluate<{ x: number; y: number; width: number; height: number }>(`
      scrollTo({ top: 0, behavior: 'instant' });
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r = document.querySelector('${target}').getBoundingClientRect();
      return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };`);
    writeFileSync(path.join(dir, name + '.png'), await b.shot_area(rect, 1));
  } finally { await b.viewport(width, height); }
}
const pick = (b: Browser, code: string) => click(b, `${panel} input[aria-label="${displayed(code)} 검토 후보로 선택"]`);

for (const [width, country, port] of [[1280, 'sg', 9691], [1280, 'fr', 9692], [390, 'sg', 9693], [390, 'fr', 9694]] as const) {
  test(`${country} ${width} ● 추천을 먼저 열고 분석 중 접어도 버튼에 완료 표시, 다시 열면 같은 결과`, { skip, timeout: 120000 }, async () => {
    const b = await launch_browser(port + 10);
    try {
      await open(b, country, width);
      await capture(b, country + '-' + width + '-before', 'aside:has([data-hs-view])');
      const initial = await button_layout(b);
      await view(b, ai);
      await check_buttons(b, 'AI 분석 중…', 'ai');
      assert.deepEqual(await button_layout(b), initial, '분석 중 버튼 위치와 크기 유지');
      await click(b, ai);
      await b.until(`document.querySelector('${panel}').hidden`);
      const list = codes(country === 'sg' ? 10 : 5);
      await resolve_ai(b, list, 1);
      await b.until(`document.querySelector('${ai}').textContent.includes('AI 추천 결과')`);
      await check_buttons(b, 'AI 추천 결과', null);
      assert.deepEqual(await button_layout(b), initial, '분석 후 버튼 위치와 크기 유지');
      await view(b, ai);
      await check_rows(b, 'ai', list.slice(0, 1), [], false);
      await check_buttons(b, 'AI 추천 결과', 'ai');
      await pick(b, list[0]);
      await capture(b, country + '-' + width + '-after', 'aside:has([data-hs-view])');
      await view(b, all);
      await check_rows(b, 'all', list, [list[0]]);
      await check_buttons(b, 'AI 추천 결과', 'all');
      assert.equal(await b.evaluate('return hs_calls.length;'), 1);
    } finally { b.close(); }
  });

  for (const many of [false, true]) {
    const hs6 = many ? '190191' : '190190';
    const list = codes(many ? 23 : country === 'sg' ? 10 : 5, hs6);
    // 23개인 경우 우선·나머지 각각 10개를 넘어도 어느 쪽도 잘리지 않아야 한다.
    const priority = many ? 12 : country === 'sg' ? 1 : 2;
    const reversed = list.toReversed();
    const first = reversed.slice(0, priority);
    const selected = [many ? reversed[0] : list[0], reversed[priority]];
    const name = country + '-' + width + (many ? '-23' : '');

    test(`${country} ${width} ● ${list.length}개 전량 조회·AI 우선 ${priority}개, 전환·재열기·③ 선택 유지와 POST 한 번`, { skip, timeout: 120000 }, async () => {
      const b = await launch_browser(many ? port - 10 : port);
      try {
        await open(b, country, width);
        if (many) await switch_product(b);
        else await view(b, all);
        await check_rows(b, 'all', list, []);
        await pick(b, selected[0]);
        assert.equal(await b.evaluate('return hs_calls.length;'), 0);

        // 응답 대기 중 보기를 바꾸고 접었다가 열어도 새 요청을 보내거나 결과가 보기를 바꾸지 않는다.
        await view(b, ai);
        await b.until('hs_calls.length > 0');
        await check_buttons(b, 'AI 분석 중…', 'ai');
        await view(b, all);
        await view(b, ai);
        await reopen(b);
        await view(b, all);
        await check_rows(b, 'all', list, [selected[0]]);
        assert.equal(await b.evaluate('return hs_calls.length;'), 1);
        await resolve_ai(b, reversed, priority);
        await check_buttons(b, 'AI 추천 결과', 'all');
        await check_rows(b, 'all', list, [selected[0]]);
        await view(b, ai);
        await b.until(`document.querySelector('${result}')`, 5000);
        await check_rows(b, 'ai', first, [selected[0]], false);
        await capture(b, name + '-ai');
        await click(b, remaining);
        await check_rows(b, 'ai', reversed, [selected[0]], true);
        await pick(b, selected[1]);
        await view(b, all);
        await reopen(b);
        await check_rows(b, 'all', list, selected);
        await capture(b, name + '-all');
        await view(b, ai);
        await reopen(b);
        await check_rows(b, 'ai', reversed, selected, true);
        await capture(b, name + '-expanded');
        await click(b, remaining);
        await check_rows(b, 'ai', first, selected, false);
        await view(b, all);
        await check_rows(b, 'all', list, selected);
        await view(b, ai);
        await reopen(b);
        await check_rows(b, 'ai', first, selected, false);
        assert.deepEqual(await b.evaluate('return hs_calls;'), [
          { method: 'POST', country, product_code: many ? 'hs-many' : 'demo-tteokbokki', hs6 },
        ]);

        // 나머지가 닫혀 있어도 조회·AI에서 각각 고른 코드와 짧은 품명이 ③에 함께 표시된다.
        await click(b, '#step_tab_result');
        await b.until("document.querySelector('#step_tab_result').getAttribute('aria-selected') === 'true'");
        const saved = await b.evaluate(`const header = [...document.querySelectorAll('details summary')].find(el => el.innerText.includes('검토 중인 HS 후보'));
          return [...header.closest('details').querySelectorAll('li')].map(li => li.textContent.trim());`);
        assert.deepEqual(saved, selected.map(code => displayed(code) + ' 시험 조제품 ' + code.slice(6)));
      } finally { b.close(); }
    });
  }
}

test('프랑스 ● 오류는 직접 재시도로만 갱신, 우선 후보 0개여도 23개는 기본 접힘', { skip, timeout: 120000 }, async () => {
  const b = await launch_browser(9695);
  try {
    await open(b, 'fr', 1280);
    await switch_product(b);
    const list = codes(23, '190191');
    await pick(b, list[0]);
    await view(b, ai);
    await resolve_ai(b, [], 0, 503);
    await b.until("document.querySelector('[data-hs-retry]')");
    await check_buttons(b, 'AI 후보 추천', 'ai');
    await view(b, all);
    await view(b, ai);
    await reopen(b);
    assert.equal(await b.evaluate('return hs_calls.length;'), 1);
    await click(b, '[data-hs-retry]');
    await view(b, all);
    await view(b, ai);
    await resolve_ai(b, list, 0);
    await check_rows(b, 'ai', [], [], false);
    await click(b, remaining);
    await check_rows(b, 'ai', list, [list[0]], true);
    await view(b, all);
    await check_rows(b, 'all', list, [list[0]]);
    assert.equal(await b.evaluate('return hs_calls.length;'), 2);
  } finally { b.close(); }
});

test('싱가포르 ● A 선택 및 응답 대기 중 B로 바꾸면 늦은 A 응답이 B에 섞이지 않는다', { skip, timeout: 120000 }, async () => {
  const b = await launch_browser(9696);
  try {
    await open(b, 'sg', 1280);
    await view(b, all);
    await pick(b, '19019001');
    await view(b, ai);
    await switch_product(b);
    const list = codes(23, '190191');
    await check_rows(b, 'all', list, []);
    await view(b, ai);
    await resolve_ai(b, codes(10)); // A의 응답을 먼저 풀어도 B에는 표시되지 않는다.
    assert.equal(await b.evaluate(`return document.querySelector('${result}') === null;`), true);
    await resolve_ai(b, list);
    await check_rows(b, 'ai', list, []);
    assert.deepEqual(await b.evaluate('return hs_calls.map(c => c.product_code);'), ['demo-tteokbokki', 'hs-many']);
  } finally { b.close(); }
});
