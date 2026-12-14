// ③ 서류별 증빙 보완(2026-12-07) 회귀 시험: ‘검토 결과 저장’ 두 가지.
//   1. 증빙 목록을 불러오는 중이거나 조회에 실패했으면 결과 저장 요청을 보내지 않는다(이미 첨부한 CI가 빠진 이력 방지). 조회 성공 뒤에는 기존 CI 파일 ID가 이력에 남는다.
//   2. DB에는 저장됐지만 응답만 잃은 저장: SG → FR → SG로 돌아와 ‘다시 시도’를 누르면 같은 요청 ID로 보내 이력은 1건이다.
//      반대로 CI 증빙을 실제로 교체한 뒤 저장하면 새 이력이 생기고, 이전 이력은 이전 파일을 연다.
// 화면(regulation_review.tsx)이 부르는 result_save.ts 함수(result_block·result_state_key·result_for·send_result_save)와 실제 storage.ts를 거친다.
// 화면처럼 렌더마다 지금 증빙 Map·체크 배열을 새로 만든다(참조값이 아닌 내용으로 비교하는지 확인). 메모리 서버, 가상 제품·가상 파일만 사용.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_evidence_save_fix_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ready_items } from '../src/features/regulations/ready_checks.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store, type ReviewStore } from '../src/features/regulations/storage.ts';
import { check_evidence_file, current_evidence, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import { result_block, result_for, result_state_key, send_result_save, type EvidenceLoad, type ResultSave } from '../src/features/regulations/result_save.ts';
import { ChecklistView } from '../src/features/regulations/checklist_result.tsx';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import type { CountryCode } from '../src/features/regulations/review_draft.ts';
import type { ReviewProduct } from '../src/features/regulations/screening.ts';
import { virtual_product } from './screen_sim_helpers.mts';
import { countries, memory_server, Review } from './ready_sim_helpers.mts';

const product_a = () => virtual_product('test-evidence-a', '시험 증빙 떡 A', [{ name: '떡', animal: '없음', id: 'rice' }, { name: '시험 소스', animal: '없음', id: 'sauce' }]);
const rows_of = (snapshot: ReviewSnapshot) => Object.fromEntries(snapshot.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
const pdf = (text: string, name: string) => new File([text], name, { type: 'application/pdf' });
async function attach(store: ReviewStore, product: ReviewProduct, country: CountryCode, key: string, file: File) {
  const base = build_snapshot(countries[country], product, {}, {}, undefined, undefined, []);
  const item = base.groups.flatMap((group) => group.rows).flatMap((row) => ready_items(row as any)).find((entry) => entry.key === key)!;
  const checked = check_evidence_file(file);
  assert.ok(checked.ok);
  return store.upload_evidence({ id: crypto.randomUUID(), product_code: product.code, country, doc_key: item.key, entry: item.entry, file, file_name: checked.name, mime_type: checked.type });
}

// 화면 한 제품 검토의 증빙 목록·결과 저장 부분(regulation_review.tsx와 같은 순서). review는 답·체크(ready_sim_helpers Review).
class Screen {
  evidence_load: EvidenceLoad = 'loading';
  files: EvidenceFile[] = [];
  save: ResultSave = { status: 'idle' };
  review: Review;
  store: ReviewStore;
  constructor(review: Review, store: ReviewStore) { this.review = review; this.store = store; }
  // 증빙 목록 effect(불러오는 중 → 성공·실패)
  async load_evidence() {
    this.evidence_load = 'loading';
    try { this.files = await this.store.list_evidence(this.review.product.code); this.evidence_load = 'ready'; }
    catch { this.evidence_load = 'failed'; }
  }
  // 렌더마다 새로 만드는 값(새 Map·새 배열·새 입력 객체): 화면이 국가를 오가며 다시 계산하는 것과 같다.
  now(country: CountryCode) {
    const ready = [...this.review.ready_of(country)];
    const evidence = current_evidence(this.files, this.review.product.code, country);
    const input = structuredClone(this.review.input);
    return { ready, evidence, input, key: result_state_key(this.review.product.code, country, input, ready, evidence) };
  }
  // 저장 버튼의 모습(화면의 result_now·disabled·글자)
  button(country: CountryCode) {
    const { key } = this.now(country);
    const shown = result_for(this.save, country, key);
    const block = result_block(true, this.evidence_load);
    return { disabled: !!block || shown?.status === 'saving', text: shown?.status === 'saving' ? '저장 중…' : shown?.status === 'failed' ? '다시 시도' : shown?.status === 'saved' ? '다시 저장' : '검토 결과 저장' };
  }
  // 저장 버튼 클릭
  async click(country: CountryCode) {
    const { ready, evidence, input, key } = this.now(country);
    return send_result_save({
      store: this.store, evidence_load: this.evidence_load, save: this.save, country, key, on_state: (next) => { this.save = next; },
      build: () => build_snapshot(countries[country], this.review.product, input.answers, input.texts, undefined, undefined, ready, evidence),
    });
  }
}

async function with_ci() {
  const server = memory_server();
  const first = supabase_review_store(server.client_for('user-a'), 'user-a');
  const product = product_a();
  const ci = await attach(first, product, 'sg', 'ci', pdf('가상 CI v1', 'CI v1.pdf'));
  // 재접속: 새 저장소·새 화면
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const screen = new Screen(new Review(product, store, create_draft_saver<any>()), store);
  screen.review.open_result('sg');
  return { server, store, product, ci, screen };
}
const saved_rows = async (store: ReviewStore, id: string) => rows_of(parse_snapshot((await store.get_result(id))!.snapshot)!);

test('1-가. 기존 CI 파일이 있는데 목록 응답이 늦는 동안 저장을 누르면 결과 저장 요청 0건. 조회 성공 뒤 저장하면 이력에 기존 CI 파일 ID', async () => {
  const { server, store, ci, screen } = await with_ci();
  let release!: () => void;
  server.faults.list_gate = new Promise<void>((resolve) => { release = resolve; });
  const loading = screen.load_evidence();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(screen.evidence_load, 'loading');
  assert.equal(screen.button('sg').disabled, true, '불러오는 중에는 저장 버튼이 막힌다');
  assert.equal(await screen.click('sg'), null, '눌러도 저장하지 않는다');
  assert.equal(server.log.result_inserts.length, 0, '결과 저장 요청 0건');
  assert.equal(server.tables.regulation_review_results.length, 0);
  // 응답이 온 뒤
  release(); server.faults.list_gate = null;
  await loading;
  assert.equal(screen.evidence_load, 'ready');
  assert.equal(screen.button('sg').disabled, false);
  const done = await screen.click('sg');
  assert.equal(done?.status, 'saved');
  assert.equal(server.log.result_inserts.length, 1);
  assert.deepEqual((await saved_rows(store, (done as any).summary.id)).ci.evidence, { id: ci.id, name: 'CI v1.pdf' });
});

test('1-나. 목록 조회가 실패하면 저장 요청 0건, ③에 ‘증빙 목록 다시 불러오기’. 다시 불러온 뒤 저장하면 기존 CI 파일 ID', async () => {
  const { server, store, product, ci, screen } = await with_ci();
  server.faults.evidence_list = 1;
  await screen.load_evidence();
  assert.equal(screen.evidence_load, 'failed');
  assert.equal(screen.button('sg').disabled, true);
  assert.equal(await screen.click('sg'), null);
  assert.equal(server.log.result_inserts.length, 0, '결과 저장 요청 0건');
  // 화면: 실패 안내와 다시 불러오기 버튼(첨부 칸은 없음)
  const html = renderToStaticMarkup(createElement(ChecklistView, {
    snapshot: build_snapshot(countries.sg, product, {}, {}, undefined, undefined, []), filter: '전체', set_filter: () => {}, set_ready: () => {},
    evidence: { current: new Map(), open: () => {}, notice: '증빙 목록을 불러오지 못해 지금은 첨부하거나 결과를 저장할 수 없어요.', reload: () => {} },
  }));
  assert.match(html, /data-evidence-reload[^>]*>증빙 목록 다시 불러오기</);
  assert.doesNotMatch(html, /type="file"/);
  // 다시 불러오기 → 성공 → 저장
  await screen.load_evidence();
  assert.equal(screen.evidence_load, 'ready');
  const done = await screen.click('sg');
  assert.equal(server.log.result_inserts.length, 1);
  assert.deepEqual((await saved_rows(store, (done as any).summary.id)).ci.evidence, { id: ci.id, name: 'CI v1.pdf' });
});

test('1-다. 조회에 성공했고 첨부 파일이 0개면 지금처럼 결과를 저장한다', async () => {
  const server = memory_server();
  const store = supabase_review_store(server.client_for('user-a'), 'user-a');
  const screen = new Screen(new Review(product_a(), store, create_draft_saver<any>()), store);
  screen.review.open_result('sg');
  await screen.load_evidence();
  assert.deepEqual([screen.evidence_load, screen.files.length], ['ready', 0]);
  const done = await screen.click('sg');
  assert.equal(done?.status, 'saved');
  assert.equal(server.tables.regulation_review_results.length, 1);
  assert.equal((await saved_rows(store, (done as any).summary.id)).ci.evidence, undefined);
});

test('2-가. DB 저장 성공 → 응답만 유실 → SG → FR → SG → 다시 시도: 두 요청 ID가 같고 최종 이력 1건', async () => {
  const { server, screen } = await with_ci();
  await screen.load_evidence();
  screen.review.check('sg', 'pl', true);
  server.faults.results_lost = 1;
  const lost = await screen.click('sg');
  assert.equal(lost?.status, 'failed', '응답을 못 받아 실패로 보인다');
  assert.equal(server.tables.regulation_review_results.length, 1, 'DB에는 이미 저장됨');
  assert.equal(screen.button('sg').text, '다시 시도');
  // 프랑스로 갔다가(프랑스 ③) 돌아온다. 화면은 지금 증빙 Map·체크 배열을 새로 만든다.
  screen.review.open_result('fr');
  assert.equal(screen.button('fr').text, '검토 결과 저장', '프랑스에는 싱가포르 저장 상태가 보이지 않는다');
  screen.review.open_result('sg');
  assert.equal(screen.button('sg').text, '다시 시도', '돌아오면 그대로 다시 시도');
  const again = await screen.click('sg');
  assert.equal(again?.status, 'saved');
  assert.equal(server.log.result_inserts.length, 2);
  assert.equal(server.log.result_inserts[0], server.log.result_inserts[1], '두 요청의 ID가 같다');
  assert.equal(server.tables.regulation_review_results.length, 1, '최종 이력 1건');
  // 같은 내용으로 ‘다시 저장’은 사용자가 고른 새 저장(새 요청 ID)
  assert.equal(screen.button('sg').text, '다시 저장');
});

test('2-나. 저장 뒤 CI 증빙을 실제로 교체하면 새 저장은 새 이력이고, 이전 이력은 이전 파일을 연다', async () => {
  const { server, store, product, ci, screen } = await with_ci();
  await screen.load_evidence();
  const first = await screen.click('sg');
  assert.equal(first?.status, 'saved');
  assert.equal(screen.button('sg').text, '다시 저장');
  // 교체(화면의 send_upload 성공 → 목록에 더함)
  const v2 = await attach(store, product, 'sg', 'ci', pdf('가상 CI v2', 'CI v2.pdf'));
  screen.files = [...screen.files, v2];
  assert.equal(screen.button('sg').text, '검토 결과 저장', '증빙이 바뀌면 ‘저장됨’이 풀린다');
  // 교체 뒤 저장은 교체 전 요청 ID를 쓰지 않는다
  const second = await screen.click('sg');
  assert.equal(second?.status, 'saved');
  assert.equal(server.tables.regulation_review_results.length, 2, '새 이력');
  assert.notEqual(server.log.result_inserts[0], server.log.result_inserts[1]);
  const old_rows = await saved_rows(store, (first as any).summary.id);
  const new_rows = await saved_rows(store, (second as any).summary.id);
  assert.equal(old_rows.ci.evidence?.id, ci.id);
  assert.equal(new_rows.ci.evidence?.id, v2.id);
  assert.equal(server.read_signed((await store.open_evidence(old_rows.ci.evidence!.id, { product_code: product.code, country: 'sg' }))!), '가상 CI v1');
  assert.equal(server.read_signed((await store.open_evidence(new_rows.ci.evidence!.id, { product_code: product.code, country: 'sg' }))!), '가상 CI v2');
});

test('2-다. 내용 열쇠: 참조가 달라도 내용이 같으면 같고, 답·체크·증빙 파일 ID·국가가 다르면 다르다. 다른 국가 질문의 답은 영향을 주지 않는다', () => {
  const evidence = new Map([['ci', { id: 'f1', name: 'CI.pdf' }], ['pl', { id: 'f2', name: 'PL.pdf' }]]);
  const input = { answers: { q_animal_rice: 'no', sg_q1: 'yes' }, texts: {} } as any;
  const base = result_state_key('p', 'sg', input, ['pl', 'ci'], evidence);
  assert.equal(result_state_key('p', 'sg', structuredClone(input), ['ci', 'pl'], new Map([...evidence].reverse())), base, '순서·참조 무관');
  assert.equal(result_state_key('p', 'sg', { ...input, answers: { ...input.answers, fr_q1: 'yes' } }, ['ci', 'pl'], evidence), base, '프랑스 질문 답은 무관');
  assert.equal(result_state_key('p', 'sg', input, ['ci', 'pl'], new Map([['ci', { id: 'f1', name: '이름만 바뀜.pdf' }], ['pl', { id: 'f2', name: 'PL.pdf' }]])), base, '파일 ID가 같으면 같은 증빙');
  assert.notEqual(result_state_key('p', 'sg', input, ['ci'], evidence), base, '체크');
  assert.notEqual(result_state_key('p', 'sg', input, ['ci', 'pl'], new Map([['ci', { id: 'f3', name: 'CI.pdf' }], ['pl', { id: 'f2', name: 'PL.pdf' }]])), base, '증빙 교체');
  assert.notEqual(result_state_key('p', 'sg', { ...input, answers: { ...input.answers, sg_q1: 'no' } }, ['ci', 'pl'], evidence), base, '싱가포르 답');
  assert.notEqual(result_state_key('p', 'sg', { ...input, answers: { ...input.answers, q_animal_rice: 'yes' } }, ['ci', 'pl'], evidence), base, '공통 답');
  assert.notEqual(result_state_key('p', 'fr', input, ['ci', 'pl'], evidence), base, '국가');
  assert.notEqual(result_state_key('q', 'sg', input, ['ci', 'pl'], evidence), base, '제품');
});
