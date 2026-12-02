"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { RegulationReview } from "./regulation_review";
import { useSelectedScreening, type ProductDetailState } from "./use_selected_screening";
import type { SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

type ProductOption = { code: string; name_ko: string };
type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; products: ProductOption[] };

function hs_summary(detail: ProductDetailState, country: Country, sg_view: SgHsView) {
  if (detail.status === "loading") return "제품 정보 조회 중";
  if (detail.status === "failed") return "제품 정보 조회 실패";
  const { hs, hs6 } = detail.product;
  const record = hs.kind === "registered" ? `HS ${hs.value} · ${hs.status_label}` : "HS 미등록";
  const result = country.code === "sg" ? sg_view.title : hs6 ? "현지 세부 분류 확인 필요" : "조회 대기";
  return `${record} · ${result}`;
}

function ScreeningList({ products, country }: { products: ProductOption[]; country?: Country }) {
  const [opened_code, set_opened_code] = useState(products[0].code);
  const active = products.find((item) => item.code === opened_code) ?? products[0];
  const { detail_for, sg_view_for, reload_detail, retry_hs } = useSelectedScreening(country ? products : [], country);
  const active_detail = detail_for(active.code);
  const name_counts = new Map<string, number>();
  const rows = products.map((item) => {
    name_counts.set(item.name_ko, (name_counts.get(item.name_ko) ?? 0) + 1);
    const detail = detail_for(item.code);
    const hs6 = detail.status === "ready" ? detail.product.hs6 : null;
    return { item, detail, hs6, sg_view: sg_view_for(hs6) };
  });

  return <>
    <section className={styles.selection} aria-label="검토 대상 제품">
      <div className={styles.selection_head}>
        <h2>검토 대상 <span>{products.length}개</span></h2>
        <Link href={workspace_href("/products", country)}>제품 선택 변경</Link>
      </div>
      <ul className={styles.selection_list}>
        {rows.map(({ item, detail, sg_view }) => {
          const current = item.code === active.code;
          const same_name = name_counts.get(item.name_ko)! > 1;
          const summary = <>
            <strong>{item.name_ko}{same_name && <small> · {item.code}</small>}</strong>
            {country && <span className={styles.selection_status}>{hs_summary(detail, country, sg_view)}</span>}
          </>;
          return <li key={item.code}>
            {!country || products.length === 1 ? <div className={styles.selection_row}>{summary}</div> :
              <button type="button" className={styles.selection_row} aria-pressed={current}
                aria-controls="product_regulation_review" onClick={() => set_opened_code(item.code)}>
                {summary}<span className={styles.selection_action}>{current ? "검토 중" : "검토 열기"}</span>
              </button>}
          </li>;
        })}
      </ul>
    </section>
    {country ? <div id="product_regulation_review" className={styles.product_review} role="region" aria-label={`${active.name_ko} 규제 검토`}>
      {products.length > 1 && <h2 className={styles.review_name}>{active.name_ko}</h2>}
      {active_detail.status === "loading" && <p role="status" className={styles.message}>제품 정보를 불러오는 중입니다.</p>}
      {active_detail.status === "failed" && <div role="alert" className={styles.message}>
        <h3>{active.name_ko} 정보를 불러오지 못했습니다</h3>
        <div className={styles.actions}><button type="button" onClick={() => reload_detail(active.code)}>다시 시도</button></div>
      </div>}
      {rows.map(({ item, detail, sg_view, hs6 }) => detail.status === "ready" &&
        <RegulationReview key={item.code} country={country} product={detail.product} active={item.code === active.code}
          reload_detail={() => reload_detail(item.code)} sg_view={sg_view} retry_hs={() => { if (hs6) retry_hs(hs6); }} />)}
    </div> : <section className={styles.card}>
      <h2>상단에서 수출국을 선택하세요</h2>
      <p className={styles.note}>수출국을 선택하면 체크한 제품의 HS 검토를 시작해요.</p>
    </section>}
  </>;
}

export function SelectedProducts({ country }: { country?: Country }) {
  const [attempt, set_attempt] = useState(0);
  const [list, set_list] = useState<ListState>({ status: "loading" });
  const product_link = workspace_href("/products", country);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/products?selected=1", { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("product_list_failed");
        return response.json() as Promise<ProductOption[]>;
      })
      .then((products) => { if (!controller.signal.aborted) set_list({ status: "ready", products }); })
      .catch(() => { if (!controller.signal.aborted) set_list({ status: "failed" }); });
    return () => controller.abort();
  }, [attempt]);

  function body() {
    if (list.status === "loading") return <p role="status" className={styles.card}>수출할 제품을 불러오는 중입니다.</p>;
    if (list.status === "failed") return <div role="alert" className={styles.card}>
      <h2>제품 목록을 불러오지 못했습니다</h2>
      <div className={styles.actions}>
        <button type="button" onClick={() => { set_list({ status: "loading" }); set_attempt((n) => n + 1); }}>다시 시도</button>
        <Link href={product_link}>제품 관리 열기</Link>
      </div>
    </div>;
    if (!list.products.length) return <section className={styles.card}>
      <h2>검토할 제품이 선택되지 않았어요</h2>
      <p className={styles.note}>제품 관리에서 ‘수출할 제품’을 체크하면 이곳에서 검토를 시작해요.</p>
      <div className={styles.actions}><Link href={product_link}>제품 관리에서 선택하기</Link></div>
    </section>;
    return <ScreeningList products={list.products} country={country} />;
  }

  return <div className={styles.workspace}>
    <header className={styles.header}>
      <h1>식품 규제</h1>
      <div className={styles.context_item}><span>수출 경로</span><strong>한국 → {country?.name ?? "국가 선택"}</strong></div>
    </header>
    {body()}
  </div>;
}
