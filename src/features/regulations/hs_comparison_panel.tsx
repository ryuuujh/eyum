"use client";

import { useEffect, useRef, useState } from "react";
import type { Comparison } from "./hs_comparison";
import { format_sg_code } from "./sg_hs_view";
import styles from "./regulations.module.css";

export function HsComparison({ country, product_code, hs6, signed_in, source_url }: {
  country: "sg" | "fr"; product_code: string; hs6: string; signed_in: boolean; source_url: string;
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

  const first_count = result?.rows.filter(row => row.first_reason).length ?? 0;
  return <div className={styles.hs_comparison}>
    <button type="button" className={styles.evidence_toggle} disabled={!signed_in || loading}
      aria-expanded={!!result} onClick={() => result ? set_result(null) : void compare()}>
      {loading ? "후보 비교 중…" : result ? "비교 결과 접기" : "제품 정보로 후보 비교"}
    </button>
    <p className={styles.note}>{signed_in ? "AI가 확인된 완제품 식품유형·영문 제품명과 공식 품목표를 비교해요." : "로그인하면 확인된 제품 정보로 후보를 비교할 수 있어요."}</p>
    <span role="status">{error || (result && `후보 ${result.rows.length}개 비교 · 우선 검토 ${result.rows.filter(row => row.status === "우선 검토").length}개`)}
      {first_count > 0 && ` · 완제품 유형으로 먼저 대조 ${first_count}개`}</span>
    {result && <>
      {result.unavailable && <p>AI 응답을 받지 못해 후보를 추가 확인으로 표시했어요. 결과를 접고 다시 비교할 수 있어요.</p>}
      <ul>{result.rows.map(row => <li key={row.code}>
        <strong>{format_sg_code(row.code)}</strong>{" "}
        <span className={row.status === "우선 검토" ? styles.badge_confirmed : styles.badge_pending}>{row.status}</span>
        {row.label_ko && <p>{row.label_ko}</p>}
        {row.first_reason && <p><strong>완제품 유형으로 먼저 대조</strong> · {row.first_reason}</p>}
        {row.composition_check ? <p><strong>확인할 조건</strong> · {row.composition_check}</p> : <p>{row.reason}</p>}
        {row.evidence && <p>{row.evidence}</p>}
        {row.ingredient && <p>등록된 원료 · {row.ingredient}</p>}
        <p>공식 원문 · <span lang="en">{row.official}</span></p>
      </li>)}</ul>
      <a href={source_url} target="_blank" rel="noreferrer">{country === "fr" ? "2026 EU CN 세부 설명" : "싱가포르 세관 공식 품목표"} ↗</a>
    </>}
  </div>;
}
