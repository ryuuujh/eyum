// 내 검토 이력 한 건 삭제(2026-12-10): 저장 모듈(storage.ts delete_result), 삭제 판단(history_delete.ts: 응답 유실 재조회·최신 목록 재조회),
// ③ 저장 안내 정리(result_save.ts forget_deleted·알림)와 확인 문구.
// DB 대신 메모리 서버(ready_sim_helpers memory_server, 계정별 행·RLS 흉내)로 본다. 실제 권한·RLS는 마이그레이션을 PostgreSQL(PGlite)에
// 적용해 따로 확인한다(작업 기록 참고). 화면 흐름(취소·삭제·새로고침·증빙 열기·빈 목록)은 regulations_history_delete_browser_test.mts.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_history_delete_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, AccountChangedError } from '../src/features/regulations/storage.ts';
import { check_evidence_file, current_evidence } from '../src/features/regulations/evidence.ts';
import { delete_and_reload, delete_texts, delete_view, list_sync } from '../src/features/regulations/history_delete.ts';
import { get_history_print_source } from '../src/features/regulations/history_print.ts';
import { announce_result_deleted, apply_result_state, forget_deleted, on_result_deleted, send_result_save, was_deleted,
  type ResultSave, type ResultSaves } from '../src/features/regulations/result_save.ts';
import type { ResultSummary } from '../src/features/regulations/storage.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { countries, initial_version, memory_server } from './ready_sim_helpers.mts';

const product = () => virtual_product('test-delete', '시험 삭제 떡', [{ name: '떡', animal: '없음', id: 'rice' }]);

// 계정 A: 같은 CI 증빙 파일을 가리키는 이력 두 건 + 준비 완료 체크가 든 진행 초안. 계정 B: 자기 이력 한 건.
async function setup() {
  const server = memory_server();
  const a = supabase_review_store(server.client_for('user-a'), 'user-a');
  const b = supabase_review_store(server.client_for('user-b'), 'user-b');
  const item = product();
  const base = build_snapshot(countries.sg, item, {}, {}, undefined, undefined, []);
  const ci_item = base.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any)).find((entry) => entry.key === 'ci')!;
  const file = new File(['가상 CI 원본'], 'CI 공통.pdf', { type: 'application/pdf' });
  const checked = check_evidence_file(file);
  assert.ok(checked.ok);
  const ci = await a.upload_evidence({ id: crypto.randomUUID(), product_code: item.code, country: 'sg', doc_key: ci_item.key, entry: ci_item.entry, file, file_name: checked.name, mime_type: checked.type });
  const evidence = current_evidence(await a.list_evidence(item.code), item.code, 'sg');
  const snapshot = build_snapshot(countries.sg, item, {}, {}, undefined, undefined, [ci_item.entry], evidence);
  const first = await a.save_result('11111111-1111-4111-8111-111111111111', snapshot, '이력 1 · 첫 검토');
  const second = await a.save_result('22222222-2222-4222-8222-222222222222', snapshot, '이력 2 · 같은 증빙');
  await a.save_draft(item.code, 'sg', { v: 1, ready: [ci_item.entry] } as any);
  const other = await b.save_result('33333333-3333-4333-8333-333333333333', build_snapshot(countries.sg, item, {}, {}, undefined, undefined, []), 'B의 이력');
  return { server, a, b, item, ci, first, second, other };
}

test('본인 이력 한 건 삭제: 그 건만 사라지고 진행 초안·준비 완료 체크·증빙 연결 정보·원본 파일은 그대로. 같은 파일을 가리키는 다른 이력의 증빙이 열린다', async () => {
  const { server, a, item, ci, first, second, other } = await setup();
  const draft_before = JSON.stringify(server.draft_of(item.code, 'SG'));
  assert.equal(await a.delete_result(first.id, initial_version(first.id)), true);
  assert.deepEqual((await a.list_results()).map((row) => row.id), [second.id]);
  assert.equal(await a.get_result(first.id), null);
  assert.equal(JSON.stringify(server.draft_of(item.code, 'SG')), draft_before, '진행 초안(준비 완료 체크 포함) 그대로');
  assert.equal(server.tables.regulation_evidence_files.length, 1, '증빙 연결 정보 그대로');
  assert.equal(server.objects.size, 1, '증빙 원본 파일 그대로');
  assert.ok(server.tables.regulation_review_results.some((row) => row.id === other.id), '다른 계정 이력 그대로');
  // 남은 이력(같은 파일)의 저장 당시 증빙
  const kept = parse_snapshot((await a.get_result(second.id))!.snapshot)!;
  const ci_row = kept.groups.flatMap((group) => group.rows).find((row) => row.id === 'ci')!;
  assert.deepEqual(ci_row.evidence, { id: ci.id, name: 'CI 공통.pdf' });
  const url = await a.open_evidence(ci.id, { product_code: item.code, country: 'sg' });
  assert.equal(server.read_signed(url!), '가상 CI 원본');
  // 마지막 건까지 지우면 빈 목록
  assert.equal(await a.delete_result(second.id, initial_version(second.id)), true);
  assert.deepEqual(await a.list_results(), []);
  assert.equal(server.objects.size, 1);
});

test('팀원이 아닌 계정은 다른 계정 이력의 ID를 알아도 삭제할 수 없다', async () => {
  const { server, a, b, first, other } = await setup();
  assert.equal(await b.delete_result(first.id, initial_version(first.id)), false);
  assert.equal(await a.delete_result(other.id, initial_version(other.id)), false);
  assert.equal(server.tables.regulation_review_results.length, 3);
  assert.deepEqual(server.log.result_deletes, [first.id, other.id]);
  // 이미 지운 이력을 다시 지우면 false
  assert.equal(await a.delete_result(first.id, initial_version(first.id)), true);
  assert.equal(await a.delete_result(first.id, initial_version(first.id)), false);
});

test('삭제 실패는 오류로 알리고 이력은 그대로, 다시 시도하면 지운다. 계정이 바뀐 저장소는 요청하지 않는다', async () => {
  const { server, a, first } = await setup();
  server.faults.result_delete = 1;
  await assert.rejects(a.delete_result(first.id, initial_version(first.id)));
  assert.ok(server.tables.regulation_review_results.some((row) => row.id === first.id));
  assert.equal(await a.delete_result(first.id, initial_version(first.id)), true);
  // 세션 사용자가 다른 저장소(계정 전환 뒤 남은 화면)
  const stale = supabase_review_store(server.client_for('user-b'), 'user-a');
  const before = server.log.result_deletes.length;
  await assert.rejects(stale.delete_result('any', initial_version('any')), AccountChangedError);
  assert.equal(server.log.result_deletes.length, before, '요청 0건');
});

test('다른 팀원의 변경 후에는 이전 삭제 확인을 거절하고 다시 읽은 버전으로만 삭제한다', async () => {
  const { server, a, first } = await setup();
  const opened = await a.get_result(first.id);
  assert.ok(opened?.archive_version);
  const row = server.tables.regulation_review_results.find(item => item.id === first.id)!;
  row.archive_version = crypto.randomUUID();
  assert.deepEqual(await delete_and_reload(a, first.id, opened.archive_version), { status: 'changed' });
  assert.deepEqual(server.log.result_deletes, [first.id], '자동으로 새 버전을 넣어 재시도하지 않는다');
  const latest = await a.get_result(first.id);
  assert.ok(latest?.archive_version && latest.archive_version !== opened.archive_version);
  assert.equal((await delete_and_reload(a, first.id, latest.archive_version)).status, 'deleted');
  assert.equal(await a.get_result(first.id), null);
});

test('버전이 없으면 삭제 요청을 보내지 않고 삭제 실패 후 다른 버전을 읽었을 때도 재확인한다', async () => {
  const { server, a, first } = await setup();
  const row = server.tables.regulation_review_results.find(item => item.id === first.id)!;
  delete row.archive_version;
  assert.equal((await a.get_result(first.id))?.archive_version, null);
  await assert.rejects(a.delete_result(first.id, ''), /missing_archive_version/);
  assert.deepEqual(server.log.result_deletes, []);
  row.archive_version = crypto.randomUUID();
  server.faults.result_delete = 1;
  assert.deepEqual(await delete_and_reload(a, first.id, initial_version(first.id)), { status: 'changed' });
  assert.ok(await a.get_result(first.id));
});

test('PDF 직전 현재 계정으로 새로 읽은 이력만 사용한다. 삭제·열람 불가·조회 실패·잘못된 저장본은 차단한다', async () => {
  const { server, a, b, first } = await setup();
  const opened = await a.get_result(first.id);
  assert.ok(opened);
  const row = server.tables.regulation_review_results.find(item => item.id === first.id)!;
  row.title = '최신 이력';
  assert.equal((await get_history_print_source(a, first.id))?.summary.title, '최신 이력');
  assert.equal(await get_history_print_source(b, first.id), null);
  server.faults.result_get = 1;
  await assert.rejects(get_history_print_source(a, first.id));
  await assert.rejects(get_history_print_source({ get_result: async () => ({ ...opened, snapshot: null }) }, first.id), /invalid_print_source/);
  await assert.rejects(get_history_print_source({ get_result: async () => opened }, '다른 ID'), /invalid_print_source/);
  await a.delete_result(first.id, initial_version(first.id));
  assert.equal(await get_history_print_source(a, first.id), null);
});

test('확인 문구: “이력 ‘제목’을 삭제할까요?”, 삭제 범위·완료 문구', () => {
  assert.equal(delete_texts.confirm('테스트 떡볶이 · 싱가포르 · 2026-12-10'), '이력 ‘테스트 떡볶이 · 싱가포르 · 2026-12-10’을 삭제할까요?');
  assert.equal(delete_texts.button, '이력 삭제');
  assert.match(delete_texts.scope, /한 건만/);
  assert.match(delete_texts.scope, /증빙 파일은 그대로/);
  assert.equal(delete_texts.done('A'), '이력 ‘A’을 삭제했어요.');
});

test('삭제 응답 유실 1: DB에서는 지워졌고 응답만 잃음 → 그 ID를 다시 조회해 없으면 삭제로 보고 목록으로(최신 목록에 없음)', async () => {
  const { server, a, first, second } = await setup();
  server.faults.result_delete_lost = 1;
  const outcome = await delete_and_reload(a, first.id, initial_version(first.id));
  assert.equal(outcome.status, 'deleted');
  assert.equal(outcome.status === 'deleted' && outcome.already, false, '이 요청이 지운 것(“삭제했어요”)');
  assert.deepEqual(outcome.status === 'deleted' && outcome.items?.map((row) => row.id), [second.id]);
  assert.equal(server.tables.regulation_review_results.some((row) => row.id === first.id), false);
});

test('삭제 응답 유실 2: 삭제 요청이 실패했고 다시 조회하니 아직 있음 → 그대로(상세에서 다시 시도), 다시 시도하면 지운다', async () => {
  const { server, a, first } = await setup();
  server.faults.result_delete = 1;
  assert.deepEqual(await delete_and_reload(a, first.id, initial_version(first.id)), { status: 'kept' });
  assert.ok(server.tables.regulation_review_results.some((row) => row.id === first.id), '이력 그대로');
  const retried = await delete_and_reload(a, first.id, initial_version(first.id));
  assert.equal(retried.status, 'deleted');
  assert.equal(server.tables.regulation_review_results.some((row) => row.id === first.id), false);
});

test('삭제 응답 유실 3: 삭제 요청도 다시 조회도 실패 → 확인 못함(“삭제 결과를 확인하지 못했어요”). 다시 시도하면 지우거나 지워졌음을 확인한다', async () => {
  const { server, a, first } = await setup();
  server.faults.result_delete_lost = 1;
  server.faults.result_get = 1;
  assert.deepEqual(await delete_and_reload(a, first.id, initial_version(first.id)), { status: 'unknown' });
  assert.match(delete_texts.unknown, /^삭제 결과를 확인하지 못했어요/);
  // 실제로는 지워졌다 → 다시 시도: 0건(이미 없음)으로 목록으로
  const retried = await delete_and_reload(a, first.id, initial_version(first.id));
  assert.equal(retried.status, 'deleted');
  assert.equal(retried.status === 'deleted' && retried.already, true);
  // 지우지 못한 채 확인도 실패한 경우: 다시 시도하면 실제로 지운다
  const again = await setup();
  again.server.faults.result_delete = 1;
  again.server.faults.result_get = 1;
  assert.deepEqual(await delete_and_reload(again.a, again.first.id, initial_version(again.first.id)), { status: 'unknown' });
  assert.ok(again.server.tables.regulation_review_results.some((row) => row.id === again.first.id));
  const done = await delete_and_reload(again.a, again.first.id, initial_version(again.first.id));
  assert.equal(done.status === 'deleted' && done.already, false);
});

test('삭제 뒤 서버에서 최신 목록 재조회: 이력 201건 중 하나를 지우면 최근 200건(그전에 보이지 않던 가장 오래된 건 포함)', async () => {
  const server = memory_server();
  const a = supabase_review_store(server.client_for('user-a'), 'user-a');
  const item = product();
  const snapshot = build_snapshot(countries.sg, item, {}, {}, undefined, undefined, []);
  const saved: ResultSummary[] = [];
  for (let n = 0; n < 201; n += 1) saved.push(await a.save_result(crypto.randomUUID(), snapshot, `이력 ${n + 1}`));
  const shown = await a.list_results();
  assert.equal(shown.length, 200);
  assert.equal(shown.some((row) => row.id === saved[0].id), false, '처음 목록에는 가장 오래된 1건이 없다');
  const outcome = await delete_and_reload(a, shown[10].id, initial_version(shown[10].id));
  assert.equal(outcome.status, 'deleted');
  const items = outcome.status === 'deleted' ? outcome.items! : [];
  assert.equal(items.length, 200, '지운 뒤에도 200건');
  assert.equal(items.some((row) => row.id === shown[10].id), false);
  assert.equal(items.at(-1)?.id, saved[0].id, '가장 오래된 건이 목록 끝에 들어온다');
  // 새 id가 지운 행과 겹치지 않는다(메모리 서버)
  const next = await a.save_result(crypto.randomUUID(), snapshot, '이력 202');
  assert.equal(new Set(server.tables.regulation_review_results.map((row) => row.id)).size, 201, `id 중복 없음 ${next.id}`);
});

test('A 상세를 연 사이 다른 창에서 B를 저장한 뒤 A를 지우면 B가 목록에 남는다', async () => {
  const server = memory_server();
  const here = supabase_review_store(server.client_for('user-a'), 'user-a');
  const other_window = supabase_review_store(server.client_for('user-a'), 'user-a');
  const snapshot = build_snapshot(countries.sg, product(), {}, {}, undefined, undefined, []);
  const a_item = await here.save_result(crypto.randomUUID(), snapshot, 'A');
  assert.deepEqual((await here.list_results()).map((row) => row.title), ['A']);
  const b_item = await other_window.save_result(crypto.randomUUID(), snapshot, 'B');
  const outcome = await delete_and_reload(here, a_item.id, initial_version(a_item.id));
  assert.deepEqual(outcome.status === 'deleted' && outcome.items?.map((row) => row.id), [b_item.id]);
});

test('목록 재조회가 실패해도 삭제는 성공으로 보고 목록 실패(items null)로 돌린다', async () => {
  const { server, a, first } = await setup();
  const list = a.list_results;
  a.list_results = async () => { throw new Error('network'); };
  const outcome = await delete_and_reload(a, first.id, initial_version(first.id));
  a.list_results = list;
  assert.deepEqual(outcome, { status: 'deleted', already: false, items: null });
  assert.equal(server.tables.regulation_review_results.some((row) => row.id === first.id), false);
});

const summary = (id: string): ResultSummary => ({ id, owner_id: 'user-a', product_code: 'p', product_name: '제품', country: 'sg', pending_count: 0, saved_at: '2026-12-10T00:00:00Z', title: id });
const saved_as = (id: string, country: 'sg' | 'fr'): ResultSave => ({ status: 'saved', summary: { ...summary(id), country }, key: `k-${id}`, country });

test('③ 저장 안내: 표시 중인 이력 ID를 지웠을 때만 그 국가를 ‘검토 결과 저장’으로. 이전 이력·다른 국가 이력을 지우면 그대로', () => {
  const saves: ResultSaves = { sg: saved_as('sg-now', 'sg'), fr: saved_as('fr-now', 'fr') };
  assert.equal(forget_deleted(saves, 'sg-old'), saves, '이전 이력 삭제: 같은 객체(안내 그대로)');
  const after_fr = forget_deleted(saves, 'fr-now');
  assert.deepEqual(after_fr, { sg: saves.sg, fr: { status: 'idle' } }, '프랑스 이력 삭제: 프랑스만 idle, 싱가포르 저장됨 그대로');
  const after_sg = forget_deleted(saves, 'sg-now');
  assert.deepEqual(after_sg, { sg: { status: 'idle' }, fr: saves.fr });
  // 저장 중·실패 상태는 건드리지 않는다
  const busy: ResultSaves = { sg: { status: 'failed', request_id: 'r', snapshot: {} as any, key: 'k', country: 'sg' } };
  assert.equal(forget_deleted(busy, 'r'), busy);
});

test('③ 저장 안내: 제품마다 따로 만든 화면 두 개 중 지운 결과를 보이던 화면만 바뀐다(다른 제품 화면은 그대로). 화면이 사라지면 알림을 받지 않는다', () => {
  let p1: ResultSaves = { sg: saved_as('p1-sg', 'sg') };
  let p2: ResultSaves = { sg: saved_as('p2-sg', 'sg'), fr: saved_as('p2-fr', 'fr') };
  const off1 = on_result_deleted((id) => { p1 = forget_deleted(p1, id); });
  const off2 = on_result_deleted((id) => { p2 = forget_deleted(p2, id); });
  const p2_before = p2;
  announce_result_deleted('p1-sg');
  assert.deepEqual(p1, { sg: { status: 'idle' } });
  assert.equal(p2, p2_before, '다른 제품 화면 그대로');
  off1(); off2();
  announce_result_deleted('p2-sg');
  assert.equal(p2, p2_before, '화면이 사라진 뒤에는 바뀌지 않음');
});

test('늦은 저장 응답(3차): DB에 들어간 A를 지운 뒤 A의 저장 응답이 오면 ③은 ‘검토 결과 저장’. 이어서 저장한 B는 ‘저장됨’, 다른 국가 상태는 그대로', async () => {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const item = product();
  const snapshot = build_snapshot(countries.sg, item, {}, {}, undefined, undefined, []);
  // 화면의 국가별 저장 상태(프랑스는 이미 저장됨)
  let saves: ResultSaves = { fr: saved_as('fr-kept', 'fr') };
  const on_state = (next: ResultSave) => { saves = apply_result_state(saves, next); };
  let release!: () => void;
  server.faults.result_reply_gate = new Promise<void>((resolve) => { release = resolve; });
  const pending = send_result_save({ store, evidence_load: 'ready', save: saves.sg ?? { status: 'idle' }, country: 'sg', key: 'k1', title: 'A', on_state, build: () => snapshot });
  // DB에는 들어갔다 → 이력 창에서 지움
  while (!server.tables.regulation_review_results.length) await new Promise((resolve) => setTimeout(resolve, 1));
  assert.equal(saves.sg?.status, 'saving');
  const a_id = server.tables.regulation_review_results[0].id;
  const deleted = await delete_and_reload(store, a_id, initial_version(a_id));
  assert.equal(deleted.status, 'deleted');
  announce_result_deleted(a_id);
  assert.equal(was_deleted(a_id), true);
  server.faults.result_reply_gate = null;
  release();
  await pending;
  assert.deepEqual(saves.sg, { status: 'idle' }, '늦은 ‘저장됨’ 응답 뒤에도 ‘검토 결과 저장’');
  assert.equal(saves.fr?.status === 'saved' && saves.fr.summary.id, 'fr-kept', '다른 국가 저장 상태 그대로');
  // 이어서 새로 저장한 B
  await send_result_save({ store, evidence_load: 'ready', save: saves.sg!, country: 'sg', key: 'k1', title: 'B', on_state, build: () => snapshot });
  assert.equal(saves.sg?.status, 'saved');
  const b_id = saves.sg?.status === 'saved' ? saves.sg.summary.id : '';
  assert.notEqual(b_id, a_id);
  assert.deepEqual((await store.list_results()).map((row) => row.id), [b_id]);
});

test('apply_result_state: 지운 결과의 ‘저장됨’만 idle, 다른 결과의 ‘저장됨’·저장 중·실패는 그대로, idle 응답은 무시. 다른 제품 화면(다른 상태 묶음)도 그대로', () => {
  announce_result_deleted('gone-1');
  const base: ResultSaves = { sg: { status: 'saving', request_id: 'q', snapshot: {} as any, key: 'k', country: 'sg' }, fr: saved_as('fr-1', 'fr') };
  assert.deepEqual(apply_result_state(base, saved_as('gone-1', 'sg')), { ...base, sg: { status: 'idle' } });
  assert.deepEqual(apply_result_state(base, saved_as('new-1', 'sg')).sg, saved_as('new-1', 'sg'));
  assert.equal(apply_result_state(base, { status: 'idle' }), base);
  const failed: ResultSave = { status: 'failed', request_id: 'q', snapshot: {} as any, key: 'k', country: 'sg' };
  assert.deepEqual(apply_result_state(base, failed).sg, failed);
  const other_product: ResultSaves = { sg: saved_as('p2-sg', 'sg') };
  assert.equal(apply_result_state(other_product, { status: 'idle' }), other_product);
  assert.deepEqual(forget_deleted(other_product, 'gone-1'), other_product);
});

test('삭제 뒤 목록 안내(3차): 이미 삭제됐고 재조회 실패 → ‘새로 불러왔어요’ 없이, 재조회에 성공하면 그때 ‘새로 불러왔어요’', async () => {
  const { server, a, b, first } = await setup();
  // 다른 창에서 이미 지움
  assert.equal(await a.delete_result(first.id, initial_version(first.id)), true);
  const list = a.list_results;
  a.list_results = async () => { throw new Error('network'); };
  const outcome = await delete_and_reload(a, first.id, initial_version(first.id));
  a.list_results = list;
  assert.deepEqual(outcome, { status: 'deleted', already: true, items: null });
  const view = delete_view(outcome as any, '제목');
  assert.equal(view.items, null, '목록 칸: ‘목록을 불러오지 못했어요’·‘다시 시도’');
  assert.equal(view.notice, delete_texts.gone_unloaded);
  assert.doesNotMatch(view.notice, /새로 불러왔어요/);
  assert.equal(view.after_reload, delete_texts.gone, '재조회 성공 뒤 안내');
  assert.equal(delete_texts.list_failed, '목록을 불러오지 못했어요.');
  // 재조회 성공 경우와 이 요청이 지운 경우
  assert.equal(delete_view({ status: 'deleted', already: true, items: [] }, '제목').notice, delete_texts.gone);
  assert.deepEqual(delete_view({ status: 'deleted', already: false, items: null }, '제목'), { notice: '이력 ‘제목’을 삭제했어요.', items: null, after_reload: null });
  assert.ok(server.tables.regulation_review_results.length >= 2 && b);
});

// 202건 저장소와 목록 조회 순서 제어: 조회마다 차례로 번호가 붙고, gates[번호]가 있으면 그 약속이 끝날 때까지 응답을 늦춘다.
async function ordered_store(count: number) {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const snapshot = build_snapshot(countries.sg, product(), {}, {}, undefined, undefined, []);
  for (let n = 0; n < count; n += 1) await store.save_result(crypto.randomUUID(), snapshot, `이력 ${n + 1}`);
  const list = store.list_results.bind(store);
  const gates: Record<number, Promise<void>> = {};
  let calls = 0;
  store.list_results = async () => {
    const call = ++calls;
    const items = await list(); // 조회는 지금 서버 상태로 하고, 응답만 늦춘다
    if (gates[call]) await gates[call];
    return items;
  };
  const deferred = () => { let open!: () => void; const promise = new Promise<void>((resolve) => { open = resolve; }); return { promise, open }; };
  return { server, store, list, gates, deferred, calls: () => calls };
}
const ids = (items: ResultSummary[]) => items.map((row) => row.id);

test('목록 응답 순서(4차) 재현: 202건에서 A·B를 연달아 지우고 A 직후 조회한 목록이 B의 것보다 늦게 오면, 도착 순서대로 보이고 지운 항목을 빼면 199건', async () => {
  const { store, list, gates, deferred } = await ordered_store(202);
  const shown0 = await list();
  const [a_id, b_id] = [shown0[0].id, shown0[1].id];
  const late = deferred();
  gates[1] = late.promise; // A 삭제 뒤 목록(첫 조회)만 늦게
  const deleted = new Set<string>();
  let shown = shown0;
  const arrive = (items: ResultSummary[] | null) => { if (items) shown = items.filter((row) => !deleted.has(row.id)); };
  const pa = delete_and_reload(store, a_id, initial_version(a_id)).then((out) => { deleted.add(a_id); return out; });
  while (!(await list()).every((row) => row.id !== a_id)) await new Promise((resolve) => setTimeout(resolve, 1));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const out_b = await delete_and_reload(store, b_id, initial_version(b_id)); deleted.add(b_id);
  arrive(out_b.status === 'deleted' ? out_b.items : null);
  late.open();
  const out_a = await pa;
  arrive(out_a.status === 'deleted' ? out_a.items : null);
  assert.equal(shown.length, 199, '예전 방식: 늦게 온 A의 목록(B 포함 200건)에서 B를 빼 199건');
  assert.equal((await list()).length, 200, '서버에는 200건');
});

test('목록 응답 순서(4차) 수정: 같은 순서에서 list_sync를 따르면 두 삭제가 끝난 뒤 화면 목록이 서버에 남은 200건과 ID·순서까지 같다', async () => {
  const { store, list, gates, deferred } = await ordered_store(202);
  const sync = list_sync();
  let shown = await list();
  const [a_id, b_id] = [shown[0].id, shown[1].id];
  const deleted = new Set<string>();
  const live = (items: ResultSummary[]) => items.filter((row) => !deleted.has(row.id));
  // 화면(review_history.tsx remove)과 같은 순서: 삭제 시작 때 표를 받고, 끝나면 apply / filter / refresh
  async function finish(ticket: ReturnType<typeof sync.begin_delete>, id: string, out: Awaited<ReturnType<typeof delete_and_reload>>) {
    if (out.status === 'deleted') deleted.add(id);
    let refresh: Promise<void> | undefined;
    const next = sync.end_delete(ticket, () => {
      const seq = sync.begin_read();
      refresh = store.list_results().then(items => { if (sync.accept(seq)) shown = live(items); });
    });
    if (next === 'apply' && out.status === 'deleted' && out.items) { if (sync.accept(out.seq!)) shown = live(out.items); }
    else shown = live(shown);
    await refresh;
    return next;
  }
  const late = deferred();
  gates[1] = late.promise;
  const ta = sync.begin_delete();
  const pa = delete_and_reload(store, a_id, initial_version(a_id), sync.begin_read);
  while (!(await list()).every((row) => row.id !== a_id)) await new Promise((resolve) => setTimeout(resolve, 1));
  await new Promise((resolve) => setTimeout(resolve, 5));
  const tb = sync.begin_delete();
  assert.equal(await finish(tb, b_id, await delete_and_reload(store, b_id, initial_version(b_id), sync.begin_read)), 'filter', 'A가 아직 진행 중 → B는 지운 항목만 뺌');
  late.open();
  assert.equal(await finish(ta, a_id, await pa), 'refresh', '겹친 삭제 중 마지막 → 서버에서 새로 읽음');
  const server_now = await list();
  assert.equal(server_now.length, 200);
  assert.deepEqual(ids(shown), ids(server_now), '화면 = 서버 200건(ID·순서)');
  assert.ok(!ids(shown).includes(a_id) && !ids(shown).includes(b_id));
});

test('202건에서 두 삭제가 겹쳐 첫 건만 삭제되고 마지막 건이 버전 충돌이면 최신 200건을 순서대로 다시 읽는다', async () => {
  const { server, store, list } = await ordered_store(202);
  const sync = list_sync();
  const visible = await list();
  const [a, b] = visible;
  const first = sync.begin_delete();
  const second = sync.begin_delete();
  const removed = await delete_and_reload(store, a.id, initial_version(a.id), sync.begin_read);
  assert.equal(removed.status, 'deleted');
  assert.equal(sync.end_delete(first, () => assert.fail('다른 삭제가 대기 중이다')), 'filter');
  let shown = visible.filter(item => item.id !== a.id);
  assert.equal(shown.length, 199);
  server.tables.regulation_review_results.find(row => row.id === b.id)!.archive_version = crypto.randomUUID();
  const conflict = await delete_and_reload(store, b.id, initial_version(b.id), sync.begin_read);
  assert.equal(conflict.status, 'changed');
  let refresh: Promise<void> | undefined;
  sync.end_delete(second, () => {
    const seq = sync.begin_read();
    refresh = store.list_results().then(items => { if (sync.accept(seq)) shown = items; });
  });
  await refresh;
  assert.equal(shown.length, 200);
  assert.equal(shown[0].id, b.id);
  assert.deepEqual(ids(shown), ids(await list()));
});

test('list_sync: 혼자 진행한 삭제는 apply, 삭제 뒤 조회가 먼저 보이면 삭제 중에 시작한 조회(창을 다시 열어 시작)의 늦은 응답은 버린다', async () => {
  const sync = list_sync();
  const { store, list } = await ordered_store(3);
  const target = (await list())[0].id;
  const ticket = sync.begin_delete();
  const reopened = sync.begin_read(); // 삭제 중 창을 다시 열어 시작한 목록 조회
  const out = await delete_and_reload(store, target, initial_version(target), sync.begin_read);
  assert.equal(sync.end_delete(ticket, () => assert.fail('단독 삭제는 재조회하지 않는다')), 'apply');
  assert.ok(out.status === 'deleted' && out.seq! > reopened, '삭제 뒤 조회가 나중 순번');
  assert.equal(sync.accept(out.status === 'deleted' ? out.seq! : 0), true);
  assert.equal(sync.accept(reopened), false, '다시 열 때 시작한 조회의 늦은 응답은 버림');
  // 반대로 다시 연 조회가 먼저 오면 그것을 보이고, 삭제 뒤 조회가 와서 바꾼다
  const sync2 = list_sync();
  const r = sync2.begin_read(), d = sync2.begin_read();
  assert.equal(sync2.accept(r), true);
  assert.equal(sync2.accept(d), true);
  // 차례로(겹치지 않게) 두 번 지우면 둘 다 apply
  let reads = 0;
  const refresh = () => { reads++; };
  const t1 = sync.begin_delete(); assert.equal(sync.end_delete(t1, refresh), 'apply');
  const t2 = sync.begin_delete(); assert.equal(sync.end_delete(t2, refresh), 'apply');
  // A 시작 → B 시작·끝 → A 끝: B는 filter, A는 refresh. B 시작 → A 끝(먼저 시작) 순서도 마지막만 refresh
  const a = sync.begin_delete(), b = sync.begin_delete();
  assert.equal(sync.end_delete(a, refresh), 'filter');
  assert.equal(reads, 0);
  assert.equal(sync.end_delete(b, refresh), 'refresh');
  assert.equal(reads, 1);
});

