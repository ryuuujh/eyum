// 규제 화면 2안 2차 보완 회귀 시험(2026-12-06): 싱가포르 첫 AI 질문 카드가 실제로 표시된 순간 그 질문 ID·방문 위치를 진행 초안에 자동 저장하고,
// 답하기 전에 새로고침해도(모델 실패·다른 추천이어도) 실제로 봤던 질문을 복원한다. 대기 문구만 보일 때는 기록하지 않는다.
//   - 구성품 두 개(목록 순서 가·나). 규칙의 기본 첫 질문은 가, 모의 AI는 나(c2)를 고른다.
//   - 저장은 실제 저장 모듈(storage.ts)과 자동 저장 대기열(draft_saver.ts)·국가별 변경 선택(changed_drafts), DB만 메모리 가짜 클라이언트.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_shown_question_save_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, memory_db, virtual_product } from './screen_sim_helpers.mts';
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { changed_drafts, type CountryCode, type DraftPayload, type StoredDraft } from '../src/features/regulations/review_draft.ts';

const P = virtual_product('P-010', '시험 비빔 세트', [{ name: '소스 가', animal: null, id: 'pa' }, { name: '소스 나', animal: null, id: 'pb' }]);
const Q = virtual_product('Q-020', '시험 덮밥 세트', [{ name: '덮밥 소스', animal: null, id: 'qa' }, { name: '고명', animal: null, id: 'qb' }]);

// 화면의 자동 임시 저장(persist effect): 제품마다 국가별로 바뀐 초안만 대기열에 넣는다.
function autosave_all(s: Screen, known: Map<string, Map<CountryCode, string>>, store: ReturnType<typeof supabase_review_store>, saver: ReturnType<typeof create_draft_saver<DraftPayload>>) {
  for (const product of s.products) {
    const map = known.get(product.code) ?? new Map();
    known.set(product.code, map);
    const review = s.review(product.code);
    for (const { country, payload } of changed_drafts(product, review.input, review.flows, map)) {
      saver.schedule(`${product.code}:${country}`, (draft) => store.save_draft(product.code, country, draft), payload, 'choice');
    }
  }
}

test('AI 응답 보류 → ② ‘고르는 중’(기록 안 함) → 응답 뒤 나의 카드 표시 → 그 질문 자동 저장 → 답하지 않고 새로고침 → 모델이 실패·가를 추천해도 나의 질문 복원', async () => {
  const db = memory_db();
  const store = supabase_review_store(db.client, 'user-a');
  const saver = create_draft_saver<DraftPayload>();
  saver.start();
  const known = new Map<string, Map<CountryCode, string>>();
  const s = new Screen([P]);
  s.set_ai({ status: 'waiting' });
  s.tab('traits');
  autosave_all(s, known, store, saver);
  await saver.settle('');
  const waiting = s.view();
  assert.deepEqual([waiting.stage, waiting.waiting, waiting.question], ['traits', true, null], '② 고르는 중');
  const while_waiting = db.rows.find((row) => row.product_code === 'P-010')?.draft?.flow;
  assert.equal(while_waiting?.current ?? null, null, '대기 문구만 보일 때는 질문을 본 것으로 기록하지 않는다');
  // 응답 도착 → 나의 카드가 실제로 표시된다.
  s.set_ai({ status: 'target', target: 'c2' });
  const shown = s.view();
  assert.equal(shown.question, 'animal_pb');
  autosave_all(s, known, store, saver);
  await saver.settle('');
  saver.dispose();
  const saved = db.rows.find((row) => row.product_code === 'P-010').draft;
  console.log(`  처음 표시 ${shown.question} → 저장된 초안 ${JSON.stringify(saved.flow.current)} · 방문 ${JSON.stringify(saved.flow.trail ?? null)} · 답 ${saved.answers.length}개`);
  assert.deepEqual(saved.flow.current, { q: 'animal', part: 'id:pb' }, '표시한 질문 ID(구성품 나)를 저장');
  assert.equal(saved.flow.view, 'traits');
  assert.equal(saved.answers.length, 0, '답은 미답 그대로');
  assert.equal(s.history.length, 0, '결과 이력 없음');
  // 새로고침: 같은 DB에서 다시 연다. 새 화면의 모델은 실패하거나 첫 구성품(가)을 추천한다.
  for (const ai of [{ status: 'failed' }, { status: 'target', target: 'c1' }] as const) {
    const rows: StoredDraft[] = await store.load_drafts('P-010');
    const again = new Screen([P], 'sg', { 'P-010': rows });
    again.set_ai(ai);
    const back = again.view();
    console.log(`  새로고침(${ai.status === 'failed' ? '모델 실패' : '가 추천'}) → 단계 ${back.stage} · 질문 ${back.question} · 답 ${JSON.stringify(back.answers)}`);
    assert.deepEqual([back.stage, back.question], ['traits', 'animal_pb'], '실제로 봤던 나의 질문');
    assert.deepEqual(back.answers, {}, '여전히 미답');
  }
});

test('늦은 AI 응답은 이미 떠난 제품·국가의 마지막으로 본 질문을 바꾸지 않는다(그 사이 기록 없음)', () => {
  // 제품: P에서 ② 대기 중 Q로 떠난 뒤 응답이 온다.
  const s = new Screen([P, Q]);
  s.set_ai({ status: 'waiting' });
  s.tab('traits');
  s.pick('Q-020');
  s.set_ai({ status: 'target', target: 'c2' });
  assert.equal(s.review('P-010').flows.sg?.current ?? null, null, '떠난 제품 P에는 질문이 기록되지 않는다');
  // 국가: P 싱가포르 ② 대기 중 프랑스로 떠난 뒤 응답이 온다.
  const t = new Screen([P]);
  t.set_ai({ status: 'waiting' });
  t.tab('traits');
  t.set_country('fr');
  t.set_ai({ status: 'target', target: 'c2' });
  assert.equal(t.review().flows.sg?.current ?? null, null, '떠난 싱가포르에는 질문이 기록되지 않는다');
  // 이미 본 질문이 있으면 늦은 다른 추천이 와도 그대로다.
  const u = new Screen([P]);
  u.set_ai({ status: 'target', target: 'c2' });
  u.tab('traits');
  assert.equal(u.view().question, 'animal_pb');
  u.set_ai({ status: 'target', target: 'c1' });
  assert.equal(u.view().question, 'animal_pb', '본 질문 유지');
});

test('답변 당시 문구는 실제로 답한 시점에만 기록한다(표시만 한 질문은 문구 기록 없음)', () => {
  const s = new Screen([P]);
  s.set_ai({ status: 'target', target: 'c2' });
  s.tab('traits');
  assert.equal(s.review().input.shown, undefined, '표시만으로는 문구 기록 없음');
  s.answer('animal_pb', 'no');
  assert.ok(s.review().input.shown?.animal_pb, '답한 시점에 기록');
});
