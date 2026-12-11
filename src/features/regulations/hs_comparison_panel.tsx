"use client";

import { useEffect, useRef, useState } from "react";
import type { Comparison, ComparisonRow } from "./hs_comparison";
import type { HsReviewNote } from "./hs_review_notes";
import { format_sg_code } from "./sg_hs_view";
import styles from "./regulations.module.css";

type CandidateSelection = { notes: HsReviewNote[]; change: (code: string, memo: string | null) => void };

function CandidateChoice({ code, selection }: { code: string; selection: CandidateSelection }) {
  const note = selection.notes.find(item => item.code === code);
  const formatted = format_sg_code(code);
  return <div className={styles.hs_choice}>
    <label><input type="checkbox" checked={!!note} aria-label={formatted + " 검토 후보로 선택"}
      onChange={event => selection.change(code, event.target.checked ? "" : null)} /> 검토 후보로 선택</label>
    {note && <label className={styles.hs_memo}>검토 메모 (선택)
      <textarea aria-label={formatted + " 검토 메모"} value={note.memo} rows={2}
        onChange={event => selection.change(code, event.target.value)} />
    </label>}
  </div>;
}

function CandidateList({ rows, selection }: { rows: ComparisonRow[]; selection?: CandidateSelection }) {
  return <ul className={styles.hs_cards}>{rows.map(row => {
    const why = row.first_reason || (row.evidence && row.reason);
    const conditions = row.composition_check || (row.status === "우선 검토"
      ? "공식 품명 전체를 완제품 규격서와 대조하세요." : row.reason);
    return <li key={row.code} className={styles.hs_card}>
      <h5 className={styles.hs_candidate_title}>
        <span>{format_sg_code(row.code)}</span>
        <span lang={row.short_name || row.label_ko ? "ko" : "en"}>{row.short_name || row.label_ko || row.official}</span>
      </h5>
      <div className={why ? styles.hs_pair : undefined}>
        {why && <div className={styles.hs_reason}>
          <strong>먼저 대조하는 이유</strong><p>{why}</p>
          {row.evidence && <p>{row.evidence}</p>}
        </div>}
        <div className={styles.hs_checks}>
          <strong>규격서에서 확인할 조건</strong>
          <ul>{conditions.split("\n").map(line => <li key={line}>{line}</li>)}</ul>
        </div>
      </div>
      {row.ingredient && <p className={styles.note}>등록된 원료 · {row.ingredient}</p>}
      {row.customs_cases?.map(item => item.kind === "ruling"
        ? <details key={item.reference} className={styles.hs_source}>
          <summary>유사 제품의 EU 세관 결정 · {item.reference}</summary>
          <p>{item.description}</p><p>{item.compare}</p>
          <a href={item.url} target="_blank" rel="noreferrer">{item.issuer} 결정 원문 ↗</a>
          <span> · 원문 확인 {item.checked_on}</span>
        </details>
        : <p key={[item.kind, item.reference, item.document_on].join("/")} className={styles.note}>
          이 제품의 과거 {item.kind === "customs_clearance" ? "수입 통관" : "수입 신고"} · {item.document_on} · {item.reference} · 원본 확인 {item.checked_on}
        </p>)}
      <details className={styles.hs_source}>
        <summary>{row.label_ko ? "공식 품명과 참고 번역" : "공식 품명"}</summary>
        <dl>
          <dt>영문 원문</dt><dd lang="en">{row.official}</dd>
          {row.label_ko && <><dt>한국어 참고 번역</dt><dd>{row.label_ko}</dd></>}
        </dl>
      </details>
      {selection && <CandidateChoice code={row.code} selection={selection} />}
    </li>;
  })}</ul>;
}

export function ComparisonResult({ result, selection }: { result: Comparison; selection?: CandidateSelection }) {
  const first: ComparisonRow[] = [];
  const rest: ComparisonRow[] = [];
  for (const row of result.rows) {
    if (row.first_reason || row.status === "우선 검토") first.push(row);
    else rest.push(row);
  }
  return <>
    <div className={styles.hs_result_head}>
      <h4>먼저 대조할 후보 {first.length}개</h4>
      <p role="status"><span>최종 코드 미확정</span>전체 후보 {result.rows.length}개</p>
    </div>
    {result.unavailable && <p>AI 응답을 받지 못했어요. 결과를 접고 다시 비교할 수 있어요.</p>}
    {result.imports_unavailable && <p>이 제품의 과거 수입 신고·통관 기록을 불러오지 못했어요.</p>}
    {!result.imports_unavailable && result.rows.length > 0 && !result.rows.some(row => row.customs_cases?.length) &&
      <p className={styles.note}>이 후보에 연결된 세관 결정이나 실제 수입 기록은 아직 없어요.</p>}
    {first.length > 0
      ? <CandidateList rows={first} selection={selection} />
      : <p>{rest.length ? "현재 정보로는 먼저 대조할 후보를 좁히기 어려워요." : "비교할 후보가 없어요."}</p>}
    {rest.length > 0 && <details className={styles.hs_remaining}>
      <summary>{first.length ? "나머지" : "전체"} 후보 {rest.length}개 보기</summary>
      <CandidateList rows={rest} selection={selection} />
    </details>}
  </>;
}

export function HsComparison({ country, product_code, hs6, signed_in, source_url, selection }: {
  country: "sg" | "fr"; product_code: string; hs6: string; signed_in: boolean; source_url: string;
  selection: CandidateSelection;
}) {
  const [result, set_result] = useState<Comparison | null>(null);
  const [loading, set_loading] = useState(false);
  const [error, set_error] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  async function compare() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    set_loading(true);
    set_error("");
    try {
      const response = await fetch("/api/regulations/hs_comparison", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ country, product_code, hs6 }), signal: controller.signal,
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          401: "로그인한 뒤 다시 시도해 주세요.", 403: "제품 열람 권한을 확인해 주세요.",
          404: "제품을 찾을 수 없어요. 제품 목록을 새로고침해 주세요.",
          409: "제품의 HS 코드가 바뀌었어요. 새로고침한 뒤 다시 비교해 주세요.",
          429: "잠시 후 다시 비교해 주세요.",
        };
        if (!controller.signal.aborted) set_error(messages[response.status] ?? "제품이나 품목표를 읽지 못했어요. 다시 시도해 주세요.");
        return;
      }
      const value: Comparison = await response.json();
      if (!controller.signal.aborted) set_result(value);
    } catch {
      if (!controller.signal.aborted) set_error("후보를 비교하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      if (!controller.signal.aborted) set_loading(false);
      current.current = null;
    }
  }

  return <div className={styles.hs_comparison}>
    <button type="button" className={styles.evidence_toggle} disabled={!signed_in || loading}
      aria-expanded={!!result} onClick={() => result ? set_result(null) : void compare()}>
      {loading ? "후보 비교 중…" : result ? "비교 결과 접기" : "제품 정보로 후보 비교"}
    </button>
    {!result && <p className={styles.note}>{signed_in ? "AI가 확인된 완제품 식품유형·영문 제품명과 공식 품목표를 비교해요." : "로그인하면 확인된 제품 정보로 후보를 비교할 수 있어요."}</p>}
    {error && <p role="alert">{error}</p>}
    {!result && selection.notes.length > 0 && <details className={styles.hs_source}>
      <summary>검토 중인 HS 후보 {selection.notes.length}개</summary>
      {selection.notes.map(note => <div key={note.code}>
        <strong>{format_sg_code(note.code)}</strong><CandidateChoice code={note.code} selection={selection} />
      </div>)}
    </details>}
    {result && <>
      <ComparisonResult result={result} selection={selection} />
      <a href={source_url} target="_blank" rel="noreferrer">{country === "fr" ? "2026 EU CN 세부 설명" : "싱가포르 세관 공식 품목표"} ↗</a>
    </>}
  </div>;
}
