// 규제 화면 2안 보완 회귀 시험 1(2026-12-06): 싱가포르에서 시작한 제품 전환이 늦게 도착한 초안 위에서 프랑스 초안을 바꾸지 않는다.
//   - 진행 초안은 실제 저장 모듈(storage.ts)과 자동 저장 대기열(draft_saver.ts)로 읽고 쓰며, DB만 메모리의 가짜 Supabase 클라이언트다.
//   - 가장 중요한 단언: 국가 전환부터 지연 응답 처리·자동 저장 대기열 처리가 끝날 때까지 DB 쓰기 경계에서 ‘제품 B + 국가 FR’ 쓰기 호출이 0건.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_country_race_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { LiveScreen, Screen, memory_db, virtual_product } from './screen_sim_helpers.mts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import type { DraftPayload } from '../src/features/regulations/review_draft.ts';

const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);
const B = virtual_product('B-002', '시험 짜장 B', [{ name: '생면', animal: null, id: 'b1' }, { name: '춘장 소스', animal: null, id: 'b2' }]);
const products = [A, B];

// 시험용 초기 데이터: A는 싱가포르 ③, B는 싱가포르 ②(육류·유지 질문)와 프랑스 ②에 각각 저장된 초안.
async function seed() {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const s = new Screen(products);
  s.tab('result');
  s.pick('B-002');
  s.tab('hs');
  s.hs_next();
  s.answer('animal_b1', 'yes');
  s.next();
  s.answer('sg_meat_fat_b1', 'no');
  await store.save_draft('A-001', 'sg', s.draft('A-001')!);
  await store.save_draft('B-002', 'sg', s.draft('B-002')!);
  s.set_country('fr');
  s.tab('traits');
  // 프랑스 전용 질문(fr_…)에 답한다(구성품 원료 답은 국가 공통이라 건드리지 않는다).
  const fr_question = s.view().unanswered.find((id) => id.startsWith('fr_'))!;
  s.go_target(`q_${fr_question}`);
  s.answer(fr_question, 'no');
  await store.save_draft('B-002', 'fr', s.draft('B-002')!);
  const seeded = { sg_question: 'sg_meat_fat_b1', fr_question, fr_answers: s.view().answers };
  assert.equal(s.draft('B-002')!.flow.view, 'traits');
  return { db, store, seeded };
}

async function race(stay_in_sg: boolean, round_trip = false) {
  const { db, store, seeded } = await seed();
  const saver = create_draft_saver<DraftPayload>();
  saver.start();
  // 규제 화면을 연다. B의 초안 조회 응답은 보류한다(A는 바로 불러온다).
  db.hold_reads('B-002');
  const live = new LiveScreen(products, 'sg', store, saver);
  await live.loads[0];
  // A의 싱가포르 ③ 체크리스트를 연다(이 화면에서 단계를 옮김 → 이후 전환은 지금 단계 ③ 기준).
  live.tab('result');
  assert.equal(live.view().stage, 'result');
  await saver.settle('');
  // 드롭다운에서 B를 고른다(B의 초안은 아직 불러오는 중 → 명령 보관).
  live.pick('B-002');
  assert.equal(live.view().loaded, false, 'B 초안 응답 보류 중');
  // 여기부터 호출 기록을 센다: 국가 전환 → 보류한 응답 → 자동 저장 대기열 처리 끝까지.
  db.clear_writes();
  if (!stay_in_sg) live.set_country('fr');
  if (round_trip) live.set_country('sg');
  db.release_reads();
  await Promise.all(live.loads);
  await saver.settle('');
  await new Promise((resolve) => setTimeout(resolve, 10));
  await saver.settle('');
  saver.dispose();
  return { db, live, seeded, writes: [...db.writes] };
}

test('B 초안 응답 전에 프랑스로 바꾸면 싱가포르의 ‘③으로 이동’ 명령은 버리고, B 프랑스 초안 저장 요청은 0건이다', async () => {
  const { db, live, seeded, writes } = await race(false);
  const fr_writes = db.count('B-002', 'FR');
  console.log(`  B+FR 저장 요청 ${fr_writes}건 · 전체 쓰기 ${JSON.stringify(writes)}`);
  assert.equal(fr_writes, 0, `제품 B + 국가 FR 저장 요청은 0건이어야 한다(실제 ${fr_writes}건: ${JSON.stringify(writes)})`);
  const b = live.view('B-002');
  console.log(`  B 프랑스 화면 · 단계 ${b.stage} · 질문 ${b.question}`);
  assert.equal(b.country, 'fr');
  assert.equal(b.stage, 'traits', 'B의 프랑스는 저장된 ② 복원');
  assert.equal(b.question, seeded.fr_question, '저장된 프랑스 질문');
  assert.deepEqual(b.answers, seeded.fr_answers, '저장된 답');
  // DB 값도 그대로(②).
  const row = db.rows.find((item) => item.product_code === 'B-002' && item.country_code === 'FR');
  assert.equal(row.draft.flow.view, 'traits');
  assert.equal(db.count('B-002', 'SG'), 0, '싱가포르 초안도 건드리지 않는다(명령을 버림)');
});

test('대조: 국가를 바꾸지 않고 싱가포르에 머물면, 검토한 B는 늦게 도착한 초안 위에서 ③으로 열린다', async () => {
  const { db, live, writes } = await race(true);
  console.log(`  대조 국가별 저장 요청 · B+SG ${db.count('B-002', 'SG')}건 · B+FR ${db.count('B-002', 'FR')}건`);
  const b = live.view('B-002');
  console.log(`  B 싱가포르 화면 · 단계 ${b.stage} · 쓰기 ${JSON.stringify(writes)}`);
  assert.equal(b.country, 'sg');
  assert.equal(b.stage, 'result', 'A ③에서 B로 → B ③');
  assert.deepEqual([b.answers.animal_b1, b.answers.sg_meat_fat_b1], ['yes', 'no'], 'B의 싱가포르 답 그대로');
  assert.equal(db.count('B-002', 'FR'), 0, '프랑스 초안은 건드리지 않는다');
  assert.equal(db.count('B-002', 'SG'), 1, '싱가포르 초안은 ③ 단계로 한 번 저장');
});

test('B 초안 응답 전에 다시 A로 돌아가면 B로의 전환 명령은 B에 적용되지 않는다', async () => {
  const { db, store } = await seed();
  const saver = create_draft_saver<DraftPayload>();
  saver.start();
  db.hold_reads('B-002');
  const live = new LiveScreen(products, 'sg', store, saver);
  await live.loads[0];
  live.tab('result');
  await saver.settle('');
  live.pick('B-002');
  live.pick('A-001');
  db.clear_writes();
  db.release_reads();
  await Promise.all(live.loads);
  await saver.settle('');
  saver.dispose();
  assert.equal(live.view('B-002').stage, 'traits', 'B는 저장된 ② 그대로');
  assert.equal(db.count('B-002', 'SG') + db.count('B-002', 'FR'), 0, 'B 초안 저장 요청 0건');
});

test('2차 보완: B 초안 응답 전에 싱가포르 → 프랑스 → 싱가포르로 왕복하면 처음의 ‘③으로 이동’ 명령은 만료되고, B 양국 초안 저장 요청은 각각 0건이다', async () => {
  const { db, live, seeded, writes } = await race(false, true);
  const sg = db.count('B-002', 'SG');
  const fr = db.count('B-002', 'FR');
  console.log(`  왕복 국가별 저장 요청 · B+SG ${sg}건 · B+FR ${fr}건 · 전체 쓰기 ${JSON.stringify(writes)}`);
  assert.equal(sg, 0, `B+싱가포르 저장 요청 0건(실제 ${sg}건: ${JSON.stringify(writes)})`);
  assert.equal(fr, 0, `B+프랑스 저장 요청 0건(실제 ${fr}건)`);
  // 돌아온 싱가포르 화면: B의 저장된 ②·질문·답.
  const b = live.view('B-002');
  console.log(`  돌아온 싱가포르 B · 단계 ${b.stage} · 질문 ${b.question}`);
  assert.equal(b.country, 'sg');
  assert.equal(b.stage, 'traits', 'B 싱가포르 ② 복원(③ 아님)');
  assert.equal(b.question, seeded.sg_question);
  assert.deepEqual([b.answers.animal_b1, b.answers.sg_meat_fat_b1], ['yes', 'no']);
  // 두 초안의 기존 단계·질문·답(DB 값 그대로).
  const row = (country: string) => db.rows.find((item) => item.product_code === 'B-002' && item.country_code === country);
  assert.equal(row('SG').draft.flow.view, 'traits');
  assert.deepEqual(row('SG').draft.flow.current, { q: 'sg_meat_fat', part: 'id:b1' });
  assert.equal(row('FR').draft.flow.view, 'traits');
  assert.equal(row('FR').draft.flow.current.q, seeded.fr_question.replace(/_b1$/, ''));
  live.set_country('fr');
  const back_fr = live.view('B-002');
  assert.deepEqual([back_fr.stage, back_fr.question], ['traits', seeded.fr_question], 'B 프랑스 ②·질문 그대로');
  assert.equal(back_fr.answers[seeded.fr_question], 'no');
});
