"use client";

import { useEffect, useRef, useState } from "react";
import type { Comparison, ComparisonRow } from "./hs_comparison";
import { CandidateChoice, CandidatePager, candidate_page, type CandidateSelection, type HsListIds } from "./hs_candidate_controls";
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

export function ComparisonResult({ result, selection, page = 0, remaining_open = false, on_remaining }: {
  result: Comparison; selection?: CandidateSelection; page?: number;
  remaining_open?: boolean; on_remaining?: (open: boolean) => void;
}) {
  const first: ComparisonRow[] = [];
  const rest: ComparisonRow[] = [];
  for (const row of result.rows) {
    if (first_candidate(row)) first.push(row);
    else rest.push(row);
  }
  // 우선 후보와 나머지를 합쳐서 쪽을 나눈다. 두 목록을 함께 펼쳐도 한 쪽에 최대 5개다.
  const visible = candidate_page([...first, ...rest], page);
  const priority = visible.filter(first_candidate);
  const others = visible.slice(priority.length);
  const rest_only = page > 0 && !priority.length;
  const other_title = first.length ? "나머지 후보" : "전체 후보";
  return <div data-hs-result>
    <div className={styles.hs_result_head}>
      <h4>{rest_only ? other_title : "먼저 대조할 후보"} {rest_only ? rest.length : first.length}개</h4>
      <p role="status"><span>최종 코드 미확정</span></p>
    </div>
    {result.unavailable && <p role="status">AI 비교를 완료하지 못한 후보가 있어요.</p>}
    {result.rows.some(row => row.conditions?.length) &&
      <p className={styles.note}>AI가 정리한 확인 항목은 아래 영문 원문과 함께 검토하세요. 제품이 조건을 충족하는지는 규격서에서 확인해야 해요.</p>}
    {result.imports_unavailable && <p>이 제품의 과거 수입 신고·통관 기록을 불러오지 못했어요.</p>}
    {!result.imports_unavailable && result.rows.length > 0 && !result.rows.some(row => row.customs_cases?.length) &&
      <p className={styles.note}>이 후보에 연결된 세관 결정이나 실제 수입 기록은 아직 없어요.</p>}
    {priority.length > 0 && <CandidateList rows={priority} selection={selection} priority />}
    {!first.length && !page && <p>{rest.length ? "현재 정보로는 먼저 대조할 후보를 좁히기 어려워요." : "비교할 후보가 없어요."}</p>}
    {rest_only ? <CandidateList rows={others} selection={selection} />
      : others.length > 0 && <details className={styles.hs_remaining} open={remaining_open}
          onToggle={event => on_remaining?.(event.currentTarget.open)}>
      <summary data-hs-remaining>{other_title} {rest.length}개{others.length < rest.length ? ` 중 ${others.length}개` : ""} {remaining_open ? "접기" : "보기"}</summary>
      <CandidateList rows={others} selection={selection} />
    </details>}
  </div>;
}

type Catalog = { country: "fr"; rows: FrCnRow[] }
  | { country: "sg"; view: Extract<SgHsView, { kind: "list" | "empty" }> };

export function HsCandidatePanel({ catalog, product_code, hs6, selection, ids, open, close }: {
  catalog: Catalog; product_code: string; hs6: string; selection?: CandidateSelection;
  ids: HsListIds; open: boolean; close: () => void;
}) {
  const country = catalog.country;
  const count = catalog.country === "sg" ? catalog.view.candidates.length : catalog.rows.length;
  const source_url = catalog.country === "sg" ? catalog.view.source.url : "https://www.dst.dk/ext/udroko/CNsetE_2026--xlsx";
  // 패널을 접어도 이 컴포넌트는 유지한다. 응답은 선택한 보기나 패널의 열림 상태를 바꾸지 않는다.
  const [view, set_view] = useState<"all" | "ai">("all");
  const [pages, set_pages] = useState({ all: 0, ai: 0 });
  const [remaining_open, set_remaining_open] = useState(false);
  const [result, set_result] = useState<Comparison | null>(null);
  const [loading, set_loading] = useState(false);
  const [error, set_error] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  async function compare() {
    if (!selection || current.current) return;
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
      if (!controller.signal.aborted) {
        set_result(value);
        set_pages(old => ({ ...old, ai: 0 }));
        set_remaining_open(false);
      }
    } catch {
      if (!controller.signal.aborted) set_error("후보를 비교하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      if (!controller.signal.aborted) set_loading(false);
      current.current = null;
    }
  }

  function show_comparison() {
    set_view("ai");
    if (!loading && !result && !error) void compare();
  }

  function change_page(page: number) {
    set_pages(old => ({ ...old, [view]: page }));
    const title = document.getElementById(ids.title);
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({ block: "start" });
  }

  return <section id={ids.panel} className={styles.hs_comparison} aria-labelledby={ids.title} hidden={!open} data-sg-hs-panel>
    <div className={styles.evidence_head}>
      <h4 id={ids.title} tabIndex={-1}>{country === "sg" ? "싱가포르 HS" : "2026년 EU CN"} 8자리 후보 {count}개</h4>
      <button type="button" onClick={close} data-sg-hs-close>닫기</button>
    </div>
    {open && <>
      <div className={styles.hs_toolbar}>
        <div className={styles.hs_switch} role="group" aria-label="HS 후보 보기">
          <button type="button" data-hs-view="all" aria-pressed={view === "all"} onClick={() => set_view("all")}>전체 후보 {count}개</button>
          <button type="button" data-hs-view="ai" aria-pressed={view === "ai"} disabled={!selection} onClick={show_comparison}>
            {loading ? "AI 비교 중…" : "AI 비교"}
          </button>
        </div>
        {selection && <span role="status">검토 중 {selection.notes.length}개</span>}
      </div>
      {!selection && <p className={styles.note}>로그인하면 확인된 제품 정보로 후보를 비교할 수 있어요.</p>}
      {view === "all" ? (
        catalog.country === "fr"
          ? <FrCnPanel rows={catalog.rows} page={pages.all} selection={selection} />
          : <SgHsListPanel view={catalog.view} page={pages.all} selection={selection} />
      ) : <>
        {loading && <p role="status">확인된 완제품 정보와 공식 품명을 비교하고 있어요.</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && (error || result?.unavailable || result?.imports_unavailable) &&
          <button type="button" className={styles.evidence_toggle} onClick={compare} data-hs-retry>다시 시도</button>}
        {result && <>
          <ComparisonResult result={result} selection={selection} page={pages.ai}
            remaining_open={remaining_open} on_remaining={set_remaining_open} />
          <a href={source_url} target="_blank" rel="noreferrer">{country === "fr" ? "2026 EU CN 세부 설명" : "싱가포르 세관 공식 품목표"} ↗</a>
        </>}
      </>}
      <CandidatePager total={view === "all" ? count : result?.rows.length ?? 0} page={pages[view]} change={change_page} />
    </>}
  </section>;
}
