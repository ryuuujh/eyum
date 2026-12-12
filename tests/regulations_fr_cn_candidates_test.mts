import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { eu_cn_2026 } from '../src/features/regulations/eu_cn_2026.ts';
import { lookup_fr_cn } from '../src/features/regulations/fr_cn_candidates.ts';
import { FrCnPanel, FrCnSummary } from '../src/features/regulations/fr_cn_panel.tsx';
import { HsCandidatePanel } from '../src/features/regulations/hs_comparison_panel.tsx';

const catalog = JSON.parse(readFileSync(new URL('../src/features/regulations/data/fr_cn_2026_en.json', import.meta.url), 'utf8'));
const read = async (heading: string) => catalog[heading];
const ids = { ai: 'ai', toggle: 'toggle', panel: 'panel', title: 'title' };

test('2026년 CN 전 품목의 모든 HS 6자리로 해당 8자리 코드만 순서대로 조회', async () => {
  const groups = new Map<string, string[]>();
  for (const [heading, suffixes] of Object.entries(eu_cn_2026)) {
    for (const suffix of suffixes.split(' ')) {
      const code = heading + suffix;
      const prefix = code.slice(0, 6);
      if (!groups.has(prefix)) groups.set(prefix, []);
      groups.get(prefix)!.push(code);
    }
  }
  for (const [prefix, codes] of groups) {
    const result = await lookup_fr_cn(prefix, read);
    assert.deepEqual(result.map(row => row.code), codes, prefix);
    assert.ok(result.every(row => row.description.trim() && row.detail.trim()), prefix);
  }
  assert.equal((await lookup_fr_cn('010121', read))[0].code, '01012100');
});

test('190190의 다섯 코드와 공식 품명, 서로 다른 Other의 설명이 펼친 패널에 표시됨', async () => {
  const rows = await lookup_fr_cn('190190', read);
  assert.deepEqual(rows.map(row => row.code), ['19019011', '19019019', '19019091', '19019095', '19019099']);
  assert.equal(rows[1].description, 'Other');
  assert.equal(rows[4].description, 'Other');
  assert.notEqual(rows[1].detail, rows[4].detail);
  const render = (open: boolean) => renderToStaticMarkup(createElement(HsCandidatePanel, {
    catalog: { country: 'fr', rows }, ids, active_view: open ? 'all' : null, close() {},
    comparison: { result: null, loading: false, error: '', async compare() {}, remaining_open: false, set_remaining_open() {} },
  }));
  assert.doesNotMatch(render(false), /<table/);
  const html = render(true);
  assert.match(html, /공식 영문 품명/);
  assert.equal((html.match(/scope="row"/g) ?? []).length, 5);
  assert.doesNotMatch(html, /data-hs-next|data-hs-prev|data-hs-page-size|HS 후보 표시 개수/);
  for (const row of rows) assert.ok(html.includes(row.code.replace(/^(....)(..)(..)$/, '$1.$2.$3')));
});

test('미등록·매칭 없음·자료 오류를 구분하고 재시도와 펼치기를 각각 표시', async () => {
  assert.deepEqual(await lookup_fr_cn('999999', read), []);
  await assert.rejects(lookup_fr_cn('1901.90', read), /invalid_hs6/);
  await assert.rejects(lookup_fr_cn('190190', async () => []), /unavailable/);
  await assert.rejects(lookup_fr_cn('190190', async () => catalog['1901'].map((row: object) => ({...row, description:''}))), /invalid/);
  const summary = (hs6: string | null, rows?: Awaited<ReturnType<typeof lookup_fr_cn>>, failed = false) =>
    renderToStaticMarkup(createElement(FrCnSummary, { hs6, rows, failed, ids, active_view: null, ai_status: 'idle', toggle() {}, retry() {} }));
  assert.match(summary(null), /등록하면/);
  assert.match(summary('999999', []), /찾지 못했어요/);
  assert.match(summary('190190', undefined, true), /다시 시도/);
  const ready = summary('010121', await lookup_fr_cn('010121', read));
  assert.match(ready, /전체 후보 보기/);
  assert.match(ready, /✨<\/span> AI 후보 추천/);
  assert.equal(ready.match(/aria-controls="panel"/g)?.length, 2);
  assert.doesNotMatch(summary('999999', []), /data-hs-view/);
});

test('190190 다섯 행의 한국어와 영문을 같은 행에 표시하고 Other 두 품목군을 구분', async () => {
  const rows = await lookup_fr_cn('190190', read);
  const html = renderToStaticMarkup(createElement(FrCnPanel, { rows }));
  const cells = [...html.matchAll(/<tr><th scope="row"[^>]*>(.*?)<\/th><td[^>]*><div lang="ko"[^>]*><span>(.*?)<\/span><div[^>]*>세부 설명 · (.*?)<\/div><\/div><\/td><td[^>]*><span lang="en">(.*?)<\/span>/g)];
  assert.deepEqual(cells.map(cell => cell[1].replaceAll('.', '')), rows.map(row => row.code));
  assert.match(cells[0][2], /90% 이상/);
  assert.equal(cells[1][2], '기타 맥아 추출물');
  assert.match(cells[1][3], /90% 미만/);
  assert.match(cells[2][2], /1.5% 미만.*5% 미만/);
  assert.match(cells[3][2], /30% 이하/);
  assert.equal(cells[4][2], '기타 조제 식료품');
  assert.match(cells[4][3], /40% 미만.*5% 미만.*맥아 추출물 자체.*1901.90.91.*1901.90.95.*제외/);
  assert.deepEqual(cells.map(cell => cell[3]), rows.map(row => row.detail_ko));
  assert.equal(cells[1][4], 'Other');
  assert.equal(cells[4][4], 'Other');
  assert.equal(html.split('한국어 참고 번역').length - 1, 1);
});

test('품명이나 세부 설명이 달라진 행은 번역을 숨기고 대조된 번역이 없으면 열·안내를 생략', async () => {
  for (const field of ['description', 'detail']) {
    const rows = await lookup_fr_cn('190190', async () => catalog['1901'].map((row: {code:string}) =>
      row.code === '19019019' ? { ...row, [field]: 'New text' } : row));
    assert.equal(rows[1].ko, undefined);
    assert.equal(rows[1].detail_ko, undefined);
    assert.equal(rows.filter(row => row.ko).length, 4);
  }
  const rows = await lookup_fr_cn('010121', read);
  const html = renderToStaticMarkup(createElement(FrCnPanel, { rows }));
  assert.match(html, /공식 영문 품명/);
  assert.doesNotMatch(html, /한국어 번역|한국어 참고 번역/);
});
