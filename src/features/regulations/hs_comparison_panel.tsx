"use client";

import { useEffect, useRef, useState } from "react";
import type { Comparison, ComparisonRow } from "./hs_comparison";
import { CandidateChoice, type CandidateSelection, type HsListIds, type HsView } from "./hs_candidate_controls";
import type { FrCnRow } from "./fr_cn_candidates";
import { FrCnPanel } from "./fr_cn_panel";
import { SgHsListPanel } from "./sg_hs_candidates";
import type { SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

function CandidateList({ rows, selection, priority = false }: { rows: ComparisonRow[]; selection?: CandidateSelection; priority?: boolean }) {
  const reason_label = priority ? "먼저 대조하는 이유" : "비교 결과";
  return <div className={styles.hs_matrix}>
    <div className={styles.hs_columns} aria-hidden="true"><span>검토 후보</span><span>{reason_label}</span><span>규격서에서 확인할 조건</span></div>
    <ul className={styles.hs_cards}>{rows.map(row => {
      const why = row.first_reason || (priority || row.composition_check ? row.reason
        : row.conditions?.length ? "등록된 완제품 정보만으로 이 품목에 해당하는지 판단하기 어려워요."
        : "현재 제품 정보로는 이 후보를 좁히기 어려워요.");
      const conditions = row.composition_check || (row.status === "우선 검토"
        ? "공식 품명 전체를 완제품 규격서와 대조하세요." : row.reason);
      const name = row.short_name || row.label_ko || row.official;
      return <li key={row.code} className={styles.hs_card}>
        <div className={styles.hs_identity}>
          <CandidateChoice code={row.code} name={name} selection={selection} />
          <span lang={row.short_name || row.label_ko ? "ko" : "en"}>{name}</span>
        </div>
        <div className={styles.hs_reason}>
          <strong className={styles.hs_cell_label}>{reason_label}</strong><p>{why}</p>
          {row.evidence && <p>{row.evidence}</p>}
        </div>
        <div className={styles.hs_checks}>
          <strong className={styles.hs_cell_label}>규격서에서 확인할 조건</strong>
          <ul>{row.conditions?.length
            ? row.conditions.map(item => <li key={item.quote}>
                {item.check_ko}
                <span className={styles.hs_condition_quote} lang="en">{item.quote}</span>
              </li>)
            : conditions.split("\n").map(line => <li key={line}>{line}</li>)}</ul>
        </div>
        <div className={styles.hs_sources}>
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
              <dt>영문 원문</dt><dd lang="en">{row.description || row.official}</dd>
              {row.label_ko && <><dt>한국어 참고 번역</dt><dd>{row.label_ko}</dd></>}
              {row.description && <><dt>공식 세부 설명</dt><dd lang="en">{row.official}</dd></>}
              {row.detail_ko && <><dt>세부 설명 참고 번역</dt><dd>{row.detail_ko}</dd></>}
            </dl>
          </details>
        </div>
      </li>;
    })}</ul>
  </div>;
}

function first_candidate(row: ComparisonRow) {
  return !!row.first_reason || row.status === "우선 검토";
}

export function ComparisonResult({ result, selection, remaining_open = false, on_remaining }: {
  result: Comparison; selection?: CandidateSelection;
  remaining_open?: boolean; on_remaining?: (open: boolean) => void;
}) {
  const first: ComparisonRow[] = [];
  const rest: ComparisonRow[] = [];
  for (const row of result.rows) {
    if (first_candidate(row)) first.push(row);
    else rest.push(row);
  }
  const other_title = first.length ? "나머지 후보" : "전체 후보";
  return <div data-hs-result>
    <div className={styles.hs_result_head}>
      <h4>먼저 대조할 후보 {first.length}개</h4>
      <p role="status"><span>최종 코드 미확정</span></p>
    </div>
    {result.unavailable && <p role="status">AI 비교를 완료하지 못한 후보가 있어요.</p>}
    {result.rows.some(row => row.conditions?.length) &&
      <p className={styles.note}>AI가 정리한 확인 항목은 아래 영문 원문과 함께 검토하세요. 제품이 조건을 충족하는지는 규격서에서 확인해야 해요.</p>}
    {result.imports_unavailable && <p>이 제품의 과거 수입 신고·통관 기록을 불러오지 못했어요.</p>}
    {!result.imports_unavailable && result.rows.length > 0 && !result.rows.some(row => row.customs_cases?.length) &&
      <p className={styles.note}>이 후보에 연결된 세관 결정이나 실제 수입 기록은 아직 없어요.</p>}
    {first.length > 0 && <CandidateList rows={first} selection={selection} priority />}
    {!first.length && <p>{rest.length ? "현재 정보로는 먼저 대조할 후보를 좁히기 어려워요." : "비교할 후보가 없어요."}</p>}
    {rest.length > 0 && <details className={styles.hs_remaining} open={remaining_open}
      onToggle={event => on_remaining?.(event.currentTarget.open)}>
      <summary data-hs-remaining>{other_title} {rest.length}개 {remaining_open ? "접기" : "보기"}</summary>
      <CandidateList rows={rest} selection={selection} />
    </details>}
  </div>;
}

type Catalog = { country: "fr"; rows: FrCnRow[] }
  | { country: "sg"; view: Extract<SgHsView, { kind: "list" | "empty" }> };

export async function hs_comparison_error_message(response: Response) {
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    // 시연 계정 제한은 프록시에서 먼저 응답할 수도 있다.
    switch (body?.reason ?? body?.error) {
      case "invalid_origin": return "접속 주소를 확인할 수 없어요. 공식 배포 링크로 다시 접속해 주세요. 계속되면 관리자에게 주소 설정 확인을 요청해 주세요.";
      case "access_denied": return "시연용으로 등록된 계정으로 다시 로그인해 주세요.";
      case "member_required": return "이 계정은 제품을 열람할 수 없어요. 관리자에게 제품 열람 권한을 요청해 주세요.";
      default: return "HS 코드 추천 요청이 거부됐어요. 문제가 계속되면 관리자에게 문의해 주세요.";
    }
  }
  const messages: Record<number, string> = {
    401: "로그인한 뒤 다시 시도해 주세요.",
    404: "제품을 찾을 수 없어요. 제품 목록을 새로고침해 주세요.",
    409: "제품의 HS 코드가 바뀌었어요. 새로고침한 뒤 다시 비교해 주세요.",
    429: "잠시 후 다시 비교해 주세요.",
  };
  return messages[response.status] ?? "제품이나 품목표를 읽지 못했어요. 다시 시도해 주세요.";
}

// 두 버튼과 패널은 같은 요청을 공유한다. 보기 전환이나 접기는 요청을 취소하지 않는다.
export function useHsComparison(key: string | null, country: string, product_code: string, hs6: string | null) {
  const [scope, set_scope] = useState(key);
  const [remaining_open, set_remaining_open] = useState(false);
  const [result, set_result] = useState<Comparison | null>(null);
  const [loading, set_loading] = useState(false);
  const [error, set_error] = useState("");
  const current = useRef<AbortController | null>(null);
  if (scope !== key) {
    set_scope(key);
    set_remaining_open(false);
    set_result(null);
    set_loading(false);
    set_error("");
  }
  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, [key]);

  async function compare() {
    if (!key || !hs6 || current.current) return;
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
        const message = await hs_comparison_error_message(response);
        if (!controller.signal.aborted) set_error(message);
        return;
      }
      const value: Comparison = await response.json();
      if (!controller.signal.aborted) {
        set_result(value);
        set_remaining_open(false);
      }
    } catch {
      if (!controller.signal.aborted) set_error("후보를 비교하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      if (current.current === controller) {
        current.current = null;
        set_loading(false);
      }
    }
  }

  return { result, loading, error, compare, remaining_open, set_remaining_open };
}

export function HsCandidatePanel({ catalog, selection, ids, active_view, close, comparison }: {
  catalog: Catalog; selection?: CandidateSelection; ids: HsListIds;
  active_view: HsView | null; close: () => void; comparison: ReturnType<typeof useHsComparison>;
}) {
  const country = catalog.country;
  const count = catalog.country === "sg" ? catalog.view.candidates.length : catalog.rows.length;
  const source_url = catalog.country === "sg" ? catalog.view.source.url : "https://www.dst.dk/ext/udroko/CNsetE_2026--xlsx";
  const { result, loading, error, compare, remaining_open, set_remaining_open } = comparison;

  return <section id={ids.panel} className={styles.hs_comparison} aria-labelledby={ids.title} hidden={!active_view} data-sg-hs-panel>
    <div className={styles.evidence_head}>
      <h4 id={ids.title} tabIndex={-1}>{country === "sg" ? "싱가포르 HS" : "2026년 EU CN"} 8자리 후보 {count}개{active_view === "ai" && " · AI 추천"}</h4>
      <div className={styles.hs_panel_actions}>
        {selection && <span role="status">검토 중 {selection.notes.length}개</span>}
        <button type="button" onClick={close} data-sg-hs-close>닫기</button>
      </div>
    </div>
    {active_view && <>
      {active_view === "all" ? (
        catalog.country === "fr"
          ? <FrCnPanel rows={catalog.rows} selection={selection} />
          : <SgHsListPanel view={catalog.view} selection={selection} />
      ) : <>
        {loading && <p role="status">확인된 완제품 정보와 공식 품명을 비교하고 있어요.</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && (error || result?.unavailable || result?.imports_unavailable) &&
          <button type="button" className={styles.evidence_toggle} onClick={compare} data-hs-retry>다시 시도</button>}
        {result && <>
          <ComparisonResult result={result} selection={selection}
            remaining_open={remaining_open} on_remaining={set_remaining_open} />
          <a href={source_url} target="_blank" rel="noreferrer">{country === "fr" ? "2026 EU CN 세부 설명" : "싱가포르 세관 공식 품목표"} ↗</a>
        </>}
      </>}
    </>}
  </section>;
}
