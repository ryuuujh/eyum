// 싱가포르 ‘다음 질문’ 선택의 호출 순서(서버). 모델 호출 함수는 주입받아 자동 시험에서 모의 모델로 바꿀 수 있다.
//   열린 사실 없음 → done(질문 없이 다음 단계) · 키·모델 없음 → 기본 질문 · 시간 안에 호출 → 응답 검증(check_pick) → AI 질문 또는 기본 질문.
//   AI가 고른 사실·대상이 맞고 문장만 틀리면 그 사실·대상의 검토된 기본 질문(pick.wording = reviewed)을 쓴다.
// 기본 질문도 규칙·사실·출처가 연결된 질문이다(default_pick). 실패해도 필수 서류 판정은 답에서만 나오므로 바뀌지 않는다.
import { check_pick, default_pick, only_heating_question, open_facts, pick_input, pick_instructions, type FactSheet, type PickResult } from "./sg_rule_engine";

export const pick_timeout_ms = 10_000;
export type PickCaller = (request: { instructions: string; input: string }, signal: AbortSignal) => Promise<unknown>;

export async function resolve_pick(
  sheet: FactSheet, env: { key?: string; model?: string }, call: PickCaller, timeout_ms = pick_timeout_ms,
): Promise<PickResult> {
  const open = open_facts(sheet);
  if (!open.length) return { status: "done" };
  if (only_heating_question(open)) return { status: "ok", pick: default_pick(sheet)!, by: "default" };
  const fallback = (reason: string): PickResult => ({ status: "ok", pick: default_pick(sheet)!, by: "default", fallback: reason });
  if (!env.key?.trim()) return fallback("key_missing");
  if (!env.model?.trim()) return fallback("model_missing");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new Error("timeout")); }, timeout_ms);
  });
  try {
    const value = await Promise.race([call({ instructions: pick_instructions, input: pick_input(sheet) }, controller.signal), timeout]);
    const checked = check_pick(sheet, value);
    // 사실·대상은 AI 선택 그대로이고 문장만 검토된 기본 질문으로 바꾼 경우 by는 ai, fallback에 문장 거부 이유를 남긴다.
    if (!checked.ok) return fallback(`invalid_${checked.reason}`);
    return { status: "ok", pick: checked.pick, by: "ai", ...(checked.wording_reason ? { fallback: `wording_${checked.wording_reason}` } : {}) };
  } catch (error) {
    return fallback(error instanceof Error && error.message === "timeout" ? "timeout" : "api_error");
  } finally {
    clearTimeout(timer);
  }
}
