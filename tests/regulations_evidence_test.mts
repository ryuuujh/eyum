// ③ 체크리스트 서류별 증빙 첨부(2026-12-07) 회귀 시험.
//   - 실제 저장 모듈(storage.ts의 list_evidence·upload_evidence·open_evidence)과 결과 스냅샷(build_snapshot·parse_snapshot), 화면 컴포넌트
//     (ChecklistView·SavedResult, 서버 렌더 문자열)를 쓴다. 저장소는 여러 계정이 함께 쓰는 메모리 서버(ready_sim_helpers.mts memory_server)로,
//     테이블 행은 owner_id, 버킷 파일은 경로 첫 폴더로 계정마다 나눠 보인다(RLS·Storage 정책 흉내). 실제 팀 DB·Storage·계정 사용 없음.
//   - 제품은 가상 시험 제품, 파일은 시험용 가상 문자열 파일이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_evidence_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import { meat_fat_question_id, small_amount_question_id } from '../src/features/regulations/sfa_meat_fat.ts';
import { ready_items, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { check_evidence_file, clean_file_name, current_evidence, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import { ChecklistView } from '../src/features/regulations/checklist_result.tsx';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { history_print_html } from '../src/features/regulations/history_print.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import type { CountryCode } from '../src/features/regulations/review_draft.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { countries, initial_version, memory_server, Review } from './ready_sim_helpers.mts';
import { fr_mixed_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';

const product_a = () => virtual_product('test-evidence-a', '시험 증빙 떡 A', [{ name: '떡', animal: '없음', id: 'rice' }, { name: '시험 소스', animal: '없음', id: 'sauce' }]);
const product_b = () => virtual_product('test-evidence-b', '시험 증빙 떡 B', [{ name: '떡', animal: '없음', id: 'rice-b' }]);
const sauces = () => virtual_product('test-evidence-sfa', '시험 소스 세트', [
  { name: '떡', animal: '없음', id: 'rice' }, { name: '소스 A', animal: '있음', id: 'sa' }, { name: '소스 B', animal: '있음', id: 'sb' }]);
const pdf = (text: string, name = '시험 상업송장.pdf') => new File([text], name, { type: 'application/pdf' });

function stores() {
  const server = memory_server();
  const store = (user: string) => supabase_review_store(server.client_for(user), user);
  return { server, a: store('user-a'), b: store('user-b') };
}
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
const items_of = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any));
const item_for = (snapshot: ReviewSnapshot, key: string) => { const item = items_of(snapshot).find((entry) => entry.key === key); assert.ok(item, `항목 ${key}`); return item!; };
function snap(product: ReviewProduct, country: CountryCode, answers: any, files: EvidenceFile[], ready: ReadyKeys = []) {
  return build_snapshot(countries[country], product, answers, {}, undefined, undefined, ready, current_evidence(files, product.code, country));
}
// 화면 첨부와 같은 형태로 올린다(파일 ID 하나, 항목의 doc_key·entry, 검사한 파일명·형식).
async function attach(store: ReviewStore, product: ReviewProduct, country: CountryCode, item: { key: string; entry: string }, file: File, id = crypto.randomUUID()) {
  const checked = check_evidence_file(file);
  assert.ok(checked.ok);
  return store.upload_evidence({ id, product_code: product.code, country, doc_key: item.key, entry: item.entry, file, file_name: checked.name, mime_type: checked.type });
}
const text_of = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
function block(html: string, attr: string) {
  const match = html.match(new RegExp(`<span class="[^"]*" data-evidence="${attr}">([\\s\\S]*?)</span>(?=</span>|</li>|<)`));
  return match ? match[0] : null;
}
const live = (snapshot: ReviewSnapshot, evidence: any = { attach: () => {}, open: () => {} }) =>
  renderToStaticMarkup(createElement(ChecklistView, { snapshot, filter: '전체', set_filter: () => {}, set_ready: () => {}, evidence }));
const history = (snapshot: ReviewSnapshot, evidence: any = { open: () => {} }) =>
  renderToStaticMarkup(createElement(SavedResult, { snapshot, filter: '전체', set_filter: () => {}, evidence }));

test('증빙 삭제는 현재 서류만 비우고 교체 전 파일을 되살리지 않으며 저장한 이력의 파일을 보존한다', async () => {
  const { a, b } = stores();
  const p = product_a();
  const ci = { key: 'ci', entry: 'ci' };
  await attach(a, p, 'sg', ci, pdf('first'));
  const second = await attach(a, p, 'sg', ci, pdf('second'));
  const pl = await attach(a, p, 'sg', { key: 'pl', entry: 'pl' }, pdf('other'));
  const snapshot = snap(p, 'sg', {}, await a.list_evidence(p.code), ['ci']);
  const saved = await a.save_result(crypto.randomUUID(), snapshot);
  assert.match(live(snapshot, { attach() {}, detach() {} }), /증빙 삭제 ·/);
  assert.doesNotMatch(history(snapshot), /증빙 삭제 ·/);
  await assert.rejects(b.detach_evidence(second.id));
  await a.detach_evidence(second.id);
  await a.detach_evidence(second.id);
  const current = snap(p, 'sg', {}, await a.list_evidence(p.code), ['ci']);
  assert.equal(rows_of(current).ci.evidence, undefined);
  assert.equal(rows_of(current).ci.ready, true);
  assert.equal(rows_of(current).pl.evidence?.id, pl.id);
  const archived = parse_snapshot((await a.get_result(saved.id))?.snapshot);
  assert.ok(archived);
  const archived_file = rows_of(archived).ci.evidence;
  assert.equal(archived_file?.id, second.id);
  assert.ok(await a.open_evidence(archived_file.id, { product_code: p.code, country: 'sg' }));
  const third = await attach(a, p, 'sg', ci, pdf('new'));
  await a.detach_evidence(second.id);
  assert.equal(current_evidence(await a.list_evidence(p.code), p.code, 'sg').get('ci')?.id, third.id);
});

test('단일 서류의 증빙은 준비 상태 바로 다음 칸에, SFA·COMP 증빙은 해당 하위 서류 안에 한 번만 보인다', () => {
  const sg = sg_ready_snapshot('A');
  const saved = history(sg);
  const current = live(sg);
  for (const html of [current, saved]) {
    assert.ok(/data-col="ready">준비 상태<\/span>\s*<span[^>]*data-col="evidence">증빙<\/span>/.test(html));
    const after_ready = html.split('data-ready-cell="ci">')[1];
    const cells = after_ready?.match(/^([\s\S]*?)<\/span>\s*<div[^>]*data-row-evidence="ci">([\s\S]*?)<\/div>/);
    assert.ok(cells, 'CI 준비 상태 오른쪽의 증빙 칸');
    assert.ok(cells[1].includes('data-ready-item="ci"') && !cells[1].includes('data-evidence='));
    assert.ok(cells[2].includes('data-evidence-open="file-a-ci"') && !cells[2].includes('data-ready-item='));
  }
  assert.ok(/data-row-evidence="pl"><span[^>]*data-evidence="pl">/.test(current));
  assert.ok(!saved.includes('type="file"'), '이력의 증빙은 읽기 전용');

  const fr = fr_mixed_snapshot();
  for (const [snapshot, row_id] of [[sg, 'sfa_meat_fat'], [fr, 'eu_comp']] as const) {
    const html = live(snapshot);
    const items = ready_items(rows_of(snapshot)[row_id]);
    assert.ok(items.length > 1);
    assert.ok(!html.includes(`data-row-evidence="${row_id}"`), '묶음 제목에는 중복 첨부 칸이 없다');
    const documents = new Map([...html.matchAll(/<li[^>]*data-doc="([^"]+)"[^>]*>([\s\S]*?)<\/li>/g)].map((m) => [m[1], m[2]]));
    for (const { key } of items) {
      const doc = documents.get(key.split(':')[1]);
      const evidence_mark = `data-evidence="${key}"`;
      assert.ok(doc?.includes(`data-ready-item="${key}"`) && doc.includes(evidence_mark), key);
      assert.equal(html.split(evidence_mark).length - 1, 1, key);
    }
  }
});

test('팀원 이력 한 건을 삭제해도 증빙과 다른 이력은 보존되고, 비팀원 이력은 삭제할 수 없다', async () => {
  const server = memory_server({ team_members: ['user-a', 'user-b'] });
  const store = (user: string) => supabase_review_store(server.client_for(user), user);
  const a = store('user-a'), b = store('user-b'), guest = store('nonmember');
  const product = product_a();
  const empty = snap(product, 'sg', {}, []);
  const ci = item_for(empty, 'ci');
  const v1 = await attach(a, product, 'sg', ci, pdf('A 원본'));
  const scope = { product_code: product.code, country: 'sg' as const };
  const request = crypto.randomUUID();
  const first = await a.save_result(request, snap(product, 'sg', {}, [v1]), 'A의 저장본');
  await attach(a, product, 'sg', ci, pdf('A 교체본'));
  const own = await attach(b, product, 'sg', ci, pdf('B 본인 파일'));
  const second = await b.save_result(request, empty, 'B의 저장본');
  const external = await guest.save_result(request, empty, '외부 계정 저장본');
  assert.equal((await b.save_result(request, empty)).id, second.id);
  assert.deepEqual((await b.list_results()).map((row) => row.id), [second.id, first.id]);
  assert.deepEqual((await b.list_evidence(product.code)).map((file) => file.id), [own.id]);
  const legacy = server.client_for('user-b');
  const previous_files = await legacy.from('regulation_evidence_files').select('id').eq('product_code', product.code);
  assert.deepEqual(previous_files.data.map((row: { id: string }) => row.id), [own.id]);
  const previous_retry = await legacy.from('regulation_review_results').select('id').eq('request_id', request).single();
  assert.equal(previous_retry.data.id, second.id);
  const shared = await b.get_result(first.id);
  assert.ok(shared);
  assert.equal(shared.owner_id, 'user-a');
  const saved = parse_snapshot(shared.snapshot)!;
  const printed = history_print_html(shared, saved);
  assert.ok(printed.includes('A의 저장본') && !printed.includes('B의 저장본'));
  const ref = rows_of(saved).ci.evidence!;
  assert.equal(ref.id, v1.id);
  const saved_scope = { ...scope, owner_id: shared.owner_id };
  assert.equal(server.read_signed((await b.open_evidence(ref.id, saved_scope))!), 'A 원본');
  assert.equal(await b.open_evidence(own.id, saved_scope), null);
  assert.equal(await b.open_evidence(ref.id, scope), null);
  assert.equal(await b.open_evidence(ref.id, { ...saved_scope, country: 'fr' }), null);
  assert.equal(await b.open_evidence(ref.id, { ...saved_scope, product_code: 'other' }), null);
  assert.equal(await guest.delete_result(first.id, initial_version(first.id)), false);
  assert.equal(await b.delete_result(external.id, initial_version(external.id)), false);
  assert.equal(await b.delete_result(first.id, initial_version(first.id)), true);
  assert.equal(await b.delete_result(first.id, initial_version(first.id)), false);
  assert.equal(await a.get_result(first.id), null);
  assert.equal((await b.get_result(second.id))?.title, 'B의 저장본');
  assert.equal(server.read_signed((await a.open_evidence(ref.id, scope))!), 'A 원본');
  assert.equal(await b.get_result(external.id), null);
  assert.deepEqual((await guest.list_results()).map((row) => row.id), [external.id]);
  assert.equal(await guest.open_evidence(ref.id, saved_scope), null);
});

test('1. 제품 A 싱가포르 CI에 첨부 → 재접속 → 같은 파일 열기. 제품 B·프랑스 CI·다른 계정은 접근 불가', async () => {
  const { server, a, b } = stores();
  const product = product_a();
  const ci = item_for(snap(product, 'sg', {}, []), 'ci');
  const file = await attach(a, product, 'sg', ci, pdf('가상 CI 파일 내용 v1'));
  assert.equal(file.file_name, '시험 상업송장.pdf');
  assert.deepEqual([server.objects.size, server.tables.regulation_evidence_files.length], [1, 1]);
  // 저장 경로: 사용자 ID/파일 ID(원래 파일명은 경로에 없다)
  assert.equal([...server.objects.keys()][0], `user-a/${file.id}`);

  // 재접속: 새 저장소로 목록을 다시 불러온다 → 지금 증빙이 같은 파일 → 열면 같은 내용
  const again = supabase_review_store(server.client_for('user-a'), 'user-a');
  const files = await again.list_evidence(product.code);
  const now = current_evidence(files, product.code, 'sg');
  assert.deepEqual(now.get('ci'), { id: file.id, name: '시험 상업송장.pdf' });
  assert.equal(rows_of(snap(product, 'sg', {}, files)).ci.evidence?.id, file.id);
  const url = await again.open_evidence(file.id, { product_code: product.code, country: 'sg' });
  assert.equal(server.read_signed(url!), '가상 CI 파일 내용 v1');

  // 제품 B: 목록에 없고, B의 서류로는 열리지 않는다
  const other = product_b();
  assert.deepEqual(await again.list_evidence(other.code), []);
  assert.equal(rows_of(snap(other, 'sg', {}, files)).ci.evidence, undefined);
  assert.equal(await again.open_evidence(file.id, { product_code: other.code, country: 'sg' }), null);
  // 프랑스 CI: 같은 제품·같은 CI라도 국가가 달라 보이지 않고 열리지 않는다
  assert.equal(current_evidence(files, product.code, 'fr').get('ci'), undefined);
  assert.equal(rows_of(snap(product, 'fr', {}, files)).ci.evidence, undefined);
  assert.equal(await again.open_evidence(file.id, { product_code: product.code, country: 'fr' }), null);
  // 다른 계정: 목록·열기 모두 없음, 버킷에서 직접 서명 주소를 만들 수도 없고 A의 폴더에 올릴 수도 없다
  assert.deepEqual(await b.list_evidence(product.code), []);
  assert.equal(await b.open_evidence(file.id, { product_code: product.code, country: 'sg' }), null);
  const direct = await server.client_for('user-b').storage.from('regulation_evidence').createSignedUrl(`user-a/${file.id}`, 60);
  assert.ok(direct.error);
  const intrude = await server.client_for('user-b').storage.from('regulation_evidence').upload(`user-a/${crypto.randomUUID()}`, pdf('x'), { contentType: 'application/pdf', upsert: false });
  assert.ok(intrude.error);
  // B가 같은 제품코드·국가·CI에 자기 파일을 올려도 A의 목록에 섞이지 않는다
  await attach(b, product, 'sg', ci, pdf('B 계정 파일', 'B 송장.pdf'));
  assert.deepEqual((await again.list_evidence(product.code)).map((item) => item.id), [file.id]);
});

test('2. 파일 없이 준비 완료 체크, 파일 첨부 후에도 미체크. 첨부는 체크·판정·진행 초안을 바꾸지 않는다', async () => {
  const { server, a } = stores();
  const review = new Review(product_a(), a, create_draft_saver<any>());
  await review.load();
  review.open_result('sg');
  review.check('sg', 'ci', true);
  await review.saver.settle('');
  // 파일 없이 체크: CI ready true, 증빙 없음, 화면에 ‘증빙 첨부’
  let snapshot = snap(review.product, 'sg', review.input.answers, [], review.ready_of('sg'));
  assert.equal(rows_of(snapshot).ci.ready, true);
  assert.equal(rows_of(snapshot).ci.evidence, undefined);
  assert.match(text_of(block(live(snapshot), 'ci')!), /^증빙 첨부$/);
  // PL에 첨부: PL은 미체크 그대로, 판정 그대로, 체크 기록·초안 저장 요청 없음
  const before = { ready: [...review.ready_of('sg')], status: rows_of(snapshot).pl.status, drafts: JSON.stringify(server.tables.regulation_review_drafts) };
  const file = await attach(a, review.product, 'sg', item_for(snapshot, 'pl'), pdf('가상 포장명세서', '시험 PL.pdf'));
  review.persist();
  await review.saver.settle('');
  snapshot = snap(review.product, 'sg', review.input.answers, [file], review.ready_of('sg'));
  assert.equal(rows_of(snapshot).pl.ready, false, '첨부해도 PL 미체크');
  assert.equal(rows_of(snapshot).pl.evidence?.id, file.id);
  assert.equal(rows_of(snapshot).pl.status, before.status, '판정 그대로');
  assert.deepEqual([...review.ready_of('sg')], before.ready, '체크 기록 그대로');
  assert.equal(JSON.stringify(server.tables.regulation_review_drafts), before.drafts, '첨부로 진행 초안이 바뀌지 않음');
  // 화면: PL 줄에 파일명 버튼과 교체, 체크 칸은 미체크
  const html = live(snapshot);
  const pl = block(html, 'pl')!;
  assert.match(pl, new RegExp(`data-evidence-open="${file.id}"`));
  assert.match(text_of(pl), /시험 PL\.pdf 교체/);
  assert.doesNotMatch(html.match(/data-row-line="pl"[\s\S]*?<input type="checkbox"[^>]*>/)![0], /checked/);
  // CI 체크를 풀어도 CI 증빙과는 무관(첨부 없음 유지), PL 파일도 그대로
  review.check('sg', 'ci', false);
  snapshot = snap(review.product, 'sg', review.input.answers, [file], review.ready_of('sg'));
  assert.equal(rows_of(snapshot).ci.ready, false);
  assert.equal(rows_of(snapshot).pl.evidence?.id, file.id);
  review.saver.dispose();
});

test('2-나. 한 규칙의 여러 서류(SFA 평가 자료)는 서류마다 따로 첨부되고, 첨부한 서류도 미체크', async () => {
  const { a } = stores();
  const product = sauces();
  const [, sa, sb] = product.parts;
  const answers = { [meat_fat_question_id(sa)]: 'yes', [meat_fat_question_id(sb)]: 'no', [small_amount_question_id]: 'yes' };
  let snapshot = snap(product, 'sg', answers, []);
  assert.equal(rows_of(snapshot).sfa_meat_fat.status, '필수');
  const file = await attach(a, product, 'sg', item_for(snapshot, 'sfa_meat_fat:meat_fat_flow_chart'), pdf('가상 공정도', '공정도.pdf'));
  snapshot = snap(product, 'sg', answers, [file]);
  const docs = rows_of(snapshot).sfa_meat_fat.documents!;
  assert.deepEqual(docs.map((doc) => [doc.id, doc.evidence?.id ?? null]), docs.map((doc) => [doc.id, doc.id === 'meat_fat_flow_chart' ? file.id : null]));
  assert.equal(docs.find((doc) => doc.id === 'meat_fat_flow_chart')!.ready, false);
  assert.equal(rows_of(snapshot).sfa_meat_fat.status, '필수');
  const html = live(snapshot);
  assert.match(html, /data-evidence="sfa_meat_fat:meat_fat_flow_chart"[\s\S]*?공정도\.pdf/);
  assert.match(text_of(block(html, 'sfa_meat_fat:meat_fat_origin_final')!), /^증빙 첨부$/);
});

test('3. 서류 대상 변경: 소스 A 원료 원산지 파일은 소스 A·B 원산지의 증빙으로 보이지 않는다(같은 서류 ID라도 대상이 다름)', async () => {
  const { a } = stores();
  const product = sauces();
  const [, sa, sb] = product.parts;
  const only_a = { [meat_fat_question_id(sa)]: 'yes', [meat_fat_question_id(sb)]: 'no', [small_amount_question_id]: 'yes' };
  const both = { ...only_a, [meat_fat_question_id(sb)]: 'yes' };
  const origin_a = item_for(snap(product, 'sg', only_a, []), 'sfa_meat_fat:meat_fat_origin_raw');
  const file = await attach(a, product, 'sg', origin_a, pdf('소스 A 원산지 증명(가상)', '소스A 원산지.pdf'));
  const files = await a.list_evidence(product.code);
  const doc = (answers: any) => rows_of(snap(product, 'sg', answers, files)).sfa_meat_fat.documents!.find((item) => item.id === 'meat_fat_origin_raw')!;
  assert.match(doc(only_a).name, /\(소스 A\)$/);
  assert.equal(doc(only_a).evidence?.id, file.id);
  assert.match(doc(both).name, /\(소스 A, 소스 B\)$/);
  assert.equal(doc(both).evidence, undefined, 'A·B 원산지에는 증빙 없음');
  assert.match(text_of(block(live(snap(product, 'sg', both, files)), 'sfa_meat_fat:meat_fat_origin_raw')!), /^증빙 첨부$/);
  // 대상이 같지 않은 다른 서류(공정도)에는 붙지 않는다
  assert.equal(rows_of(snap(product, 'sg', both, files)).sfa_meat_fat.documents!.find((item) => item.id === 'meat_fat_flow_chart')!.evidence, undefined);
  // 대상이 다시 소스 A만이면 그 대상(소스 A)에 올린 파일이 다시 보인다(파일은 지우지 않는다)
  assert.equal(doc(only_a).evidence?.id, file.id);
});

test('4. 결과 저장 뒤 현재 검토에서 파일 교체: 이력은 당시 파일, 현재 검토는 새 파일을 연다', async () => {
  const { server, a } = stores();
  const product = product_a();
  const ci = item_for(snap(product, 'sg', {}, []), 'ci');
  const first = await attach(a, product, 'sg', ci, pdf('가상 CI v1', 'CI v1.pdf'));
  let files = await a.list_evidence(product.code);
  const summary = await a.save_result(crypto.randomUUID(), snap(product, 'sg', {}, files, ['ci']));
  // 교체(새 파일 추가)
  const second = await attach(a, product, 'sg', ci, pdf('가상 CI v2', 'CI v2.pdf'));
  files = await a.list_evidence(product.code);
  assert.equal(files.length, 2, '교체는 새 파일 추가(예전 파일은 남는다)');
  assert.equal(current_evidence(files, product.code, 'sg').get('ci')!.id, second.id, '현재 증빙은 새 파일');
  const live_url = await a.open_evidence(second.id, { product_code: product.code, country: 'sg' });
  assert.equal(server.read_signed(live_url!), '가상 CI v2');
  // 이력: get_result → parse_snapshot → 저장 당시 파일 ID → 열면 v1
  const saved = parse_snapshot((await a.get_result(summary.id))!.snapshot)!;
  assert.deepEqual(rows_of(saved).ci.evidence, { id: first.id, name: 'CI v1.pdf' });
  const old_url = await a.open_evidence(rows_of(saved).ci.evidence!.id, { product_code: saved.product.code, country: saved.country.code });
  assert.equal(server.read_signed(old_url!), '가상 CI v1');
  // 이력 화면: 당시 파일명 버튼(열기), 첨부·교체 동작 없음, 준비 완료는 저장 당시 상태
  const html = history(saved);
  const mark = block(html, 'ci')!;
  assert.match(mark, new RegExp(`data-evidence-open="${first.id}"`));
  assert.doesNotMatch(html, /type="file"/);
  assert.match(text_of(mark), /^CI v1\.pdf$/);
  assert.match(text_of(html.match(/data-row-line="ci"[\s\S]*?<\/span><\/span>/)![0]), /✓ ?완료 · 상업송장 \(CI\)$/);
});

test('5. 업로드 실패 후 같은 파일 ID로 다시 시도하면 파일·연결 정보가 한 건씩만 생긴다', async () => {
  const { server, a } = stores();
  const product = product_a();
  const ci = item_for(snap(product, 'sg', {}, []), 'ci');
  const id = crypto.randomUUID();
  const file = pdf('가상 CI 재시도');
  // (가) 파일 올리기 자체가 실패 → 다시 시도
  server.faults.upload = 1;
  await assert.rejects(attach(a, product, 'sg', ci, file, id));
  assert.deepEqual([server.objects.size, server.tables.regulation_evidence_files.length], [0, 0]);
  // (나) 파일은 올라갔는데 연결 정보 저장이 실패 → 다시 시도(파일은 ‘이미 있음’으로 넘어가고 연결 정보만 추가)
  server.faults.evidence_insert = 1;
  await assert.rejects(attach(a, product, 'sg', ci, file, id));
  assert.deepEqual([server.objects.size, server.tables.regulation_evidence_files.length], [1, 0]);
  const done = await attach(a, product, 'sg', ci, file, id);
  // (다) 응답만 못 받아 한 번 더 보냄 → 같은 행을 돌려준다
  const repeat = await attach(a, product, 'sg', ci, file, id);
  assert.equal(repeat.id, done.id);
  assert.deepEqual([server.objects.size, server.tables.regulation_evidence_files.length], [1, 1], '파일 1건·연결 정보 1건');
  assert.deepEqual(server.log.uploads, Array(4).fill(`user-a/${id}`));
  assert.deepEqual((await a.list_evidence(product.code)).map((item) => item.id), [id]);
});

test('6. 화면 표시: 비로그인(첨부 동작 없음)·옛 이력(증빙 필드 없음)·대상 구별 불가 서류에는 첨부 칸이 없다', () => {
  const product = product_a();
  const snapshot = snap(product, 'sg', {}, []);
  // 비로그인: attach 없이 안내만
  const html = live(snapshot, { notice: '증빙 첨부는 로그인한 계정에서 쓸 수 있어요.' });
  assert.doesNotMatch(html, /data-evidence=|data-col="evidence"|data-row-evidence=/);
  assert.match(html, /증빙 첨부는 로그인한 계정에서 쓸 수 있어요\./);
  // 옛 이력: 증빙 필드가 없으면 아무것도 그리지 않는다(열린다)
  const old = parse_snapshot(JSON.parse(JSON.stringify(build_snapshot(countries.sg, product, {}, {}, undefined, undefined, ['ci']))))!;
  assert.doesNotMatch(history(old), /data-evidence=|data-col="evidence"|data-row-evidence=/);
  // 대상 구별 불가(ID 없는 동명 소스 2개 중 하나만 육류): 원산지 서류에 첨부 칸 없음
  const twins = virtual_product('test-evidence-twins', '시험 동명 소스', [{ name: '떡', animal: '없음' }, { name: '소스', animal: '있음' }, { name: '소스', animal: '있음' }]);
  const [, s1, s2] = twins.parts;
  const twin_snapshot = snap(twins, 'sg', { [meat_fat_question_id(s1)]: 'no', [meat_fat_question_id(s2)]: 'yes', [small_amount_question_id]: 'yes' }, []);
  assert.equal(rows_of(twin_snapshot).sfa_meat_fat.status, '필수');
  const twin_html = live(twin_snapshot);
  assert.doesNotMatch(twin_html, /data-evidence="sfa_meat_fat:meat_fat_origin_raw"/);
  assert.match(twin_html, /data-evidence="sfa_meat_fat:meat_fat_flow_chart"/);
});

test('7. 파일 검사: 형식·크기·빈 파일, 파일명 정리', () => {
  assert.deepEqual(check_evidence_file({ name: 'a.pdf', size: 10, type: 'application/pdf' }), { ok: true, name: 'a.pdf', type: 'application/pdf' });
  assert.equal((check_evidence_file({ name: 'scan.JPG', size: 10, type: '' }) as any).type, 'image/jpeg');
  assert.equal(check_evidence_file({ name: 'run.exe', size: 10, type: 'application/octet-stream' }).ok, false);
  assert.equal(check_evidence_file({ name: 'empty.pdf', size: 0, type: 'application/pdf' }).ok, false);
  assert.equal(check_evidence_file({ name: 'big.pdf', size: 10 * 1024 * 1024 + 1, type: 'application/pdf' }).ok, false);
  assert.equal(clean_file_name('C:\\fakepath\\송장\u0007.pdf'), '송장.pdf');
  assert.equal(clean_file_name('   '), '증빙 파일');
});
