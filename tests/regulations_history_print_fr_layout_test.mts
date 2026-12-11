// 프랑스 PDF는 ‘기본 선적서류’ 앞의 서류와 확인할 업무를 전체 너비 목록으로 인쇄한다.
// COMP 묶음에 저장된 준비 시점은 제목 아래 한 줄, ‘기본 선적서류’부터는 준비 시점을 포함한 3열 표다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_fr_layout_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { history_print_html } from '../src/features/regulations/history_print.ts';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { fr_both_snapshot, fr_mixed_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';
import { export_cells, export_item, keys_of, saved, text_of } from './history_print_helpers.mts';

const rows_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows);
const thead = '<thead><tr><th scope="col">준비할 서류</th><th scope="col">담당자</th><th scope="col">준비 시점</th></tr></thead>';
const group_head = (title: string) => `<tbody class="group_head"><tr><th colspan="3" scope="rowgroup">${title}</th></tr></tbody>`;

test('프랑스 두 봉지 필수: 위쪽 목록은 저장 순서대로 서류명·담당자가 짝지어지고, 표·열 제목은 기본 선적서류부터', async () => {
  const [record] = await saved([{ snapshot: fr_both_snapshot(), title: '프랑스 · 두 봉지 필수' }]);
  const before = JSON.stringify(record.snapshot);
  const html = history_print_html(record.summary, record.snapshot);
  assert.equal(JSON.stringify(record.snapshot), before, '저장 원본 그대로');
  const comp = rows_of(record.snapshot).find((row) => row.id === 'eu_comp')!;
  const upper_start = html.indexOf('<section class="upper" data-export-upper>');
  const table_start = html.indexOf('<table data-export-table>');
  assert.ok(upper_start > 0 && upper_start < table_start, '목록이 표 위');
  const upper = html.slice(upper_start, table_start);
  // 위쪽: 그룹 제목, COMP 묶음(공식 배지), 서류·확인할 업무 — 저장된 하위 자료 전부를 저장 순서·구역대로
  assert.match(upper, /^<section class="upper" data-export-upper>\n<h2 class="group_title">품목별 준비 사항<\/h2>/);
  assert.match(upper, /<p class="bundle_head"><b>[^<]+<\/b> <span class="official">EU 공식 규칙<\/span>/);
  const docs = keys_of(upper, 'data-export-doc');
  const tasks = keys_of(upper, 'data-export-task');
  assert.deepEqual(docs, ['eu_comp:comp_certificate', 'eu_comp:private_attestation', 'eu_comp:comp_chedp_fr']);
  assert.deepEqual([...docs, ...tasks].sort(), comp.documents!.map((doc) => `eu_comp:${doc.id}`).sort());
  for (const doc of comp.documents!) {
    const attr = tasks.includes(`eu_comp:${doc.id}`) ? 'data-export-task' : 'data-export-doc';
    assert.deepEqual(export_item(upper, attr, `eu_comp:${doc.id}`), [doc.name, doc.owner], `${doc.id}: 서류명과 담당자 짝`);
  }
  assert.ok(upper.indexOf('<p class="task_head">확인할 업무') > upper.lastIndexOf('data-export-doc='), '확인할 업무 소제목은 서류 뒤');
  assert.ok(comp.timing.includes('선적 전 발급'));
  assert.ok(upper.includes(`</p>\n<p class="bundle_timing" data-export-bundle-timing>준비 시점: ${comp.timing}</p>\n<ul class="lines">`));
  for (const absent of ['<table', '<thead', 'data-export-timing', '<td>']) assert.ok(!upper.includes(absent), `위쪽에 ${absent} 없음`);
  // 아래: 열 제목이 표 시작에 한 번, 그 바로 다음이 ‘기본 선적서류’, 이어서 국가 그룹
  const table = html.slice(table_start, html.indexOf('</table>') + 8);
  assert.equal(html.split('<thead>').length - 1, 1);
  assert.ok(table.includes(`${thead}\n${group_head('기본 선적서류')}`), '열 제목 바로 아래 기본 선적서류');
  assert.ok(table.indexOf(group_head('기본 선적서류')) < table.indexOf(group_head('프랑스 서류·절차')));
  for (const row of record.snapshot.groups[1].rows) assert.deepEqual(export_cells(table, 'data-export-row', row.id), [row.name, row.owner, row.timing]);
  // 표 준비 시점이 모두 기록이라 미기록 안내 없음, 확인 목록은 표 아래 그대로
  assert.ok(!html.includes('data-print-timing-note'));
  assert.ok(html.indexOf('<section class="checks"') > html.indexOf('</table>'));
  assert.deepEqual(keys_of(html, 'data-export-check'), ['animal', 'rita', 'inspection']);
});

test('프랑스 혼합 판정: 위쪽 목록에 확정 봉지 서류만, 봉지 분리 안내는 그대로, 미확정 봉지는 확인 목록', async () => {
  const [record] = await saved([{ snapshot: fr_mixed_snapshot(), title: '프랑스 혼합' }]);
  const html = history_print_html(record.summary, record.snapshot);
  const upper = html.slice(html.indexOf('data-export-upper'), html.indexOf('<table'));
  assert.ok(text_of(upper).includes('확정 · 냉장 크림 소스 봉지 / 아직 확인할 대상 · 상온 치즈 분말 봉지'));
  assert.ok(!upper.includes('private_attestation'));
  assert.deepEqual(keys_of(html, 'data-export-check').filter((key) => key.startsWith('eu_comp')), ['eu_comp|상온 치즈 분말 봉지']);
});

test('‘기본 선적서류’ 그룹이 없는 프랑스·싱가포르 이력은 기존 3열 표 그대로', async () => {
  const sg = sg_ready_snapshot('A');
  sg.groups = sg.groups.filter((group) => group.title !== '기본 선적서류');
  const sg_html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, sg);
  assert.ok(!sg_html.includes('data-export-upper'));
  assert.ok(sg_html.includes(`${thead}\n${group_head('품목별 준비 사항')}`));
  const fr = fr_both_snapshot();
  fr.groups = fr.groups.filter((group) => group.title !== '기본 선적서류');
  const fr_html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'fr', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, fr);
  assert.ok(!fr_html.includes('data-export-upper'));
  assert.ok(fr_html.includes(`${thead}\n${group_head('품목별 준비 사항')}`));
});

test('프랑스 품목별 준비 사항에서 COMP 이외의 묶음과 단독 행은 준비 시점 없이 서류와 담당자를 표시', () => {
  const snapshot = fr_both_snapshot();
  const ci = snapshot.groups[1].rows[0];
  snapshot.groups[0].rows.push(
    { ...ci, id: 'x_single', name: '가상 단독 서류', owner: '가상 담당자', timing: '기타 단독 시점', official: true, official_label: 'EU 공식 규칙' },
    { ...ci, id: 'x_bundle', timing: '기타 묶음 시점', documents: [{ id: 'x_doc', name: '가상 묶음 서류', owner: '가상 담당자' }] },
  );
  const html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'fr', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, snapshot);
  const upper = html.slice(html.indexOf('data-export-upper'), html.indexOf('<table'));
  assert.deepEqual(export_item(upper, 'data-export-row', 'x_single'), ['가상 단독 서류', '가상 담당자']);
  assert.match(upper, /<li data-export-row="x_single"><span class="name">가상 단독 서류 <span class="official">EU 공식 규칙<\/span><\/span>/);
  assert.deepEqual(export_item(upper, 'data-export-doc', 'x_bundle:x_doc'), ['가상 묶음 서류', '가상 담당자']);
  assert.ok(!upper.includes('기타 단독 시점') && !upper.includes('기타 묶음 시점'));
  assert.ok(!html.includes('data-print-timing-note'), '위쪽 목록은 표 아래 미기록 안내의 대상이 아니다');
});

// PDF에는 COMP 상위 행의 저장 값만 한 번 표시한다. 하위 자료의 값은 상위 행에 기록된 시점을 대신할 수 없다.
for (const [label, setup, value] of [
  ['하위 서류 한 개에만 준비 시점', (docs: NonNullable<ReturnType<typeof rows_of>[number]['documents']>) => { docs.find((doc) => doc.id === 'comp_certificate')!.timing = '선적 2주 전 발급 요청'; }, '선적 2주 전 발급 요청'],
  ['모든 하위 서류·확인할 업무의 준비 시점이 같음', (docs: NonNullable<ReturnType<typeof rows_of>[number]['documents']>) => { for (const doc of docs) doc.timing = '통관 3일 전 확인'; }, '통관 3일 전 확인'],
] as const) {
  test(`프랑스 COMP 저장 이력 · ${label}: 상위 행의 준비 시점만 한 번, 기본 선적서류는 기존 3열`, async () => {
    const snapshot = fr_both_snapshot();
    const comp = rows_of(snapshot).find((row) => row.id === 'eu_comp')!;
    comp.timing = '예시 이력에 기록한 묶음 시점';
    setup(comp.documents!);
    const [record] = await saved([{ snapshot, title: `프랑스 · ${label}` }]);
    const saved_docs = rows_of(record.snapshot).find((row) => row.id === 'eu_comp')!.documents!;
    assert.ok(saved_docs.some((doc) => doc.timing === value), '전제: 다시 연 저장 이력에 입력한 시점이 있다');
    if (label.startsWith('모든')) assert.ok(saved_docs.every((doc) => doc.timing === value) && saved_docs.some((doc) => doc.kind === 'prep' || /^comp_(origin|residue|bcp)/.test(doc.id ?? '')), '전제: 서류·확인할 업무 모두 같은 값');
    const html = history_print_html(record.summary, record.snapshot);
    const upper = html.slice(html.indexOf('<section class="upper" data-export-upper>'), html.indexOf('<table data-export-table>'));
    assert.ok(upper.includes('data-export-bundle="eu_comp"'));
    assert.equal(upper.split('data-export-bundle-timing').length - 1, 1, '묶음 준비 시점 한 줄');
    assert.equal(text_of(html).split(comp.timing).length - 1, 1, '저장 당시 시점이 문서 전체에 한 번');
    assert.ok(!upper.includes('data-export-timing'), '서류별 준비 시점 없음');
    assert.ok(!text_of(html).includes(value), '문서 어디에도 COMP 하위 자료 시점 값 없음');
    // 서류·확인할 업무는 서류명·담당자만(저장 순서·구역 그대로)
    for (const doc of saved_docs) {
      const attr = keys_of(upper, 'data-export-task').includes(`eu_comp:${doc.id}`) ? 'data-export-task' : 'data-export-doc';
      assert.deepEqual(export_item(upper, attr, `eu_comp:${doc.id}`), [doc.name, doc.owner]);
    }
    // 아래 3열 표는 열 제목과 저장 준비 시점 그대로
    const table = html.slice(html.indexOf('<table data-export-table>'), html.indexOf('</table>'));
    assert.ok(table.includes(`${thead}\n${group_head('기본 선적서류')}`));
    for (const row of record.snapshot.groups[1].rows) assert.deepEqual(export_cells(table, 'data-export-row', row.id), [row.name, row.owner, row.timing]);
    assert.ok(!html.includes('data-print-timing-note'));
  });
}

test('프랑스 COMP 묶음 시점이 미기록이면 하위 값이 한 건이거나 모두 같아도 시점을 표시하지 않는다', async () => {
  for (const group_timing of [' ', '—']) {
    for (const all of [false, true]) {
      const snapshot = fr_both_snapshot();
      const comp = rows_of(snapshot).find((row) => row.id === 'eu_comp')!;
      comp.timing = group_timing;
      comp.documents!.forEach((doc, index) => { doc.timing = all || index === 0 ? '하위 서류 시점' : ''; });
      const [record] = await saved([{ snapshot, title: '묶음 시점 미기록' }]);
      const html = history_print_html(record.summary, record.snapshot);
      const upper = html.slice(html.indexOf('data-export-upper'), html.indexOf('<table data-export-table>'));
      assert.ok(upper.includes('data-export-bundle="eu_comp"'));
      for (const absent of ['data-export-bundle-timing', 'data-export-timing', '하위 서류 시점']) assert.ok(!upper.includes(absent));
    }
  }
});
