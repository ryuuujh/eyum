"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { SharedField } from "@/features/products/share";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { classification_sources } from "./checklist";
import { ChecklistResult, DemoTag, OfficialTag, type ChecklistFilter } from "./checklist_result";
import { hs_country_notice, hs_missing_notice, hs6_state_label } from "./hs6";
import { Hs6Status } from "./hs6_status";
import {
  animal_finding, classification, field_note, hs_stage, steam_answer, steam_label, steam_part_label, steam_question_id, steam_question_needed,
  type Answer, type Answers, type ReviewProduct,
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
import { wording_notice_text, wording_question_ids, wording_view } from "./sfa_wording";
import { useSfaWording } from "./use_sfa_wording";
import type { SfaWordingStore } from "./sfa_wording_store";
import styles from "./regulations.module.css";

function fr_why_for(id: string) {
  const kind = fr_question_kind(id);
  return kind === "eu_entry" ? fr_why.entry : fr_why[kind as keyof typeof fr_why] ?? fr_why.processed;
}

// 규제 탭 검토 화면. 한 제품의 ‘HS 코드 → 제품 특성 → 체크리스트’를 한 페이지에 세로로 이어 보여준다.
const sections = {
  hs: { no: 1, id: "review_hs", title: "HS 코드", detail: "1차 스크리닝 · HS 상태와 품목코드 검토 결과" },
  traits: { no: 2, id: "review_traits", title: "제품 특성", detail: "2차 스크리닝 · 이 제품과 수출국에 필요한 질문" },
  result: { no: 3, id: "review_result", title: "체크리스트", detail: "서류별 준비 상태와 남은 확인 사항" },
} as const;

function SectionHead({ section, children }: { section: (typeof sections)[keyof typeof sections]; children?: ReactNode }) {
  return <div className={styles.section_head}>
    <b aria-hidden="true">{section.no}</b>
    <div><h2 id={`${section.id}_title`}>{section.title}</h2><p>{section.detail}</p></div>
    {children}
  </div>;
}

// 화면 안의 이동은 페이지를 스크롤해 대상을 고정된 제품 탭 줄 바로 아래(CSS scroll-margin-top)에 두고,
// 대상의 첫 입력에 초점을 옮긴다.
function move_to(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ block: "start" });
  // 대상이 입력란이면 그 입력란에, 질문 카드면 카드 안 첫 입력에 초점을 둔다.
  const field = target.matches("input, button") ? target : target.querySelector<HTMLElement>("input, button");
  (field ?? target).focus({ preventScroll: true });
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
        <strong>{part.name}</strong> <span>{part.amount} {part.unit} × {part.quantity}</span>
        <p>원재료 · {recorded(part.ingredients) || "미확인"}</p>
        <p>동물성 원료 · {recorded(part.animal_field) || "미확인"}</p>
        {(part.steamed.kind !== "absent" || product.steam_parts.includes(part)) && <p data-steamed={part.steamed.kind}>공장 증숙 여부 · {steam_label(part.steamed)}</p>}
        {steam_question_needed(product, part) && steam_reply &&
          <p>이번 검토 답변(증숙) · {steam_reply_labels[steam_reply]}</p>}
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

function QuestionAside({ question, answer, steam, country, product, code, animal, sfa, comp }: {
  question: Question; answer?: Answer; steam?: Answer; country: Country; product: ReviewProduct;
  code: ReturnType<typeof classification>; animal: ReturnType<typeof animal_finding>;
  sfa: ReturnType<typeof sfa_meat_fat_finding> | null; comp: ReturnType<typeof fr_comp_finding> | null;
}) {
  return <aside className={styles.aside} aria-label="답변에 따른 검토 결과" aria-live="polite" aria-atomic="true">
    {product.steam_parts.some((part) => steam_question_id(product, part) === question.id) ? <>
      <h4>{country.name} · 가공 상태별 후보 <DemoTag /></h4>
      <Candidates reply={steam} /><p>{code.title}</p>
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

// 제품 코드별로 마운트를 유지해 답변·필터를 보관하고, 현재 열어 둔 제품만 화면에 그린다.
export function RegulationReview({ country, product, active, reload_detail, sg_view, retry_hs, show_start, wording }: {
  country: Country; product: ReviewProduct; active: boolean; reload_detail: () => void; sg_view: SgHsView; retry_hs: () => void;
  show_start: () => void; wording: SfaWordingStore;
}) {
  const [filter, set_filter] = useState<{ country: Country["code"]; value: ChecklistFilter } | null>(null);
  // 선택 답과 글자 입력(CN 코드·근거·최저온도). 변경은 review_input.ts의 함수로만 한다.
  const [input, set_input] = useState<ReviewInput>(empty_input);
  const { answers, texts } = input;
  // 싱가포르 SFA 구성품별 질문의 제목만 AI 문구로 바꿀 수 있다. 공통 문구 하나를 화면 전체가 공유하고(wording),
  // 열린 제품에 대상 질문이 처음 보일 때 요청을 시작한다.
  const wording_state = useSfaWording(wording, active && wording_question_ids(product, country.code, answers).length > 0);

  if (!active) return null;
  // 국가별 질문. 답에 따라 이어지는 질문(SFA·COMP)이 목록에 더해지고, 국가를 바꾸면 그 나라의 질문으로 다시 그린다.
  const questions = review_questions(product, country.code, answers);
  const unanswered = questions.filter((question) => !answers[question.id]);
  // 제목과 그 아래 AI 안내. ③의 미답 질문 버튼은 제목 글자만 쓰고 안내·링크는 넣지 않는다.
  const title_of = (question: Question) => wording_view(question, product, wording_state);
  const answered = questions.length - unanswered.length;
  // 증숙 여부: 제품 관리 확인값이 있으면 그 값(가공 상태 후보에만 사용)
  const steam = steam_answer(product, answers);
  const code = classification(product, steam, country.code);
  const animal = animal_finding(product, answers);
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
  const comp = country.code === "fr" ? fr_comp_finding(product, answers, texts) : null;
  const official = classification_sources[country.code];
  const href = workspace_href(`/products/${encodeURIComponent(product.code)}`, country);
  // HS 미등록과 ‘코드가 있지만 확인 필요’를 구분한다. 어느 쪽이든 아래 제품 특성 질문은 바로 답할 수 있다.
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
    : "HS 확인과 별개로 아래 ‘제품 특성’ 질문은 지금 답할 수 있어요. 기본 서류와 원료 검토를 먼저 진행해요.";
  const finding = { country, product, code, animal, sfa, comp };

  function restart() {
    set_input(empty_input);
    set_filter(null);
    reload_detail();
    show_start();
  }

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
        <div className={styles.actions}><Link href={href}>제품 관리 열기</Link></div>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </div>
    </section>

    <section id={sections.traits.id} className={styles.review_section} aria-labelledby={`${sections.traits.id}_title`}>
      <SectionHead section={sections.traits}>
        {questions.length > 0 && <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed}>답변 {answered}/{questions.length}</span>}
      </SectionHead>
      {questions.length ? <ol className={styles.question_list}>
        {questions.map((question, order) => {
          const answer = answers[question.id];
          const title_id = `q_${question.id}_title`;
          const view = title_of(question);
          return <li key={question.id} id={`q_${question.id}`} className={`${styles.card} ${styles.question_block}`} data-answered={!!answer}>
            <div className={styles.columns}>
              <div>
                <p className={styles.kicker}>질문 {order + 1}/{questions.length} · {question.label}{!answer && <span className={styles.unanswered_tag}>미답</span>}</p>
                <h3 id={title_id} className={styles.card_title} data-wording={view.source}>{view.title}</h3>
                {view.notice === "ai" && <p className={styles.wording_notice} data-wording-notice="ai">
                  <a href={sfa_meat_fat_source.url} target="_blank" rel="noreferrer">{wording_notice_text.ai_link}</a>{wording_notice_text.ai_rest}
                </p>}
                {view.notice === "failed" && <p className={styles.wording_notice} data-wording-notice="failed">{wording_notice_text.failed}</p>}
                <p className={styles.note}>{question.help}</p>
                <fieldset className={styles.question} aria-labelledby={`${title_id} q_${question.id}_legend`}>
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
              <QuestionAside question={question} answer={answer} steam={steam} {...finding} />
            </div>
          </li>;
        })}
      </ol> : <div className={styles.card}>
        <h3 className={styles.card_title}>{product.parts.length ? "제품의 확인값을 반영했어요" : "등록된 구성품이 없습니다"}</h3>
        <p className={styles.note}>{product.parts.length ? "제품 관리에서 확인한 값으로 충분해 추가 질문 없이 아래 체크리스트를 볼 수 있어요."
          : "구성품 정보가 필요한 항목은 판정 대기로 두고 기본 서류를 확인할 수 있어요."}</p>
      </div>}
    </section>

    <section id={sections.result.id} className={styles.review_section} aria-labelledby={`${sections.result.id}_title`}>
      <SectionHead section={sections.result}>
        <span className={unanswered.length ? styles.badge_pending : styles.badge_confirmed}>{unanswered.length ? `답변 ${unanswered.length}개 남음 · 체크리스트 표시 중` : "체크리스트 표시 중"}</span>
      </SectionHead>
      {/* 미답 질문이 있어도 체크리스트를 그린다. 답에 의존하는 행만 판정 대기와 답이 필요한 질문으로 남고, 기본 서류는 바로 확인할 수 있다. */}
      {unanswered.length > 0 && <div className={styles.card} data-checklist="partial" role="status">
        <h3 className={styles.card_title}>아직 답하지 않은 질문 {unanswered.length}개 · 아래 체크리스트는 지금 답으로 판단한 결과예요</h3>
        <p className={styles.note}>답에 의존하는 항목은 ‘판정 대기’로 두고, 답하면 그 항목이 갱신돼요. 바로 확인할 수 없으면 ‘확인할게요’나 ‘모름’을 골라도 돼요.</p>
        <ul className={styles.pending_list}>{unanswered.map((question) => <li key={question.id}>
          <button type="button" onClick={() => move_to(`q_${question.id}`)}>
            <small>{question.label}</small><span>{title_of(question).title}</span>
          </button>
        </li>)}</ul>
      </div>}
      <ChecklistResult key={country.code} country={country} product={product} answers={answers} texts={texts}
        filter={filter?.country === country.code ? filter.value : "전체"} set_filter={(value) => set_filter({ country: country.code, value })}
        edit={questions.length ? () => move_to(sections.traits.id) : undefined} restart={restart}
        go_question={move_to} question_title={(question) => title_of(question).title}>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </ChecklistResult>
    </section>
  </>;
}
