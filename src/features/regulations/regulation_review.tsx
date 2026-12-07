"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SharedField } from "@/features/products/share";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { basic_documents, classification_sources } from "./checklist";
import { ChecklistResult, DemoTag, OfficialTag, type ChecklistFilter } from "./checklist_result";
import { hs_country_notice, hs_missing_notice, hs6_state_label } from "./hs6";
import { Hs6Status } from "./hs6_status";
import {
  animal_finding, classification, field_note, hs_stage, steam_answer, steam_label, steam_part_label, steam_question_id, steam_question_needed,
  type Answer, type Answers, type ReviewProduct, type Texts,
} from "./screening";
import { meat_fat_question_id, review_questions, small_amount_question_id, sfa_meat_fat_finding } from "./sfa_meat_fat";
import { sg_processed_egg_finding } from "./sg_processed_egg";
import {
  build_fact_sheet, default_pick, fact_question_id, is_sg_rule_question, open_facts, question_fact, sheet_signature, target_of, type QuestionPick,
} from "./sg_rule_engine";
import { sg_facts, sg_rules, sg_sources } from "./sg_rules";
import { useSgPick } from "./use_sg_pick";
import type { SgPickStore } from "./sg_pick_store";
import {
  eu_composite_qna, eu_composite_source, eu_composite_table, eu_composite_unverified, fr_comp_finding, fr_question_kind, fr_why, is_fr_question,
} from "./eu_composite";

import { SgHsCandidates } from "./sg_hs_candidates";
import type { SgHsView } from "./sg_hs_view";
import { apply_choice, apply_text, empty_input, shown_wording, type ReviewInput, type ShownWording } from "./review_input";
import { draft_countries, encode_draft, id_country, restart_country, restore_drafts, type CountryCode, type Recheck } from "./review_draft";
import { build_snapshot, numbered_name, type ReviewSnapshot } from "./review_snapshot";
import { AccountChangedError, type ResultSummary } from "./storage";
import type { SaveState } from "./draft_saver";
import { account_notice, type ReviewAccount } from "./use_review_account";
import {
  current_index, edit_target, is_last_question, needs_pick, next_from_hs, next_question, open_target, previous_question, prune_trail, question_position,
  shown_stage, start_flow, view_stage,
  type FlowMove, type FlowStage, type FlowTarget, type ReviewFlow,
} from "./review_flow";
import styles from "./regulations.module.css";

function fr_why_for(id: string) {
  const kind = fr_question_kind(id);
  return kind === "eu_entry" ? fr_why.entry : fr_why[kind as keyof typeof fr_why] ?? fr_why.processed;
}

// 규제 탭 검토 화면. 한 제품의 ‘HS 코드 → 제품 특성 → 체크리스트’를 순서대로 연다(review_flow.ts).
// 연 단계는 위에 남고 다음 단계가 아래에 열리며 그 위치로 스크롤한다. 제품 특성은 한 카드에 한 질문씩 바뀐다.
const sections = {
  hs: { no: 1, id: "review_hs", title: "HS 코드", detail: "1차 스크리닝 · HS 상태와 품목코드 검토 결과" },
  traits: { no: 2, id: "review_traits", title: "제품 특성", detail: "2차 스크리닝 · 이 제품과 수출국에 필요한 질문" },
  result: { no: 3, id: "review_result", title: "체크리스트", detail: "서류별 준비 상태와 남은 확인 사항" },
} as const;

function SectionHead({ section, children }: { section: (typeof sections)[keyof typeof sections]; children?: ReactNode }) {
  return <div className={styles.section_head}>
    <b aria-hidden="true">{section.no}</b>
    <div><h2 id={`${section.id}_title`} tabIndex={-1}>{section.title}</h2><p>{section.detail}</p></div>
    {children}
  </div>;
}

const ids = {
  hs_next: "review_hs_next", card: "review_question", card_title: "review_question_title",
  result_title: `${sections.result.id}_title`, docs_toggle: "basic_docs_toggle", docs_panel: "basic_docs_preview",
  save_line: "review_save_line", save_result: "review_save_result",
} as const;

// 고정된 제품 탭 줄의 아래 끝(px). 이 위로 올라간 요소는 탭 줄에 가려 보이지 않는다.
function bar_bottom() {
  return document.querySelector("[role=tablist]")?.parentElement?.getBoundingClientRect().bottom ?? 0;
}

// 스크롤 방식은 보고 있는 단계(view)로 정한다.
//   - ①·②: 검토 박스(review_space)만 안에서 스크롤한다. 국가 선택·제목·제품 탭은 그대로다(바깥 페이지 scrollY 변화 없음).
//   - ③: 박스 제한을 풀고 페이지 스크롤 하나로 읽는다.
// 모드 전환(data-inner)과 높이 계산은 RegulationReview의 useLayoutEffect가, 이동 스크롤은 아래 reveal·restore가 한다.
const space_id = "review_space";
const title_gap = 12; // 단계 제목 영역을 탭 줄 아래 12px에 둔다(③의 scroll-margin-top과 같은 기준).
const reduce_motion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const inner_space = () => {
  const space = document.getElementById(space_id);
  return space && space.dataset.inner !== undefined ? space : null;
};
// 박스 안 스크롤에서 element 윗변을 탭 줄 아래 gap(px)에 둘 scrollTop.
function inner_top(space: HTMLElement, element: HTMLElement, gap = title_gap) {
  return Math.max(0, Math.round(space.scrollTop + element.getBoundingClientRect().top - (bar_bottom() + gap)));
}

// 이동 결과(review_flow.ts의 to)를 화면에 반영한다. 초점은 preventScroll로 옮겨 즉시 스크롤이 애니메이션을 끊지 않게 한다.
//   - ①↔②(hs·traits): 박스 안에서만 부드럽게 스크롤해 단계 제목을 탭 줄 바로 아래에 둔다(①은 박스 맨 위).
//   - ③(result): 모드 전환 효과가 박스 제한을 먼저 풀고 같은 화면을 유지하도록 페이지 위치를 맞춘다. 레이아웃이 반영된 다음 프레임에
//     페이지 전체를 부드럽게 스크롤해 ③ 제목을 탭 줄 바로 아래(CSS scroll-margin-top)에 둔다.
//   - 질문 사이(card): 스크롤하지 않고 초점만 옮긴다. 카드 윗부분이 탭 줄 위로 지나갔거나 박스 아래에 있으면 박스 안에서 윗변만 다시 보이게 한다.
//   - 체크리스트 버튼(target): ② 상단이 보이게(② 제목을 탭 줄 아래에) 박스 안 위치를 맞추고, 대상이 박스 밖이면 그 대상까지 옮긴다.
// ‘동작 줄이기’를 켠 사용자는 같은 위치로 즉시 이동한다.
function reveal(to: FlowTarget) {
  const by_id = (id: string) => document.getElementById(id);
  const focus = (element: HTMLElement | null) => element?.focus({ preventScroll: true });
  const behavior: ScrollBehavior = reduce_motion() ? "auto" : "smooth";
  const space = inner_space();
  if (to === "result") {
    focus(by_id(ids.result_title));
    requestAnimationFrame(() => by_id(sections.result.id)?.scrollIntoView({ block: "start", behavior }));
    return;
  }
  if (to === "hs" || to === "traits") {
    const section = by_id(sections[to].id);
    if (space && section) space.scrollTo({ top: to === "hs" ? 0 : inner_top(space, section), behavior });
    else section?.scrollIntoView({ block: "start", behavior });
    focus(by_id(to === "hs" ? ids.hs_next : ids.card_title));
    return;
  }
  const card = by_id(ids.card);
  if (to === "card") {
    if (card && space) {
      const top = card.getBoundingClientRect().top;
      const bottom = space.getBoundingClientRect().bottom;
      if (top < bar_bottom() || top > bottom - 80) space.scrollTop = inner_top(space, card);
    }
    focus(by_id(ids.card_title));
    return;
  }
  const traits = by_id(sections.traits.id);
  if (space && traits) space.scrollTop = inner_top(space, traits);
  const field = by_id(to.target);
  const target = field && field.matches("input") ? field
    : card?.querySelector<HTMLElement>("input[type=radio]:checked") ?? card?.querySelector<HTMLElement>("input") ?? null;
  if (space && target) {
    const box = target.getBoundingClientRect();
    if (box.bottom > space.getBoundingClientRect().bottom - 16) space.scrollTop = inner_top(space, target, 120);
  }
  focus(target);
}

// 제품·국가를 바꿔 이 검토가 다시 보일 때 보던 단계(view)를 복원한다. 즉시 이동하고 초점은 옮기지 않는다(방향키로 탭을 옮기는 중일 수 있다).
//   - ①·②: 페이지 맨 위(국가 선택~제품 탭이 보임)로 두고, 박스 안에서 ①은 맨 위, ②는 ② 제목을 탭 줄 바로 아래에 둔다.
//   - ③: ③ 제목을 탭 줄 바로 아래에 둔다(페이지 스크롤).
function restore(view: FlowStage) {
  const space = inner_space();
  const section = document.getElementById(sections[view].id);
  if (view === "result" || !space) {
    section?.scrollIntoView({ block: "start" });
    return;
  }
  window.scrollTo(0, 0);
  space.scrollTop = view === "hs" || !section ? 0 : inner_top(space, section);
}

// 박스 안 모드의 높이(--reg_inner_h)와 ② 도착용 트랙 최소 높이(--reg_track_min, ②를 열었을 때만).
//   - 내부 높이: 페이지 맨 위에서 볼 때 박스가 화면 아래 16px 전에서 끝나는 높이(최소 320px). 페이지 스크롤과 무관하게 문서 위치로 잰다.
//   - 트랙 최소 높이: ② 영역 위치 − (탭 줄 아래 여백 + 12px) + 내부 높이. ① 영역 높이에만 달려 있어 질문 카드가 바뀌어도 그대로다.
function fit_space(space: HTMLElement) {
  const box = space.getBoundingClientRect();
  const height = Math.max(320, Math.floor(window.innerHeight - (box.top + window.scrollY) - 16));
  space.style.setProperty("--reg_inner_h", `${height}px`);
  const track = space.firstElementChild as HTMLElement | null;
  const traits = document.getElementById(sections.traits.id);
  if (!track || !traits) {
    delete space.dataset.tail;
    return;
  }
  const offset = traits.getBoundingClientRect().top - track.getBoundingClientRect().top;
  const gap = bar_bottom() - box.top + title_gap;
  space.style.setProperty("--reg_track_min", `${Math.ceil(offset - gap + height) + 1}px`);
  space.dataset.tail = "";
}

type DraftLoad = { status: "off" | "loading" | "failed" | "skipped" }
  | { status: "ready"; resumed: Partial<Record<CountryCode, string>>; recheck: Partial<Record<CountryCode, Recheck>> };
type ResultSave = { status: "idle" }
  | { status: "saving" | "failed"; request_id: string; snapshot: ReviewSnapshot; input: ReviewInput; country: CountryCode }
  | { status: "saved"; summary: ResultSummary; input: ReviewInput; country: CountryCode };
const idle_save: SaveState = { status: "idle" };
// 이 페이지에서 만든 초안의 순번. 같은 페이지(client)의 초안끼리만 비교하므로 기기 시계 차이와 무관하다.
const page_id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random());
let last_seq = 0;
function next_seq() { last_seq = Math.max(Date.now(), last_seq + 1); return last_seq; }
const no_subscribe = () => () => {};
const time_format = new Intl.DateTimeFormat("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
export function format_time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : time_format.format(date);
}

// 검토 박스 맨 위의 저장 상태 한 줄. 계정에 저장하지 않는 경우(로그인 전·연결 없음)는 그렇다고 말하고, 저장 성공으로 표시하지 않는다.
function SaveLine({ account, load, state, country, retry }: {
  account: ReviewAccount; load: DraftLoad; state: SaveState; country: Country; retry: () => void;
}) {
  if (account.mode !== "ready") return <span role="status" data-account-notice={account.mode}>
    {account_notice[account.mode]}
    {account.mode === "signed_out" && <> <Link href={workspace_href("/login_management", country)}>로그인</Link></>}
  </span>;
  if (load.status === "skipped") return <span role="status">진행 상태를 불러오지 못해 이 제품은 이번에 계정에 저장하지 않아요. 새로고침하면 다시 불러와요.</span>;
  if (state.status === "failed") return <span role="alert" data-save-failed>
    임시 저장하지 못했어요. 입력은 이 화면에 그대로 있어요. <button type="button" className={styles.link_button} onClick={retry}>다시 시도</button>
  </span>;
  if (state.status === "waiting" || state.status === "saving") return <span role="status">임시 저장 중…</span>;
  if (state.status === "saved" && state.saved_at) return <span role="status" data-saved>임시 저장됨 · {format_time(state.saved_at)}</span>;
  return <span role="status">답하거나 단계를 넘기면 계정에 자동으로 임시 저장돼요.</span>;
}

function recorded(field?: SharedField) {
  return [field?.value, field_note(field)].filter(Boolean).join(" · ");
}

function ProductFacts({ product, answers, href, country }: {
  product: ReviewProduct; answers: Answers; href: string; country: Country;
}) {
  const answer_labels: Record<string, string> = { no: "없음 확인", yes: "포함 확인", unknown: "공급처에 확인할 예정" };
  const steam_reply_labels: Record<string, string> = { yes: "증숙했어요", no: "증숙하지 않았어요", unknown: "제조사에 확인할 예정" };
  const meat_fat_labels: Record<string, string> = { no: "육류·동물성 유지 없음 확인", yes: "육류·동물성 유지 포함 확인", unknown: "공급처에 확인할 예정" };
  const small_labels: Record<string, string> = { yes: "SFA 소량 함유 사례 해당", no: "소량 함유 사례 아님", unknown: "소량 함유 사례 여부 판단 전" };
  const small = country.code === "sg" ? answers[small_amount_question_id] : undefined;
  return <details className={styles.evidence}>
    <summary>제품 관리에서 가져온 정보</summary>
    <dl className={styles.facts}>
      <div><dt>HS 6자리</dt><dd>{product.hs.kind === "registered" ? `${product.hs.value} · ${product.hs.status_label}` : hs6_state_label(product.hs)}</dd></div>
      <div><dt>보관 조건</dt><dd>{recorded(product.storage) || "미확인"}</dd></div>
      <div><dt>완제품 제조국</dt><dd>{recorded(product.made_in) || "미확인"}</dd></div>
    </dl>
    {product.parts.length ? <ul className={styles.parts}>{product.parts.map((part) => {
      const reply = answers[part.question_id];
      const steam_reply = answers[steam_question_id(product, part)];
      const meat_fat = country.code === "sg" ? answers[meat_fat_question_id(part)] : undefined;
      return <li key={part.question_id}>
        {/* 같은 이름 구성품은 제품 화면 순서의 번호(label, #23)로 구별한다. */}
        <strong>{numbered_name(part)}</strong> <span>{part.amount} {part.unit} × {part.quantity}</span>
        <p>원재료 · {recorded(part.ingredients) || "미확인"}</p>
        <p>동물성 원료 · {recorded(part.animal_field) || "미확인"}</p>
        {(part.steamed.kind !== "absent" || product.steam_parts.includes(part)) && <p data-steamed={part.steamed.kind}>공장 증숙 여부 · {steam_label(part.steamed)}</p>}
        {steam_question_needed(product, part) && steam_reply &&
          <p>이번 검토 답변(증숙) · {steam_reply_labels[steam_reply]}</p>}
        {reply && <p>이번 검토 답변 · {answer_labels[reply]}</p>}
        {meat_fat && (part.animal ?? reply) === "yes" && <p>이번 검토 답변(SFA) · {meat_fat_labels[meat_fat]}</p>}
        {part.egg === "yes" && <p data-egg-known>달걀 원료 · 원재료 알류 표시(확인됨)</p>}
        {country.code === "sg" && ["egg_ingredient", "egg_item_form", "egg_salted_preserved"].map((fact_id) => {
          const value = answers[fact_question_id(product, fact_id, target_of(product.parts.indexOf(part))) ?? ""];
          const label = value && sg_facts[fact_id].options.find((option) => option.value === value)?.label;
          return label ? <p key={fact_id}>이번 검토 답변(SFA 가공란) · {sg_facts[fact_id].label} · {label}</p> : null;
        })}
      </li>;
    })}</ul> : <p className={styles.note}>등록된 구성품이 없습니다.</p>}
    {small && <p className={styles.note}>완제품 답변(SFA) · {small_labels[small]}</p>}
    {country.code === "sg" && answers[sg_facts.egg_import_unit.question_kind] && <p className={styles.note}>완제품 답변(SFA 가공란) · {sg_facts.egg_import_unit.label} · {sg_facts.egg_import_unit.options.find((option) => option.value === answers[sg_facts.egg_import_unit.question_kind])?.label}</p>}
    <Link href={href}>제품 관리에서 원자료 보기</Link>
  </details>;
}

function Candidates({ reply }: { reply?: Answer }) {
  return <ul className={styles.candidates}>{(["yes", "no"] as const).map((value) => {
    const settled = reply === "yes" || reply === "no";
    return <li key={value} data-excluded={settled && value !== reply}>
      <strong>{value === "yes" ? "증숙한 떡" : "증숙하지 않은 떡"}</strong>
      <span>{settled ? (value === reply ? "남은 후보" : "제외") : "검토 중"}</span>
    </li>;
  })}</ul>;
}

type Question = ReturnType<typeof review_questions>[number];

// 싱가포르 규칙 질문의 ‘왜 묻나요?’: 확인하려는 사실, 이 사실을 쓰는 규칙과 지금 판정, 답에 따라 달라지는 서류, 공식 출처(절·확인일).
// 모두 규칙 데이터(sg_rules.ts)에서 가져온다. AI가 쓴 문장은 여기에 쓰지 않는다.
function RuleAside({ question, product, statuses }: {
  question: Question; product: ReviewProduct; statuses: Record<string, { status: string; title: string }>;
}) {
  const found = question_fact(product, question.id)!;
  const fact = sg_facts[found.fact];
  const rules = sg_rules.filter((rule) => rule.facts.includes(fact.id));
  return <>
    <h4>왜 이걸 묻나요? <OfficialTag /></h4>
    <p data-why-fact={fact.id}><b>확인하려는 사실</b> · {fact.ask}</p>
    <p className={styles.note}><small>답할 근거 · {fact.evidence}</small></p>
    {rules.map((rule) => {
      const docs = rule.documents.filter((doc) => fact.affects.includes(doc.id));
      return <div key={rule.id} data-why-rule={rule.id}>
        <p className={styles.sfa_now}>{rule.title} · 지금 판정 <strong>{statuses[rule.id]?.status ?? "—"}</strong>{statuses[rule.id] ? ` · ${statuses[rule.id].title}` : ""}</p>
        {docs.length > 0 && <p><small>답에 따라 달라지는 서류 · {docs.map((doc) => doc.name).join(", ")}</small></p>}
      </div>;
    })}
    <span className={styles.source_links}>{fact.source_ids.map((id) => <a key={id} href={sg_sources[id].url} target="_blank" rel="noreferrer" data-why-source={id}>{sg_sources[id].title} ↗</a>)}</span>
    <p className={styles.note}><small>{fact.source_ids.map((id) => `${sg_sources[id].section} · 확인일 ${sg_sources[id].checked_on}`).join(" / ")}</small></p>
  </>;
}

function QuestionAside({ question, answer, steam, country, product, code, animal, sfa, egg, comp }: {
  question: Question; answer?: Answer; steam?: Answer; country: Country; product: ReviewProduct;
  code: ReturnType<typeof classification>; animal: ReturnType<typeof animal_finding>;
  sfa: ReturnType<typeof sfa_meat_fat_finding> | null; egg: ReturnType<typeof sg_processed_egg_finding> | null;
  comp: ReturnType<typeof fr_comp_finding> | null;
}) {
  return <aside className={styles.aside} aria-label="답변에 따른 검토 결과" aria-live="polite" aria-atomic="true">
    {product.steam_parts.some((part) => steam_question_id(product, part) === question.id) ? <>
      <h4>{country.name} · 가공 상태별 후보 <DemoTag /></h4>
      <Candidates reply={steam} /><p>{code.title}</p>
    </> : country.code === "sg" && sfa && egg && is_sg_rule_question(product, question.id) ? <RuleAside question={question} product={product}
      statuses={{ sg_meat_fat_small_amount: sfa, sg_processed_egg: egg }} /> : is_fr_question(question.id) && comp ? <>
      <h4>왜 이걸 묻나요? <OfficialTag label="EU 공식 규칙" /></h4>
      <p>{fr_why_for(question.id)}</p>
      <p className={styles.sfa_now}>현재 판정 · <strong>{comp.status}</strong> · {comp.title}</p>
      <span className={styles.source_links}>
        <a href={eu_composite_source.url} target="_blank" rel="noreferrer">{eu_composite_source.name} ↗</a>
        <a href={eu_composite_table.url} target="_blank" rel="noreferrer">{eu_composite_table.name} ↗</a>
        <a href={eu_composite_qna.url} target="_blank" rel="noreferrer">{eu_composite_qna.name} ↗</a>
      </span>
      <p className={styles.note}><small>확인일 <time dateTime={eu_composite_source.checked_on}>{eu_composite_source.checked_on}</time> · 원문 미대조: {eu_composite_unverified.map((item) => item.name).join(", ")}</small></p>
    </> : <>
      <h4>동물성 원료 관련 서류 <DemoTag /></h4>
      {answer ? <><strong>{animal.status}</strong><p>{animal.reason}</p></>
        : <p>여기서 선택한 답은 동물성 원료 관련 서류에 반영돼요.</p>}
      <p>{product.hs6 ? "현지 세부 후보는 별도 확인이 필요해요." : hs_country_notice[country.code]}</p>
      {sfa && <p>싱가포르에서는 ‘있어요’라고 답하면 육류·동물성 유지인지 이어서 물어요. SFA 평가 대상인지 가르는 정보예요.</p>}
      {comp && <>
        <p>프랑스에서는 ‘있어요’라고 답하면 가공 동물성 제품인지 이어서 물어요. EU 복합식품 공식 증명서(COMP) 필요 여부를 가르는 정보예요.</p>
        <a href={eu_composite_source.url} target="_blank" rel="noreferrer">{eu_composite_source.name} ↗</a>
      </>}
    </>}
  </aside>;
}

// 검토 중에 보는 기본 선적서류 미리보기. 체크리스트의 같은 행(basic_documents)을 간단히 보여줄 뿐 검토 단계·답은 바꾸지 않는다.
function BasicDocsPreview({ country, close }: { country: Country; close: () => void }) {
  return <div id={ids.docs_panel} className={styles.basic_docs} role="region" aria-labelledby={`${ids.docs_panel}_title`}>
    <h4 id={`${ids.docs_panel}_title`}>기본 선적서류 · 제품 특성 답과 관계없이 준비해요</h4>
    <ul>{basic_documents(country).map((row) => <li key={row.id} data-basic-doc={row.id}>
      <strong>{row.name}</strong>
      <span className={styles.basic_docs_meta}><span className={styles.badge_pending} data-status={row.status}>{row.status}</span> {row.owner} · {row.timing}</span>
      <p>{row.reason}</p>
      <a href={row.source.url} target="_blank" rel="noreferrer">{row.source.name} ↗</a>
    </li>)}</ul>
    <p className={styles.note}>미리보기만 보여줘요. 동물성 원료·국가별 서류를 포함한 전체 체크리스트는 제품 특성 질문을 마치면 열려요.</p>
    <div className={styles.actions}><button type="button" onClick={close}>미리보기 닫기</button></div>
  </div>;
}

// 제품 특성 카드. 한 카드에 한 질문만 보이고 ‘이전’·‘다음’으로 카드 내용만 바뀐다(카드 id는 그대로).
// 선택지를 고르거나 글자를 입력해도 넘어가지 않는다. 다음 질문으로는 ‘다음’(마지막은 ‘체크리스트 보기’)으로만 간다.
// 질문 제목과 그 아래 안내. ai: AI가 고른 다음 질문, default: AI 선택에 실패해 기본 질문을 쓴 다음 질문.
//   - 제목(2026-12-05 보완): 답한 질문은 답할 때 보인 문구(input.shown)를 그대로 보인다. 다시 열어도 같은 문장이고, 저장 이력도 이 문장이다.
//     기록이 없는 답(예전 초안)은 기본 제목이며 AI 문구를 추정하지 않는다. 미답 질문은 지금 고른 다음 질문이면 AI 문장(의미 검증 통과분), 아니면 기본 제목.
//   - reviewed: AI가 고른 사실이지만 자유 문장의 뜻을 확실히 검증하기 어려워 검토된 기본 질문을 쓴 경우.
//   - 안내(notice)는 지금 ‘다음 질문’으로 고른 미답 질문에만 붙는다.
type TitleView = { title: string; source: "ai" | "base"; notice: "ai" | "default" | null; pick?: QuestionPick; reviewed?: boolean; recorded?: boolean };
function QuestionCard({ question, position, answer, texts, view, last, guide, finding, set_input, previous, next, waiting_next, docs_toggle, docs_panel, status }: {
  question: Question; position: string; answer?: Answer; texts: Texts; view: TitleView; last: boolean; guide: boolean; waiting_next: boolean;
  finding: Omit<Parameters<typeof QuestionAside>[0], "question" | "answer">;
  set_input: (update: (old: ReviewInput) => ReviewInput, kind?: "text") => void; previous: () => void; next: () => void;
  docs_toggle: ReactNode; docs_panel: ReactNode; status: ReactNode;
}) {
  // 답하는 순간 화면에 보인 제목. 답이 실제로 바뀔 때만 저장된다(review_input.ts apply_choice).
  const wording: ShownWording = { text: view.title, by: view.source };
  return <div id={ids.card} data-question={question.id} className={`${styles.card} ${styles.question_block}`} data-answered={!!answer}>
    <div className={styles.columns}>
      <div>
        <p className={styles.kicker} data-question-position>{position} · {question.label}{!answer && <span className={styles.unanswered_tag}>미답</span>}</p>
        <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title} data-wording={view.source} data-wording-recorded={view.recorded ? "" : undefined}>{view.title}</h3>
        {view.notice && view.pick && <p className={styles.wording_notice} data-pick-by={view.notice} data-pick-rule={view.pick.rule_id}
          data-pick-fact={view.pick.fact_id} data-pick-target={view.pick.target} data-pick-source={view.pick.source_id}>
          {view.notice === "ai" ? <><a href={sg_sources[view.pick.source_id].url} target="_blank" rel="noreferrer">SFA 공식 근거</a>를 바탕으로 AI가 고른 다음 질문이에요.{view.reviewed ? " 질문 문장은 검토된 기본 문구를 써요." : ""} </>
            : <>AI가 다음 질문을 고르지 못해 규칙 순서의 기본 질문을 보여요. 그대로 답할 수 있어요. </>}
          <small>확인할 사실 · {sg_facts[view.pick.fact_id].label} · 규칙 · {sg_rules.find((rule) => rule.id === view.pick!.rule_id)?.title}</small>
        </p>}
        {guide && <p role="status" className={styles.flow_guide} data-flow-guide>결과를 열기 전에 답하지 않은 질문이 있어 이 질문으로 안내했어요. 바로 확인할 수 없으면 ‘모름’이나 ‘확인할게요’를 골라도 돼요.</p>}
        <p className={styles.note}>{question.help}</p>
        <fieldset key={question.id} className={styles.question} aria-labelledby={`${ids.card_title} q_${question.id}_legend`}>
          <legend id={`q_${question.id}_legend`}>답변 선택</legend>
          <div className={styles.options}>
            {question.options.map((option) => <label key={option.value}>
              <input type="radio" name={question.id} value={option.value} checked={answer === option.value}
                onChange={() => set_input((old) => apply_choice(old, question.id, option.value, wording))} />
              <span>{option.label}</span>
            </label>)}
          </div>
        </fieldset>
        {question.inputs?.filter((item) => !item.when || (answer && item.when.includes(answer))).map((item) => <label key={item.id} className={styles.text_input}>
          <span>{item.label}</span>
          <input type="text" id={`input_${item.id}`} name={item.id} value={texts[item.id] ?? ""} placeholder={item.placeholder}
            onChange={(event) => { const value = event.currentTarget.value; set_input((old) => apply_text(old, item.id, value), "text"); }} />
          {item.help && <small>{item.help}</small>}
        </label>)}
      </div>
      <QuestionAside question={question} answer={answer} {...finding} />
    </div>
    <div className={`${styles.actions} ${styles.flow_actions}`}>
      {docs_toggle}
      <button type="button" data-flow="previous" onClick={previous}>이전</button>
      <button type="button" className={styles.primary} data-flow="next" disabled={!answer || waiting_next}
        aria-describedby={answer ? undefined : `${ids.card}_need`} onClick={next}>{answer && waiting_next ? "다음 질문을 고르는 중…" : last ? "체크리스트 보기" : "다음"}</button>
    </div>
    {/* 답을 고르면 안내는 숨기되 자리는 남겨 카드 높이(페이지 끝의 스크롤 위치)가 바뀌지 않게 한다. */}
    <p id={`${ids.card}_need`} className={styles.flow_need} data-hidden={!!answer} aria-hidden={!!answer}>답을 고르면 다음으로 갈 수 있어요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
    {status}
    {docs_panel}
  </div>;
}

// 제품 코드별로 마운트를 유지해 답변·진행 단계·보던 질문·필터를 보관하고, 현재 열어 둔 제품만 화면에 그린다.
export function RegulationReview({ country, product, active, reload_detail, sg_view, retry_hs, show_start, picks, account }: {
  country: Country; product: ReviewProduct; active: boolean; reload_detail: () => void; sg_view: SgHsView; retry_hs: () => void;
  show_start: () => void; picks: SgPickStore; account: ReviewAccount;
}) {
  const [filter, set_filter] = useState<{ country: Country["code"]; value: ChecklistFilter } | null>(null);
  // 선택 답과 글자 입력(CN 코드·근거·최저온도). 변경은 review_input.ts의 함수로만 한다.
  const [input, set_input] = useState<ReviewInput>(empty_input);
  const { answers, texts } = input;
  // 진행 단계와 카드에 보이는 질문. 국가마다 따로 두고(처음 방문한 국가는 ①부터), 변경은 review_flow.ts의 함수로만 한다.
  // 답(input)은 국가 간에 공유한다.
  const [flows, set_flows] = useState<Partial<Record<Country["code"], ReviewFlow>>>({});
  const flow = flows[country.code] ?? start_flow;
  const [docs_open, set_docs_open] = useState(false);
  // 첫 미답 질문으로 안내한 경우(그 국가·질문). 다음 이동에서 지운다.
  const [guide, set_guide] = useState<{ country: Country["code"]; id: string | null } | null>(null);
  // 이동 직후 한 번만 할 스크롤·초점. 렌더가 끝난 뒤 실행한다(AI 문구 도착 등 다른 렌더에는 아무것도 하지 않는다).
  const pending = useRef<FlowTarget | null>(null);
  // 지금 화면에 보이는 국가(안 보이면 null). 제품 탭이나 국가를 바꿔 이 값이 바뀌면 보던 단계로 복원한다.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const key = active ? country.code : null;
    if (key !== shown.current) {
      shown.current = key;
      pending.current = null;
      if (key) restore(view_stage(flow, review_questions(product, country.code, input.answers)));
      return;
    }
    const to = pending.current;
    if (!to || !active) return;
    pending.current = null;
    reveal(to);
  });
  // 박스 안 스크롤 모드(①·②를 보는 동안). 렌더 직후·그리기 전에 적용해, 이어지는 이동 스크롤(useEffect)이 바뀐 레이아웃을 쓴다.
  // review_space는 제품들이 함께 쓰므로 지금 보이는 검토만 바꾼다. applied는 이 검토가 마지막으로 적용한 국가·모드다.
  //   - 같은 국가에서 ②→③(박스 → 페이지): 박스 안 스크롤만큼 페이지를 내려 같은 화면을 유지한 뒤 제한을 푼다. 그다음 reveal이 페이지를 부드럽게 내린다.
  //   - 같은 국가에서 ③→②(‘답변 수정’ 등, 페이지 → 박스): 페이지를 맨 위로 올린다. 박스 안 위치는 reveal이 정한다.
  //   - 제품·국가 전환: 모드만 맞추고 위치는 restore가 정한다.
  const inner = active && view_stage(flow, review_questions(product, country.code, input.answers)) !== "result";
  const applied = useRef<{ key: string; inner: boolean } | null>(null);
  useLayoutEffect(() => {
    const space = document.getElementById(space_id);
    if (!active || !space) return;
    const last = applied.current;
    const moved = last !== null && last.key === country.code && last.inner !== inner;
    applied.current = { key: country.code, inner };
    if (inner) {
      space.dataset.inner = "";
      fit_space(space);
      if (moved) window.scrollTo(0, 0);
    } else if (space.dataset.inner !== undefined) {
      const kept = space.scrollTop;
      delete space.dataset.inner;
      delete space.dataset.tail;
      if (moved && kept) window.scrollBy(0, kept);
    }
  });
  // 박스 안 모드에서는 ① 영역(후보 목록·미리보기·제품 정보 펼침)이나 창 크기가 바뀌면 높이를 다시 잰다.
  useLayoutEffect(() => {
    const space = document.getElementById(space_id);
    const hs = document.getElementById(sections.hs.id);
    if (!inner || !space || !hs) return;
    const fit = () => { if (space.dataset.inner !== undefined) fit_space(space); };
    const observer = new ResizeObserver(fit);
    observer.observe(hs);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [inner]);
  // 계정 저장(진행 초안). 로그인한 사용자만. 이 제품의 국가별 초안을 처음 한 번 불러오고, 불러오는 동안에는 검토를 그리지 않아
  // 빈 첫 화면이 기존 초안을 덮어쓰지 않게 한다. 불러온 뒤에는 답·진행 위치가 바뀔 때마다 그 국가 초안을 자동 저장한다(draft_saver.ts).
  const store = account.mode === "ready" ? account : null;
  const [load, set_load] = useState<DraftLoad>(() => (store ? { status: "loading" } : { status: "off" }));
  // 국가별로 마지막에 불러오거나 저장을 맡긴 초안(JSON). 같으면 다시 보내지 않는다.
  const known = useRef(new Map<CountryCode, string>());
  const change_kind = useRef<"choice" | "text">("choice");
  useEffect(() => {
    if (!store || load.status !== "loading") return;
    let live = true;
    store.saver.settle(`${product.code}:`).then(() => (live ? store.store.load_drafts(product.code) : [])).then((loaded) => {
      if (!live) return;
      // 저장에 실패해 아직 DB에 없는 값(예: ‘새 검토 시작’ 저장 실패 뒤 제품 정보를 다시 불러옴)이 있으면 그 값이 DB보다 새 값이다.
      // DB의 예전 답을 화면에 되살리지 않고, ‘다시 시도’가 같은 값을 보내 화면과 DB가 같아지게 한다.
      const rows = [...loaded];
      for (const code of draft_countries) {
        const unsent = store.saver.unsent(`${product.code}:${code}`);
        if (!unsent) continue;
        const at = rows.findIndex((row) => row.country === code);
        const row = { country: code, draft: unsent, updated_at: new Date().toISOString() };
        if (at >= 0) rows[at] = row; else rows.push(row);
      }
      const restored = restore_drafts(product, rows);
      for (const row of rows) known.current.set(row.country, JSON.stringify(encode_draft(product, row.country, restored.input, restored.flows[row.country])));
      set_input(restored.input);
      set_flows(restored.flows);
      shown.current = null;
      set_load({ status: "ready", resumed: restored.resumed, recheck: restored.recheck });
    }, (error) => {
      if (live && !(error instanceof AccountChangedError)) set_load({ status: "failed" });
    });
    return () => { live = false; };
  }, [store, load.status, product]);
  // 지금 답·진행 위치를 국가별 초안으로 저장 대기열에 넣는다(바뀐 국가만).
  function persist(next_input: ReviewInput, next_flows: Partial<Record<CountryCode, ReviewFlow>>, kind: "choice" | "text") {
    if (!store) return;
    for (const code of draft_countries) {
      if (!next_flows[code] && !known.current.has(code)) continue;
      const payload = encode_draft(product, code, next_input, next_flows[code]);
      const json = JSON.stringify(payload);
      if (known.current.get(code) === json) continue;
      known.current.set(code, json);
      // 순번(seq)과 이 페이지의 ID(client): 페이지를 떠날 때의 요청과 보내던 요청이 뒤바뀌어 도착해도 DB가 예전 값으로 덮지 않는다(마이그레이션 트리거).
      const ordered = { ...payload, seq: next_seq(), client: page_id };
      store.saver.schedule(`${product.code}:${code}`, (draft) => store.store.save_draft(product.code, code, draft), ordered, kind,
        (draft) => store.store.save_draft_on_exit(product.code, code, draft));
    }
  }
  useEffect(() => {
    if (!store || load.status !== "ready") return;
    persist(input, flows, change_kind.current);
    change_kind.current = "choice";
  });
  // 제품·국가를 바꾸면 모아 두던 글자 입력을 바로 보낸다(마지막 입력이 그 초안에 남게).
  useEffect(() => {
    if (!store || !active) return;
    const key = `${product.code}:${country.code}`;
    return () => store.saver.flush(key);
  }, [store, active, product.code, country.code]);
  const save_key = `${product.code}:${country.code}`;
  const save_state = useSyncExternalStore(store ? store.saver.subscribe : no_subscribe,
    () => (store ? store.saver.state(save_key) : idle_save), () => idle_save);
  // ‘검토 결과 저장’. 같은 클릭의 중복 전송은 같은 요청 ID(한 건), 실패 후 ‘다시 시도’도 같은 요청 ID로 보낸다.
  const [result_save, set_result_save] = useState<ResultSave>({ status: "idle" });
  const result_busy = useRef(false);
  // 싱가포르 ‘다음 질문’: 지금 제품·답의 익명 사실표로 서버에 요청한다(제품코드 + 사실표가 키, 제품 간에 섞지 않음).
  // 서버가 관련 규칙 후보와 열린 사실을 찾고, 모델이 그중 하나를 골라 질문을 쓴다. 실패하면 규칙 순서의 기본 질문.
  // 진행 초안을 불러오는 동안에는 요청하지 않는다(불러온 답으로 사실표가 바뀌므로).
  const sg = country.code === "sg";
  const sheet = build_fact_sheet(product, answers);
  const open = sg ? open_facts(sheet) : [];
  const pick_key = `${product.code}|${sheet_signature(sheet)}`;
  const pick_state = useSgPick(picks, pick_key, sheet,
    active && sg && open.length > 0 && account.mode !== "checking" && load.status !== "loading");

  if (!active) return null;
  // 국가별 질문. 답에 따라 이어지는 질문(SFA·COMP)이 목록에 더해지고, 국가를 바꾸면 그 나라의 질문으로 다시 계산한다.
  const questions = review_questions(product, country.code, answers);
  const unanswered = questions.filter((question) => !answers[question.id]);
  const stage = shown_stage(flow, questions);
  const index = current_index(flow, questions);
  const question = index >= 0 ? questions[index] : undefined;
  // 지금 고른 다음 질문(싱가포르). 응답 전이면 null이고 ‘다음’을 잠시 막는다. 요청 실패면 같은 규칙 순서의 기본 질문(default_pick).
  const local_default = (reason: string) => {
    const pick = default_pick(sheet);
    return pick ? { pick, by: "default" as const, fallback: reason } : null;
  };
  const chosen = !sg || !open.length ? null
    : pick_state.status === "ready" ? (pick_state.result.status === "ok" ? pick_state.result : local_default("done_mismatch"))
      : pick_state.status === "failed" ? local_default("request_failed") : null;
  const chosen_id = chosen ? fact_question_id(product, chosen.pick.fact_id, chosen.pick.target) : null;
  const pick_waiting = sg && open.length > 0 && pick_state.status === "waiting";
  // 다음으로 열 질문: 규칙 밖 미답 질문(시연 증숙 질문)이 있으면 그 질문, 아니면 고른 다음 질문. 프랑스는 목록 순서(undefined).
  const other_open = questions.find((item) => !answers[item.id] && !is_sg_rule_question(product, item.id));
  const next_id = !sg ? undefined : other_open ? other_open.id : chosen_id ?? null;
  // 방문 기록에 이미 연 다음 질문이 있으면(‘이전’으로 돌아온 경우) AI 응답을 기다리지 않는다.
  const waiting_next = !!pick_waiting && !other_open && needs_pick(flow, questions, answers);
  // 제목과 그 아래 안내. ③의 미답 질문 버튼은 제목 글자만 쓰고 안내·링크는 넣지 않는다.
  const title_of = (item: Question): TitleView => {
    const recorded = shown_wording(input, item.id);
    if (recorded) return { title: recorded.text, source: recorded.by, notice: null, recorded: true };
    if (answers[item.id] !== undefined || !chosen || item.id !== chosen_id) return { title: item.title, source: "base", notice: null };
    const index = product.parts.findIndex((_, at) => target_of(at) === chosen.pick.target);
    const name = index >= 0 ? product.parts[index].label : product.name;
    if (chosen.by !== "ai") return { title: item.title, source: "base", notice: "default", pick: chosen.pick };
    // 검토된 문구를 쓰는 사실이면 제목은 화면의 기본 제목(완제품 이름 포함)이다.
    return chosen.pick.wording === "reviewed"
      ? { title: item.title, source: "base", notice: "ai", pick: chosen.pick, reviewed: true }
      : { title: chosen.pick.question.replace("{대상}", () => name), source: "ai", notice: "ai", pick: chosen.pick };
  };
  const answered = questions.length - unanswered.length;
  // 증숙 여부: 제품 관리 확인값이 있으면 그 값(가공 상태 후보에만 사용)
  const steam = steam_answer(product, answers);
  const code = classification(product, steam, country.code);
  const animal = animal_finding(product, answers, country.code === "sg");
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
  const egg = country.code === "sg" ? sg_processed_egg_finding(product, answers) : null;
  const comp = country.code === "fr" ? fr_comp_finding(product, answers, texts) : null;
  const official = classification_sources[country.code];
  const href = workspace_href(`/products/${encodeURIComponent(product.code)}`, country);
  // HS 미등록과 ‘코드가 있지만 확인 필요’를 구분한다. 어느 쪽이든 ‘다음’으로 제품 특성 질문을 시작할 수 있다.
  const hs_state = hs_stage(product);
  const hs_badge = { confirmed: "확인된 코드", needs_check: "코드 있음 · 확인 필요", missing: "HS 미등록" }[hs_state];
  const hs_title = {
    confirmed: "제품에 저장된 HS 코드로 1차 검토했어요",
    // 국가 공통 제목. 자동 조회 보류는 싱가포르 HS 카드(조회 대기)에서만 말한다.
    needs_check: "등록된 HS 코드가 아직 확인되지 않았어요",
    missing: "HS 6자리 미등록",
  }[hs_state];
  const hs_note = product.hs.kind === "registered"
    ? (product.hs6 ? `${product.name} · 한국 → ${country.name}`
      : `${product.name}에 HS ${product.hs.value}가 등록돼 있지만 아직 확인된 코드가 아니에요. 제품 관리에서 확인해 주세요.`)
    : hs_missing_notice;
  // HS가 확인되지 않은 동안의 국가별 안내: 싱가포르는 후보 조회 조건, 프랑스는 CN 직접 입력(HS가 선행 조건이 아님).
  const hs_hint = hs_state === "missing" ? hs_country_notice[country.code]
    : "HS 확인과 별개로 ‘다음’을 눌러 제품 특성 질문에 바로 답할 수 있어요. 기본 서류는 ‘기본 서류 먼저 보기’에서 먼저 확인할 수 있어요.";
  // steam: 증숙 질문 옆 가공 상태 후보에 쓰는 구성품 전체의 증숙 답(#23, steam_answer).
  const finding = { country, product, code, animal, sfa, egg, comp, steam };

  // 카드 위 질문 번호: 싱가포르는 실제로 연 순서(방문 기록), 프랑스는 목록 순번.
  const position = question_position(flow, questions, sg);
  // 답 변경: 입력을 바꾸고, 답 변경으로 사라진 질문을 국가별 방문 기록에서 뺀다(review_flow.ts prune_trail).
  function change_input(update: (old: ReviewInput) => ReviewInput, kind?: "text") {
    change_kind.current = kind ?? "choice";
    const next = update(input);
    if (next === input) return;
    set_input(next);
    set_flows((old) => {
      let changed = false;
      const pruned: Partial<Record<Country["code"], ReviewFlow>> = { ...old };
      for (const code of Object.keys(old) as Country["code"][]) {
        const flow_now = old[code];
        if (!flow_now) continue;
        const after = prune_trail(flow_now, review_questions(product, code, next.answers));
        if (after !== flow_now) { pruned[code] = after; changed = true; }
      }
      return changed ? pruned : old;
    });
  }
  function go(move: FlowMove | null) {
    if (!move) return;
    pending.current = move.to;
    set_flows((old) => ({ ...old, [country.code]: move.flow }));
    set_guide(move.guide ? { country: country.code, id: move.flow.current } : null);
  }
  // 체크리스트·미답 목록의 질문 버튼(q_{질문})과 입력란 버튼(input_{입력}). 그 질문을 카드에 열고 대상으로 이동한다.
  const go_target = (target: string) => go(open_target(flow, questions, target));

  // ‘새 검토 시작’: 지금 제품·국가의 진행 초안만 처음부터(review_draft.ts restart_country). 저장한 결과 이력은 그대로다.
  function restart() {
    const other = draft_countries.filter((code) => code !== country.code);
    const other_active = other.some((code) => !!flows[code] || known.current.has(code)
      || [...Object.keys(input.answers), ...Object.keys(input.texts)].some((id) => id_country(id) === code));
    const next_input = restart_country(input, country.code, other_active);
    const next_flows = { ...flows, [country.code]: start_flow };
    set_input(next_input);
    set_filter(null);
    set_flows(next_flows);
    // 아래 reload_detail이 이 화면을 다시 만들므로 effect를 기다리지 않고 바로 저장을 맡긴다(다시 만든 화면은 저장이 끝난 뒤 불러온다).
    if (load.status === "ready") persist(next_input, next_flows, "choice");
    set_result_save({ status: "idle" });
    if (load.status === "ready") set_load({ ...load, resumed: { ...load.resumed, [country.code]: undefined }, recheck: { ...load.recheck, [country.code]: undefined } });
    set_guide(null);
    set_docs_open(false);
    pending.current = null;
    document.getElementById(space_id)?.scrollTo({ top: 0 });
    reload_detail();
    show_start();
  }

  function close_docs() {
    set_docs_open(false);
    document.getElementById(ids.docs_toggle)?.focus({ preventScroll: true });
  }
  // ‘기본 서류 먼저 보기’: ③을 열기 전, 보고 있는 단계(①이면 HS 카드, ②면 질문 카드)에 하나만 둔다. ③을 열면 전체 체크리스트에 같은 행이 있다.
  const docs_in_hs = view_stage(flow, questions) === "hs";
  const docs_toggle = stage !== "result" && <button type="button" id={ids.docs_toggle} className={styles.docs_toggle}
    aria-expanded={docs_open} aria-controls={docs_open ? ids.docs_panel : undefined} onClick={() => set_docs_open((open) => !open)}>
    {docs_open ? "기본 서류 미리보기 닫기" : "기본 서류 먼저 보기"}
  </button>;
  const docs_panel = stage !== "result" && docs_open && <BasicDocsPreview country={country} close={close_docs} />;

  if (account.mode === "checking") return <p role="status" className={styles.message}>{account_notice.checking}</p>;
  if (load.status === "loading") return <p role="status" className={styles.message}>이어서 검토할 진행 상태를 불러오는 중이에요.</p>;
  if (load.status === "failed") return <div role="alert" className={styles.message}>
    <h3>저장해 둔 진행 상태를 불러오지 못했어요</h3>
    <p className={styles.note}>다시 불러오거나, 이번에는 계정에 저장하지 않고 검토할 수 있어요(기존 초안은 바뀌지 않아요).</p>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} onClick={() => set_load({ status: "loading" })}>다시 불러오기</button>
      <button type="button" onClick={() => set_load({ status: "skipped" })}>저장하지 않고 검토</button>
    </div>
  </div>;

  function save_result(retry: boolean) {
    if (!store || result_busy.current) return;
    const again = retry && result_save.status === "failed" && result_save.input === input ? result_save : null;
    const request_id = again?.request_id ?? crypto.randomUUID();
    const snapshot = again?.snapshot ?? build_snapshot(country, product, answers, texts, (item) => title_of(item).title,
      (item) => shown_wording(input, item.id)?.by ?? "unrecorded");
    result_busy.current = true;
    set_result_save({ status: "saving", request_id, snapshot, input, country: country.code });
    store.store.save_result(request_id, snapshot).then((summary) => {
      result_busy.current = false;
      set_result_save({ status: "saved", summary, input, country: country.code });
    }, (error) => {
      result_busy.current = false;
      if (error instanceof AccountChangedError) return;
      set_result_save({ status: "failed", request_id, snapshot, input, country: country.code });
    });
  }
  const resumed_at = load.status === "ready" ? load.resumed[country.code] : undefined;
  const recheck = load.status === "ready" ? load.recheck[country.code] : undefined;
  // 저장 상태 한 줄은 지금 보고 있는 단계의 카드 버튼 아래에 하나만 둔다(① ‘다음’ 아래, ② 질문 버튼 아래, ③ 결과 버튼 아래).
  // 단계 위치(탭 줄 아래 도착 위치)를 밀지 않고, 답하는 동안 바로 보인다.
  const view_now = view_stage(flow, questions);
  const save_line = <div id={ids.save_line} className={styles.save_line} data-save-state={store && load.status === "ready" ? save_state.status : load.status === "skipped" ? "skipped" : account.mode}>
    {resumed_at && <span data-resumed><b>이어서 검토</b> · {format_time(resumed_at)}에 저장한 진행 상태를 불러왔어요.</span>}
    {recheck?.changed ? <span data-recheck="changed">제품 관리 정보(구성품 원재료·배합)가 저장 뒤 바뀌어 다시 확인할 답 {recheck.changed}개가 있어요. 답하기 전에는 관련 판정이 ‘판정 대기’예요.</span> : null}
    {recheck?.unmatched ? <span data-recheck="unmatched">어느 구성품의 답인지 확신할 수 없어 복원하지 않은 답 {recheck.unmatched}개는 다시 확인해 주세요(같은 이름 구성품 등).</span> : null}
    <SaveLine account={account} load={load} state={save_state} country={country}
      retry={() => store?.saver.retry(save_key)} />
  </div>;
  // 지금 답·국가로 저장한 상태만 ‘저장됨’·‘실패’로 보인다. 답을 바꾸면 다음 저장은 새 이력이다.
  const result_now = result_save.status !== "idle" && result_save.country === country.code && (result_save.status === "saving" || result_save.input === input)
    ? result_save : null;
  const result_actions = <>
    {questions.length > 0 && <button type="button" data-flow="edit" onClick={() => { const target = edit_target(questions, answers); if (target) go_target(target); }}>답변 수정</button>}
    <button type="button" onClick={restart}>새 검토 시작</button>
    <button type="button" className={styles.primary} id={ids.save_result} data-save-result={result_now?.status ?? "idle"}
      disabled={!store || result_now?.status === "saving"} aria-describedby={`${ids.save_result}_note`}
      onClick={() => save_result(result_now?.status === "failed")}>
      {result_now?.status === "saving" ? "저장 중…" : result_now?.status === "failed" ? "다시 시도" : result_now?.status === "saved" ? "다시 저장" : "검토 결과 저장"}
    </button>
    <p id={`${ids.save_result}_note`} className={styles.save_note} role="status" data-result-note>
      {!store ? (account.mode === "signed_out" ? "검토 결과 저장은 로그인이 필요해요." : "계정 연결 설정이 없어 검토 결과를 저장할 수 없어요.")
        : result_now?.status === "saved" ? `저장됨 · ${format_time(result_now.summary.saved_at)} · 내 검토 이력에서 볼 수 있어요${result_now.summary.pending_count ? ` (판정 대기 ${result_now.summary.pending_count}건 포함)` : ""}`
        : result_now?.status === "failed" ? "저장하지 못했어요. 화면의 결과는 그대로예요. ‘다시 시도’는 같은 요청으로 한 번만 저장해요."
        : result_now?.status === "saving" ? "검토 결과를 저장하는 중이에요."
        : "지금 화면의 전체 체크리스트(판정 대기 포함)를 내 검토 이력에 한 건으로 남겨요."}
    </p>
    {view_now === "result" && save_line}
  </>;

  return <>
    <section id={sections.hs.id} className={styles.review_section} aria-labelledby={`${sections.hs.id}_title`}>
      <SectionHead section={sections.hs}>
        <span className={hs_state === "confirmed" ? styles.badge_confirmed : styles.badge_pending} data-hs-state={hs_state}>{hs_badge}</span>
      </SectionHead>
      <div className={styles.card}>
        <div className={styles.columns}>
          <div>
            <p className={styles.kicker}>1차 스크리닝 결과</p>
            <h3 className={styles.card_title}>{hs_title}</h3>
            <p className={styles.note}>{hs_note}</p>
            <Hs6Status hs6={product.hs} />
            {hs_state !== "confirmed" && <p className={styles.next_hint} data-hs-hint>{hs_hint}</p>}
          </div>
          <aside className={styles.aside}>
            {country.code === "sg" && <SgHsCandidates view={sg_view} retry={retry_hs} />}
            {product.process_example ? <>
              <h4>{country.name} · 가공 상태별 후보 <DemoTag /></h4>
              <Candidates reply={steam} />
              {product.steam_parts.map((part) => <p key={part.question_id} data-steam-record>제품 관리 · {steam_part_label(product, part)} 공장 증숙 여부 · {steam_label(part.steamed)}</p>)}
              <p>{code.title}</p>
              <p>{code.reason}</p>
            </> : product.hs6 ? (country.code === "sg" ? null : <>
              <h4>현지 품목 분류 확인 필요</h4>
              <p>HS {product.hs6}에 대응하는 {country.name} 세부 분류는 현지 자료로 확인하세요.</p>
            </>) : <>
              <h4>먼저 확인할 자료</h4>
              <p>{country.code === "sg" ? "싱가포르는 HS 8자리와 관할기관(CA)을 확인합니다."
                : `프랑스는 EU CN 8자리와 TARIC 10자리를 확인합니다. ${hs_country_notice.fr}`}</p>
            </>}
            <a href={official.url} target="_blank" rel="noreferrer">{official.name} ↗</a>
          </aside>
        </div>
        <div className={`${styles.actions} ${styles.flow_actions}`}>
          {docs_in_hs && docs_toggle}
          <Link href={href}>제품 관리 열기</Link>
          <button type="button" id={ids.hs_next} className={styles.primary} data-flow="hs_next" disabled={flow.reached === "hs" && waiting_next}
            onClick={() => go(next_from_hs(flow, questions, next_id, answers))}>{flow.reached === "hs" && waiting_next ? "질문을 고르는 중…" : questions.length ? "다음 · 제품 특성" : "다음 · 체크리스트"}</button>
        </div>
        {view_now === "hs" && save_line}
        {docs_in_hs && docs_panel}
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </div>
    </section>

    {stage !== "hs" && <section id={sections.traits.id} className={styles.review_section} aria-labelledby={`${sections.traits.id}_title`}>
      <SectionHead section={sections.traits}>
        {questions.length > 0 && <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed}>답변 {answered}/{questions.length}</span>}
      </SectionHead>
      {question ? <QuestionCard question={question} position={`질문 ${position.no}/${position.total}`} answer={answers[question.id]} texts={texts}
        view={title_of(question)} last={is_last_question(flow, questions, answers, next_id)} finding={finding}
        set_input={change_input}
        guide={guide?.country === country.code && guide.id === question.id}
        previous={() => go(previous_question(flow, questions, sg))} next={() => go(next_question(flow, questions, answers, next_id))} waiting_next={waiting_next}
        docs_toggle={!docs_in_hs && docs_toggle} docs_panel={!docs_in_hs && docs_panel} status={view_now === "traits" ? save_line : null} /> : <div className={styles.card}>
        <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title}>{product.parts.length ? "제품의 확인값을 반영했어요" : "등록된 구성품이 없습니다"}</h3>
        <p className={styles.note}>{product.parts.length ? "제품 관리에서 확인한 값으로 충분해 추가 질문 없이 아래 체크리스트를 볼 수 있어요."
          : "구성품 정보가 필요한 항목은 판정 대기로 두고 기본 서류를 확인할 수 있어요."}</p>
      </div>}
    </section>}

    {stage === "result" && <section id={sections.result.id} className={styles.review_section} aria-labelledby={`${sections.result.id}_title`}>
      <SectionHead section={sections.result}>
        <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed}>{unanswered.length ? `답변 ${unanswered.length}개 남음 · 체크리스트 표시 중` : "체크리스트 표시 중"}</span>
      </SectionHead>
      {/* 답을 바꿔 새 질문이 생기는 등 미답 질문이 있어도 체크리스트를 그린다. 답에 의존하는 행만 판정 대기와 답이 필요한 질문으로 남는다. */}
      {unanswered.length > 0 && <div className={styles.card} data-checklist="partial" role="status">
        <h3 className={styles.card_title}>아직 답하지 않은 질문 {unanswered.length}개 · 아래 체크리스트는 지금 답으로 판단한 결과예요</h3>
        <p className={styles.note}>답에 의존하는 항목은 ‘판정 대기’로 두고, 답하면 그 항목이 갱신돼요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
        <ul className={styles.pending_list}>{unanswered.map((item) => <li key={item.id}>
          <button type="button" data-target={`q_${item.id}`} onClick={() => go_target(`q_${item.id}`)}>
            <small>{item.label}</small><span>{title_of(item).title}</span>
          </button>
        </li>)}</ul>
      </div>}
      <ChecklistResult key={country.code} country={country} product={product} answers={answers} texts={texts}
        filter={filter?.country === country.code ? filter.value : "전체"} set_filter={(value) => set_filter({ country: country.code, value })}
        actions={result_actions} go_question={go_target} question_title={(item) => title_of(item).title}>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </ChecklistResult>
    </section>}
  </>;
}
