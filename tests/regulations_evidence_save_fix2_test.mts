// ③ 서류별 증빙 2차 보완(2026-12-07) 회귀 시험: ‘검토 결과 저장’ 두 가지.
//   1. 지금 제품·국가에서 증빙을 올리는 중이면 결과 저장 요청을 보내지 않는다. 파일 올리기·연결 정보 저장이 끝나 지금 증빙에 반영된 뒤 저장한다.
//      ① 최초 첨부, ② 교체(기존 v1 이력 유지). 다른 국가의 업로드는 지금 국가의 저장을 막지 않는다.
//   2. 저장 상태는 국가마다 따로: SG 응답 유실(‘다시 시도’) → FR에서 실제 저장 성공 → SG로 돌아와도 ‘다시 시도’ → SG 최초 요청 ID 재사용.
//      최종 이력 SG 1건·FR 1건. SG 내용을 실제로 바꾸면 새 이력. 응답은 요청을 시작한 국가에만 반영된다.
// 화면(regulation_review.tsx)과 같은 result_save.ts 함수·순서(국가별 ResultSaves, 업로드 목록에서 지금 국가의 ‘올리는 중’ 계산)와 실제 storage.ts.
// 메모리 서버(ready_sim_helpers.mts)로 업로드·결과 저장 응답을 지연·유실시킨다. 실제 팀 DB·Storage·계정 없음, 가상 제품·가상 파일.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_evidence_save_fix2_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { check_evidence_file, current_evidence, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import {
  result_block, result_for, result_state_key, save_of, send_result_save, with_save, type EvidenceLoad, type ResultSaves,
} from '../src/features/regulations/result_save.ts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import type { CountryCode } from '../src/features/regulations/review_draft.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { countries, memory_server, Review } from './ready_sim_helpers.mts';

const product_a = () => virtual_product('test-evidence-a', '시험 증빙 떡 A', [{ name: '떡', animal: '없음', id: 'rice' }, { name: '시험 소스', animal: '없음', id: 'sauce' }]);
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
const pdf = (text: string, name: string) => new File([text], name, { type: 'application/pdf' });
const gate = () => { let open!: () => void; const wait = new Promise<void>((resolve) => { open = resolve; }); return { wait, open }; };
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// 화면 한 제품 검토의 증빙 첨부·결과 저장(regulation_review.tsx와 같은 순서). review는 답·체크.
class Screen {
  evidence_load: EvidenceLoad = 'loading';
  files: EvidenceFile[] = [];
  saves: ResultSaves = {};
  uploads = new Map<string, { country: CountryCode; entry: string; status: 'uploading' | 'failed' }>();
  busy = new Set<CountryCode>();
  review: Review;
  store: ReviewStore;
  constructor(review: Review, store: ReviewStore) { this.review = review; this.store = store; }
  async load_evidence() {
    try { this.files = await this.store.list_evidence(this.review.product.code); this.evidence_load = 'ready'; }
    catch { this.evidence_load = 'failed'; }
  }
  // 첨부·교체(화면의 attach_evidence → send_upload). 성공하면 목록에 더하고 그 업로드를 지운다.
  attach(country: CountryCode, key: string, file: File) {
    const base = build_snapshot(countries[country], this.review.product, {}, {}, undefined, undefined, []);
    const item = base.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any)).find((entry) => entry.key === key)!;
    const checked = check_evidence_file(file);
    assert.ok(checked.ok);
    const slot = `${country}:${item.entry}`;
    this.uploads.set(slot, { country, entry: item.entry, status: 'uploading' });
    return this.store.upload_evidence({ id: crypto.randomUUID(), product_code: this.review.product.code, country, doc_key: item.key, entry: item.entry,
      file, file_name: checked.name, mime_type: checked.type }).then((saved) => {
      this.files = [...this.files, saved];
      this.uploads.delete(slot);
      return saved;
    });
  }
  now(country: CountryCode) {
    const ready = [...this.review.ready_of(country)];
    const evidence = current_evidence(this.files, this.review.product.code, country);
    const input = structuredClone(this.review.input);
    const uploading = [...this.uploads.values()].some((upload) => upload.country === country && upload.status === 'uploading');
    return { ready, evidence, input, uploading, key: result_state_key(this.review.product.code, country, input, ready, evidence) };
  }
  button(country: CountryCode) {
    const { key, uploading } = this.now(country);
    const shown = result_for(save_of(this.saves, country), country, key);
    const block = result_block(true, this.evidence_load, uploading);
    return { block, disabled: !!block || shown?.status === 'saving',
      text: shown?.status === 'saving' ? '저장 중…' : shown?.status === 'failed' ? '다시 시도' : shown?.status === 'saved' ? '다시 저장' : '검토 결과 저장' };
  }
  async click(country: CountryCode) {
    const { ready, evidence, input, uploading, key } = this.now(country);
    if (this.busy.has(country)) return null;
    this.busy.add(country);
    try {
      return await send_result_save({
        store: this.store, evidence_load: this.evidence_load, uploading, save: save_of(this.saves, country), country, key,
        on_state: (next) => { if (next.status !== 'idle') this.saves = with_save(this.saves, next.country, next); },
        build: () => build_snapshot(countries[country], this.review.product, input.answers, input.texts, undefined, undefined, ready, evidence),
      });
    } finally { this.busy.delete(country); }
  }
}

async function ready_screen() {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const screen = new Screen(new Review(product_a(), store, create_draft_saver<any>()), store);
  screen.review.open_result('sg');
  await screen.load_evidence();
  return { server, store, screen, product: screen.review.product };
}
const saved_rows = async (store: ReviewStore, id: string) => rows_of(parse_snapshot((await store.get_result(id))!.snapshot)!);
const count_by_country = (server: ReturnType<typeof memory_server>) => {
  const counts: Record<string, number> = {};
  for (const row of server.tables.regulation_review_results) counts[row.country_code] = (counts[row.country_code] ?? 0) + 1;
  return counts;
};

test('1-①. 최초 첨부: CI 업로드 응답 지연 중 결과 저장 요청 0건(버튼 막힘·이유) → 완료 후 저장하면 이력에 새 CI 파일 ID', async () => {
  const { server, store, screen } = await ready_screen();
  const hold = gate();
  server.faults.upload_gate = hold.wait;
  const uploading = screen.attach('sg', 'ci', pdf('가상 CI v1', 'CI v1.pdf'));
  await tick();
  assert.deepEqual(screen.button('sg'), { block: 'evidence_uploading', disabled: true, text: '검토 결과 저장' });
  assert.equal(await screen.click('sg'), null, '저장 함수도 요청하지 않는다');
  assert.equal(server.log.result_inserts.length, 0, '결과 저장 요청 0건');
  // 다른 국가(FR)는 SG 업로드 때문에 막히지 않는다
  assert.equal(screen.button('fr').disabled, false);
  screen.review.open_result('fr');
  assert.equal((await screen.click('fr'))?.status, 'saved', 'FR 저장은 그대로 된다');
  assert.deepEqual(count_by_country(server), { FR: 1 });
  // 업로드 완료(파일·연결 정보) → 지금 증빙에 반영 → 저장
  hold.open(); server.faults.upload_gate = null;
  const ci = await uploading;
  assert.equal(screen.button('sg').disabled, false);
  const done = await screen.click('sg');
  assert.equal(done?.status, 'saved');
  assert.equal(server.log.result_inserts.length, 2, 'SG 저장 요청은 완료 후 1건');
  assert.deepEqual((await saved_rows(store, (done as any).summary.id)).ci.evidence, { id: ci.id, name: 'CI v1.pdf' });
  assert.deepEqual(count_by_country(server), { FR: 1, SG: 1 });
});

test('1-②. 교체: CI v1 이력 준비 → v2 교체 응답 지연 중 저장 요청 0건 → 완료 후 저장하면 새 이력 v2, 기존 이력은 v1을 연다', async () => {
  const { server, store, screen, product } = await ready_screen();
  const v1 = await screen.attach('sg', 'ci', pdf('가상 CI v1', 'CI v1.pdf'));
  const first = await screen.click('sg');
  assert.equal(first?.status, 'saved');
  const before = server.log.result_inserts.length;
  const hold = gate();
  server.faults.upload_gate = hold.wait;
  const replacing = screen.attach('sg', 'ci', pdf('가상 CI v2', 'CI v2.pdf'));
  await tick();
  assert.equal(screen.button('sg').block, 'evidence_uploading', '‘저장됨’ 상태여도 교체 중에는 막힌다');
  assert.equal(screen.button('sg').disabled, true);
  assert.equal(await screen.click('sg'), null);
  assert.equal(server.log.result_inserts.length, before, '교체 중 결과 저장 요청 0건');
  hold.open(); server.faults.upload_gate = null;
  const v2 = await replacing;
  const second = await screen.click('sg');
  assert.equal(second?.status, 'saved');
  assert.equal(server.log.result_inserts.length, before + 1);
  const old_rows = await saved_rows(store, (first as any).summary.id);
  const new_rows = await saved_rows(store, (second as any).summary.id);
  assert.equal(new_rows.ci.evidence?.id, v2.id, '새 이력은 v2');
  assert.equal(old_rows.ci.evidence?.id, v1.id, '기존 이력은 v1');
  assert.equal(server.read_signed((await store.open_evidence(old_rows.ci.evidence!.id, { product_code: product.code, country: 'sg' }))!), '가상 CI v1');
  assert.equal(server.read_signed((await store.open_evidence(new_rows.ci.evidence!.id, { product_code: product.code, country: 'sg' }))!), '가상 CI v2');
  assert.deepEqual(count_by_country(server), { SG: 2 });
});

test('1-③. 업로드가 실패해 ‘다시 시도’를 기다리는 동안은 올리는 중이 아니므로 저장을 막지 않는다(지금 증빙은 그대로)', async () => {
  const { server, screen } = await ready_screen();
  server.faults.upload = 1;
  await assert.rejects(screen.attach('sg', 'ci', pdf('가상 CI v1', 'CI v1.pdf')));
  // 화면은 실패한 업로드를 failed로 남긴다
  for (const [slot, upload] of screen.uploads) screen.uploads.set(slot, { ...upload, status: 'failed' });
  assert.equal(screen.button('sg').disabled, false);
  assert.equal((await screen.click('sg'))?.status, 'saved');
});

test('2-①~④. SG 응답 유실 → FR에서 실제 저장 성공 → SG로 돌아와도 ‘다시 시도’ → SG 최초 요청 ID 재사용, 이력 SG 1건·FR 1건', async () => {
  const { server, screen } = await ready_screen();
  // ① SG: DB에는 저장, 응답만 유실
  screen.review.check('sg', 'pl', true);
  server.faults.results_lost = 1;
  const lost = await screen.click('sg');
  assert.equal(lost?.status, 'failed');
  assert.equal(screen.button('sg').text, '다시 시도');
  const sg_first_id = server.log.result_inserts[0];
  assert.deepEqual(count_by_country(server), { SG: 1 });
  // ② FR로 전환해 실제로 저장 → 성공
  screen.review.open_result('fr');
  assert.equal(screen.button('fr').text, '검토 결과 저장');
  const fr = await screen.click('fr');
  assert.equal(fr?.status, 'saved');
  assert.equal(screen.button('fr').text, '다시 저장');
  // ③ SG로 돌아오면 여전히 ‘다시 시도’
  screen.review.open_result('sg');
  assert.equal(screen.button('sg').text, '다시 시도');
  // ④ 다시 누르면 SG 최초 요청 ID 재사용, 최종 이력 SG 1건·FR 1건
  const again = await screen.click('sg');
  assert.equal(again?.status, 'saved');
  assert.equal(server.log.result_inserts.length, 3, '실제 저장 요청 3번(SG 최초·FR·SG 다시 시도)');
  assert.equal(server.log.result_inserts[2], sg_first_id, 'SG 최초 요청 ID 재사용');
  assert.notEqual(server.log.result_inserts[1], sg_first_id, 'FR은 다른 요청 ID');
  assert.deepEqual(count_by_country(server), { SG: 1, FR: 1 });
  assert.equal(screen.button('fr').text, '다시 저장', 'FR 상태도 그대로');
  // SG 내용을 실제로 바꾸면(체크 해제) 새 저장 → 새 이력
  screen.review.check('sg', 'pl', false);
  assert.equal(screen.button('sg').text, '검토 결과 저장');
  assert.equal((await screen.click('sg'))?.status, 'saved');
  assert.notEqual(server.log.result_inserts[3], sg_first_id);
  assert.deepEqual(count_by_country(server), { SG: 2, FR: 1 });
});

test('2-⑤. SG 저장 응답이 FR 화면에서 도착하면 SG 상태에만 반영되고, FR 저장은 SG가 보내는 중이어도 막히지 않는다', async () => {
  const { server, screen } = await ready_screen();
  const hold = gate();
  server.faults.result_gate = hold.wait;
  const sg = screen.click('sg');
  await tick();
  assert.equal(screen.button('sg').text, '저장 중…');
  screen.review.open_result('fr');
  assert.equal(screen.button('fr').text, '검토 결과 저장', 'FR에는 SG 저장 중이 보이지 않는다');
  server.faults.result_gate = null;
  // SG가 응답을 기다리는 동안 FR 저장 → 성공, SG는 여전히 저장 중
  assert.equal((await screen.click('fr'))?.status, 'saved');
  assert.equal(save_of(screen.saves, 'sg').status, 'saving');
  // SG 응답 도착 → SG 상태에만 반영, FR 상태는 그대로
  hold.open();
  assert.equal((await sg)?.status, 'saved');
  assert.equal(save_of(screen.saves, 'sg').status, 'saved');
  assert.equal(save_of(screen.saves, 'fr').status, 'saved');
  assert.notEqual((save_of(screen.saves, 'sg') as any).summary.id, (save_of(screen.saves, 'fr') as any).summary.id);
  assert.equal(screen.button('fr').text, '다시 저장');
  assert.deepEqual(count_by_country(server), { SG: 1, FR: 1 });
});
