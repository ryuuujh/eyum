// 이력 PDF 출력 보완 회귀 시험(2026-12-09 2차): 인쇄 문서(history_print.ts)를 저장·다시 열기를 거친 스냅샷으로 만든다.
//   1. 프랑스 COMP 봉지별 판정이 달라 ‘필수’와 ‘판정 대기’에 함께 센 행: ③ 건수 요약 바로 아래에 이유 한 줄(두 종류 PDF 모두), COMP 서류 행은 한 번만.
//      이력 상세 화면의 필터 겹침 안내(SavedResult, data-filter-overlap)와 같은 기준. 겹침이 없는 이력에는 설명 없음.
//   2. 싱가포르 출처의 저장된 근거 위치(section)·확인 시 주의사항(note): 대표 출처·추가 출처 바로 아래. 값이 없으면 라벨·빈 줄 없음.
//      지금 규칙 데이터(sg_rules.ts)가 아니라 이력에 저장된 문구. A·B에 다른 문구를 저장하면 각자 자기 문구만. 두 필드가 없는 예전 이력도 출력.
// 메모리 가짜 Supabase(ready_sim_helpers.mts)와 가상 제품만. node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_detail_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { history_print_html, overlap_notes } from '../src/features/regulations/history_print.ts';
import { parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ResultSummary } from '../src/features/regulations/storage.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { row_matches } from '../src/features/regulations/checklist.ts';
import { sg_sources } from '../src/features/regulations/sg_rules.ts';
import { memory_server } from './ready_sim_helpers.mts';
import { approved_title, egg_row_id, fr_both_snapshot, fr_mixed_snapshot, sg_source_snapshot, strip_source_details } from './history_print_fixtures.mts';

// 2026-12-09 3차: 출력은 체크리스트 한 종류(종류 선택 없음). 단정 메시지에 쓰는 이름.
const kinds = ['체크리스트'] as const;
const text_of = (html: string) => html.replace(/<style>[^]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const count = (text: string, part: string) => text.split(part).length - 1;
const rows_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows);
// 저장 → 새 저장 모듈로 다시 열기(화면 상세 조회와 같은 값)
async function saved(list: { snapshot: ReviewSnapshot; title: string }[]) {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  const ids: string[] = [];
  for (const [index, item] of list.entries()) ids.push((await store.save_result(`req-${index}`, item.snapshot, item.title)).id);
  const fresh = supabase_review_store(server.client_for('demo-a'), 'demo-a');
  return Promise.all(ids.map(async (id) => {
    const { snapshot, ...summary } = (await fresh.get_result(id))!;
    return { summary: summary as ResultSummary, snapshot: parse_snapshot(snapshot)! };
  }));
}
const screen_overlap = (snapshot: ReviewSnapshot) => {
  const html = renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {} }));
  const match = html.match(/data-filter-overlap[^>]*>([^]*?)<\/p>/);
  return match ? text_of(match[1]) : null;
};
const COMP_NOTE = 'EU 복합식품 반입 증명은 봉지별 판정이 달라 ‘필수’와 ‘판정 대기’에 모두 포함됩니다. 전체 건수에서는 한 건으로 셉니다.';

test('1. 프랑스 COMP 냉장 소스 봉지 필수 + 상온 분말 봉지 판정 대기: PDF 건수 바로 아래 이유 한 줄, COMP 행은 한 번', async () => {
  const [record] = await saved([{ snapshot: fr_mixed_snapshot(), title: '이력 FR · 봉지별 판정 다름' }]);
  const rows = rows_of(record.snapshot);
  const comp = rows.find((row) => row.id === 'eu_comp')!;
  assert.deepEqual(comp.units!.map((unit) => [unit.name, unit.status]), [['냉장 크림 소스 봉지', '필수'], ['상온 치즈 분말 봉지', '판정 대기']]);
  const n = (status: string) => rows.filter((row) => row_matches(row, status)).length;
  assert.ok(n('필수') + n('판정 대기') + n('해당 없음') > rows.length, '겹침 때문에 판정별 합이 전체보다 크다');
  // 화면과 같은 기준: 상세 화면도 이 행만 겹침으로 안내
  assert.match(screen_overlap(record.snapshot)!, /^EU 복합식품 반입 증명: 필수·판정 대기/);
  assert.deepEqual(overlap_notes(rows), [COMP_NOTE]);
  for (const kind of kinds) {
    const html = history_print_html(record.summary, record.snapshot);
    const counts = `전체 ${rows.length}건 · 필수 ${n('필수')} · 판정 대기 ${n('판정 대기')} · 해당 없음 ${n('해당 없음')}`;
    // 건수 요약 줄 다음 요소가 곧 설명 줄
    const before_table = text_of(html.slice(0, html.indexOf('data-print-summary>')));
    assert.ok(before_table.includes(`${counts} ${COMP_NOTE}`), `${kind}: 요약표 앞 건수 바로 아래 이유 한 줄`);
    assert.equal(count(html, 'data-print-overlap'), 1);
    assert.equal(count(html, 'data-print-summary-row="eu_comp"'), 1, `${kind}: 봉지별 판정이 달라도 요약표에서는 한 행`);
    const summary_row = html.match(/data-print-summary-row="eu_comp"[^>]*>([^]*?)<\/tr>/)![1];
    const status_cell = summary_row.match(/<td\b[^>]*>([^]*?)<\/td>/)![1];
    assert.deepEqual([...status_cell.matchAll(/data-status="([^"]+)"/g)].map((entry) => entry[1]).sort(),
      ['판정 대기', '필수'].sort(), `${kind}: 같은 규제 판정 셀에 봉지별 두 상태를 각각 한 번`);
    assert.equal(count(html, 'data-print-row="eu_comp"'), 1, `${kind}: COMP 행 한 번`);
    const detail = html.match(/data-print-row="eu_comp"[^>]*>([^]*?)<\/tbody>/);
    assert.ok(detail, `${kind}: COMP 상세 행`);
    assert.equal(count(detail[1], '<strong>EU 복합식품 반입 증명 (COMP·사적증명서·TRANSIT-COMP)</strong>'), 1, `${kind}: COMP 상세에 서류명 한 번`);
    for (const { name, status } of comp.units!) {
      assert.ok(text_of(detail[1]).includes(`${name} · ${status}`), `${kind}: 저장 당시 봉지 ‘${name}’의 판정 ‘${status}’`);
    }
  }
});

test('1-2. 겹침이 없는 이력(프랑스 두 봉지 모두 필수, 싱가포르)에는 설명이 없다', async () => {
  const [both, sg] = await saved([{ snapshot: fr_both_snapshot(), title: '이력 FR · 두 봉지 필수' }, { snapshot: sg_source_snapshot({}), title: '이력 SG' }]);
  assert.deepEqual(rows_of(both.snapshot).find((row) => row.id === 'eu_comp')!.units!.map((unit) => unit.status), ['필수', '필수']);
  for (const record of [both, sg]) {
    assert.equal(screen_overlap(record.snapshot), null, '상세 화면도 겹침 안내 없음');
    assert.deepEqual(overlap_notes(rows_of(record.snapshot)), []);
    for (const kind of kinds) {
      const html = history_print_html(record.summary, record.snapshot);
      assert.ok(!html.includes('data-print-overlap'), `${record.summary.title} ${kind}`);
      assert.ok(!text_of(html).includes('모두 포함됩니다'));
    }
  }
});

// 가공란 행에서 이름이 name인 출처 블록(출처 줄 + 근거 위치·주의사항)
function source_block(html: string, name: string) {
  const row = html.match(new RegExp(`<tbody class="row" data-print-row="${egg_row_id}">([^]*?)</tbody>`))![1];
  const blocks = [...row.matchAll(/<div class="source_block" data-print-source>([^]*?)<\/div>|<p class="source">([^]*?)<\/p>/g)];
  const found = blocks.find((match) => text_of(match[0]).startsWith(name));
  assert.ok(found, `출처 ${name}`);
  return { html: found[0], text: text_of(found[0]) };
}
const A = { section: '한국 행의 달걀 열', note: '표의 열 정렬은 원본 PDF에서 사람이 대조해야 한다.', main_section: 'A 저장 당시 · Eggs 절 Step 1~3', main_note: null };
const B = { section: 'B 저장 당시 · 41행 SOUTH KOREA의 Processed 열', note: 'B 저장 당시 · 2026-07-14판 기준이라 새 판이 나오면 열 순서를 다시 본다.', main_section: 'B 저장 당시 · Eggs 절 Step 2', main_note: 'B 저장 당시 · 대표 출처 주의사항' };

test('2. 가공란 승인 수출국 목록: 저장 당시 근거 위치·주의사항이 그 출처 바로 아래, A·B 각자 자기 문구만', async () => {
  const [a, b] = await saved([{ snapshot: sg_source_snapshot(A), title: '이력 A · 출처 문구' }, { snapshot: sg_source_snapshot(B), title: '이력 B · 출처 문구' }]);
  const current = sg_sources.sfa_approved_countries;
  for (const kind of kinds) {
    const ha = history_print_html(a.summary, a.snapshot);
    const hb = history_print_html(b.summary, b.snapshot);
    const block_a = source_block(ha, approved_title);
    assert.match(block_a.text, new RegExp(`^${approved_title.replace(/[()]/g, '\\$&')} · 확인일 \\S+ https://www\\.sfa\\.gov\\.sg/\\S+ 근거 위치 ${A.section} 확인 시 주의사항 ${A.note}$`));
    assert.match(block_a.html, /<p class="source_extra" data-print-source-section><b>근거 위치<\/b> 한국 행의 달걀 열<\/p><p class="source_extra" data-print-source-note><b>확인 시 주의사항<\/b> 표의 열 정렬은/);
    // 대표 출처: 저장된 근거 위치만(주의사항 없음 → 라벨 없음)
    const main_a = source_block(ha, a.snapshot.groups.flatMap((g) => g.rows).find((row) => row.id === egg_row_id)!.source.name);
    assert.ok(main_a.text.endsWith(`근거 위치 ${A.main_section}`), main_a.text);
    assert.ok(!main_a.html.includes('확인 시 주의사항'));
    const block_b = source_block(hb, approved_title);
    assert.ok(block_b.text.endsWith(`근거 위치 ${B.section} 확인 시 주의사항 ${B.note}`));
    assert.ok(source_block(hb, b.snapshot.groups.flatMap((g) => g.rows).find((row) => row.id === egg_row_id)!.source.name).text.endsWith(`근거 위치 ${B.main_section} 확인 시 주의사항 ${B.main_note}`));
    // 자기 문구만 · 지금 규칙 데이터 문구 아님
    for (const value of [B.section, B.note, B.main_section, B.main_note]) assert.ok(!text_of(ha).includes(value), `A ${kind}에 B 문구 없음: ${value}`);
    for (const value of [A.section, A.note, A.main_section]) assert.ok(!text_of(hb).includes(value), `B ${kind}에 A 문구 없음: ${value}`);
    assert.ok(!block_a.text.includes(current.section) && !block_b.text.includes(current.section), '최신 sg_rules 근거 위치를 다시 읽지 않음');
    // 빈 라벨·빈 줄 없음
    for (const html of [ha, hb]) assert.doesNotMatch(html, /<b>(근거 위치|확인 시 주의사항)<\/b>\s*<\/p>/);
  }
});

test('2-2. 근거 위치·주의사항이 없는 예전 이력: 출처명·확인일·주소만, 라벨 없음, PDF 정상', async () => {
  const [old] = await saved([{ snapshot: strip_source_details(sg_source_snapshot(A)), title: undefined as any }]);
  for (const kind of kinds) {
    const html = history_print_html(old.summary, old.snapshot);
    assert.ok(!html.includes('data-print-source'), kind);
    assert.ok(!/근거 위치|확인 시 주의사항/.test(text_of(html)), kind);
    const block = source_block(html, approved_title);
    assert.match(block.text, /^SFA 승인 수출국 목록\(PDF\) · 육류·달걀·달걀 제품 · 확인일 \S+ https:\/\/www\.sfa\.gov\.sg\/\S+$/);
    assert.match(html, /data-print-end/);
  }
});

test('2-3. 한쪽만 있는 경우·공백만 있는 값: 있는 것만, 공백 값은 생략', async () => {
  const [only_note, blank] = await saved([
    { snapshot: sg_source_snapshot({ section: null, note: '주의사항만 저장된 출처' }), title: '주의만' },
    { snapshot: sg_source_snapshot({ section: '   ', note: null }), title: '공백' },
  ]);
  const one = source_block(history_print_html(only_note.summary, only_note.snapshot), approved_title);
  assert.ok(one.text.endsWith('확인 시 주의사항 주의사항만 저장된 출처') && !one.text.includes('근거 위치'), one.text);
  const two = source_block(history_print_html(blank.summary, blank.snapshot), approved_title);
  assert.ok(!two.html.includes('source_extra'), two.html);
});
