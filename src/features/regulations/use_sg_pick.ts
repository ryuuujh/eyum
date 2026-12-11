"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { check_pick, type FactSheet, type PickResult } from "./sg_rule_engine";
import { sg_pick_store, type PickState, type SgPickStore } from "./sg_pick_store";

// 싱가포르 ‘다음 질문’을 서버에 요청한다(/api/regulations/sg_next_question).
// - useSgPickStore: 열린 규제 화면(제품 탭 목록)에 하나. 키는 제품코드 + 사실표라 제품끼리 결과를 섞지 않는다.
// - useSgPick: 각 제품 검토가 쓴다. enabled(싱가포르·화면에 보임·열린 사실 있음)일 때 지금 사실표의 선택을 요청한다.
// - 서버 응답도 화면에서 다시 검사한다(AI 질문이 지금 사실표의 열린 사실·규칙·출처에 맞는지). 맞지 않으면 failed로 보고 기본 질문을 쓴다.
export const pick_request_ms = 12_000;

async function get_pick(sheet: FactSheet, signal: AbortSignal): Promise<PickResult> {
  const response = await fetch("/api/regulations/sg_next_question", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sheet: { v: sheet.v, targets: sheet.targets, known: sheet.known, heating_scope: sheet.heating_scope } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(pick_request_ms)]),
  });
  if (!response.ok) throw new Error("pick_unavailable");
  const body = await response.json() as PickResult;
  if (body?.status === "done") return body;
  if (body?.status !== "ok" || (body.by !== "ai" && body.by !== "default")) throw new Error("pick_invalid");
  // 기본 질문도 같은 검사를 거친다(대상·규칙·출처가 열린 사실에 맞아야 함).
  const checked = check_pick(sheet, body.pick);
  if (!checked.ok) throw new Error("pick_invalid");
  return { status: "ok", pick: checked.pick, by: body.by, ...(body.fallback ? { fallback: String(body.fallback).slice(0, 40) } : {}) };
}

export function useSgPickStore() {
  const [store] = useState(() => sg_pick_store(get_pick));
  useEffect(() => {
    store.open();
    return () => store.close();
  }, [store]);
  return store;
}

export function useSgPick(store: SgPickStore, key: string, sheet: FactSheet, enabled: boolean): PickState {
  const state = useSyncExternalStore(store.subscribe, () => store.state(key), () => store.state(key));
  useEffect(() => { if (enabled) store.need(key, sheet); }, [store, key, sheet, enabled]);
  return state;
}
