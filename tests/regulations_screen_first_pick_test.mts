// 규제 화면 2안 보완 회귀 시험 3(2026-12-06): ③을 먼저 미리 봐도 싱가포르 첫 질문은 AI가 고른 질문이고, AI 응답 전에도 ②는 바로 열린다.
//   - 질문 대상 구성품은 두 개(목록 순서 A, B). 모의 AI 응답은 두 번째 구성품 B(c2)를 첫 질문으로 고른다.
//   - 같은 초기 상태에서 ①→② 와 ①→③ 미리 보기→② 의 첫 카드(질문 ID·문구)를 비교한다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_first_pick_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, virtual_product } from './screen_sim_helpers.mts';

const P = virtual_product('P-010', '시험 비빔 세트', [{ name: '소스 가', animal: null, id: 'pa' }, { name: '소스 나', animal: null, id: 'pb' }]);
const ai_b = { status: 'target', target: 'c2' } as const;

function first_card(path: 'direct' | 'preview') {
  const s = new Screen([P]);
  s.set_ai(ai_b);
  if (path === 'preview') {
    s.tab('result');
    assert.equal(s.view().stage, 'result');
    assert.equal(s.history.length, 0, '③ 미리 보기만으로는 결과 이력이 없다');
  }
  s.tab('traits');
  return s.view();
}

test('①→② 와 ①→③ 미리 보기→② 의 첫 카드는 모두 AI가 고른 B의 질문 ID와 문구', () => {
  const direct = first_card('direct');
  const preview = first_card('preview');
  console.log(`  ①→② 첫 질문 ${direct.question} · ${direct.title}`);
  console.log(`  ①→③→② 첫 질문 ${preview.question} · ${preview.title}`);
  assert.equal(direct.question, 'animal_pb', '①→②: B');
  assert.equal(preview.question, 'animal_pb', '①→③→②: B(목록 첫 구성품 A가 아님)');
  assert.equal(preview.title, direct.title, '같은 문구');
  assert.ok(direct.title!.includes(P.parts[1].label), `B 이름이 든 AI 문구(${direct.title})`);
  // ①의 ‘다음’도 같다.
  const s = new Screen([P]);
  s.set_ai(ai_b);
  s.hs_next();
  assert.equal(s.view().question, 'animal_pb');
});

test('AI 응답 전에도 ② 탭은 한 번에 열리고 ‘질문을 고르는 중’, 응답이 오면 다시 누르지 않아도 B의 질문', () => {
  for (const path of ['direct', 'preview'] as const) {
    const s = new Screen([P]);
    s.set_ai({ status: 'waiting' });
    if (path === 'preview') s.tab('result');
    s.tab('traits');
    const before = s.view();
    console.log(`  ${path} · 응답 전 · 단계 ${before.stage} · 고르는 중 ${before.waiting} · 질문 ${before.question}`);
    assert.equal(before.stage, 'traits', '② 탭 한 번에 ②가 열린다');
    assert.equal(before.waiting, true, '② 본문은 질문을 고르는 중');
    assert.equal(before.question, null);
    // 응답 도착(다시 누르지 않음).
    s.set_ai(ai_b);
    const after = s.view();
    console.log(`  ${path} · 응답 후 · 질문 ${after.question} · ${after.title}`);
    assert.equal(after.question, 'animal_pb');
    assert.equal(after.waiting, false);
  }
});

test('AI 실패·시간 초과면 기존 규칙의 기본 질문(목록 첫 열린 사실)으로 진행할 수 있다', () => {
  const s = new Screen([P]);
  s.set_ai({ status: 'waiting' });
  s.tab('result');
  s.tab('traits');
  s.set_ai({ status: 'failed' });
  assert.equal(s.view().question, 'animal_pa', '기본 질문');
  s.answer('animal_pa', 'no');
  s.next();
  assert.equal(s.view().question, 'animal_pb', '답한 뒤 다음 질문으로 진행');
});

test('②에서 답한 뒤 ③을 보고 돌아오면 그 제품에서 보던 질문과 답을 복원하고, 이력은 생기지 않는다', () => {
  const s = new Screen([P]);
  s.set_ai(ai_b);
  s.tab('traits');
  s.answer('animal_pb', 'no');
  // 답한 뒤에는 AI가 다음 사실(A)을 고르는 중이어도 보던 질문은 그대로다.
  s.set_ai({ status: 'waiting' });
  s.tab('result');
  s.tab('traits');
  const back = s.view();
  assert.equal(back.question, 'animal_pb', '보던 질문');
  assert.equal(back.answers.animal_pb, 'no', '그 답');
  assert.equal(s.history.length, 0);
});
