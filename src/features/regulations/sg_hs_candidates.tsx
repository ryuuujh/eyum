"use client";

import type { SgHsRow } from "./sg_hs_lookup";
import { CandidateChoice, candidate_page, HsPanelToggle, type CandidateSelection, type HsToggleProps } from "./hs_candidate_controls";
import { format_sg_code, type SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

// 싱가포르 HS 8자리 후보(① HS 코드). 목록에서 조회한 결과를 그대로 보여 같은 HS의 후보를 다시 요청하지 않는다.

// 후보 1개 요약 칸도 표와 같은 언어 순서를 사용한다.
function Description({ row }: { row: SgHsRow }) {
  return <>
    {row.ko && <span lang="ko" className={styles.sg_hs_ko} data-sg-hs-ko>{row.ko}</span>}
    <span lang="en" className={styles.sg_hs_en}>{row.description}</span>
  </>;
}
function KoNote() {
  return <p className={styles.sg_hs_ko_note} data-sg-hs-ko-note>
    <strong>한국어 참고 번역</strong> · 품목을 확인할 때는 영문 원문을 기준으로 보세요.
  </p>;
}

function SourceLine({ source }: { source: Extract<SgHsView, { kind: "list" | "empty" }>["source"] }) {
  return <p className={styles.sg_hs_source}>
    출처 <a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>
    {" · "}파일 {source.file_name}
    {" · "}파일 확인일 <time dateTime={source.checked_on}>{source.checked_on}</time>
  </p>;
}

export function SgHsSummary({ view, retry, has_panel, ...toggle }: {
  view: SgHsView; retry: () => void; has_panel: boolean;
} & HsToggleProps) {
  const single = view.kind === "list" && view.candidates.length === 1 ? view.candidates[0] : null;
  return <div className={styles.sg_hs} aria-live="polite">
    <h4>싱가포르 HS 8자리 후보</h4>
    <p className={styles.sg_hs_title} data-kind={view.kind}>{view.title}</p>
    {"note" in view && <p className={styles.note}>{view.note}</p>}
    {/* 요청 실패와 자료를 읽을 수 없음(파일 없음·형식 오류)은 같은 다시 시도로 이 HS를 다시 조회한다.
        같은 HS를 쓰는 제품은 결과를 공유하므로 한 번에 모두 갱신된다. 정상 조회의 ‘후보 0개’에는 버튼이 없다. */}
    {(view.kind === "request_failed" || view.kind === "unavailable") && <div className={styles.actions}>
      <button type="button" onClick={retry}>다시 시도</button>
    </div>}
    {single?.ko && <KoNote />}
    {single && <ol className={styles.sg_hs_list}>
      <li>
        <span className={styles.sg_hs_tag}>후보</span>
        <strong>{format_sg_code(single.code)}</strong>
        <span><Description row={single} /></span>
        <small>단위 {single.unit}</small>
      </li>
    </ol>}
    {(view.kind === "list" || view.kind === "empty") && <SourceLine source={view.source} />}
    {has_panel && <HsPanelToggle {...toggle} />}
  </div>;
}

export function SgHsListPanel({ view, page, selection }: {
  view: SgHsView; page: number; selection?: CandidateSelection;
}) {
  if (view.kind !== "list") return null;
  const rows = candidate_page(view.candidates, page);
  const has_ko = rows.some((row) => row.ko);
  return <>
      {has_ko && <KoNote />}
      <div className={styles.sg_hs_table_wrap}>
        <table className={styles.sg_hs_table} data-sg-hs-columns={has_ko ? 4 : 3}>
          <thead><tr>
            <th scope="col">HS 코드</th>
            {has_ko && <th scope="col">한국어 번역</th>}
            <th scope="col">영문 원문</th>
            <th scope="col">단위</th>
          </tr></thead>
          <tbody>{rows.map((row) => <tr key={row.code} data-sg-hs-row={row.code}>
            <th scope="row" className={styles.sg_hs_code}><CandidateChoice code={row.code}
              name={row.short_name || row.ko || row.description} selection={selection} /></th>
            {/* 번역이 없는 행은 빈 칸(좁은 화면에서는 칸 자체를 숨겨 빈 배경·여백이 남지 않는다) */}
            {has_ko && <td className={styles.sg_hs_ko_cell}>{row.ko && <span lang="ko" className={styles.sg_hs_ko} data-sg-hs-ko>{row.ko}</span>}</td>}
            <td className={styles.sg_hs_desc}><span lang="en" className={styles.sg_hs_en}>{row.description}</span></td>
            <td className={styles.sg_hs_unit}><span className={styles.sg_hs_unit_label}>단위 </span>{row.unit}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <SourceLine source={view.source} />
  </>;
}
