// 규제 탭 검토의 진행 상태(제품별). 화면(regulation_review.tsx)과 시험이 같은 함수를 거친다.
//   - 단계: ① HS 코드 → ② 제품 특성 → ③ 체크리스트. reached는 지금까지 연 가장 뒤 단계이고, ‘새 검토 시작’ 전까지 줄지 않는다.
//     아직 열지 않은 단계는 제목·빈 박스도 그리지 않는다. view는 지금 보고 있는 단계로, 제품·국가를 바꿨다 돌아오면 이 단계로 복원한다
//     (예: 첫 질문의 ‘이전’으로 ①에 돌아가면 reached는 traits, view는 hs).
//   - 화면은 이 상태를 제품마다, 그 안에서 국가마다 따로 둔다. 처음 방문한 국가는 start_flow(①)부터 시작한다. 답은 국가 간에 공유한다.
//   - 질문: 한 카드에 한 질문(current)만 보인다. 질문 목록은 답·국가에 따라 다시 계산되므로 질문 ID로 위치를 기억하고,
//     그 질문이 목록에서 사라지면(국가 전환 등) 마지막으로 본 순번(index)을 목록 길이 안으로 줄여 쓴다.
//   - 이동 결과(to)는 화면이 할 스크롤 대상이다. 질문 사이 이동은 같은 카드 안에서만 바뀐다(card).
//   - AI 문구 응답·글자 입력은 이 상태를 바꾸지 않는다. ‘다음’·‘이전’·HS의 ‘다음’·체크리스트의 질문 버튼이 바꾸고,
//     답 변경으로 질문이 사라지면 방문 기록에서 그 질문을 뺀다(prune_trail).
//   - 방문 순서(trail, 2026-12-05 보완): AI가 다음 질문을 고르는 흐름(싱가포르, ordered)은 목록 순서와 실제로 연 순서가 다르다.
//     질문 번호(n/전체)·‘이전’·‘다음’은 trail로 정한다. 예: 목록 [A, B]에서 AI가 B를 먼저 고르면 B가 ‘질문 1/2’, B의 ‘이전’은 ①,
//     B에 답한 뒤 ‘다음’은 A(질문 2/2), A의 ‘이전’은 B. 미답이 남아 있으면 버튼은 ‘다음’이고, 필요한 답을 모두 마쳤을 때만 ‘체크리스트 보기’.
//     프랑스(목록 순서 흐름)는 예전처럼 목록 순번을 쓴다.
export type FlowStage = "hs" | "traits" | "result";
export type ReviewFlow = { reached: FlowStage; view: FlowStage; current: string | null; index: number; trail?: string[] };
export const start_flow: ReviewFlow = { reached: "hs", view: "hs", current: null, index: 0 };

// 화면이 이동 뒤 보여줄 위치. hs·traits·result는 단계 제목, card는 질문 카드(스크롤 없이 내용만 바뀜), target은 그 화면 요소 ID.
// guide: 그 국가의 체크리스트를 처음 열려 할 때 답하지 않은 질문이 남아 그 질문으로 안내했다는 표시.
export type FlowTarget = "hs" | "traits" | "result" | "card" | { target: string };
export type FlowMove = { flow: ReviewFlow; to: FlowTarget; guide?: true };

type FlowQuestion = { id: string; inputs?: { id: string }[] };
const order: FlowStage[] = ["hs", "traits", "result"];
const later = (a: FlowStage, b: FlowStage) => (order.indexOf(a) >= order.indexOf(b) ? a : b);

// 지금 카드에 보일 질문의 순번. 질문이 없으면 -1.
export function current_index(flow: ReviewFlow, questions: FlowQuestion[]) {
  if (!questions.length) return -1;
  const found = questions.findIndex((question) => question.id === flow.current);
  return found >= 0 ? found : Math.min(flow.index, questions.length - 1);
}

// 그릴 단계. 질문이 0개인 제품(또는 국가)에서 ②를 열었으면 곧바로 ③까지 보인다.
export function shown_stage(flow: ReviewFlow, questions: FlowQuestion[]): FlowStage {
  return flow.reached === "traits" && !questions.length ? "result" : flow.reached;
}

// 복원할 단계. ②를 보던 중 질문이 0개가 되면 ③을 본다.
export function view_stage(flow: ReviewFlow, questions: FlowQuestion[]): FlowStage {
  return flow.view === "traits" && !questions.length ? shown_stage(flow, questions) : flow.view;
}

// 지금 질문 목록 기준의 방문 기록: 목록에 없는 질문(답 변경으로 사라짐)과 중복을 빼고, 지금 질문이 빠져 있으면 끝에 붙인다.
export function visit_trail(flow: ReviewFlow, questions: FlowQuestion[]): string[] {
  const ids = new Set(questions.map((question) => question.id));
  const trail: string[] = [];
  for (const id of flow.trail ?? []) if (ids.has(id) && !trail.includes(id)) trail.push(id);
  const index = current_index(flow, questions);
  const current = index >= 0 ? questions[index].id : null;
  if (current && !trail.includes(current) && flow.reached !== "hs") trail.push(current);
  return trail;
}
// 답 변경 뒤: 사라진 질문을 방문 기록에서 뺀다(같으면 같은 객체).
export function prune_trail(flow: ReviewFlow, questions: FlowQuestion[]): ReviewFlow {
  if (!flow.trail?.length) return flow;
  const ids = new Set(questions.map((question) => question.id));
  const trail = flow.trail.filter((id) => ids.has(id));
  return trail.length === flow.trail.length ? flow : { ...flow, trail };
}
// 카드 위 질문 번호. ordered(싱가포르)면 방문 순서, 아니면 목록 순번.
export function question_position(flow: ReviewFlow, questions: FlowQuestion[], ordered: boolean): { no: number; total: number } {
  const index = current_index(flow, questions);
  if (!ordered || index < 0) return { no: index + 1, total: questions.length };
  return { no: visit_trail(flow, questions).indexOf(questions[index].id) + 1, total: questions.length };
}

const at = (flow: ReviewFlow, questions: FlowQuestion[], index: number, reached = flow.reached, view: FlowStage = "traits", trail?: string[]): ReviewFlow => {
  const id = questions[index]?.id ?? null;
  const base = trail ?? visit_trail(flow, questions);
  const next_trail = id && !base.includes(id) ? [...base, id] : base;
  return { reached, view, current: id, index, ...(next_trail.length ? { trail: next_trail } : {}) };
};
// 방문 기록에서 지금 질문 다음에 이미 연 질문(‘이전’으로 돌아온 경우). 없으면 -1.
function forward_index(flow: ReviewFlow, questions: FlowQuestion[]) {
  const trail = visit_trail(flow, questions);
  const index = current_index(flow, questions);
  if (index < 0) return -1;
  const next = trail[trail.indexOf(questions[index].id) + 1];
  return next ? questions.findIndex((question) => question.id === next) : -1;
}
const answered = (answers: Record<string, unknown>, id: string) => answers[id] !== undefined && answers[id] !== "";

// next_id(2026-12-05, 싱가포르): 미답 질문이 남아 있을 때 다음으로 열 질문(AI가 고른 다음 질문 또는 기본 질문). 없으면(undefined) 목록 순서대로 간다.
// 목록에 없거나 이미 답한 ID면 첫 미답 질문으로 간다.
function next_target(questions: FlowQuestion[], answers: Record<string, unknown>, next_id: string | null | undefined): number {
  if (next_id === undefined) return -1;
  const picked = questions.findIndex((question) => question.id === next_id && !answers[question.id]);
  return picked >= 0 ? picked : questions.findIndex((question) => !answers[question.id]);
}

// ①의 ‘다음’: HS 미등록·확인 전이어도 진행한다. 처음이면 첫 질문(next_id가 있으면 그 질문), 이미 연 적이 있으면 보던 질문으로 간다. 질문이 없으면 ③으로 간다.
// 처음: ②를 연 적이 없거나, 열었어도 질문 카드를 본 적이 없을 때(2026-12-06 보완: ③을 먼저 미리 봤거나 첫 질문을 고르는 중에 ②를 연 경우).
export function next_from_hs(flow: ReviewFlow, questions: FlowQuestion[], next_id?: string | null, answers: Record<string, unknown> = {}): FlowMove {
  if (!questions.length) return { flow: { ...flow, reached: "result", view: "result" }, to: "result" };
  const first = flow.reached === "hs" || (!flow.current && !flow.trail?.length);
  const picked = first ? next_target(questions, answers, next_id) : -1;
  const index = first ? Math.max(picked, 0) : current_index(flow, questions);
  // 처음 여는 ②: 방문 기록을 그 질문 하나로 시작한다(예전 ①의 기록이 남지 않게).
  return { flow: at(flow, questions, index, later(flow.reached, "traits"), "traits", first ? [] : undefined), to: "traits" };
}

// 질문 카드의 ‘다음’(마지막 질문은 ‘체크리스트 보기’). 지금 질문에 답이 없으면 움직이지 않는다(null).
// ‘모름’·‘확인할게요’도 답이다. 글자 입력(CN·근거·최저온도)은 비어 있어도 넘어가고, 그 판정은 ‘판정 대기’로 남는다.
// 그 국가의 ③을 처음 열 때 선택하지 않은 질문이 남아 있으면 ③ 대신 첫 미답 질문으로 안내한다(guide). 이미 연 ③은 그대로 연다.
// next_id가 있으면(싱가포르) 미답 질문이 남아 있는 동안 목록의 다음 칸 대신 그 질문으로 간다. 모두 답했으면 목록 순서대로 다시 보거나 ③으로 간다.
export function next_question(flow: ReviewFlow, questions: FlowQuestion[], answers: Record<string, unknown>, next_id?: string | null): FlowMove | null {
  const index = current_index(flow, questions);
  if (index < 0) return { flow: { ...flow, reached: "result", view: "result" }, to: "result" };
  if (!answers[questions[index].id]) return null;
  if (next_id !== undefined) {
    // 방문 순서 흐름(싱가포르): 필요한 답을 모두 마쳤으면 ③, 아니면 이미 연 다음 질문 → 고른 미답 질문 순서로 간다.
    if (questions.every((question) => answered(answers, question.id))) return { flow: at(flow, questions, index, "result", "result"), to: "result" };
    const forward = forward_index(flow, questions);
    if (forward >= 0) return { flow: at(flow, questions, forward), to: "card" };
    return { flow: at(flow, questions, next_target(questions, answers, next_id)), to: "card" };
  }
  const picked = next_target(questions, answers, next_id);
  if (picked >= 0) return { flow: at(flow, questions, picked), to: "card" };
  // AI가 순서를 고르는 흐름(next_id 전달)은 목록 순서와 답한 순서가 다르다. 모두 답했으면 남은 목록을 다시 돌지 않고 ③으로 간다.
  if (all_answered(questions, answers, next_id)) return { flow: at(flow, questions, index, "result", "result"), to: "result" };
  if (index + 1 < questions.length) return { flow: at(flow, questions, index + 1), to: "card" };
  const waiting = questions.findIndex((question) => !answers[question.id]);
  if (flow.reached !== "result" && waiting >= 0) return { flow: at(flow, questions, waiting), to: "card", guide: true };
  return { flow: at(flow, questions, index, "result", "result"), to: "result" };
}

// 버튼 이름 ‘체크리스트 보기’인지. 방문 순서 흐름(next_id 전달)은 필요한 답을 모두 마쳤을 때만, 목록 순서 흐름은 마지막 질문이거나 모두 답했을 때.
export function is_last_question(flow: ReviewFlow, questions: FlowQuestion[], answers: Record<string, unknown> = {}, next_id?: string | null) {
  const index = current_index(flow, questions);
  if (index < 0) return false;
  if (next_id !== undefined) return all_answered(questions, answers, next_id);
  return index === questions.length - 1;
}
// 다음 질문을 고르기 위해 AI 응답을 기다려야 하는지(방문 기록에 이미 연 다음 질문이 있으면 기다리지 않는다).
export function needs_pick(flow: ReviewFlow, questions: FlowQuestion[], answers: Record<string, unknown>) {
  return questions.some((question) => !answered(answers, question.id)) && forward_index(flow, questions) < 0;
}

function all_answered(questions: FlowQuestion[], answers: Record<string, unknown>, next_id?: string | null) {
  return next_id !== undefined && questions.length > 0 && questions.every((question) => answers[question.id] !== undefined && answers[question.id] !== "");
}

// 질문 카드의 ‘이전’. 첫 질문에서는 ① HS로 올라간다(연 단계와 답은 그대로).
// ordered(싱가포르): 방문 기록의 바로 앞 질문으로, 처음 연 질문이면 ①로 간다. 답은 그대로다.
export function previous_question(flow: ReviewFlow, questions: FlowQuestion[], ordered = false): FlowMove {
  const index = current_index(flow, questions);
  if (ordered && index >= 0) {
    const trail = visit_trail(flow, questions);
    const before = trail[trail.indexOf(questions[index].id) - 1];
    if (!before) return { flow: at(flow, questions, index, flow.reached, "hs"), to: "hs" };
    return { flow: at(flow, questions, questions.findIndex((question) => question.id === before)), to: "card" };
  }
  if (index <= 0) return { flow: at(flow, questions, Math.max(index, 0), flow.reached, "hs"), to: "hs" };
  return { flow: at(flow, questions, index - 1), to: "card" };
}

// 체크리스트의 질문·입력란 버튼(q_{질문} 또는 input_{입력})과 ‘답변 수정’: 그 질문을 카드에 열고 그 요소로 이동한다.
// 이미 ③을 열었으면 ③은 그대로 남는다. 목록에 없는 대상이면 움직이지 않는다(null).
export function open_target(flow: ReviewFlow, questions: FlowQuestion[], target: string): FlowMove | null {
  const index = target.startsWith("q_")
    ? questions.findIndex((question) => `q_${question.id}` === target)
    : target.startsWith("input_")
      ? questions.findIndex((question) => question.inputs?.some((input) => `input_${input.id}` === target))
      : -1;
  if (index < 0) return null;
  return { flow: at(flow, questions, index, later(flow.reached, "traits")), to: { target } };
}

// ‘답변 수정’이 열 질문: 답하지 않은 첫 질문, 모두 답했으면 첫 질문.
export function edit_target(questions: FlowQuestion[], answers: Record<string, unknown>) {
  const question = questions.find((item) => !answers[item.id]) ?? questions[0];
  return question ? `q_${question.id}` : null;
}
