// 이력 ‘수출 준비 서류 목록’(2026-12-09 5차): 프랑스 봉지별 판정, 확인할 업무, 해당 없음 생략, 없는 값 ‘—’, 공식/시연 구분.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_print_detail_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { export_list, history_print_html, is_task } from '../src/features/regulations/history_print.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { fr_both_snapshot, fr_mixed_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';
import { export_cells, export_item, keys_of, saved, text_of } from './history_print_helpers.mts';

const rows_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows);

test('③ 프랑스 봉지별 혼합 판정: 확정된 봉지의 서류는 COMP 소제목 아래 한 번씩, 상온 봉지는 확인 목록에 한 번, 빠짐·중복 없음', async () => {
  const [record] = await saved([{ snapshot: fr_mixed_snapshot(), title: '프랑스 · COMP 봉지별 판정 다름' }]);
  const comp = rows_of(record.snapshot).find((row) => row.id === 'eu_comp')!;
  assert.deepEqual(comp.units!.map((unit) => [unit.name, unit.status]), [['냉장 크림 소스 봉지', '필수'], ['상온 치즈 분말 봉지', '판정 대기']]);
  const html = history_print_html(record.summary, record.snapshot);
  // COMP 하위 자료 = 서류(증명서·CHED-P) + 확인할 업무(승인 시설·잔류물질·BCP 대비), 합쳐서 저장한 자료 전부 한 번씩
  const docs = keys_of(html, 'data-export-doc');
  const tasks = keys_of(html, 'data-export-task');
  assert.deepEqual(docs, ['eu_comp:comp_certificate', 'eu_comp:comp_chedp_fr']);
  assert.deepEqual(tasks, ['eu_comp:comp_origin', 'eu_comp:comp_residue', 'eu_comp:comp_bcp_fr']);
  assert.deepEqual([...docs, ...tasks].sort(), comp.documents!.map((doc) => `eu_comp:${doc.id}`).sort());
  assert.equal(new Set([...docs, ...tasks]).size, comp.documents!.length);
  // 상온 봉지는 본문 서류에 없고 확인 목록에 한 번
  assert.ok(!docs.some((key) => text_of(html).includes('상온 치즈 분말 봉지 · 생산국') || key.includes('private')), '판정 대기 봉지용 사적증명서 없음');
  const checks = keys_of(html, 'data-export-check');
  assert.deepEqual(checks.filter((key) => key.startsWith('eu_comp')), ['eu_comp|상온 치즈 분말 봉지']);
  assert.equal(new Set(checks).size, checks.length);
  assert.deepEqual(checks, ['animal', 'eu_comp|상온 치즈 분말 봉지', 'rita', 'inspection']);
  const head = text_of(html.slice(html.indexOf('data-export-bundle="eu_comp"'), html.indexOf('data-export-doc=')));
  assert.ok(head.includes('확정 · 냉장 크림 소스 봉지 / 아직 확인할 대상 · 상온 치즈 분말 봉지'));
  // 프랑스 위쪽 목록(2026-12-10)에는 준비 시점 열과 묶음 준비 시점 안내가 없다. 서류명 아래 담당자만.
  assert.ok(!html.includes('묶음 준비 시점'), '묶음 준비 시점 안내 없음');
  assert.deepEqual(export_item(html, 'data-export-doc', 'eu_comp:comp_certificate'), [comp.documents!.find((doc) => doc.id === 'comp_certificate')!.name, '생산국 관할 당국 서명 · 수출자 신청']);
  assert.ok(text_of(html).includes('확인할 업무'));
});

test('③ 프랑스 두 봉지 모두 필수: 두 봉지 서류가 각각 한 번, 확인 목록에 COMP 없음', async () => {
  const [record] = await saved([{ snapshot: fr_both_snapshot(), title: '프랑스 · 두 봉지 필수' }]);
  const html = history_print_html(record.summary, record.snapshot);
  assert.deepEqual(keys_of(html, 'data-export-doc'), ['eu_comp:comp_certificate', 'eu_comp:private_attestation', 'eu_comp:comp_chedp_fr']);
  assert.ok(!keys_of(html, 'data-export-check').some((key) => key.startsWith('eu_comp')));
  assert.ok(!text_of(html).includes('아직 확인할 대상'));
});

test('저장된 kind(prep/submit)를 따르고, 해당 없음은 생략, 없는 담당자·준비 시점은 ‘—’, 공식 표시는 행 값 그대로', () => {
  const snapshot = sg_ready_snapshot('A');
  const ci = rows_of(snapshot).find((row) => row.id === 'ci')!;
  snapshot.groups.push({ title: '가상 묶음', rows: [
    { ...ci, id: 'x_bundle', name: '가상 승인 묶음', official: true, official_label: 'SFA 공식 규칙', owner: '', timing: '',
      documents: [{ id: 'cert', kind: 'submit', name: '가상 위생증명서', owner: '', timing: '' }, { id: 'reg', kind: 'prep', name: '가상 시설 등록 확인', owner: '제조사', timing: '첫 수입 전' }] },
    { ...ci, id: 'x_none', name: '가상 해당 없음 서류', status: '해당 없음' },
    { ...ci, id: 'x_blank', name: '가상 담당 미정 서류', owner: ' ', timing: '' },
  ] });
  const html = history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, snapshot);
  assert.deepEqual(export_cells(html, 'data-export-doc', 'x_bundle:cert'), ['가상 위생증명서', '—', '—']);
  assert.deepEqual(export_cells(html, 'data-export-task', 'x_bundle:reg'), ['가상 시설 등록 확인', '제조사', '첫 수입 전']);
  assert.deepEqual(export_cells(html, 'data-export-row', 'x_blank'), ['가상 담당 미정 서류', '—', '—']);
  assert.ok(!text_of(html).includes('가상 해당 없음 서류'));
  assert.ok(!html.includes('묶음 준비 시점 · '), '묶음에도 저장 값이 없으면 만들지 않는다');
  assert.equal(is_task({ id: 'comp_bcp_nl', name: 'EU 국경검사소(BCP) 검사 대비' }, 'eu_comp'), true);
  assert.equal(is_task({ id: 'comp_chedp_nl', name: 'TRACES 사전통지 · CHED-P' }, 'eu_comp'), false);
  assert.equal(is_task({ id: 'meat_fat_flow_chart', name: '열처리 온도와 시간이 담긴 제조 공정도' }, 'sfa_meat_fat'), false);
  // COMP 서류명 규칙은 COMP 행에만(다른 행의 같은 글자는 서류)
  assert.equal(is_task({ name: 'EU 국경검사소(BCP) 검사 대비' }, 'sfa_meat_fat'), false);
});

test('저장 당시 공식 규칙이 없던 이력은 전부 시연 예시 안내, 공식 표시 없음', () => {
  const snapshot = sg_ready_snapshot('A');
  const plain: ReviewSnapshot = { ...snapshot, official_label: null, groups: snapshot.groups.map((group) => ({ ...group, rows: group.rows.map((row) => ({ ...row, official: false })) })) };
  const list = export_list(plain);
  assert.equal(list.official_note, '서류 목록과 적용 상태는 시연 예시입니다. 국가별 공식 데이터 연동과 서류 판정은 다음 작업에서 다룹니다.');
  assert.ok(!history_print_html({ id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never, plain).includes('class="official"'));
});

// 그룹 제목(2026-12-09): PDF에서만 ‘추가 확인’ → ‘품목별 준비 사항’. 저장 이력·화면은 ‘추가 확인’ 그대로, 미확정은 ‘적용 여부 확인 필요’.
test('기존 이력 출력: 확정된 서류는 ‘품목별 준비 사항’ 아래, 미확정 항목은 ‘적용 여부 확인 필요’ 아래, 저장 원본·화면 제목은 ‘추가 확인’', async () => {
  const [sg, fr] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }, { snapshot: fr_mixed_snapshot(), title: '프랑스 혼합' }]);
  const section = (html: string, title: string) => {
    // 프랑스의 ‘기본 선적서류’ 앞 그룹은 표 위 목록(2026-12-10)
    const upper = html.indexOf(`<h2 class="group_title">${title}</h2>`);
    if (upper >= 0) return html.slice(upper, html.indexOf('</section>', upper));
    const start = html.indexOf(`<tbody class="group_head"><tr><th colspan="3" scope="rowgroup">${title}</th></tr></tbody>`);
    assert.ok(start >= 0, `그룹 ‘${title}’`);
    const next = html.indexOf('<tbody class="group_head">', start + 1);
    return html.slice(start, next > 0 ? next : html.indexOf('</table>'));
  };
  const checks_of = (html: string) => html.slice(html.indexOf('<section class="checks"'));
  for (const [record, confirmed, pending] of [
    [sg, ['sfa_meat_fat'], ['animal', 'sfa_processed_egg', 'inspection']],
    [fr, ['eu_comp'], ['animal', 'eu_comp|상온 치즈 분말 봉지', 'rita', 'inspection']],
  ] as const) {
    const before = JSON.stringify(record.snapshot);
    assert.equal(record.snapshot.groups[0].title, '추가 확인', '전제: 저장 이력의 그룹 제목');
    const html = history_print_html(record.summary, record.snapshot);
    assert.equal(JSON.stringify(record.snapshot), before, '출력해도 저장 원본은 그대로');
    const item = section(html, '품목별 준비 사항');
    assert.deepEqual(keys_of(item, 'data-export-bundle'), [...confirmed], '확정된 묶음은 품목별 준비 사항 아래');
    assert.deepEqual(keys_of(item, 'data-export-check'), [], '품목별 준비 사항 안에 미확정 항목 없음');
    for (const key of pending) assert.ok(!item.includes(`"${key}"`), `미확정 ${key}는 본문 밖`);
    assert.match(checks_of(html), /^<section class="checks" data-export-checks>\n<h2>적용 여부 확인 필요<\/h2>/);
    assert.deepEqual(keys_of(checks_of(html), 'data-export-check'), [...pending], '미확정 항목은 적용 여부 확인 필요 아래');
    assert.ok(!text_of(html).includes('추가 확인'), 'PDF에는 ‘추가 확인’ 제목 없음');
    // 다른 그룹 제목은 저장 값 그대로
    for (const group of record.snapshot.groups.slice(1)) section(html, group.title);
    // 대시보드(이력 상세 화면)는 ‘추가 확인’ 그대로
    const screen = renderToStaticMarkup(createElement(SavedResult, { snapshot: record.snapshot, filter: '전체', set_filter: () => {} }));
    assert.ok(screen.includes('추가 확인') && !screen.includes('품목별 준비 사항'));
  }
});

// 대기 목록의 공식 배지(2026-12-09): 저장된 공식 여부·배지명으로 본문과 같은 배지, 판정은 대기 그대로, 시연 항목은 배지 없음.
test('‘적용 여부 확인 필요’ 줄: SG 가공란 ‘SFA 공식 규칙’, FR 미확정 봉지 ‘EU 공식 규칙’, 시연 항목은 배지 없음', async () => {
  const [sg, fr] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }, { snapshot: fr_mixed_snapshot(), title: '프랑스 혼합' }]);
  const line = (html: string, key: string) => {
    const lines = [...html.matchAll(/<li data-export-check="([^"]+)">([^]*?)<\/li>/g)].filter((m) => m[1] === key);
    assert.equal(lines.length, 1, `대기 목록 ${key} 한 줄`);
    return lines[0][2];
  };
  const badge = (html: string) => [...html.matchAll(/<span class="official">([^<]*)<\/span>/g)].map((m) => m[1]);
  const sg_html = history_print_html(sg.summary, sg.snapshot);
  const fr_html = history_print_html(fr.summary, fr.snapshot);
  // 전제: 저장 이력의 공식 여부·판정
  const egg = rows_of(sg.snapshot).find((row) => row.id === 'sfa_processed_egg')!;
  assert.equal(egg.official, true); assert.equal(egg.status, '판정 대기');
  const comp = rows_of(fr.snapshot).find((row) => row.id === 'eu_comp')!;
  assert.equal(comp.official_label, 'EU 공식 규칙');
  assert.equal(comp.units!.find((unit) => unit.name === '상온 치즈 분말 봉지')!.status, '판정 대기');

  const egg_line = line(sg_html, 'sfa_processed_egg');
  assert.deepEqual(badge(egg_line), ['SFA 공식 규칙']);
  assert.ok(egg_line.startsWith('가공란 승인 출처·위생증명서 (달걀 자체 형태가 든 식품) <span class="official">SFA 공식 규칙</span> <small>· 확인 · '), '이름 바로 뒤 본문과 같은 배지');
  assert.ok(egg_line.includes('제품 정보 확인 필요'), '판정은 대기(확인 사유) 그대로');
  const bag_line = line(fr_html, 'eu_comp|상온 치즈 분말 봉지');
  assert.deepEqual(badge(bag_line), ['EU 공식 규칙']);
  assert.ok(bag_line.includes('적용 대상 확인 필요'));
  // 같은 목록의 시연 항목은 배지 없음
  for (const key of ['animal', 'inspection']) assert.deepEqual(badge(line(sg_html, key)), [], `SG 시연 ${key}`);
  for (const key of ['animal', 'rita', 'inspection']) assert.deepEqual(badge(line(fr_html, key)), [], `FR 시연 ${key}`);
  // 본문 배지와 같은 모양(같은 class·같은 규칙), 대기 목록 안에서 들여쓰기만 0으로
  assert.ok(badge(fr_html.slice(0, fr_html.indexOf('<section class="checks"'))).includes('EU 공식 규칙'), '본문 COMP 배지와 같은 표기');
  assert.match(fr_html, /\.checks \.official \{ text-indent: 0; \}/);
  // 대기 항목은 본문 표에 올라가지 않는다
  assert.ok(!keys_of(sg_html, 'data-export-row').includes('sfa_processed_egg') && !keys_of(sg_html, 'data-export-bundle').includes('sfa_processed_egg'));
});

// 프랑스 COMP 분류(2026-12-09 보완): 서류 ID가 없거나 옛 ID(comp_bcp)인 예전 이력도 저장 당시 항목으로 같은 구역에.
test('프랑스 COMP: 현재 ID·ID 없는 이력·옛 ID 이력 각각 PDF에서 서류/확인할 업무가 저장 항목대로 한 번씩', async () => {
  const current = fr_mixed_snapshot();
  const comp_of = (snapshot: ReviewSnapshot) => rows_of(snapshot).find((row) => row.id === 'eu_comp')!;
  // ID 없는 이력: 준비 체크 기능 전처럼 COMP 하위 자료에 id·targets가 없다(서류명·담당자는 저장 당시 그대로).
  const no_id = structuredClone(current);
  comp_of(no_id).documents = comp_of(no_id).documents!.map(({ name, owner, reference, timing }) => ({ name, owner, ...(reference ? { reference } : {}), ...(timing ? { timing } : {}) }));
  // 옛 ID 이력(192bf7d 판): comp_certificate·comp_origin·comp_residue·comp_bcp 4개, 국경검사 대비는 입국지 없는 옛 ID·옛 서류명, CHED-P 서류는 없던 판.
  const old_id = structuredClone(current);
  comp_of(old_id).documents = comp_of(old_id).documents!.flatMap((doc) =>
    doc.id === 'comp_chedp_fr' ? [] : doc.id === 'comp_bcp_fr' ? [{ id: 'comp_bcp', name: 'EU 국경검사소(BCP) 검사 대비 · 증명서에 CN 코드 기재(Q&A 4.31)', owner: '현지 수입자' }] : [doc]);
  const records = await saved([
    { snapshot: current, title: '프랑스 · 현재 이력' }, { snapshot: no_id, title: '프랑스 · ID 없는 이력' }, { snapshot: old_id, title: '프랑스 · 옛 ID 이력' },
  ]);
  const cert = 'EU 공식 증명서 COMP (이행규정 (EU) 2020/2235 부속서 III 제50장) · 냉장 크림 소스 봉지';
  const chedp = 'TRACES 사전통지 · CHED-P(공통 보건 반입 서류) · 프랑스 입국 BCP · 화물 도착 전 · 냉장 크림 소스 봉지';
  const origin = '가공 동물성 원료가 EU 승인 시설에서 생산되고 EU 수출이 허용된 국가산임을 보여 주는 자료';
  const residue = '생산국의 EU 승인 잔류물질 관리계획 또는 이행규정 (EU) 2021/405 부속서 -I 등재 확인';
  const bcp_now = 'EU 국경검사소(BCP) 검사 대비 · 증명서에 CN 코드 기재(Q&A 4.31) · 프랑스 입국 BCP 검사 필요(면제 없음)';
  const bcp_old = 'EU 국경검사소(BCP) 검사 대비 · 증명서에 CN 코드 기재(Q&A 4.31)';
  const expected = [
    { docs: [cert, chedp], tasks: [origin, residue, bcp_now] },
    { docs: [cert, chedp], tasks: [origin, residue, bcp_now] },
    { docs: [cert], tasks: [origin, residue, bcp_old] },
  ];
  // PDF 문서의 COMP 묶음 안 줄: 구역(서류/확인할 업무)별 서류명
  const lines = (html: string, attr: string) => {
    const bundle = html.slice(html.indexOf('data-export-bundle="eu_comp"'), html.indexOf('</div>', html.indexOf('data-export-bundle="eu_comp"')));
    return [...bundle.matchAll(new RegExp(`<li ${attr}="([^"]+)"><span class="name">([^]*?)</span>`, 'g'))].map((m) => ({ key: m[1], name: text_of(m[2]) }));
  };
  for (const [index, record] of records.entries()) {
    const saved_docs = comp_of(record.snapshot).documents!;
    if (index === 1) assert.ok(saved_docs.every((doc) => doc.id === undefined), '전제: 다시 연 ID 없는 이력에도 ID 없음');
    if (index === 2) assert.ok(saved_docs.some((doc) => doc.id === 'comp_bcp'), '전제: 옛 ID 그대로 저장');
    const html = history_print_html(record.summary, record.snapshot);
    const docs = lines(html, 'data-export-doc');
    const tasks = lines(html, 'data-export-task');
    assert.deepEqual(docs.map((line) => line.name), expected[index].docs, `${record.summary.title}: 준비할 서류`);
    assert.deepEqual(tasks.map((line) => line.name), expected[index].tasks, `${record.summary.title}: 확인할 업무`);
    // 저장된 하위 자료 = 두 구역 합(빠짐·중복 없음), 줄 키도 한 번씩
    assert.deepEqual([...docs, ...tasks].map((line) => line.name).sort(), saved_docs.map((doc) => doc.name).sort(), `${record.summary.title}: 저장 항목만 한 번씩`);
    assert.equal(new Set([...docs, ...tasks].map((line) => line.key)).size, saved_docs.length);
    // 저장되지 않은 항목을 만들지 않는다(옛 ID 이력에는 CHED-P 없음)
    if (index === 2) assert.ok(!text_of(html).includes('CHED-P'));
    // 미확정 봉지는 그대로 확인 목록에만 한 번, 디자인 표시(확인할 업무 머리)는 같다
    assert.deepEqual(keys_of(html, 'data-export-check').filter((key) => key.startsWith('eu_comp')), ['eu_comp|상온 치즈 분말 봉지']);
    assert.equal(html.split('<p class="task_head">').length - 1, 1);
  }
  // 세 이력은 같은 줄을 같은 구역·같은 담당자로 낸다(현재·ID 없는 이력은 문서 본문이 줄 키 빼고 같다)
  const body = (record: typeof records[number]) => {
    const html = history_print_html(record.summary, record.snapshot);
    return html.slice(html.indexOf('<div class="sheet"')).replace(/data-export-(doc|task)="[^"]+"/g, '');
  };
  assert.equal(body(records[1]), body(records[0]));
});

// ‘준비 시점’ 미기록 안내(2026-12-09): 열에 ‘—’가 하나라도 있으면 표 바로 아래 문서 전체 1회, 모두 기록이면 0회.
test('준비 시점 ‘—’ 안내: 여러 줄에 —가 있어도 표 바로 아래 1회, 모두 기록이면 0회, 담당자 —만으로는 안 나옴', async () => {
  const note = '<p class="timing_note" data-print-timing-note>— 개별 준비 시점 미기록</p>';
  const count = (html: string) => html.split('data-print-timing-note').length - 1;
  const timings = (html: string) => [...html.matchAll(/<tr data-export-(?:row|doc|task)="[^"]+"[^>]*>[^]*?<td>[^<]*<\/td><td>([^<]*)<\/td><\/tr>/g)].map((m) => m[1]);
  const summary = { id: 'r', request_id: 'r', product_code: 'p', product_name: '시험', country: 'sg', pending_count: 0, saved_at: '2026-12-09T00:00:00Z', title: 't' } as never;
  const [sg, fr] = await saved([{ snapshot: sg_ready_snapshot('A'), title: '싱가포르 A' }, { snapshot: fr_mixed_snapshot(), title: '프랑스 혼합' }]);
  // 프랑스(2026-12-10): COMP 하위 자료는 준비 시점 열이 없는 위쪽 목록이라 세지 않는다. 표(기본 선적서류부터)가 모두 기록이면 0회.
  const fr_html = history_print_html(fr.summary, fr.snapshot);
  assert.ok(fr.snapshot.groups[0].rows.find((row) => row.id === 'eu_comp')!.documents!.some((doc) => !doc.timing?.trim()), '전제: COMP 하위 자료 준비 시점 없음');
  assert.ok(timings(fr_html).length > 0 && timings(fr_html).every((value) => value !== '—'), '전제: 표의 준비 시점은 모두 기록');
  assert.equal(count(fr_html), 0);
  // 프랑스 표에 준비 시점이 빈 행이 생기면 표 바로 아래 1회(적용 여부 확인 필요 앞)
  const fr_blank = structuredClone(fr.snapshot);
  fr_blank.groups[2].rows[0].timing = '';
  const fr_blank_html = history_print_html(fr.summary, fr_blank);
  assert.deepEqual(timings(fr_blank_html).filter((value) => value === '—').length, 1);
  assert.equal(count(fr_blank_html), 1);
  assert.ok(fr_blank_html.includes(`</table>\n${note}\n<section class="checks"`), '표 바로 아래, 확인 목록 앞');
  // 싱가포르 A: 준비 시점이 모두 기록 → 0회
  const sg_html = history_print_html(sg.summary, sg.snapshot);
  assert.ok(timings(sg_html).length > 0 && timings(sg_html).every((value) => value !== '—'), '전제: 모두 기록');
  assert.equal(count(sg_html), 0);
  assert.ok(!text_of(sg_html).includes('개별 준비 시점 미기록'));
  // 여러 묶음·단독 행에 —가 흩어져 있어도 1회
  const many = sg_ready_snapshot('A');
  const ci = rows_of(many).find((row) => row.id === 'ci')!;
  many.groups.push({ title: '가상', rows: [
    { ...ci, id: 'x1', name: '가상 1', timing: '' }, { ...ci, id: 'x2', name: '가상 2', timing: ' ' },
    { ...ci, id: 'x3', name: '가상 묶음', documents: [{ id: 'a', name: '가상 자료 a', owner: '제조사', timing: '' }, { id: 'b', kind: 'prep', name: '가상 업무 b', owner: '제조사' }] },
  ] });
  const many_html = history_print_html(summary, many);
  assert.equal(timings(many_html).filter((value) => value === '—').length, 4);
  assert.equal(count(many_html), 1);
  // 담당자만 —이고 준비 시점은 모두 기록 → 0회
  const owner_only = sg_ready_snapshot('A');
  owner_only.groups.push({ title: '가상', rows: [{ ...ci, id: 'y1', name: '담당 미정', owner: '' }] });
  const owner_html = history_print_html(summary, owner_only);
  assert.deepEqual(export_cells(owner_html, 'data-export-row', 'y1'), ['담당 미정', '—', '선적별']);
  assert.equal(count(owner_html), 0);
});
