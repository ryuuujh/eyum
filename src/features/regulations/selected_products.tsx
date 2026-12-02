"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type React from "react";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { RegulationReview } from "./regulation_review";
import { useSelectedScreening, type ProductDetailState } from "./use_selected_screening";
import type { SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

type ProductOption = { code: string; name_ko: string };
// 아주 낮은 창에서도 검토 박스가 읽을 수 있는 높이를 갖게 한다(이보다 낮으면 페이지가 조금 스크롤된다).
const min_box_height = 320;
type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; products: ProductOption[] };

// 제품 탭에 붙이는 짧은 상태. 조회 중·실패와 HS 미등록·확인 필요를 구분한다.
function hs_summary(detail: ProductDetailState, country: Country, sg_view: SgHsView) {
  if (detail.status === "loading") return "조회 중";
  if (detail.status === "failed") return "정보 조회 실패";
  const { hs, hs6 } = detail.product;
  if (hs.kind !== "registered") return "HS 미등록";
  if (!hs6) return `HS ${hs.value} · ${hs.status_label}`;
  return `HS ${hs6} · ${country.code === "sg" ? sg_view.title : "세부 분류 확인"}`;
}

// 가로 제품 탭으로 제품을 바꾸고, 아래로 스크롤하며 그 제품의 HS → 제품 특성 → 체크리스트를 본다.
function ScreeningList({ products, country }: { products: ProductOption[]; country?: Country }) {
  const [opened_code, set_opened_code] = useState(products[0].code);
  const active = products.find((item) => item.code === opened_code) ?? products[0];
  const { detail_for, sg_view_for, reload_detail, retry_hs } = useSelectedScreening(country ? products : [], country);
  const active_detail = detail_for(active.code);
  const review_ref = useRef<HTMLDivElement>(null);
  const tab_refs = useRef(new Map<string, HTMLButtonElement>());
  const name_counts = new Map<string, number>();
  const rows = products.map((item) => {
    name_counts.set(item.name_ko, (name_counts.get(item.name_ko) ?? 0) + 1);
    const detail = detail_for(item.code);
    const hs6 = detail.status === "ready" ? detail.product.hs6 : null;
    return { item, detail, hs6, sg_view: sg_view_for(hs6) };
  });

  // 검토 박스는 제품 탭 아래의 남은 화면 높이를 쓴다. 페이지는 스크롤되지 않고 박스 안의 내용만 세로로 움직인다.
  // 박스의 문서 기준 윗변과 본문 아래 여백을 재서 높이를 정하므로, 창 크기·모바일 메뉴 펼침이 바뀌면 다시 맞춘다.
  useEffect(() => {
    const box = review_ref.current;
    if (!box) return;
    const main = box.closest("main");
    const fit = () => {
      const top = box.getBoundingClientRect().top + window.scrollY;
      const bottom = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      box.style.height = `${Math.max(min_box_height, Math.floor(window.innerHeight - top - bottom))}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(document.body);
    window.addEventListener("resize", fit);
    return () => { observer.disconnect(); window.removeEventListener("resize", fit); };
  }, [country]);

  // 다른 제품을 열거나 새 검토를 시작하면 검토 박스의 스크롤만 맨 위(HS 코드)로 돌린다.
  useLayoutEffect(() => {
    if (review_ref.current) review_ref.current.scrollTop = 0;
  }, [active.code]);

  function show_start() {
    if (review_ref.current) review_ref.current.scrollTop = 0;
  }

  function open(code: string) {
    if (code !== active.code) set_opened_code(code);
  }

  // 탭 목록의 방향키 이동(왼쪽·오른쪽·Home·End). 고른 탭은 탭 줄 안에서 보이도록 옮긴다.
  function on_key(event: React.KeyboardEvent, index: number) {
    const last = products.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const code = products[next].code;
    open(code);
    tab_refs.current.get(code)?.focus();
  }

  useEffect(() => {
    const tab = tab_refs.current.get(active.code);
    const list = tab?.parentElement;
    if (!tab || !list) return;
    if (tab.offsetLeft < list.scrollLeft) list.scrollLeft = tab.offsetLeft;
    else if (tab.offsetLeft + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = tab.offsetLeft + tab.offsetWidth - list.clientWidth;
  }, [active.code]);

  return <>
    <div className={styles.product_bar}>
      <div role="tablist" aria-label={`검토할 제품 ${products.length}개`} className={styles.product_tabs}>
        {rows.map(({ item, detail, sg_view }, index) => {
          const current = item.code === active.code;
          const same_name = name_counts.get(item.name_ko)! > 1;
          return <button key={item.code} type="button" role="tab" id={`product_tab_${index}`}
            ref={(node) => { if (node) tab_refs.current.set(item.code, node); else tab_refs.current.delete(item.code); }}
            aria-selected={current} aria-controls={country ? "product_regulation_review" : undefined} tabIndex={current ? 0 : -1}
            className={styles.product_tab} data-status={detail.status} title={item.name_ko}
            onClick={() => open(item.code)} onKeyDown={(event) => on_key(event, index)}>
            <strong>{item.name_ko}{same_name && <small> · {item.code}</small>}</strong>
            {country && <span>{hs_summary(detail, country, sg_view)}</span>}
          </button>;
        })}
      </div>
    </div>
    {country ? <div ref={review_ref} id="product_regulation_review" className={styles.product_review} role="tabpanel"
      tabIndex={0} data-review-scroll aria-labelledby={`product_tab_${products.indexOf(active)}`}>
      {active_detail.status === "loading" && <p role="status" className={styles.message}>제품 정보를 불러오는 중입니다.</p>}
      {active_detail.status === "failed" && <div role="alert" className={styles.message}>
        <h3>{active.name_ko} 정보를 불러오지 못했습니다</h3>
        <div className={styles.actions}><button type="button" onClick={() => reload_detail(active.code)}>다시 시도</button></div>
      </div>}
      {rows.map(({ item, detail, sg_view, hs6 }) => detail.status === "ready" &&
        <RegulationReview key={item.code} country={country} product={detail.product} active={item.code === active.code}
          reload_detail={() => reload_detail(item.code)} sg_view={sg_view} retry_hs={() => { if (hs6) retry_hs(hs6); }}
          show_start={() => requestAnimationFrame(show_start)} />)}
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

  const has_products = list.status === "ready" && list.products.length > 0;
  return <div className={styles.workspace}>
    <header className={styles.header}>
      <h1>식품 규제</h1>
      <div className={styles.header_side}>
        <div className={styles.context_item}><span>수출 경로</span><strong>한국 → {country?.name ?? "국가 선택"}</strong></div>
        {has_products && <Link className={styles.change_link} href={product_link}>제품 선택 변경</Link>}
      </div>
    </header>
    {body()}
  </div>;
}
