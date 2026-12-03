"use client";

import { useId, useState } from "react";
import { format_sg_code, type SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

// 목록에서 조회한 결과를 그대로 펼쳐 같은 HS의 후보를 다시 요청하지 않는다.
// 후보가 여러 개면 처음에는 후보 수만 보이고 ‘목록 펼치기’로 코드·품명·단위·출처를 연다.
export function SgHsCandidates({ view, retry }: { view: SgHsView; retry: () => void }) {
  const [open, set_open] = useState(false);
  const list_id = useId();
  const many = view.kind === "list" && view.candidates.length > 1;

  return <div className={styles.sg_hs} aria-live="polite">
    <h4>싱가포르 HS 8자리 후보</h4>
    <p className={styles.sg_hs_title} data-kind={view.kind}>{view.title}</p>
    {"note" in view && <p className={styles.note}>{view.note}</p>}
    {/* 요청 실패와 자료를 읽을 수 없음(파일 없음·형식 오류)은 같은 다시 시도로 이 HS를 다시 조회한다.
        같은 HS를 쓰는 제품은 결과를 공유하므로 한 번에 모두 갱신된다. 정상 조회의 ‘후보 0개’에는 버튼이 없다. */}
    {(view.kind === "request_failed" || view.kind === "unavailable") && <div className={styles.actions}>
      <button type="button" onClick={retry}>다시 시도</button>
    </div>}
    {many && view.kind === "list" && <button type="button" className={styles.disclosure} aria-expanded={open} aria-controls={list_id}
      onClick={() => set_open((value) => !value)}>
      <span aria-hidden="true">{open ? "▴" : "▾"}</span>{open ? "목록 접기" : `목록 펼치기 · 후보 ${view.candidates.length}개`}
    </button>}
    {(view.kind === "list" || view.kind === "empty") && <div id={list_id} hidden={many && !open}>
      {view.kind === "list" && <ol className={styles.sg_hs_list}>
        {view.candidates.map((row) => <li key={row.code}>
          <span className={styles.sg_hs_tag}>후보</span>
          <strong>{format_sg_code(row.code)}</strong>
          <span>{row.description}</span>
          <small>단위 {row.unit}</small>
        </li>)}
      </ol>}
      <p className={styles.sg_hs_source}>
        출처 <a href={view.source.url} target="_blank" rel="noreferrer">{view.source.name} ↗</a>
        {" · "}파일 {view.source.file_name}
        {" · "}파일 확인일 <time dateTime={view.source.checked_on}>{view.source.checked_on}</time>
      </p>
    </div>}
  </div>;
}
