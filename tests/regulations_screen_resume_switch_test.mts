// 규제 화면 2안 보완 회귀 시험 2(2026-12-06): 이어서 검토로 B를 복원한 뒤, 단계 탭·‘다음’을 누르지 않고 드롭다운으로 제품을 바꾸면
// 그 제품에서 보던 단계(②)를 유지한다. ‘재진입 후 첫 복원’과 ‘복원 후 첫 드롭다운 전환’을 한 시험에서 이어서 확인한다.
// 저장은 실제 저장 모듈(storage.ts)이고 DB만 메모리의 가짜 Supabase 클라이언트다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_resume_switch_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, memory_db, virtual_product } from './screen_sim_helpers.mts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import type { StoredDraft } from '../src/features/regulations/review_draft.ts';

const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);
const B = virtual_product('B-002', '시험 짜장 B', [{ name: '생면', animal: null, id: 'b1' }, { name: '춘장 소스', animal: null, id: 'b2' }]);
const N = virtual_product('N-003', '시험 국수 N', [{ name: '건면', animal: null, id: 'n1' }]);
const products = [A, B, N];

test('재진입 후 B 복원(②·질문·답) → 탭을 누르지 않고 A로 바꾸면 A의 ② → 다시 B는 B의 ② → 처음 검토하는 N은 ①', async () => {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  // A는 ③(두 질문에 답하고 체크리스트까지), B는 ②의 육류·유지 질문에 답한 상태로 각각 저장한다.
  const s = new Screen(products);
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
  s.answer('sg_meat_fat_b1', 'no');
  for (const code of ['A-001', 'B-002']) await store.save_draft(code, 'sg', s.draft(code)!);

  // 규제 화면을 떠났다가 돌아온다 → 화면을 새로 만든다(이동 기록 없음). 첫 제품 A는 A의 저장된 ③.
  const drafts: Record<string, StoredDraft[]> = {};
  for (const product of products) drafts[product.code] = await store.load_drafts(product.code);
  const back = new Screen(products, 'sg', drafts);
  assert.equal(back.view().stage, 'result', '첫 화면 A는 저장된 ③');

  // 재진입 후 첫 복원: B를 이어서 연다 → B의 ②·질문·답.
  back.pick('B-002');
  const b1 = back.view();
  console.log(`  재진입 후 B · 단계 ${b1.stage} · 질문 ${b1.question} · 답 ${JSON.stringify(b1.answers)}`);
  assert.equal(b1.stage, 'traits');
  assert.equal(b1.question, 'sg_meat_fat_b1');
  assert.deepEqual(b1.answers, { animal_b1: 'yes', sg_meat_fat_b1: 'no' });

  // 복원 후 첫 드롭다운 전환(단계 탭·‘다음’ 누르지 않음): 이미 검토한 A → A의 ②, 질문·답은 A의 것.
  back.pick('A-001');
  const a = back.view();
  console.log(`  B 복원 → A 전환 · 단계 ${a.stage} · 질문 ${a.question} · 답 ${JSON.stringify(a.answers)}`);
  assert.equal(a.stage, 'traits', 'A의 ②(A의 예전 ③이 아님)');
  assert.equal(a.question, 'animal_a2', 'A에서 마지막으로 본 질문(A의 질문)');
  assert.deepEqual(a.answers, { animal_a1: 'no', animal_a2: 'no' }, 'A의 답');

  // 다시 B → B의 ②·질문·답 유지.
  back.pick('B-002');
  const b2 = back.view();
  assert.deepEqual([b2.stage, b2.question], ['traits', 'sg_meat_fat_b1']);
  assert.deepEqual(b2.answers, { animal_b1: 'yes', sg_meat_fat_b1: 'no' });

  // 처음 검토하는 N → ①.
  back.pick('N-003');
  assert.equal(back.view().stage, 'hs', '처음 검토하는 제품은 ①');
  assert.equal(back.draft('N-003'), null, 'N은 진행 상태가 생기지 않는다');
});
