"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { check_wording, type WordingState } from "./sfa_wording";
import { sfa_wording_store, type SfaWordingStore } from "./sfa_wording_store";

// 싱가포르 SFA 구성품별 질문 제목의 AI 공통 문구를 서버에 요청한다.
// - useSfaWordingStore: 열린 규제 화면(제품 탭 목록)에 하나. 진행 중 요청과 성공한 문구를 제품·구성품 간에 공유한다(sfa_wording_store.ts).
// - useSfaWording: 각 제품 검토가 쓴다. needed(지금 보이는 대상 질문이 있음)가 처음 참이 될 때 공통 요청을 시작한다.
// - 돌려주는 상태: 응답 전 waiting, 유효한 문구 ready, 서버 오류·시간 초과·검사 실패 failed.
export const wording_request_ms = 12_000;

async function get_wording(signal: AbortSignal) {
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

export function useSfaWordingStore() {
  const [store] = useState(() => sfa_wording_store(get_wording));
  useEffect(() => () => store.close(), [store]);
  return store;
}

export function useSfaWording(store: SfaWordingStore, needed: boolean): WordingState {
  const state = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useEffect(() => { if (needed) store.need(); }, [store, needed]);
  return state;
}
