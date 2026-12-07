// 규제 화면 2안 회귀 시험 2: 화면 안 검토 제품 전환(단계 탭 + 드롭다운). ‘이어서 검토’(탭을 떠났다 돌아옴)는 regulations_screen_resume_test.mts에서 따로 본다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_switch_test.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, virtual_product } from './screen_sim_helpers.mts';
import { enter_product, is_reviewed, switch_stage } from '../src/features/regulations/review_nav.ts';

// 가상 제품: 구성품의 동물성 원료가 미확인이라 싱가포르에서 구성품마다 질문이 생긴다.
const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);
const B = virtual_product('B-002', '시험 짜장 B', [{ name: '생면', animal: null, id: 'b1' }, { name: '춘장 소스', animal: null, id: 'b2' }]);
const C = virtual_product('C-003', '시험 국수 C', [{ name: '건면', animal: null, id: 'c1' }]);

// A는 ③까지(두 구성품 모두 ‘없음’), B는 ②까지(생면 ‘있음’ → 육류·유지 ‘아니오’, 춘장 소스는 미답)
function progressed() {
  const s = new Screen([A, B, C]);
  assert.equal(s.view().stage, 'hs', '첫 제품 A는 처음 검토라 ①');
  s.hs_next();
  assert.equal(s.view().question, 'animal_a1');
  s.answer('animal_a1', 'no');
  s.next();
  assert.equal(s.view().question, 'animal_a2');
  s.answer('animal_a2', 'no');
  s.next();
  assert.equal(s.view().stage, 'result', 'A는 모두 답해 ③');
  s.pick('B-002');
  assert.equal(s.view().stage, 'hs', 'B는 처음 검토라 ①(목록에 있고 상세를 미리 읽었어도)');
  s.hs_next();
  assert.equal(s.view().question, 'animal_b1');
  s.answer('animal_b1', 'yes');
  s.next();
  assert.equal(s.view().question, 'sg_meat_fat_b1', 'B의 생면 ‘있음’ → 이어지는 육류·유지 질문');
  s.answer('sg_meat_fat_b1', 'no');
  assert.equal(s.view().stage, 'traits');
  return s;
}

test('A의 ③에서 검토한 B를 고르면 B의 ③이 열리고, B의 미답 행은 판정 대기와 B의 질문을 보인다', () => {
  const s = progressed();
  // ②에서 A로 바꾸면 A의 ②(A의 현재 질문·A의 답). A에서 ③ 탭을 누른다.
  s.pick('A-001');
  assert.equal(s.view().stage, 'traits', '②에서 바꿨으므로 A도 ②');
  assert.equal(s.view().question, 'animal_a2', 'A의 ②는 A가 마지막으로 연 질문');
  assert.deepEqual(s.view().answers, { animal_a1: 'no', animal_a2: 'no' });
  s.tab('result');
  const a_result = s.view();
  assert.equal(a_result.stage, 'result');

  // A의 ③ → B: B가 마지막으로 보던 단계는 ②지만 이번 전환은 ③
  s.pick('B-002');
  const b = s.view();
  assert.equal(b.product, 'B-002');
  assert.equal(b.stage, 'result', 'A의 ③에서 바꾸면 B도 ③');
  assert.deepEqual(b.answers, { animal_b1: 'yes', sg_meat_fat_b1: 'no' }, 'B의 답 그대로(A의 답과 섞이지 않음)');
  assert.ok(b.unanswered.includes('animal_b2'), '춘장 소스 질문은 미답');
  const waiting = b.rows.filter((row) => row.waiting?.length);
  assert.ok(waiting.length > 0, '답이 필요한 행이 있다');
  for (const row of waiting) {
    assert.equal(row.status, '판정 대기', `${row.id}: 미답 질문에 의존하는 행은 판정 대기`);
    for (const need of row.waiting!) assert.match(need.target, /_b\d$/, `${row.id}: 확인할 질문은 B의 질문(${need.target})`);
  }
  assert.deepEqual(['ci', 'pl', 'transport'].map((id) => b.rows.find((row) => row.id === id)?.status), ['필수', '필수', '필수'], '기본 서류는 바로 보인다');
  assert.equal(s.history.length, 0, '제품·단계 전환은 결과 이력을 만들지 않는다');

  // 다시 A: A의 답과 체크리스트가 그대로
  s.pick('A-001');
  const a_again = s.view();
  assert.equal(a_again.stage, 'result');
  assert.deepEqual(a_again.answers, a_result.answers);
  assert.deepEqual(a_again.rows.map((row) => [row.id, row.status]), a_result.rows.map((row) => [row.id, row.status]));
  assert.equal(s.history.length, 0);
});

test('②에서 다른 검토 제품으로 바꾸면 그 제품의 질문과 답으로 ②를 연다', () => {
  const s = progressed();
  s.pick('A-001');
  s.tab('result');
  s.pick('B-002');
  // B의 ③에서 ② 탭 → B의 현재 질문(육류·유지). ②에서 A로 → A의 ②, 다시 B로 → B의 ②
  s.tab('traits');
  assert.equal(s.view().question, 'sg_meat_fat_b1');
  s.pick('A-001');
  assert.deepEqual([s.view().stage, s.view().question], ['traits', 'animal_a2']);
  s.pick('B-002');
  assert.deepEqual([s.view().stage, s.view().question], ['traits', 'sg_meat_fat_b1']);
  assert.equal(s.view().answers.sg_meat_fat_b1, 'no');
});

test('처음 검토하는 제품으로 바꾸면 ①에서 시작하고, 진행 초안도 만들지 않는다', () => {
  const s = progressed();
  s.pick('A-001');
  s.tab('result');
  assert.equal(switch_stage(s.nav), 'result', '이 화면에서 단계를 옮겼으므로 기준 단계는 ③');
  assert.equal(enter_product(s.review('C-003').flows.sg, 'result'), 'hs');
  s.pick('C-003');
  assert.equal(s.view().stage, 'hs', 'C는 처음 검토라 ③이 아니라 ①');
  assert.equal(is_reviewed(s.review('C-003').flows.sg), false);
  assert.equal(s.draft('C-003'), null, '보기만 한 처음 검토 제품은 진행 초안을 보내지 않는다(다음에 열어도 처음 검토)');
  // ①에서 검토한 A로 바꾸면 기준 단계(①)로 연다. 답은 그대로다.
  s.pick('A-001');
  assert.equal(s.view().stage, 'hs');
  assert.deepEqual(s.view().answers, { animal_a1: 'no', animal_a2: 'no' });
});

test('국가별: 싱가포르에서 검토한 제품도 프랑스에서는 처음 검토라 ①, 싱가포르 진행 위치와 섞이지 않는다', () => {
  const s = progressed();
  s.pick('A-001');
  s.tab('result');
  s.country = 'fr';
  assert.equal(s.flow().view, 'hs', '프랑스 A는 진행 상태가 없어 ①');
  s.pick('B-002');
  assert.equal(s.view().stage, 'hs', '프랑스 B도 처음 검토라 ①');
  s.country = 'sg';
  assert.equal(s.flow().view, 'traits', '싱가포르 B의 진행 위치(②)는 그대로');
  assert.equal(s.view().question, 'sg_meat_fat_b1');
});
