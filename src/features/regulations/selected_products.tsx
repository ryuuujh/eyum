"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { RegulationReview } from "./regulation_review";
import { useSelectedScreening, type ProductDetailState } from "./use_selected_screening";
import { useSfaWordingStore } from "./use_sfa_wording";
import { ReviewHistory } from "./review_history";
import { useReviewAccount, type ReviewAccount } from "./use_review_account";
import type { SgHsView } from "./sg_hs_view";
import styles from "./regulations.module.css";

type ProductOption = { code: string; name_ko: string };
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
function ScreeningList({ products, country, account }: { products: ProductOption[]; country?: Country; account: ReviewAccount }) {
  const [opened_code, set_opened_code] = useState(products[0].code);
  const active = products.find((item) => item.code === opened_code) ?? products[0];
  const { detail_for, sg_view_for, reload_detail, retry_hs } = useSelectedScreening(country ? products : [], country);
  const active_detail = detail_for(active.code);
  // SFA 질문의 AI 공통 문구: 이 화면의 모든 제품·구성품이 요청 하나를 공유한다.
  const wording = useSfaWordingStore();
  const bar_ref = useRef<HTMLDivElement>(null);
  const review_ref = useRef<HTMLDivElement>(null);
  const tab_refs = useRef(new Map<string, HTMLButtonElement>());
  const name_counts = new Map<string, number>();
  const rows = products.map((item) => {
    name_counts.set(item.name_ko, (name_counts.get(item.name_ko) ?? 0) + 1);
    const detail = detail_for(item.code);
    const hs6 = detail.status === "ready" ? detail.product.hs6 : null;
    return { item, detail, hs6, sg_view: sg_view_for(hs6) };
  });

  // 검토 내용은 페이지 스크롤로 읽는다. 제품 탭 줄 전체가 화면 상단에 닿으면 고정(sticky)되고,
  // 그 높이를 본문의 이동 여백(--reg_bar_height → scroll-margin-top)으로 쓴다. 탭이 줄바꿈돼 높이가 바뀌면 다시 잰다.
  useEffect(() => {
    const bar = bar_ref.current;
    const workspace = bar?.parentElement;
    if (!bar || !workspace) return;
    const observer = new ResizeObserver(() => workspace.style.setProperty("--reg_bar_height", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  // 아래로 내려 읽던 중 새 검토를 시작하거나 상세가 아직 없는 제품을 열면, 고정된 탭 줄 바로 아래에서 그 제품의 HS 코드부터 보이게 한다.
  // 아직 위쪽(제목이 보이는 위치)에 있으면 스크롤하지 않는다.
  function show_start() {
    const review = review_ref.current;
    const bar = bar_ref.current;
    if (!review || !bar) return;
    const gap = review.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap < -1) window.scrollBy(0, gap);
  }

  // 상세를 읽은 제품은 그 검토가 보던 단계(① HS·② 질문 카드·③ 체크리스트)로 스스로 복원한다(regulation_review.tsx).
  // 아직 읽는 중이거나 실패한 제품만 여기서 검토 영역 위쪽을 보여준다.
  function open(code: string) {
    if (code === active.code) return;
    set_opened_code(code);
    if (detail_for(code).status !== "ready") requestAnimationFrame(show_start);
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
    <div ref={bar_ref} className={styles.product_bar}>
      <div role="tablist" aria-label={`검토할 제품 ${products.length}개`} className={styles.product_tabs}>
        {rows.map(({ item, detail, sg_view }, index) => {
          const current = item.code === active.code;
          // 같은 이름 제품은 제품코드를 이름과 다른 줄에 전체로 보여준다(이름만 줄임표). 툴팁과 접근 가능한 이름에도 코드가 들어간다.
          const same_name = name_counts.get(item.name_ko)! > 1;
          const tab_title = same_name ? `${item.name_ko} · 제품코드 ${item.code}` : item.name_ko;
          return <button key={item.code} type="button" role="tab" id={`product_tab_${index}`}
            ref={(node) => { if (node) tab_refs.current.set(item.code, node); else tab_refs.current.delete(item.code); }}
            aria-selected={current} aria-controls={country ? "product_regulation_review" : undefined} tabIndex={current ? 0 : -1}
            className={styles.product_tab} data-status={detail.status} title={tab_title}
            onClick={() => open(item.code)} onKeyDown={(event) => on_key(event, index)}>
            <strong>{item.name_ko}</strong>
            {same_name && <small className={styles.product_code}>제품코드 {item.code}</small>}
            {country && <span>{hs_summary(detail, country, sg_view)}</span>}
          </button>;
        })}
      </div>
    </div>
    {/* review_space: 회색 검토 박스를 감싸는 페이지 배경 영역. ①·②를 보는 동안 이 영역이 화면 아래까지의 높이로 제한되고 안에서 스크롤한다.
        review_track은 ② 제목이 탭 줄 바로 아래까지 올라올 내부 스크롤 공간을 회색 박스 바깥에 둔다(regulation_review.tsx). */}
    {country ? <div id="review_space" className={styles.review_space}><div className={styles.review_track}><div ref={review_ref} id="product_regulation_review" className={styles.product_review} role="tabpanel"
      aria-labelledby={`product_tab_${products.indexOf(active)}`}>
      {active_detail.status === "loading" && <p role="status" className={styles.message}>제품 정보를 불러오는 중입니다.</p>}
      {active_detail.status === "failed" && <div role="alert" className={styles.message}>
        <h3>{active.name_ko} 정보를 불러오지 못했습니다</h3>
        <div className={styles.actions}><button type="button" onClick={() => reload_detail(active.code)}>다시 시도</button></div>
      </div>}
      {rows.map(({ item, detail, sg_view, hs6 }) => detail.status === "ready" &&
        <RegulationReview key={item.code} country={country} product={detail.product} active={item.code === active.code}
          reload_detail={() => reload_detail(item.code)} sg_view={sg_view} retry_hs={() => { if (hs6) retry_hs(hs6); }}
          show_start={() => requestAnimationFrame(show_start)} wording={wording} account={account} />)}
    </div></div></div> : <section className={styles.card}>
      <h2>상단에서 수출국을 선택하세요</h2>
      <p className={styles.note}>수출국을 선택하면 체크한 제품의 HS 검토를 시작해요.</p>
    </section>}
  </>;
}

export function SelectedProducts({ country }: { country?: Country }) {
  // 계정 저장(진행 초안·내 검토 이력). 사용자가 바뀌면 key가 달라져 검토 목록과 이력 창을 새로 만든다(이전 사용자의 답·이력이 남지 않게).
  const account = useReviewAccount();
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
    return <ScreeningList key={account.key} products={list.products} country={country} account={account} />;
  }

  const has_products = list.status === "ready" && list.products.length > 0;
  return <div className={styles.workspace}>
    <header className={styles.header}>
      <h1>식품 규제</h1>
      <div className={styles.header_side}>
        <div className={styles.context_item}><span>수출 경로</span><strong>한국 → {country?.name ?? "국가 선택"}</strong></div>
        <ReviewHistory key={account.key} account={account} country={country} />
        {has_products && <Link className={styles.change_link} href={product_link}>제품 선택 변경</Link>}
      </div>
    </header>
    {body()}
  </div>;
}
