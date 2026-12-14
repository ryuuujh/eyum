// 규제 탭 진행 방식(① HS → ② 질문 한 개씩 → ③ 체크리스트)의 시험(2026-12-04)
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_review_flow_test.mts
// 모든 사례는 가상 시험 입력이다. 화면과 같은 함수(review_flow.ts, review_input.ts)를 사용자가 누르는 순서대로 거친다.
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { basic_documents, build_checklist, row_waiting_questions } from '../src/features/regulations/checklist.ts';
import { apply_choice, apply_text, empty_input, type ReviewInput } from '../src/features/regulations/review_input.ts';
import {
  current_index, edit_target, is_last_question, next_from_hs, next_question, open_target, previous_question, shown_stage, start_flow, view_stage,
  type FlowMove, type ReviewFlow,
} from '../src/features/regulations/review_flow.ts';
import { read_product, type Answer } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';

const sg = { code: 'sg', name: '싱가포르' } as const;
const fr = { code: 'fr', name: '프랑스' } as const;
type Part = { name: string; animal: '있음' | '없음' | null };
function fixture(parts: Part[], options: { code?: string; storage?: string } = {}) {
  const { code = 'test-flow', storage = '냉동' } = options;
  const fields: any[] = parts.map(({ name, animal }) => ({
    key: `component.${name}.animal_ingredient`, scope: 'component', component: name, field: 'animal_ingredient', value: animal,
    status: animal ? 'confirmed' : 'missing', status_label: animal ? '확인됨' : '미확인', usable: !!animal, wait_label: null,
  }));
  const product_field = (field: string, value: string) => ({ key: `product.${field}`, scope: 'product', component: null, field,
    value, status: 'confirmed', status_label: '확인됨', usable: true, wait_label: null });
  fields.push(product_field('storage_condition', storage), product_field('finished_country', '한국'));
  fields.push({ key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null });
  return read_product({ code, name_ko: '시험 제품', components: parts.map(({ name }) => ({ name, amount: 1, unit: 'g', quantity: 1 })), fields });
}
type P = ReturnType<typeof fixture>;
// 화면 한 개의 상태(제품 1개): 답·글자 입력(국가 공통)과 국가별 진행 상태. move가 null이면(답 없는 ‘다음’) 그대로 둔다.
function screen(product: P, country: any = sg) {
  let input: ReviewInput = empty_input;
  const flows: Record<string, ReviewFlow> = {};
  let last_to: FlowMove['to'] | null = null;
  let last_guide = false;
  const qs = () => review_questions(product, country.code, input.answers);
  const get_flow = () => flows[country.code] ?? start_flow;
  let flow = get_flow();
  const apply = (move: FlowMove | null) => { if (move) { flows[country.code] = move.flow; last_to = move.to; last_guide = !!move.guide; } flow = get_flow(); return !!move; };
  return {
    set country(value: any) { country = value; flow = get_flow(); },
    set_flow(value: ReviewFlow) { flows[country.code] = value; flow = value; },
    get input() { return input; }, get flow() { return flow; }, get to() { return last_to; }, get guide() { return last_guide; },
    view: () => view_stage(flow, qs()),
    questions: () => qs().map((q) => q.id),
    stage: () => shown_stage(flow, qs()),
    card: () => { const list = qs(); const index = current_index(flow, list); return index < 0 ? null : { id: list[index].id, position: `${index + 1}/${list.length}`, answer: input.answers[list[index].id] }; },
    last: () => is_last_question(flow, qs()),
    hs_next: () => apply(next_from_hs(flow, qs())),
    next: () => apply(next_question(flow, qs(), input.answers)),
    previous: () => apply(previous_question(flow, qs())),
    open: (target: string) => apply(open_target(flow, qs(), target)),
    edit: () => apply(open_target(flow, qs(), edit_target(qs(), input.answers)!)),
    choose: (id: string, value: Answer) => { const before = flow; input = apply_choice(input, id, value); assert.equal(flow, before, '선택지는 진행 상태를 바꾸지 않는다'); },
    type: (id: string, value: string) => { const before = flow; input = apply_text(input, id, value); assert.equal(flow, before, '글자 입력은 진행 상태를 바꾸지 않는다'); },
    rows: () => build_checklist(country, product, input.answers, input.texts).flatMap((group) => group.rows),
  };
}
// 고명만 동물성 원료 미확인 → 싱가포르 질문 animal_1, ‘있어요’면 SFA 종류 질문과 완제품 소량 질문이 이어진다.
const garnish = (code = 'garnish') => fixture([{ name: '쌀떡', animal: '없음' }, { name: '대파 참깨 고명', animal: null }], { code });

test('흐름 ①: HS 미등록 → 첫 화면은 ①만 → 다음 → 질문 한 개씩(이전·다음, 답 복원) → 마지막 ‘결과 보기’ → ③', () => {
  const s = screen(garnish());
  assert.equal(s.stage(), 'hs', '첫 화면은 ①만 연다(②·③은 그리지 않음)');
  assert.equal(s.flow.reached, 'hs');
  assert.ok(s.hs_next(), 'HS 미등록이어도 다음으로 진행');
  assert.equal(s.stage(), 'traits'); assert.equal(s.to, 'traits', '②로 스크롤');
  assert.deepEqual(s.card(), { id: 'animal_1', position: '1/1', answer: undefined });
  assert.equal(s.next(), false, '답이 없으면 다음으로 가지 않는다');
  assert.equal(s.last(), true, '질문이 하나뿐이면 ‘결과 보기’');
  s.choose('animal_1', 'yes');
  // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  assert.deepEqual(s.questions(), ['animal_1', 'sg_meat_fat_1', 'sg_egg_1'], '답에 따라 후속 질문이 더해진다');
  assert.equal(s.card()!.position, '1/3', '선택만으로 다음 질문으로 넘어가지 않는다');
  assert.equal(s.last(), false, '후속 질문이 생기면 ‘다음’');
  assert.ok(s.next()); assert.equal(s.to, 'card', '질문 사이는 같은 카드의 내용만 바뀐다');
  assert.deepEqual(s.card(), { id: 'sg_meat_fat_1', position: '2/3', answer: undefined });
  s.choose('sg_meat_fat_1', 'yes');
  assert.deepEqual(s.questions(), ['animal_1', 'sg_meat_fat_1', 'sg_egg_1', 'sg_small_amount']);
  assert.ok(s.previous()); assert.deepEqual(s.card(), { id: 'animal_1', position: '1/4', answer: 'yes' }, '이전 → 앞 질문과 고른 답');
  assert.ok(s.previous()); assert.equal(s.to, 'hs', '첫 질문의 이전은 ①로'); assert.equal(s.stage(), 'traits', '연 단계는 남는다');
  assert.ok(s.hs_next()); assert.deepEqual(s.card(), { id: 'animal_1', position: '1/4', answer: 'yes' }, '①의 다음은 보던 질문으로');
  assert.ok(s.next()); assert.ok(s.next()); assert.deepEqual(s.card(), { id: 'sg_egg_1', position: '3/4', answer: undefined });
  s.choose('sg_egg_1', 'no');
  assert.ok(s.next()); assert.deepEqual(s.card(), { id: 'sg_small_amount', position: '4/4', answer: undefined });
  assert.equal(s.last(), true);
  s.choose('sg_small_amount', 'unknown');
  assert.ok(s.next(), '‘모름’도 답이다'); assert.equal(s.to, 'result'); assert.equal(s.stage(), 'result');
  assert.equal(s.rows().find((row) => row.id === 'sfa_meat_fat')!.status, '판정 대기', '미확인값은 판정 대기로 남는다');
});

test('③ 체크리스트는 양국 모두 답변 전후에 CI·PL·운송서류를 필수로 한 번씩 유지한다', () => {
  for (const country of [sg, fr]) {
    const s = screen(garnish(), country);
    const basic = basic_documents(country);
    assert.deepEqual(basic.map((row) => row.id), ['ci', 'pl', 'transport']);
    assert.deepEqual(basic.map((row) => row.name), ['상업송장 (CI)', '포장명세서 (PL)', '운송서류 (B/L 또는 AWB)']);
    assert.ok(basic.every((row) => row.status === '필수'));
    const shipping_rows = () => s.rows().filter((row) => ['ci', 'pl', 'transport'].includes(row.id));
    assert.deepEqual(shipping_rows(), basic, `${country.code} 답 전`);
    s.choose('animal_1', 'yes');
    assert.deepEqual(shipping_rows(), basic, `${country.code} 답 후`);
  }
});

test('흐름 ②: 제품 관리 확인값으로 질문이 0개 → ①의 다음이 곧바로 ③', () => {
  const s = screen(fixture([{ name: '쌀떡', animal: '없음' }, { name: '간장 소스', animal: '없음' }]));
  assert.deepEqual(s.questions(), []);
  assert.ok(s.hs_next()); assert.equal(s.to, 'result'); assert.equal(s.stage(), 'result');
  assert.equal(shown_stage({ reached: 'traits', view: 'traits', current: null, index: 0 }, []), 'result', '②를 연 뒤 질문이 0개가 되면 ③까지 보인다');
  assert.equal(view_stage({ reached: 'traits', view: 'traits', current: null, index: 0 }, []), 'result', '보던 ②가 비면 ③으로 복원');
});

test('흐름 ③: A 답변 → B 전환 → A 복귀(두 번째 질문·답 유지) → 앞선 답 변경 시 후속 질문·결과 갱신', () => {
  // 제품마다 화면 상태를 따로 둔다(화면은 제품 코드별 컴포넌트를 마운트한 채 둔다).
  const a = screen(garnish('a')); const b = screen(garnish('b'));
  a.hs_next(); a.choose('animal_1', 'yes'); a.next(); a.choose('sg_meat_fat_1', 'yes');
  // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  assert.deepEqual(a.card(), { id: 'sg_meat_fat_1', position: '2/4', answer: 'yes' });
  assert.equal(b.stage(), 'hs', 'B는 자기 진행 상태(처음)'); b.hs_next(); b.choose('animal_1', 'no');
  assert.deepEqual(a.card(), { id: 'sg_meat_fat_1', position: '2/4', answer: 'yes' }, 'A 복귀: 두 번째 질문과 답');
  assert.equal(a.rows().find((row) => row.id === 'sfa_meat_fat')!.status, '판정 대기');
  a.previous(); a.choose('animal_1', 'no');
  assert.deepEqual(a.questions(), ['animal_1'], '사라진 후속 질문');
  assert.deepEqual(a.input.answers, { animal_1: 'no' }, '무효가 된 답이 남지 않는다');
  assert.equal(a.last(), true); a.next(); assert.equal(a.stage(), 'result');
  assert.equal(a.rows().find((row) => row.id === 'sfa_meat_fat')!.status, '해당 없음');
  assert.deepEqual(row_waiting_questions(a.rows().find((row) => row.id === 'sfa_meat_fat')!, [], review_questions(garnish('a'), 'sg', a.input.answers)), []);
  assert.deepEqual(b.input.answers, { animal_1: 'no' }, 'B의 답은 A 변경과 무관');
});

test('국가 전환: 국가별 진행 상태 — 싱가포르 2/3 → 프랑스 첫 방문은 ①·첫 질문부터 → 싱가포르 복귀는 2/3, 공통 답 유지', () => {
  const s = screen(garnish());
  s.hs_next(); s.choose('animal_1', 'yes'); s.next();
  // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  assert.deepEqual(s.card(), { id: 'sg_meat_fat_1', position: '2/3', answer: undefined });
  s.country = fr;
  assert.equal(s.stage(), 'hs', '처음 방문한 프랑스는 ①부터'); assert.equal(s.view(), 'hs');
  s.hs_next();
  assert.equal(s.card()!.id, 'animal_1', '프랑스 첫 질문'); assert.equal(s.card()!.answer, 'yes', '공통 원료 답은 국가 간에 유지');
  s.next(); assert.ok(s.card()!.id.startsWith('fr_'), '프랑스 후속 질문');
  s.country = sg;
  assert.deepEqual(s.card(), { id: 'sg_meat_fat_1', position: '2/3', answer: undefined }, '싱가포르 복귀: 보던 2/3');
  assert.equal(s.view(), 'traits');
});

test('한 나라에서 ③을 열어도 처음 방문한 다른 나라의 ③은 미리 열리지 않는다', () => {
  const s = screen(fixture([{ name: '쌀떡', animal: '없음' }, { name: '간장 소스', animal: '없음' }]));
  s.hs_next(); assert.equal(s.stage(), 'result');
  s.country = fr; assert.equal(s.stage(), 'hs', '프랑스는 ①부터'); assert.equal(s.view(), 'hs');
  // 2026-12-07: 프랑스는 동물성 원료가 없어도 운송 경로(fr_eu_purpose)를 물어 ③을 바로 열지 않는다
  s.hs_next(); assert.equal(s.stage(), 'traits'); assert.equal(s.card()!.id, 'fr_eu_purpose');
  const t = screen(garnish());
  t.hs_next(); t.choose('animal_1', 'no'); t.next(); assert.equal(t.stage(), 'result');
  t.country = fr; assert.equal(t.stage(), 'hs');
  t.hs_next(); assert.equal(t.stage(), 'traits', '프랑스는 질문부터(답이 이미 있어도 ③을 건너뛰지 않음)');
});

test('보던 단계(view)와 가장 멀리 연 단계(reached)의 구분: 제품 전환 후 복원할 단계', () => {
  const a = screen(garnish('a'));
  assert.equal(a.view(), 'hs');
  a.hs_next(); a.choose('animal_1', 'yes'); a.next();
  assert.equal(a.view(), 'traits', '두 번째 질문을 보던 제품 → 질문 카드로 복원');
  a.previous(); a.previous();
  assert.deepEqual([a.flow.reached, a.view()], ['traits', 'hs'], '첫 질문의 이전 → ①로 복원(연 단계는 그대로)');
  a.hs_next(); a.next(); a.choose('sg_meat_fat_1', 'no'); a.next(); a.choose('sg_egg_1', 'no'); a.next(); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  assert.deepEqual([a.flow.reached, a.view()], ['result', 'result'], '체크리스트를 보던 제품 → ③으로 복원');
  a.edit(); assert.deepEqual([a.flow.reached, a.view()], ['result', 'traits'], '답변 수정 → 질문 카드를 보는 중');
});

test('③을 처음 열 때 선택하지 않은 질문이 있으면 첫 미답 질문으로 안내, ‘모름’은 답, 빈 글자 입력은 판정 대기로 결과', () => {
  const s = screen(garnish());
  s.hs_next(); s.choose('animal_1', 'yes'); s.next(); s.choose('sg_meat_fat_1', 'yes');
  // 마지막 질문(완제품 소량)에 먼저 답한 상태에서 앞 질문이 비어 있는 경우(국가 전환·버튼 이동으로 생길 수 있음)
  s.choose('sg_egg_1', 'no'); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  const list = review_questions(garnish(), 'sg', s.input.answers);
  s.choose('sg_small_amount', 'unknown');
  s.set_flow({ reached: 'traits', view: 'traits', current: 'sg_small_amount', index: 3 });
  const other = { ...s.input.answers }; delete other.sg_meat_fat_1;
  const move = next_question(s.flow, list, other)!;
  assert.equal(move.guide, true); assert.equal(move.to, 'card'); assert.equal(move.flow.current, 'sg_meat_fat_1'); assert.equal(move.flow.reached, 'traits', '③은 열리지 않음');
  assert.equal(next_question(s.flow, list, s.input.answers)!.to, 'result', '모두 답(‘모름’ 포함) → ③');
  assert.equal(next_question({ ...s.flow, reached: 'result' }, list, other)!.to, 'result', '이미 연 ③은 다시 막지 않는다');
  const f = screen(fixture([{ name: '떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }]), fr);
  f.hs_next();
  // 2026-12-07 2차: 경로 질문(판매·경유 → 최초 입국 → 통관)을 단위 질문보다 먼저 묻고, CN 다음에 EU CN 조회 질문이 있다(예전: 경로가 마지막)
  for (const [id, value] of [['fr_processed_1', 'yes'], ['fr_packaging', 'yes'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes'], ['fr_cn', 'yes'], ['fr_cn_exists', 'yes']] as const) {
    assert.equal(f.card()!.id, id); f.choose(id, value); f.next();
  }
  assert.equal(f.guide, false); assert.equal(f.stage(), 'result', 'CN 코드·근거가 비어도 ③');
  assert.equal(f.rows().find((row) => row.id === 'eu_comp')!.status, '판정 대기');
});

test('흐름 ④: 프랑스 체크리스트의 CN 근거 입력 버튼 → 그 질문 카드와 입력란, ③은 열린 채', () => {
  const s = screen(fixture([{ name: '떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }]), fr);
  s.hs_next();
  // 2026-12-07 2차: 경로 질문이 단위 질문보다 먼저(예전: CN 뒤 마지막)
  for (const [id, value] of [['fr_processed_1', 'yes'], ['fr_packaging', 'yes'], ['fr_eu_purpose', 'yes'], ['fr_first_entry', 'yes'], ['fr_clearance', 'yes'], ['fr_plant', 'yes'], ['fr_character', 'yes'], ['fr_temp', 'yes']] as const) {
    assert.equal(s.card()!.id, id, `순서대로 ${id}`);
    s.choose(id, value); s.next();
  }
  assert.equal(s.card()!.id, 'fr_cn');
  s.choose('fr_cn', 'yes');
  assert.equal(s.card()!.id, 'fr_cn', '선택지를 눌러도 넘어가지 않아 아래 CN 코드·근거 입력란을 채울 수 있다');
  s.type('fr_cn_code', '1901 90 99');
  assert.equal(s.input.answers.fr_cn, 'yes', '처음 채우는 코드는 범위 선택을 지우지 않는다');
  assert.ok(s.next(), '근거가 비어도 다음으로 갈 수 있다(판정 대기)');
  // 2026-12-07 2차: CN 다음은 수입 연도 EU CN 조회 질문(마지막)
  assert.equal(s.card()!.id, 'fr_cn_exists'); assert.equal(s.last(), true, '마지막 질문은 ‘결과 보기’');
  s.choose('fr_cn_exists', 'yes');
  assert.ok(s.next()); assert.equal(s.stage(), 'result');
  const comp = s.rows().find((row) => row.id === 'eu_comp')!;
  assert.equal(comp.status, '판정 대기');
  const [need] = row_waiting_questions(comp, [], review_questions(fixture([{ name: '떡', animal: '없음' }, { name: '치즈 소스', animal: '있음' }]), 'fr', s.input.answers));
  assert.equal(need.target, 'input_fr_cn_basis');
  assert.equal(s.open('fr_processed_1'), false, '형식이 다른 대상은 무시'); assert.equal(s.card()!.id, 'fr_cn_exists'); // 2026-12-07 2차: 마지막 질문이 fr_cn_exists
  // 앞 질문으로 돌아가 본 뒤 결과의 버튼을 누른 경우
  s.open('q_fr_processed_1'); assert.equal(s.card()!.id, 'fr_processed_1');
  assert.ok(s.open(need.target));
  assert.deepEqual(s.to, { target: 'input_fr_cn_basis' }, '그 입력란으로 이동·초점');
  assert.equal(s.card()!.id, 'fr_cn'); assert.equal(s.stage(), 'result', '③은 닫히지 않는다');
  s.type('fr_cn_basis', '제20조 CN 목록 대조(가상)');
  assert.equal(s.rows().find((row) => row.id === 'eu_comp')!.status, '필수');
});

test('답변 수정: 답하지 않은 첫 질문, 모두 답했으면 첫 질문을 연다', () => {
  const s = screen(garnish());
  s.hs_next(); s.choose('animal_1', 'yes'); s.next(); s.choose('sg_meat_fat_1', 'no'); s.next(); s.choose('sg_egg_1', 'no'); s.next(); // 2026-12-05 가공란 규칙: 동물성 원료 ‘있음’이면 달걀 원료 질문(sg_egg_1)이 더해져 순번이 하나씩 늘었다.
  assert.equal(s.stage(), 'result');
  assert.ok(s.edit()); assert.deepEqual(s.to, { target: 'q_animal_1' }); assert.equal(s.card()!.id, 'animal_1');
  const t = screen(garnish());
  t.hs_next(); t.choose('animal_1', 'yes'); t.next(); t.choose('sg_meat_fat_1', 'no'); t.next(); t.choose('sg_egg_1', 'no'); t.next();
  t.previous(); t.previous(); t.choose('animal_1', 'unknown'); // 후속 질문이 사라졌다가
  t.choose('animal_1', 'yes'); // 다시 생기면 그 답은 비어 있다
  assert.equal(edit_target(review_questions(garnish(), 'sg', t.input.answers), t.input.answers), 'q_sg_meat_fat_1');
});
