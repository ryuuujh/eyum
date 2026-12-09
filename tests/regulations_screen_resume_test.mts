// 규제 화면 2안 회귀 시험 3: 이어서 검토. B의 ②에서 특정 질문까지 답하고 자동 임시 저장한 뒤 규제 탭을 떠났다가 돌아오거나 새로고침하면
// B의 ②·질문·답을 복원한다. 화면 안 제품 전환(regulations_screen_switch_test.mts)과 별도 시험이다.
// 저장은 실제 저장 모듈(storage.ts)과 자동 저장 대기열(draft_saver.ts)을 거치고, DB만 메모리의 가짜 Supabase 클라이언트로 바꾼다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_resume_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, virtual_product } from './screen_sim_helpers.mts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { enter_product } from '../src/features/regulations/review_nav.ts';
import { restore_drafts, type DraftPayload, type StoredDraft } from '../src/features/regulations/review_draft.ts';

const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);
const B = virtual_product('B-002', '시험 짜장 B', [{ name: '생면', animal: null, id: 'b1' }, { name: '춘장 소스', animal: null, id: 'b2' }]);
const products = [A, B];

// 메모리 DB: regulation_review_drafts(owner × product × country 한 행). 쓰기 응답은 release()를 부를 때까지 붙잡아 둘 수 있다.
function memory_db(user = 'user-a') {
  const rows: any[] = [];
  let hold = false;
  const held: (() => void)[] = [];
  let clock = 0;
  const query = (table: string) => {
    const q: any = { filters: [] as [string, unknown][], op: 'select' };
    const run = async () => {
      if (table !== 'regulation_review_drafts') throw new Error(`unused table ${table}`);
      if (q.op === 'upsert') {
        if (hold) await new Promise<void>((resolve) => held.push(resolve));
        const updated_at = `2026-12-06T10:00:${String(++clock).padStart(2, '0')}Z`;
        const at = rows.findIndex((row) => row.owner_id === q.payload.owner_id && row.product_code === q.payload.product_code && row.country_code === q.payload.country_code);
        const row = { ...q.payload, updated_at };
        if (at >= 0) rows[at] = row; else rows.push(row);
        return { data: { updated_at }, error: null };
      }
      return { data: rows.filter((row) => row.owner_id === user && q.filters.every(([key, value]: any) => row[key] === value)), error: null };
    };
    Object.assign(q, {
      select: () => q, eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; },
      upsert: (payload: any) => { q.op = 'upsert'; q.payload = payload; return q; },
      single: run, then: (resolve: any, reject: any) => run().then(resolve, reject),
    });
    return q;
  };
  const client: any = { auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: 't' } } }) }, from: query };
  return { rows, client, hold: (on: boolean) => { hold = on; }, release: () => { while (held.length) held.shift()!(); } };
}

// 화면을 새로 연다(규제 탭에 돌아옴·새로고침·재로그인): 제품마다 계정의 진행 초안을 불러온 뒤 첫 제품을 연다.
async function open_screen(store: ReturnType<typeof supabase_review_store>) {
  const drafts: Record<string, StoredDraft[]> = {};
  for (const product of products) drafts[product.code] = await store.load_drafts(product.code);
  return new Screen(products, 'sg', drafts);
}
// 화면의 자동 임시 저장(persist): 진행 상태가 있는 제품·국가의 초안을 대기열에 넣는다.
function autosave(s: Screen, store: ReturnType<typeof supabase_review_store>, saver: ReturnType<typeof create_draft_saver<DraftPayload>>) {
  for (const product of products) {
    const draft = s.draft(product.code);
    if (draft) saver.schedule(`${product.code}:sg`, (payload) => store.save_draft(product.code, 'sg', payload), draft, 'choice');
  }
}

test('B의 ②에서 특정 질문까지 답하고 자동 저장 → 규제 탭을 떠났다 돌아와 B를 열면 B의 ②·질문·답이 복원된다', async () => {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const saver = create_draft_saver<DraftPayload>();
  saver.start();
  const s = new Screen(products);
  // A는 ③까지 보고, B는 ②에서 두 번째 질문(육류·유지)에 답한다.
  s.hs_next();
  s.answer('animal_a1', 'no');
  s.next();
  s.answer('animal_a2', 'no');
  s.next();
  s.pick('B-002');
  s.hs_next();
  s.answer('animal_b1', 'yes');
  s.next();
  s.answer('sg_meat_fat_b1', 'no');
  assert.deepEqual([s.view().stage, s.view().question], ['traits', 'sg_meat_fat_b1']);

  // ‘임시 저장됨’은 실제 저장이 확인된 뒤에만: 응답 전에는 saved가 아니다.
  db.hold(true);
  autosave(s, store, saver);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.notEqual(saver.state('B-002:sg').status, 'saved', '응답 전에는 임시 저장됨이 아니다');
  db.release();
  db.hold(false);
  await saver.settle('');
  assert.equal(saver.state('B-002:sg').status, 'saved');
  assert.ok(saver.state('B-002:sg').saved_at, '저장 시각은 DB 응답의 값');
  saver.dispose();

  // 규제 탭을 떠났다가 돌아온다 → 화면을 새로 만든다. 첫 제품 A는 A의 저장된 단계(③)로 열린다.
  const back = await open_screen(store);
  assert.equal(back.view().product, 'A-001');
  assert.equal(back.view().stage, 'result', 'A는 저장된 ③');
  // 아직 이 화면에서 단계를 옮기지 않았으므로 B를 열면 B의 저장된 단계를 복원한다(A의 ③을 기준으로 하지 않는다).
  back.pick('B-002');
  const b = back.view();
  assert.equal(b.stage, 'traits', 'B의 ② 복원');
  assert.equal(b.question, 'sg_meat_fat_b1', '그 질문');
  assert.deepEqual(b.answers, { animal_b1: 'yes', sg_meat_fat_b1: 'no' }, '그 답');
});

test('새로고침 후 복원: B가 마지막 제품이어도 첫 제품부터 열리고, B를 열면 같은 ②·질문·답', async () => {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const s = new Screen(products);
  s.pick('B-002');
  s.hs_next();
  s.answer('animal_b1', 'yes');
  s.next();
  for (const product of products) {
    const draft = s.draft(product.code);
    if (draft) await store.save_draft(product.code, 'sg', draft);
  }
  assert.equal(db.rows.length, 1, '진행한 B만 저장(보기만 한 A는 처음 검토 상태로 남음)');
  const reloaded = await open_screen(store);
  assert.equal(reloaded.view().stage, 'hs', 'A는 저장된 진행이 없어 ①');
  reloaded.pick('B-002');
  assert.deepEqual([reloaded.view().stage, reloaded.view().question], ['traits', 'sg_meat_fat_b1']);
  assert.deepEqual(reloaded.view().answers, { animal_b1: 'yes' });
  // 재로그인(같은 계정의 새 저장소)도 같은 DB 행을 읽는다.
  const relogin = await open_screen(supabase_review_store(db.client, 'user-a'));
  relogin.pick('B-002');
  assert.deepEqual([relogin.view().stage, relogin.view().question], ['traits', 'sg_meat_fat_b1']);
});

test('초안을 불러오기 전의 빈 상태로 진입을 정하면 ①이 되므로, 진입은 불러온 진행 상태 위에서 정한다', async () => {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const s = new Screen(products);
  s.pick('B-002');
  s.hs_next();
  await store.save_draft('B-002', 'sg', s.draft('B-002')!);
  // 불러오기 전(진행 상태 없음): 처음 검토로 보여 ①이 된다 → 화면은 이 상태로 그리거나 저장하지 않는다(regulation_review.tsx: 불러오는 동안 명령·자동 저장 보류).
  assert.equal(enter_product(undefined, null), 'hs');
  const restored = restore_drafts(B, await store.load_drafts('B-002'));
  assert.equal(enter_product(restored.flows.sg, null), 'own', '불러온 뒤에는 저장된 단계(②)를 그대로');
  assert.equal(restored.flows.sg?.view, 'traits');
  // 불러온 진행 상태를 고치지 않은 채 다시 보내도 같은 값이다(빈 ①로 덮어쓰지 않음).
  const again = new Screen([B], 'sg', { 'B-002': await store.load_drafts('B-002') });
  assert.equal(again.draft('B-002')!.flow.view, 'traits');
});
