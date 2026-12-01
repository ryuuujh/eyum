// 규제 검토 입력(선택 답 + 글자 입력)의 변경 함수. 화면과 시험이 같은 함수를 거친다.
//   - 선택 답: apply_answer(sfa_meat_fat.ts)가 의존 답을 비운다. 온도 선택이 바뀌면 그 단위의 최저온도 입력도 비운다.
//   - 글자 입력: CN 코드를 바꾸거나 대조 근거를 지우면 그 단위의 CN 범위 선택을 비운다(이전 대조 결과가 남지 않게).
import { fr_choices_cleared_by_text, fr_texts_cleared_by_choice } from "./eu_composite";
import type { Answer, Answers, Texts } from "./screening";
import { apply_answer } from "./sfa_meat_fat";

export type ReviewInput = { answers: Answers; texts: Texts };
export const empty_input: ReviewInput = { answers: {}, texts: {} };

function without<T extends object>(record: T, keys: string[]): T {
  if (!keys.some((key) => key in record)) return record;
  const next = { ...record } as Record<string, unknown>;
  for (const key of keys) delete next[key];
  return next as T;
}

export function apply_choice(input: ReviewInput, id: string, value: Answer): ReviewInput {
  const answers = apply_answer(input.answers, id, value);
  if (answers === input.answers) return input;
  return { answers, texts: without(input.texts, fr_texts_cleared_by_choice(id)) };
}

export function apply_text(input: ReviewInput, id: string, value: string): ReviewInput {
  const previous = input.texts[id];
  if ((previous ?? "") === value) return input;
  return {
    answers: without(input.answers, fr_choices_cleared_by_text(id, previous, value)),
    texts: { ...input.texts, [id]: value },
  };
}
