// 진행 초안 자동 저장 대기열. 초안(제품코드 × 수출국)마다 따로 돌고, 한 계정에 묶인다(계정이 바뀌면 dispose 후 새로 만든다).
//   - 선택 답·이동은 바로(choice_delay), 글자 입력은 잠시 모아(text_delay) 보낸다. 대기 중에 새 값이 오면 마지막 값만 보낸다.
//   - 한 초안에는 요청을 하나만 보낸다. 보내는 중에 바뀐 값은 응답 뒤에 이어서 보내므로 늦은 응답이 최신 값을 덮지 않는다.
//   - 실패하면 마지막 값을 들고 ‘failed’로 멈춘다. retry 또는 다음 변경이 다시 보낸다. 입력(화면 상태)은 그대로다.
//     화면을 다시 만들 때(제품 정보 다시 불러오기 등) 실패로 남은 값(unsent)이 DB 값보다 새 값이므로 화면이 그 값을 쓴다.
//   - 다른 창이 먼저 저장한 경우(conflict)에는 입력만 이어서 보관한다. 새 초안을 불러오기 전에는 재시도·종료 전송도 금지한다.
//   - 계정이 바뀌었다는 오류(AccountChangedError)나 dispose 뒤의 응답은 상태에 반영하지 않는다(세대 번호).
//   - dispose(화면에서 떨어짐·계정 전환)는 아직 보내지 않은 값을 한 번 보낸다. 보내는 중인 요청이 있으면 그 응답 뒤에 보낸다(순서 유지).
//     계정이 바뀌었으면 저장 모듈과 DB가 그 쓰기를 거절한다. 다시 만든 대기열의 settle은 이 마무리 전송이 끝날 때까지 기다린다.
//   - exit(새로고침·탭 닫기·다른 사이트로 이동): 보내지 않았거나 보내는 중인 값을 페이지가 닫혀도 끝까지 가는 요청(keepalive)으로 넘긴다.
//     keepalive 요청의 성공은 확인할 수 없으므로, 최신 값의 저장 성공을 아직 확인하지 못한 초안이 있으면 at_risk로 알려
//     화면이 ‘저장하지 않은 내용’ 확인을 띄우게 한다(저장이 끝난 초안만 있으면 0).
import { AccountChangedError } from "./storage";

export type SaveStatus = "idle" | "waiting" | "saving" | "saved" | "failed" | "conflict";
export type SaveState = { status: SaveStatus; saved_at?: string };
type Write<P> = (payload: P) => Promise<{ updated_at: string }>;
// 페이지를 떠날 때 쓰는 보내기. 넘겼으면 true(응답은 받지 못한다).
type Unload<P> = (payload: P) => boolean;
function draft_conflict(error: unknown) {
  const failure = error as { code?: string; message?: string } | null;
  return failure?.code === "40001" && failure.message === "draft_changed";
}
type Entry<P> = {
  write: Write<P>; unload?: Unload<P>; payload?: P; inflight?: P; exited?: P; request?: Promise<unknown>;
  timer?: ReturnType<typeof setTimeout>; sending: boolean; state: SaveState;
};

export type DraftSaver<P> = {
  schedule: (key: string, write: Write<P>, payload: P, kind: "choice" | "text", unload?: Unload<P>) => void;
  flush: (key: string) => void;
  retry: (key: string) => void;
  discard_conflict: (key: string) => void;
  // 다른 나라의 충돌을 복구할 때 내 나라의 미저장 값도 공통 질문만 갱신한다. 상태와 전송 여부는 유지한다.
  update_unsent: (key: string, payload: P) => void;
  state: (key: string) => SaveState;
  // 저장에 실패해 아직 DB에 없는 마지막 값(없으면 undefined).
  unsent: (key: string) => P | undefined;
  subscribe: (listener: () => void) => () => void;
  // 키가 prefix로 시작하는 초안의 대기·전송이 모두 끝나면 풀린다(실패로 멈춘 것은 기다리지 않는다).
  // 화면을 다시 만들 때(제품 정보 다시 불러오기 등) 보내던 초안이 끝난 뒤에 불러와, 저장 전 값으로 되돌아가지 않게 한다.
  settle: (prefix: string) => Promise<void>;
  exit: () => { at_risk: number };
  // 화면이 붙을 때 start, 떨어질 때 dispose. 개발 모드의 effect 두 번 실행에서도 다시 start한다.
  start: () => void;
  dispose: () => void;
};

// dispose 뒤 마무리 전송(대기열이 바뀌어도 남는다). 같은 화면을 다시 만들 때 이 전송이 끝난 뒤에 DB를 읽게 한다.
const finishing = new Set<Promise<unknown>>();
const track = (promise: Promise<unknown>) => {
  const done = promise.catch(() => {}).finally(() => finishing.delete(done));
  finishing.add(done);
};

export function create_draft_saver<P>({ choice_delay = 0, text_delay = 800 } = {}): DraftSaver<P> {
  const entries = new Map<string, Entry<P>>();
  const listeners = new Set<() => void>();
  let alive = true;
  let generation = 0;
  const idle: SaveState = { status: "idle" };
  const emit = () => { for (const listener of listeners) listener(); };
  const set_state = (entry: Entry<P>, state: SaveState) => { entry.state = state; emit(); };

  async function send(key: string) {
    const entry = entries.get(key);
    if (!alive || !entry || entry.sending || entry.payload === undefined || entry.state.status === "conflict") return;
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = undefined; }
    const payload = entry.payload;
    const sent_in = generation;
    entry.payload = undefined;
    entry.inflight = payload;
    entry.sending = true;
    set_state(entry, { ...entry.state, status: "saving" });
    try {
      const request = entry.write(payload);
      entry.request = request;
      const { updated_at } = await request;
      if (!alive || sent_in !== generation) return;
      entry.sending = false;
      entry.inflight = undefined;
      if (entry.payload !== undefined) {
        // 보내는 동안 새 값이 왔다: 지연이 남아 있으면 기다리고, 아니면 바로 이어서 보낸다.
        set_state(entry, { status: "waiting", saved_at: updated_at });
        if (!entry.timer) void send(key);
        return;
      }
      set_state(entry, { status: "saved", saved_at: updated_at });
    } catch (error) {
      if (!alive || sent_in !== generation) return;
      entry.sending = false;
      entry.inflight = undefined;
      if (error instanceof AccountChangedError) return;
      // 보낸 값보다 새 값이 없으면 보낸 값을 다시 보낼 값으로 둔다.
      if (entry.payload === undefined) entry.payload = payload;
      if (entry.timer) { clearTimeout(entry.timer); entry.timer = undefined; }
      set_state(entry, { status: draft_conflict(error) ? "conflict" : "failed", saved_at: entry.state.saved_at });
    }
  }

  return {
    schedule(key, write, payload, kind, unload) {
      if (!alive) return;
      const entry = entries.get(key) ?? { write, sending: false, state: idle };
      entries.set(key, entry);
      entry.write = write;
      entry.unload = unload;
      entry.payload = payload;
      if (entry.state.status === "conflict") return;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => { entry.timer = undefined; void send(key); }, kind === "text" ? text_delay : choice_delay);
      if (entry.state.status !== "saving") set_state(entry, { status: "waiting", saved_at: entry.state.saved_at });
    },
    flush(key) {
      // 보내는 중이면 남은 지연을 없애 응답 직후 바로 이어서 보내게 한다.
      const entry = entries.get(key);
      if (entry?.sending && entry.payload !== undefined && entry.timer) { clearTimeout(entry.timer); entry.timer = undefined; }
      void send(key);
    },
    retry(key) { void send(key); },
    discard_conflict(key) {
      if (entries.get(key)?.state.status !== "conflict") return;
      entries.delete(key);
      emit();
    },
    update_unsent(key, payload) {
      const entry = entries.get(key);
      if (entry && (entry.state.status === "failed" || entry.state.status === "conflict")) entry.payload = payload;
    },
    state(key) { return entries.get(key)?.state ?? idle; },
    unsent(key) {
      const entry = entries.get(key);
      return entry?.state.status === "failed" || entry?.state.status === "conflict" ? entry.payload : undefined;
    },
    settle(prefix) {
      const busy = () => [...entries].some(([key, entry]) => key.startsWith(prefix) && (entry.sending || entry.timer !== undefined));
      return new Promise((resolve) => {
        const check = () => { if (alive && busy()) return; listeners.delete(check); resolve(); };
        void Promise.all([...finishing]).then(() => { listeners.add(check); check(); });
      });
    },
    exit() {
      let at_risk = 0;
      for (const entry of entries.values()) {
        // 보내지 않은 값이 있으면 그 값, 없으면 보내는 중인 값(페이지가 닫히면 끊길 수 있다)을 넘긴다.
        const payload = entry.payload ?? (entry.sending ? entry.inflight : undefined);
        if (payload === undefined) continue;
        // 최신 값의 저장 성공을 아직 확인하지 못했다(넘겼더라도 성공 여부는 알 수 없다).
        at_risk += 1;
        if (entry.state.status === "conflict") continue;
        if (entry.exited !== payload && entry.unload?.(payload)) entry.exited = payload;
      }
      return { at_risk };
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    start() { alive = true; },
    dispose() {
      // 아직 보내지 않은 값을 한 번 보낸다(응답은 반영하지 않는다). 계정이 바뀌었으면 저장 모듈·DB가 거절한다.
      for (const entry of entries.values()) {
        if (entry.timer) clearTimeout(entry.timer);
        // 이미 보내는 중인 요청은 추가 대기값이 없어도 추적한다. 같은 초안을 다시 열 때 settle이 이 응답을 기다려,
        // DB의 예전 값(응답 전)을 화면에 복원하지 않는다. 다시 보내지는 않는다(요청 한 번).
        if (entry.sending && entry.request) track(entry.request);
        if (entry.payload === undefined || entry.state.status === "failed" || entry.state.status === "conflict") continue;
        const { write, payload } = entry;
        // 보내는 중이면 그 응답(성공·실패) 뒤에 마지막 값을 보낸다. 늦게 도착한 예전 값이 마지막 값을 덮지 않게 한다.
        const after = entry.sending && entry.request ? entry.request.catch(error => {
          if (draft_conflict(error) || error instanceof AccountChangedError) throw error;
        }) : Promise.resolve();
        track(after.then(() => write(payload)));
      }
      alive = false;
      generation += 1;
      entries.clear();
      emit();
    },
  };
}
