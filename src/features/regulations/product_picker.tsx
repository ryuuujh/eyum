"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { RegulationReview } from "./regulation_review";
import styles from "./regulations.module.css";

type ProductOption = { code: string; name_ko: string };
type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; products: ProductOption[] };

// 규제 탭 1단계: 공통 상단의 수출국을 유지한 채 제품 관리에 등록된 제품을 고른다.
export function ProductPicker({ country }: { country?: Country }) {
  const [attempt, set_attempt] = useState(0);
  const [list, set_list] = useState<ListState>({ status: "loading" });
  const [product_code, set_product_code] = useState("");
  // ‘새 검토 시작’을 누르면 늘려서 검토 화면을 처음 상태로 다시 연다.
  const [review_round, set_review_round] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products", { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("product_list_failed");
        return response.json() as Promise<ProductOption[]>;
      })
      .then((products) => set_list({ status: "ready", products }))
      .catch(() => {
        if (!controller.signal.aborted) set_list({ status: "failed" });
      });
    return () => controller.abort();
  }, [attempt]);

  const products = list.status === "ready" ? list.products : [];
  const selected = products.find((product) => product.code === product_code);
  const product_link = workspace_href("/products", country);

  function retry() {
    set_list({ status: "loading" });
    set_attempt((value) => value + 1);
  }

  function body() {
    if (list.status === "failed") {
      return <div role="alert" className={styles.message}>
        <h3>제품 목록을 불러오지 못했습니다</h3>
        <div className={styles.actions}>
          <button type="button" onClick={retry}>다시 시도</button>
          <Link href={product_link}>제품 관리 열기</Link>
        </div>
      </div>;
    }
    if (list.status === "loading") return <p role="status" className={styles.message}>제품 목록을 불러오는 중입니다.</p>;
    if (products.length === 0) {
      return <div className={styles.message}>
        <h3>등록된 제품이 없습니다</h3>
        <p className="hint">제품 관리에서 제품을 등록하면 규제 검토를 시작할 수 있어요.</p>
        <div className={styles.actions}><Link href={product_link}>제품 관리 열기</Link></div>
      </div>;
    }
    if (!country) {
      return <div className={styles.message}>
        <h3>상단에서 수출국을 선택하세요</h3>
        <p className="hint">수출국과 제품을 고르면 해당 국가의 규제 검토를 시작할 수 있어요.</p>
      </div>;
    }
    if (!selected) {
      return <div className={styles.message}>
        <h3>검토할 제품을 선택하세요</h3>
        <p className="hint">위에서 제품을 고르면 {country.name} 수출 검토를 시작할 수 있어요.</p>
      </div>;
    }
    return <div role="status" className={`${styles.message} ${styles.selected}`}>
      <h3>{country.name} 수출 검토 대상</h3>
      <p><strong>{selected.name_ko}</strong></p>
    </div>;
  }

  return <div className={styles.workspace}><section className="panel" aria-labelledby="regulation_product_heading">
    <h2 id="regulation_product_heading">제품 선택</h2>
    <div className={styles.context}>
      <label className={styles.context_item}>
        <span>검토 제품</span>
        <select value={product_code} disabled={products.length === 0}
          onChange={(event) => set_product_code(event.currentTarget.value)}>
          <option value="">{list.status === "loading" ? "목록 불러오는 중" : "제품 선택"}</option>
          {products.map((product) => <option key={product.code} value={product.code}>{product.name_ko}</option>)}
        </select>
      </label>
      <div className={styles.context_item}>
        <span>수출 경로</span>
        <strong>한국 → {country?.name ?? "국가 선택"}</strong>
      </div>
    </div>
    {body()}
  </section>
  {country && selected && list.status === "ready" && <RegulationReview key={`${selected.code}/${review_round}`}
    country={country} product_code={selected.code} restart={() => set_review_round((value) => value + 1)} />}
  </div>;
}
