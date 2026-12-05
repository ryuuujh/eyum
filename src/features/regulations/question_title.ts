// 질문 카드 제목과 그 아래 안내를 정한다(regulation_review.tsx 질문 카드·③ 미답 질문 버튼·저장 이력이 같은 규칙을 쓴다).
// 화면 컴포넌트 밖에 두어 자동 시험이 화면과 같은 코드로 ‘표시한 문장’과 ‘저장할 문구 출처’를 확인한다(PR #35 후속).
//   - 답한 질문은 답할 때 보인 문구(input.shown)를 그대로 보인다. 다시 열어도 같은 문장이고, 저장 이력도 이 문장이다.
//     기록이 없는 답(예전 초안)은 기본 제목이며 AI 문구를 추정하지 않는다.
//   - 미답 질문은 지금 고른 다음 질문이면: AI 선택 + AI 문장(의미 검증 통과) → AI 문장(source ai),
//     AI 선택 + 검토된 문구(pick.wording reviewed: 검토 문구만 쓰는 사실이거나 AI 문장이 검사를 통과하지 못함) → 기본 제목(source base),
//     기본 선택 → 기본 제목(source base). 그 밖의 질문은 기본 제목.
//   - source는 저장 이력의 문구 출처다. 앱이 검토된 문장을 보였다면 사실을 AI가 골랐어도 ‘AI 생성 문구’로 저장하지 않는다.
//   - 안내(notice)는 지금 ‘다음 질문’으로 고른 미답 질문에만 붙는다.
import type { Question, ReviewProduct } from "./screening";
import type { ReviewInput } from "./review_input";
import { shown_wording } from "./review_input";
import { target_of, type QuestionPick } from "./sg_rule_engine";

export type TitleView = { title: string; source: "ai" | "base"; notice: "ai" | "default" | null; pick?: QuestionPick; reviewed?: boolean; recorded?: boolean };
export type ChosenPick = { pick: QuestionPick; by: "ai" | "default" } | null;

export function question_title(
  item: Question, input: ReviewInput, chosen: ChosenPick, chosen_id: string | null, product: Pick<ReviewProduct, "parts" | "name">,
): TitleView {
  const recorded = shown_wording(input, item.id);
  if (recorded) return { title: recorded.text, source: recorded.by, notice: null, recorded: true };
  if (input.answers[item.id] !== undefined || !chosen || item.id !== chosen_id) return { title: item.title, source: "base", notice: null };
  if (chosen.by !== "ai") return { title: item.title, source: "base", notice: "default", pick: chosen.pick };
  // 검토된 문구를 쓰는 경우 제목은 화면의 기본 제목(완제품 이름 포함)이다.
  if (chosen.pick.wording !== "ai") return { title: item.title, source: "base", notice: "ai", pick: chosen.pick, reviewed: true };
  const index = product.parts.findIndex((_, at) => target_of(at) === chosen.pick.target);
  const name = index >= 0 ? product.parts[index].label : product.name;
  return { title: chosen.pick.question.replace("{대상}", () => name), source: "ai", notice: "ai", pick: chosen.pick };
}
