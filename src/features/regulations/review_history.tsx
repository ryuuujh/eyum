"use client";

// 검토 결과 보관함(2026-12-10, 예전 ‘내 검토 이력’): 로그인한 사용자가 ‘검토 결과 저장’으로 남긴 결과 목록과 저장 당시 결과.
//   - 규제 탭 제목 옆 ‘검토 결과 보관함’ 버튼으로 연다. 제품을 고르지 않아도 열 수 있다. 화면 위에 뜨는 창(dialog)이라 열고 닫아도 작성 중인 검토는 그대로다.
//   - 목록(CoA 보관함과 같은 배치): 위에 ‘제목·제품명 검색’·국가(모든 국가·싱가포르·프랑스)·저장일 정렬(최신순·오래된순)과 결과 건수,
//     아래 표(이력 제목 | 제품 | 수출국 | 저장 일시 | 판정 대기 | 작업). 작업 칸은 ‘열기’ 하나다(2026-12-11, PDF 출력·삭제는 상세).
//     550px 이하에서는 한 건이 카드가 되고 제목·저장 정보 아래에 ‘열기’가 놓인다. 검색·필터·정렬은 history_box.ts.
//     조건은 창을 연 동안 유지된다(상세에서 돌아오기·인쇄·삭제 뒤에도). 창을 새로 열면 기본(모든 국가·최신순·검색어 없음).
//   - 제목은 저장할 때 정한 값이고, 제목 칸 이전 이력은 ‘제품명 · 수출국명 · 저장일’ 형식으로 보인다(result_title.ts title_of, 2026-12-09).
//     같은 제품·국가를 여러 번 저장하면 각각 따로 보인다. 열면 저장한 스냅샷을 그대로 그린다(지금 제품·규칙으로 다시 계산하지 않음).
//   - 계정이 바뀌면 화면이 이 창을 새로 만든다(selected_products.tsx의 key). 늦게 도착한 응답은 요청 번호로 버린다.
//   - 상세의 ‘PDF 출력’은 현재 계정으로 다시 조회한 이력만 인쇄한다. 같은 상세에 머물러 있으면 버튼으로 초점을 돌린다.
//   - 증빙(2026-12-07): 저장 당시 서류에 연결된 파일을 그 자리에서 연다(파일 ID로, 이후 교체와 무관). 그 결과의 제품·국가 파일일 때만 열린다.
//   - 상세에서 ‘이력 삭제’를 누른 시점의 버전으로 삭제를 요청한다. 변경됐으면 최신 상세를 열고 다시 확인받는다.
//     취소(또는 Esc)는 같은 자리에 머문다. 삭제에 성공하면 목록(같은 조건)에서 그 건만 빠지고 건수가 바뀐다. 실패하면 그 자리에 ‘다시 시도’.
//     저장한 결과 한 건만 지운다. 진행 초안·준비 완료 체크·증빙 파일은 그대로라 같은 파일을 가리키는 다른 이력의 증빙도 계속 열린다.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { countries, workspace_href, type Country } from "@/lib/workspace_navigation";
import { ChecklistView, type ChecklistFilter, type EvidenceActions } from "./checklist_result";
import { useEvidenceOpen } from "./use_evidence_open";
import { format_time } from "./regulation_review";
import { parse_snapshot, type ReviewSnapshot } from "./review_snapshot";
import { AccountChangedError, ArchiveCleanupError, type ResultSummary, type ReviewStore } from "./storage";
import { archive_copy_request, archive_item, archive_value, ArchiveSourceUnavailable, with_archive_checks, type ArchiveChange } from "./archive_preparation";
import { check_evidence_file } from "./evidence";
import { title_of } from "./result_title";
import { get_history_print_source, open_history_print } from "./history_print";
import { delete_and_reload, delete_texts, delete_view, list_sync, type DeleteOutcome } from "./history_delete";
import { box_default, box_empty, box_filtered, box_items, box_texts, type BoxFilter } from "./history_box";
import { announce_result_deleted, was_deleted } from "./result_save";
import { account_notice, type ReviewAccount } from "./use_review_account";
import styles from "./regulations.module.css";

const country_name = (code: string) => countries.find((item) => item.code === code)?.name ?? code;

// failed.after_delete: 삭제는 끝났고 목록 재조회만 실패(‘목록을 불러오지 못했어요’)
type ListState = { status: "loading" } | { status: "failed"; after_delete?: boolean } | { status: "ready"; items: ResultSummary[] };
// 지운 결과는 목록에서 뺀다(지우기 전에 보낸 목록 조회의 응답이 늦게 와도)
const live = (items: ResultSummary[]) => items.filter((item) => !was_deleted(item.id));
type DetailState = { status: "loading" | "failed" | "missing"; summary: ResultSummary; version?: string | null }
  | { status: "ready"; summary: ResultSummary; snapshot: ReviewSnapshot; version: string | null };
// 이력별 삭제 흐름: 확인 묻기 → 지우는 중 → (실패) 다시 시도. 확인은 한 번에 한 건만 묻는다.
// 실패: 이력이 아직 있음(다시 시도) · 확인 못함: 삭제 요청이 실패했고 다시 조회도 실패(다시 시도하면 지우거나 지워졌음을 확인한다)
type RemovalStatus = "confirm" | "deleting" | "failed" | "unknown" | "changed";
// 인쇄 안내는 요청한 이력의 상세에만 보인다.
type PrintIssue = { id: string; text: string } | null;
const print_texts = {
  failed: "인쇄 창을 열지 못했습니다. ‘PDF 출력’을 다시 눌러 주세요.",
  missing: "이력이 삭제됐거나 열람 권한이 없어 출력할 수 없어요.",
  unavailable: "최신 이력을 확인할 수 없어 출력하지 않았어요. 다시 시도해 주세요.",
};

// 삭제 확인(이력 상세). 제목·설명 id와 초점 대상은 이력 ID로 나눈다(data-history-delete-for: 어느 이력의 확인인지 화면과 시험이 같이 본다).
function DeleteConfirm({ id, title, status, on_cancel, on_go }: { id: string; title: string; status: "confirm" | "deleting"; on_cancel: () => void; on_go: () => void }) {
  const key = id.replace(/[^\w-]/g, "_");
  return <div className={styles.history_confirm} role="alertdialog" aria-labelledby={`history_delete_question_${key}`}
    aria-describedby={`history_delete_scope_${key}`} data-history-delete-confirm={status} data-history-delete-for={id}>
    <p id={`history_delete_question_${key}`}><strong>{delete_texts.confirm(title)}</strong></p>
    <p id={`history_delete_scope_${key}`}>{delete_texts.scope}</p>
    <div className={styles.actions}>
      <button type="button" data-history-delete-cancel disabled={status === "deleting"} onClick={on_cancel}>취소</button>
      <button type="button" className={styles.history_delete_go} data-history-delete-go disabled={status === "deleting"} onClick={on_go}>
        {status === "deleting" ? "삭제하는 중…" : "삭제"}</button>
    </div>
    {status === "deleting" && <p role="status">{delete_texts.deleting}</p>}
  </div>;
}

function DeleteFailed({ status, on_retry }: { status: "failed" | "unknown"; on_retry: () => void }) {
  return <p role="alert" data-history-delete-failed={status}>
    {status === "failed" ? delete_texts.failed : delete_texts.unknown}{" "}
    <button type="button" data-history-delete-retry onClick={on_retry}>다시 시도</button></p>;
}

export function ReviewHistory({ account, country }: { account: ReviewAccount; country?: Country }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const [list, set_list] = useState<ListState>({ status: "loading" });
  const [detail, set_detail] = useState<DetailState | null>(null);
  const [filter, set_filter] = useState<ChecklistFilter>("전체");
  // 보관함 조건(검색어·국가·정렬). 상세·인쇄·삭제 뒤에도 그대로, 창을 새로 열 때만 기본값.
  const [box, set_box] = useState<BoxFilter>(box_default);
  // 인쇄 흐름 중 다시 누른 것은 무시한다(한 번 누르면 인쇄 창 한 번)
  const printing = useRef(false);
  const [print_issue, set_print_issue] = useState<PrintIssue>(null);
  // 상세를 떠나도 진행 중인 사본 요청은 보관함에 남겨 같은 원본의 중복 제출을 막는다.
  const [copying, set_copying] = useState<ReadonlySet<string>>(new Set());
  const [removals, set_removals] = useState<Record<string, RemovalStatus>>({});
  // 확인 중 상세가 갱신돼도 처음 확인한 버전만 삭제한다. 실패 후 재시도도 동일하다.
  const [delete_target, set_delete_target] = useState<{ id: string; version: string } | null>(null);
  // 목록 위 한 줄 안내(삭제 결과). n은 같은 글이 다시 와도 초점을 옮기기 위한 번호.
  const [list_notice, set_list_notice_state] = useState<{ text: string; n: number } | null>(null);
  const notice_count = useRef(0);
  const notice_line = useRef<HTMLParagraphElement>(null);
  // 삭제 흐름: 화면이 결과를 기다리는 삭제의 이력 ID들(창을 닫거나 다른 화면으로 가면 비운다), 지금 상세의 이력 ID,
  // 목록 재조회에 성공하면 바꿔 보일 안내, 안내에 초점을 둘지(같은 자리에서 기다린 삭제만).
  const waiting = useRef(new Set<string>());
  const detail_id = useRef<string | null>(null);
  const reload_note = useRef<string | null>(null);
  const focus_notice = useRef(false);
  // 목록 응답 순서(4차): 나중에 시작한 조회만 보이고, 겹친 삭제는 마지막에 서버 목록을 새로 읽는다(history_delete.ts list_sync)
  const sync = useRef(list_sync());
  const confirming = Object.keys(removals).find((id) => removals[id] === "confirm") ?? null;
  const confirm_box = (id: string) => dialog.current?.querySelector<HTMLElement>(`[data-history-delete-for="${CSS.escape(id)}"]`) ?? null;
  const set_list_notice = (text: string | null) => set_list_notice_state(text === null ? null : { text, n: ++notice_count.current });
  const set_removal = (id: string, status: RemovalStatus | null) => set_removals((old) => {
    const next: Record<string, RemovalStatus> = {};
    // 확인은 한 건만: 다른 이력의 확인은 닫는다
    for (const [key, value] of Object.entries(old)) if (key !== id && !(status === "confirm" && value === "confirm")) next[key] = value;
    if (status) next[id] = status;
    return next;
  });
  // 그 이력 상세의 버튼(지금 그 상세를 보고 있을 때만)
  const button_of = (id: string, kind: "delete" | "print") => {
    if (detail_id.current !== id) return null;
    return dialog.current?.querySelector<HTMLButtonElement>(kind === "delete" ? "[data-history-delete]" : "[data-history-print]") ?? null;
  };
  useEffect(() => {
    if (list_notice && !detail && focus_notice.current) { focus_notice.current = false; notice_line.current?.focus({ preventScroll: true }); }
  }, [list_notice, detail]);
  useEffect(() => {
    // 그 이력의 확인 상자 안 ‘취소’(다른 이력의 ‘지우는 중’ 상자가 함께 있어도)
    if (confirming) confirm_box(confirming)?.querySelector<HTMLButtonElement>("[data-history-delete-cancel]")?.focus({ preventScroll: true });
  }, [confirming]);
  const shown = detail?.status === "ready" ? detail : null;
  const evidence_open = useEvidenceOpen(account.mode === "ready" ? account.store : null,
    { product_code: shown?.snapshot.product.code ?? "", country: shown?.snapshot.country.code ?? "sg", owner_id: shown?.summary.owner_id });

  function load_list(keep_visible = false) {
    if (account.mode !== "ready") return;
    const id = ++request.current;
    const seq = sync.current.begin_read();
    if (!keep_visible) set_list({ status: "loading" });
    account.store.list_results().then(
      (items) => {
        if (id !== request.current || !sync.current.accept(seq)) return;
        set_list({ status: "ready", items: live(items) });
        // 삭제 뒤 목록 재조회에 실패했던 경우: 이번에 읽었으므로 ‘목록을 새로 불러왔어요’로 바꾼다
        if (reload_note.current) { set_list_notice(reload_note.current); reload_note.current = null; }
      },
      (error) => {
        if (id === request.current && !(error instanceof AccountChangedError) && sync.current.accept(seq)) {
          set_list((old) => ({ status: "failed", after_delete: old.status === "failed" && old.after_delete }));
        }
      },
    );
  }
  function open() {
    detail_id.current = null;
    waiting.current.clear();
    reload_note.current = null;
    set_detail(null);
    set_removals({});
    set_print_issue(null);
    set_list_notice(null);
    set_box(box_default);
    dialog.current?.showModal();
    load_list();
  }
  // 닫기·Esc는 삭제 중에도 된다. 삭제는 계속되고, 끝나면 다시 연 목록에서 빠진다(remove).
  function close() {
    request.current += 1;
    waiting.current.clear();
    dialog.current?.close();
  }
  function show(summary: ResultSummary, changed = false) {
    if (account.mode !== "ready") return;
    detail_id.current = summary.id;
    const id = ++request.current;
    waiting.current.clear();
    set_filter("전체");
    set_print_issue(null);
    set_delete_target(null);
    set_removals(changed ? { [summary.id]: "changed" } : {});
    set_list_notice(null);
    set_detail({ status: "loading", summary });
    account.store.get_result(summary.id).then((saved) => {
      if (id !== request.current) return;
      const snapshot = saved ? parse_snapshot(saved.snapshot) : null;
      set_detail(snapshot && saved ? { status: "ready", summary: saved, snapshot, version: saved.archive_version }
        : { status: "missing", summary, version: saved?.archive_version });
    }, (error) => {
      if (id === request.current && !(error instanceof AccountChangedError)) set_detail({ status: "failed", summary });
    });
  }
  // 인쇄 직전 열람 권한과 저장본을 다시 확인한다. 닫았다가 같은 이력을 연 경우도 이전 요청은 무시한다.
  async function print(summary: ResultSummary) {
    if (account.mode !== "ready" || printing.current) return;
    printing.current = true;
    set_print_issue(null);
    const visit = request.current;
    const here = () => !!dialog.current?.open && request.current === visit && detail_id.current === summary.id;
    let issue = print_texts.unavailable;
    try {
      const source = await get_history_print_source(account.store, summary.id);
      if (!here()) return;
      if (!source) {
        set_print_issue({ id: summary.id, text: print_texts.missing });
        return;
      }
      issue = print_texts.failed;
      await open_history_print(source.summary, source.snapshot, dialog.current, here);
    } catch (error) {
      if (here() && !(error instanceof AccountChangedError)) set_print_issue({ id: summary.id, text: issue });
    } finally {
      printing.current = false;
      if (here()) button_of(summary.id, "print")?.focus({ preventScroll: true });
    }
  }
  function back() {
    detail_id.current = null;
    request.current += 1;
    waiting.current.clear();
    set_detail(null);
    set_removals({});
    set_print_issue(null);
    load_list();
  }
  async function save_copy(source: string, send: ReturnType<typeof archive_copy_request>) {
    const visit = request.current;
    set_copying(old => new Set(old).add(source));
    try {
      const saved = await send();
      if (dialog.current?.open && visit === request.current && detail_id.current === source) show(saved);
    } finally {
      set_copying(old => { const next = new Set(old); next.delete(source); return next; });
      // '목록으로' 또는 닫았다 다시 열기. 응답 유실로 저장 여부가 불분명해도 DB 목록을 확인한다.
      if (dialog.current?.open && detail_id.current === null) load_list(true);
    }
  }
  function ask_delete(id: string, version: string | null | undefined) {
    if (!version) return;
    set_delete_target({ id, version });
    set_print_issue(null);
    set_removal(id, "confirm");
  }
  function cancel_delete(id: string) {
    set_delete_target(null);
    set_removal(id, null);
    button_of(id, "delete")?.focus({ preventScroll: true });
  }
  // 삭제가 끝난 뒤 목록에 넣기(4차). apply: 그 삭제 뒤 읽은 목록(더 나중에 시작한 조회가 이미 보였으면 버림), filter: 지금 목록에서 지운 항목만 뺌,
  // refresh: 겹친 삭제의 마지막 → 지운 항목을 뺀 뒤 서버 목록을 새로 읽어 바꾼다(창을 다시 열지 않아도 서버의 최근 200건과 같아진다).
  // failed_view: 목록을 보여 줄 차례인데 다시 읽지 못했을 때 목록 칸을 실패 안내로 둘지(같은 자리에서 기다린 삭제).
  // 보관함 조건(검색·국가·정렬)은 그대로라 화면 목록과 건수는 새 목록에 같은 조건을 적용한 값이 된다.
  function place_items(next: "apply" | "filter" | "refresh", outcome: Extract<DeleteOutcome, { status: "deleted" }>, failed_view: boolean) {
    const items = outcome.items;
    if (next === "apply" && items) {
      if (outcome.seq !== undefined && sync.current.accept(outcome.seq)) set_list({ status: "ready", items: live(items) });
      return;
    }
    if (next === "apply" && failed_view) { set_list({ status: "failed", after_delete: true }); return; }
    set_list((old) => (old.status === "ready" ? { status: "ready", items: live(old.items) } : old));
  }
  function refresh_items(failed_view: boolean) {
    if (account.mode !== "ready") return;
    const seq = sync.current.begin_read();
    account.store.list_results().then(
      (fresh) => {
        if (!sync.current.accept(seq)) return;
        set_list({ status: "ready", items: live(fresh) });
        if (reload_note.current) { set_list_notice(reload_note.current); reload_note.current = null; }
      },
      (error) => {
        if (!(error instanceof AccountChangedError) && failed_view) set_list((old) => (old.status === "ready" ? old : { status: "failed", after_delete: true }));
      },
    );
  }
  // 삭제 시점의 본인·팀 권한은 DB에서 다시 확인한다.
  function remove(summary: ResultSummary) {
    const id = summary.id;
    if (account.mode !== "ready" || removals[id] === "deleting" || delete_target?.id !== id) return;
    waiting.current.add(id);
    set_removal(id, "deleting");
    const ticket = sync.current.begin_delete();
    // 이 이력의 상세를 보고 있는지(닫았다가 같은 상세를 다시 열었어도 참) / 목록을 보고 있는지
    const on_detail = () => !!dialog.current?.open && detail_id.current === id;
    const on_list = () => !!dialog.current?.open && detail_id.current === null;
    const done = (outcome: DeleteOutcome) => {
      // 지워졌으면(이 요청이 지웠거나 이미 없음) 기억해 두고 ③의 ‘저장됨’ 안내가 이 결과를 가리킬 때 거둔다. 화면을 떠났어도 알린다.
      if (outcome.status === "deleted") announce_result_deleted(id);
      // 같은 자리에서 기다렸는지(창을 닫거나, 다른 상세를 열거나, 목록으로 돌아가면 기다림이 끝난다)
      const waited = waiting.current.delete(id) && (on_detail() || on_list());
      const next = sync.current.end_delete(ticket, () => refresh_items(outcome.status === "deleted" && (waited || on_detail())));
      if (outcome.status === "changed") {
        if (waited && on_detail()) show(summary, true);
        return;
      }
      if (outcome.status !== "deleted") {
        // 실패·확인 못함은 같은 자리에서 기다린 경우에만 보인다(떠났다 돌아왔으면 삭제 버튼을 다시 누를 수 있다)
        set_removal(id, waited ? (outcome.status === "kept" ? "failed" : "unknown") : null);
        return;
      }
      set_removal(id, null);
      const view = delete_view(outcome, title_of(summary));
      if (on_detail()) {
        // 지금 보고 있는 상세가 지운 이력이면(기다렸든, 닫았다 같은 상세를 다시 열었든) 목록(같은 조건)으로 돌아가 안내에 초점
        request.current += 1;
        detail_id.current = null;
        set_detail(null);
        set_removals({});
        focus_notice.current = true;
        reload_note.current = view.after_reload;
        set_list_notice(view.notice);
        place_items(next, outcome, true);
        return;
      }
      if (on_list()) {
        // 목록: 안내를 보이고, 이 목록에서 ‘삭제’를 눌러 기다렸으면 안내에 초점(그 행은 사라졌다). 다른 경우 초점은 그대로.
        if (waited) { focus_notice.current = true; reload_note.current = view.after_reload; }
        set_list_notice(view.notice);
        place_items(next, outcome, waited);
        return;
      }
      // 창을 닫았거나 다른 상세: 보이는 상세와 초점은 건드리지 않는다.
      place_items(next, outcome, false);
    };
    delete_and_reload(account.store, id, delete_target.version, sync.current.begin_read).then(done, (error) => {
      sync.current.end_delete(ticket, () => { if (!(error instanceof AccountChangedError)) refresh_items(false); });
      const waited = waiting.current.delete(id) && (on_detail() || on_list());
      set_removal(id, waited && !(error instanceof AccountChangedError) ? "unknown" : null);
    });
  }

  const removal = detail ? removals[detail.summary.id] : undefined;
  const items = list.status === "ready" ? box_items(list.items, box) : [];
  // 확인 중인 이력이 지금 보이는지(삭제 확인은 이력 상세에만 있다). 보이지 않는 확인은 Esc를 가로채지 않는다.
  const confirm_shown = !!confirming && detail?.summary.id === confirming;
  const filtered = box_filtered(box);
  const empty = list.status === "ready" ? box_empty(list.items.length, items.length) : null;

  return <>
    <button type="button" ref={opener} className={styles.history_button} data-history-open data-account-mode={account.mode} onClick={open}>{box_texts.name}</button>
    <dialog ref={dialog} className={styles.history} data-view={account.mode === "ready" && !detail ? "box" : "other"} aria-labelledby="review_history_title"
      onCancel={(event) => { if (confirming && confirm_shown) { event.preventDefault(); cancel_delete(confirming); } }}
      onClose={() => {
        // close 이벤트는 닫은 뒤 따로 온다. 그사이 다시 열었으면(닫기 직후 다시 누름) 새로 연 창의 요청을 버리지 않는다.
        if (dialog.current?.open) return;
        request.current += 1; waiting.current.clear(); set_removals({}); opener.current?.focus({ preventScroll: true });
      }}>
      <div className={styles.history_head}>
        <h2 id="review_history_title">{box_texts.name}</h2>
        <div className={styles.actions}>
          {detail && <button type="button" data-history-back onClick={back} disabled={removal === "deleting"}>목록으로</button>}
          <button type="button" data-history-close onClick={close}>닫기</button>
        </div>
      </div>
      {account.mode !== "ready" ? <div className={styles.history_body} role="status">
        <p>{account.mode === "signed_out" ? "로그인하면 저장한 검토 결과를 볼 수 있어요." : account_notice[account.mode]}</p>
        {account.mode === "signed_out" && <Link href={workspace_href("/login_management", country)}>로그인하러 가기</Link>}
      </div> : detail ? <div className={styles.history_body} data-history-detail={detail.summary.id}>
        <div className={styles.history_title_row}>
          <h3 className={styles.history_title} data-history-title>{title_of(detail.summary)}</h3>
          {detail.status === "ready" && <button type="button" className={styles.history_print} data-history-print
            onClick={() => print(detail.summary)}>PDF 출력</button>}
          {detail.version && (detail.status === "ready" || detail.summary.owner_id === account.user_id) && <button type="button" className={styles.history_delete} data-history-delete
            disabled={removal === "deleting" || copying.has(detail.summary.id)} onClick={() => ask_delete(detail.summary.id, detail.version)}>{delete_texts.button}</button>}
        </div>
        {removal === "changed" && <p role="alert" data-history-delete-changed>{delete_texts.changed}</p>}
        {detail.status === "ready" && !detail.version && <p role="status">{delete_texts.no_version}{" "}
          <button type="button" onClick={() => show(detail.summary)}>이력 다시 열기</button></p>}
        {(removal === "confirm" || removal === "deleting") && <DeleteConfirm id={detail.summary.id} title={title_of(detail.summary)} status={removal}
          on_cancel={() => cancel_delete(detail.summary.id)} on_go={() => remove(detail.summary)} />}
        {(removal === "failed" || removal === "unknown") && <DeleteFailed status={removal} on_retry={() => remove(detail.summary)} />}
        {print_issue?.id === detail.summary.id && <p role="alert">{print_issue.text}</p>}
        <p className={styles.history_meta}>
          {detail.summary.owner_id !== account.user_id && <>팀원이 저장한 결과 · </>}
          <strong>{detail.summary.product_name}</strong> · {country_name(detail.summary.country)} · 저장 {format_time(detail.summary.saved_at)}
          {" · "}판정 대기 {detail.summary.pending_count}건 · <small>저장 당시의 제품 정보와 규제 판정이에요.</small>
        </p>
        {detail.status === "loading" && <p role="status">결과를 불러오는 중이에요.</p>}
        {detail.status === "failed" && <p role="alert">결과를 불러오지 못했어요. <button type="button" onClick={() => show(detail.summary)}>다시 시도</button></p>}
        {detail.status === "missing" && <p role="alert">이 결과가 삭제됐거나 열람 권한이 없어요.</p>}
        {detail.status === "ready" && <ArchivePreparation key={detail.summary.id} snapshot={detail.snapshot} summary={detail.summary}
          store={account.store} filter={filter} set_filter={set_filter} evidence={evidence_open}
          copying={copying.has(detail.summary.id)} on_copy={send => save_copy(detail.summary.id, send)}
          on_change={(snapshot, version) => set_detail(current => current?.status === "ready" && current.summary.id === detail.summary.id ? { ...current, snapshot, version } : current)}
          reload={() => { if (dialog.current?.open && detail_id.current === detail.summary.id) show(detail.summary); }} />}
      </div> : <div className={`${styles.history_body} ${styles.box_view}`} data-history-box>
        {list.status === "ready" && list.items.length > 0 && <div className={styles.box_bar}>
          <div className={styles.box_filters} role="search">
            {/* type="search"는 Esc를 검색어 지우기에 먼저 써서 보관함이 한 번에 닫히지 않는다 → 글자 칸 + 검색 역할 */}
            <input type="text" role="searchbox" enterKeyHint="search" className={styles.box_input} value={box.query} placeholder={box_texts.search} aria-label={box_texts.search}
              data-history-search onChange={(event) => set_box({ ...box, query: event.target.value })} />
            <select className={styles.box_select} value={box.country} aria-label="수출국" data-history-country
              onChange={(event) => set_box({ ...box, country: event.target.value as BoxFilter["country"] })}>
              <option value="">{box_texts.all_countries}</option>
              {countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
            <select className={styles.box_select} value={box.sort} aria-label="저장일 정렬" data-history-sort
              onChange={(event) => set_box({ ...box, sort: event.target.value as BoxFilter["sort"] })}>
              <option value="new">{box_texts.sort_new}</option>
              <option value="old">{box_texts.sort_old}</option>
            </select>
          </div>
          <p className={styles.box_count} aria-live="polite" data-history-count>{box_texts.count(items.length, list.items.length, filtered)}</p>
        </div>}
        {/* 데스크톱: 제목·닫기, 검색 줄·건수(·삭제 안내)는 제자리에 두고 이 칸(목록)만 세로로 스크롤한다 */}
        {list_notice && <p ref={notice_line} tabIndex={-1} role="status" className={styles.history_notice} data-history-notice>{list_notice.text}</p>}
        <div className={styles.box_scroll} data-history-scroll>
        {list.status === "loading" && <p role="status">이력을 불러오는 중이에요.</p>}
        {list.status === "failed" && <p role="alert" data-history-list-failed>{list.after_delete ? delete_texts.list_failed : "이력을 불러오지 못했어요."}{" "}
          <button type="button" onClick={() => load_list()}>다시 시도</button></p>}
        {empty && <div className={styles.box_empty} data-history-empty={empty.kind}>
          <p role="status">{empty.text}</p>
          {empty.kind === "no_match" && <button type="button" data-history-reset onClick={() => set_box(box_default)}>{box_texts.reset}</button>}
        </div>}
        {items.length > 0 && <div className={styles.box_table} role="table" aria-label={`${box_texts.name} 목록`}>
          <div className={`${styles.box_row} ${styles.box_head}`} role="row">
            <span role="columnheader">이력 제목</span>
            <span role="columnheader">제품</span>
            <span role="columnheader">수출국</span>
            <span role="columnheader">저장 일시</span>
            <span role="columnheader">판정 대기</span>
            <span role="columnheader">작업</span>
          </div>
          {items.map((item) => {
            const title_id = `history_box_title_${item.id}`;
            // 작업 칸은 ‘열기’ 하나(2026-12-11). PDF 출력·삭제는 이력 상세에서 한다.
            return <div key={item.id} className={styles.box_group} data-history-item={item.id}>
              <div className={styles.box_row} role="row">
                <span role="cell" className={styles.box_title}><strong id={title_id} data-history-item-title>{title_of(item)}</strong></span>
                <span role="cell" className={styles.box_text} data-history-item-product>{item.product_name}</span>
                <span role="cell" className={styles.box_text} data-history-item-country={item.country}>{country_name(item.country)}</span>
                <span role="cell" className={styles.box_date} data-history-item-saved>{format_time(item.saved_at)}</span>
                <span role="cell"><span className={item.pending_count ? styles.badge_pending : styles.badge_confirmed}>
                  <span className={styles.box_card_only}>판정 대기 </span>{item.pending_count}건</span></span>
                <span role="cell" className={styles.box_actions} data-history-actions>
                  <button type="button" className={styles.box_open} data-history-item-open aria-describedby={title_id}
                    onClick={() => show(item)}><span>열기</span></button>
                </span>
              </div>
            </div>;
          })}
        </div>}
        </div>
      </div>}
    </dialog>
  </>;
}

// 저장한 결과: 스냅샷의 체크리스트와 검토에 쓴 답·제품 관리 확인값. ‘답이 필요한 질문’은 버튼 없이 글로만 보인다.
// 검토에 사용한 답변(2026-12-06): 질문 원문(답변 당시)·질문 분류·문구 출처·‘결과 저장 시점 구성품’·답을 한 행에 둔다. 구성품 표시는 저장한 스냅샷 값이라
// 이후 제품 순서가 바뀌어도 그대로다. 구성품 표시가 없는 행(완제품 질문, 예전 이력)은 라벨을 예전처럼 보인다.
// evidence: 저장 당시 증빙 파일 열기(없으면 파일명만 보인다).
function ChangeLog({ store, id, evidence }: { store: ReviewStore; id: string; evidence: EvidenceActions }) {
  const [changes, set_changes] = useState<ArchiveChange[] | null>(null);
  const [failed, set_failed] = useState(false);
  function load() {
    set_failed(false);
    store.list_archive_changes(id).then(set_changes, () => set_failed(true));
  }
  const value = (v: ArchiveChange["previous_value"], field: ArchiveChange["field"]) =>
    v && typeof v === "object" && evidence.open
      ? <button type="button" onClick={() => evidence.open?.(v)}>{v.name}</button> : archive_value(v, field);
  return <details className={styles.evidence} onToggle={e => { if (e.currentTarget.open) load(); }}>
    <summary>준비 상태·증빙 변경 이력</summary>
    {failed ? <p role="alert">변경 이력을 불러오지 못했어요. <button type="button" onClick={load}>다시 시도</button></p>
      : changes === null ? <p role="status">불러오는 중…</p> : changes.length ? <ul>{changes.map(c => <li key={c.id}>
        <strong>{c.item_name}</strong> · {value(c.previous_value, c.field)} → {value(c.next_value, c.field)}
        <small> · {c.actor_name} · {format_time(c.changed_at)}</small>
      </li>)}</ul> : <p>기록된 변경이 없어요.</p>}
  </details>;
}

function ArchivePreparation({ store, summary, snapshot, filter, set_filter, evidence, copying, on_copy, on_change, reload }: {
  store: ReviewStore; summary: ResultSummary; snapshot: ReviewSnapshot; filter: ChecklistFilter;
  set_filter: (value: ChecklistFilter) => void; evidence: EvidenceActions;
  copying: boolean; on_copy: (send: ReturnType<typeof archive_copy_request>) => Promise<void>;
  on_change: (snapshot: ReviewSnapshot, version: string | null) => void; reload: () => void;
}) {
  const mine = summary.owner_id === store.user_id;
  const [editing, set_editing] = useState(false);
  const [tool_slot, set_tool_slot] = useState<HTMLElement | null>(null);
  useEffect(() => { queueMicrotask(() => set_tool_slot(document.getElementById("history_basis_tools"))); }, []);
  const [edits, set_edits] = useState(new Map<string, boolean>());
  const [files, set_files] = useState(new Map<string, File>());
  const [file_errors, set_file_errors] = useState(new Map<string, string>());
  const changed_count = new Set([...edits.keys(), ...files.keys()]).size;
  const [busy, set_busy] = useState(false);
  const [message, set_message] = useState("");
  const [error, set_error] = useState("");
  const [revision, set_revision] = useState(0);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [retry, set_retry] = useState<(() => Promise<void>) | null>(null);
  const copy_request = useRef<ReturnType<typeof archive_copy_request> | null>(null);
  const preview = with_archive_checks(snapshot, edits);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    set_busy(true); set_error(""); set_message(""); set_retry(null);
    try { await action(); }
    catch (err) {
      if (active.current && !(err instanceof AccountChangedError)) {
        const cause = err instanceof ArchiveCleanupError ? err.cause ?? err : err;
        const cleanup = err instanceof ArchiveCleanupError ? " 미연결 파일의 정리 여부를 확인하지 못했어요." : "";
        if (cause instanceof ArchiveSourceUnavailable) {
          set_error("원본 이력이 삭제됐거나 열람 권한이 없어요. 목록에서 다시 확인해 주세요." + cleanup);
          return;
        }
        const failure = cause as { code?: string; message?: string } | null;
        const conflict = failure?.code === "40001";
        if (conflict && failure.message === "archive_source_changed") {
          set_error("저장 중 원본이 다시 바뀌어 새 이력을 만들지 않았어요. 최신 이력을 열어 확인해 주세요." + cleanup);
          return;
        }
        if (failure?.code === "P0002" || failure?.code === "P0003") {
          const reason = failure.code === "P0002" ? "이력이나 서류가 없거나 수정 권한이 없어요." : "같은 서류가 여러 건이라 변경할 대상을 구분할 수 없어요.";
          set_error(reason + cleanup);
          return;
        }
        if (mine && (failure?.code === "PGRST202" || failure?.message === "missing_archive_version")) {
          set_error("보관함의 새 이력 저장 기능이 DB에 아직 적용되지 않았어요. 관리자에게 문의해 주세요." + cleanup);
          return;
        }
        set_error(conflict ? `다른 팀원이 이 서류를 먼저 바꿨어요.${cleanup} 최신 이력을 열어 확인해 주세요.` : "저장을 확인하지 못했어요." + cleanup);
        if (!conflict) set_retry(() => action);
      }
    } finally { lock.current = false; if (active.current) set_busy(false); }
  }
  function team_change(entry: string, change: boolean | File) {
    const found = archive_item(snapshot, entry);
    if (!found || mine) return;
    if (typeof change !== "boolean") {
      const checked = check_evidence_file(change);
      if (!checked.ok) { set_retry(null); set_error(checked.message); return; }
    }
    const id = crypto.randomUUID();
    const field = typeof change === "boolean" ? "ready" : "evidence";
    const previous = found.target[field] ?? null;
    void run(async () => {
      const next = typeof change === "boolean" ? change : await store.upload_archive_file(id, change);
      const saved = parse_snapshot(await store.edit_archive_item(summary.id, id, found.item.key, field, previous, next));
      if (!saved) throw new Error("invalid_snapshot");
      if (!active.current) return;
      // 편집 RPC는 스냅샷만 돌려준다. 이후 삭제에 쓸 버전은 동일한 조회에서 읽은 내용과만 짝지어 쓴다.
      let latest;
      try { latest = await store.get_result(summary.id); }
      catch (err) {
        if (active.current && !(err instanceof AccountChangedError)) {
          on_change(saved, null);
          set_error("변경은 저장됐지만 최신 이력을 불러오지 못했어요.");
        }
        return;
      }
      if (!active.current) return;
      const updated = latest && parse_snapshot(latest.snapshot);
      if (!updated || !latest) { reload(); return; }
      on_change(updated, latest.archive_version);
      set_revision(v => v + 1);
      set_message(`${found.item.name} · ${archive_value(next, field)} 저장됨`);
    });
  }
  function change_ready(entry: string, value: boolean) {
    if (!mine) return team_change(entry, value);
    copy_request.current = null; set_retry(null); set_error("");
    const next = new Map(edits);
    if (value === !!archive_item(snapshot, entry)?.target.ready) next.delete(entry); else next.set(entry, value);
    set_edits(next);
  }
  function choose_file(entry: string, file?: File) {
    if (!mine || !editing || busy || !archive_item(snapshot, entry)) return;
    const checked = file && check_evidence_file(file);
    const errors = new Map(file_errors);
    if (checked && !checked.ok) {
      set_file_errors(errors.set(entry, checked.message));
      return;
    }
    errors.delete(entry);
    set_file_errors(errors);
    copy_request.current = null; set_retry(null); set_error("");
    const selected = new Map(files);
    if (file) selected.set(entry, file); else selected.delete(entry);
    set_files(selected);
  }
  function cancel_edit() {
    copy_request.current = null;
    set_edits(new Map()); set_files(new Map()); set_file_errors(new Map());
    set_editing(false); set_error(""); set_retry(null);
  }
  function copy() {
    if (!mine || copying || !changed_count) return;
    const request = copy_request.current ?? archive_copy_request(store, summary.id, snapshot, edits, title_of(summary), files);
    copy_request.current = request;
    void run(() => on_copy(request));
  }
  const actions: EvidenceActions = !mine
    ? { ...evidence, attach: (item, file) => team_change(item.entry, file) }
    : editing ? { ...evidence, attach: (item, file) => choose_file(item.entry, file),
        selection: { files, errors: file_errors, cancel: entry => choose_file(entry) } } : evidence;
  // 2026-12-14(채주현, 전체 UI 23차): [준비 상태 수정]은 제목 줄 단추들 아래 줄에 두고, 수정 중의 [새 이력으로 저장]·[취소]는
  // 목록 아래에 붙어 따라오는 줄(history_edit_bar)에 둔다 — 아래까지 체크한 뒤 저장하러 다시 올라가지 않게
  // 2026-12-14(채주현, 전체 UI 24차): [준비 상태 수정]은 오른쪽 '검토에 사용한 정보' 칸 바로 위(#history_basis_tools, checklist_result.tsx)에 둔다.
  // 그 자리를 못 찾으면 '준비 상태·증빙 변경 이력' 줄 오른쪽 끝(history_log_row)에 보인다
  const edit_start = <button type="button" disabled={copying} onClick={() => set_editing(true)}>준비 상태 수정</button>;
  return <>
    {!mine && <p className={styles.note}>체크하거나 증빙을 첨부하면 이 팀원 이력에 바로 저장돼요.</p>}
    {mine && editing && <p className={styles.note}>체크한 내용과 첨부·교체한 파일은 새 이력에만 저장돼요. 원본은 그대로 유지돼요.</p>}
    {(busy || copying) && <p role="status">저장 중…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error} {retry && <button type="button" onClick={() => void run(retry)}>다시 시도</button>}
      <button type="button" onClick={reload}>이력 다시 열기</button></p>}
    <div className={styles.history_log_row}>
      <ChangeLog key={revision} store={store} id={summary.id} evidence={evidence} />
      {mine && !editing && !tool_slot && <div className={`${styles.actions} ${styles.history_edit_start}`}>{edit_start}</div>}
    </div>
    {mine && !editing && tool_slot && createPortal(edit_start, tool_slot)}
    <fieldset className={styles.archive_checklist} disabled={busy} aria-label="저장된 검토 결과">
      <SavedResult snapshot={preview} filter={filter} set_filter={set_filter} set_ready={editing || !mine ? change_ready : undefined}
        evidence={actions} />
    </fieldset>
    {mine && editing && <div className={`${styles.actions} ${styles.history_edit_bar}`} data-history-edit-tools>
      <small>변경한 서류 {changed_count}건</small>
      <button type="button" disabled={busy || !changed_count} onClick={copy}>새 이력으로 저장</button>
      <button type="button" disabled={busy} onClick={cancel_edit}>취소</button>
    </div>}
  </>;
}

export function SavedResult({ snapshot, filter, set_filter, evidence, set_ready }: {
  snapshot: ReviewSnapshot; filter: ChecklistFilter; set_filter: (value: ChecklistFilter) => void; evidence?: EvidenceActions;
  set_ready?: (entry: string, value: boolean) => void;
}) {
  return <ChecklistView snapshot={snapshot} filter={filter} set_filter={set_filter} evidence={evidence} set_ready={set_ready} archived>
    <details className={styles.evidence}>
      <summary>검토에 사용한 답변</summary>
      {snapshot.answers.length ? <ul className={styles.parts}>{snapshot.answers.map((item, index) => <li key={index} data-saved-answer>
        <strong data-saved-question>{item.question}</strong> <span data-saved-label>{item.part && item.topic ? item.topic : item.label}</span>
        {item.wording === "ai" && <small data-saved-wording="ai"> · 답할 때 보인 AI 질문 문구</small>}
        {item.wording === "unrecorded" && <small data-saved-wording="unrecorded"> · 답한 시점의 질문 문구 기록이 없어 기본 질문을 적었어요</small>}
        {item.part && item.topic && <p data-saved-part>결과 저장 시점 구성품 · {item.part}</p>}
        <p data-saved-reply>답 · {item.answer}</p>
        {item.inputs.map((input) => <p key={input.label}>{input.label} · {input.value}</p>)}
      </li>)}</ul> : <p className={styles.note}>이 검토에서 답한 질문이 없어요.</p>}
      {snapshot.unanswered.length > 0 && <p className={styles.note}>답하지 않은 질문 {snapshot.unanswered.length}개: {snapshot.unanswered.map((item) => item.label).join(", ")}</p>}
    </details>
    <details className={styles.evidence}>
      <summary>제품 관리에서 가져온 정보(저장 당시)</summary>
      <dl className={styles.facts}>{snapshot.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>
      {snapshot.parts.length ? <ul className={styles.parts}>{snapshot.parts.map((part, index) => <li key={index}>
        <strong>{part.name}</strong> <span>{part.amount}</span>
        {part.lines.map((line) => <p key={line}>{line}</p>)}
      </li>)}</ul> : <p className={styles.note}>등록된 구성품이 없었어요.</p>}
    </details>
  </ChecklistView>;
}
