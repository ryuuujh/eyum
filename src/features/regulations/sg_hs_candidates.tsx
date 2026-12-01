"use client";

import { useEffect, useState } from "react";
import type { SgHsLookup } from "./sg_hs_lookup";
import { format_sg_code, sg_hs_view } from "./sg_hs_view";
import styles from "./regulations.module.css";

type Result = { hs6: string; attempt: number; lookup: SgHsLookup | "request_failed" };

// 싱가포르 HS 카드: read_hs6가 확인한 6자리로 로컬 ‘HS codes only’ 자료의 8자리 후보를 보여준다.
export function SgHsCandidates({ hs6 }: { hs6: string | null }) {
  const [attempt, set_attempt] = useState(0);
  const [result, set_result] = useState<Result | null>(null);

  useEffect(() => {
    if (!hs6) return;
    const controller = new AbortController();
    fetch(`/api/regulations/sg_hs_candidates?hs6=${hs6}`, { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("sg_hs_request_failed");
        return response.json() as Promise<SgHsLookup>;
      })
      .then((lookup) => set_result({ hs6, attempt, lookup }))
      .catch(() => {
        if (!controller.signal.aborted) set_result({ hs6, attempt, lookup: "request_failed" });
      });
    return () => controller.abort();
  }, [hs6, attempt]);

  const current = result && result.hs6 === hs6 && result.attempt === attempt ? result.lookup : "loading";
  const view = sg_hs_view(hs6, current);

  return <div className={styles.sg_hs} aria-live="polite">
    <h3>싱가포르 HS 8자리 후보</h3>
    <p className={styles.sg_hs_title} data-kind={view.kind}>{view.title}</p>
    {"note" in view && <p className={styles.note}>{view.note}</p>}
    {view.kind === "request_failed" && <div className={styles.actions}>
      <button type="button" onClick={() => set_attempt((value) => value + 1)}>다시 시도</button>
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
