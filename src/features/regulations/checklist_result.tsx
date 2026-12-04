import type { ReactNode } from "react";
import type { Country } from "@/lib/workspace_navigation";
import { build_checklist, classification_sources, row_matches, row_waiting_questions } from "./checklist";
import { hs6_state_label } from "./hs6";
import { animal_finding, classification, steam_answer, type Answers, type Applicability, type ReviewProduct, type Texts } from "./screening";
import { review_questions, sfa_meat_fat_finding } from "./sfa_meat_fat";
import { certificate_type_note, fr_comp_finding } from "./eu_composite";
import type { Question } from "./screening";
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

// ③ 체크리스트 영역: 남은 확인 사항과 서류·절차 체크리스트. 목록과 적용 상태는 시연 예시다.
// 답하기 전에도 그린다. 미답 질문에 의존하는 행은 ‘답이 필요한 질문’과 그 질문으로 가는 버튼을 보인다(go_question, question_title).
export function ChecklistResult({ country, product, answers, texts, filter, set_filter, edit, restart, go_question, question_title, children }: {
  country: Country; product: ReviewProduct; answers: Answers; texts: Texts;
  filter: ChecklistFilter; set_filter: (filter: ChecklistFilter) => void;
  edit?: () => void; restart: () => void;
  go_question?: (id: string) => void; question_title?: (question: Question) => string; children: ReactNode;
}) {
  const groups = build_checklist(country, product, answers, texts);
  const rows = groups.flatMap((group) => group.rows);
  const code = classification(product, steam_answer(product, answers), country.code);
  const animal = animal_finding(product, answers);
  const tasks = rows.flatMap((row) => row.follow_ups ?? []);
  if (code.follow_up) tasks.unshift(code.follow_up);
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
  const comp = country.code === "fr" ? fr_comp_finding(product, answers, texts) : null;
  const official_row = rows.find((row) => row.official);
  const official_label = official_row ? official_row.official_label ?? "SFA 공식 규칙" : null;
  const all_questions = review_questions(product, country.code, answers);
  const waiting = all_questions.filter((question) => !answers[question.id]);
  // 한 행이 둘 이상의 상태 필터에 나오는 경우(혼합 제품의 COMP 행). 전체 개수는 행 수로 한 번만 센다.
  const overlaps = rows.filter((row) => filters.filter((item) => item !== "전체" && row_matches(row, item)).length > 1);
  const unanswered = waiting.length;
  const source = classification_sources[country.code];

  return <>
    <section className={styles.card}>
      <div className={result.layout}>
        <div>
          <p className={styles.kicker}>{country.name} 수출 검토 결과</p>
          <h2>남은 확인 사항 <span className={result.count}>{tasks.length}건</span></h2>
          {unanswered > 0 && <p className={styles.note}>아직 답하지 않은 제품 질문이 {unanswered}개 있어요.</p>}
          {tasks.length ? <ol className={result.tasks}>{tasks.map((task) =>
            <li key={task.action}><span className={result.owner}>{task.owner}</span><strong>{task.action}</strong></li>
          )}</ol> : <p className={styles.note}>현재 입력을 기준으로 추가로 확인할 사항이 없어요.</p>}
        </div>
        <aside className={result.basis}>
          <h3>검토에 사용한 정보</h3>
          <dl className={styles.facts}>
            <div><dt>검토 제품</dt><dd>{product.name}</dd></div>
            <div><dt>HS 6자리</dt><dd>{product.hs6 ?? (product.hs.kind === "registered" ? `${product.hs.value} · ${hs6_state_label(product.hs)}` : hs6_state_label(product.hs))}</dd></div>
            <div><dt>현지 품목코드</dt><dd>{code.title}</dd></div>
            <div><dt>동물성 원료 관련 서류</dt><dd>{animal.status}</dd></div>
            {sfa && <div><dt>SFA 육류·동물성 유지 평가</dt><dd>{sfa.status} · {sfa.title}</dd></div>}
            {comp && <div><dt>EU 복합식품 COMP</dt><dd>{comp.status} · {comp.title}</dd></div>}
          </dl>
          <details className={styles.evidence}><summary>판단 근거 보기</summary>
            <p>{code.reason}</p><p>{animal.reason}</p>{sfa && <p>{sfa.reason}</p>}{comp && <p>{comp.reason}</p>}
            <a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>
          </details>
          <div className={`${styles.actions} ${result.basis_actions}`}>
            {edit && <button type="button" data-flow="edit" onClick={edit}>답변 수정</button>}
            <button type="button" onClick={restart}>새 검토 시작</button>
          </div>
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
      {groups.map((group) => {
        const visible = group.rows.filter((row) => row_matches(row, filter));
        if (!visible.length) return null;
        return <div key={group.title} className={result.group}>
          <h3>{group.title} <span>{visible.length}</span></h3>
          {visible.map((row) => {
            const need = row_waiting_questions(row, waiting, all_questions);
            // 행 상태와 다른 판정 단위(예: COMP 필수 행 안의 상온 봉지 판정 대기)와 증명서 유형 확인 단위는 접힌 상태에서도 보인다.
            const unit_marks = (row.units ?? []).filter((unit) => unit.status !== row.status || unit.check === "certificate_type");
            return <details key={row.id} className={result.row} data-row={row.id}
              open={(row.official && row.status === "필수") || need.length ? true : undefined}>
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
            </summary>
            <div className={result.row_detail}>
              {need.length > 0 && <div className={result.documents} data-waiting-questions>
                <h4>답이 필요한 질문 · 답하면 이 항목이 갱신돼요</h4>
                <ul>{need.map(({ question, input, target }) => <li key={target}>
                  <button type="button" className={result.question_link} data-target={target} onClick={() => go_question?.(target)}>
                    <small>{question.label}</small><span>{input ? `${input.label} 입력` : question_title ? question_title(question) : question.title}</span>
                  </button>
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
                <h4>준비할 자료 · 앱에서 준비 상태만 안내</h4>
                <ul>{row.documents.map((doc) => <li key={doc.name}>
                  <strong>{doc.name}</strong><small>{doc.owner} · 준비 필요{doc.reference ? ` · ${doc.reference}` : ""}</small>
                </li>)}</ul>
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
