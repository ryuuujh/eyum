"use client";

import { format_sg_code, type SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

// 싱가포르 HS 8자리 후보(① HS 코드). 목록에서 조회한 결과를 그대로 보여 같은 HS의 후보를 다시 요청하지 않는다.
//   - SgHsSummary: ① 카드 오른쪽 칸. 후보 수·짧은 안내·출처와 ‘후보 목록 펼치기’ 토글만 둔다(펼쳐도 칸 높이가 바뀌지 않는다).
//   - SgHsListPanel: ① 카드 바로 아래, 카드 전체 너비의 후보 표(HS 코드 | 영문 품명 | 단위). 높이 제한 없이 페이지 스크롤로 읽는다.
//   후보가 2개 이상일 때만 토글·패널이 있다(panel_id가 null이면 없음). 후보 1개는 요약 칸에 바로 보이고, 0개·미등록·실패면 패널을 만들지 않는다.
export type SgHsListIds = { toggle: string; panel: string; title: string };

function SourceLine({ source }: { source: Extract<SgHsView, { kind: "list" | "empty" }>["source"] }) {
  return <p className={styles.sg_hs_source}>
    출처 <a href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>
    {" · "}파일 {source.file_name}
    {" · "}파일 확인일 <time dateTime={source.checked_on}>{source.checked_on}</time>
  </p>;
}

export function SgHsSummary({ view, retry, has_panel, open, toggle, ids }: {
  view: SgHsView; retry: () => void; has_panel: boolean; open: boolean; toggle: () => void; ids: SgHsListIds;
}) {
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
    {single && <ol className={styles.sg_hs_list}>
      <li>
        <span className={styles.sg_hs_tag}>후보</span>
        <strong>{format_sg_code(single.code)}</strong>
        <span>{single.description}</span>
        <small>단위 {single.unit}</small>
      </li>
    </ol>}
    {(view.kind === "list" || view.kind === "empty") && <SourceLine source={view.source} />}
    {has_panel && <button type="button" id={ids.toggle} className={styles.evidence_toggle} aria-expanded={open} aria-controls={ids.panel}
      onClick={toggle} data-sg-hs-toggle>{open ? "후보 목록 접기" : "후보 목록 펼치기"}<span aria-hidden="true">{open ? "▲" : "▼"}</span></button>}
  </div>;
}

// 접혀 있으면 hidden으로 두어 aria-controls 대상은 늘 문서에 있다(후보가 2개 이상일 때만 만든다).
export function SgHsListPanel({ view, open, close, ids }: { view: SgHsView; open: boolean; close: () => void; ids: SgHsListIds }) {
  if (view.kind !== "list") return null;
  return <section id={ids.panel} className={`${styles.evidence_panel} ${styles.sg_hs_panel}`} aria-labelledby={ids.title} hidden={!open} data-sg-hs-panel>
    <div className={styles.evidence_head}>
      <h4 id={ids.title} tabIndex={-1}>싱가포르 HS 8자리 후보 {view.candidates.length}개</h4>
      <button type="button" onClick={close} data-sg-hs-close>닫기</button>
    </div>
    {open && <>
      <p className={styles.note}>{view.note}</p>
      <table className={styles.sg_hs_table}>
        <thead><tr><th scope="col">HS 코드</th><th scope="col">영문 품명</th><th scope="col">단위</th></tr></thead>
        <tbody>{view.candidates.map((row) => <tr key={row.code} data-sg-hs-row={row.code}>
          <th scope="row" className={styles.sg_hs_code}>{format_sg_code(row.code)}</th>
          <td className={styles.sg_hs_desc}>{row.description}</td>
          <td className={styles.sg_hs_unit}><span className={styles.sg_hs_unit_label}>단위 </span>{row.unit}</td>
        </tr>)}</tbody>
      </table>
      <SourceLine source={view.source} />
    </>}
  </section>;
}
