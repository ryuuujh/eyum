// 싱가포르 ‘수출 준비 서류 목록’ PDF 배치(2026-12-10): ‘품목별 준비 사항’은 프랑스와 같은 전체 너비 목록(서류명 + ‘담당자: …’),
// 준비 시점은 묶음 안 하위 자료의 저장 값 기준 — 모두 같으면 묶음 제목 아래 한 번, 다르거나 일부만 있으면 기록된 자료 아래에 그 자료 값(빈 값은 채우지 않음).
// ‘기본 선적서류’(CI·PL)부터 3열 표, 공식 배지·순서·‘적용 여부 확인 필요’ 유지.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_sg_layout_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { history_print_html, list_timing } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { sg_ready_snapshot } from './history_print_fixtures.mts';
import { export_cells, export_item, keys_of, saved, text_of } from './history_print_helpers.mts';

const thead = '<thead><tr><th scope="col">준비할 서류</th><th scope="col">담당자</th><th scope="col">준비 시점</th></tr></thead>';
const group_head = (title: string) => `<tbody class="group_head"><tr><th colspan="3" scope="rowgroup">${title}</th></tr></tbody>`;
const sfa_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'sfa_meat_fat')!;
const summary = { id: 'r', request_id: 'r', product_code: 'p', product_name: '시험 컵떡', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never;
const upper_of = (html: string) => html.slice(html.indexOf('<section class="upper" data-export-upper>'), html.indexOf('<table data-export-table>'));
const bundle_timing = (html: string) => [...html.matchAll(/<p class="bundle_timing" data-export-bundle-timing>준비 시점: ([^<]*)<\/p>/g)].map((m) => text_of(m[1]));
const doc_timings = (html: string) => [...html.matchAll(/<span class="timing" data-export-timing>/g)].length;

test('① SFA 자료 5개의 준비 시점이 모두 같으면 묶음 제목 아래 한 번만, 각 자료는 서류명·담당자만', async () => {
  const [record] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }]);
  const before = JSON.stringify(record.snapshot);
  const html = history_print_html(record.summary, record.snapshot);
  assert.equal(JSON.stringify(record.snapshot), before, '저장 원본 그대로');
  const sfa = sfa_of(record.snapshot);
  assert.equal(sfa.documents!.length, 5);
  assert.equal(new Set(sfa.documents!.map((doc) => doc.timing)).size, 1, '전제: 다섯 자료의 저장 시점이 같다');
  const upper = upper_of(html);
  assert.match(upper, /^<section class="upper" data-export-upper>\n<h2 class="group_title">품목별 준비 사항<\/h2>\n<div class="bundle" data-export-bundle="sfa_meat_fat">\n<p class="bundle_head"><b>SFA 평가·승인용 자료 준비 \(육류·동물성 유지 포함 식품\)<\/b> <span class="official">SFA 공식 규칙<\/span><\/p>\n<p class="bundle_timing" data-export-bundle-timing>준비 시점: 수입 전 · SFA 평가 요청 때<\/p>\n<ul class="lines">/);
  assert.deepEqual(bundle_timing(html), ['수입 전 · SFA 평가 요청 때'], '한 번만');
  assert.equal(text_of(upper).split('수입 전 · SFA 평가 요청 때').length - 1, 1);
  assert.equal(doc_timings(html), 0, '자료별 시점 없음');
  assert.deepEqual(keys_of(upper, 'data-export-doc'), sfa.documents!.map((doc) => `sfa_meat_fat:${doc.id}`), '저장 순서');
  for (const doc of sfa.documents!) assert.deepEqual(export_item(upper, 'data-export-doc', `sfa_meat_fat:${doc.id}`), [doc.name, doc.owner]);
  for (const absent of ['<table', '<thead', '<td>', '묶음 준비 시점']) assert.ok(!upper.includes(absent), `위쪽에 ${absent} 없음`);
});

test('② 시점이 서로 다르거나 일부만 기록되면 기록된 자료의 담당자 아래에 그 자료 값, 빈 값은 비워 둔다', () => {
  const different = sg_ready_snapshot('A');
  const docs = sfa_of(different).documents!;
  docs[0].timing = '수입 전 · SFA 평가 요청 때';
  docs[1].timing = '원료 입고 시';
  docs[2].timing = '수입 전 · SFA 평가 요청 때';
  docs[3].timing = '제조 공정 확정 후';
  docs[4].timing = '첫 수입 전';
  const html = history_print_html(summary, different);
  assert.deepEqual(bundle_timing(html), [], '공통 시점 없음');
  for (const doc of docs) assert.deepEqual(export_item(html, 'data-export-doc', `sfa_meat_fat:${doc.id}`), [doc.name, doc.owner, doc.timing], doc.id);
  // 일부만 기록: 같은 값이 두 개여도 나머지가 비면 묶음 공통으로 올리지 않고, 빈 자료는 채우지 않는다
  const partial = sg_ready_snapshot('A');
  const pdocs = sfa_of(partial).documents!;
  pdocs[1].timing = '';
  pdocs[3].timing = '  ';
  delete pdocs[4].timing;
  const phtml = history_print_html(summary, partial);
  assert.deepEqual(bundle_timing(phtml), []);
  assert.equal(doc_timings(phtml), 2);
  assert.deepEqual(export_item(phtml, 'data-export-doc', `sfa_meat_fat:${pdocs[0].id}`), [pdocs[0].name, pdocs[0].owner, '수입 전 · SFA 평가 요청 때']);
  assert.deepEqual(export_item(phtml, 'data-export-doc', `sfa_meat_fat:${pdocs[2].id}`), [pdocs[2].name, pdocs[2].owner, '수입 전 · SFA 평가 요청 때']);
  for (const doc of [pdocs[1], pdocs[3], pdocs[4]]) assert.deepEqual(export_item(phtml, 'data-export-doc', `sfa_meat_fat:${doc.id}`), [doc.name, doc.owner], `${doc.id}: 비어 있음`);
  // 위쪽 목록의 빈 시점은 표가 아니므로 ‘— 개별 준비 시점 미기록’을 만들지 않는다(표는 모두 기록)
  assert.ok(!phtml.includes('data-print-timing-note'));
  // 하나도 기록되지 않으면 아무 시점도 없다
  assert.deepEqual(list_timing([{ key: 'a', name: 'a', owner: 'o', timing: '—' }, { key: 'b', name: 'b', owner: 'o', timing: '—' }]), { shared: '', each: ['', ''] });
  assert.deepEqual(list_timing([{ key: 'a', name: 'a', owner: 'o', timing: 'x' }]), { shared: 'x', each: [''] });
});

test('③ ‘기본 선적서류’(CI·PL)부터 3열 표와 열 제목, 국가 그룹·확인 목록·공식 배지 유지', async () => {
  const [record] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }]);
  const html = history_print_html(record.summary, record.snapshot);
  const table = html.slice(html.indexOf('<table data-export-table>'), html.indexOf('</table>') + 8);
  assert.equal(html.split('<thead>').length - 1, 1);
  assert.ok(table.includes(`${thead}\n${group_head('기본 선적서류')}`), '열 제목 바로 아래 기본 선적서류');
  assert.ok(html.indexOf('data-export-upper') < html.indexOf('<table data-export-table>'));
  const [basic, local] = record.snapshot.groups.slice(1);
  assert.ok(table.indexOf(group_head(basic.title)) < table.indexOf(group_head(local.title)));
  for (const row of basic.rows) assert.deepEqual(export_cells(table, 'data-export-row', row.id), [row.name, row.owner, row.timing]);
  assert.deepEqual(export_cells(table, 'data-export-row', 'ci').slice(0, 1), ['상업송장 (CI)']);
  assert.deepEqual(export_cells(table, 'data-export-row', 'pl').slice(0, 1), ['포장명세서 (PL)']);
  for (const row of local.rows.filter((row) => row.status === '필수' && !row.documents?.length)) assert.equal(export_cells(table, 'data-export-row', row.id)[0], text_of(row.name + (row.official ? ' ' + (row.official_label ?? 'SFA 공식 규칙') : '')));
  // 확인 목록은 표 아래, 판정 대기 항목·배지 그대로
  const checks = html.slice(html.indexOf('<section class="checks"'));
  assert.ok(html.indexOf('<section class="checks"') > html.indexOf('</table>'));
  const rows = record.snapshot.groups.flatMap((group) => group.rows);
  assert.deepEqual(keys_of(checks, 'data-export-check'), rows.filter((row) => row.status === '판정 대기').map((row) => row.id));
  assert.ok(text_of(checks).includes('가공란 승인 출처·위생증명서 (달걀 자체 형태가 든 식품) SFA 공식 규칙'));
  assert.ok(!html.includes('data-print-timing-note'), '표의 준비 시점이 모두 기록');
});
