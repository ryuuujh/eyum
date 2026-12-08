// 프랑스 탭 3차 보완 회귀 시험(2026-12-07)
//   1 TSE 확인 자료(comp_tse)·가공 동물성 원료 요건(eu_ppao)의 체크·증빙을 대상 봉지에 묶는다: A 봉지에 체크·첨부 → 대상을 B 봉지로 바꿔 새 결과 저장
//     → B 이력은 미체크·미첨부, 먼저 저장한 A 이력은 당시 파일, CI는 그대로(실제 저장 모듈·메모리 서버의 저장 스냅샷)
//   2 1901호 밖 CN도 2026년 EU CN 목록과 대조: 유효 04064090·19021100 / 없는 04064099·19021199, ‘조회됐어요’여도 없는 코드·다른 해는 확정하지 않음
//   3 젤라틴 캡슐 면제 = 2022/2292 제22조 제2항 (b)(2025/637 제1조(5)), 2026/908 제1조(1)은 2021/630 제3조 제2항 → 일반 젤라틴 ‘사적증명서 필수’와 충돌 없음
//   4 첫 입국 회원국은 목록 선택(미정·별도 확인 허용) · 북아일랜드 ≠ 아일랜드 · 국경검사 필수 단위만 TRACES 사전통지·CHED-P
// 모든 제품·코드·파일은 가상 시험 입력이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_fr_third_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build_checklist } from '../src/features/regulations/checklist.ts';
import * as eu from '../src/features/regulations/eu_composite.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import { prune_for, ready_items, toggle_ready, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { read_product, type ReviewProduct } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { check_evidence_file, current_evidence, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { memory_server } from './ready_sim_helpers.mts';

const fr = { code: 'fr', name: '프랑스' } as const;
type Part = { name: string; id: string; animal: '있음' | '없음' };
function fixture(parts: Part[], code = 'test-fr-third') {
  const components = parts.map(({ id, name }) => ({ id, name, amount: 1, unit: 'g', quantity: 1 }));
  const fields: any[] = parts.map(({ id, name, animal }) => ({
    key: `component.${id}.animal_ingredient`, scope: 'component', component_id: id, component: name,
    field: 'animal_ingredient', value: animal, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null,
  }));
  fields.push({ key: 'product.storage_condition', scope: 'product', component: null, field: 'storage_condition', value: '상온', status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '시험 상온 세트', components, fields } as any);
}
type A = 'yes' | 'no' | 'unknown' | 'managed';
type Step = [string, A] | [string, string, 'text'];
const run = (list: Step[], start: ReviewInput = empty_input) =>
  list.reduce((input, step) => step[2] === 'text' ? apply_text(input, step[0], step[1]) : apply_choice(input, step[0], step[1] as A), start);
const rows = (product: ReviewProduct, input: ReviewInput) =>
  Object.fromEntries(build_checklist(fr, product, input.answers, input.texts).flatMap((g) => g.rows).map((row) => [row.id, row])) as Record<string, any>;
const BASIS = '위임규정 (EU) 2022/2292 제20조 CN 목록 대조 · TARIC 조회(가상, 2026-12-07)';
const cn = (s: string, code: string, scope: A, exists: A = 'yes'): Step[] =>
  [[`fr_cn${s}`, scope], [`fr_cn_code${s}`, code, 'text'], [`fr_cn_basis${s}`, BASIS, 'text'], [`fr_cn_exists${s}`, exists]];
const sale_fr: Step[] = [['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes']];
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((g) => g.rows).map((row) => [row.id, row])) as Record<string, any>;
const items_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((g) => g.rows).flatMap((row) => ready_items(row as any));
const item_for = (snapshot: ReviewSnapshot, key: string) => { const item = items_of(snapshot).find((i) => i.key === key); assert.ok(item, `항목 ${key}`); return item!; };
const pdf = (text: string, name: string) => new File([text], name, { type: 'application/pdf' });
async function attach(store: ReviewStore, product: ReviewProduct, item: { key: string; entry: string }, file: File) {
  const checked = check_evidence_file(file);
  assert.ok(checked.ok);
  return store.upload_evidence({ id: crypto.randomUUID(), product_code: product.code, country: 'fr', doc_key: item.key, entry: item.entry, file, file_name: checked.name, mime_type: checked.type });
}
const snap = (product: ReviewProduct, input: ReviewInput, ready: ReadyKeys, files: EvidenceFile[]) =>
  build_snapshot(fr, product, input.answers, input.texts, undefined, undefined, ready, current_evidence(files, product.code, 'fr'));
const doc_of = (row: any, id: string) => row.documents.find((d: any) => d.id === id);

// 상온 봉지 두 개(구성품별 별도 포장). 각 봉지: 가공 동물성 원료 · 식물성 동반 · 주된 특성 변경 · 상온 · CN 1901 90 99(목록 해당) · 육류 유래는 젤라틴뿐 · 첨가물만 아님
const bag = (s: string): Step[] => [[`fr_processed_${s}`, 'yes'], [`fr_plant_${s}`, 'yes'], [`fr_character_${s}`, 'yes'], [`fr_temp_${s}`, 'no'],
  ...cn(`_${s}`, '1901 90 99', 'yes'), [`fr_meat_${s}`, 'managed'], [`fr_minor_${s}`, 'no']];
const ruminant = (s: string): Step[] => [[`fr_bone_${s}`, 'yes']];
const capsule_only = (s: string): Step[] => [[`fr_bone_${s}`, 'no'], [`fr_capsule_${s}`, 'yes']];

test('1. TSE 자료·원료 요건 체크와 증빙은 대상 봉지의 기록: A → B로 대상이 바뀌면 B는 미체크·미첨부, A 저장 이력은 당시 파일, CI는 그대로', async () => {
  const product = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '젤리 A', id: 'ja', animal: '있음' }, { name: '젤리 B', id: 'jb', animal: '있음' }]);
  const server = memory_server();
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  // A: 반추동물 뼈 젤라틴(COMP + TSE) · B: 비반추 젤라틴 캡슐뿐(원료 요건)
  const first = run([...sale_fr, ['fr_packaging', 'no'], ...bag('ja'), ...bag('jb'), ...ruminant('ja'), ...capsule_only('jb')]);
  const r1 = rows(product, first);
  assert.match(doc_of(r1.eu_comp, 'comp_tse').name, /젤리 A 봉지/);
  assert.match(r1.eu_ppao.reason, /^젤리 B 봉지은\(는\)/);
  // 화면 체크 칸과 같은 기록으로 체크하고 같은 기록에 파일을 붙인다
  let ready: ReadyKeys = [];
  const base = snap(product, first, ready, []);
  const tse_a = item_for(base, 'eu_comp:comp_tse');
  const ppao_b = item_for(base, 'eu_ppao:ppao_origin');
  const ci = item_for(base, 'ci');
  assert.match(tse_a.entry, /^eu_comp:comp_tse@[a-z0-9]+$/, 'TSE 자료는 대상 범위가 붙은 기록');
  assert.match(ppao_b.entry, /^eu_ppao:ppao_origin@[a-z0-9]+$/, '원료 요건도 대상 범위가 붙은 기록');
  for (const item of [tse_a, ppao_b, ci]) ready = toggle_ready(ready, item.entry, true);
  const f_tse = await attach(store, product, tse_a, pdf('가상 TSE 자료 A', 'TSE 젤리 A.pdf'));
  const f_ppao = await attach(store, product, ppao_b, pdf('가상 원료 자료 B', '원료 젤리 B.pdf'));
  const f_ci = await attach(store, product, ci, pdf('가상 CI', 'CI.pdf'));
  let files = await store.list_evidence(product.code);
  const saved_a = await store.save_result(crypto.randomUUID(), snap(product, first, ready, files));
  // 대상 바꾸기: A는 캡슐뿐, B는 반추동물 뼈 젤라틴 → TSE 대상 B, 원료 요건 대상 A
  const second = run([...capsule_only('ja'), ...ruminant('jb')], first);
  const r2 = rows(product, second);
  assert.match(doc_of(r2.eu_comp, 'comp_tse').name, /젤리 B 봉지/);
  assert.doesNotMatch(doc_of(r2.eu_comp, 'comp_tse').name, /젤리 A/);
  assert.match(r2.eu_ppao.reason, /^젤리 A 봉지은\(는\)/);
  const kept = prune_for('fr', product, second.answers, second.texts, ready);
  files = await store.list_evidence(product.code);
  const saved_b = await store.save_result(crypto.randomUUID(), snap(product, second, kept, files));
  // 실제 저장 스냅샷을 다시 읽는다
  const read = async (id: string) => rows_of(parse_snapshot((await store.get_result(id))!.snapshot)!);
  const b = await read(saved_b.id);
  assert.deepEqual([doc_of(b.eu_comp, 'comp_tse').ready, doc_of(b.eu_comp, 'comp_tse').evidence], [false, undefined], 'B의 TSE 자료: 미체크·미첨부');
  assert.deepEqual([doc_of(b.eu_ppao, 'ppao_origin').ready, doc_of(b.eu_ppao, 'ppao_origin').evidence], [false, undefined], 'A의 원료 요건: 미체크·미첨부');
  assert.deepEqual([b.ci.ready, b.ci.evidence?.id], [true, f_ci.id], 'CI는 그대로');
  const a = await read(saved_a.id);
  assert.deepEqual([doc_of(a.eu_comp, 'comp_tse').ready, doc_of(a.eu_comp, 'comp_tse').evidence], [true, { id: f_tse.id, name: 'TSE 젤리 A.pdf' }], 'A 이력: 당시 TSE 파일');
  assert.deepEqual([doc_of(a.eu_ppao, 'ppao_origin').ready, doc_of(a.eu_ppao, 'ppao_origin').evidence], [true, { id: f_ppao.id, name: '원료 젤리 B.pdf' }]);
  assert.match(doc_of(a.eu_comp, 'comp_tse').name, /젤리 A 봉지/);
  const history = renderToStaticMarkup(createElement(SavedResult, { snapshot: parse_snapshot((await store.get_result(saved_a.id))!.snapshot)!, filter: '전체', set_filter: () => {}, evidence: { open: () => {} } } as any));
  assert.match(history, /TSE 젤리 A\.pdf/);
  // 원래대로 되돌려도 지운 체크는 되살아나지 않는다(대상이 바뀐 기록은 prune_for가 지움)
  const back = run([...ruminant('ja'), ...capsule_only('jb')], second);
  const again = rows_of(snap(product, back, prune_for('fr', product, back.answers, back.texts, kept), files));
  assert.equal(doc_of(again.eu_comp, 'comp_tse').ready, false);
  assert.equal(doc_of(again.eu_comp, 'comp_tse').evidence?.id, f_tse.id, '같은 대상으로 돌아오면 그 기록의 파일은 다시 보인다(체크는 아님)');
});

test('2. 1901호 밖 CN도 2026년 EU CN 목록과 대조: 유효 04064090·19021100 / 없는 04064099·19021199 · 다른 해 수입은 확정하지 않음', () => {
  const product = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '치즈 소스', id: 'cheese', animal: '있음' }]);
  const non_shelf = (code: string, scope: A, exists: A = 'yes'): Step[] =>
    [...sale_fr, ['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ...cn('', code, scope, exists)];
  assert.equal(eu.cn_in_table('04064090'), true);
  assert.equal(eu.cn_in_table('19021100'), true);
  assert.equal(eu.cn_in_table('04064099'), false);
  assert.equal(eu.cn_in_table('19021199'), false);
  // 유효 · 목록 밖(0406 치즈) → 해당 없음 + 원료 요건 / 유효 · 목록 해당(1902 파스타) → COMP 필수
  const blue = rows(product, run(non_shelf('0406 40 90', 'no')));
  assert.deepEqual([blue.eu_comp.status, blue.eu_ppao?.status], ['해당 없음', '필수']);
  assert.match(blue.eu_comp.units[0].cn, /^CN 0406 40 90 · 2026년 EU CN 유효\(조회 답·앱 목록\)/);
  const pasta = rows(product, run(non_shelf('1902 11 00', 'yes')));
  assert.deepEqual([pasta.eu_comp.status, pasta.eu_comp.units[0].certificate], ['필수', 'COMP']);
  // 없는 코드: ‘조회됐어요’ + 범위 + 근거가 있어도 판정 대기(필수·해당 없음 모두 아님)
  for (const [code, scope] of [['0406 40 99', 'no'], ['1902 11 99', 'yes'], ['1902 11 99', 'no'], ['0406 40 99', 'yes']] as [string, A][]) {
    const r = rows(product, run(non_shelf(code, scope)));
    assert.equal(r.eu_comp.status, '판정 대기', code);
    assert.equal(r.eu_ppao, undefined, code);
    assert.match(r.eu_comp.units[0].cn, /EU CN 유효성 확인 안 됨\(2026년 EU CN 목록.*에 없는 코드\)/, code);
    assert.ok(r.eu_comp.needs.includes('fr_cn_code'), code);
    assert.ok(r.eu_comp.follow_ups.some((t: any) => /‘조회됐어요’·범위 답·근거만으로는 목록 안·밖을 확정하지 않습니다/.test(t.action)), code);
  }
  // 앱이 수록하지 않은 해(2027년 수입 등): 목록에 있는 코드여도 그 답만으로 확정하지 않는다
  for (const [code, scope] of [['0406 40 90', 'no'], ['1902 11 00', 'yes']] as [string, A][]) {
    const r = rows(product, run(non_shelf(code, scope, 'managed')));
    assert.equal(r.eu_comp.status, '판정 대기', code);
    assert.equal(r.eu_ppao, undefined);
    assert.match(r.eu_comp.units[0].cn, /수입 연도가 2026년이 아님 · 앱은 2026년 EU CN 목록만 수록/);
    assert.ok(r.eu_comp.follow_ups.some((t: any) => /2027년은 이행규정 \(EU\) 2026\/2163/.test(t.action)));
  }
  // 조회 안 됨(목록에는 있음) → 다시 조회 필요, 판정 대기
  const said_no = rows(product, run(non_shelf('1902 11 00', 'yes', 'no')));
  assert.equal(said_no.eu_comp.status, '판정 대기');
  assert.match(said_no.eu_comp.units[0].cn, /조회되지 않는다고 답함\(앱의 2026년 목록에는 있음 · 다시 조회 필요\)/);
  // 질문 선택지: 다른 해 수입을 고를 수 있다
  const q = review_questions(product, 'fr', run(non_shelf('1902 11 00', 'yes')).answers).find((item) => item.id === 'fr_cn_exists')!;
  assert.deepEqual(q.options.map((o) => o.value), ['yes', 'managed', 'no', 'unknown']);
  assert.equal(eu.cn_known.year, 2026);
});

test('3. 젤라틴 캡슐 면제 = 2022/2292 제22조 제2항 (b): 캡슐만 → 면제, 일반 젤라틴 → 사적증명서 필수(면제 안내와 충돌 없음), 반추동물 뼈 → COMP + TSE', () => {
  const product = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '젤리', id: 'jelly', animal: '있음' }]);
  const shelf = (code: string, extra: Step[]): ReviewInput => run([...sale_fr, ['fr_processed_jelly', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'no'],
    ...cn('', code, 'yes'), ['fr_meat', 'managed'], ['fr_minor', 'no'], ...extra]);
  const title = (input: ReviewInput) => eu.fr_comp_finding(product, input.answers, input.texts).title;
  const all_text = (r: any) => [r.eu_comp.reason, ...r.eu_comp.units.map((u: any) => u.note), ...r.eu_comp.follow_ups.map((t: any) => t.action), ...(r.eu_comp.documents ?? []).map((d: any) => d.name)].join('\n');
  // 일반 젤라틴(비반추·캡슐 아님), 2021/630 면제 후보 CN(1905 90 80)
  for (const code of ['1905 90 80', '1901 90 99']) {
    const gel_input = shelf(code, [['fr_bone', 'no'], ['fr_capsule', 'no']]);
    const gel = rows(product, gel_input);
    assert.deepEqual([gel.eu_comp.status, gel.eu_comp.units[0].certificate], ['필수', '사적증명서'], code);
    const text = `${title(gel_input)}
${all_text(gel)}`;
    assert.doesNotMatch(text, /사적증명서(가|는)? 필요 없|사적증명서 불요|사적증명서 면제/, `${code}: 필수와 충돌하는 면제 안내 없음`);
    assert.doesNotMatch(text, /제22조\(3\)/);
    assert.match(gel.eu_comp.units[0].note, /캡슐 외 원료 · 2022\/2292 제22조 제2항 \(b\) 면제 아님/);
    if (code === '1905 90 80') {
      assert.ok(gel.eu_comp.follow_ups.some((t: any) => /국경검사가 면제되더라도 사적증명서는 필요하고, 국경 대신 시장 출시 때 동반합니다\(2022\/2292 제22조 제2항 \(a\), 2021\/630 제3조 제2항\(2026\/908 제1조\(1\)\)\)/.test(t.action)));
    } else {
      assert.ok(!gel.eu_comp.follow_ups.some((t: any) => /2026\/908/.test(t.action)), '면제 후보 CN이 아니면 2026/908 안내 없음');
    }
  }
  // 캡슐만 → 해당 없음, 제22조 제2항 (b)
  const capsule_input = shelf('1901 90 99', [['fr_bone', 'no'], ['fr_capsule', 'yes']]);
  const capsule = rows(product, capsule_input);
  assert.equal(capsule.eu_comp.status, '해당 없음');
  assert.equal(title(capsule_input), '비반추 젤라틴 캡슐만 포함(2022/2292 제22조 제2항 (b)) · 사적증명서 면제 · 가공 동물성 원료 요건 확인');
  assert.equal(capsule.eu_comp.units[0].note, '상온 보관 가능 · 가공 동물성 원료는 반추동물 뼈 유래가 아닌 젤라틴 캡슐뿐(2022/2292 제22조 제2항 (b)) · 사적증명서 면제(2022/2292 제22조 제2항 (b)) · 가공 동물성 원료 요건(853/2004 제6조(4))은 별도 항목');
  assert.equal(capsule.eu_ppao.status, '필수');
  assert.equal(capsule.eu_comp.documents, undefined);
  // 반추동물 뼈 → COMP + TSE, 면제 문구 없음
  const bone = rows(product, shelf('1901 90 99', [['fr_bone', 'yes']]));
  assert.deepEqual([bone.eu_comp.status, bone.eu_comp.units[0].certificate], ['필수', 'COMP']);
  assert.match(bone.eu_comp.units[0].note, /반추동물 뼈 유래 젤라틴·콜라겐 포함\(Q&A 1\.27\) · TSE 요건 별도 확인/);
  assert.ok(bone.eu_comp.documents.some((d: any) => d.id === 'comp_tse'));
  assert.doesNotMatch(all_text(bone), /면제\(|사적증명서 면제/);
  // 도움말·근거 문구
  assert.match(eu.fr_why.capsule, /2022\/2292 제22조 제2항 \(b\), 위임규정 \(EU\) 2025\/637 제1조\(5\)로 신설/);
  assert.match(eu.fr_why.capsule, /2026\/908 제1조\(1\)\(2026-07-23 시행\)은 국경검사 면제 상온 복합식품도 같은 제22조를 따르게 할 뿐, 젤라틴·콜라겐 일반을 면제하지 않습니다/);
  assert.match(eu.gelatine_sources.r2025_637, /제1조\(5\) → 2022\/2292 제22조 제2항 \(a\)·\(b\)/);
  assert.match(eu.gelatine_sources.r2026_908, /제1조\(1\) → 2021\/630 제3조 제2항/);
  assert.equal(eu.capsule_clause, '2022/2292 제22조 제2항 (b)');
});

test('4-가. 첫 입국 회원국은 목록 선택(미정·별도 확인) · 북아일랜드는 아일랜드로 저장되지 않는다', () => {
  const product = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '치즈 소스', id: 'cheese', animal: '있음' }]);
  const base: Step[] = [['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ...cn('', '1901 90 99', 'yes'),
    ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'no'], ['fr_clearance', 'yes']];
  const q = review_questions(product, 'fr', run(base).answers).find((item) => item.id === 'fr_first_entry')!;
  const input = q.inputs!.find((item) => item.id === 'fr_first_entry_state')!;
  const values = input.choices!.map((c) => c.value);
  assert.equal(values[0], '', '첫 선택지는 미정');
  assert.ok(values.includes('check') && values.includes('xi') && values.includes('nl') && values.includes('ie'));
  assert.ok(!values.includes('fr'), '프랑스는 위 선택지(프랑스로 처음 들어와요)');
  assert.equal(values.length, 26 + 3);
  assert.match(input.choices!.find((c) => c.value === 'xi')!.label, /북아일랜드\(영국 · EU 회원국 아님\) · 별도 확인/);
  const with_state = (value: string) => eu.fr_route(run([...base, ['fr_first_entry_state', value, 'text']]).answers, run([...base, ['fr_first_entry_state', value, 'text']]).texts);
  // 북아일랜드: 선택값·예전 글자(한국어·영어) 모두 아일랜드(ie)가 아니다
  for (const value of ['xi', '북아일랜드', 'Northern Ireland', ' northern ireland ']) {
    const route = with_state(value);
    assert.deepEqual([route.first, route.first_code], ['unnamed', null], value);
    assert.match(route.first_name, /북아일랜드는 EU 회원국이 아님/, value);
  }
  assert.deepEqual([with_state('ie').first_code, with_state('ie').first_name], ['ie', '아일랜드']);
  assert.deepEqual([with_state('아일랜드').first_code], ['ie']);
  // 미정·별도 확인·부분 일치 글자 → 입국 장소 미확정
  assert.match(with_state('').first_name, /미정 · 회원국 미선택/);
  assert.match(with_state('check').first_name, /별도 확인 · 포워더 확인 중/);
  assert.match(with_state('네덜란드(로테르담)').first_name, /목록의 EU 회원국과 일치하지 않음/);
  assert.equal(with_state('nl').first_code, 'nl');
  // 북아일랜드 선택 → BCP·CHED-P는 입국지 미정 자리, ENS는 회원국 선택을 요구, 아일랜드 BCP 자리 없음
  const ni = rows(product, run([...base, ['fr_first_entry_state', 'xi', 'text']]));
  const ids = ni.eu_comp.documents.map((d: any) => d.id);
  assert.ok(ids.includes('comp_bcp_open') && ids.includes('comp_chedp_open'));
  assert.ok(!ids.some((id: string) => id.endsWith('_ie')));
  assert.deepEqual(ni.ens.needs, ['fr_first_entry_state']);
  assert.doesNotMatch(ni.ens.reason, /기준: 아일랜드/);
  // 저장 스냅샷의 입력 표시는 선택지 이름
  const saved = build_snapshot(fr, product, run([...base, ['fr_first_entry_state', 'nl', 'text']]).answers, run([...base, ['fr_first_entry_state', 'nl', 'text']]).texts);
  const answer = saved.answers.find((item: any) => item.label === q.label)!;
  assert.deepEqual(answer.inputs, [{ label: '최초 입국 회원국', value: '네덜란드' }]);
});

test('4-나. EU 판매 국경검사 필수 단위만 TRACES 사전통지·CHED-P: 면제 미확정(사적증명서)·캡슐·목록 밖·경로 미정·경유는 필수로 만들지 않는다', () => {
  const product = fixture([{ name: '떡', id: 'rice', animal: '없음' }, { name: '치즈 소스', id: 'cheese', animal: '있음' }]);
  const common: Step[] = [['fr_processed_cheese', 'yes'], ['fr_packaging', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes']];
  const chedp = (r: any) => (r.eu_comp.documents ?? []).filter((d: any) => d.id.startsWith('comp_chedp'));
  const notice = (r: any) => r.eu_comp.follow_ups.filter((t: any) => /TRACES로 CHED-P 1부를 작성해 화물 도착 전에 사전통지/.test(t.action));
  // 비상온 + EU 판매(프랑스 입국) → 필수
  const cold = rows(product, run([...common, ['fr_temp', 'yes'], ...cn('', '1901 90 99', 'yes'), ...sale_fr]));
  assert.deepEqual(chedp(cold).map((d: any) => [d.id, d.owner]), [['comp_chedp_fr', '화물 책임 사업자(현지 수입자·통관 대리인)']]);
  assert.match(chedp(cold)[0].name, /^TRACES 사전통지 · CHED-P\(공통 보건 반입 서류\) · 프랑스 입국 BCP · 화물 도착 전/);
  assert.equal(notice(cold).length, 1);
  assert.equal(notice(cold)[0].owner, '화물 책임 사업자(현지 수입자·통관 대리인)');
  // 네덜란드 입국 → 입국지별 서류
  const nl = rows(product, run([...common, ['fr_temp', 'yes'], ...cn('', '1901 90 99', 'yes'), ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'no'], ['fr_first_entry_state', 'nl', 'text'], ['fr_clearance', 'yes']]));
  assert.deepEqual(chedp(nl).map((d: any) => d.id), ['comp_chedp_nl']);
  // 상온 유제품(사적증명서): 2021/630 면제 여부를 앱이 정하지 않음 → CHED-P 서류 없음, 확인 업무만
  const dairy = rows(product, run([...common, ['fr_temp', 'no'], ...cn('', '1905 90 80', 'yes'), ...sale_fr, ['fr_meat', 'no'], ['fr_minor', 'no']]));
  assert.equal(dairy.eu_comp.status, '필수');
  assert.deepEqual([chedp(dairy).length, notice(dairy).length], [0, 0]);
  assert.ok(dairy.eu_comp.follow_ups.some((t: any) => /CHED-P 사전통지를 필수로 두지 않았습니다\. 면제 품목이 아니면/.test(t.action)));
  // 캡슐만·첨가물만·CN 목록 밖: 해당 없음, CHED-P 없음
  for (const extra of [[['fr_meat', 'managed'], ['fr_minor', 'no'], ['fr_bone', 'no'], ['fr_capsule', 'yes']], [['fr_meat', 'no'], ['fr_minor', 'yes']]] as Step[][]) {
    const r = rows(product, run([...common, ['fr_temp', 'no'], ...cn('', '1901 90 99', 'yes'), ...sale_fr, ...extra]));
    assert.equal(r.eu_comp.status, '해당 없음');
    assert.equal(chedp(r).length, 0);
  }
  const out = rows(product, run([...common, ['fr_temp', 'yes'], ...cn('', '0406 40 90', 'no'), ...sale_fr]));
  assert.deepEqual([out.eu_comp.status, chedp(out).length], ['해당 없음', 0]);
  // CN 미확정(없는 코드)·EU 판매 미정: 판정 대기, CHED-P 없음
  const fake = rows(product, run([...common, ['fr_temp', 'yes'], ...cn('', '1902 11 99', 'yes'), ...sale_fr]));
  assert.deepEqual([fake.eu_comp.status, chedp(fake).length], ['판정 대기', 0]);
  const open = rows(product, run([...common, ['fr_temp', 'yes'], ...cn('', '1901 90 99', 'yes')]));
  assert.deepEqual([open.eu_comp.status, chedp(open).length], ['판정 대기', 0]);
  // 경유(육상): 판매용 CHED-P 대신 경유 화물 국경검사·CHED-P(transit_bcp)
  const transit = rows(product, run([...common, ['fr_temp', 'yes'], ['fr_eu_purpose', 'no'], ['fr_first_entry', 'yes'], ['fr_transit_mode', 'yes']]));
  assert.deepEqual([chedp(transit).length, transit.eu_comp.documents.some((d: any) => d.id === 'transit_bcp_fr')], [0, true]);
});
