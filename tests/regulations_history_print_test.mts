// 내 검토 이력 ‘PDF 출력’(2026-12-09) 회귀 시험: 인쇄 문서(history_print.ts)가 고른 이력의 저장 시점 값만, 정해진 순서로 담는지.
//   - 같은 제품·국가(싱가포르)로 이력 A 저장 → 답·준비 체크·증빙 파일명을 바꿔 다른 제목으로 B 저장 → 새 저장 모듈(새로고침)로 A·B를 다시 열어
//     각각 체크리스트 문서를 만든다(2026-12-09 3차: 종류 선택 없이 체크리스트 단독). A 문서에는 A 값만, B 문서에는 B 값만 있다.
//   - 순서: 상단 정보 → ③ 서류 요약표 → 확인 사항·판단 근거·서류별 상세. ①·② 독립 섹션 없음.
//     필터·접힘과 무관하게 저장된 전체 행·하위 서류가 들어간다(문서는 화면 상태를 받지 않는다).
//   - 예전 이력(제목·준비 상태·서류 ID 기록 없음): 기본 제목, ‘기록 없음’(‘미완료’로 채우지 않음). 준비 상태 칸은 상세 화면(SavedResult)과 같다.
//   - 증빙은 기록된 파일명만(파일 ID·주소 없음). 실제 팀 DB·Storage·OpenAI 없음, 메모리 가짜 Supabase와 가상 제품.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { history_print_html, checklist_section, print_file_base } from '../src/features/regulations/history_print.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ResultSummary } from '../src/features/regulations/storage.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { saved_ready_cell } from '../src/features/regulations/checklist_result.tsx';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { countries } from '../src/lib/workspace_navigation.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { memory_server } from './ready_sim_helpers.mts';

const sg = countries.find((item) => item.code === 'sg')!;
const product = virtual_product('test-print-cup', '시험 컵떡', [{ name: '쌀떡', animal: '없음', id: 'c1' }, { name: '시험 소스', animal: null, id: 'c2' }]);
const text_of = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ids_of = (html: string, attr: string) => [...html.matchAll(new RegExp(`${attr}="([^"]+)"`, 'g'))].map((m) => m[1]);
function summary_cells(html: string, id: string) {
  const row = html.match(new RegExp(`<tr\\b[^>]*data-print-summary-row="${id}"[^>]*>([^]*?)</tr>`));
  assert.ok(row, `요약표에 ${id} 행이 있어야 함`);
  return [...row[1].matchAll(/<t[dh]\b[^>]*>([^]*?)<\/t[dh]>/g)].map((match) => text_of(match[1]));
}
// 순서 검사: 각 글이 앞의 글보다 뒤에 나온다.
function in_order(text: string, parts: string[]) {
  let at = -1;
  for (const part of parts) {
    const next = text.indexOf(part, at + 1);
    assert.ok(next > at, `순서: ‘${part}’가 앞 항목 뒤에 있어야 함`);
    at = next;
  }
}
const entry_of = (snapshot: ReviewSnapshot, key: string) => snapshot.groups.flatMap((g) => g.rows).flatMap((row) => ready_items(row)).find((item) => item.key === key)!.entry;

// A: 동물성 원료·육류 지방·소량 함유 답, 달걀 질문 미답. CI·공정도·최종 원산지 준비 완료, 증빙 2개.
// B: 같은 제품·국가. 소량 함유 ‘아니요’, 달걀 ‘아니요’로 바꾸고 CI 해제·PL 체크, CI 증빙을 교체 파일명으로.
async function make_histories() {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const answers_a: Record<string, any> = { animal_c2: 'yes', sg_meat_fat_c2: 'yes', sg_small_amount: 'yes' };
  const probe = build_snapshot(sg, product, answers_a, {});
  const flow = entry_of(probe, 'sfa_meat_fat:meat_fat_flow_chart');
  const origin = entry_of(probe, 'sfa_meat_fat:meat_fat_origin_final');
  const snap_a = build_snapshot(sg, product, answers_a, {}, undefined, undefined, ['ci', flow, origin],
    new Map([['ci', { id: 'file-a-ci', name: 'A_상업송장_v1.pdf' }], [flow, { id: 'file-a-flow', name: 'A_공정도_초판.pdf' }]]));
  const a = await store.save_result('req-a', snap_a, '이력 A · 바이어 1차 검토');
  const answers_b = { ...answers_a, sg_small_amount: 'no', sg_egg_c2: 'no' };
  const snap_b = build_snapshot(sg, product, answers_b, {}, undefined, undefined, ['pl'],
    new Map([['ci', { id: 'file-b-ci', name: 'B_상업송장_교체본.pdf' }]]));
  const b = await store.save_result('req-b', snap_b, '이력 B · 회신 반영');
  // 새로고침: 새 저장 모듈로 목록·단건을 다시 읽는다(화면 상세 조회와 같은 값)
  const fresh = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const list = await fresh.list_results();
  const open = async (id: string) => { const saved = (await fresh.get_result(id))!; const { snapshot, ...summary } = saved; return { summary: summary as ResultSummary, snapshot: parse_snapshot(snapshot)! }; };
  return { server, list, A: await open(a.id), B: await open(b.id) };
}

test('1. 이력 A 출력: 상단 정보(제목·제품명·수출국·저장 일시) 다음 바로 ③, ①·② 독립 섹션 없음, ③ 안의 검토에 사용한 정보·판단 근거는 남는다', async () => {
  const { A, list } = await make_histories();
  assert.equal(list.length, 2);
  const html = history_print_html(A.summary, A.snapshot);
  const text = text_of(html);
  assert.match(html, /<h1 data-print-title>이력 A · 바이어 1차 검토<\/h1>/);
  assert.deepEqual(ids_of(html, 'data-print-section'), ['3'], '③만');
  for (const absent of ['1 HS 코드', '2 제품 특성', '검토에 사용한 답변', '품목코드 판단 근거', '제품 관리에서 가져온 정보', '전체 검토 보고서', '답하지 않은 질문 1개'])
    assert.ok(!text.includes(absent), `①·② 없음: ${absent}`);
  in_order(text, ['E:YUM 식품 규제 검토 · 체크리스트', '이력 A · 바이어 1차 검토', '제품명 시험 컵떡', '수출국 싱가포르', '저장 일시',
    '3 체크리스트', '남은 확인 사항', '검토에 사용한 정보', '검토 제품', '판단 근거', '서류·절차 체크리스트', '이력 A · 바이어 1차 검토 · 체크리스트 끝']);
  // ③은 체크리스트 함수 그대로
  assert.ok(html.includes(checklist_section(A.snapshot)), '저장 스냅샷의 체크리스트 전문이 인쇄 문서에 들어감');
  assert.match(html, /\bdata-print-basis\b/);
  in_order(html, ['data-print-section="3"', 'data-print-summary', 'data-print-summary-row="ci"', 'data-print-summary-row="pl"', 'data-print-remaining', 'data-print-basis', 'data-print-row="ci"']);
  // 판정·준비 상태·증빙
  const row = (id: string) => html.match(new RegExp(`<tbody class="row" data-print-row="${id}">([^]*?)</tbody>\\s*(?=<tbody|</table>)`))![1];
  assert.match(row('ci'), /data-status="필수"/);
  assert.match(text_of(row('ci')), /상업송장 \(CI\).*필수.*✓ 완료/);
  assert.match(text_of(row('pl')), /미완료/);
  assert.match(text_of(row('ci')), /A_상업송장_v1\.pdf/);
  assert.match(text_of(row('sfa_meat_fat')), /2\/5 완료/);
  assert.match(text_of(row('sfa_meat_fat')), /A_공정도_초판\.pdf/);
  for (const value of ['준비 시점', '판단 근거', '준비할 자료']) assert.ok(text_of(row('sfa_meat_fat')).includes(value), `SFA 행: ${value}`);
  assert.equal(ids_of(html, 'data-print-doc').filter((id) => id.startsWith('meat_fat_')).length, 5, 'SFA 하위 준비 자료 5개');
  assert.match(text_of(row('sfa_processed_egg')), /판정 대기/);
  assert.match(text_of(row('sfa_processed_egg')), /답이 필요한 질문/);
  for (const value of ['이력 B', 'B_상업송장_교체본.pdf']) assert.ok(!text.includes(value), `A 문서에 B 값 없음: ${value}`);
  assert.doesNotMatch(html, /file-a-ci|file-a-flow|signed|token=/);
  assert.equal(print_file_base(A.summary), '이력 A · 바이어 1차 검토 - 체크리스트');
});

test('2. 이력 B를 출력하면 B의 제목·준비 상태·증빙 파일명만, A 값과 섞이지 않는다', async () => {
  const { A, B } = await make_histories();
  const a = history_print_html(A.summary, A.snapshot);
  const b = history_print_html(B.summary, B.snapshot);
  const tb = text_of(b);
  assert.match(b, /<h1 data-print-title>이력 B · 회신 반영<\/h1>/);
  assert.ok(tb.includes('B_상업송장_교체본.pdf'));
  for (const value of ['이력 A', 'A_상업송장_v1.pdf', 'A_공정도_초판.pdf']) assert.ok(!tb.includes(value), `B: ${value} 없음`);
  // 준비 상태: A는 CI 완료·PL 미완료, B는 CI 미완료·PL 완료
  const ready = (html: string, id: string) => text_of(html.match(new RegExp(`data-print-row="${id}">([^]*?)</tr>`))![1]);
  assert.match(ready(a, 'ci'), /✓ 완료$/); assert.match(ready(a, 'pl'), /미완료$/);
  assert.match(ready(b, 'ci'), /미완료$/); assert.match(ready(b, 'pl'), /✓ 완료$/);
  for (const [html, ci, pl] of [[a, '완료', '미완료'], [b, '미완료', '완료']]) {
    for (const [id, document, state] of [['ci', '상업송장 (CI)', ci], ['pl', '포장명세서 (PL)', pl]]) {
      const cells = summary_cells(html, id).map((value) => value.replace(/^✓\s*/, ''));
      assert.ok(cells.includes(document) && cells.includes('필수') && cells.includes(state), cells.join(' | '));
    }
  }
  assert.equal(print_file_base(B.summary), '이력 B · 회신 반영 - 체크리스트');
});

test('3. 필터·접힌 행과 무관: 저장된 전체 행·하위 서류가 모두 들어가고, 준비 상태 칸은 상세 화면과 같다', async () => {
  const { A, B, server } = await make_histories();
  const before = server.tables.regulation_review_results.length;
  for (const { summary, snapshot } of [A, B]) {
    const html = history_print_html(summary, snapshot);
    const rows = snapshot.groups.flatMap((g) => g.rows);
    assert.deepEqual(ids_of(html, 'data-print-summary-row').sort(), rows.map((row) => row.id).sort(), '요약표에 저장 당시 모든 행이 각각 한 번');
    assert.deepEqual(ids_of(html, 'data-print-row'), rows.map((row) => row.id), '전체 행(필터 없음)');
    const docs = rows.flatMap((row) => (row.documents ?? []).map((doc) => doc.id ?? doc.name));
    assert.deepEqual(ids_of(html, 'data-print-doc'), docs, '하위 서류 전부(펼친 상태)');
    assert.ok(rows.some((row) => row.status === '해당 없음' || row.status === '판정 대기'), '전제: 필수 아닌 행 포함');
    // 상세 화면(필터 ‘필수’로 바꾼 상태)의 준비 상태 칸과 같은 규칙
    const screen = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
    for (const row of rows) {
      const cell = screen.match(new RegExp(`data-ready-cell="${row.id}">([^]*?)</span></div>`))![1];
      const shown = text_of(cell).replace(/ · .*$/, '').replace(/^✓/, '').replace(/준비 상태 체크 대상 아님$/, '').trim();
      const printed = text_of(html.match(new RegExp(`data-print-row="${row.id}">([^]*?)</tr>`))![1]).split(' ').pop()!;
      const state = saved_ready_cell(row);
      const expect = state.kind === 'none' ? '—' : state.kind === 'unrecorded' ? '기록 없음' : state.kind === 'row' ? (state.value ? '완료' : '미완료') : `${state.done}/${state.total} 완료`;
      assert.ok(shown.startsWith(expect.split(' ')[0]) || shown.startsWith(expect), `${row.id} 화면 ‘${shown}’ = 규칙 ‘${expect}’`);
      assert.ok(expect.endsWith(printed), `${row.id} 출력 ‘${printed}’ = 규칙 ‘${expect}’`);
      const [name, status, ready_label, owner] = summary_cells(html, row.id);
      assert.ok(name.includes(row.name) && status.includes(row.status), `${row.id} 저장 당시 서류명과 규제 판정`);
      assert.equal(ready_label.replace(/^✓\s*/, ''), expect, `${row.id} 요약 준비 상태`);
      assert.equal(owner, row.owner, `${row.id} 저장 당시 담당자`);
    }
    const filtered = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '필수', set_filter: () => {} }));
    assert.ok(ids_of(filtered, 'data-row').length < rows.length, '전제: 화면 필터는 행을 줄인다');
  }
  assert.equal(server.tables.regulation_review_results.length, before, '문서 생성은 저장하지 않는다');
});

test('4. 예전 이력(제목·준비 상태·서류 ID 기록 없음): 기본 제목, ‘기록 없음’, ‘미완료’로 채우지 않음', async () => {
  const { A } = await make_histories();
  const old: ReviewSnapshot = JSON.parse(JSON.stringify(A.snapshot), (key, value) => (key === 'ready' || key === 'evidence' || key === 'wording' ? undefined : value));
  for (const row of old.groups.flatMap((g) => g.rows)) for (const doc of row.documents ?? []) delete (doc as any).id;
  const parsed = parse_snapshot(JSON.parse(JSON.stringify(old)))!;
  const summary: ResultSummary = { ...A.summary, title: null, saved_at: new Date(2026, 11, 5, 10, 30).toISOString() };
  {
    const kind = '체크리스트';
    const html = history_print_html(summary, parsed);
    const text = text_of(html);
    assert.match(html, /<h1 data-print-title>시험 컵떡 · 싱가포르 · 2026-12-05<\/h1>/, '기본 제목(상세와 같은 title_of)');
    assert.ok(text.includes('저장 일시 2026-12-05 10:30'));
    assert.doesNotMatch(html.replace(/<style>[^]*?<\/style>/, ''), /data-ready="(open|done)"/, `${kind}: 기록 없는 값을 미완료·완료로 채우지 않음`);
    assert.ok(!/✓ 완료|\d\/\d 완료/.test(text), `${kind}: 완료 표시 없음`);
    assert.ok(text.includes('기록 없음'));
    assert.match(html, /data-print-ready-unrecorded/);
    assert.ok(!text.includes('A_상업송장_v1.pdf'), '기록 없는 증빙은 없음');
    const ci = text_of(html.match(/data-print-row="ci">([^]*?)<\/tr>/)![1]);
    assert.match(ci, /기록 없음$/);
    const sfa = text_of(html.match(/data-print-row="sfa_meat_fat">([^]*?)<\/tr>/)![1]);
    assert.match(sfa, /기록 없음$/, 'SFA 행(서류 ID 없음)도 기록 없음');
    assert.ok(summary_cells(html, 'ci').includes('기록 없음'), '예전 이력 CI 요약');
    assert.ok(summary_cells(html, 'sfa_meat_fat').includes('기록 없음'), '예전 이력 SFA 요약');
  }
  // 상세 화면도 같은 칸을 ‘기록 없음’으로 보인다
  const screen = renderToStaticMarkup(createElement(SavedResult, { snapshot: parsed, filter: '전체', set_filter: () => {} }));
  assert.match(screen, /data-ready-unrecorded-cell="ci"/);
  assert.match(screen, /data-ready-unrecorded-cell="sfa_meat_fat"/);
});

test('5. 글자 이스케이프: 제목·파일명의 꺾쇠·따옴표는 글자로만 들어간다', async () => {
  const { A } = await make_histories();
  const summary = { ...A.summary, title: '<b>시험</b> "따옴표" & 제목' };
  const html = history_print_html(summary, A.snapshot);
  assert.match(html, /<h1 data-print-title>&lt;b&gt;시험&lt;\/b&gt; &quot;따옴표&quot; &amp; 제목<\/h1>/);
  assert.equal(print_file_base(summary), 'b 시험 b 따옴표 & 제목 - 체크리스트');
});
