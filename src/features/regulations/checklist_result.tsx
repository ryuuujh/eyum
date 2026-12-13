import { useState, type ReactNode } from "react";
import { format_sg_code } from "./sg_hs_view";
import type { Country } from "@/lib/workspace_navigation";
import { checklist_split, official_note, row_matches, type ChecklistRow } from "./checklist";
import type { Applicability, Question, ReviewProduct, Answers, Texts } from "./screening";
import { certificate_type_note } from "./eu_composite";
import { build_snapshot, type ReviewSnapshot, type SnapshotDocument, type SnapshotNeed, type SnapshotRow } from "./review_snapshot";
import { ready_items, ready_key, type ReadyItem, type ReadyKeys } from "./ready_checks";
import { clean_file_name, evidence_accept, type EvidenceRef } from "./evidence";
import styles from "./regulations.module.css";
import result from "./checklist_result.module.css";

const filters = ["전체", "필수", "판정 대기", "해당 없음"] as const;
// 판정 단위(봉지 등)별 상태가 달라 두 개 이상의 판정 필터에 함께 걸리는 행. 화면의 겹침 안내와 이력 PDF의 건수 설명이 같이 쓴다.
export function filter_overlaps(rows: readonly Pick<ChecklistRow, "status" | "units" | "name">[]) {
  return rows.map((row) => ({ row, filters: filters.filter((item) => item !== "전체" && row_matches(row, item)) }))
    .filter((item) => item.filters.length > 1);
}
export const overlap_name = (row: Pick<ChecklistRow, "name">) => row.name.replace(/ \(.*\)$/, "");
export type ChecklistFilter = Applicability | "전체";

export function DemoTag() {
  return <span className={styles.demo_tag}>시연 예시</span>;
}

export function OfficialTag({ label = "SFA 공식 규칙" }: { label?: string }) {
  return <span className={styles.official_tag}>{label}</span>;
}

// ③ 체크리스트 영역(지금 검토): 지금 답으로 스냅샷(review_snapshot.ts)을 만들어 ChecklistView로 그린다.
// 답하기 전에도 그린다. 미답 질문과 서류별 추가 입력을 같은 이동 대상으로 묶는다.
// ready·set_ready: 이 국가 검토의 ‘준비 완료’ 체크(ready_checks.ts). 체크해도 판정(필수 등)은 그대로다.
// evidence: 이 제품·국가의 지금 증빙(기록 → 파일)과 첨부·열기 동작(evidence.ts). 첨부해도 체크·판정은 바뀌지 않는다.
export function ChecklistResult({ country, product, answers, texts, unanswered, filter, set_filter, actions, go_question, question_title, ready, set_ready, evidence, hs_notes, children }: {
  country: Country; product: ReviewProduct; answers: Answers; texts: Texts;
  unanswered?: Question[];
  filter: ChecklistFilter; set_filter: (filter: ChecklistFilter) => void;
  actions: ReactNode; go_question?: (id: string) => void; question_title?: (question: Question) => string;
  ready: ReadyKeys; set_ready: (entry: string, value: boolean) => void;
  hs_notes?: ReviewSnapshot["hs_notes"];
  evidence?: EvidenceActions & { current: ReadonlyMap<string, EvidenceRef> }; children?: ReactNode;
}) {
  const snapshot = build_snapshot(country, product, answers, texts, question_title, undefined, ready, evidence?.current, hs_notes);
  const pending = unanswered?.map((q) => ({ target: `q_${q.id}`, label: q.label, text: question_title?.(q) ?? q.title }));
  return <ChecklistView snapshot={snapshot} pending={pending} filter={filter} set_filter={set_filter} actions={actions} go_question={go_question} set_ready={set_ready}
    evidence={evidence}>{children}</ChecklistView>;
}

// 증빙 동작. 내 이력의 사본 편집에서는 파일 선택과 서버 업로드를 구분한다.
// unavailable: 지금 검토인데 첨부할 수 없는 이유(비로그인 등). 화면 위 안내에 한 번만 보인다.
export type EvidenceUploadState = { status: "uploading" | "failed"; name: string; message?: string; retryable?: boolean };
export type EvidenceActions = {
  open?: (ref: EvidenceRef) => void;
  opening?: { id: string; status: "opening" | "failed"; message?: string } | null;
  attach?: (item: ReadyItem, file: File) => void;
  selection?: {
    files: ReadonlyMap<string, File>;
    errors: ReadonlyMap<string, string>;
    cancel: (entry: string) => void;
  };
  detach?: (item: ReadyItem, file: EvidenceRef) => void;
  removal?: ReadonlyMap<string, "busy" | "failed">;
  pending?: ReadonlyMap<string, EvidenceUploadState>;
  retry?: (entry: string) => void;
  notice?: string;
  // 증빙 목록을 불러오지 못했을 때 다시 조회(안내 옆 버튼). 다시 불러오기 전에는 첨부·결과 저장을 하지 않는다.
  reload?: () => void;
};

// 서류 하나의 증빙 칸(준비 완료 칸 바로 옆). 첨부 전 ‘증빙 첨부’, 첨부 후 파일명(누르면 열기)과 ‘교체’.
// 저장한 결과(attach 없음)는 당시 파일명과 열기만. 파일이 없는 이력은 아무것도 그리지 않는다.
function EvidenceMark({ item, name, value, evidence }: { item: ReadyItem; name: string; value?: EvidenceRef; evidence?: EvidenceActions }) {
  const pending = evidence?.pending?.get(item.entry);
  const attach = evidence?.attach;
  const removal = evidence?.removal?.get(item.entry);
  const selection = evidence?.selection;
  const selected = selection?.files.get(item.entry);
  const invalid = selection?.errors.get(item.entry);
  if (!value && !pending && !attach) return null;
  const pick = (label: string, aria: string) => attach && <label className={result.evidence_pick}>
    {label}<input type="file" accept={evidence_accept} className={result.sr_only} aria-label={aria}
      onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) attach(item, file); }} />
  </label>;
  const opening = value && evidence?.opening?.id === value.id ? evidence.opening : null;
  if (selected && selection) {
    const filename = clean_file_name(selected.name);
    return <span className={result.evidence} data-evidence={item.key}>
      {invalid && <small role="alert">{invalid} 이전 선택을 유지했어요.</small>}
      <span className={result.evidence_selected} role="status" data-evidence-state="selected">
        <b>{value ? "교체 예정" : "첨부 예정"}</b><span title={filename}>{filename}</span>
      </span>
      <span className={result.evidence_buttons}>
        {pick("교체", `증빙 교체 · ${name}`)}
        <button type="button" className={result.evidence_action} aria-label={`증빙 선택 취소 · ${name}`}
          onClick={() => selection.cancel(item.entry)}>선택 취소</button>
      </span>
    </span>;
  }
  return <span className={result.evidence} data-evidence={item.key}>
    {invalid && <small role="alert">{invalid}</small>}
    {pending?.status === "uploading" ? <small data-evidence-state="uploading">올리는 중 · {pending.name}</small>
      : pending?.status === "failed" ? <>
        <small data-evidence-state="failed" role="alert">{pending.message ?? "올리지 못했어요"} · {pending.name}</small>
        {evidence?.retry && pending.retryable !== false && <button type="button" className={result.evidence_action} onClick={() => evidence.retry!(item.entry)}>다시 시도</button>}
      </> : null}
    {value ? <>
      {evidence?.open ? <button type="button" className={result.evidence_file} data-evidence-open={value.id} title={value.name}
        aria-label={`증빙 열기 · ${value.name} · ${name}`} onClick={() => evidence.open!(value)}>{value.name}</button>
        : <span className={result.evidence_file} title={value.name}>{value.name}</span>}
      {opening?.status === "opening" && <small>여는 중</small>}
      {opening?.status === "failed" && <small role="alert">{opening.message ?? "열지 못했어요"}</small>}
      {pending?.status !== "uploading" && (removal === "busy" ? <small role="status">삭제 중…</small> : attach && <span className={result.evidence_buttons}>
        {pick("교체", `증빙 교체 · ${name}`)}
        {evidence?.detach && <button type="button" className={`${result.evidence_action} ${result.evidence_delete}`} aria-label={`증빙 삭제 · ${name}`}
          onClick={() => { if (window.confirm(`‘${value.name}’을 현재 체크리스트에서 삭제할까요? 저장한 이력에서는 계속 열 수 있어요.`)) evidence.detach!(item, value); }}>삭제</button>}
      </span>)}
      {removal === "failed" && <small role="alert">삭제를 확인하지 못했어요. 다시 시도해 주세요.</small>}
    </> : pending?.status !== "uploading" && pick("증빙 첨부", `증빙 첨부 · ${name}`)}
  </span>;
}

// ‘준비 상태’ 칸 하나(2026-12-08 표시 정리). set_ready가 있으면(지금 검토) 체크 칸과 ‘미완료’/‘완료’ 글자, 없으면(저장한 결과) 저장 당시 상태를
// 읽기 전용 상자와 글자로 보인다. 저장 당시 기록이 없는 예전 이력(value undefined)은 그리지 않는다(‘미완료’로 단정하지 않는다).
// 체크 칸의 화면 읽기 이름은 ‘준비 완료 · 서류명(행 이름)’이라 같은 이름의 서류끼리도 구별되고, 체크 여부는 체크 칸 상태로 읽힌다(보이는 글자는 중복 낭독하지 않음).
// 글자도 같은 label 안이라 눌러도 이 서류만 바뀐다. set_ready에는 그 항목의 기록(entry, 대상 범위 포함)을 넘긴다.
export const ready_word = (value: boolean) => (value ? "완료" : "미완료");
function ReadyMark({ item, name, value, set_ready }: { item: ReadyItem; name: string; value?: boolean; set_ready?: (entry: string, value: boolean) => void }) {
  const item_key = item.key;
  const state = value ? "done" : "open";
  if (set_ready) return <label className={result.ready} data-ready-state={state} data-ready-item={item_key}>
    <input type="checkbox" checked={!!value} aria-label={`준비 완료 · ${name}`} onChange={(event) => set_ready(item.entry, event.currentTarget.checked)} />
    <span aria-hidden="true">{ready_word(!!value)}</span>
  </label>;
  if (value === undefined) return null;
  return <span className={result.ready_saved} data-ready-saved={state} data-ready-state={state} data-ready-item={item_key}>
    <span className={result.ready_box} aria-hidden="true">{value ? "✓" : ""}</span>
    <span>{ready_word(value)}</span><span className={result.sr_only}> · {name}</span>
  </span>;
}

// 서류 단위 항목의 진행 수. 분모는 지금 체크할 수 있는 하위 서류 수(ready_items, 대상을 구별할 수 없는 서류 제외), 분자는 그중 완료 수.
// recorded: 저장한 결과에 그 항목들의 준비 상태 기록이 하나라도 있는지(없으면 예전 이력의 ‘기록 없음’).
function ready_progress(row: SnapshotRow, items: readonly ReadyItem[]) {
  const ready_of = new Map((row.documents ?? []).flatMap((doc) => (doc.id ? [[ready_key(row.id, doc.id), doc.ready] as const] : [])));
  const values = items.map((item) => ready_of.get(item.key));
  return { done: values.filter(Boolean).length, total: items.length, recorded: values.some((value) => value !== undefined) };
}

function SfaPreparationList({ docs, row, items, shared_timing, set_ready, evidence }: {
  docs: SnapshotDocument[]; row: SnapshotRow; items: Map<string, ReadyItem>; shared_timing?: string;
  set_ready: (entry: string, value: boolean) => void; evidence?: EvidenceActions;
}) {
  const progress = ready_progress(row, [...items.values()]);
  return <div data-doc-kind="all">
    <div className={result.prep_heading}>
      <h4>준비 자료 · <span data-prep-count>{progress.done}/{progress.total} 완료</span></h4>
      {shared_timing && <small>{shared_timing}</small>}
    </div>
    <ul className={result.prep_list}>{docs.map((doc) => {
      const item = doc.id ? items.get(ready_key(row.id, doc.id)) : undefined;
      return <li key={doc.id ?? doc.name} data-doc={doc.id}>
        {item ? <label className={result.prep_label} data-ready-state={doc.ready ? "done" : "open"} data-ready-item={item.key}>
          <input type="checkbox" checked={!!doc.ready} aria-label={`준비 완료 · ${doc.name} (${row.name})`}
            onChange={(event) => set_ready(item.entry, event.currentTarget.checked)} />
          <strong>{doc.name}</strong>
          <span className={result.prep_state} aria-hidden="true">{ready_word(!!doc.ready)}</span>
        </label> : <strong className={result.prep_unavailable}>{doc.name}</strong>}
        <small>{[doc.owner, shared_timing ? undefined : doc.timing, item ? undefined : "준비 필요", doc.reference].filter(Boolean).join(" · ")}</small>
        {item && <EvidenceMark item={item} name={`${doc.name} (${row.name})`} value={doc.evidence} evidence={evidence} />}
      </li>;
    })}</ul>
  </div>;
}

// 미답 목록에는 아직 어느 서류에도 연결되지 않은 질문이, 행에는 이미 답한 질문의 재확인·추가 입력이 있을 수 있다.
// 필터와 관계없이 ②의 실제 이동 대상마다 한 번호를 부여한다. 이름이 같은 구성품도 서로 덮어쓰지 않는다.
function pending_checks(pending: SnapshotNeed[], rows: SnapshotRow[]) {
  const checks = new Map<string, SnapshotNeed & { number: number }>();
  for (const item of [...pending, ...rows.flatMap((row) => row.waiting ?? [])]) {
    if (!checks.has(item.target)) checks.set(item.target, { ...item, number: checks.size + 1 });
  }
  return checks;
}

const check_action = (target: string) => target.startsWith("input_") ? "입력하기" : "답변하기";

// 묶음을 접어도 진행 중인 업로드와 실패가 가려지지 않도록 한다. 파일 조작은 각 하위 서류에만 둔다.
function group_evidence(row: SnapshotRow, items: ReadyItem[], evidence?: EvidenceActions) {
  const count = row.documents?.filter((doc) => doc.evidence).length ?? 0;
  const states = items.map(({ entry }) => evidence?.pending?.get(entry)?.status ?? evidence?.removal?.get(entry));
  if (states.includes("failed")) return <small role="alert">증빙 처리 실패 · 펼쳐서 확인</small>;
  if (states.includes("uploading") || states.includes("busy")) return <small role="status">증빙 처리 중</small>;
  if (count) return <small>증빙 {count}건</small>;
  return evidence?.attach ? <small>서류별 증빙 첨부 가능</small> : null;
}

function ReviewOverview({ snapshot, actions, archived }: {
  snapshot: ReviewSnapshot; actions?: ReactNode; archived?: boolean;
}) {
  const { tasks, basis, reasons, classification_source: source, hs_notes } = snapshot;
  const candidates = !!hs_notes?.length && <details className={styles.evidence} open>
    <summary>검토 중인 HS 후보 {hs_notes.length}개</summary>
    <ul className={styles.hs_saved}>{hs_notes.map(note => <li key={note.code}>
      <strong>{format_sg_code(note.code)}</strong> {note.name}
    </li>)}</ul>
  </details>;
  const remaining = <>남은 확인 사항 <span className={result.count}>{tasks.length}건</span></>;
  const info = <div className={result.layout}>
    <div>
      {archived && <>
        <p className={styles.kicker}>{snapshot.country.name} 수출 검토 결과</p>
        <h2>{remaining}</h2>
        {snapshot.unanswered.length > 0 && <p className={styles.note}>아직 답하지 않은 제품 질문이 {snapshot.unanswered.length}개 있어요.</p>}
      </>}
      {tasks.length ? <ol className={result.tasks}>{tasks.map((task) =>
        <li key={task.action}><span className={result.owner}>{task.owner}</span><strong>{task.action}</strong></li>
      )}</ol> : <p className={styles.note}>현재 입력을 기준으로 추가로 확인할 사항이 없어요.</p>}
    </div>
    <aside className={result.basis}>
      <h3>검토에 사용한 정보</h3>
      <dl className={styles.facts}>
        {basis.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
      </dl>
      {archived && candidates}
      <details className={styles.evidence}><summary>판단 근거 보기</summary>
        {reasons.map((reason, index) => <p key={index}>{reason}</p>)}
        <a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>
      </details>
    </aside>
  </div>;
  if (archived) return info;

  return <>
    <div className={result.review_tools}>
      <h2>{snapshot.country.name} 수출 검토 결과</h2>
      {actions && <div className={`${styles.actions} ${result.basis_actions}`}>{actions}</div>}
    </div>
    <details className={styles.evidence} data-review-overview>
      <summary>{remaining} · 검토에 사용한 정보</summary>
      {info}
    </details>
    {candidates}
  </>;
}

// 체크리스트 스냅샷을 그린다. 지금 검토와 저장한 검토 결과(내 검토 이력)가 같은 화면을 쓴다.
// go_question이 없으면(저장한 결과) ‘답이 필요한 질문’은 버튼 대신 글로만 보인다.
// set_ready가 있으면(지금 검토) ‘준비 완료’를 체크 칸으로, 없으면(저장한 결과) 저장 당시 상태를 읽기 전용으로 보인다.
export function ChecklistView({ snapshot, pending, filter, set_filter, actions, go_question, set_ready, evidence, children, archived }: {
  snapshot: ReviewSnapshot; filter: ChecklistFilter; set_filter: (filter: ChecklistFilter) => void;
  pending?: SnapshotNeed[];
  actions?: ReactNode; go_question?: (id: string) => void; set_ready?: (entry: string, value: boolean) => void;
  evidence?: EvidenceActions; children?: ReactNode; archived?: boolean;
}) {
  const { groups, official_label } = snapshot;
  const rows = groups.flatMap((group) => group.rows);
  const checks = pending_checks(pending ?? [], rows);
  const [expanded, set_expanded] = useState<ReadonlySet<string>>(() => new Set());
  const visible_rows = rows.filter((row) => row_matches(row, filter));
  const all_open = visible_rows.every((row) => expanded.has(row.id));
  // ③에서 보이는 행만 변경한다. 필터로 가려 둔 행과 체크·증빙은 건드리지 않는다.
  function expand_rows(ids: string[], open: boolean) {
    set_expanded((previous) => {
      if (ids.every((id) => previous.has(id) === open)) return previous;
      const next = new Set(previous);
      for (const id of ids) {
        if (open) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  // 한 행이 둘 이상의 상태 필터에 나오는 경우(혼합 제품의 COMP 행). 전체 개수는 행 수로 한 번만 센다.
  const overlaps = filter_overlaps(rows);
  // 판정 대기 종류가 있는 국가(싱가포르)만 3구분 요약을 보인다. 예전 스냅샷(종류 없음)과 프랑스는 그대로.
  const split = checklist_split(rows);
  const split_lists = split && <>
    <SplitList kind="ready" title="현재 준비할 서류·확인 업무" rows={split.ready} empty="지금 답으로 필수로 정해진 항목이 없어요. 판정 대기·추가 조사 항목이 정해지면 바뀔 수 있어요." />
    <SplitList kind="waiting" title="제품 정보가 부족해 판정 대기" rows={split.waiting} empty="정보가 부족해 기다리는 항목이 없어요." />
  </>;
  // 저장한 결과에 ‘준비 완료’ 기록이 없음(이 기능 이전의 이력): 체크할 항목이 있는데 어느 항목에도 기록이 없다.
  const ready_unrecorded = !set_ready && rows.some((row) => ready_items(row).length)
    && !rows.some((row) => row.ready !== undefined || row.documents?.some((doc) => doc.ready !== undefined));

  return <>
    {go_question && checks.size > 0 && <section className={`${styles.card} ${result.pending}`} data-checklist="partial">
      <div className={result.pending_head}>
        <h2>제품 특성 확인 <span className={result.count}>{checks.size}건</span></h2>
        <span>항목을 선택하면 ②에서 바로 답변할 수 있어요.</span>
      </div>
      <ol className={styles.pending_list}>{[...checks.values()].map(({ target, label, text, number }) =>
        <li key={target}>
          <button type="button" data-target={target} onClick={() => go_question(target)}>
            <b>{number}</b>
            <small>{label}</small>
            <span>{text}</span>
            <strong>{check_action(target)} <span aria-hidden="true">›</span></strong>
          </button>
        </li>
      )}</ol>
    </section>}
    <section className={archived ? styles.card : `${styles.card} ${result.overview}`}>
      <ReviewOverview snapshot={snapshot} actions={actions} archived={archived} />
      {children}
    </section>
    <section className={styles.card}>
      <div className={result.list_head}>
        <h2>서류·절차 체크리스트 <DemoTag /></h2>
        {!archived && visible_rows.length > 0 && <button type="button" className={result.toggle_rows} data-toggle-rows
          onClick={() => expand_rows(visible_rows.map((row) => row.id), !all_open)}>
          {filter === "전체" ? "전체" : "필터 결과"} {all_open ? "접기" : "펼치기"}
          <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d={all_open ? "M4 7l4-4 4 4M4 13l4-4 4 4" : "M4 3l4 4 4-4M4 9l4 4 4-4"} />
          </svg>
        </button>}
        <div role="group" aria-label="적용 상태 필터" className={result.filters}>
          {filters.map((item) => <button type="button" key={item} aria-pressed={item === filter}
            onClick={() => set_filter(item)}>
            {item} {rows.filter((row) => row_matches(row, item)).length}
          </button>)}
        </div>
      </div>
      {overlaps.length > 0 && <p className={`${styles.note} ${result.overlap_note}`} data-filter-overlap>
        <small>{overlaps.map(({ row, filters: shared }) => `${overlap_name(row)}: ${shared.join("·")}`).join(" / ")}
          {" "}— 판정 단위별 상태가 달라 두 필터에 함께 나와요. 전체에서는 한 번만 셉니다.</small>
      </p>}
      <p className={archived ? styles.note : result.list_note}>{official_note(rows, official_label)}</p>
      {set_ready && !archived && <p className={result.list_note} data-ready-note>묶음은 펼쳐서 서류별로 체크하고 증빙을 첨부하세요. 첨부해도 자동으로 완료되지 않으며, 체크해도 규제 판정은 그대로예요.{evidence?.notice ? ` ${evidence.notice}` : ""}
        {evidence?.reload && <> <button type="button" className={result.evidence_action} data-evidence-reload onClick={evidence.reload}>증빙 목록 다시 불러오기</button></>}</p>}
      {ready_unrecorded && <p className={styles.note} data-ready-unrecorded>이 결과는 서류별 준비 상태 기록 기능이 생기기 전에 저장돼 준비 상태 기록이 없어요(‘기록 없음’).</p>}
      {split && <div className={result.group} data-checklist-split>
        {archived ? split_lists : <details className={result.split_overview}>
          <summary>준비할 서류와 판정 대기 항목 요약</summary>
          {split_lists}
        </details>}
        <SplitList kind="research" title="현재 수록한 규정 범위 밖이라 추가 조사 필요" rows={split.research} empty="" />
      </div>}
      {groups.map((group) => {
        const visible = group.rows.filter((row) => row_matches(row, filter)).map((row) => ({ row, items: ready_items(row) }));
        if (!visible.length) return null;
        const evidence_column = visible.some(({ row, items }) => !row.documents?.length && items[0]
          && (row.evidence || evidence?.attach || evidence?.pending?.has(items[0].entry)));
        return <div key={group.title} className={result.group} data-evidence-column={evidence_column || undefined}>
          <h3>{group.title} <span>{visible.length}</span></h3>
          {/* 열 제목(보이는 안내만). 화면 읽기 프로그램은 각 체크 칸·버튼 이름에 서류명이 있어 열 제목 없이도 구별한다. */}
          <div className={result.col_head} aria-hidden="true" data-col-head>
            <span className={result.col_head_main}><span>서류·항목</span><span data-col="status">규제 판정</span><span data-col="owner">담당자</span></span>
            <span data-col="ready">준비 상태</span>
            {evidence_column && <span data-col="evidence">증빙</span>}
          </div>
          {visible.map(({ row, items }) => {
            const need = row.waiting ?? [];
            const archived_open = (row.official && row.status === "필수") || !!need.length || !!row.conflicts?.length;
            // 행 상태와 다른 판정 단위(예: COMP 필수 행 안의 상온 봉지 판정 대기)와 증명서 유형 확인 단위는 접힌 상태에서도 보인다.
            const unit_marks = (row.units ?? []).filter((unit) => unit.status !== row.status || unit.check === "certificate_type");
            const item_of = new Map(items.map((item) => [item.key, item]));
            const by_doc = items.length > 0 && !!row.documents?.length;
            const doc_info = by_doc && !archived && group_evidence(row, items, evidence);
            const compact_sfa = row.id === "sfa_meat_fat" && by_doc && !!set_ready && !archived;
            const first_timing = row.documents?.[0]?.timing;
            const shared_timing = compact_sfa && first_timing && row.documents?.every((doc) => doc.timing === first_timing) ? first_timing : undefined;
            return <div key={row.id} className={result.row_line} data-row-line={row.id}>
            <details className={result.row} data-row={row.id} data-doc-list={by_doc || undefined} data-compact-sfa={compact_sfa ? true : undefined}
              open={archived ? (archived_open || undefined) : expanded.has(row.id)}
              onToggle={archived ? undefined : (event) => expand_rows([row.id], event.currentTarget.open)}>
            <summary>
              <b className={result.row_name}><span className={result.arrow} aria-hidden="true">›</span>{row.name}{row.official && <OfficialTag label={row.official_label} />}</b>
              <span className={result.status} data-status={row.status}>{row.status}</span>
              <span className={result.row_owner}>{row.owner}</span>
              {(unit_marks.length > 0 || need.length > 0 || doc_info) && <span className={result.row_marks}>
                {unit_marks.map((unit) => <small key={unit.name} data-unit-mark={unit.name}>
                  {unit.name} · <span className={result.status} data-status={unit.status}>{unit.status}</span>{unit.check === "certificate_type" ? ` · ${certificate_type_note}` : ""}
                </small>)}
                {need.length > 0 && <small data-need-count>{!go_question ? `답이 필요한 질문 ${need.length}개`
                  : need.length <= 3 ? `제품 특성 확인 · ${need.map((item) => checks.get(item.target)!.number + "번").join(", ")}`
                  : `제품 특성 확인 · ${need.length}건`}</small>}
                {doc_info}
              </span>}
              {row.conflicts?.length ? <span className={result.row_marks}><small data-conflict-mark>제품 정보 불일치 {row.conflicts.length}건</small></span> : null}
            </summary>
            <div className={result.row_detail}>
              {/* 제품 관리 확인값 충돌: 검토 답으로 덮어쓰지 않고 제품 관리에서 고친다(질문 없음). */}
              {row.conflicts?.length ? <div className={result.documents} data-conflicts role="note">
                <h4>판정 대기 · 제품 정보 불일치</h4>
                <ul>{row.conflicts.map((text) => <li key={text} data-conflict>{text}</li>)}</ul>
              </div> : null}
              {need.length > 0 && (go_question ? <div className={result.shortcuts} data-waiting-questions>
                {need.map(({ label, target, text }) => {
                  const number = checks.get(target)!.number;
                  return <button key={target} type="button" data-row-target={target} onClick={() => go_question(target)}
                    aria-label={`${number}번 ${check_action(target)} · ${label} · ${text}`}>
                    {number}번 {check_action(target)} <span aria-hidden="true">›</span>
                  </button>;
                })}
              </div> : <div className={result.documents} data-waiting-questions>
                <h4>답이 필요한 질문 · 답하면 이 항목이 갱신돼요</h4>
                <ul>{need.map(({ label, text, target }) => <li key={target}>
                  <span className={result.question_link} data-saved-need><small>{label}</small><span>{text}</span></span>
                </li>)}</ul>
              </div>)}
              {!shared_timing && <p><b>준비 시점</b> {row.timing}</p>}
              <p>{row.reason}</p>
              {set_ready && !archived && row.id === "sg_retail_label" && snapshot.country.code === "sg" &&
                <p><a href={`/labels?country=sg&product=${encodeURIComponent(snapshot.product.code)}`} target="_blank" rel="noreferrer">
                  라벨링에서 이 제품의 저장된 영문 라벨 확인 (새 탭) ↗
                </a></p>}
              {row.units && <div className={result.documents}>
                <h4>판정 단위별 결과</h4>
                <ul>{row.units.map((unit) => <li key={unit.name} data-unit={unit.name}>
                  <strong>{unit.name} · <span className={result.status} data-status={unit.status}>{unit.status}</span></strong>
                  <small>{unit.note}</small>
                  {unit.cn && <small data-cn>{unit.cn}</small>}
                </li>)}</ul>
                {row.scope_basis && <p className={styles.note}><small>적용 품목 범위 근거 · {row.scope_basis}</small></p>}
              </div>}
              {row.documents && <div className={result.documents}>
                {/* 서류 종류(kind)가 있으면 제출 서류와 준비 업무를 나눠 보인다. 없으면(예전 저장 이력·육류 평가 자료) 한 목록. */}
                {compact_sfa ? <SfaPreparationList docs={row.documents} row={row} items={item_of} shared_timing={shared_timing} set_ready={set_ready} evidence={evidence} />
                : (row.documents.some((doc) => doc.kind) ? (["submit", "prep"] as const).map((kind) => ({
                  kind, title: kind === "submit" ? "제출 서류 · 선적마다 동봉" : "준비 업무 · 수출 전에 확인(제출 서류 아님)",
                  docs: row.documents!.filter((doc) => (doc.kind ?? "submit") === kind),
                })).filter((part) => part.docs.length) : [{ kind: "all", title: "준비할 자료 · 앱에서 준비 상태만 안내", docs: row.documents }]).map((part) => <div key={part.kind} data-doc-kind={part.kind}>
                  <h4>{part.title}</h4>
                  <ul>{part.docs.map((doc) => {
                    const item = by_doc && doc.id ? item_of.get(ready_key(row.id, doc.id)) : undefined;
                    // 준비 완료 표시(체크 칸 또는 저장 당시 기록)가 있는 서류는 고정 문구 ‘준비 필요’를 빼고 담당자·시점·참고값만 둔다(2026-12-07).
                    // 기록이 없는 예전 이력·체크할 수 없는 서류는 예전처럼 ‘준비 필요’를 보인다. 행의 판정 ‘필수’는 그대로다.
                    const marked = !!item && (!!set_ready || doc.ready !== undefined);
                    return <li key={doc.id ?? doc.name} data-doc={doc.id}>
                      <strong>{doc.name}</strong><small>{[doc.owner, doc.timing, marked ? null : "준비 필요", doc.reference].filter(Boolean).join(" · ")}</small>
                      {item && <span className={result.doc_marks}>
                        <ReadyMark item={item} name={`${doc.name} (${row.name})`} value={doc.ready} set_ready={set_ready} />
                        <EvidenceMark item={item} name={`${doc.name} (${row.name})`} value={doc.evidence} evidence={evidence} />
                      </span>}
                    </li>;
                  })}</ul>
                </div>)}
                <p className={result.approval} role="note"><b>{row.approval_label ?? "실제 승인 여부"}</b> {row.approval}</p>
                {row.submit && <a href={row.submit.url} target="_blank" rel="noreferrer">{row.submit.name} ↗</a>}
              </div>}
              <div className={result.sources}>
                <p><a href={row.source.url} target="_blank" rel="noreferrer">{row.source.name} ↗</a> · 자료 확인일 <time dateTime={row.source.checked_on}>{row.source.checked_on}</time></p>
                {row.more_sources?.map((more) => <p key={more.url}>
                  <a href={more.url} target="_blank" rel="noreferrer">{more.name} ↗</a> · 확인일 <time dateTime={more.checked_on}>{more.checked_on}</time>
                </p>)}
              </div>
            </div>
          </details>
            <ReadyCell row={row} by_doc={by_doc} items={items} set_ready={set_ready} />
            {evidence_column && !by_doc && items[0] && <div className={result.row_evidence} data-row-evidence={row.id}>
              <EvidenceMark item={items[0]} name={row.name} value={row.evidence} evidence={evidence} />
            </div>}
          </div>;
          })}
        </div>;
      })}
      {filter !== "전체" && !visible_rows.length
        && <p className={styles.note} role="status">‘{filter}’ 항목이 없어요.</p>}
    </section>
  </>;
}

// 행 오른쪽의 ‘준비 상태’ 칸(접힌 행에서도 보인다, 2026-12-08 표시 정리). 체크 대상은 기존 ready_items 그대로다.
//   - 행 단위 항목(CI·PL 등): 체크 칸 + ‘미완료’/‘완료’(저장한 결과는 저장 당시 상태). 증빙은 오른쪽 독립 열에 둔다.
//   - 서류 단위 항목: ‘n/m 완료’만(서류별 체크 칸과 증빙은 펼친 행의 서류 목록에 있다).
//   - 체크 대상이 없는 행(판정 대기·해당 없음 등): ‘—’. 저장한 결과에 준비 상태 기록이 없으면 ‘기록 없음’(미완료로 보이지 않는다).
function ReadyCell({ row, by_doc, items, set_ready }: {
  row: SnapshotRow; by_doc: boolean; items: ReadyItem[]; set_ready?: (entry: string, value: boolean) => void;
}) {
  const unrecorded = <small className={result.ready_unrecorded} data-ready-unrecorded-cell={row.id}>기록 없음<span className={result.sr_only}> · {row.name}</span></small>;
  // 준비 체크 도입 전 형식의 저장 이력: ‘필수’ 행에 하위 서류는 있지만 서류 ID·ready가 모두 없다(예: 예전 프랑스 COMP).
  // 지금 형식의 ‘필수’ 서류는 모두 ID가 있으므로, 이 경우는 체크 대상이 아니라 기록이 없는 것으로 보고 ‘기록 없음’을 보인다(저장 데이터는 그대로).
  if (!items.length && !set_ready && row.status === "필수" && row.documents?.length
    && row.documents.every((doc) => !doc.id && doc.ready === undefined)) return <span className={result.ready_cell} data-ready-cell={row.id}>{unrecorded}</span>;
  if (!items.length) return <span className={result.ready_cell} data-ready-cell={row.id}>
    <span className={result.ready_none} data-ready-none={row.id}><span aria-hidden="true">—</span><span className={result.sr_only}>준비 상태 체크 대상 아님 · {row.name}</span></span>
  </span>;
  if (!by_doc) return <span className={result.ready_cell} data-ready-cell={row.id}>
    {!set_ready && row.ready === undefined ? unrecorded : <ReadyMark item={items[0]} name={row.name} value={row.ready} set_ready={set_ready} />}
  </span>;
  const progress = ready_progress(row, items);
  if (!set_ready && !progress.recorded) return <span className={result.ready_cell} data-ready-cell={row.id}>{unrecorded}</span>;
  return <span className={result.ready_cell} data-ready-cell={row.id}>
    <small className={result.ready_count} data-ready-count={row.id} data-ready-state={progress.done === progress.total ? "done" : "open"}>
      {progress.done}/{progress.total} 완료<span className={result.sr_only}> · {row.name}</span>
    </small>
  </span>;
}

// 저장한 결과의 행 ‘준비 상태’ 칸 값(2026-12-09, PDF 출력용). 위 ReadyCell의 저장한 결과(set_ready 없음) 분기와 같은 규칙이다
// (회귀 시험 regulations_history_print_test.mts가 두 결과를 대조한다): 체크 대상 없음 ‘—’, 기록 없는 예전 이력 ‘기록 없음’, 행 단위 완료/미완료, 서류 단위 n/m 완료.
export type SavedReadyCell = { kind: "none" } | { kind: "unrecorded" } | { kind: "row"; value: boolean } | { kind: "count"; done: number; total: number };
export function saved_ready_cell(row: SnapshotRow): SavedReadyCell {
  const items = ready_items(row);
  if (!items.length && row.status === "필수" && row.documents?.length && row.documents.every((doc) => !doc.id && doc.ready === undefined)) return { kind: "unrecorded" };
  if (!items.length) return { kind: "none" };
  if (!row.documents?.length) return row.ready === undefined ? { kind: "unrecorded" } : { kind: "row", value: row.ready };
  const progress = ready_progress(row, items);
  return progress.recorded ? { kind: "count", done: progress.done, total: progress.total } : { kind: "unrecorded" };
}
// 서류 하나의 저장 당시 준비 상태(서류 단위 항목). 체크 대상이 아니면 null, 기록이 없으면 undefined.
export function saved_doc_ready(row: SnapshotRow, doc: SnapshotDocument): boolean | undefined | null {
  const items = ready_items(row);
  if (!items.length || !row.documents?.length || !doc.id || !items.some((item) => item.key === ready_key(row.id, doc.id!))) return null;
  return doc.ready;
}

// 3구분 요약의 한 묶음. 행 이름·상태만 보이고, 서류·근거는 아래 행을 펼쳐 본다.
function SplitList({ kind, title, rows, empty }: { kind: string; title: string; rows: ChecklistRow[]; empty: string }) {
  if (!rows.length && !empty) return null;
  return <div data-split={kind}>
    <h3>{title} <span>{rows.length}</span></h3>
    {rows.length ? <ul>{rows.map((row) => <li key={row.id} data-split-row={row.id}>
      {row.name}{row.wait_kind === "official" ? " · 현지 수입자/SFA 확인 필요" : row.wait_kind === "conflict" ? " · 제품 정보 불일치" : ""}
      {row.documents?.length ? <small> — {row.documents.map((doc) => doc.name).join(", ")}</small> : null}
    </li>)}</ul> : <p className={styles.note}>{empty}</p>}
  </div>;
}
