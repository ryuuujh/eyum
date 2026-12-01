"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { SharedField } from "@/features/products/share";
import { workspace_href, type Country } from "@/lib/workspace_navigation";
import { classification_sources } from "./checklist";
import { ChecklistResult, DemoTag } from "./checklist_result";
import { hs6_state_label } from "./hs6";
import { Hs6Status } from "./hs6_status";
import {
  animal_finding, classification, field_note, read_product, steam_answer, steam_label, steam_question_needed,
  type Answer, type Answers, type ReviewProduct,
} from "./screening";
import {
  is_sfa_question, meat_fat_question_id, review_questions, small_amount_question_id, sfa_meat_fat_finding, sfa_meat_fat_source, sfa_why,
} from "./sfa_meat_fat";
import { OfficialTag } from "./checklist_result";
import {
  eu_composite_qna, eu_composite_source, eu_composite_table, eu_composite_unverified, fr_comp_finding, fr_question_kind, fr_why, is_fr_question,
} from "./eu_composite";

function fr_why_for(id: string) {
  const kind = fr_question_kind(id);
  return kind === "eu_entry" ? fr_why.entry : fr_why[kind as keyof typeof fr_why] ?? fr_why.processed;
}
import { SgHsCandidates } from "./sg_hs_candidates";
import { useProductDetail } from "./use_product_detail";
import { apply_choice, apply_text, empty_input, type ReviewInput } from "./review_input";
import styles from "./regulations.module.css";

// 규제 탭 3단계 검토 화면. 미팅 데모의 ‘HS 코드 → 제품 특성 → 체크리스트’ 순서를 따른다.
type Stage = "hs" | "traits" | "result";
const stages: { id: Stage; title: string; detail: string }[] = [
  { id: "hs", title: "HS 코드", detail: "1차 스크리닝" },
  { id: "traits", title: "제품 특성", detail: "2차 스크리닝" },
  { id: "result", title: "체크리스트", detail: "서류·절차" },
];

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

export function RegulationReview({ country, product_code, restart }: {
  country: Country; product_code: string; restart: () => void;
}) {
  const { detail, retry } = useProductDetail(product_code);
  if (!detail) return <p role="status" className={styles.message}>제품 정보를 불러오는 중입니다.</p>;
  if (detail.status === "failed") {
    return <div role="alert" className={styles.message}>
      <h3>제품 정보를 불러오지 못했습니다</h3>
      <div className={styles.actions}><button type="button" onClick={retry}>다시 시도</button></div>
    </div>;
  }
  return <ReviewStages country={country} product={read_product(detail.product)} restart={restart} />;
}

function ReviewStages({ country, product, restart }: { country: Country; product: ReviewProduct; restart: () => void }) {
  const [stage, set_stage] = useState<Stage>("hs");
  const [index, set_index] = useState(0);
  // 선택 답과 글자 입력(CN 코드·근거·최저온도). 변경은 review_input.ts의 함수로만 한다.
  const [input, set_input] = useState<ReviewInput>(empty_input);
  const { answers, texts } = input;
  const stage_ref = useRef<HTMLDivElement>(null);
  const last_position = useRef("hs/0");
  // 국가별 질문. 싱가포르는 동물성 원료가 있는 구성품에 SFA 육류·동물성 유지 질문을 더한다.
  const questions = review_questions(product, country.code, answers);
  // 국가를 바꿔 질문 수가 줄면 마지막 질문에 머문다.
  const index_now = Math.min(index, Math.max(questions.length - 1, 0));
  const question = questions[index_now];
  const answer = question && answers[question.id];
  // 증숙 여부: 제품 관리 확인값이 있으면 그 값(가공 상태 후보에만 사용)
  const steam = steam_answer(product, answers);
  const code = classification(product, steam);
  const animal = animal_finding(product, answers);
  const sfa = country.code === "sg" ? sfa_meat_fat_finding(product, answers) : null;
  const comp = country.code === "fr" ? fr_comp_finding(product, answers, texts) : null;
  const official = classification_sources[country.code];
  const href = workspace_href(`/products/${encodeURIComponent(product.code)}`, country);
  const hs_title = product.hs6 ? "제품에 저장된 HS 코드로 1차 검토했어요"
    : product.hs.kind === "registered" ? "HS 코드가 확인되지 않아 품목코드 조회를 보류했어요"
    : "HS 미등록으로 품목코드 조회를 보류했어요";

  useEffect(() => {
    const position = `${stage}/${index}`;
    if (last_position.current !== position) stage_ref.current?.focus();
    last_position.current = position;
  }, [stage, index]);

  function go(next: Stage) {
    set_index(0);
    set_stage(next);
  }

  return <>
    <nav aria-label="규제 검토 단계"><ol className={styles.steps}>
      {stages.map((step, order) => <li key={step.id}>
        <button type="button" aria-current={stage === step.id ? "step" : undefined} onClick={() => go(step.id)}>
          <b aria-hidden="true">{order + 1}</b>
          <span><strong>{step.title}</strong><small>{step.detail}</small></span>
        </button>
      </li>)}
    </ol></nav>
    <div ref={stage_ref} tabIndex={-1} className={styles.stage} role="region"
      aria-label={stages.find((item) => item.id === stage)?.title}>
      {stage === "hs" && <section className={styles.card}>
        <div className={styles.columns}>
          <div>
            <p className={styles.kicker}>1차 스크리닝 결과</p>
            <h2>{hs_title}</h2>
            <p className={styles.note}>{product.hs6 ? `${product.name} · 한국 → ${country.name}`
              : `${product.name}에 확인된 HS 6자리가 없어요. 기본 서류와 원료 검토는 먼저 진행할 수 있어요.`}</p>
            <Hs6Status hs6={product.hs} />
          </div>
          <aside className={styles.aside}>
            {country.code === "sg" && <SgHsCandidates hs6={product.hs6} />}
            {product.process_example ? <>
              <h3>{country.name} · 가공 상태별 후보 <DemoTag /></h3>
              <Candidates reply={steam} />
              {product.steam_part && product.steam_part.steamed.kind !== "absent" && <p data-steam-record>제품 관리 · 조랭이떡 공장 증숙 여부 · {steam_label(product.steam_part.steamed)}</p>}
              <p>{code.title}</p>
              <p>{code.reason}</p>
            </> : product.hs6 ? (country.code === "sg" ? null : <>
              <h3>현지 품목 분류 확인 필요</h3>
              <p>HS {product.hs6}에 대응하는 {country.name} 세부 분류는 현지 자료로 확인하세요.</p>
            </>) : <>
              <h3>먼저 확인할 자료</h3>
              <p>제품 관리에서 HS 6자리를 확인·저장하면 현지 품목 검토를 시작해요. {country.code === "sg"
                ? "싱가포르는 HS 8자리와 관할기관(CA)을 확인합니다." : "프랑스는 EU CN 8자리와 TARIC 10자리를 확인합니다."}</p>
            </>}
            <a href={official.url} target="_blank" rel="noreferrer">{official.name} ↗</a>
          </aside>
        </div>
        <div className={styles.actions}><Link href={href}>제품 관리 열기</Link>
          <button type="button" className={styles.primary} onClick={() => go("traits")}>2차 제품 특성 확인</button></div>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </section>}
      {stage === "traits" && <section className={styles.card}>
        {question ? <div className={styles.columns}>
          <div>
            <p className={styles.kicker}>제품 특성 질문 {index_now + 1}/{questions.length} · {question.label}</p>
            <h2 id="review_question">{question.title}</h2><p className={styles.note}>{question.help}</p>
            <fieldset className={styles.question} aria-labelledby="review_question review_answer_legend">
              <legend id="review_answer_legend">답변 선택</legend>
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
              <input type="text" name={item.id} value={texts[item.id] ?? ""} placeholder={item.placeholder}
                onChange={(event) => { const value = event.currentTarget.value; set_input((old) => apply_text(old, item.id, value)); }} />
              {item.help && <small>{item.help}</small>}
            </label>)}
          </div>
          <aside className={styles.aside} aria-label="답변에 따른 검토 결과" aria-live="polite" aria-atomic="true">
            {question.id === "steam" ? <>
              <h3>{country.name} · 가공 상태별 후보 <DemoTag /></h3>
              <Candidates reply={answer} /><p>{code.title}</p>
            </> : is_sfa_question(question.id) && sfa ? <>
              <h3>왜 이걸 묻나요? <OfficialTag /></h3>
              <p>{sfa_why}</p>
              <p className={styles.sfa_now}>현재 판정 · <strong>{sfa.status}</strong> · {sfa.title}</p>
              <a href={sfa_meat_fat_source.url} target="_blank" rel="noreferrer">{sfa_meat_fat_source.name} ↗</a>
              <p className={styles.note}><small>FAQ ‘common mistakes … when classifying their products’ · 페이지 갱신 {sfa_meat_fat_source.page_updated_on} · 확인일 <time dateTime={sfa_meat_fat_source.checked_on}>{sfa_meat_fat_source.checked_on}</time></small></p>
            </> : is_fr_question(question.id) && comp ? <>
              <h3>왜 이걸 묻나요? <OfficialTag label="EU 공식 규칙" /></h3>
              <p>{fr_why_for(question.id)}</p>
              <p className={styles.sfa_now}>현재 판정 · <strong>{comp.status}</strong> · {comp.title}</p>
              <span className={styles.source_links}>
                <a href={eu_composite_source.url} target="_blank" rel="noreferrer">{eu_composite_source.name} ↗</a>
                <a href={eu_composite_table.url} target="_blank" rel="noreferrer">{eu_composite_table.name} ↗</a>
                <a href={eu_composite_qna.url} target="_blank" rel="noreferrer">{eu_composite_qna.name} ↗</a>
              </span>
              <p className={styles.note}><small>확인일 <time dateTime={eu_composite_source.checked_on}>{eu_composite_source.checked_on}</time> · 원문 미대조: {eu_composite_unverified.map((item) => item.name).join(", ")}</small></p>
            </> : <>
              <h3>동물성 원료 관련 서류 <DemoTag /></h3>
              {answer ? <><strong>{animal.status}</strong><p>{animal.reason}</p></>
                : <p>여기서 선택한 답은 동물성 원료 관련 서류에 반영돼요.</p>}
              <p>{product.hs6 ? "현지 세부 후보는 별도 확인이 필요해요." : "품목 후보는 HS 미등록으로 조회 대기예요."}</p>
              {sfa && <p>싱가포르에서는 ‘있어요’라고 답하면 육류·동물성 유지인지 이어서 물어요. SFA 평가 대상인지 가르는 정보예요.</p>}
              {comp && <>
                <p>프랑스에서는 ‘있어요’라고 답하면 가공 동물성 제품인지 이어서 물어요. EU 복합식품 공식 증명서(COMP) 필요 여부를 가르는 정보예요.</p>
                <a href={eu_composite_source.url} target="_blank" rel="noreferrer">{eu_composite_source.name} ↗</a>
              </>}
            </>}
          </aside>
        </div> : <>
          <p className={styles.kicker}>2차 스크리닝</p>
          <h2>{product.parts.length ? "제품의 확인값을 반영했어요" : "등록된 구성품이 없습니다"}</h2>
          <p className={styles.note}>{product.parts.length ? "제품 관리에서 확인한 값으로 충분해 추가 질문 없이 체크리스트를 볼 수 있어요."
            : "구성품 정보가 필요한 항목은 판정 대기로 두고 기본 서류를 확인할 수 있어요."}</p>
        </>}
        <div className={styles.actions}>
          <button type="button" onClick={() => index_now > 0 ? set_index(index_now - 1) : go("hs")}>이전</button>
          <button type="button" className={styles.primary} disabled={!!question && !answer}
            onClick={() => index_now + 1 < questions.length ? set_index(index_now + 1) : go("result")}>
            {index_now + 1 < questions.length ? "다음 질문" : "체크리스트 보기"}
          </button>
        </div>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </section>}
      {stage === "result" && <ChecklistResult key={country.code} country={country} product={product} answers={answers} texts={texts}
        edit={() => go("traits")} restart={restart}>
        <ProductFacts product={product} answers={answers} href={href} country={country} />
      </ChecklistResult>}
    </div>
  </>;
}
