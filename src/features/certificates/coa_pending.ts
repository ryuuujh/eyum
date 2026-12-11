// 끝난 AI 번역(다른 화면에 가 있는 동안 끝나 아직 적용하지 않은 번역)을 이 브라우저에 적는 모양.
// 계정별로 나눈다 (PR #56 리뷰 ③, 2026-12-11 — 번역본 ID만으로 적어, 같은 브라우저에서 계정을 바꾸면 앞 계정의 끝난 AI 번역이
// 팀원 모두가 보는 번역본에 섞여 보였음). 계정 표시 없이 적힌 예전 기록은 누구 것인지 알 수 없어 보이지 않는다.
import type { DocBlock } from "./coa_document";

export type CoaPending = { blocks: DocBlock[]; model: string; at: string };
export type PendingRecord = { id: string; original_id: string; pending_only: true; user_id: string; translation_id: string; pending_ai: CoaPending };

/** 기록 키: 계정 ID와 번역본 ID를 함께 */
export const pending_key = (user_id: string, translation_id: string) => `pending:${user_id}:${translation_id}`;

/** 이 브라우저에 적힌 기록들 → 그 계정의 끝난 AI 번역 (번역본 ID → 번역) */
export function pending_of(rows: unknown[], user_id: string): Map<string, CoaPending> {
  return new Map(
    (rows as Partial<PendingRecord>[]).flatMap((row) =>
      row && row.pending_only === true && user_id && row.user_id === user_id && typeof row.translation_id === "string" && row.pending_ai ? [[row.translation_id, row.pending_ai] as const] : [],
    ),
  );
}
