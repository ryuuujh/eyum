// 내 검토 이력 ‘PDF 출력’(2026-12-09) 회귀 시험: 인쇄 문서(history_print.ts)가 고른 이력의 저장 시점 값만, 정해진 순서로 담는지.
//   - 같은 제품·국가(싱가포르)로 이력 A 저장 → 답·준비 체크·증빙 파일명을 바꿔 다른 제목으로 B 저장 → 새 저장 모듈(새로고침)로 A·B를 다시 열어
//     각각 전체 보고서·체크리스트만 문서를 만든다. A 문서에는 A 값만, B 문서에는 B 값만 있다.
//   - 순서: 전체 = 상단 정보 → ① HS → ② 질문·답 → ③(남은 확인 사항 → 검토에 사용한 정보 → 서류 목록·근거). 체크리스트만 = 상단 정보 → ③.
//     두 문서의 ③은 같다. 필터·접힘과 무관하게 저장된 전체 행·하위 서류가 들어간다(문서는 화면 상태를 받지 않는다).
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

test('1. 이력 A의 전체 검토 보고서: A의 제목·질문·답·판정·준비 상태·증빙 파일명이 ①→②→③ 순서로 나오고 B 값은 없다', async () => {
  const { A, list } = await make_histories();
  assert.equal(list.length, 2);
  const html = history_print_html(A.summary, A.snapshot, 'full');
  const text = text_of(html);
  assert.match(html, /<h1 data-print-title>이력 A · 바이어 1차 검토<\/h1>/);
  for (const value of ['제품명 시험 컵떡', '수출국 싱가포르', '저장 일시', '전체 검토 보고서']) assert.ok(text.includes(value), value);
  in_order(text, ['이력 A · 바이어 1차 검토', '제품명', '수출국', '저장 일시',
    '1 HS 코드', 'HS 6자리', '현지 품목코드', '품목코드 판단 근거',
    '2 제품 특성', '검토에 사용한 답변', '시험 소스에 동물성 원료가 들어가나요?', '동물성 원료가 있어요',
    '이 완제품(시험 컵떡)이 SFA FAQ의 ‘소량 함유’ 사례에 해당하나요?', '소량 함유 사례에 해당해요',
    '답하지 않은 질문 1개', '미답', '시험 소스에 달걀',
    '3 체크리스트', '남은 확인 사항', '검토에 사용한 정보', '판단 근거', '서류·절차 체크리스트']);
  // 판정·준비 상태·증빙
  const row = (id: string) => html.match(new RegExp(`<tbody class="row" data-print-row="${id}">([^]*?)</tbody>\\s*(?=<tbody|</table>)`))![1];
  assert.match(row('ci'), /data-status="필수"/);
  assert.match(text_of(row('ci')), /상업송장 \(CI\).*필수.*✓ 완료/);
  assert.match(text_of(row('pl')), /미완료/);
  assert.match(text_of(row('ci')), /A_상업송장_v1\.pdf/);
  assert.match(text_of(row('sfa_meat_fat')), /2\/5 완료/);
  assert.match(text_of(row('sfa_meat_fat')), /A_공정도_초판\.pdf/);
  assert.match(text_of(row('sfa_processed_egg')), /판정 대기/);
  assert.match(text_of(row('sfa_processed_egg')), /답이 필요한 질문/);
  // B 값 없음
  for (const value of ['이력 B', 'B_상업송장_교체본.pdf', '소량 함유 사례가 아니에요', '달걀이 들어가지 않아요']) assert.ok(!text.includes(value), `A 문서에 B 값 없음: ${value}`);
  // 증빙 파일 ID·열기 주소 없음
  assert.doesNotMatch(html, /file-a-ci|file-a-flow|signed|token=/);
  assert.equal(print_file_base(A.summary, 'full'), '이력 A · 바이어 1차 검토 - 전체 검토 보고서');
});

test('2. 이력 A의 체크리스트만: 상단 정보 다음 바로 ③, ①·② 없음. ③은 전체 보고서와 같다', async () => {
  const { A } = await make_histories();
  const full = history_print_html(A.summary, A.snapshot, 'full');
  const only = history_print_html(A.summary, A.snapshot, 'checklist');
  const text = text_of(only);
  assert.match(only, /<h1 data-print-title>이력 A · 바이어 1차 검토<\/h1>/);
  assert.deepEqual(ids_of(only, 'data-print-section'), ['3']);
  assert.deepEqual(ids_of(full, 'data-print-section'), ['1', '2', '3']);
  for (const absent of ['1 HS 코드', '2 제품 특성', '검토에 사용한 답변', '품목코드 판단 근거']) assert.ok(!text.includes(absent), `체크리스트만: ${absent} 없음`);
  in_order(text, ['이력 A · 바이어 1차 검토', '제품명 시험 컵떡', '수출국 싱가포르', '저장 일시', '3 체크리스트', '남은 확인 사항', '검토에 사용한 정보', '서류·절차 체크리스트']);
  // ③ 부분이 두 문서에서 같다
  const part = (html: string) => html.slice(html.indexOf('<section class="step" data-print-section="3">'), html.indexOf('<p class="end"'));
  assert.equal(part(only), part(full));
  assert.equal(part(only).trim(), checklist_section(A.snapshot).trim());
  // 담당자·준비 시점·하위 준비 자료
  const sfa = text_of(only.match(/data-print-row="sfa_meat_fat">([^]*?)<\/tbody>\s*(?=<tbody|<\/table>)/)![1]);
  for (const value of ['준비 시점', '판단 근거', '준비할 자료']) assert.ok(sfa.includes(value), `SFA 행: ${value}`);
  assert.equal(ids_of(only, 'data-print-doc').filter((id) => id.startsWith('meat_fat_')).length, 5, 'SFA 하위 준비 자료 5개');
  assert.ok(!text.includes('이력 B') && !text.includes('B_상업송장_교체본.pdf'));
});

test('3. 이력 B를 열면 B 값만 나오고 A 값과 섞이지 않는다', async () => {
  const { A, B } = await make_histories();
  for (const kind of ['full', 'checklist'] as const) {
    const text = text_of(history_print_html(B.summary, B.snapshot, kind));
    assert.ok(text.includes('이력 B · 회신 반영'));
    assert.ok(text.includes('B_상업송장_교체본.pdf'));
    for (const value of ['이력 A', 'A_상업송장_v1.pdf', 'A_공정도_초판.pdf']) assert.ok(!text.includes(value), `B ${kind}: ${value} 없음`);
  }
  const b_full = text_of(history_print_html(B.summary, B.snapshot, 'full'));
  assert.ok(b_full.includes('소량 함유 사례가 아니에요') || b_full.includes('해당하지 않아요'), 'B의 소량 함유 답');
  assert.ok(b_full.includes('달걀이 들어가지 않아요'));
  assert.ok(!b_full.includes('답하지 않은 질문'), 'B는 미답 없음');
  // 준비 상태: A는 CI 완료·PL 미완료, B는 CI 미완료·PL 완료
  const ready = (html: string, id: string) => text_of(html.match(new RegExp(`data-print-row="${id}">([^]*?)</tr>`))![1]);
  const a = history_print_html(A.summary, A.snapshot, 'checklist');
  const b = history_print_html(B.summary, B.snapshot, 'checklist');
  assert.match(ready(a, 'ci'), /✓ 완료$/); assert.match(ready(a, 'pl'), /미완료$/);
  assert.match(ready(b, 'ci'), /미완료$/); assert.match(ready(b, 'pl'), /✓ 완료$/);
  // 출력은 저장 요청을 만들지 않는다(문서 생성만): 결과 행 2건 그대로
});

test('4. 필터·접힌 행과 무관: 저장된 전체 행·하위 서류가 모두 들어가고, 준비 상태 칸은 상세 화면과 같다', async () => {
  const { A, B, server } = await make_histories();
  const before = server.tables.regulation_review_results.length;
  for (const { summary, snapshot } of [A, B]) {
    const html = history_print_html(summary, snapshot, 'checklist');
    const rows = snapshot.groups.flatMap((g) => g.rows);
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
    }
    const filtered = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '필수', set_filter: () => {} }));
    assert.ok(ids_of(filtered, 'data-row').length < rows.length, '전제: 화면 필터는 행을 줄인다');
  }
  assert.equal(server.tables.regulation_review_results.length, before, '문서 생성은 저장하지 않는다');
});

test('5. 예전 이력(제목·준비 상태·서류 ID 기록 없음): 기본 제목, ‘기록 없음’, ‘미완료’로 채우지 않음', async () => {
  const { A } = await make_histories();
  const old: ReviewSnapshot = JSON.parse(JSON.stringify(A.snapshot), (key, value) => (key === 'ready' || key === 'evidence' || key === 'wording' ? undefined : value));
  for (const row of old.groups.flatMap((g) => g.rows)) for (const doc of row.documents ?? []) delete (doc as any).id;
  const parsed = parse_snapshot(JSON.parse(JSON.stringify(old)))!;
  const summary: ResultSummary = { ...A.summary, title: null, saved_at: new Date(2026, 11, 5, 10, 30).toISOString() };
  for (const kind of ['full', 'checklist'] as const) {
    const html = history_print_html(summary, parsed, kind);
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
  }
  // 상세 화면도 같은 칸을 ‘기록 없음’으로 보인다
  const screen = renderToStaticMarkup(createElement(SavedResult, { snapshot: parsed, filter: '전체', set_filter: () => {} }));
  assert.match(screen, /data-ready-unrecorded-cell="ci"/);
  assert.match(screen, /data-ready-unrecorded-cell="sfa_meat_fat"/);
});

test('6. 글자 이스케이프: 제목·파일명의 꺾쇠·따옴표는 글자로만 들어간다', async () => {
  const { A } = await make_histories();
  const summary = { ...A.summary, title: '<b>시험</b> "따옴표" & 제목' };
  const html = history_print_html(summary, A.snapshot, 'checklist');
  assert.match(html, /<h1 data-print-title>&lt;b&gt;시험&lt;\/b&gt; &quot;따옴표&quot; &amp; 제목<\/h1>/);
  assert.equal(print_file_base(summary, 'checklist'), 'b 시험 b 따옴표 & 제목 - 체크리스트');
});
