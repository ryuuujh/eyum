import type { ReactNode } from "react";
import type { Country } from "@/lib/workspace_navigation";
import { checklist_split, row_matches, type ChecklistRow } from "./checklist";
import type { Applicability, Question, ReviewProduct, Answers, Texts } from "./screening";
import { certificate_type_note } from "./eu_composite";
import { build_snapshot, type ReviewSnapshot } from "./review_snapshot";
import styles from "./regulations.module.css";
import result from "./checklist_result.module.css";

const filters = ["전체", "필수", "판정 대기", "해당 없음"] as const;
export type ChecklistFilter = Applicability | "전체";

export function DemoTag() {
  return <span className={styles.demo_tag}>시연 예시</span>;
}

export function OfficialTag({ label = "SFA 공식 규칙" }: { label?: string }) {
  return <span className={styles.official_tag}>{label}</span>;
}

// ③ 체크리스트 영역(지금 검토): 지금 답으로 스냅샷(review_snapshot.ts)을 만들어 ChecklistView로 그린다.
// 답하기 전에도 그린다. 미답 질문에 의존하는 행은 ‘답이 필요한 질문’과 그 질문으로 가는 버튼을 보인다(go_question, question_title).
export function ChecklistResult({ country, product, answers, texts, filter, set_filter, actions, go_question, question_title, children }: {
  country: Country; product: ReviewProduct; answers: Answers; texts: Texts;
  filter: ChecklistFilter; set_filter: (filter: ChecklistFilter) => void;
  actions: ReactNode; go_question?: (id: string) => void; question_title?: (question: Question) => string; children: ReactNode;
}) {
  const snapshot = build_snapshot(country, product, answers, texts, question_title);
  return <ChecklistView snapshot={snapshot} filter={filter} set_filter={set_filter} actions={actions} go_question={go_question}>{children}</ChecklistView>;
}

// 체크리스트 스냅샷을 그린다. 지금 검토와 저장한 검토 결과(내 검토 이력)가 같은 화면을 쓴다.
// go_question이 없으면(저장한 결과) ‘답이 필요한 질문’은 버튼 대신 글로만 보인다.
export function ChecklistView({ snapshot, filter, set_filter, actions, go_question, children }: {
  snapshot: ReviewSnapshot; filter: ChecklistFilter; set_filter: (filter: ChecklistFilter) => void;
  actions?: ReactNode; go_question?: (id: string) => void; children?: ReactNode;
}) {
  const { groups, tasks, basis, reasons, official_label } = snapshot;
  const rows = groups.flatMap((group) => group.rows);
  // 한 행이 둘 이상의 상태 필터에 나오는 경우(혼합 제품의 COMP 행). 전체 개수는 행 수로 한 번만 센다.
  const overlaps = rows.filter((row) => filters.filter((item) => item !== "전체" && row_matches(row, item)).length > 1);
  const unanswered = snapshot.unanswered.length;
  const source = snapshot.classification_source;
  // 판정 대기 종류가 있는 국가(싱가포르)만 3구분 요약을 보인다. 예전 스냅샷(종류 없음)과 프랑스는 그대로.
  const split = checklist_split(rows);

  return <>
    <section className={styles.card}>
      <div className={result.layout}>
        <div>
          <p className={styles.kicker}>{snapshot.country.name} 수출 검토 결과</p>
          <h2>남은 확인 사항 <span className={result.count}>{tasks.length}건</span></h2>
          {unanswered > 0 && <p className={styles.note}>아직 답하지 않은 제품 질문이 {unanswered}개 있어요.</p>}
          {tasks.length ? <ol className={result.tasks}>{tasks.map((task) =>
            <li key={task.action}><span className={result.owner}>{task.owner}</span><strong>{task.action}</strong></li>
          )}</ol> : <p className={styles.note}>현재 입력을 기준으로 추가로 확인할 사항이 없어요.</p>}
        </div>
        <aside className={result.basis}>
          <h3>검토에 사용한 정보</h3>
          <dl className={styles.facts}>
            {basis.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
          </dl>
          <details className={styles.evidence}><summary>판단 근거 보기</summary>
            {reasons.map((reason, index) => <p key={index}>{reason}</p>)}
            <a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>
          </details>
          {actions && <div className={`${styles.actions} ${result.basis_actions}`}>{actions}</div>}
        </aside>
      </div>
      {children}
    </section>
    <section className={styles.card}>
      <div className={result.list_head}>
        <h2>서류·절차 체크리스트 <DemoTag /></h2>
        <div role="group" aria-label="적용 상태 필터" className={result.filters}>
          {filters.map((item) => <button type="button" key={item} aria-pressed={item === filter}
            onClick={() => set_filter(item)}>
            {item} {rows.filter((row) => row_matches(row, item)).length}
          </button>)}
        </div>
      </div>
      {overlaps.length > 0 && <p className={`${styles.note} ${result.overlap_note}`} data-filter-overlap>
        <small>{overlaps.map((row) => `${row.name.replace(/ \(.*\)$/, "")}: ${filters.filter((item) => item !== "전체" && row_matches(row, item)).join("·")}`).join(" / ")}
          {" "}— 판정 단위별 상태가 달라 두 필터에 함께 나와요. 전체에서는 한 번만 셉니다.</small>
      </p>}
      <p className={styles.note}>{official_label
        ? `‘${official_label}’ 표시가 있는 항목만 공식 자료로 판정했습니다. 나머지 서류 목록과 적용 상태는 시연 예시입니다.`
        : "서류 목록과 적용 상태는 시연 예시입니다. 국가별 공식 데이터 연동과 서류 판정은 다음 작업에서 다룹니다."}</p>
      {split && <div className={result.group} data-checklist-split>
        <SplitList kind="ready" title="현재 준비할 서류" rows={split.ready} empty="지금 답으로 필수로 정해진 서류가 없어요. 판정 대기·추가 조사 항목이 정해지면 바뀔 수 있어요." />
        <SplitList kind="waiting" title="제품 정보가 부족해 판정 대기" rows={split.waiting} empty="정보가 부족해 기다리는 항목이 없어요." />
        <SplitList kind="research" title="현재 수록한 규정 범위 밖이라 추가 조사 필요" rows={split.research} empty="" />
      </div>}
      {groups.map((group) => {
        const visible = group.rows.filter((row) => row_matches(row, filter));
        if (!visible.length) return null;
        return <div key={group.title} className={result.group}>
          <h3>{group.title} <span>{visible.length}</span></h3>
          {visible.map((row) => {
            const need = row.waiting ?? [];
            // 행 상태와 다른 판정 단위(예: COMP 필수 행 안의 상온 봉지 판정 대기)와 증명서 유형 확인 단위는 접힌 상태에서도 보인다.
            const unit_marks = (row.units ?? []).filter((unit) => unit.status !== row.status || unit.check === "certificate_type");
            return <details key={row.id} className={result.row} data-row={row.id}
              open={(row.official && row.status === "필수") || need.length || row.conflicts?.length ? true : undefined}>
            <summary>
              <b className={result.row_name}><span className={result.arrow} aria-hidden="true">›</span>{row.name}{row.official && <OfficialTag label={row.official_label} />}</b>
              <span className={result.status} data-status={row.status}>{row.status}</span>
              <span className={result.row_owner}>{row.owner}</span>
              {(unit_marks.length > 0 || need.length > 0) && <span className={result.row_marks}>
                {unit_marks.map((unit) => <small key={unit.name} data-unit-mark={unit.name}>
                  {unit.name} · <span className={result.status} data-status={unit.status}>{unit.status}</span>{unit.check === "certificate_type" ? ` · ${certificate_type_note}` : ""}
                </small>)}
                {need.length > 0 && <small data-need-count>답이 필요한 질문 {need.length}개</small>}
              </span>}
              {row.conflicts?.length ? <span className={result.row_marks}><small data-conflict-mark>제품 정보 불일치 {row.conflicts.length}건</small></span> : null}
            </summary>
            <div className={result.row_detail}>
              {/* 제품 관리 확인값 충돌: 검토 답으로 덮어쓰지 않고 제품 관리에서 고친다(질문 없음). */}
              {row.conflicts?.length ? <div className={result.documents} data-conflicts role="note">
                <h4>판정 대기 · 제품 정보 불일치</h4>
                <ul>{row.conflicts.map((text) => <li key={text} data-conflict>{text}</li>)}</ul>
              </div> : null}
              {need.length > 0 && <div className={result.documents} data-waiting-questions>
                <h4>답이 필요한 질문 · 답하면 이 항목이 갱신돼요</h4>
                <ul>{need.map(({ label, text, target }) => <li key={target}>
                  {go_question ? <button type="button" className={result.question_link} data-target={target} onClick={() => go_question(target)}>
                    <small>{label}</small><span>{text}</span>
                  </button> : <span className={result.question_link} data-saved-need><small>{label}</small><span>{text}</span></span>}
                </li>)}</ul>
              </div>}
              <p><b>준비 시점</b> {row.timing}</p>
              <p>{row.reason}</p>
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
                {(row.documents.some((doc) => doc.kind) ? (["submit", "prep"] as const).map((kind) => ({
                  kind, title: kind === "submit" ? "제출 서류 · 선적마다 동봉" : "준비 업무 · 수출 전에 확인(제출 서류 아님)",
                  docs: row.documents!.filter((doc) => (doc.kind ?? "submit") === kind),
                })).filter((part) => part.docs.length) : [{ kind: "all", title: "준비할 자료 · 앱에서 준비 상태만 안내", docs: row.documents }]).map((part) => <div key={part.kind} data-doc-kind={part.kind}>
                  <h4>{part.title}</h4>
                  <ul>{part.docs.map((doc) => <li key={doc.name}>
                    <strong>{doc.name}</strong><small>{doc.owner}{doc.timing ? ` · ${doc.timing}` : ""} · 준비 필요{doc.reference ? ` · ${doc.reference}` : ""}</small>
                  </li>)}</ul>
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
          </details>;
          })}
        </div>;
      })}
      {filter !== "전체" && !rows.some((row) => row_matches(row, filter))
        && <p className={styles.note} role="status">‘{filter}’ 항목이 없어요.</p>}
    </section>
  </>;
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
