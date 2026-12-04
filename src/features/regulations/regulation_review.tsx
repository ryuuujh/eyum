"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { SharedField } from "@/features/products/share";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { basic_documents, classification_sources } from "./checklist";
import { ChecklistResult, DemoTag, OfficialTag, type ChecklistFilter } from "./checklist_result";
import { hs_country_notice, hs_missing_notice, hs6_state_label } from "./hs6";
import { Hs6Status } from "./hs6_status";
import {
  animal_finding, classification, field_note, hs_stage, steam_answer, steam_label, steam_question_needed,
  type Answer, type Answers, type ReviewProduct, type Texts,
} from "./screening";
import {
  is_sfa_question, meat_fat_question_id, review_questions, small_amount_question_id, sfa_meat_fat_finding, sfa_meat_fat_source, sfa_why,
} from "./sfa_meat_fat";
import {
  eu_composite_qna, eu_composite_source, eu_composite_table, eu_composite_unverified, fr_comp_finding, fr_question_kind, fr_why, is_fr_question,
} from "./eu_composite";

import { SgHsCandidates } from "./sg_hs_candidates";
import type { SgHsView } from "./sg_hs_view";
import { apply_choice, apply_text, empty_input, type ReviewInput } from "./review_input";
import {
  current_index, edit_target, is_last_question, next_from_hs, next_question, open_target, previous_question, shown_stage, start_flow, view_stage,
  type FlowMove, type FlowStage, type FlowTarget, type ReviewFlow,
} from "./review_flow";
import { wording_notice_text, wording_question_ids, wording_view } from "./sfa_wording";
import { useSfaWording } from "./use_sfa_wording";
import type { SfaWordingStore } from "./sfa_wording_store";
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
} as const;

// 고정된 제품 탭 줄의 아래 끝(px). 이 위로 올라간 요소는 탭 줄에 가려 보이지 않는다.
function bar_bottom() {
  return document.querySelector("[role=tablist]")?.parentElement?.getBoundingClientRect().bottom ?? 0;
}

// 스크롤 방식은 보고 있는 단계(view)로 정한다.
//   - ①·②: 검토 박스(review_space)만 안에서 스크롤한다. 국가 선택·제목·수출 경로·제품 탭은 그대로다(바깥 페이지 scrollY 변화 없음).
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
      const meat_fat = country.code === "sg" ? answers[meat_fat_question_id(part)] : undefined;
      return <li key={part.question_id}>
        <strong>{part.name}</strong> <span>{part.amount} {part.unit} × {part.quantity}</span>
        <p>원재료 · {recorded(part.ingredients) || "미확인"}</p>
        <p>동물성 원료 · {recorded(part.animal_field) || "미확인"}</p>
        {(part.steamed.kind !== "absent" || part === product.steam_part) && <p data-steamed={part.steamed.kind}>공장 증숙 여부 · {steam_label(part.steamed)}</p>}
        {part === product.steam_part && steam_question_needed(product) && answers.steam &&
          <p>이번 검토 답변(증숙) · {steam_reply_labels[answers.steam]}</p>}
        {reply && <p>이번 검토 답변 · {answer_labels[reply]}</p>}
        {meat_fat && (part.animal ?? reply) === "yes" && <p>이번 검토 답변(SFA) · {meat_fat_labels[meat_fat]}</p>}
      </li>;
    })}</ul> : <p className={styles.note}>등록된 구성품이 없습니다.</p>}
    {small && <p className={styles.note}>완제품 답변(SFA) · {small_labels[small]}</p>}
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

function QuestionAside({ question, answer, country, product, code, animal, sfa, comp }: {
  question: Question; answer?: Answer; country: Country; product: ReviewProduct;
  code: ReturnType<typeof classification>; animal: ReturnType<typeof animal_finding>;
  sfa: ReturnType<typeof sfa_meat_fat_finding> | null; comp: ReturnType<typeof fr_comp_finding> | null;
}) {
  return <aside className={styles.aside} aria-label="답변에 따른 검토 결과" aria-live="polite" aria-atomic="true">
    {question.id === "steam" ? <>
      <h4>{country.name} · 가공 상태별 후보 <DemoTag /></h4>
      <Candidates reply={answer} /><p>{code.title}</p>
    </> : is_sfa_question(question.id) && sfa ? <>
      <h4>왜 이걸 묻나요? <OfficialTag /></h4>
      <p>{sfa_why}</p>
      <p className={styles.sfa_now}>현재 판정 · <strong>{sfa.status}</strong> · {sfa.title}</p>
      <a href={sfa_meat_fat_source.url} target="_blank" rel="noreferrer">{sfa_meat_fat_source.name} ↗</a>
      <p className={styles.note}><small>FAQ ‘common mistakes … when classifying their products’ · 페이지 갱신 {sfa_meat_fat_source.page_updated_on} · 확인일 <time dateTime={sfa_meat_fat_source.checked_on}>{sfa_meat_fat_source.checked_on}</time></small></p>
    </> : is_fr_question(question.id) && comp ? <>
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
function QuestionCard({ question, position, answer, texts, view, last, guide, finding, set_input, previous, next, docs_toggle, docs_panel }: {
  question: Question; position: string; answer?: Answer; texts: Texts; view: ReturnType<typeof wording_view>; last: boolean; guide: boolean;
  finding: Omit<Parameters<typeof QuestionAside>[0], "question" | "answer">;
  set_input: (update: (old: ReviewInput) => ReviewInput) => void; previous: () => void; next: () => void;
  docs_toggle: ReactNode; docs_panel: ReactNode;
}) {
  return <div id={ids.card} data-question={question.id} className={`${styles.card} ${styles.question_block}`} data-answered={!!answer}>
    <div className={styles.columns}>
      <div>
        <p className={styles.kicker} data-question-position>{position} · {question.label}{!answer && <span className={styles.unanswered_tag}>미답</span>}</p>
        <h3 id={ids.card_title} tabIndex={-1} className={styles.card_title} data-wording={view.source}>{view.title}</h3>
        {view.notice === "ai" && <p className={styles.wording_notice} data-wording-notice="ai">
          <a href={sfa_meat_fat_source.url} target="_blank" rel="noreferrer">{wording_notice_text.ai_link}</a>{wording_notice_text.ai_rest}
        </p>}
        {view.notice === "failed" && <p className={styles.wording_notice} data-wording-notice="failed">{wording_notice_text.failed}</p>}
        {guide && <p role="status" className={styles.flow_guide} data-flow-guide>결과를 열기 전에 답하지 않은 질문이 있어 이 질문으로 안내했어요. 바로 확인할 수 없으면 ‘모름’이나 ‘확인할게요’를 골라도 돼요.</p>}
        <p className={styles.note}>{question.help}</p>
        <fieldset key={question.id} className={styles.question} aria-labelledby={`${ids.card_title} q_${question.id}_legend`}>
          <legend id={`q_${question.id}_legend`}>답변 선택</legend>
          <div className={styles.options}>
            {question.options.map((option) => <label key={option.value}>
              <input type="radio" name={question.id} value={option.value} checked={answer === option.value}
                onChange={() => set_input((old) => apply_choice(old, question.id, option.value))} />
              <span>{option.label}</span>
            </label>)}
          </div>
        </fieldset>
        {question.inputs?.filter((item) => !item.when || (answer && item.when.includes(answer))).map((item) => <label key={item.id} className={styles.text_input}>
          <span>{item.label}</span>
          <input type="text" id={`input_${item.id}`} name={item.id} value={texts[item.id] ?? ""} placeholder={item.placeholder}
            onChange={(event) => { const value = event.currentTarget.value; set_input((old) => apply_text(old, item.id, value)); }} />
          {item.help && <small>{item.help}</small>}
        </label>)}
      </div>
      <QuestionAside question={question} answer={answer} {...finding} />
    </div>
    <div className={`${styles.actions} ${styles.flow_actions}`}>
      {docs_toggle}
      <button type="button" data-flow="previous" onClick={previous}>이전</button>
      <button type="button" className={styles.primary} data-flow="next" disabled={!answer}
        aria-describedby={answer ? undefined : `${ids.card}_need`} onClick={next}>{last ? "체크리스트 보기" : "다음"}</button>
    </div>
    {/* 답을 고르면 안내는 숨기되 자리는 남겨 카드 높이(페이지 끝의 스크롤 위치)가 바뀌지 않게 한다. */}
    <p id={`${ids.card}_need`} className={styles.flow_need} data-hidden={!!answer} aria-hidden={!!answer}>답을 고르면 다음으로 갈 수 있어요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
    {docs_panel}
  </div>;
}

// 제품 코드별로 마운트를 유지해 답변·진행 단계·보던 질문·필터를 보관하고, 현재 열어 둔 제품만 화면에 그린다.
export function RegulationReview({ country, product, active, reload_detail, sg_view, retry_hs, show_start, wording }: {
  country: Country; product: ReviewProduct; active: boolean; reload_detail: () => void; sg_view: SgHsView; retry_hs: () => void;
  show_start: () => void; wording: SfaWordingStore;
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
  // 싱가포르 SFA 구성품별 질문의 제목만 AI 문구로 바꿀 수 있다. 공통 문구 하나를 화면 전체가 공유하고(wording),
  // 열린 제품에서 제품 특성 단계를 처음 열었을 때 대상 질문이 있으면 요청을 시작한다.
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
  const wording_state = useSfaWording(wording,
    active && flow.reached !== "hs" && wording_question_ids(product, country.code, answers).length > 0);

  if (!active) return null;
  // 국가별 질문. 답에 따라 이어지는 질문(SFA·COMP)이 목록에 더해지고, 국가를 바꾸면 그 나라의 질문으로 다시 계산한다.
  const questions = review_questions(product, country.code, answers);
  const unanswered = questions.filter((question) => !answers[question.id]);
  const stage = shown_stage(flow, questions);
  const index = current_index(flow, questions);
  const question = index >= 0 ? questions[index] : undefined;
  // 제목과 그 아래 AI 안내. ③의 미답 질문 버튼은 제목 글자만 쓰고 안내·링크는 넣지 않는다.
  const title_of = (item: Question) => wording_view(item, product, wording_state);
  const answered = questions.length - unanswered.length;
  // 증숙 여부: 제품 관리 확인값이 있으면 그 값(가공 상태 후보에만 사용)
  const steam = steam_answer(product, answers);
  const code = classification(product, steam, country.code);
  const animal = animal_finding(product, answers);
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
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
  const finding = { country, product, code, animal, sfa, comp };

  function go(move: FlowMove | null) {
    if (!move) return;
    pending.current = move.to;
    set_flows((old) => ({ ...old, [country.code]: move.flow }));
    set_guide(move.guide ? { country: country.code, id: move.flow.current } : null);
  }
  // 체크리스트·미답 목록의 질문 버튼(q_{질문})과 입력란 버튼(input_{입력}). 그 질문을 카드에 열고 대상으로 이동한다.
  const go_target = (target: string) => go(open_target(flow, questions, target));

  function restart() {
    set_input(empty_input);
    set_filter(null);
    set_flows({});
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
              {product.steam_part && product.steam_part.steamed.kind !== "absent" && <p data-steam-record>제품 관리 · 조랭이떡 공장 증숙 여부 · {steam_label(product.steam_part.steamed)}</p>}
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
          <button type="button" id={ids.hs_next} className={styles.primary} data-flow="hs_next"
            onClick={() => go(next_from_hs(flow, questions))}>{questions.length ? "다음 · 제품 특성" : "다음 · 체크리스트"}</button>
        </div>
        {docs_in_hs && docs_panel}
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </div>
    </section>

    {stage !== "hs" && <section id={sections.traits.id} className={styles.review_section} aria-labelledby={`${sections.traits.id}_title`}>
      <SectionHead section={sections.traits}>
        {questions.length > 0 && <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed}>답변 {answered}/{questions.length}</span>}
      </SectionHead>
      {question ? <QuestionCard question={question} position={`질문 ${index + 1}/${questions.length}`} answer={answers[question.id]} texts={texts}
        view={title_of(question)} last={is_last_question(flow, questions)} finding={finding} set_input={set_input}
        guide={guide?.country === country.code && guide.id === question.id}
        previous={() => go(previous_question(flow, questions))} next={() => go(next_question(flow, questions, answers))}
        docs_toggle={!docs_in_hs && docs_toggle} docs_panel={!docs_in_hs && docs_panel} /> : <div className={styles.card}>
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
        edit={questions.length ? () => { const target = edit_target(questions, answers); if (target) go_target(target); } : undefined}
        restart={restart} go_question={go_target} question_title={(item) => title_of(item).title}>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </ChecklistResult>
    </section>}
  </>;
}
