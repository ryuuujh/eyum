import type { SharedField, SharedProduct } from "@/features/products/share";
import { read_hs6 } from "./hs6";

// 규제 탭 3단계 화면(HS 코드 → 제품 특성 → 체크리스트)에 쓰는 제품 읽기와 시연용 판단.
// 초안(stash ‘식품 규제 탭 3단계 초안 보관’)에서 가져왔고, HS 판단은 2단계에서 검증한 read_hs6를 사용한다.

// "managed": 프랑스 온도 질문의 ‘상온 보관 가능하지만 품질·기술 목적으로 온도 관리’ 선택지
export type Answer = "yes" | "no" | "unknown" | "managed";
export type Answers = Partial<Record<string, Answer>>;
// 글자 입력(CN 8자리, 대조 근거, 최저온도). 선택 답과 따로 두고 review_input.ts의 변경 함수로만 바꾼다.
export type Texts = Partial<Record<string, string>>;
export type Applicability = "필수" | "판정 대기" | "해당 없음";
export type FollowUp = { owner: string; action: string };

type ProductInput = Pick<SharedProduct, "code" | "name_ko" | "fields"> & {
  components: Pick<SharedProduct["components"][number], "name" | "amount" | "unit" | "quantity">[];
};

export function field_note(field?: SharedField) {
  const wait = field?.wait_reason === "asking_supplier" ? "공급처에 확인 중" : field?.wait_label;
  return [field?.status_label ?? "미확인", wait].filter(Boolean).join(" · ");
}

function confirmed(field?: SharedField) {
  return field?.status === "confirmed" && field.usable;
}

export function read_product(product: ProductInput) {
  const field = (key: string) => product.fields.find((item) => item.key === key);
  const hs = read_hs6(product.fields);

  // 제품 API는 구성품 칸을 이름으로 묶고 components[]와 같은 순서로 준다.
  const occurrences = new Map<string, number>();
  const parts = product.components.map((part, index) => {
    const occurrence = occurrences.get(part.name) ?? 0;
    occurrences.set(part.name, occurrence + 1);
    const component_field = (name: string) => product.fields.filter((item) =>
      item.scope === "component" && item.component === part.name && item.field === name
    )[occurrence];
    const animal_field = component_field("animal_ingredient");
    const value = confirmed(animal_field) ? animal_field.value : null;
    const animal: Answer | undefined = value === "없음" ? "no" : value === "있음" ? "yes" : undefined;
    return {
      name: part.name, amount: part.amount, unit: part.unit, quantity: part.quantity,
      question_id: `animal_${index}`, animal, animal_field, ingredients: component_field("ingredients"),
    };
  });

  return {
    code: product.code, name: product.name_ko, hs, hs6: hs.code, parts,
    storage: field("product.storage_condition"), made_in: field("product.finished_country"),
    // 시연용 가공 상태 후보는 가상 테스트 떡볶이에 확인된 HS 190190이 있을 때만 보여준다.
    process_example: product.code === "demo-tteokbokki" && hs.code === "190190"
      && parts.some((part) => part.name === "조랭이떡"),
  };
}

export type ReviewProduct = ReturnType<typeof read_product>;
type Option = { value: Answer; label: string };
// inputs: 선택 답과 함께 받는 글자 입력. when이 있으면 그 선택지를 골랐을 때만 보인다.
export type QuestionInput = { id: string; label: string; placeholder?: string; help?: string; when?: Answer[] };
export type Question = { id: string; label: string; title: string; help: string; options: Option[]; inputs?: QuestionInput[] };

const ingredient_options: Option[] = [
  { value: "yes", label: "동물성 원료가 있어요" },
  { value: "no", label: "동물성 원료가 없어요" },
  { value: "unknown", label: "공급처에 확인할게요" },
];

export function product_questions(product: ReviewProduct): Question[] {
  const questions: Question[] = [];
  if (product.process_example) {
    questions.push({
      id: "steam", label: "떡의 제조공정", title: "조랭이떡은 공장에서 한 번 찐 떡인가요?",
      help: "증숙은 제조 중 증기로 찌는 공정이에요. 이 답은 시연용 가공 상태 후보에 반영됩니다.",
      options: [
        { value: "yes", label: "증숙했어요" },
        { value: "no", label: "증숙하지 않았어요" },
        { value: "unknown", label: "제조사에 확인할게요" },
      ],
    });
  }
  const settled = product.parts.filter((part) => part.animal === "no").map((part) => part.name);
  for (const part of product.parts) {
    if (part.animal) continue;
    const known = settled.length ? `${settled.join(", ")}은(는) 이미 ‘없음’으로 확인됐어요. ` : "";
    questions.push({
      id: part.question_id, label: `${part.name}의 원재료`, title: `${part.name}에 동물성 원료가 들어가나요?`,
      help: `${known}제품 관리 기록은 ‘${field_note(part.animal_field)}’입니다. 원료 명세서나 공급처 회신에서 확인한 내용을 선택하세요.`,
      options: ingredient_options,
    });
  }
  return questions;
}

export function classification(product: ReviewProduct, steam?: Answer): {
  title: string; reason: string; follow_up?: FollowUp;
} {
  if (!product.hs6) {
    return {
      title: "HS 미등록 · 조회 대기",
      reason: "확인된 HS 6자리가 있어야 현지 품목코드 후보를 조회할 수 있습니다. 기본 선적서류와 원료 검토는 계속할 수 있습니다.",
      follow_up: { owner: "수출 담당자", action: "제품 자료나 과거 신고 이력에서 HS 6자리를 확인하세요." },
    };
  }
  if (!product.process_example) {
    return {
      title: "현지 세부 분류 확인 필요",
      reason: `제품 관리에 등록된 HS ${product.hs6}을 수출국의 공식 품목 설명과 대조하세요.`,
      follow_up: { owner: "수출 담당자·현지 수입자", action: `HS ${product.hs6}에 대응하는 현지 품목코드를 확인하세요.` },
    };
  }
  const kept = steam === "yes" ? "증숙한 떡" : steam === "no" ? "증숙하지 않은 떡" : null;
  return {
    title: kept ? `시연 후보 1개 · ${kept}` : "시연 후보 2개 · 증숙 여부 확인 필요",
    reason: "테스트 떡볶이의 가공 상태를 비교하는 시연 예시입니다. 현지 신고코드는 공식 품목 분류에서 확인하세요.",
    follow_up: kept ? undefined : { owner: "제조사", action: "조랭이떡 제조공정표에서 증숙 단계를 확인하세요." },
  };
}

export function animal_finding(product: ReviewProduct, answers: Answers): {
  status: Applicability; reason: string; follow_ups: FollowUp[];
} {
  if (!product.parts.length) {
    return { status: "판정 대기", reason: "등록된 구성품이 없어 동물성 원료 여부를 판단할 수 없습니다.",
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에서 구성품과 원료 확인 상태를 등록하세요." }] };
  }
  const unknown: ReviewProduct["parts"] = [];
  const present: string[] = [];
  for (const part of product.parts) {
    const answer = part.animal ?? answers[part.question_id];
    if (answer === "yes") present.push(part.name);
    else if (answer !== "no") unknown.push(part);
  }
  if (!present.length && !unknown.length) {
    return { status: "해당 없음", reason: "모든 구성품에서 동물성 원료가 없음을 확인했습니다. 지정 품목 검사 여부는 별도로 검토합니다.", follow_ups: [] };
  }
  const reasons: string[] = [];
  const follow_ups: FollowUp[] = [];
  if (unknown.length) {
    const evidence = unknown.map((part) => `${part.name} (${field_note(part.animal_field)})`).join(", ");
    reasons.push(`동물성 원료 유무를 더 확인해야 하는 구성품은 ${evidence}입니다.`);
    follow_ups.push({ owner: "원료 공급처", action: `${unknown.map((part) => part.name).join(", ")}의 동물성 원료 유무를 확인하세요.` });
  }
  if (present.length) {
    reasons.push(`${present.join(", ")}에 동물성 원료가 있습니다. 필요한 서류는 원료 종류와 가공·보관 조건에 따라 달라집니다.`);
    follow_ups.push({ owner: "공급처·현지 수입자", action: `${present.join(", ")}의 원료 사양과 제조공정 자료로 적용 서류를 확인하세요.` });
  }
  return { status: "판정 대기", reason: reasons.join(" "), follow_ups };
}
