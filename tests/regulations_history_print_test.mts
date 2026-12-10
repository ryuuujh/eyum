// 이력 ‘PDF 출력’ = 공유용 ‘수출 준비 서류 목록’(2026-12-09 5차) — 문서 틀과 싱가포르 저장 값.
//   ② 완료한 CI와 미완료 PL이 둘 다 실리고 진행 표시(완료·미완료·체크·2/5·파일명)는 빠진다. 같은 제품·국가의 A/B는 준비 상태만 달라 같은 목록.
//   ③ SFA 하위 서류는 묶음 소제목 아래 한 번씩. 판정 대기·추가 조사는 ‘적용 여부 확인 필요’.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { export_list, history_print_html, print_file_base } from '../src/features/regulations/history_print.ts';
import type { ResultSummary } from '../src/features/regulations/storage.ts';
import { sg_ready_snapshot } from './history_print_fixtures.mts';
import { export_cells, export_item, keys_of, saved, text_of } from './history_print_helpers.mts';

const summary = (patch: Partial<ResultSummary> = {}): ResultSummary => ({
  id: 'r1', request_id: 'q1', product_code: 'p1', product_name: '시험 컵떡', country: 'sg', pending_count: 0,
  saved_at: '2026-12-09T08:05:00.000Z', title: '싱가포르 A 검토', ...patch,
} as ResultSummary);

test('머리: 저장 이력 제목·저장 일시와 당시 규칙 확인일, 열은 준비할 서류 | 담당자 | 준비 시점, A4 세로', () => {
  const record = summary({ saved_at: new Date(2026, 11, 9, 8, 5, 0).toISOString() });
  const snapshot = structuredClone(sg_ready_snapshot('A'));
  for (const row of snapshot.groups.flatMap((group) => group.rows).filter((row) => row.official)) {
    for (const source of [row.source, ...(row.more_sources ?? [])]) source.checked_on = '2024-06-14';
  }
  const html = history_print_html(record, snapshot);
  // 머리말(2026-12-10): 국가명 체크리스트 → 제품명(가장 크게, 라벨 없음) → 이력 제목 → 저장 일시 · 규칙 확인일
  assert.match(html, /<header class="meta" data-print-meta>\n  <p class="kicker" data-print-title><svg class="flag" data-print-flag="sg"[^>]*aria-hidden="true"[^>]*>[^]*?<\/svg><span><b class="country">싱가포르<\/b> 수출 준비 체크리스트<\/span><\/p>\n  <div class="product_row"><h1 data-print-product>시험 컵떡<\/h1><div class="brand_logo" data-print-logo[^>]*>[^]*?<\/div><\/div>\n  <dl class="facts history"><div><dt>이력 제목<\/dt><dd data-print-history-title>싱가포르 A 검토<\/dd><\/div><\/dl>\n  <dl class="facts dates">/);
  for (const absent of ['<dt>제품명</dt>', '<dt>수출국</dt>', 'data-print-country']) assert.ok(!html.includes(absent), `머리말에 ${absent} 없음`);
  assert.match(html, /<dd data-print-date>2026-12-09 08:05:00<\/dd>/);
  assert.match(html, /<dd data-print-history-title>싱가포르 A 검토<\/dd>/);
  assert.match(html, /<dt>규칙 확인일\(저장 당시\)<\/dt><dd data-print-rule-date>2024-06-14<\/dd>/);
  assert.match(html, /<thead><tr><th scope="col">준비할 서류<\/th><th scope="col">담당자<\/th><th scope="col">준비 시점<\/th><\/tr><\/thead>/);
  assert.match(html, /@page \{ size: A4 portrait;/);
  assert.match(html, /thead \{ display: table-header-group; \}/, '여러 쪽이면 열 제목 반복');
  assert.equal(print_file_base(record), '수출 준비 서류 목록 - 2026-12-09 080500 - 싱가포르 A 검토 - 시험 컵떡 - 싱가포르');
});

test('같은 날 두 번 저장한 이력의 제목·파일 이름 구분, 제목 없는 예전 이력의 기본 제목', () => {
  const a = summary({ title: '검토 1차', saved_at: new Date(2026, 11, 10, 9, 0, 0).toISOString() });
  const b = summary({ title: '검토 2차', saved_at: new Date(2026, 11, 10, 9, 15, 0).toISOString() });
  for (const record of [a, b]) {
    const html = history_print_html(record, sg_ready_snapshot('A'));
    assert.ok(html.includes(`<dd data-print-history-title>${record.title}</dd>`));
    assert.ok(html.includes(`<title>${print_file_base(record)}</title>`));
    assert.ok(print_file_base(record).includes(record.title!));
  }
  assert.notEqual(print_file_base(a), print_file_base(b));
  const old = { ...a, title: null };
  const old_title = '시험 컵떡 · 싱가포르 · 2026-12-10';
  assert.ok(history_print_html(old, sg_ready_snapshot('B')).includes(`<dd data-print-history-title>${old_title}</dd>`));
  assert.ok(print_file_base(old).includes(old_title));
  assert.notEqual(print_file_base(old), print_file_base({ ...b, title: null }));
  const invisible = { ...a, title: ' \u200b\u200d\u2060 ' };
  assert.equal(history_print_html(invisible, sg_ready_snapshot('B')), history_print_html(old, sg_ready_snapshot('B')));
  assert.equal(print_file_base(invisible), print_file_base(old));
});

test('② 완료한 CI와 미완료 PL이 둘 다 실리고, 완료·미완료·체크·진행 수·증빙 파일명은 없다', async () => {
  const [a, b] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }, { snapshot: sg_ready_snapshot('B'), title: '싱가포르 B' }]);
  assert.ok(a.snapshot.groups.flatMap((g) => g.rows).find((r) => r.id === 'ci')!.ready === true, '전제: A는 CI 완료');
  assert.ok(a.snapshot.groups.flatMap((g) => g.rows).find((r) => r.id === 'pl')!.ready === false, '전제: A는 PL 미완료');
  for (const record of [a, b]) {
    const html = history_print_html(record.summary, record.snapshot);
    assert.deepEqual(export_cells(html, 'data-export-row', 'ci'), ['상업송장 (CI)', '수출자', '선적별']);
    assert.deepEqual(export_cells(html, 'data-export-row', 'pl'), ['포장명세서 (PL)', '수출자', '선적별']);
    const text = text_of(html);
    for (const absent of ['완료', '✓', '/5', 'A_상업송장', 'A_공정도', 'B_상업송장', '.pdf', '준비 상태', '판단 근거', '자료 확인일', 'http'])
      assert.ok(!text.includes(absent), `진행 표시·증빙·근거 없음: ${absent}`);
    assert.doesNotMatch(html, /type="checkbox"|data-ready|data-evidence/);
  }
  // 같은 제품·국가에서 준비 상태·증빙만 다른 두 이력 → 같은 목록
  assert.deepEqual(export_list(a.snapshot), export_list(b.snapshot));
});

test('③ SFA 묶음: 묶음명은 소제목, 요청할 자료 5개를 저장된 담당자로 한 줄씩 한 번(같은 준비 시점은 묶음 아래 한 번), 판정 대기는 확인 목록으로만', async () => {
  const [a] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }]);
  const html = history_print_html(a.summary, a.snapshot);
  const sfa = a.snapshot.groups.flatMap((g) => g.rows).find((r) => r.id === 'sfa_meat_fat')!;
  // 싱가포르 위쪽 목록(2026-12-10): 묶음 제목 + 공식 배지, 그 아래 공통 준비 시점 한 번
  assert.match(html, /<div class="bundle" data-export-bundle="sfa_meat_fat">\n<p class="bundle_head"><b>SFA 평가·승인용 자료 준비 \(육류·동물성 유지 포함 식품\)<\/b> <span class="official">SFA 공식 규칙<\/span><\/p>\n<p class="bundle_timing" data-export-bundle-timing>준비 시점: 수입 전 · SFA 평가 요청 때<\/p>/);
  const docs = keys_of(html, 'data-export-doc');
  assert.deepEqual(docs, sfa.documents!.map((doc) => `sfa_meat_fat:${doc.id}`), '하위 자료 전부, 저장 순서, 한 번씩');
  for (const doc of sfa.documents!) assert.deepEqual(export_item(html, 'data-export-doc', `sfa_meat_fat:${doc.id}`), [doc.name, doc.owner]);
  assert.deepEqual(keys_of(html, 'data-export-task'), [], 'SFA 자료는 모두 요청할 서류');
  // 필수 행 전부 한 번씩, 판정 대기는 본문에 없음
  const rows = a.snapshot.groups.flatMap((g) => g.rows);
  assert.deepEqual([...keys_of(html, 'data-export-row'), ...keys_of(html, 'data-export-bundle')].sort(), rows.filter((r) => r.status === '필수').map((r) => r.id).sort());
  assert.deepEqual(keys_of(html, 'data-export-check'), rows.filter((r) => r.status === '판정 대기').map((r) => r.id));
  const checks = text_of(html.slice(html.indexOf('<section class="checks"')));
  assert.match(checks, /^적용 여부 확인 필요 /);
  assert.ok(checks.includes('수록 범위 밖 SFA 품목 요건 · 추가 조사 필요 · 확인 · 현지 수입자·수출 담당자 · 추가 조사 필요'));
  assert.ok(checks.includes('가공란 승인 출처·위생증명서 (달걀 자체 형태가 든 식품) SFA 공식 규칙 · 확인 · 제조사·수출국 관할 당국·현지 수입자 · 제품 정보 확인 필요'));
  // 공식/시연 구분은 화면과 같은 안내
  assert.ok(html.includes('<p class="note" data-print-official>‘SFA 공식 규칙’ 표시가 있는 항목만 공식 자료로 판정했습니다. 나머지 서류 목록과 적용 상태는 시연 예시입니다.</p>'));
  assert.doesNotMatch(export_cells(html, 'data-export-row', 'ci')[0], /공식/);
});

test('제품명·서류명 안의 기호는 글자로만 들어간다', () => {
  const snapshot = sg_ready_snapshot('A');
  snapshot.groups[1].rows[0] = { ...snapshot.groups[1].rows[0], name: '<b>송장</b> & "CI"' };
  const html = history_print_html(summary({ product_name: "컵떡 <i>'1'</i>" }), snapshot);
  assert.ok(html.includes('컵떡 &lt;i&gt;&#39;1&#39;&lt;/i&gt;') && html.includes('&lt;b&gt;송장&lt;/b&gt; &amp; &quot;CI&quot;'));
  assert.doesNotMatch(html, /<i>'1'|<b>송장/);
  const unsafe = summary({ title: '검토 <시안>/수정:2', product_name: 'a/b:c*?' });
  assert.match(history_print_html(unsafe, snapshot), /<dd data-print-history-title>검토 &lt;시안&gt;\/수정:2<\/dd>/);
  assert.doesNotMatch(print_file_base(unsafe), /[\\/:*?"<>|]/);
  const long = summary({ title: '🍡'.repeat(120) });
  assert.ok(history_print_html(long, snapshot).includes(`<dd data-print-history-title>${long.title}</dd>`));
  const filename = print_file_base(long) + '.pdf';
  assert.ok(Buffer.byteLength(filename, 'utf8') <= 255 && filename.isWellFormed());
});
