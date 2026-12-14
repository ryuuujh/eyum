// [규제] 열린 규제 화면 하나가 쓰는 싱가포르 ‘다음 질문’ 요청 보관소.
//   - 키: 제품코드 + 사실표 서명(sheet_signature). 같은 제품·같은 사실 상태에서는 요청을 한 번만 보내고 결과를 다시 쓴다(한 질문에 중복 호출 없음).
//     제품코드가 키에 들어가므로 다른 제품의 결과를 섞어 쓰지 않는다(예전 공통 문구 캐시처럼 제품 간에 공유하지 않는다).
//   - 상태: 응답 전 waiting, 서버 응답 ready(AI 질문·기본 질문·done), 네트워크 오류·시간 초과·형식 오류 failed(화면은 기본 질문을 쓴다).
//   - 답을 바꿔 사실표가 달라지면 새 키로 요청한다. 예전 키의 진행 중 요청은 그대로 두고(되돌아오면 다시 씀) 화면을 닫을 때(close) 모두 취소한다.
import type { FactSheet, PickResult } from "./sg_rule_engine";

export type PickState = { status: "waiting" } | { status: "ready"; result: PickResult } | { status: "failed" };
export type PickLoad = (sheet: FactSheet, signal: AbortSignal) => Promise<PickResult>;
type Entry = { state: PickState; controller?: AbortController };

const waiting: PickState = { status: "waiting" };
const max_entries = 300;

export function sg_pick_store(load: PickLoad) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let closed = false;
  const notify = () => listeners.forEach((listener) => listener());

  function need(key: string, sheet: FactSheet) {
    if (closed || entries.has(key)) return;
    if (entries.size >= max_entries) {
      for (const [old, entry] of entries) if (entry.state.status !== "waiting") { entries.delete(old); break; }
    }
    const controller = new AbortController();
    const entry: Entry = { state: waiting, controller };
    entries.set(key, entry);
    const settle = (state: PickState) => {
      if (entries.get(key) !== entry) return;
      entries.set(key, { state });
      notify();
    };
    load(sheet, controller.signal).then((result) => settle({ status: "ready", result }), () => settle({ status: "failed" }));
  }

  return {
    need,
    state: (key: string): PickState => entries.get(key)?.state ?? waiting,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    // 화면을 닫을 때: 진행 중 요청을 취소하고 결과를 남기지 않는다(취소는 실패로 남기지 않음).
    close() {
      closed = true;
      for (const entry of entries.values()) entry.controller?.abort();
      entries.clear();
    },
    open() { closed = false; },
  };
}

export type SgPickStore = ReturnType<typeof sg_pick_store>;
