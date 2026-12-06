// 질문 카드 제목과 그 아래 안내를 정한다(regulation_review.tsx 질문 카드·③ 미답 질문 버튼·저장 이력이 같은 규칙을 쓴다).
// 화면 컴포넌트 밖에 두어 자동 시험이 화면과 같은 코드로 ‘표시한 문장’과 ‘저장할 문구 출처’를 확인한다(PR #35 후속).
//   - 편집 화면(question_title)은 언제나 지금 제품 정보로 제목을 만든다(2026-12-06 보완). 같은 이름 구성품의 번호(‘1번’)는 제품 관리의
//     현재 순서이므로, 순서가 바뀐 뒤 답한 질문을 다시 열면 그 구성품(질문 ID = 구성품 ID)의 지금 번호가 보인다.
//       · 기본 문구로 답한 질문 → 지금 기본 제목(source base).
//       · AI 문구로 답한 질문 → 기록의 대상 자리 템플릿(input.shown.template) + 지금 그 구성품 이름(source ai).
//       · 템플릿이 없는 AI 기록(2026-12-05 초안)·기록이 없는 답(예전 초안) → 지금 기본 제목. 과거 AI 문장을 추정하거나 저장 문장의 번호를 바꿔 쓰지 않는다.
//     저장된 문장 전체를 정규식으로 고치지 않으므로 사용자 이름 안의 ‘1번’·괄호는 그대로다.
//   - 저장 이력(history_title)은 답한 순간의 문장(input.shown.text)을 그대로 쓴다. 순서만 바뀌거나 질문을 다시 열기만 하면 기록은 바뀌지 않고,
//     답을 실제로 바꿀 때만 그때 편집 화면에 보인 제목·출처로 기록된다(review_input.ts apply_choice). 기록이 없으면 지금 기본 제목(unrecorded).
//   - 미답 질문은 지금 고른 다음 질문이면: AI 선택 + AI 문장(의미 검증 통과) → AI 문장(source ai),
//     AI 선택 + 검토된 문구(pick.wording reviewed: 검토 문구만 쓰는 사실이거나 AI 문장이 검사를 통과하지 못함) → 기본 제목(source base),
//     기본 선택 → 기본 제목(source base). 그 밖의 질문은 기본 제목.
//   - source는 저장 이력의 문구 출처다. 앱이 검토된 문장을 보였다면 사실을 AI가 골랐어도 ‘AI 생성 문구’로 저장하지 않는다.
//   - 안내(notice)는 지금 ‘다음 질문’으로 고른 미답 질문에만 붙는다.
import type { Question, ReviewProduct } from "./screening";
import type { ReviewInput } from "./review_input";
import { shown_wording } from "./review_input";
import { question_fact, target_of, type QuestionPick } from "./sg_rule_engine";

// template: AI 문장의 대상 자리 템플릿(답할 때 함께 기록해 순서가 바뀌어도 지금 번호로 다시 만든다).
export type TitleView = {
  title: string; source: "ai" | "base"; notice: "ai" | "default" | null; pick?: QuestionPick; reviewed?: boolean; recorded?: boolean; template?: string;
};
export type ChosenPick = { pick: QuestionPick; by: "ai" | "default" } | null;

export function question_title(
  item: Question, input: ReviewInput, chosen: ChosenPick, chosen_id: string | null, product: Pick<ReviewProduct, "parts" | "name">,
): TitleView {
  const recorded = shown_wording(input, item.id);
  if (recorded) {
    const at = recorded.by === "ai" && recorded.template ? question_fact(product, item.id) : null;
    if (at && recorded.template) return { title: fill(recorded.template, target_name(product, at.target)), source: "ai", notice: null, recorded: true, template: recorded.template };
    return { title: item.title, source: "base", notice: null, recorded: true };
  }
  if (input.answers[item.id] !== undefined || !chosen || item.id !== chosen_id) return { title: item.title, source: "base", notice: null };
  if (chosen.by !== "ai") return { title: item.title, source: "base", notice: "default", pick: chosen.pick };
  // 검토된 문구를 쓰는 경우 제목은 화면의 기본 제목(완제품 이름 포함)이다.
  if (chosen.pick.wording !== "ai") return { title: item.title, source: "base", notice: "ai", pick: chosen.pick, reviewed: true };
  return { title: fill(chosen.pick.question, target_name(product, chosen.pick.target)), source: "ai", notice: "ai", pick: chosen.pick, template: chosen.pick.question };
}

// 저장 이력에 남길 질문 문장: 답한 순간의 문장 그대로. 기록이 없으면(미답·예전 초안) 지금 화면 제목.
export function history_title(
  item: Question, input: ReviewInput, chosen: ChosenPick, chosen_id: string | null, product: Pick<ReviewProduct, "parts" | "name">,
): string {
  return shown_wording(input, item.id)?.text ?? question_title(item, input, chosen, chosen_id, product).title;
}

// 대상(c1·c2 … 또는 완제품)의 지금 이름. 구성품은 제품 관리 현재 순서의 번호 붙은 이름(screening.ts label), 완제품은 제품 이름.
function target_name(product: Pick<ReviewProduct, "parts" | "name">, target: string) {
  const index = product.parts.findIndex((_, at) => target_of(at) === target);
  return index >= 0 ? product.parts[index].label : product.name;
}
// 대상 자리만 채운다(이름 안의 $·괄호·숫자를 그대로 두도록 함수로 바꾼다).
const fill = (template: string, name: string) => template.replace("{대상}", () => name);
