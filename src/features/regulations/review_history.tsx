"use client";

// 검토 결과 보관함(2026-12-10, 예전 ‘내 검토 이력’): 로그인한 사용자가 ‘검토 결과 저장’으로 남긴 결과 목록과 저장 당시 결과.
//   - 규제 탭 제목 옆 ‘검토 결과 보관함’ 버튼으로 연다. 제품을 고르지 않아도 열 수 있다. 화면 위에 뜨는 창(dialog)이라 열고 닫아도 작성 중인 검토는 그대로다.
//   - 목록(CoA 보관함과 같은 배치): 위에 ‘제목·제품명 검색’·국가(모든 국가·싱가포르·프랑스)·저장일 정렬(최신순·오래된순)과 결과 건수,
//     아래 표(이력 제목 | 제품 | 수출국 | 저장 일시 | 판정 대기 | 작업). 작업은 ‘열기’·‘PDF 출력’·‘삭제’(데스크톱은 휴지통 아이콘, 이름은 ‘삭제’).
//     550px 이하에서는 한 건이 카드가 되고 제목·저장 정보 아래에 세 버튼이 한 줄로 놓인다. 검색·필터·정렬은 history_box.ts.
//     조건은 창을 연 동안 유지된다(상세에서 돌아오기·인쇄·삭제 뒤에도). 창을 새로 열면 기본(모든 국가·최신순·검색어 없음).
//   - 제목은 저장할 때 정한 값이고, 제목 칸 이전 이력은 ‘제품명 · 수출국명 · 저장일’ 형식으로 보인다(result_title.ts title_of, 2026-12-09).
//     같은 제품·국가를 여러 번 저장하면 각각 따로 보인다. 열면 저장한 스냅샷을 그대로 그린다(지금 제품·규칙으로 다시 계산하지 않음).
//   - 계정이 바뀌면 화면이 이 창을 새로 만든다(selected_products.tsx의 key). 늦게 도착한 응답은 요청 번호로 버린다.
//   - PDF 출력(2026-12-09, 5차 / 목록 행 2026-12-10): 상세의 ‘PDF 출력’ 또는 목록 행의 ‘PDF 출력’을 누르면 바로 인쇄 창. 저장 스냅샷으로
//     공유용 ‘수출 준비 서류 목록’을 만든다(history_print.ts, 화면 필터·펼침과 무관). 목록 행은 그 행의 결과를 읽어 같은 인쇄를 한다(상세를 거치지 않음).
//     저장 요청은 없고, 인쇄 창을 닫으면 같은 자리(상세 또는 같은 조건의 목록)의 ‘PDF 출력’ 버튼에 초점을 둔다.
//   - 증빙(2026-12-07): 저장 당시 서류에 연결된 파일을 그 자리에서 연다(파일 ID로, 이후 교체와 무관). 그 결과의 제품·국가 파일일 때만 열린다.
//   - 이력 삭제(2026-12-10): 상세의 ‘이력 삭제’ 또는 목록 행의 ‘삭제’ → 그 자리에 “이력 ‘제목’을 삭제할까요?”와 ‘취소’·‘삭제’.
//     취소(또는 Esc)는 같은 자리에 머문다. 삭제에 성공하면 목록(같은 조건)에서 그 건만 빠지고 건수가 바뀐다. 실패하면 그 자리에 ‘다시 시도’.
//     저장한 결과 한 건만 지운다. 진행 초안·준비 완료 체크·증빙 파일은 그대로라 같은 파일을 가리키는 다른 이력의 증빙도 계속 열린다.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { countries, workspace_href, type Country } from "@/lib/workspace_navigation";
import { ChecklistView, type ChecklistFilter, type EvidenceActions } from "./checklist_result";
import { useEvidenceOpen } from "./use_evidence_open";
import { format_time } from "./regulation_review";
import { parse_snapshot, type ReviewSnapshot } from "./review_snapshot";
import { AccountChangedError, type ResultSummary } from "./storage";
import { title_of } from "./result_title";
import { open_history_print } from "./history_print";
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
type DetailState = { status: "loading"; summary: ResultSummary } | { status: "failed" | "missing"; summary: ResultSummary }
  | { status: "ready"; summary: ResultSummary; snapshot: ReviewSnapshot };
// 이력별 삭제 흐름: 확인 묻기 → 지우는 중 → (실패) 다시 시도. 확인은 한 번에 한 건만 묻는다.
// 실패: 이력이 아직 있음(다시 시도) · 확인 못함: 삭제 요청이 실패했고 다시 조회도 실패(다시 시도하면 지우거나 지워졌음을 확인한다)
type RemovalStatus = "confirm" | "deleting" | "failed" | "unknown";
// 인쇄 안내: 그 이력(상세 또는 목록 행)에 붙여 보인다
type PrintIssue = { id: string; text: string } | null;
const print_texts = {
  failed: "인쇄 창을 열지 못했습니다. ‘PDF 출력’을 다시 눌러 주세요.",
  missing: "이 결과를 열 수 없어요(삭제됐거나 이 계정의 결과가 아니에요).",
};

// 목록 행의 아이콘 작업(CoA 보관함과 같은 모양: 배경·테두리 없는 회색 선 아이콘). 마우스 툴팁(title)과 화면 읽기 이름(aria-label)이 같다.
function IconAction({ label, kind, disabled, described_by, on_click, children }: {
  label: string; kind: "print" | "delete"; disabled: boolean; described_by: string; on_click: () => void; children: ReactNode;
}) {
  return <button type="button" className={styles.box_icon} data-danger={kind === "delete" || undefined} {...{ [`data-history-item-${kind}`]: "" }}
    title={label} aria-label={label} aria-describedby={described_by} disabled={disabled} onClick={on_click}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  </button>;
}

// 삭제 확인(상세·목록 행 공통). 다른 이력의 삭제가 진행 중이면 그 이력의 확인 상자(지우는 중)도 함께 보이므로
// 제목·설명 id와 초점 대상은 이력 ID로 나눈다(data-history-delete-for).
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
  return <p role="alert" className={styles.box_alert} data-history-delete-failed={status}>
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
  const [removals, set_removals] = useState<Record<string, RemovalStatus>>({});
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
  // 그 이력의 버튼(상세면 상세의 버튼, 목록이면 그 행의 버튼)
  const button_of = (id: string, kind: "delete" | "print") => {
    const host = dialog.current;
    if (!host) return null;
    if (detail_id.current === id) return host.querySelector<HTMLButtonElement>(kind === "delete" ? "[data-history-delete]" : "[data-history-print]");
    return host.querySelector<HTMLButtonElement>(`[data-history-item="${CSS.escape(id)}"] [data-history-item-${kind}]`);
  };
  useEffect(() => { detail_id.current = detail?.summary.id ?? null; }, [detail]);
  useEffect(() => {
    if (list_notice && !detail && focus_notice.current) { focus_notice.current = false; notice_line.current?.focus({ preventScroll: true }); }
  }, [list_notice, detail]);
  useEffect(() => {
    // 그 이력의 확인 상자 안 ‘취소’(다른 이력의 ‘지우는 중’ 상자가 함께 있어도)
    if (confirming) confirm_box(confirming)?.querySelector<HTMLButtonElement>("[data-history-delete-cancel]")?.focus({ preventScroll: true });
  }, [confirming]);
  const shown = detail?.status === "ready" ? detail.snapshot : null;
  const evidence_open = useEvidenceOpen(account.mode === "ready" ? account.store : null,
    { product_code: shown?.product.code ?? "", country: shown?.country.code ?? "sg" });

  function load_list() {
    if (account.mode !== "ready") return;
    const id = ++request.current;
    const seq = sync.current.begin_read();
    set_list({ status: "loading" });
    account.store.list_results().then(
      (items) => {
        if (id !== request.current || !sync.current.accept(seq)) return;
        set_list({ status: "ready", items: live(items) });
        // 삭제 뒤 목록 재조회에 실패했던 경우: 이번에 읽었으므로 ‘목록을 새로 불러왔어요’로 바꾼다
        if (reload_note.current) { set_list_notice(reload_note.current); reload_note.current = null; }
      },
      (error) => {
        if (id === request.current && !(error instanceof AccountChangedError)) set_list((old) => ({ status: "failed", after_delete: old.status === "failed" && old.after_delete }));
      },
    );
  }
  function open() {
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
  function show(summary: ResultSummary) {
    if (account.mode !== "ready") return;
    const id = ++request.current;
    waiting.current.clear();
    set_filter("전체");
    set_print_issue(null);
    set_removals({});
    set_list_notice(null);
    set_detail({ status: "loading", summary });
    account.store.get_result(summary.id).then((saved) => {
      if (id !== request.current) return;
      const snapshot = saved ? parse_snapshot(saved.snapshot) : null;
      set_detail(snapshot ? { status: "ready", summary, snapshot } : { status: "missing", summary });
    }, (error) => {
      if (id === request.current && !(error instanceof AccountChangedError)) set_detail({ status: "failed", summary });
    });
  }
  // PDF 출력: 상세(읽어 둔 스냅샷) 또는 목록 행(그 행의 결과를 읽어). 같은 저장 스냅샷 인쇄(history_print.ts).
  async function print(summary: ResultSummary, snapshot?: ReviewSnapshot) {
    if (account.mode !== "ready" || printing.current) return;
    const store = account.store;
    const from_list = !snapshot;
    printing.current = true;
    set_print_issue(null);
    // 같은 자리에 있는지: 상세에서 눌렀으면 같은 상세, 목록에서 눌렀으면 목록(조건은 그대로 유지된다)
    const here = () => !!dialog.current?.open && detail_id.current === (from_list ? null : summary.id);
    try {
      let shot = snapshot;
      if (!shot) {
        const saved = await store.get_result(summary.id);
        shot = saved ? parse_snapshot(saved.snapshot) ?? undefined : undefined;
        if (!shot) { if (here()) set_print_issue({ id: summary.id, text: print_texts.missing }); return; }
      }
      // 저장 스냅샷으로 만든 ‘수출 준비 서류 목록’(화면 필터·펼침과 무관)
      await open_history_print(summary, shot, dialog.current);
    } catch (error) {
      if (here() && !(error instanceof AccountChangedError)) set_print_issue({ id: summary.id, text: print_texts.failed });
    } finally {
      printing.current = false;
      if (here()) button_of(summary.id, "print")?.focus({ preventScroll: true });
    }
  }
  function back() {
    request.current += 1;
    waiting.current.clear();
    set_detail(null);
    set_removals({});
    set_print_issue(null);
    load_list();
  }
  function ask_delete(id: string) {
    set_print_issue(null);
    set_removal(id, "confirm");
  }
  function cancel_delete(id: string) {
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
    if (next !== "refresh" || account.mode !== "ready") return;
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
  // 상세·목록 행 공통 삭제(본인 이력만: storage.ts delete_result + DB 권한·RLS)
  function remove(summary: ResultSummary) {
    const id = summary.id;
    if (account.mode !== "ready" || removals[id] === "deleting") return;
    waiting.current.add(id);
    set_removal(id, "deleting");
    const ticket = sync.current.begin_delete();
    // 이 이력의 상세를 보고 있는지(닫았다가 같은 상세를 다시 열었어도 참) / 목록을 보고 있는지
    const on_detail = () => !!dialog.current?.open && detail_id.current === id;
    const on_list = () => !!dialog.current?.open && detail_id.current === null;
    const done = (outcome: DeleteOutcome) => {
      const next = sync.current.end_delete(ticket);
      // 지워졌으면(이 요청이 지웠거나 이미 없음) 기억해 두고 ③의 ‘저장됨’ 안내가 이 결과를 가리킬 때 거둔다. 화면을 떠났어도 알린다.
      if (outcome.status === "deleted") announce_result_deleted(id);
      // 같은 자리에서 기다렸는지(창을 닫거나, 다른 상세를 열거나, 목록으로 돌아가면 기다림이 끝난다)
      const waited = waiting.current.delete(id) && (on_detail() || on_list());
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
    delete_and_reload(account.store, id, sync.current.begin_read).then(done, (error) => {
      sync.current.end_delete(ticket);
      const waited = waiting.current.delete(id) && (on_detail() || on_list());
      set_removal(id, waited && !(error instanceof AccountChangedError) ? "unknown" : null);
    });
  }

  const removal = detail ? removals[detail.summary.id] : undefined;
  const items = list.status === "ready" ? box_items(list.items, box) : [];
  // 확인 중인 이력이 지금 보이는지(상세면 그 상세, 목록이면 검색·국가 조건을 통과한 행). 보이지 않는 확인은 Esc를 가로채지 않는다.
  const confirm_shown = !!confirming && (detail ? detail.summary.id === confirming : items.some((item) => item.id === confirming));
  // 검색·국가·정렬을 바꿀 때: 확인 중인 행이 새 조건에서 사라지면 그 확인을 해제한다
  // (다시 보이게 해도 확인은 열리지 않음 → Esc 한 번에 보관함이 닫힌다). 지우는 중·실패 표시는 그대로 둔다.
  function change_box(next: BoxFilter) {
    set_box(next);
    if (confirming && list.status === "ready" && !box_items(list.items, next).some((item) => item.id === confirming)) set_removal(confirming, null);
  }
  const filtered = box_filtered(box);
  const empty = list.status === "ready" ? box_empty(list.items.length, items.length) : null;

  return <>
    <button type="button" ref={opener} className={styles.history_button} data-history-open data-account-mode={account.mode} onClick={open}>{box_texts.name}</button>
    <dialog ref={dialog} className={styles.history} aria-labelledby="review_history_title"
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
        <p>{account.mode === "signed_out" ? "검토 결과 보관함은 로그인한 계정에만 저장돼요." : account_notice[account.mode]}</p>
        {account.mode === "signed_out" && <Link href={workspace_href("/login_management", country)}>로그인하러 가기</Link>}
      </div> : detail ? <div className={styles.history_body} data-history-detail={detail.summary.id}>
        <div className={styles.history_title_row}>
          <h3 className={styles.history_title} data-history-title>{title_of(detail.summary)}</h3>
          {detail.status === "ready" && <button type="button" className={styles.history_print} data-history-print
            onClick={() => print(detail.summary, detail.snapshot)}>PDF 출력</button>}
          {detail.status !== "loading" && <button type="button" className={styles.history_delete} data-history-delete
            disabled={removal === "deleting"} onClick={() => ask_delete(detail.summary.id)}>{delete_texts.button}</button>}
        </div>
        {(removal === "confirm" || removal === "deleting") && <DeleteConfirm id={detail.summary.id} title={title_of(detail.summary)} status={removal}
          on_cancel={() => cancel_delete(detail.summary.id)} on_go={() => remove(detail.summary)} />}
        {(removal === "failed" || removal === "unknown") && <DeleteFailed status={removal} on_retry={() => remove(detail.summary)} />}
        {print_issue?.id === detail.summary.id && <p role="alert">{print_issue.text}</p>}
        <p className={styles.history_meta}>
          <strong>{detail.summary.product_name}</strong> · {country_name(detail.summary.country)} · 저장 {format_time(detail.summary.saved_at)}
          {" · "}판정 대기 {detail.summary.pending_count}건 · <small>저장 당시 내용이에요. 이후 제품 정보·규칙·답이 바뀌어도 이 결과는 바뀌지 않아요.</small>
        </p>
        {detail.status === "loading" && <p role="status">결과를 불러오는 중이에요.</p>}
        {detail.status === "failed" && <p role="alert">결과를 불러오지 못했어요. <button type="button" onClick={() => show(detail.summary)}>다시 시도</button></p>}
        {detail.status === "missing" && <p role="alert">이 결과를 열 수 없어요(삭제됐거나 이 계정의 결과가 아니에요).</p>}
        {detail.status === "ready" && <SavedResult snapshot={detail.snapshot} filter={filter} set_filter={set_filter}
          evidence={{ open: evidence_open.open, opening: evidence_open.opening }} />}
      </div> : <div className={styles.history_body} data-history-box>
        {list_notice && <p ref={notice_line} tabIndex={-1} role="status" className={styles.history_notice} data-history-notice>{list_notice.text}</p>}
        {list.status === "loading" && <p role="status">이력을 불러오는 중이에요.</p>}
        {list.status === "failed" && <p role="alert" data-history-list-failed>{list.after_delete ? delete_texts.list_failed : "이력을 불러오지 못했어요."}{" "}
          <button type="button" onClick={load_list}>다시 시도</button></p>}
        {list.status === "ready" && list.items.length > 0 && <div className={styles.box_bar}>
          <div className={styles.box_filters} role="search">
            {/* type="search"는 Esc를 검색어 지우기에 먼저 써서 보관함이 한 번에 닫히지 않는다 → 글자 칸 + 검색 역할 */}
            <input type="text" role="searchbox" enterKeyHint="search" className={styles.box_input} value={box.query} placeholder={box_texts.search} aria-label={box_texts.search}
              data-history-search onChange={(event) => change_box({ ...box, query: event.target.value })} />
            <select className={styles.box_select} value={box.country} aria-label="수출국" data-history-country
              onChange={(event) => change_box({ ...box, country: event.target.value as BoxFilter["country"] })}>
              <option value="">{box_texts.all_countries}</option>
              {countries.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
            </select>
            <select className={styles.box_select} value={box.sort} aria-label="저장일 정렬" data-history-sort
              onChange={(event) => change_box({ ...box, sort: event.target.value as BoxFilter["sort"] })}>
              <option value="new">{box_texts.sort_new}</option>
              <option value="old">{box_texts.sort_old}</option>
            </select>
          </div>
          <p className={styles.box_count} aria-live="polite" data-history-count>{box_texts.count(items.length, list.items.length, filtered)}</p>
        </div>}
        {empty && <div className={styles.box_empty} data-history-empty={empty.kind}>
          <p role="status">{empty.text}</p>
          {empty.kind === "no_match" && <button type="button" data-history-reset onClick={() => change_box(box_default)}>{box_texts.reset}</button>}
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
            const status = removals[item.id];
            const busy = status === "deleting";
            const title_id = `history_box_title_${item.id}`;
            return <div key={item.id} className={styles.box_group} data-history-item={item.id} data-removal={status}>
              <div className={styles.box_row} role="row">
                <span role="cell" className={styles.box_title}><strong id={title_id} data-history-item-title>{title_of(item)}</strong></span>
                <span role="cell" className={styles.box_text} data-history-item-product>{item.product_name}</span>
                <span role="cell" className={styles.box_text} data-history-item-country={item.country}>{country_name(item.country)}</span>
                <span role="cell" className={styles.box_date} data-history-item-saved>{format_time(item.saved_at)}</span>
                <span role="cell"><span className={item.pending_count ? styles.badge_pending : styles.badge_confirmed}>
                  <span className={styles.box_card_only}>판정 대기 </span>{item.pending_count}건</span></span>
                <span role="cell" className={styles.box_actions} data-history-actions>
                  <button type="button" className={styles.box_open} data-history-item-open aria-describedby={title_id} disabled={busy}
                    onClick={() => show(item)}><span>열기</span></button>
                  <IconAction label="PDF 출력" kind="print" described_by={title_id} disabled={busy} on_click={() => print(item)}>
                    <path d="M7 9V3h10v6" /><path d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" /><path d="M7 14h10v7H7z" />
                  </IconAction>
                  <IconAction label="삭제" kind="delete" described_by={title_id} disabled={busy} on_click={() => ask_delete(item.id)}>
                    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
                  </IconAction>
                </span>
              </div>
              {(status === "confirm" || status === "deleting") && <div className={styles.box_panel}>
                <DeleteConfirm id={item.id} title={title_of(item)} status={status} on_cancel={() => cancel_delete(item.id)} on_go={() => remove(item)} /></div>}
              {(status === "failed" || status === "unknown") && <div className={styles.box_panel}>
                <DeleteFailed status={status} on_retry={() => remove(item)} /></div>}
              {print_issue?.id === item.id && <div className={styles.box_panel}><p role="alert" className={styles.box_alert}>{print_issue.text}</p></div>}
            </div>;
          })}
        </div>}
      </div>}
    </dialog>
  </>;
}

// 저장한 결과: 스냅샷의 체크리스트와 검토에 쓴 답·제품 관리 확인값. ‘답이 필요한 질문’은 버튼 없이 글로만 보인다.
// 검토에 사용한 답변(2026-12-06): 질문 원문(답변 당시)·질문 분류·문구 출처·‘결과 저장 시점 구성품’·답을 한 행에 둔다. 구성품 표시는 저장한 스냅샷 값이라
// 이후 제품 순서가 바뀌어도 그대로다. 구성품 표시가 없는 행(완제품 질문, 예전 이력)은 라벨을 예전처럼 보인다.
// evidence: 저장 당시 증빙 파일 열기(없으면 파일명만 보인다).
export function SavedResult({ snapshot, filter, set_filter, evidence }: {
  snapshot: ReviewSnapshot; filter: ChecklistFilter; set_filter: (value: ChecklistFilter) => void; evidence?: EvidenceActions;
}) {
  return <ChecklistView snapshot={snapshot} filter={filter} set_filter={set_filter} evidence={evidence}>
    <details className={styles.evidence} open>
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
