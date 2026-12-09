"use client";

// 내 검토 이력: 로그인한 사용자가 ‘검토 결과 저장’으로 남긴 결과 목록과 저장 당시 결과.
//   - 규제 탭 제목 옆 버튼으로 연다. 제품을 고르지 않아도 열 수 있다. 화면 위에 뜨는 창(dialog)이라 열고 닫아도 작성 중인 검토는 그대로다.
//   - 목록은 최신순(이력 제목, 제품명·수출국·저장일시, 판정 대기 건수). 제목은 저장할 때 정한 값이고, 제목 칸 이전 이력은
//     ‘제품명 · 수출국명 · 저장일’ 형식으로 보인다(result_title.ts title_of, 2026-12-09). 같은 제품·국가를 여러 번 저장하면 각각 따로 보인다. 항목을 열면 저장한 스냅샷을 그대로 그린다(지금 제품·규칙으로 다시 계산하지 않음).
//   - 계정이 바뀌면 화면이 이 창을 새로 만든다(selected_products.tsx의 key). 늦게 도착한 응답은 요청 번호로 버린다.
//   - PDF 출력(2026-12-09): 결과를 정상적으로 불러온 상세에서 제목 옆 ‘PDF 출력’ → ‘전체 검토 보고서’·‘체크리스트만 출력’ 중 하나.
//     이 상세의 요약과 저장 스냅샷만으로 인쇄 문서를 만들고(history_print.ts) 브라우저 인쇄 창을 연다. 저장 요청은 없고, 인쇄 창을 닫으면
//     같은 상세로 돌아와 ‘PDF 출력’ 버튼에 초점을 둔다. 필터·행 접힘과 무관하게 전체 체크리스트를 펼쳐 출력한다.
//   - 증빙(2026-12-07): 저장 당시 서류에 연결된 파일을 그 자리에서 연다(파일 ID로, 이후 교체와 무관). 그 결과의 제품·국가 파일일 때만 열린다.
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { countries, workspace_href, type Country } from "@/lib/workspace_navigation";
import { ChecklistView, type ChecklistFilter, type EvidenceActions } from "./checklist_result";
import { useEvidenceOpen } from "./use_evidence_open";
import { format_time } from "./regulation_review";
import { parse_snapshot, type ReviewSnapshot } from "./review_snapshot";
import { AccountChangedError, type ResultSummary } from "./storage";
import { title_of } from "./result_title";
import { open_history_print, print_kind_label, type PrintKind } from "./history_print";
import { account_notice, type ReviewAccount } from "./use_review_account";
import styles from "./regulations.module.css";

const country_name = (code: string) => countries.find((item) => item.code === code)?.name ?? code;

type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; items: ResultSummary[] };
type DetailState = { status: "loading"; summary: ResultSummary } | { status: "failed" | "missing"; summary: ResultSummary }
  | { status: "ready"; summary: ResultSummary; snapshot: ReviewSnapshot };

export function ReviewHistory({ account, country }: { account: ReviewAccount; country?: Country }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const request = useRef(0);
  const [list, set_list] = useState<ListState>({ status: "loading" });
  const [detail, set_detail] = useState<DetailState | null>(null);
  const [filter, set_filter] = useState<ChecklistFilter>("전체");
  const [print_menu, set_print_menu] = useState(false);
  const print_button = useRef<HTMLButtonElement>(null);
  const print_menu_id = useId();
  const shown = detail?.status === "ready" ? detail.snapshot : null;
  const evidence_open = useEvidenceOpen(account.mode === "ready" ? account.store : null,
    { product_code: shown?.product.code ?? "", country: shown?.country.code ?? "sg" });

  function load_list() {
    if (account.mode !== "ready") return;
    const id = ++request.current;
    set_list({ status: "loading" });
    account.store.list_results().then(
      (items) => { if (id === request.current) set_list({ status: "ready", items }); },
      (error) => { if (id === request.current && !(error instanceof AccountChangedError)) set_list({ status: "failed" }); },
    );
  }
  function open() {
    set_detail(null);
    dialog.current?.showModal();
    load_list();
  }
  function close() {
    request.current += 1;
    dialog.current?.close();
  }
  function show(summary: ResultSummary) {
    if (account.mode !== "ready") return;
    const id = ++request.current;
    set_filter("전체");
    set_print_menu(false);
    set_detail({ status: "loading", summary });
    account.store.get_result(summary.id).then((saved) => {
      if (id !== request.current) return;
      const snapshot = saved ? parse_snapshot(saved.snapshot) : null;
      set_detail(snapshot ? { status: "ready", summary, snapshot } : { status: "missing", summary });
    }, (error) => {
      if (id === request.current && !(error instanceof AccountChangedError)) set_detail({ status: "failed", summary });
    });
  }
  function close_print_menu() {
    set_print_menu(false);
    print_button.current?.focus({ preventScroll: true });
  }
  function print(kind: PrintKind) {
    if (detail?.status !== "ready") return;
    set_print_menu(false);
    open_history_print(detail.summary, detail.snapshot, kind, {
      host: dialog.current, on_done: () => print_button.current?.focus({ preventScroll: true }),
    });
  }
  function back() {
    request.current += 1;
    set_print_menu(false);
    set_detail(null);
    load_list();
  }

  return <>
    <button type="button" ref={opener} className={styles.history_button} data-history-open onClick={open}>내 검토 이력</button>
    {/* 출력 메뉴가 열려 있으면 초점이 버튼·선택지 어디에 있든 첫 Esc는 메뉴만 닫는다(keydown 기본 동작을 막아 dialog cancel이 생기지 않게).
        cancel 쪽 확인은 keydown을 거치지 않는 닫기 요청(뒤로 가기 등)용. 메뉴가 닫힌 뒤의 Esc는 기존처럼 창을 닫는다. */}
    <dialog ref={dialog} className={styles.history} aria-labelledby="review_history_title"
      onKeyDown={(event) => { if (event.key === "Escape" && print_menu) { event.preventDefault(); event.stopPropagation(); close_print_menu(); } }}
      onCancel={(event) => { if (print_menu) { event.preventDefault(); close_print_menu(); } }}
      onClose={() => { request.current += 1; opener.current?.focus({ preventScroll: true }); }}>
      <div className={styles.history_head}>
        <h2 id="review_history_title">{detail ? "저장한 검토 결과" : "내 검토 이력"}</h2>
        <div className={styles.actions}>
          {detail && <button type="button" data-history-back onClick={back}>목록으로</button>}
          <button type="button" data-history-close onClick={close}>닫기</button>
        </div>
      </div>
      {account.mode !== "ready" ? <div className={styles.history_body} role="status">
        <p>{account.mode === "signed_out" ? "내 검토 이력은 로그인한 계정에만 저장돼요." : account_notice[account.mode]}</p>
        {account.mode === "signed_out" && <Link href={workspace_href("/login_management", country)}>로그인하러 가기</Link>}
      </div> : detail ? <div className={styles.history_body} data-history-detail={detail.summary.id}>
        <div className={styles.history_title_row}>
          <h3 className={styles.history_title} data-history-title>{title_of(detail.summary)}</h3>
          {detail.status === "ready" && <button type="button" ref={print_button} className={styles.history_print} data-history-print
            aria-expanded={print_menu} aria-controls={print_menu ? print_menu_id : undefined} onClick={() => set_print_menu((open) => !open)}>PDF 출력</button>}
        </div>
        {detail.status === "ready" && print_menu && <div id={print_menu_id} className={styles.print_menu} role="group" aria-label="PDF 출력 종류" data-history-print-menu>
          <button type="button" data-history-print-kind="full" onClick={() => print("full")}>
            <strong>{print_kind_label.full}</strong><small>① HS 코드 → ② 제품 특성 질문과 답변 → ③ 체크리스트와 판단 근거</small>
          </button>
          <button type="button" data-history-print-kind="checklist" onClick={() => print("checklist")}>
            <strong>체크리스트만 출력</strong><small>남은 확인 사항과 서류별 판정·근거·준비 상태·담당자·준비 시점</small>
          </button>
          <p className={styles.note}>인쇄 창에서 ‘PDF로 저장’을 고르면 파일로 남아요. 화면의 필터·접힌 행과 관계없이 저장된 전체 항목을 펼쳐 출력해요.</p>
        </div>}
        <p className={styles.history_meta}>
          <strong>{detail.summary.product_name}</strong> · {country_name(detail.summary.country)} · 저장 {format_time(detail.summary.saved_at)}
          {" · "}판정 대기 {detail.summary.pending_count}건 · <small>저장 당시 내용이에요. 이후 제품 정보·규칙·답이 바뀌어도 이 결과는 바뀌지 않아요.</small>
        </p>
        {detail.status === "loading" && <p role="status">결과를 불러오는 중이에요.</p>}
        {detail.status === "failed" && <p role="alert">결과를 불러오지 못했어요. <button type="button" onClick={() => show(detail.summary)}>다시 시도</button></p>}
        {detail.status === "missing" && <p role="alert">이 결과를 열 수 없어요(삭제됐거나 이 계정의 결과가 아니에요).</p>}
        {detail.status === "ready" && <SavedResult snapshot={detail.snapshot} filter={filter} set_filter={set_filter}
          evidence={{ open: evidence_open.open, opening: evidence_open.opening }} />}
      </div> : <div className={styles.history_body}>
        {list.status === "loading" && <p role="status">이력을 불러오는 중이에요.</p>}
        {list.status === "failed" && <p role="alert">이력을 불러오지 못했어요. <button type="button" onClick={load_list}>다시 시도</button></p>}
        {list.status === "ready" && (list.items.length ? <ol className={styles.history_list}>{list.items.map((item) => <li key={item.id}>
          <button type="button" data-history-item={item.id} onClick={() => show(item)}>
            <strong data-history-item-title>{title_of(item)}</strong>
            <span>{item.product_name} · {country_name(item.country)} · {format_time(item.saved_at)}</span>
            <span className={item.pending_count ? styles.badge_pending : styles.badge_confirmed}>판정 대기 {item.pending_count}건</span>
          </button>
        </li>)}</ol> : <p role="status">아직 저장한 검토 결과가 없어요. ③ 체크리스트에서 ‘검토 결과 저장’을 누르면 여기에 남아요.</p>)}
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
