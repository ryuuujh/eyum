// 내 검토 이력 한 건 삭제의 판단(2026-12-10, 보완). 화면(review_history.tsx)과 회귀 시험(tests/regulations_history_delete_test.mts)이 같은 함수를 쓴다.
//   1. 확인한 버전만 삭제한다. 변경된 이력은 다시 열어 확인받는다. 0건이면 이미 삭제됐거나 현재 계정에 삭제 권한이 없다.
//   2. 삭제 요청이 실패하면(응답만 잃었을 수도 있다) 그 ID를 다시 조회한다.
//      없으면 지워진 것(‘삭제함’), 아직 있으면 ‘그대로’(상세에서 다시 시도), 조회까지 실패하면 ‘확인 못함’.
//   3. 지워졌으면 서버에서 최신 목록을 다시 읽는다(최근 200건, 다른 창에서 그사이 저장한 이력 포함). 목록 조회가 실패하면 items는 null.
// 계정이 바뀌어 끝난 요청(AccountChangedError)은 그대로 던진다(화면이 새로 만들어진다).
import { AccountChangedError, type ResultSummary, type ReviewStore } from "./storage";

export type DeleteOutcome =
  | { status: "deleted"; already: boolean; items: ResultSummary[] | null; seq?: number }
  | { status: "kept" }
  | { status: "changed" }
  | { status: "unknown" };

export const delete_texts = {
  button: "이력 삭제",
  confirm: (title: string) => `이력 ‘${title}’을 삭제할까요?`,
  scope: "팀 보관함에서 이력 한 건만 지워요. 이 이력의 변경 기록도 함께 삭제돼요. 진행 중인 검토와 증빙 파일은 그대로예요.",
  deleting: "삭제하는 중이에요.",
  changed: "다른 사용자가 이력을 변경해 삭제하지 않았어요. 최신 내용을 확인한 뒤 다시 삭제해 주세요.",
  no_version: "이력 버전을 확인할 수 없어 삭제할 수 없어요. 이력을 다시 열어 주세요.",
  failed: "이력을 삭제하지 못했어요. 이력은 그대로 있어요.",
  unknown: "삭제 결과를 확인하지 못했어요. 다시 시도하면 삭제 여부를 다시 확인해요.",
  done: (title: string) => `이력 ‘${title}’을 삭제했어요.`,
  // 이미 없음: 목록을 다시 읽었을 때만 ‘새로 불러왔어요’. 다시 읽지 못했으면 앞 문장만(목록 칸에 ‘목록을 불러오지 못했어요’·‘다시 시도’).
  gone: "이 이력은 이미 삭제됐거나 삭제 권한이 없어요. 목록을 새로 불러왔어요.",
  gone_unloaded: "이 이력은 이미 삭제됐거나 삭제 권한이 없어요.",
  list_failed: "목록을 불러오지 못했어요.",
};

// 삭제가 끝난 뒤 목록 화면에 보일 것(3차 보완). notice: 목록 위 안내, items: 보일 목록(null이면 ‘목록을 불러오지 못했어요’·‘다시 시도’),
// after_reload: ‘다시 시도’로 목록을 읽는 데 성공했을 때 바꿔 보일 안내.
export function delete_view(outcome: Extract<DeleteOutcome, { status: "deleted" }>, title: string) {
  if (!outcome.already) return { notice: delete_texts.done(title), items: outcome.items, after_reload: null };
  return outcome.items ? { notice: delete_texts.gone, items: outcome.items, after_reload: null }
    : { notice: delete_texts.gone_unloaded, items: null, after_reload: delete_texts.gone };
}

const passthrough = (error: unknown) => { if (error instanceof AccountChangedError) throw error; };

// begin_read: 목록 조회를 시작하기 직전(삭제가 끝난 뒤)에 순번을 받는다(list_sync). 결과의 seq로 응답 순서를 맞춘다.
export async function delete_and_reload(store: ReviewStore, id: string, expected_version: string, begin_read?: () => number): Promise<DeleteOutcome> {
  let already: boolean;
  try {
    already = !(await store.delete_result(id, expected_version));
  } catch (error) {
    passthrough(error);
    if ((error as { code?: string })?.code === "40001") return { status: "changed" };
    try {
      const latest = await store.get_result(id);
      if (latest) return { status: latest.archive_version === expected_version ? "kept" : "changed" };
      already = false;
    } catch (check) {
      passthrough(check);
      return { status: "unknown" };
    }
  }
  let items: ResultSummary[] | null = null;
  const seq = begin_read?.();
  try {
    items = await store.list_results();
  } catch (error) {
    passthrough(error);
  }
  return seq === undefined ? { status: "deleted", already, items } : { status: "deleted", already, items, seq };
}

// 목록 응답 순서 맞추기(2026-12-10 4차). 목록 조회마다 시작 순번을 받아, 이미 보인 것보다 나중에 시작한 조회의 응답만 보인다.
// 삭제 조회(delete_and_reload의 목록)는 삭제가 끝나고 목록 조회를 시작하기 직전에 순번을 받는다(begin_read). 그래서 삭제 중에
// 창을 다시 열어 시작한 목록 조회(지운 항목이 아직 있을 수 있음)보다 나중 순번이다.
// 삭제가 겹치면(다른 삭제가 진행 중일 때 시작했거나, 진행 중에 다른 삭제가 시작됨) 그 삭제의 목록은 다른 삭제 전의 서버 상태일 수 있다.
// 목록은 최근 200건까지라 지운 항목을 빼기만 하면 모자란다(202건에서 둘을 지우면 199건). 그래서
//   apply: 혼자 진행한 삭제 → 그 목록을 보인다(순번이 최신일 때)
//   filter: 다른 삭제가 아직 진행 중 → 지금 목록에서 지운 항목만 뺀다
//   refresh: 겹친 삭제 중 마지막으로 끝남 → 서버에서 목록을 새로 읽어 보인다
export type DeleteTicket = { epoch: number; alone: boolean };
export function list_sync() {
  let counter = 0, applied = 0, pending = 0, epoch = 0;
  return {
    begin_read: () => ++counter,
    // 이 순번의 응답을 보여도 되면 true(보인 것으로 기록)
    accept(seq: number) {
      if (seq <= applied) return false;
      applied = seq;
      return true;
    },
    begin_delete(): DeleteTicket {
      const ticket = { epoch: ++epoch, alone: pending === 0 };
      pending += 1;
      return ticket;
    },
    end_delete(ticket: DeleteTicket, refresh: () => void): "apply" | "filter" | "refresh" {
      pending -= 1;
      if (ticket.alone && ticket.epoch === epoch) return "apply";
      if (pending > 0) return "filter";
      // 마지막 요청이 충돌·실패여도 앞선 삭제로 줄어든 목록을 채운다.
      refresh();
      return "refresh";
    },
  };
}
