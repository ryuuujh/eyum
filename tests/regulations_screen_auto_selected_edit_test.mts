// 규제 화면 2안 2차 보완 회귀 시험(2026-12-06): 화면을 열 때 자동 선택된 제품(목록 첫 제품 B)의 ②에서 답을 실제로 바꾼 뒤
// 드롭다운으로 A를 고르면, 이미 B에서 작업 중이므로 A의 ②(A가 보던 질문·A의 답)를 연다. 목록·초안 로딩만으로는 작업이 아니다.
// 저장은 실제 저장 모듈(storage.ts)이고 DB만 메모리의 가짜 Supabase 클라이언트다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_auto_selected_edit_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, memory_db, virtual_product } from './screen_sim_helpers.mts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import type { StoredDraft } from '../src/features/regulations/review_draft.ts';

const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);
const B = virtual_product('B-002', '시험 짜장 B', [{ name: '생면', animal: null, id: 'b1' }, { name: '춘장 소스', animal: null, id: 'b2' }]);

// A는 ③, B는 ②의 육류·유지 질문에 ‘모름’으로 답한 상태로 저장한다.
async function seed() {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const s = new Screen([A, B]);
  s.hs_next();
  s.answer('animal_a1', 'no');
  s.next();
  s.answer('animal_a2', 'no');
  s.next();
  assert.equal(s.view().stage, 'result');
  s.pick('B-002');
  s.hs_next();
  s.answer('animal_b1', 'yes');
  s.next();
  s.answer('sg_meat_fat_b1', 'unknown');
  for (const code of ['A-001', 'B-002']) await store.save_draft(code, 'sg', s.draft(code)!);
  return store;
}
async function reopen(store: ReturnType<typeof supabase_review_store>, order: ReturnType<typeof virtual_product>[]) {
  const drafts: Record<string, StoredDraft[]> = {};
  for (const product of order) drafts[product.code] = await store.load_drafts(product.code);
  return new Screen(order, 'sg', drafts);
}

test('목록 [B, A]: 자동 선택된 B의 ②에서 답을 ‘모름 → 아니오’로 바꾼 뒤 A로 바꾸면 A의 ②, 답은 각 제품에 그대로', async () => {
  const store = await seed();
  const s = await reopen(store, [B, A]);
  // 규제 탭을 새로 열면 첫 제품 B가 자동 선택되고, B의 ②·질문·답이 복원된다(드롭다운·단계 버튼을 누르지 않음).
  const auto = s.view();
  console.log(`  자동 복원 B · 단계 ${auto.stage} · 질문 ${auto.question} · 답 ${JSON.stringify(auto.answers)}`);
  assert.deepEqual([auto.product, auto.stage, auto.question], ['B-002', 'traits', 'sg_meat_fat_b1']);
  assert.equal(auto.answers.sg_meat_fat_b1, 'unknown');
  // B의 답을 실제로 바꾼다(모름 → 아니오).
  s.answer('sg_meat_fat_b1', 'no');
  const edited = s.view();
  console.log(`  답 수정 B · 단계 ${edited.stage} · 질문 ${edited.question} · 답 ${JSON.stringify(edited.answers)}`);
  // 드롭다운으로 A를 고른다 → A의 ②.
  s.pick('A-001');
  const a = s.view();
  console.log(`  A 전환 · 단계 ${a.stage} · 질문 ${a.question} · 답 ${JSON.stringify(a.answers)}`);
  assert.equal(a.stage, 'traits', 'A의 ②(A의 예전 ③이 아님)');
  assert.equal(a.question, 'animal_a2', 'A가 보던 질문');
  assert.deepEqual(a.answers, { animal_a1: 'no', animal_a2: 'no' }, 'A의 답(B에서 바꾼 답이 섞이지 않음)');
  // 다시 B → B의 ②·질문·바꾼 답.
  s.pick('B-002');
  const b = s.view();
  console.log(`  다시 B · 단계 ${b.stage} · 질문 ${b.question} · 답 ${JSON.stringify(b.answers)}`);
  assert.deepEqual([b.stage, b.question], ['traits', 'sg_meat_fat_b1']);
  assert.deepEqual(b.answers, { animal_b1: 'yes', sg_meat_fat_b1: 'no' }, 'B에서 바꾼 답은 B에만');
});

test('대조(목록 [A, B]): 자동 선택된 A에는 아무 작업도 하지 않고 B를 처음 고르면 B가 저장해 둔 ②에서 이어서 검토한다', async () => {
  const store = await seed();
  const s = await reopen(store, [A, B]);
  assert.deepEqual([s.view().product, s.view().stage], ['A-001', 'result'], '자동 선택 A는 저장된 ③(로딩만으로는 작업이 아님)');
  s.pick('B-002');
  const b = s.view();
  assert.deepEqual([b.stage, b.question], ['traits', 'sg_meat_fat_b1'], 'B는 저장된 ②·질문');
  assert.equal(b.answers.sg_meat_fat_b1, 'unknown', '저장된 답');
});
