// 싱가포르 SFA 공식 규칙 1건: 소량의 육류 또는 동물성 유지가 들어간 식품은 SFA의 평가·승인을 받는다.
// 근거: SFA ‘Classification of General Food & Food Products’ FAQ
//   “What are some common mistakes made by importers, exporters or transhippers when classifying their products?”
//   페이지 표시 Last Updated 12 Oct 2026, 확인일 2026-12-01.
// 원문에는 ‘소량’의 수치 기준이 없다. 이 코드도 수치 기준을 두지 않고 두 가지를 나눠 묻는다.
//   1) 구성품별: 육류·동물성 유지가 들어가는가
//   2) 완제품 전체: 1)이 하나 이상 확인되면, 이 완제품이 FAQ의 소량 함유 사례(예: 닭기름이 든 즉석면)에 해당하는가
//   2)가 확인될 때만 평가 자료 준비를 필수로 표시한다.
// 우유·달걀처럼 육류·동물성 유지가 아닌 동물성 원료는 이 규칙의 대상이 아니다. 기존 동물성 원료 항목은 따로 판정한다.
// 2026-12-05: 규칙 데이터(sg_rules.ts, 규칙 ID sg_meat_fat_small_amount 판본 2)의 사실·서류·출처를 쓴다. 판정 조건은 바꾸지 않았다.
// 싱가포르 질문 목록에는 두 번째 규칙(가공란, sg_processed_egg.ts)의 사실도 함께 들어간다(review_questions).
import type { Country } from "@/lib/workspace_navigation";
import { fr_dependents, fr_review_questions } from "./eu_composite";
import {
  conflict_follow_up, conflict_note, field_note, part_label, product_questions, type Answer, type Answers, type Applicability, type FollowUp, type Question, type ReviewProduct,
} from "./screening";
import { build_fact_sheet, fact_question_id, is_askable, product_fact, product_target, target_of } from "./sg_rule_engine";
import { bundled_sg_reference, sg_reference_for, sg_facts, sg_heating_purpose, sg_rule, sg_sources, type RuleFact } from "./sg_rules";
import { ready_targets } from "./part_identity";

const faq = sg_sources.sfa_classification_faq;
export const sfa_meat_fat_source = { name: faq.title, url: faq.url, checked_on: faq.checked_on, page_updated_on: faq.page_updated_on!, section: faq.section };
export const sfa_feedback_form = "https://csp.sfa.gov.sg/feedback";

type Part = ReviewProduct["parts"][number];
const part_no = (part: Part) => part.question_id.replace(/^animal_/, "");
export function meat_fat_question_id(part: Part) { return `sg_meat_fat_${part_no(part)}`; }
// 완제품 전체에 대해 한 번만 묻는 소량 함유 사례 질문
export const small_amount_question_id = "sg_small_amount";
export function is_sfa_question(id: string) { return id.startsWith("sg_meat_fat_") || id === small_amount_question_id; }

// 구성품의 동물성 원료 여부: 제품 관리의 확인값(동물성 원료 칸, 없으면 원재료의 알류 표시)을 먼저 쓰고, 없을 때만 이번 검토 답변을 쓴다.
export function animal_answer(part: Part, answers: Answers): Answer | undefined {
  return product_fact(part, "animal_ingredient") ?? answers[part.question_id];
}
// 육류·유지 포함이 확인된 구성품 (동물성 원료 ‘있음’이고 육류·유지 ‘들어가요’)
export function meat_fat_parts(product: ReviewProduct, answers: Answers) {
  return product.parts.filter((part) => animal_answer(part, answers) === "yes" && answers[meat_fat_question_id(part)] === "yes");
}

// 싱가포르 규칙 질문 ID → (사실, 구성품 번호). 구성품 사실은 `${kind}_${번호}`, 완제품 사실은 kind 그대로(규칙 데이터의 question_kind).
// 접두사가 겹치므로(sg_egg_ ⊂ sg_egg_item_) 긴 접두사부터 본다.
const component_kinds = Object.values(sg_facts).filter((fact) => fact.scope === "component")
  .sort((a, b) => b.question_kind.length - a.question_kind.length);
function parse_sg_id(id: string): { fact: RuleFact; suffix: string | null } | null {
  for (const fact of Object.values(sg_facts)) if (fact.scope === "product" && id === fact.question_kind) return { fact, suffix: null };
  for (const fact of component_kinds) {
    const prefix = `${fact.question_kind}_`;
    if (id.startsWith(prefix) && id.length > prefix.length) return { fact, suffix: id.slice(prefix.length) };
  }
  return null;
}
// 이 사실에 (직접·간접으로) 기대는 사실들
function dependents_of(fact_id: string): RuleFact[] {
  const found: RuleFact[] = [];
  const walk = (id: string) => {
    for (const fact of Object.values(sg_facts)) {
      if (fact.requires?.fact === id && !found.includes(fact)) { found.push(fact); walk(fact.id); }
    }
  };
  walk(fact_id);
  return found;
}
// 싱가포르 규칙의 의존 답: 바뀐 답에 기대는 같은 구성품의 사실과 완제품 사실. 예: animal_n → sg_meat_fat_n·sg_egg_n·sg_egg_item_n·sg_egg_preserved_n·sg_small_amount
export function sg_dependents(id: string): string[] {
  const parsed = parse_sg_id(id);
  if (!parsed) return [];
  return dependents_of(parsed.fact.id).flatMap((fact) => fact.scope === "product" ? [fact.question_kind]
    : parsed.suffix !== null ? [`${fact.question_kind}_${parsed.suffix}`] : []);
}

// 답변 변경. 화면의 모든 답 선택은 이 함수를 거친다.
// 답이 실제로 바뀌면 그 답에 의존하는 답을 비운다. 국가 전환은 답을 바꾸지 않으므로 기존 답이 그대로 남는다.
//   - 싱가포르: 규칙 데이터의 선행 조건(requires)으로 정한다(sg_dependents).
//     구성품의 동물성 원료 유무 → 그 구성품의 육류·유지·달걀 답과 완제품 소량 답, 육류·유지 → 완제품 소량 답, 달걀 유무 → 달걀 형태·염장 답 …
//   - 프랑스: eu_composite.ts의 fr_dependents
// 다른 구성품의 답은 건드리지 않는다.
export function apply_answer(answers: Answers, id: string, value: Answer): Answers {
  if (answers[id] === value) return answers;
  const next: Answers = { ...answers, [id]: value };
  for (const key of fr_dependents(id, answers)) delete next[key];
  for (const key of sg_dependents(id)) delete next[key];
  return next;
}


// 싱가포르 전용 질문 ①(구성품별): 동물성 원료가 ‘있음’으로 확인되거나 그렇게 답한 구성품만 묻는다.
export function sfa_meat_fat_question(part: Part, answers: Answers, reference = bundled_sg_reference): Question | null {
  if (animal_answer(part, answers) !== "yes") return null;
  const known = part.animal === "yes" ? `제품 관리에서 ‘동물성 원료 있음’(${field_note(part.animal_field)})으로 확인된 구성품이에요. `
    : !part.animal && part.egg === "yes" ? "제품 관리의 원재료(확인됨)에 알류 표시가 있어 동물성 원료가 있는 구성품이에요. " : "";
  return {
    id: meat_fat_question_id(part), ...part_label(part.label, "동물성 원료 종류 · 싱가포르 SFA"),
    // 제목·도움말은 규칙 데이터의 검토된 기본 질문 그대로(AI가 이 사실을 골라도 문장은 이것이다, sg_rules.ts wording reviewed)
    title: reference.facts.meat_or_animal_fat.default_question.replace("{대상}", part.label),
    help: `${known}원료 명세서나 원재료 표시에서 확인하세요. ${reference.facts.meat_or_animal_fat.help}`,
    options: reference.facts.meat_or_animal_fat.options,
  };
}

// 질문 ①의 선택지(규칙 데이터 meat_or_animal_fat). 답 값과 판정은 이 값을 쓴다.
export const meat_fat_options: Question["options"] = sg_facts.meat_or_animal_fat.options;

// 싱가포르 전용 질문 ②(완제품 전체, 한 번): 육류·유지 포함이 하나 이상 확인되면 묻는다.
export function sfa_small_amount_question(product: ReviewProduct, answers: Answers): Question | null {
  const parts = meat_fat_parts(product, answers);
  if (!parts.length) return null;
  const fact = sg_reference_for(product).facts.small_amount_case;
  return {
    id: small_amount_question_id, label: `${fact.label} · 싱가포르 SFA`,
    title: fact.default_question.replace("{제품}", product.name),
    help: `육류·유지가 들어간 구성품은 ${parts.map(part => part.display_name).join(", ")}이에요. ${fact.help}`,
    options: fact.options,
  };
}

// 가공란 규칙 등 데이터로 만드는 구성품 질문(제목·도움말·선택지는 규칙 데이터의 기본값)
function data_question(product: ReviewProduct, fact: RuleFact, part: Part | null): Question {
  const name = part ? part.label : product.name;
  const heating = fact.id === sg_heating_purpose;
  const label = `${fact.label} · ${heating ? "싱가포르 식품규정" : "싱가포르 SFA"}`;
  const animal_free = heating && product.parts.length > 0
    && product.parts.every((item) => product_fact(item, "animal_ingredient") === "no");
  return {
    id: part ? fact_question_id(product, fact.id, target_of(product.parts.indexOf(part)))! : fact.question_kind,
    ...(part ? part_label(part.label, label, " · ") : { label }),
    title: fact.default_question.replace("{대상}", name).replace("{제품}", product.name),
    help: animal_free ? `제품 관리에서 모든 구성품의 동물성 원료가 ‘없음’으로 확인됐습니다. ${fact.help}` : fact.help,
    options: fact.options,
  };
}

// 국가별 제품 특성 질문. 공통 질문(가공 상태, 구성품별 동물성 원료)은 그대로 두고,
// 싱가포르에서는 규칙 데이터의 사실 순서대로 구성품마다 이어지는 질문을, 마지막에 완제품 질문을 붙인다(sg_rules.ts sg_fact_order).
//   - 지금 물을 수 있는 사실(선행 조건 충족, sg_rule_engine.ts is_askable)만 넣는다. 답한 질문도 목록에 남는다(이전/다음으로 다시 볼 수 있음).
//   - 제품 관리 확인값으로 아는 사실(동물성 원료 칸, 원재료의 알류 표시)은 묻지 않는다.
//   - 어떤 미답 질문을 먼저 물을지는 화면이 AI 선택(다음 질문)으로 정한다. 이 목록의 순서는 기본 질문 순서이고, AI가 실패하면 이 순서를 쓴다.
// 다른 나라로 바꾸면 이 질문만 빠지고 공통 질문의 답은 그대로 남는다.
export function review_questions(product: ReviewProduct, country_code: Country["code"], answers: Answers): Question[] {
  const base = product_questions(product);
  if (country_code === "fr") return fr_review_questions(product, base, answers);
  if (country_code !== "sg") return base;
  const by_id = new Map(base.map((question) => [question.id, question]));
  const part_ids = new Set(product.parts.map((part) => part.question_id));
  const questions = base.filter((question) => !part_ids.has(question.id));
  const sheet = build_fact_sheet(product, answers);
  const reference = sg_reference_for(product);
  const order = [...new Set(reference.rules.flatMap(rule => rule.facts))].map(id => reference.facts[id]);
  product.parts.forEach((part, index) => {
    const target = target_of(index);
    for (const fact of order) {
      if (fact.scope !== "component") continue;
      if (fact.id === "animal_ingredient") {
        // 공통 동물성 원료 질문(프랑스와 같은 답). 원재료의 알류 표시로 ‘있음’을 아는 구성품은 싱가포르에서 묻지 않는다.
        const question = product_fact(part, fact.id) ? undefined : by_id.get(part.question_id);
        if (question) questions.push(question);
        continue;
      }
      if (product_fact(part, fact.id) || !is_askable(sheet, fact.id, target)) continue;
      questions.push(fact.id === "meat_or_animal_fat" ? sfa_meat_fat_question(part, answers, reference)! : data_question(product, fact, part));
    }
  });
  for (const fact of order) {
    if (fact.scope !== "product" || !is_askable(sheet, fact.id, product_target)) continue;
    questions.push(fact.id === "small_amount_case" ? sfa_small_amount_question(product, answers)! : data_question(product, fact, null));
  }
  return questions;
}

// reference는 참고값일 뿐 제출용 자료가 확인됐다는 뜻이 아니다. 모든 자료는 ‘준비 필요’로 표시한다.
// kind: submit = 제출·동봉 서류, prep = 준비 업무(시설 승인 확인·표시 준수 등). 없으면 예전 형식(준비할 자료 한 목록).
// targets: 이 서류가 다루는 구성품(part_identity.ts ready_targets: 구성품 참조 + 검토 근거, 순번·표시명은 쓰지 않음). 있으면 ③ ‘준비 완료’ 체크는 이 대상 묶음에 대한 기록이다(ready_checks.ts).
export type SfaDocument = { id?: string; kind?: "submit" | "prep"; name: string; owner: string; timing?: string; reference?: string; targets?: string[] };
export type SfaMeatFatFinding = {
  status: Applicability; title: string; reason: string; follow_ups: FollowUp[];
  present: string[]; documents: SfaDocument[];
};

// 준비 자료 5종: 규칙 데이터(sg_meat_fat_small_amount)의 서류명·준비 주체 그대로. 원료 원산지에는 육류·유지가 든 구성품 이름을 붙인다.
// 원료 원산지는 육류·유지가 든 구성품마다 다른 자료라 그 구성품들을 대상(targets)으로 둔다. 나머지 4종은 완제품·수입자 단위다.
function documents(product: ReviewProduct, present: string[], targets: string[]): SfaDocument[] {
  // product.finished_country는 완제품 제조국이다. SFA 제출용 완제품 원산지와 같다고 보지 않고 참고값으로만 붙인다.
  const made_in = product.made_in?.status === "confirmed" && product.made_in.usable && product.made_in.value
    ? `제조국 참고값 · ${product.made_in.value} (제출용 원산지는 별도 확인)` : undefined;
  return sg_rule("sg_meat_fat_small_amount", sg_reference_for(product))!.documents.map((doc) => ({
    id: doc.id, name: doc.id === "meat_fat_origin_raw" ? `${doc.name.replace(/의 원산지$/, "")}의 원산지 (${present.join(", ")})` : doc.name,
    owner: doc.owner, timing: doc.timing, reference: doc.id === "meat_fat_origin_final" ? made_in : undefined,
    ...(doc.id === "meat_fat_origin_raw" ? { targets } : {}),
  }));
}

export function sfa_meat_fat_finding(product: ReviewProduct, answers: Answers): SfaMeatFatFinding {
  if (!product.parts.length) {
    return { present: [], documents: [], status: "판정 대기", title: "구성품 정보 필요",
      reason: "등록된 구성품이 없어 육류·동물성 유지 포함 여부를 판단할 수 없습니다.",
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에 구성품을 등록해 육류·동물성 유지 포함 여부를 확인할 수 있게 하세요." }] };
  }
  const present_parts = meat_fat_parts(product, answers);
  const present = present_parts.map((part) => part.display_name);
  const animal_unknown: string[] = []; // 동물성 원료 유무 미확인
  const kind_unknown: string[] = [];   // 동물성 원료는 있지만 육류·유지인지 미확인
  const conflict: Part[] = [];         // 제품 관리 확인값끼리 충돌(동물성 원료 없음 + 확인된 원재료의 알류)
  for (const part of product.parts) {
    if (part.animal_egg_conflict) { conflict.push(part); continue; }
    const animal = animal_answer(part, answers);
    if (animal === "no") continue;
    if (animal !== "yes") animal_unknown.push(part.display_name);
    else if (!["yes", "no"].includes(answers[meat_fat_question_id(part)] ?? "")) kind_unknown.push(part.display_name);
  }

  // 아직 확인할 구성품. 완제품 판정이 나와도 함께 남긴다.
  const reasons: string[] = conflict.map(conflict_note);
  const pending: FollowUp[] = conflict.length ? [conflict_follow_up(conflict)] : [];
  if (animal_unknown.length) {
    reasons.push(`${animal_unknown.join(", ")}은(는) 동물성 원료 유무가 확인되지 않았습니다.`);
    pending.push({ owner: "원료 공급처", action: `${animal_unknown.join(", ")}에 동물성 원료가 있다면 육류·동물성 유지(예: 닭기름)인지도 함께 확인하세요.` });
  }
  if (kind_unknown.length) {
    reasons.push(`${kind_unknown.join(", ")}은(는) 동물성 원료가 있지만 육류·동물성 유지인지 확인되지 않았습니다.`);
    pending.push({ owner: "원료 공급처", action: `${kind_unknown.join(", ")}의 동물성 원료가 육류·동물성 유지인지 원료 명세서로 확인하세요.` });
  }
  const later = reasons.length ? ` ${reasons.join(" ")}` : "";

  if (!present.length) {
    if (pending.length) {
      return { present, documents: [], status: "판정 대기", title: conflict.length ? "제품 정보 불일치 · 판정 대기" : "육류·동물성 유지 포함 여부 확인 필요",
        reason: `${reasons.join(" ")} 확인되면 이 SFA 평가 규칙의 적용 여부가 정해집니다.`, follow_ups: pending };
    }
    return { present, documents: [], status: "해당 없음", title: "육류·동물성 유지 없음",
      reason: "모든 구성품에서 육류·동물성 유지가 없음을 확인해 이 SFA 평가 규칙은 적용되지 않습니다. 다른 서류와 검사 요건은 각각의 기준으로 판단합니다.",
      follow_ups: [] };
  }

  const names = present.join(", ");
  const scope = answers[small_amount_question_id];
  if (scope === "yes") {
    return {
      status: "필수", title: "SFA 평가·승인용 자료 준비", present, documents: documents(product, present, ready_targets(product, present_parts)),
      reason: `${names}에 육류·동물성 유지가 들어가고, 완제품이 SFA FAQ의 소량 함유 사례에 해당한다고 확인했습니다. SFA는 이런 제품이 SFA의 평가·승인을 받아야 한다고 안내합니다. 아래 자료를 근거 서류와 함께 SFA Online Feedback Form으로 제출합니다. 자료 준비는 승인이 아닙니다. 승인 여부는 SFA 회신으로만 확인합니다.${later ? `${later} 확인 결과에 따라 자료 범위가 늘어날 수 있습니다.` : ""}`,
      follow_ups: [
        // 준비 자료는 5종(documents)이고, 담당자별로 나눠 지시한다: 수출자·제조사 4종 + 현지 수입자 UEN·SFA 면허번호와 제출.
        // 자료 준비와 실제 승인 여부(체크리스트 행의 approval)는 계속 따로 표시한다.
        { owner: "수출자·제조사", action: `완제품 원산지, ${names} 원료 원산지, 열처리 공정도, 육류·유지 비율 배합 자료 4종을 준비하세요.` },
        { owner: "현지 수입자", action: "수입자 UEN과 SFA 면허번호를 준비하고, 자료 5종(위 4종 + UEN·SFA 면허번호)을 SFA Online Feedback Form으로 제출해 평가를 요청하세요. SFA 승인 회신 전까지 실제 승인 여부는 확인되지 않은 상태예요." },
        ...pending,
      ],
    };
  }
  if (scope === "no") {
    return {
      status: "해당 없음", title: "소량 함유 사례 아님 · 육류 제품 요건 별도 확인", present, documents: [],
      reason: `${names}에 육류·동물성 유지가 들어가지만 완제품이 SFA FAQ의 소량 함유 사례가 아니라고 답해 이 FAQ 항목은 적용하지 않습니다. 육류 제품의 분류와 수입 요건은 이 규칙에서 판단하지 않습니다.${later}`,
      follow_ups: [
        { owner: "현지 수입자", action: `완제품이 소량 함유 사례가 아니라고 답했습니다. 육류 제품(Meat & Meat Products) 분류와 수입 요건을 SFA 안내로 따로 확인하세요.` },
        ...pending,
      ],
    };
  }
  return {
    status: "판정 대기", title: "완제품 소량 함유 사례 여부 확인 필요", present, documents: [],
    reason: `${names}에 육류·동물성 유지가 들어가지만 완제품이 SFA FAQ의 소량 함유 사례인지 확인되지 않았습니다.${later} 확인되면 이 SFA 평가 규칙의 적용 여부가 정해집니다.`,
    follow_ups: [
      { owner: "수출자·현지 수입자", action: "완제품 배합표의 육류·유지 비율을 SFA FAQ 예시와 비교하고, 판단이 어려우면 SFA에 소량 함유 사례인지 확인하세요." },
      ...pending,
    ],
  };
}
