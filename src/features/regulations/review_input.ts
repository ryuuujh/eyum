// 규제 검토 입력(선택 답 + 글자 입력)의 변경 함수. 화면과 시험이 같은 함수를 거친다.
//   - 선택 답: apply_answer(sfa_meat_fat.ts)가 의존 답을 비운다. 온도 선택이 바뀌면 그 단위의 최저온도 입력도 비운다.
//   - 글자 입력: CN 코드를 바꾸거나 대조 근거를 지우면 그 단위의 CN 범위 선택을 비운다(이전 대조 결과가 남지 않게).
//   - 답할 때 보인 질문 문구(shown, 2026-12-05 보완): 선택 답이 실제로 바뀔 때 그 순간 화면 제목(AI 문구 또는 기본 문구)을 질문 ID에 남긴다.
//     같은 답을 다시 고르거나 질문을 다시 열기만 하면 기존 기록을 유지한다. 의존 답이 비워지면(선행 답 변경·CN 변경) 그 문구도 함께 지운다.
//     질문 ID는 안정적인 사실·구성품 ID(구성품 질문)나 완제품 질문 ID라 같은 이름 구성품끼리 섞이지 않는다.
import { fr_choices_cleared_by_text, fr_texts_cleared_by_choice } from "./eu_composite";
import type { Answer, Answers, Texts } from "./screening";
import { apply_answer } from "./sfa_meat_fat";

// by: ai = 의미 검증을 통과한 AI 문장, base = 기본(검토된) 문장
// text: 답한 순간 화면에 보인 문장 그대로(저장 이력용). 순서가 바뀌어도 고치지 않는다.
// template(2026-12-06 보완, AI 문장만): 대상 자리({대상})를 비운 AI 문장. 편집 화면은 이것과 지금 제품 정보(구성품 ID → 현재 번호 붙은 이름)로 제목을 다시 만든다.
//   없으면(기본 문장, 2026-12-05 초안) 편집 화면은 지금 기본 제목을 쓴다(question_title.ts).
export type ShownWording = { text: string; by: "ai" | "base"; template?: string };
export type Shown = Partial<Record<string, ShownWording>>;
export type ReviewInput = { answers: Answers; texts: Texts; shown?: Shown };
export const empty_input: ReviewInput = { answers: {}, texts: {} };

// 답한 질문의 기록 문구(답이 없으면 기록도 쓰지 않는다). 화면 제목·저장 이력이 같은 함수를 쓴다.
export function shown_wording(input: ReviewInput, id: string): ShownWording | undefined {
  return input.answers[id] !== undefined ? input.shown?.[id] : undefined;
}
// 답이 남아 있는 질문의 문구만 남긴다(같으면 같은 객체).
export function keep_shown(shown: Shown | undefined, answers: Answers): Shown | undefined {
  if (!shown) return shown;
  const ids = Object.keys(shown);
  if (ids.every((id) => answers[id] !== undefined)) return shown;
  const next: Shown = {};
  for (const id of ids) if (answers[id] !== undefined) next[id] = shown[id];
  return next;
}
// 저장할 문구 기록의 형태(대상 자리 템플릿은 AI 문장에만 둔다)
export const recorded_wording = ({ text, by, template }: ShownWording): ShownWording =>
  by === "ai" && typeof template === "string" && template.includes("{대상}") ? { text, by, template } : { text, by };
const with_shown = (answers: Answers, texts: Texts, shown: Shown | undefined): ReviewInput =>
  shown && Object.keys(shown).length ? { answers, texts, shown } : { answers, texts };

function without<T extends object>(record: T, keys: string[]): T {
  if (!keys.some((key) => key in record)) return record;
  const next = { ...record } as Record<string, unknown>;
  for (const key of keys) delete next[key];
  return next as T;
}

// wording: 답하는 순간 화면에 보인 질문 문구. 없으면(시험·복원) 그 질문의 예전 기록을 지운다(다른 답의 문구로 남지 않게).
export function apply_choice(input: ReviewInput, id: string, value: Answer, wording?: ShownWording): ReviewInput {
  const answers = apply_answer(input.answers, id, value);
  if (answers === input.answers) return input;
  const shown: Shown = { ...keep_shown(input.shown, answers) };
  if (wording) shown[id] = recorded_wording(wording); else delete shown[id];
  return with_shown(answers, without(input.texts, fr_texts_cleared_by_choice(id)), shown);
}

export function apply_text(input: ReviewInput, id: string, value: string): ReviewInput {
  const previous = input.texts[id];
  if ((previous ?? "") === value) return input;
  const answers = without(input.answers, fr_choices_cleared_by_text(id, previous, value));
  return with_shown(answers, { ...input.texts, [id]: value }, keep_shown(input.shown, answers));
}
