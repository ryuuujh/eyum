"use client";

import { format_sg_code, type SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

// 목록에서 조회한 결과를 그대로 펼쳐 같은 HS의 후보를 다시 요청하지 않는다.
export function SgHsCandidates({ view, retry }: { view: SgHsView; retry: () => void }) {
  return <div className={styles.sg_hs} aria-live="polite">
    <h3>싱가포르 HS 8자리 후보</h3>
    <p className={styles.sg_hs_title} data-kind={view.kind}>{view.title}</p>
    {"note" in view && <p className={styles.note}>{view.note}</p>}
    {view.kind === "request_failed" && <div className={styles.actions}>
      <button type="button" onClick={retry}>다시 시도</button>
    </div>}
    {view.kind === "list" && <ol className={styles.sg_hs_list}>
      {view.candidates.map((row) => <li key={row.code}>
        <span className={styles.sg_hs_tag}>후보</span>
        <strong>{format_sg_code(row.code)}</strong>
        <span>{row.description}</span>
        <small>단위 {row.unit}</small>
      </li>)}
    </ol>}
    {(view.kind === "list" || view.kind === "empty") && <p className={styles.sg_hs_source}>
      출처 <a href={view.source.url} target="_blank" rel="noreferrer">{view.source.name} ↗</a>
      {" · "}파일 {view.source.file_name}
      {" · "}파일 확인일 <time dateTime={view.source.checked_on}>{view.source.checked_on}</time>
    </p>}
  </div>;
}
