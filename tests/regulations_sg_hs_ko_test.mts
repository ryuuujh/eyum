// 싱가포르 HS 8자리 후보의 한국어 참고 번역 회귀 시험(2026-12-08)
//   1. 190190 후보 10개: 코드별 번역이 정확히 짝지어지고 의미를 가르는 조건(분말/그 밖의 형태, 적합/부적합, 미만, 함유하지 않음,
//      완전 탈지 기준 중량, 소매용 포장, 제0401호~제0404호)이 맞는 품목에만 붙는다. 로컬 자료가 있으면 실제 영문과 해시 대조까지 본다.
//   2. 번역이 있는 행·없는 행 섞임, 같은 코드의 영문 변경, 후보 0개·1개, 표 위 안내 한 번.
// 가상 행은 영문을 직접 만들고 그 해시로 가상 번역 표를 만든다. 외부 호출·번역 API 없음.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_hs_ko_test.mts
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SG_HS_FILE, attach_sg_ko, find_sg_candidates, lookup_sg_hs, sg_en_sha256 } from '../src/features/regulations/sg_hs_lookup.ts';
import { sg_hs_ko } from '../src/features/regulations/sg_hs_ko.ts';
import { sg_hs_view } from '../src/features/regulations/sg_hs_view.ts';
import { SgHsListPanel, SgHsSummary } from '../src/features/regulations/sg_hs_candidates.tsx';

const codes_190190 = ['19019011', '19019019', '19019020', '19019031', '19019032', '19019039', '19019041', '19019049', '19019091', '19019099'];
const ko = (code: string) => sg_hs_ko.find((item) => item.code === code)!.ko;
const ids = { toggle: 't', panel: 'p', title: 'pt' };
const noop = () => {};
const meta = { source_name: '시험 자료', source_url: 'https://example.invalid/sg-hs', file_name: 'virtual.xls', sha256: 'x', checked_on: '2026-12-01' };
const decode = (html: string) => html.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const count = (html: string, text: string) => html.split(text).length - 1;
const panel_html = (view: ReturnType<typeof sg_hs_view>, page = 0) => decode(renderToStaticMarkup(createElement(SgHsListPanel, { view, page })));
const summary_html = (view: ReturnType<typeof sg_hs_view>) => decode(renderToStaticMarkup(createElement(SgHsSummary, { view, retry: noop, has_panel: false, open: false, toggle: noop, ids })));

test('번역 표: 190190 10개 코드, 코드 중복 없음, 해시 64자리', () => {
  assert.deepEqual(sg_hs_ko.map((item) => item.code), codes_190190, '코드·순서');
  assert.equal(new Set(sg_hs_ko.map((item) => item.code)).size, sg_hs_ko.length);
  assert.ok(sg_hs_ko.every((item) => /^[0-9a-f]{64}$/.test(item.en_sha256) && item.ko.endsWith('(KGM)')));
  assert.equal(new Set(sg_hs_ko.map((item) => item.ko)).size, 10, '번역 문장 10개가 모두 다름');
});

test('190190 번역: 의미를 가르는 조건이 맞는 품목에만 붙는다', () => {
  const has = (code: string, text: string) => ko(code).includes(text);
  const where = (text: string) => codes_190190.filter((code) => has(code, text));
  // 분말 형태(41) / 그 밖의 형태(49): 나머지는 같은 문장
  assert.ok(ko('19019041').startsWith('분말 형태인 그 밖의 대두 기반 조제품'));
  assert.ok(ko('19019049').startsWith('그 밖의 형태인 그 밖의 대두 기반 조제품'));
  assert.equal(ko('19019041').replace('분말 형태인', ''), ko('19019049').replace('그 밖의 형태인', ''), '41·49는 형태만 다름');
  assert.deepEqual(where('분말 형태'), ['19019041']);
  assert.deepEqual(where('대두'), ['19019041', '19019049']);
  // 영유아용 적합(11·19, 소매용 포장 아님) / 부적합(31~99, 20 맥아 추출물은 조건 없음)
  assert.deepEqual(where('영유아용으로 적합하고'), ['19019011', '19019019']);
  assert.deepEqual(where('소매용으로 포장하지 않은'), ['19019011', '19019019']);
  assert.deepEqual(where('영유아용으로 적합하지 않은'), ['19019031', '19019032', '19019039', '19019041', '19019049', '19019091', '19019099']);
  assert.deepEqual(where('영유아'), codes_190190.filter((code) => code !== '19019020'));
  assert.equal(ko('19019020'), '맥아 추출물 (KGM)');
  // 완전 탈지 기준 중량: 원문에 ‘BY WEIGHT ON A TOTALLY DEFATTED BASIS’가 있는 행만(11·19·39·91·20 없음)
  assert.deepEqual(where('완전 탈지 기준 중량'), ['19019031', '19019032', '19019041', '19019049', '19019099']);
  // 함유하지 않음: 코코아(31·41·49·99), 코코아 분말(39)
  assert.deepEqual(where('코코아를 함유하지 않거나'), ['19019031', '19019041', '19019049', '19019099']);
  assert.deepEqual(where('코코아 분말을 함유하지 않고'), ['19019039']);
  assert.deepEqual(where('코코아 분말'), ['19019032', '19019039'], '‘코코아 분말’(COCOA POWDER)은 32·39에만');
  // 미만: 40%·5% 기준이 원문 그대로의 품목에
  assert.deepEqual(where('40% 미만'), ['19019011', '19019019', '19019041', '19019049', '19019099']);
  assert.deepEqual(where('5% 미만'), ['19019011', '19019019', '19019031', '19019032']);
  assert.ok(has('19019011', '의료용 식품(코코아 40% 미만) 및 제0401호부터 제0404호까지의 물품으로 만든 의료용 식품(코코아 5% 미만)'), '11: 40%는 곡물 쪽, 5%는 0401~0404 쪽');
  assert.ok(has('19019019', '조제 식료품(코코아 40% 미만) 및 제0401호부터 제0404호까지의 물품으로 만든 그 밖의 조제 식료품(코코아 5% 미만)'));
  // 참조 호 범위
  assert.deepEqual(where('제0401호부터 제0404호까지'), ['19019011', '19019019', '19019031', '19019032', '19019039']);
  // 의료용 식품 / 조제 식료품 / 필드 밀크 / 따로 분류되지 않은
  assert.deepEqual(where('의료용 식품'), ['19019011', '19019091']);
  assert.deepEqual(where('필드 밀크'), ['19019031']);
  assert.deepEqual(where('따로 분류되지 않은'), ['19019091']);
  assert.deepEqual(where('맥아 추출물로 만든'), ['19019011', '19019019', '19019099']);
});

test('로컬 자료 190190: 실제 영문과 해시가 모두 맞아 10개 모두 번역, 코드·영문·단위·순서 그대로', { skip: !existsSync(SG_HS_FILE) && '로컬 자료 없음' }, async () => {
  const lookup = await lookup_sg_hs('190190');
  assert.equal(lookup.status, 'ok');
  if (lookup.status !== 'ok') return;
  assert.deepEqual(lookup.candidates.map((row) => row.code), codes_190190);
  lookup.candidates.forEach((row, i) => {
    assert.equal(row.ko, sg_hs_ko[i].ko, `${row.code} 번역 짝`);
    assert.equal(sg_en_sha256(row.description), sg_hs_ko[i].en_sha256, `${row.code} 대조 당시 영문과 같음`);
    assert.equal(row.unit, 'KGM');
  });
  // 영문 키워드와 번역 조건의 짝(분말/기타, 적합/부적합)을 실제 영문으로 대조
  for (const row of lookup.candidates) {
    assert.equal(/IN POWDER FORM/.test(row.description), row.ko!.includes('분말 형태'), `${row.code} 분말 형태`);
    assert.equal(/IN OTHER FORMS/.test(row.description), row.ko!.includes('그 밖의 형태'), `${row.code} 그 밖의 형태`);
    assert.equal(/NOT SUITABLE FOR INFANTS/.test(row.description), row.ko!.includes('영유아용으로 적합하지 않은'), `${row.code} 부적합`);
    assert.equal(/ SUITABLE FOR INFANTS/.test(row.description.replace('NOT SUITABLE', '')), row.ko!.includes('영유아용으로 적합하고'), `${row.code} 적합`);
    assert.equal(/NOT PUT UP FOR RETAIL SALE/.test(row.description), row.ko!.includes('소매용으로 포장하지 않은'), `${row.code} 소매용`);
    assert.equal(/TOTALLY DEFATTED BASIS/.test(row.description), row.ko!.includes('완전 탈지 기준 중량'), `${row.code} 완전 탈지`);
    assert.equal(/HEADINGS 0401 TO 0404/.test(row.description), row.ko!.includes('제0401호부터 제0404호까지'), `${row.code} 참조 호`);
    assert.equal((row.description.match(/LESS THAN/g) ?? []).length, (row.ko!.match(/미만/g) ?? []).length, `${row.code} 미만 개수`);
    assert.equal(/NOT CONTAINING/.test(row.description), row.ko!.includes('함유하지 않'), `${row.code} 함유하지 않음`);
  }
  const pages = [0, 1].map(page => panel_html(sg_hs_view('190190', lookup), page));
  for (const page of pages) {
    assert.equal(count(page, 'data-sg-hs-ko-note'), 1, '각 페이지 표 위 안내 한 번');
    assert.equal(count(page, 'data-sg-hs-ko='), 5);
  }
  const html = pages.join('');
  assert.equal(count(html, 'data-sg-hs-ko='), 10);
  // 각 후보의 한국어 번역과 영문 원문이 같은 행에서 이 순서로 이어진다.
  for (const [i, row] of lookup.candidates.entries()) {
    const tr = html.match(new RegExp(`<tr data-sg-hs-row="${row.code}">(.*?)</tr>`))![1];
    const korean_cell = `<td class="sg_hs_ko_cell"><span lang="ko" class="sg_hs_ko" data-sg-hs-ko="true">${sg_hs_ko[i].ko}</span></td>`;
    const english_cell = `<td class="sg_hs_desc"><span lang="en" class="sg_hs_en">${row.description}</span></td>`;
    assert.ok(tr.includes(korean_cell + english_cell), `${row.code} 한국어 번역 다음에 같은 후보의 영문 원문`);
  }
});

// 가상 영문 행과 그 해시로 만든 가상 번역 표
const en = (n: number) => `VIRTUAL PREPARATION ${n} NOT CONTAINING COCOA (KGM)`;
const rows = [1, 2, 3].map((n) => ({ code: `9999990${n}`, description: en(n), unit: 'KGM' }));
const table = [
  { code: '99999901', en_sha256: sg_en_sha256(en(1)), ko: '가상 조제품 1 (KGM)' },
  { code: '99999903', en_sha256: sg_en_sha256(en(3)), ko: '가상 조제품 3 (KGM)' },
];

test('번역 있는 행·없는 행 섞임: 코드 옆에 한국어 번역, 이어서 영문 원문, 번역 없는 행은 한국어 칸만 비움', () => {
  const lookup = find_sg_candidates({ ...meta, row_count: 3, rows: [rows[2], rows[0], rows[1]] }, '999999', table);
  assert.equal(lookup.status, 'ok');
  if (lookup.status !== 'ok') return;
  assert.deepEqual(lookup.candidates.map((row) => [row.code, row.ko ?? null]), [['99999901', '가상 조제품 1 (KGM)'], ['99999902', null], ['99999903', '가상 조제품 3 (KGM)']]);
  const html = panel_html(sg_hs_view('999999', lookup));
  assert.equal(count(html, 'data-sg-hs-ko-note'), 1, '안내 한 번');
  assert.equal(count(html, '한국어 참고 번역'), 1, '라벨을 행마다 반복하지 않음');
  assert.match(html, /<th scope="col">HS 코드<\/th><th scope="col">한국어 번역<\/th><th scope="col">영문 원문<\/th><th scope="col">단위<\/th>/, '나란히 비교 4열');
  assert.match(html, /data-sg-hs-columns="4"/);
  assert.ok(html.indexOf('data-sg-hs-ko-note') < html.indexOf('<table'), '안내는 표 위');
  const cells = [...html.matchAll(/<tr data-sg-hs-row="(\d{8})"><th[^>]*>[^<]*<\/th><td class="sg_hs_ko_cell">(.*?)<\/td><td class="sg_hs_desc">(.*?)<\/td><td[^>]*><span[^>]*>단위 <\/span>([^<]+)<\/td><\/tr>/g)];
  assert.deepEqual(cells.map((cell) => cell[1]), ['99999901', '99999902', '99999903'], '코드 순서 유지');
  assert.equal(cells[0][2], '<span lang="ko" class="sg_hs_ko" data-sg-hs-ko="true">가상 조제품 1 (KGM)</span>');
  assert.equal(cells[1][2], '', '번역 없는 행은 한국어 칸만 빈 칸');
  assert.equal(cells[2][2], '<span lang="ko" class="sg_hs_ko" data-sg-hs-ko="true">가상 조제품 3 (KGM)</span>');
  cells.forEach((cell, i) => assert.equal(cell[3], `<span lang="en" class="sg_hs_en">${en(i + 1)}</span>`, '한국어 칸 다음은 같은 후보의 영문 칸'));
  assert.ok(cells.every((cell) => cell[4] === 'KGM'), '단위 그대로');
  assert.doesNotMatch(html, /<button[^>]*>[^<]*번역/, '번역 토글 없음');
});

test('같은 코드의 영문이 바뀌면 번역을 붙이지 않고, 번역이 하나도 없으면 안내도 없다', () => {
  const changed = [{ ...rows[0], description: `${en(1)} AMENDED` }, { ...rows[2], description: en(3).replace('COCOA', 'COCOA POWDER') }];
  assert.deepEqual(attach_sg_ko(changed, table).map((row) => row.ko ?? null), [null, null]);
  assert.equal(attach_sg_ko([{ ...rows[0], description: en(1) + ' ' }], table)[0].ko, undefined, '공백 한 칸 차이도 영문만');
  assert.equal(attach_sg_ko([{ ...rows[0], ko: '자료에 섞여 온 번역' }], [])[0].ko, undefined, '표에 없으면 자료의 ko도 버림');
  const lookup = find_sg_candidates({ ...meta, row_count: 2, rows: changed }, '999999', table);
  const html = panel_html(sg_hs_view('999999', lookup));
  assert.equal(count(html, 'data-sg-hs-ko'), 0, '번역·안내 없음');
  assert.match(html, /<th scope="col">HS 코드<\/th><th scope="col">영문 원문<\/th><th scope="col">단위<\/th>/, '번역이 전부 없으면 영문만 3열');
  assert.doesNotMatch(html, /sg_hs_ko_cell|한국어 번역/, '빈 한국어 열을 만들지 않음');
  assert.ok(html.includes(`${en(1)} AMENDED`), '바뀐 영문은 그대로 표시');
  // 실제 번역 표도 코드만 같고 영문이 다르면 붙지 않는다
  assert.equal(attach_sg_ko([{ code: '19019041', description: 'SOYA-BASED PREPARATIONS IN POWDER FORM (KGM)', unit: 'KGM' }])[0].ko, undefined);
});

test('후보 1개: 요약 칸에서 한국어 번역 다음 영문 원문과 안내 한 번 / 후보 0개: 번역·안내 없음', () => {
  const one = sg_hs_view('999999', find_sg_candidates({ ...meta, row_count: 1, rows: [rows[0]] }, '999999', table));
  const html = summary_html(one);
  assert.equal(count(html, 'data-sg-hs-ko-note'), 1);
  assert.ok(html.includes(`가상 조제품 1 (KGM)</span><span lang="en" class="sg_hs_en">${en(1)}</span>`), '번역 바로 아래 영문');
  assert.equal(count(html, '가상 조제품 1 (KGM)'), 1);
  const one_plain = summary_html(sg_hs_view('999999', find_sg_candidates({ ...meta, row_count: 1, rows: [rows[1]] }, '999999', table)));
  assert.equal(count(one_plain, 'data-sg-hs-ko'), 0, '번역 없는 1개는 영문만·안내 없음');
  const zero = sg_hs_view('888888', find_sg_candidates({ ...meta, row_count: 1, rows: [rows[0]] }, '888888', table));
  assert.equal(zero.kind, 'empty');
  assert.equal(count(summary_html(zero), 'data-sg-hs-ko'), 0);
  assert.equal(panel_html(zero), '');
});
