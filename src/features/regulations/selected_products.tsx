"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import { createPortal } from "react-dom";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { RegulationReview, type ReadySession, type StepCommand, type StepReport } from "./regulation_review";
import { useSelectedScreening } from "./use_selected_screening";
import { useSgPickStore } from "./use_sg_pick";
import { ReviewHistory } from "./review_history";
import { useReviewAccount, type ReviewAccount } from "./use_review_account";
import { expire_entry, note_user_edit, note_user_step, note_view, pick_product, start_nav, steps, type ScreenNav } from "./review_nav";
import type { FlowStage } from "./review_flow";
import type { ReviewReferences } from "./screening";
import styles from "./regulations.module.css";

type ProductOption = { code: string; name_ko: string };
type ListState = { status: "loading" } | { status: "failed" } | { status: "ready"; products: ProductOption[] };

// 단계 탭(2026-12-06 3안): 원형 번호 · 단계명 · 짧은 설명을 고정 문구로 한 줄에 둔다. 탭 안 문구는 답에 따라 바뀌지 않는다.
// ‘HS 미등록’·‘답변 0/1’·미답 수 같은 동적 상태는 각 단계 본문의 제목 줄 배지와 안내 카드에서 본다(regulation_review.tsx).
const step_names: Record<FlowStage, { no: string; title: string; detail: string }> = {
  hs: { no: "1", title: "HS 코드", detail: "1차 스크리닝" },
  traits: { no: "2", title: "제품 특성", detail: "2차 스크리닝" },
  result: { no: "3", title: "체크리스트", detail: "서류·절차" },
};
export const step_tab_id = (stage: FlowStage) => `step_tab_${stage}`;

// 같은 이름 제품은 드롭다운 항목에 제품코드를 붙여 구별한다.
function option_label(item: ProductOption, same_name: boolean) {
  return same_name ? `${item.name_ko} · 제품코드 ${item.code}` : item.name_ko;
}

// 2안(review_nav.ts): 제목 옆 ‘검토 제품’ 드롭다운으로 제품을 바꾸고, 그 아래 단계 탭 세 개(①·②·③)로 단계를 바꾼다. 본문에는 고른 단계 하나만 보인다.
//   - 제품마다 검토(RegulationReview)를 마운트해 둬 답·단계·질문을 보관하고, 열린 제품만 그린다.
//   - 제품을 바꾸면 enter 명령, 단계 탭을 누르면 step 명령을 그 제품의 검토에 등록된 함수로 바로 넘긴다(이벤트 처리 안).
//     검토는 진행 초안을 다 불러온 뒤에 명령을 적용한다(불러오는 동안의 빈 ① 상태가 저장된 초안을 덮어쓰지 않게). 그동안 단계 탭은 누를 수 없다.
function ScreeningList({ products, country, account, opened_code, nav, references }: {
  references?: ReviewReferences;
  products: ProductOption[]; country?: Country; account: ReviewAccount; opened_code: string;
  nav: {
    entry: StepCommand | null; register: (code: string, handler: (command: StepCommand) => void) => () => void; step: (stage: FlowStage) => void;
    report: (code: string, report: StepReport) => void; user_step: () => void; user_edit: () => void; reported: StepReport | null;
    ready_session: ReadySession; draft_choices: Set<string>;
  };
}) {
  const active = products.find((item) => item.code === opened_code) ?? products[0];
  const { detail_for, sg_view_for, reload_detail, retry_hs } = useSelectedScreening(country ? products : [], country, references);
  const active_detail = detail_for(active.code);
  // 싱가포르 ‘다음 질문’ 요청 보관소: 제품코드 + 사실표가 키라 제품끼리 결과를 섞지 않는다(sg_pick_store.ts).
  const picks = useSgPickStore();
  const bar_ref = useRef<HTMLDivElement>(null);
  const tab_refs = useRef(new Map<FlowStage, HTMLButtonElement>());
  const report = nav.reported;
  // 선택된 탭: 열린 제품의 검토가 알려 준 단계. 아직 그리기 전(제품·초안을 불러오는 중)이면 ①로 두고 탭을 잠시 막는다.
  // 초안 선택 중에는 저장된 단계가 배경에 보이되, 직접 전환은 선택 뒤에만 허용한다.
  const shown: FlowStage = report?.stage ?? "hs";
  const usable = (stage: FlowStage) => !!report?.ready && !report.blocked.includes(stage);

  // 단계 탭 줄은 화면 상단에 닿으면 고정(sticky)된다. 그 높이를 본문의 이동 여백(--reg_bar_height → scroll-margin-top)으로 쓴다.
  useEffect(() => {
    const bar = bar_ref.current;
    const workspace = bar?.parentElement;
    if (!bar || !workspace) return;
    const observer = new ResizeObserver(() => workspace.style.setProperty("--reg_bar_height", `${bar.offsetHeight}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  // 탭 목록의 방향키 이동(왼쪽·오른쪽·Home·End). 고른 단계를 바로 연다.
  function on_key(event: React.KeyboardEvent, index: number) {
    const last = steps.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (!usable(steps[next])) return;
    nav.step(steps[next]);
    tab_refs.current.get(steps[next])?.focus();
  }

  if (!country) return <section className={styles.card}>
    <h2>상단에서 수출국을 선택하세요</h2>
    <p className={styles.note}>수출국을 선택하면 체크한 제품의 HS 검토를 시작해요.</p>
  </section>;

  return <>
    <div ref={bar_ref} className={styles.step_bar} id="review_step_bar">
      <div role="tablist" aria-label={`${active.name_ko} 검토 단계`} className={styles.step_tabs}>
        {steps.map((stage, index) => {
          const current = stage === shown;
          return <button key={stage} type="button" role="tab" id={step_tab_id(stage)} data-step={stage}
            ref={(node) => { if (node) tab_refs.current.set(stage, node); else tab_refs.current.delete(stage); }}
            aria-selected={current} aria-controls="product_regulation_review" tabIndex={current ? 0 : -1} disabled={!usable(stage)}
            className={styles.step_tab} onClick={() => nav.step(stage)} onKeyDown={(event) => on_key(event, index)}>
            <span className={styles.step_no} aria-hidden="true">{step_names[stage].no}</span>
            <strong className={styles.step_title}>{step_names[stage].title}</strong>
            <span className={styles.step_detail} data-step-detail>{step_names[stage].detail}</span>
          </button>;
        })}
      </div>
    </div>
    <div id="product_regulation_review" className={styles.product_review} role="tabpanel" aria-labelledby={step_tab_id(shown)}
      data-product={active.code}>
      {active_detail.status === "loading" && <p role="status" className={styles.message}>제품 정보를 불러오는 중입니다.</p>}
      {active_detail.status === "failed" && <div role="alert" className={styles.message}>
        <h3>{active.name_ko} 정보를 불러오지 못했습니다</h3>
        <div className={styles.actions}><button type="button" onClick={() => reload_detail(active.code)}>다시 시도</button></div>
      </div>}
      {products.map((item) => {
        const detail = detail_for(item.code);
        if (detail.status !== "ready") return null;
        const hs6 = detail.product.hs6;
        return <RegulationReview key={item.code} country={country} product={detail.product} active={item.code === active.code}
          reload_detail={() => reload_detail(item.code)} sg_view={sg_view_for(hs6)} retry_hs={() => { if (hs6) retry_hs(hs6); }}
          picks={picks} account={account} entry={nav.entry?.code === item.code ? nav.entry : null} register={nav.register}
          report={(value) => nav.report(item.code, value)} user_step={nav.user_step} user_edit={nav.user_edit}
          ready_session={nav.ready_session} draft_choices={nav.draft_choices} />;
      })}
    </div>
  </>;
}

// 계정이 바뀌면 key로 새로 만든다(이전 사용자의 답·이력·화면 이동 기록이 남지 않게). 렌더링 시험이 목록 상태를 직접 넣어 그린다.
export function RegulationsWorkspace({ list, retry, country, account, references }: {
  list: ListState; retry: () => void; country?: Country; account: ReviewAccount; references?: ReviewReferences | null;
}) {
  const product_link = workspace_href("/products", country);
  const products = list.status === "ready" ? list.products : [];
  const [opened, set_opened] = useState<string | null>(null);
  const opened_code = products.some((item) => item.code === opened) ? opened! : products[0]?.code ?? "";
  // 화면 안 이동 기록(review_nav.ts). 렌더에 쓰지 않는 값이라 ref에 둔다.
  const nav = useRef<ScreenNav>(start_nav);
  const seq = useRef(0);
  // 이 제품으로 전환한 마지막 명령(검토가 아직 만들어지기 전에 전환된 경우 검토가 불러온 뒤 읽는다).
  const [entry, set_entry] = useState<StepCommand | null>(null);
  // 국가를 바꾸면 그 전에 낸 전환 명령은 만료된다(review_nav.ts expire_entry). 왕복해 같은 국가로 돌아와도 되살아나지 않는다.
  // 렌더 중 이전 값과 비교해 바로 갱신한다(React의 ‘prop 변경에 맞춘 상태 조정’ 방식, 효과를 거치지 않아 늦은 초안 응답보다 먼저 반영된다).
  const country_code = country?.code ?? null;
  const [entry_country, set_entry_country] = useState(country_code);
  if (entry_country !== country_code) {
    set_entry_country(country_code);
    set_entry((old) => expire_entry(old, entry_country, country_code));
  }
  // 제품별 검토가 등록한 명령 처리 함수.
  const handlers = useRef(new Map<string, (command: StepCommand) => void>());
  const register = useCallback((code: string, handler: (command: StepCommand) => void) => {
    handlers.current.set(code, handler);
    return () => { if (handlers.current.get(code) === handler) handlers.current.delete(code); };
  }, []);
  const [reported, set_reported] = useState<StepReport & { code: string } | null>(null);
  // 계정에 저장하지 않는 화면의 준비 완료 체크 보관소(regulation_review.tsx ReadySession). 계정이 바뀌면 이 화면과 함께 새로 만든다(key).
  const [ready_session] = useState<ReadySession>(() => new Map());
  // 제품 상세만 다시 불러와도 같은 화면에서는 이미 결정한 제품·국가를 다시 묻지 않는다.
  const [draft_choices] = useState(() => new Set<string>());
  const name_counts = new Map<string, number>();
  for (const item of products) name_counts.set(item.name_ko, (name_counts.get(item.name_ko) ?? 0) + 1);

  // 제품 전환(review_nav.ts pick_product): 화면을 연 뒤 처음 고른 제품은 그 제품의 저장된 단계를 복원하고(이어서 검토),
  // 그다음부터(또는 단계를 옮긴 뒤) 지금 보던 단계를 넘긴다(처음 검토하는 제품은 ①). 명령에는 지금 수출국을 함께 담는다
  // (검토가 진행 초안을 기다리는 동안 국가가 바뀌면 그 명령은 버린다).
  function open_product(code: string) {
    if (code === opened_code) return;
    set_opened(code);
    const picked = pick_product(nav.current);
    nav.current = picked.nav;
    const command: StepCommand = { seq: ++seq.current, code, kind: "enter", country: country?.code ?? null, stage: picked.stage };
    set_entry(command);
    handlers.current.get(code)?.(command);
  }
  function step(stage: FlowStage) {
    nav.current = note_user_step(nav.current, stage);
    handlers.current.get(opened_code)?.({ seq: ++seq.current, code: opened_code, kind: "step", country: country?.code ?? null, stage });
  }
  function report(code: string, value: StepReport) {
    if (code !== opened_code) return;
    nav.current = note_view(nav.current, value.stage);
    set_reported((old) => (old && old.code === code && old.stage === value.stage && old.ready === value.ready
      && old.blocked.join() === value.blocked.join() ? old : { ...value, code }));
  }
  function user_step() { nav.current = note_user_step(nav.current); }
  // 답·글자 입력을 바꿈(자동 선택된 제품에서의 작업 포함). 이후 제품 전환은 보던 단계를 넘긴다.
  function user_edit() { nav.current = note_user_edit(nav.current); }

  function body() {
    if (references === null) return <section role="alert" className={styles.card}>
      <h2>검토에 필요한 규제 자료를 불러오지 못했어요</h2>
      <p>새 검토를 시작하려면 다시 불러와 주세요. 저장한 결과는 보관함에서 열 수 있어요.</p>
      <a href={workspace_href("/regulations", country)}>다시 불러오기</a>
    </section>;
    if (list.status === "loading") return <p role="status" className={styles.card}>수출할 제품을 불러오는 중입니다.</p>;
    if (list.status === "failed") return <div role="alert" className={styles.card}>
      <h2>제품 목록을 불러오지 못했습니다</h2>
      <div className={styles.actions}>
        <button type="button" onClick={retry}>다시 시도</button>
        <Link href={product_link}>제품 관리 열기</Link>
      </div>
    </div>;
    if (!products.length) return <section className={styles.card} data-empty-products>
      <h2>검토할 제품이 선택되지 않았어요</h2>
      <p className={styles.note}>제품 관리에서 ‘수출할 제품’을 체크하면 이곳에서 검토를 시작해요.</p>
      <div className={styles.actions}><Link href={product_link}>제품 관리에서 선택하기</Link></div>
    </section>;
    return <ScreeningList products={products} country={country} account={account} opened_code={opened_code} references={references}
      nav={{ entry, register, step, report, user_step, user_edit, reported: reported?.code === opened_code ? reported : null, ready_session, draft_choices }} />;
  }

  return <div className={styles.workspace}>
    <header className={styles.header}>
      <h1>식품 규제</h1>
      {/* 12/13 UI 규격: 검토 제품 · 보관함은 공통 제목 줄 오른쪽(수출국 옆)에 놓는다. 자리가 없으면(공통 틀 밖) 여기 그대로 */}
      <TopTools><div className={styles.context}>
        <label className={styles.context_item}>
          <span>검토 제품</span>
          <select id="review_product" value={opened_code} disabled={!products.length}
            onChange={(event) => open_product(event.currentTarget.value)}>
            {!products.length && <option value="">{list.status === "loading" ? "목록 불러오는 중" : "선택한 제품 없음"}</option>}
            {products.map((item) => <option key={item.code} value={item.code}>{option_label(item, name_counts.get(item.name_ko)! > 1)}</option>)}
          </select>
        </label>
        <ReviewHistory account={account} country={country} />
      </div></TopTools>
    </header>
    {body()}
  </div>;
}

/** 공통 제목 줄의 도구 자리(components/dashboard_frame.tsx #top_bar_tools)에 내용을 끼워 넣는다.
 *  자리를 찾기 전(서버에서 그릴 때 포함)과 자리가 없을 때는 제자리에 그린다 */
function TopTools({ children }: { children: React.ReactNode }) {
  const [host, set_host] = useState<HTMLElement | null>(null);
  const marker = useCallback((node: HTMLSpanElement | null) => {
    if (node) set_host(document.getElementById("top_bar_tools"));
  }, []);
  return <>
    <span ref={marker} hidden />
    {host ? createPortal(children, host) : children}
  </>;
}

export function SelectedProducts({ country, references }: { country?: Country; references?: ReviewReferences | null }) {
  // 계정 저장(진행 초안·내 검토 이력). 사용자가 바뀌면 key가 달라져 검토 목록과 이력 창을 새로 만든다(이전 사용자의 답·이력이 남지 않게).
  const account = useReviewAccount();
  const [attempt, set_attempt] = useState(0);
  const [list, set_list] = useState<ListState>({ status: "loading" });

  // 제품 관리에서 ‘수출할 제품’으로 체크한 제품만(최신 API ?selected=1). 하나면 그 제품, 여럿이면 첫 제품을 연다.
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

  return <RegulationsWorkspace key={account.key} list={list} country={country} account={account} references={references}
    retry={() => { set_list({ status: "loading" }); set_attempt((n) => n + 1); }} />;
}
