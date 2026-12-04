// [규제] 열린 규제 화면 하나(제품 탭 목록)가 함께 쓰는 SFA 공통 질문 문구 요청.
// 모델이 돌려주는 문구는 구성품 이름이 없는 공통 문구({구성품} 자리표시자)라서,
// 대상 질문이 처음 생길 때 한 번만 요청하고 진행 중인 요청과 성공한 문구를 모든 제품·구성품이 공유한다.
// 구성품 이름은 각 질문에 표시할 때만 넣는다(sfa_wording.ts question_title).
// - 제품·국가를 바꾸거나 질문이 사라져도 진행 중인 요청은 취소하지 않는다(다른 제품 질문에도 같은 문구를 쓰기 때문).
// - 실패하면 이 화면에서는 다시 요청하지 않고 기본 질문과 실패 안내를 쓴다. 화면을 다시 열면 새로 요청한다.
// - 화면을 닫을 때(close) 진행 중이면 취소하고 처음 상태로 돌린다. 취소는 실패로 남기지 않는다.
import type { WordingState } from "./sfa_wording";

export type WordingLoad = (signal: AbortSignal) => Promise<string>;
type Inner =
  | { status: "idle" }
  | { status: "pending"; controller: AbortController }
  | { status: "ready"; wording: string }
  | { status: "failed" };

export function sfa_wording_store(load: WordingLoad) {
  let inner: Inner = { status: "idle" };
  let view: WordingState = { status: "waiting" };
  const listeners = new Set<() => void>();

  function set(next: Inner) {
    inner = next;
    view = next.status === "ready" ? { status: "ready", wording: next.wording }
      : next.status === "failed" ? { status: "failed" } : { status: "waiting" };
    listeners.forEach((notify) => notify());
  }

  // 대상 질문이 보이는 화면이 부른다. 처음 한 번만 요청을 시작한다.
  function need() {
    if (inner.status !== "idle") return;
    const controller = new AbortController();
    set({ status: "pending", controller });
    const current = () => inner.status === "pending" && inner.controller === controller;
    load(controller.signal).then(
      (wording) => { if (current()) set({ status: "ready", wording }); },
      () => { if (current()) set({ status: "failed" }); },
    );
  }

  function close() {
    if (inner.status !== "pending") return;
    inner.controller.abort();
    set({ status: "idle" });
  }

  return {
    need, close,
    snapshot: () => view,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

export type SfaWordingStore = ReturnType<typeof sfa_wording_store>;
