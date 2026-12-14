// 규제 화면 2안(2026-12-05 중간점검 선택, 2026-12-06 구현): 단계 탭과 검토 제품 전환의 규칙. 화면(selected_products.tsx·regulation_review.tsx)과 시험이 같은 함수를 거친다.
//   - 단계 탭 ① HS 코드 · ② 제품 특성 · ③ 체크리스트는 항상 보이고 처음부터 직접 누를 수 있다(open_step). 본문에는 고른 단계 하나만 그린다(flow.view).
//     ③을 여는 것은 보기만 바꾼다. 답·미답 질문·결과 이력은 그대로이고, 답에 의존하는 행은 ‘판정 대기’로 남는다.
//   - 검토한 적 있음(is_reviewed): 이 계정·국가에서 그 제품의 진행 상태가 ①을 지나 열린 적이 있을 때만. 드롭다운 목록에 있거나
//     상세 데이터·초안을 미리 읽었다는 이유로는 검토한 것이 되지 않는다(진행 상태가 없거나 ① 첫 화면 그대로면 처음 검토).
//   - 제품 전환(화면 안): 이 화면에서 사용자가 단계를 옮겼거나 드롭다운으로 제품을 한 번 바꾼 뒤면(carry) 지금 보던 단계를 기준으로,
//     검토한 제품은 같은 단계를, 처음 검토하는 제품은 ①을 연다. ②로 들어가면 질문·답은 그 제품의 것(그 제품의 현재 질문)이다.
//   - 이어서 검토(탭을 떠났다 돌아옴·새로고침·재로그인): 화면을 새로 열면 carry=false라, 처음 보이는 제품과 드롭다운으로 처음 고른 제품은
//     그 제품·국가에 저장된 마지막 단계·질문·답을 그대로 복원한다(enter_product → own). 그다음 전환부터는 보던 단계를 넘긴다(2026-12-06 보완).
//   - 전환 명령은 생긴 제품·국가를 함께 가진다. 진행 초안을 기다리는 동안 다른 제품이나 국가로 옮겼으면 그 명령은 버린다(entry_applies, 2026-12-06 보완).
//   - ②를 열었지만 아직 질문을 본 적이 없으면(③을 먼저 미리 본 경우 포함) 첫 질문은 ①의 ‘다음’과 같이 고른다(shown_flow). 싱가포르 AI가 고르는
//     중이면 ②는 바로 열고 ‘질문을 고르는 중’을 보이며, 응답(실패 시 기본 질문)이 오면 다시 누르지 않아도 그 질문을 보인다(2026-12-06 보완).
import { next_from_hs, type FlowMove, type FlowStage, type ReviewFlow } from "./review_flow";

export const steps: FlowStage[] = ["hs", "traits", "result"];
type StepQuestion = { id: string; inputs?: { id: string }[] };
const order: FlowStage[] = ["hs", "traits", "result"];
const later = (a: FlowStage, b: FlowStage) => (order.indexOf(a) >= order.indexOf(b) ? a : b);

// 이 국가에서 이 제품을 검토한 적이 있는지(진행 흔적이 있는 진행 상태).
export function is_reviewed(flow?: ReviewFlow | null): boolean {
  return !!flow && (flow.reached !== "hs" || flow.view !== "hs");
}
// ②에서 질문 카드를 실제로 본 적이 있는지. ③ 미리 보기·질문을 고르는 중 열린 ②만으로는 본 것이 아니다.
export function seen_question(flow: ReviewFlow): boolean {
  return !!flow.current || !!flow.trail?.length;
}

// 단계 탭으로 그 단계를 연다.
//   - ①: 보기만 ①로. ③: 보기만 ③으로(reached는 result). 답은 바꾸지 않는다.
//   - ②: 질문을 본 적이 있으면 그 제품의 현재 질문. 처음이면 ①의 ‘다음’과 같은 첫 질문(next_id). 첫 질문을 고르는 중(waiting_first)이면
//     질문 없이 ②만 연다(화면은 ‘질문을 고르는 중’을 보이고, 고르면 shown_flow가 그 질문을 보인다). 질문이 없는 제품은 ‘추가 질문 없음’ 카드.
export function open_step(flow: ReviewFlow, questions: StepQuestion[], stage: FlowStage, answers: Record<string, unknown> = {},
  next_id?: string | null, waiting_first = false): FlowMove {
  if (stage === "hs") return { flow: { ...flow, view: "hs" }, to: "hs" };
  if (stage === "result") return { flow: { ...flow, reached: "result", view: "result" }, to: "result" };
  if (!questions.length) return { flow: { ...flow, reached: later(flow.reached, "traits"), view: "traits" }, to: "traits" };
  if (!seen_question(flow)) {
    if (waiting_first) return { flow: { ...flow, reached: later(flow.reached, "traits"), view: "traits" }, to: "traits" };
    return next_from_hs(flow, questions, next_id, answers);
  }
  return { flow: { ...flow, view: "traits" }, to: "traits" };
}

// ②에 보일 진행 상태. 질문을 본 적 없이 ②를 열었으면 첫 질문(next_id, ①의 ‘다음’과 같은 규칙)을 고른 상태로 보이고,
// 고르는 중이면 null(화면은 ‘질문을 고르는 중’). 이 값은 답하거나 이동할 때 진행 상태로 확정한다(화면의 change_input·카드 버튼).
export function shown_flow(flow: ReviewFlow, questions: StepQuestion[], answers: Record<string, unknown>,
  next_id: string | null | undefined, waiting_first: boolean): ReviewFlow | null {
  if (flow.view !== "traits" || !questions.length || seen_question(flow)) return flow;
  if (waiting_first) return null;
  return next_from_hs(flow, questions, next_id, answers).flow;
}

// 화면 안 이동 기록. carry: 이 화면에서 사용자가 단계를 옮겼거나 드롭다운으로 제품을 바꾼 적이 있음, stage: 지금 열린 제품에서 보이는 단계.
export type ScreenNav = { carry: boolean; stage: FlowStage };
export const start_nav: ScreenNav = { carry: false, stage: "hs" };
export function note_view(nav: ScreenNav, stage: FlowStage): ScreenNav {
  return nav.stage === stage ? nav : { ...nav, stage };
}
export function note_user_step(nav: ScreenNav, stage?: FlowStage): ScreenNav {
  return { carry: true, stage: stage ?? nav.stage };
}
// 답·글자 입력을 바꾸는 것도 이 화면에서 작업한 것이다(2026-12-06 2차 보완). 화면을 열 때 자동 선택된 제품에서 답을 고친 뒤 다른 제품을
// 고르면 보던 단계를 넘긴다. 목록·초안을 불러오는 것은 작업이 아니다(이 함수는 사용자가 답을 바꿀 때만 부른다).
export function note_user_edit(nav: ScreenNav): ScreenNav {
  return nav.carry ? nav : { ...nav, carry: true };
}
// 다른 제품을 고를 때 넘길 기준 단계. null이면 그 제품의 저장된 단계를 복원한다(이어서 검토).
export function switch_stage(nav: ScreenNav): FlowStage | null {
  return nav.carry ? nav.stage : null;
}
// 드롭다운으로 제품을 고른다: 이번 전환의 기준 단계(switch_stage)를 정하고, 그다음 전환부터는 보던 단계를 넘긴다.
// 화면을 새로 연 뒤 처음 고른 제품은 자기 초안을 복원하고(이어서 검토), 그 제품에서 다른 제품으로 바꾸면 그 제품에서 보던 단계를 넘긴다.
export function pick_product(nav: ScreenNav): { stage: FlowStage | null; nav: ScreenNav } {
  return { stage: switch_stage(nav), nav: nav.carry ? nav : { ...nav, carry: true } };
}

// 전환해 들어간 제품이 열 단계. own: 그 제품의 진행 상태(저장된 단계·질문)를 그대로 보인다.
export function enter_product(flow: ReviewFlow | undefined, stage: FlowStage | null): FlowStage | "own" {
  if (!is_reviewed(flow)) return "hs";
  return stage ?? "own";
}

// 제품 전환 명령. country: 명령이 생길 때의 수출국. seq: 화면이 매기는 순번(가장 최근 명령만 유효).
export type EnterCommand = { seq: number; code: string; country: string | null; stage: FlowStage | null };
// 진행 초안을 기다리는 동안 보관한 전환 명령을 지금 적용해도 되는지. 그 제품이 지금도 열려 있고(active), 명령이 생긴 국가가 지금 국가이고,
// 그 뒤로 이 제품에 새 전환 명령이 없을 때(latest)만. 아니면 버리고 불러온 진행 상태를 그대로 보인다(다른 국가 초안을 바꾸지 않는다).
export function entry_applies(command: EnterCommand | null, now: { code: string; country: string; active: boolean; latest?: EnterCommand | null }): boolean {
  if (!command || !now.active) return false;
  if (command.code !== now.code || command.country !== now.country) return false;
  return now.latest === undefined || (!!now.latest && now.latest.seq === command.seq);
}

// 국가를 바꾸면(한 번이라도 떠나면) 그 전에 낸 전환 명령은 만료된다(2026-12-06 2차 보완). 싱가포르 → 프랑스 → 싱가포르로 돌아와도
// 처음의 명령은 되살아나지 않고, 늦게 도착한 초안은 저장된 단계·질문·답 그대로 보인다.
export function expire_entry<T>(entry: T | null, from: string | null | undefined, to: string | null | undefined): T | null {
  return from === to ? entry : null;
}

// ②에 고른 첫 질문 카드가 실제로 보이는 동안(visible: 열린 제품·국가이고 초안을 다 불러옴) 진행 상태에 기록할 값. 아니면 null.
// 기록하면 그 질문 ID·방문 위치가 자동 임시 저장되어, 답하기 전에 새로고침해도 실제로 봤던 질문을 복원한다(2026-12-06 2차 보완).
// ‘질문을 고르는 중’만 보일 때(shown이 null)와 이미 본 질문이 있을 때(shown === flow)는 기록하지 않는다. 답·답변 당시 문구는 바꾸지 않는다.
export function shown_to_record(flow: ReviewFlow, shown: ReviewFlow | null, visible: boolean): ReviewFlow | null {
  return visible && flow.view === "traits" && shown && shown !== flow ? shown : null;
}

// 진행 초안을 불러온 직후의 국가별 진행 상태. 불러오는 동안 보관한 전환 명령이 지금도 유효하면(entry_applies) 그 위에 적용하고,
// 아니면 불러온 진행 상태를 그대로 쓴다(그 국가에 저장된 단계·질문·답을 복원).
export function loaded_flows<T extends Partial<Record<string, ReviewFlow>>>(flows: T, pending: EnterCommand | null,
  now: { code: string; country: string; active: boolean; latest?: EnterCommand | null }): T {
  return pending && entry_applies(pending, now) ? entered_flows(flows, now.country, pending.stage) : flows;
}

// 국가별 진행 상태에 제품 전환을 적용한다(같으면 같은 객체). 검토한 제품은 ①을 지나 열린 적이 있으므로 ②로 들어갈 때 첫 질문을 고를 필요가 없다
// (그 제품의 현재 질문, 아직 질문을 본 적이 없으면 화면이 shown_flow로 첫 질문을 고른다). 처음 검토하는 제품은 진행 상태가 있으면 ①로, 없으면 그대로(① 첫 화면) 둔다.
export function entered_flows<T extends Partial<Record<string, ReviewFlow>>>(flows: T, country: string, stage: FlowStage | null): T {
  const flow = flows[country];
  const target = enter_product(flow, stage);
  if (target === "own" || !flow || flow.view === target) return flows;
  return { ...flows, [country]: open_step(flow, [], target).flow };
}
