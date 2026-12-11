import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { eu_cn_2026 } from '../src/features/regulations/eu_cn_2026.ts';
import { lookup_fr_cn } from '../src/features/regulations/fr_cn_candidates.ts';
import { FrCnPanel, FrCnSummary } from '../src/features/regulations/fr_cn_panel.tsx';

const catalog = JSON.parse(readFileSync(new URL('../src/features/regulations/data/fr_cn_2026_en.json', import.meta.url), 'utf8'));
const read = async (heading: string) => catalog[heading];
const ids = { toggle: 'toggle', panel: 'panel', title: 'title' };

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
  const render = (open: boolean) => renderToStaticMarkup(createElement(FrCnPanel, { rows, ids, open, close() {} }));
  assert.doesNotMatch(render(false), /<table/);
  const html = render(true);
  assert.match(html, /공식 영문 품명/);
  assert.equal((html.match(/scope="row"/g) ?? []).length, 5);
  for (const row of rows) assert.ok(html.includes(row.code.replace(/^(....)(..)(..)$/, '$1.$2.$3')));
});

test('미등록·매칭 없음·자료 오류를 구분하고 재시도와 펼치기를 각각 표시', async () => {
  assert.deepEqual(await lookup_fr_cn('999999', read), []);
  await assert.rejects(lookup_fr_cn('1901.90', read), /invalid_hs6/);
  await assert.rejects(lookup_fr_cn('190190', async () => []), /unavailable/);
  await assert.rejects(lookup_fr_cn('190190', async () => catalog['1901'].map((row: object) => ({...row, description:''}))), /invalid/);
  const summary = (hs6: string | null, rows?: Awaited<ReturnType<typeof lookup_fr_cn>>, failed = false) =>
    renderToStaticMarkup(createElement(FrCnSummary, { hs6, rows, failed, ids, open:false, toggle() {}, retry() {} }));
  assert.match(summary(null), /등록하면/);
  assert.match(summary('999999', []), /찾지 못했어요/);
  assert.match(summary('190190', undefined, true), /다시 시도/);
  assert.match(summary('010121', await lookup_fr_cn('010121', read)), /후보 목록 펼치기/);
});
