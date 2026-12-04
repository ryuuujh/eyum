// 싱가포르 SFA 공식 규칙 1건: 소량의 육류 또는 동물성 유지가 들어간 식품은 SFA의 평가·승인을 받는다.
// 근거: SFA ‘Classification of General Food & Food Products’ FAQ
//   “What are some common mistakes made by importers, exporters or transhippers when classifying their products?”
//   페이지 표시 Last Updated 12 Oct 2026, 확인일 2026-12-01.
// 원문에는 ‘소량’의 수치 기준이 없다. 이 코드도 수치 기준을 두지 않고 두 가지를 나눠 묻는다.
//   1) 구성품별: 육류·동물성 유지가 들어가는가
//   2) 완제품 전체: 1)이 하나 이상 확인되면, 이 완제품이 FAQ의 소량 함유 사례(예: 닭기름이 든 즉석면)에 해당하는가
//   2)가 확인될 때만 평가 자료 준비를 필수로 표시한다.
// 우유·달걀처럼 육류·동물성 유지가 아닌 동물성 원료는 이 규칙의 대상이 아니다. 기존 동물성 원료 항목은 따로 판정한다.
import type { Country } from "@/lib/workspace_navigation";
import { fr_dependents, fr_review_questions } from "./eu_composite";
import {
  field_note, product_questions, type Answer, type Answers, type Applicability, type FollowUp, type Question, type ReviewProduct,
} from "./screening";

export const sfa_meat_fat_source = {
  name: "싱가포르 식품청(SFA) · 일반 식품 분류 FAQ",
  url: "https://www.sfa.gov.sg/food-import-export/general-classification-of-food-food-products/classification-of-general-food-food-products",
  checked_on: "2026-12-01",
  page_updated_on: "2026-10-12",
};
export const sfa_feedback_form = "https://csp.sfa.gov.sg/feedback";

type Part = ReviewProduct["parts"][number];
const part_no = (part: Part) => part.question_id.replace(/^animal_/, "");
export function meat_fat_question_id(part: Part) { return `sg_meat_fat_${part_no(part)}`; }
// 완제품 전체에 대해 한 번만 묻는 소량 함유 사례 질문
export const small_amount_question_id = "sg_small_amount";
export function is_sfa_question(id: string) { return id.startsWith("sg_meat_fat_") || id === small_amount_question_id; }

// 구성품의 동물성 원료 여부: 제품 관리의 확인값을 먼저 쓰고, 없을 때만 이번 검토 답변을 쓴다.
function animal_answer(part: Part, answers: Answers): Answer | undefined {
  return part.animal ?? answers[part.question_id];
}
// 육류·유지 포함이 확인된 구성품 (동물성 원료 ‘있음’이고 육류·유지 ‘들어가요’)
export function meat_fat_parts(product: ReviewProduct, answers: Answers) {
  return product.parts.filter((part) => animal_answer(part, answers) === "yes" && answers[meat_fat_question_id(part)] === "yes");
}

// 답변 변경. 화면의 모든 답 선택은 이 함수를 거친다.
// 답이 실제로 바뀌면 그 답에 의존하는 답을 비운다. 국가 전환은 답을 바꾸지 않으므로 기존 답이 그대로 남는다.
//   - 구성품의 동물성 원료 유무(animal_{n}) → 그 구성품의 육류·유지 답과 완제품 소량 답
//   - 구성품의 육류·유지 유무(sg_meat_fat_{n}) → 완제품 소량 답
// 다른 구성품의 답은 건드리지 않는다.
export function apply_answer(answers: Answers, id: string, value: Answer): Answers {
  if (answers[id] === value) return answers;
  const next: Answers = { ...answers, [id]: value };
  // 프랑스(EU 복합식품) 규칙의 의존 답도 함께 비운다(eu_composite.ts).
  for (const key of fr_dependents(id, answers)) delete next[key];
  const animal = /^animal_([\da-z-]+)$/i.exec(id);
  if (animal) {
    delete next[`sg_meat_fat_${animal[1]}`];
    delete next[small_amount_question_id];
  } else if (id.startsWith("sg_meat_fat_")) {
    delete next[small_amount_question_id];
  }
  return next;
}

export const sfa_why = "SFA는 소량의 육류나 동물성 유지가 들어간 제품(예: 닭기름이 든 즉석면)을 잘못 분류하는 일이 흔하다며, 이런 제품은 SFA의 평가·승인을 받아야 한다고 안내합니다. 원문에는 ‘소량’의 수치 기준이 없어서, 구성품별로 들어가는지 확인한 뒤 완제품이 이 FAQ 사례에 해당하는지 한 번 더 확인합니다. 우유·달걀처럼 육류·유지가 아닌 동물성 원료는 이 규칙의 대상이 아닙니다.";

// 싱가포르 전용 질문 ①(구성품별): 동물성 원료가 ‘있음’으로 확인되거나 그렇게 답한 구성품만 묻는다.
export function sfa_meat_fat_question(part: Part, answers: Answers): Question | null {
  if (animal_answer(part, answers) !== "yes") return null;
  const known = part.animal === "yes" ? `제품 관리에서 ‘동물성 원료 있음’(${field_note(part.animal_field)})으로 확인된 구성품이에요. ` : "";
  return {
    id: meat_fat_question_id(part), label: `${part.label}의 동물성 원료 종류 · 싱가포르 SFA`,
    title: `${part.label}의 동물성 원료에 육류나 동물성 유지가 들어가나요?`,
    help: `${known}원료 명세서나 원재료 표시에서 확인하세요. 닭기름·라드·소기름·고기 분말처럼 육류나 동물성 지방·기름이 있으면 ‘들어가요’, 우유·달걀·꿀처럼 육류·유지가 아닌 원료만 있으면 ‘들어가지 않아요’입니다. 소량 함유 사례인지는 마지막에 완제품 기준으로 한 번 확인해요.`,
    options: meat_fat_options,
  };
}

// 질문 ①의 선택지. AI 문구 요청(sfa_wording.ts)도 같은 문구를 참고용으로 보낸다(값과 판정은 바꾸지 않는다).
export const meat_fat_options: Question["options"] = [
  { value: "yes", label: "육류 또는 동물성 유지가 들어가요" },
  { value: "no", label: "들어가지 않아요 (우유·달걀 등만)" },
  { value: "unknown", label: "공급처에 확인할게요" },
];

// 싱가포르 전용 질문 ②(완제품 전체, 한 번): 육류·유지 포함이 하나 이상 확인되면 묻는다.
export function sfa_small_amount_question(product: ReviewProduct, answers: Answers): Question | null {
  const parts = meat_fat_parts(product, answers);
  if (!parts.length) return null;
  return {
    id: small_amount_question_id, label: "완제품의 SFA 소량 함유 사례 여부 · 싱가포르 SFA",
    title: `이 완제품(${product.name})이 SFA FAQ의 ‘소량 함유’ 사례에 해당하나요?`,
    help: `육류·유지가 들어간 구성품은 ${parts.map((part) => part.display_name).join(", ")}이에요. 완제품 배합표에서 이 원료들이 완제품에서 차지하는 비율을 확인하고, 공식 FAQ의 예시(닭기름이 든 즉석면)와 비교해 답하세요. 원문에는 수치 기준이 없습니다. 판단이 어려우면 ‘아직 판단하지 못했어요’를 고르고 현지 수입자를 통해 SFA에 확인하세요.`,
    options: [
      { value: "yes", label: "소량 함유 사례에 해당해요" },
      { value: "no", label: "해당하지 않아요 (육류·유지가 주원료)" },
      { value: "unknown", label: "아직 판단하지 못했어요" },
    ],
  };
}

// 국가별 제품 특성 질문. 공통 질문(가공 상태, 구성품별 동물성 원료)은 그대로 두고,
// 싱가포르에서만 동물성 원료가 있는 구성품 바로 뒤에 질문 ①을, 마지막에 완제품 질문 ②를 한 번 붙인다.
// 다른 나라로 바꾸면 이 질문만 빠지고 공통 질문의 답은 그대로 남는다.
export function review_questions(product: ReviewProduct, country_code: Country["code"], answers: Answers): Question[] {
  const base = product_questions(product);
  if (country_code === "fr") return fr_review_questions(product, base, answers);
  if (country_code !== "sg") return base;
  const by_id = new Map(base.map((question) => [question.id, question]));
  const part_ids = new Set(product.parts.map((part) => part.question_id));
  const questions = base.filter((question) => !part_ids.has(question.id));
  for (const part of product.parts) {
    for (const question of [by_id.get(part.question_id), sfa_meat_fat_question(part, answers)]) {
      if (question) questions.push(question);
    }
  }
  const small = sfa_small_amount_question(product, answers);
  if (small) questions.push(small);
  return questions;
}

// reference는 참고값일 뿐 제출용 자료가 확인됐다는 뜻이 아니다. 모든 자료는 ‘준비 필요’로 표시한다.
export type SfaDocument = { name: string; owner: string; reference?: string };
export type SfaMeatFatFinding = {
  status: Applicability; title: string; reason: string; follow_ups: FollowUp[];
  present: string[]; documents: SfaDocument[];
};

function documents(product: ReviewProduct, present: string[]): SfaDocument[] {
  // product.finished_country는 완제품 제조국이다. SFA 제출용 완제품 원산지와 같다고 보지 않고 참고값으로만 붙인다.
  const made_in = product.made_in?.status === "confirmed" && product.made_in.usable && product.made_in.value
    ? `제조국 참고값 · ${product.made_in.value} (제출용 원산지는 별도 확인)` : undefined;
  return [
    { name: "완제품 원산지", owner: "수출자", reference: made_in },
    { name: `육류·동물성 유지 원료의 원산지 (${present.join(", ")})`, owner: "원료 공급처·수출자" },
    { name: "열처리 온도와 시간이 담긴 제조 공정도", owner: "제조사" },
    { name: "완제품 내 육류·동물성 유지 비율이 포함된 원료 배합 자료", owner: "제조사" },
    { name: "수입자 UEN과 SFA 면허번호", owner: "현지 수입자" },
  ];
}

export function sfa_meat_fat_finding(product: ReviewProduct, answers: Answers): SfaMeatFatFinding {
  if (!product.parts.length) {
    return { present: [], documents: [], status: "판정 대기", title: "구성품 정보 필요",
      reason: "등록된 구성품이 없어 육류·동물성 유지 포함 여부를 판단할 수 없습니다.",
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에 구성품을 등록해 육류·동물성 유지 포함 여부를 확인할 수 있게 하세요." }] };
  }
  const present = meat_fat_parts(product, answers).map((part) => part.display_name);
  const animal_unknown: string[] = []; // 동물성 원료 유무 미확인
  const kind_unknown: string[] = [];   // 동물성 원료는 있지만 육류·유지인지 미확인
  for (const part of product.parts) {
    const animal = animal_answer(part, answers);
    if (animal === "no") continue;
    if (animal !== "yes") animal_unknown.push(part.display_name);
    else if (!["yes", "no"].includes(answers[meat_fat_question_id(part)] ?? "")) kind_unknown.push(part.display_name);
  }

  // 아직 확인할 구성품. 완제품 판정이 나와도 함께 남긴다.
  const reasons: string[] = [];
  const pending: FollowUp[] = [];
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
      return { present, documents: [], status: "판정 대기", title: "육류·동물성 유지 포함 여부 확인 필요",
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
      status: "필수", title: "SFA 평가·승인용 자료 준비", present, documents: documents(product, present),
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
