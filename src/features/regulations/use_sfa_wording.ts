"use client";

import { check_wording, type WordingState } from "./sfa_wording";
import { useRequests } from "./use_selected_screening";

// 싱가포르 SFA 구성품별 질문 제목의 AI 문구를 서버에 요청한다.
// - keys: 지금 화면에 보이는 sg_meat_fat_* 질문 ID(열린 제품, 싱가포르일 때만). 다시 그려도 같은 키는 한 번만 요청한다.
// - 제품을 바꾸거나 프랑스로 가거나 원료 답을 바꿔 질문이 사라지면 그 키의 요청을 취소하고, 늦게 온 응답은 버린다.
//   취소한 요청은 결과를 남기지 않으므로 실패로 보이지 않는다(screening_requests).
// - 돌려주는 상태: 응답 전 waiting, 유효한 문구 ready, 서버 오류·시간 초과·검사 실패 failed.
export const wording_request_ms = 12_000;

async function get_wording(_key: string, signal: AbortSignal) {
  const response = await fetch("/api/regulations/sfa_question_wording", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question_kind: "sg_meat_fat" }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(wording_request_ms)]),
  });
  if (!response.ok) throw new Error("wording_unavailable");
  const body = await response.json() as { status?: string; wording?: unknown };
  const checked = check_wording(body.wording);
  if (body.status !== "ok" || !checked.ok) throw new Error("wording_invalid");
  return checked.text;
}

export function useSfaWording(question_ids: readonly string[]) {
  const { results } = useRequests(question_ids, get_wording);
  return (question_id: string): WordingState => {
    const result = results.get(question_id);
    if (!result) return { status: "waiting" };
    return result.status === "ready" ? { status: "ready", wording: result.value } : { status: "failed" };
  };
}
