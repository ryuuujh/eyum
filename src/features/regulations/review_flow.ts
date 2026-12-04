// 규제 탭 검토의 진행 상태(제품별). 화면(regulation_review.tsx)과 시험이 같은 함수를 거친다.
//   - 단계: ① HS 코드 → ② 제품 특성 → ③ 체크리스트. reached는 지금까지 연 가장 뒤 단계이고, ‘새 검토 시작’ 전까지 줄지 않는다.
//     아직 열지 않은 단계는 제목·빈 박스도 그리지 않는다. view는 지금 보고 있는 단계로, 제품·국가를 바꿨다 돌아오면 이 단계로 복원한다
//     (예: 첫 질문의 ‘이전’으로 ①에 돌아가면 reached는 traits, view는 hs).
//   - 화면은 이 상태를 제품마다, 그 안에서 국가마다 따로 둔다. 처음 방문한 국가는 start_flow(①)부터 시작한다. 답은 국가 간에 공유한다.
//   - 질문: 한 카드에 한 질문(current)만 보인다. 질문 목록은 답·국가에 따라 다시 계산되므로 질문 ID로 위치를 기억하고,
//     그 질문이 목록에서 사라지면(국가 전환 등) 마지막으로 본 순번(index)을 목록 길이 안으로 줄여 쓴다.
//   - 이동 결과(to)는 화면이 할 스크롤 대상이다. 질문 사이 이동은 같은 카드 안에서만 바뀐다(card).
//   - AI 문구 응답·답 선택·글자 입력은 이 상태를 바꾸지 않는다. ‘다음’·‘이전’·HS의 ‘다음’·체크리스트의 질문 버튼만 바꾼다.
export type FlowStage = "hs" | "traits" | "result";
export type ReviewFlow = { reached: FlowStage; view: FlowStage; current: string | null; index: number };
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

const at = (flow: ReviewFlow, questions: FlowQuestion[], index: number, reached = flow.reached, view: FlowStage = "traits"): ReviewFlow =>
  ({ reached, view, current: questions[index]?.id ?? null, index });

// ①의 ‘다음’: HS 미등록·확인 전이어도 진행한다. 처음이면 첫 질문, 이미 연 적이 있으면 보던 질문으로 간다. 질문이 없으면 ③으로 간다.
export function next_from_hs(flow: ReviewFlow, questions: FlowQuestion[]): FlowMove {
  if (!questions.length) return { flow: { ...flow, reached: "result", view: "result" }, to: "result" };
  const index = flow.reached === "hs" ? 0 : current_index(flow, questions);
  return { flow: at(flow, questions, index, later(flow.reached, "traits")), to: "traits" };
}

// 질문 카드의 ‘다음’(마지막 질문은 ‘체크리스트 보기’). 지금 질문에 답이 없으면 움직이지 않는다(null).
// ‘모름’·‘확인할게요’도 답이다. 글자 입력(CN·근거·최저온도)은 비어 있어도 넘어가고, 그 판정은 ‘판정 대기’로 남는다.
// 그 국가의 ③을 처음 열 때 선택하지 않은 질문이 남아 있으면 ③ 대신 첫 미답 질문으로 안내한다(guide). 이미 연 ③은 그대로 연다.
export function next_question(flow: ReviewFlow, questions: FlowQuestion[], answers: Record<string, unknown>): FlowMove | null {
  const index = current_index(flow, questions);
  if (index < 0) return { flow: { ...flow, reached: "result", view: "result" }, to: "result" };
  if (!answers[questions[index].id]) return null;
  if (index + 1 < questions.length) return { flow: at(flow, questions, index + 1), to: "card" };
  const waiting = questions.findIndex((question) => !answers[question.id]);
  if (flow.reached !== "result" && waiting >= 0) return { flow: at(flow, questions, waiting), to: "card", guide: true };
  return { flow: at(flow, questions, index, "result", "result"), to: "result" };
}

export function is_last_question(flow: ReviewFlow, questions: FlowQuestion[]) {
  const index = current_index(flow, questions);
  return index >= 0 && index === questions.length - 1;
}

// 질문 카드의 ‘이전’. 첫 질문에서는 ① HS로 올라간다(연 단계와 답은 그대로).
export function previous_question(flow: ReviewFlow, questions: FlowQuestion[]): FlowMove {
  const index = current_index(flow, questions);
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
