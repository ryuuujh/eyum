"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { SavedWork } from "../services/label_storage";
import { matches_retail_label, summary_of, type WorkRepository, type WorkSummary } from "../services/work_repository";
import { store_view } from "../services/store_readiness";
import { LabelSheet } from "./label_sheet";
import { useLabelAccount } from "./use_label_account";
import styles from "../../../app/labels/labels.module.css";

export function SavedRetailLabels({ product_code }: { product_code: string }) {
  const account = useLabelAccount();
  const gate = account.mode === "db" ? store_view("works", account.stores.works, null) : null;
  const [attempt, set_attempt] = useState(0);
  const retry = () => set_attempt(value => value + 1);

  return <section className={styles.card} aria-labelledby="saved_retail_title">
    <h2 className={styles.section_title} id="saved_retail_title">싱가포르 판매용 영문 라벨 · 저장본</h2>
    {account.works && gate?.list !== false
      ? <RetailLabelList key={JSON.stringify([account.scope, product_code, attempt])} product_code={product_code} repo={account.works} retry={retry} />
      : <p role="status">{gate?.notice || (account.mode === "checking" ? "로그인 상태 확인 중…"
        : account.mode === "signed_out" ? "로그인하면 저장된 라벨을 확인할 수 있어요." : "계정 연결 상태를 확인해 주세요.")}</p>}
    <Link href="/labels?country=sg">라벨 작성 화면 열기</Link>
  </section>;
}

function RetailLabelList({ product_code, repo, retry }: { product_code: string; repo: WorkRepository; retry: () => void }) {
  const [rows, set_rows] = useState<WorkSummary[] | null>(null);
  const [failed, set_failed] = useState(false);
  const [id, set_id] = useState("");
  useEffect(() => {
    let current = true;
    repo.list({ product_code, country: "sg" }).then(list => {
      if (current) set_rows(list);
    }).catch(() => { if (current) set_failed(true); });
    return () => { current = false; };
  }, [repo, product_code]);

  if (failed) return <p role="alert">저장된 라벨 목록을 불러오지 못했어요. <button type="button" onClick={retry}>다시 시도</button></p>;
  if (!rows) return <p role="status">저장된 라벨 목록을 불러오는 중…</p>;
  if (!rows.length) return <p>이 제품의 싱가포르 개별포장 라벨 저장본이 없어요.</p>;
  const selected = rows.length === 1 ? rows[0] : rows.find(row => row.id === id);
  return <>
    <p>{selected?.product_name ?? rows[0].product_name} · 개별포장</p>
    {rows.length === 1 && <p className={styles.muted}>
      {new Date(rows[0].saved_at).toLocaleString("ko-KR")} · {rows[0].reviewer || "확인자 미기록"}
    </p>}
    {rows.length > 1 && <label className={styles.field}>확인할 저장본
      <select value={id} onChange={event => set_id(event.target.value)}>
        <option value="">저장본 선택</option>
        {rows.map(row => <option key={row.id} value={row.id}>
          {new Date(row.saved_at).toLocaleString("ko-KR")} · {row.reviewer || "확인자 미기록"} · {row.product_name}
        </option>)}
      </select>
    </label>}
    {selected && <SavedRetailSheet key={selected.id} id={selected.id} product_code={product_code} repo={repo} retry={retry} />}
  </>;
}

function SavedRetailSheet({ id, product_code, repo, retry }: { id: string; product_code: string; repo: WorkRepository; retry: () => void }) {
  const [work, set_work] = useState<SavedWork | null>(null);
  const [failed, set_failed] = useState(false);
  useEffect(() => {
    let current = true;
    repo.open(id).then(result => {
      if (!current) return;
      if (result.id === id && matches_retail_label(summary_of(result), { country: "sg", product_code })) set_work(result);
      else set_failed(true);
    }).catch(() => { if (current) set_failed(true); });
    return () => { current = false; };
  }, [id, product_code, repo]);

  if (failed) return <p role="alert">선택한 저장본을 열 수 없어요. <button type="button" onClick={retry}>목록 다시 불러오기</button></p>;
  if (!work) return <p role="status">저장본을 여는 중…</p>;
  const { draft, nutrition, production } = work.saved.current;
  // 2026-12-12: 제조일은 기한 자동 계산용이라 예전 저장본도 라벨에 보이지 않게 뺀다.
  // 2026-12-13: 제조원은 [제조원 (선택)] 입력(생산분)·예전 혜윰 제조원 설정으로 채웠거나 직접 고친 줄만 보인다(예전 저장본에 숨어 있던 제품 관리 제조원 이름은 그대로 숨김).
  const rows = draft.rows.filter(row => row.key !== "production_date" && !(row.key === "manufacturer" && !(row.text.trim() && (row.status === "edited" || row.reason?.startsWith("혜윰 제조원") || row.reason?.startsWith("생산분·사업자 입력"))))
    && !(row.key === "lot" && production?.input.lot_enabled === false));
  return <LabelSheet rows={rows} country_code="sg" nutrition={nutrition} />;
}
