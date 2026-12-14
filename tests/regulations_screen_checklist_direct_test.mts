// 규제 화면 2안 회귀 시험 4: 체크리스트 바로 보기와 결과 저장. 미답 상태에서 ① → ③ 탭을 직접 눌러도 기본 서류와 판정 대기 행이 보이고 이력은 0건,
// 미답 질문 버튼은 ②의 정확한 질문으로 가고, ‘검토 결과 저장’을 한 번 누르면 이력이 1건이다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_checklist_direct_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Screen, virtual_product } from './screen_sim_helpers.mts';
import { open_step } from '../src/features/regulations/review_nav.ts';
import { start_flow } from '../src/features/regulations/review_flow.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';

const A = virtual_product('A-001', '시험 떡볶이 A', [{ name: '쌀떡', animal: null, id: 'a1' }, { name: '매운 소스', animal: null, id: 'a2' }]);

test('미답 상태에서 ① → ③: 기본 서류와 판정 대기 행이 보이고, 답·결과 이력은 생기지 않는다', () => {
  const s = new Screen([A]);
  assert.equal(s.view().stage, 'hs');
  s.tab('result');
  const v = s.view();
  assert.equal(v.stage, 'result', 'HS 미등록·미답이어도 ③이 열린다');
  assert.deepEqual(v.answers, {}, '③을 열기만 해서는 답이 생기지 않는다');
  assert.deepEqual(v.unanswered, ['animal_a1', 'animal_a2']);
  for (const id of ['ci', 'pl', 'transport']) assert.equal(v.rows.find((row) => row.id === id)?.status, '필수', `${id}: 기본 서류는 바로 확인`);
  const waiting = v.rows.filter((row) => row.waiting?.length);
  assert.ok(waiting.length >= 1);
  assert.ok(waiting.every((row) => row.status === '판정 대기'), '답이 필요한 행만 판정 대기');
  assert.ok(v.rows.filter((row) => !row.waiting?.length && ['ci', 'pl', 'transport'].includes(row.id)).length === 3, '기본 서류 행에는 확인할 질문이 없다');
  assert.deepEqual(waiting[0].waiting!.map((need) => need.target), ['q_animal_a1', 'q_animal_a2'], '확인할 질문 표시');
  assert.equal(s.history.length, 0, '이력 0건');
  assert.deepEqual(s.draft()!.answers, [], '자동 저장되는 초안에도 답이 없다(단계만 ③)');
  assert.equal(s.draft()!.flow.view, 'result');
});

test('③의 미답 질문 버튼은 ②의 정확한 질문으로 가고, ‘검토 결과 저장’ 한 번에 이력 1건', async () => {
  const s = new Screen([A]);
  s.tab('result');
  // 두 번째 미답 질문(매운 소스)을 누르면 ②의 그 질문
  s.go_target('q_animal_a2');
  assert.deepEqual([s.view().stage, s.view().question], ['traits', 'animal_a2']);
  s.answer('animal_a2', 'no');
  s.tab('result');
  assert.equal(s.history.length, 0, '단계 이동만으로는 이력이 없다');
  s.save_result();
  assert.equal(s.history.length, 1);

  // 실제 저장 모듈: 결과 저장 한 번 = 이력 한 건(같은 요청 ID 재전송도 한 건)
  const rows: any[] = [];
  const query = () => {
    const q: any = { filters: [] };
    const run = async () => {
      if (q.op === 'insert') {
        if (rows.some((row) => row.request_id === q.payload.request_id)) return { data: null, error: { code: '23505' } };
        const saved = { ...q.payload, id: `r${rows.length + 1}`, saved_at: '2026-12-06T11:00:00Z' };
        rows.push(saved);
        return { data: saved, error: null };
      }
      const found = rows.filter((row) => q.filters.every(([key, value]: any) => row[key] === value));
      return { data: q.one ? found[0] ?? null : found, error: null };
    };
    Object.assign(q, {
      select: () => q, eq: (key: string, value: unknown) => { q.filters.push([key, value]); return q; }, order: () => q, limit: () => q,
      insert: (payload: any) => { q.op = 'insert'; q.payload = payload; return q; },
      maybeSingle: () => { q.one = true; return run(); },
      single: () => { q.one = true; return run(); }, then: (resolve: any, reject: any) => run().then(resolve, reject),
    });
    return q;
  };
  const client: any = { auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' }, access_token: 't' } } }) }, from: query };
  const store = supabase_review_store(client, 'user-a');
  assert.equal((await store.list_results()).length, 0);
  await store.save_result('req-1', s.history[0] as any);
  await store.save_result('req-1', s.history[0] as any);
  const list = await store.list_results();
  assert.equal(list.length, 1, '이력 1건');
  assert.equal(list[0].pending_count, (s.history[0] as any).pending_count, '판정 대기 건수 포함');
});

test('② 탭: 처음 여는데 다음 질문(싱가포르 AI 선택)을 고르는 중이면 질문 없이 ②를 바로 연다(2026-12-06 보완, 이전: 기다렸다가 염), 질문이 없는 제품은 ②에 추가 질문 없음', () => {
  const waiting = open_step(start_flow, [{ id: 'q1' }], 'traits', {}, null, true);
  assert.deepEqual([waiting.flow.view, waiting.flow.reached, waiting.flow.current, waiting.to], ['traits', 'traits', null, 'traits'], '고르는 중이어도 ②가 열린다(질문은 아직 없음)');
  const move = open_step(start_flow, [], 'traits');
  assert.deepEqual([move.flow.view, move.to], ['traits', 'traits']);
  // 이미 질문을 본 적이 있으면 기다리지 않고 그 질문
  const seen = open_step({ reached: 'result', view: 'result', current: 'q2', index: 1 }, [{ id: 'q1' }, { id: 'q2' }], 'traits', {}, null, true);
  assert.deepEqual([seen.flow.view, seen.flow.current, seen.flow.reached], ['traits', 'q2', 'result']);
});
