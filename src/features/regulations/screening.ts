import type { SharedField, SharedProduct } from "@/features/products/share";
import type { FrReference } from "./fr_reference";
import type { SgReference } from "./sg_rules";
import { hs_country_notice, hs_missing_notice, read_hs6, type HsNoticeCountry } from "./hs6";

// 규제 탭 3단계 화면(HS 코드 → 제품 특성 → 체크리스트)에 쓰는 제품 읽기와 시연용 판단.
// 초안(stash ‘식품 규제 탭 3단계 초안 보관’)에서 가져왔고, HS 판단은 2단계에서 검증한 read_hs6를 사용한다.

// "managed": 프랑스 온도 질문의 ‘상온 보관 가능하지만 품질·기술 목적으로 온도 관리’ 선택지
export type Answer = "yes" | "no" | "unknown" | "managed";
export type Answers = Partial<Record<string, Answer>>;
// 글자 입력(CN 8자리, 대조 근거, 최저온도). 선택 답과 따로 두고 review_input.ts의 변경 함수로만 바꾼다.
export type Texts = Partial<Record<string, string>>;
export type Applicability = "필수" | "판정 대기" | "해당 없음";
export type FollowUp = { owner: string; action: string };

// 구성품 ID(components[].id, fields[].component_id)는 제품 관리 PR #23의 계약이다. ID가 있으면 구성품 칸을 ID로 찾고,
// 질문 ID(animal_<ID> …)와 규제 검토 초안의 답(review_draft.ts)을 그 ID에 연결한다. ID가 없는 예전 응답은 이름·순서로 찾는다.
// ingredients(원재료 트리)는 검토 초안이 저장 당시와 원재료가 바뀌었는지 비교하는 데만 쓴다(해시로만 저장).
type ProductInput = Pick<SharedProduct, "code" | "name_ko" | "fields"> & {
  updated_at?: string | null;
  components: (Pick<SharedProduct["components"][number], "id" | "name" | "amount" | "unit" | "quantity"> & { ingredients?: unknown })[];
};

export function field_note(field?: SharedField) {
  const wait = field?.wait_reason === "asking_supplier" ? "공급처에 확인 중" : field?.wait_label;
  return [field?.status_label ?? "미확인", wait].filter(Boolean).join(" · ");
}

function confirmed(field?: SharedField) {
  return field?.status === "confirmed" && field.usable;
}

// 제품 관리 ‘공장 증숙 여부’(구성품 칸 steamed). 확인됨 + 예/아니오만 확인값으로 쓴다.
// 해당 없음은 질문을 생략하지만 ‘증숙하지 않음’이나 ‘떡이 아닌 구성품’으로 해석하지 않는다(제품 관리가 비떡에 붙이기도 하고, 사용자가 떡에 직접 지정하기도 한다).
// 같은 이름의 구성품이 여럿이라 응답만으로 값의 주인을 가를 수 없으면(ambiguous) 이름·배열 순서로 붙이지 않는다.
// 확인 필요·미확인·보류·필드 없음은 확인값이 아니며, 기존 흐름이 증숙 여부를 필요로 할 때만 묻는다.
// 이 값은 가공 상태 확인에만 쓴다(HS 8자리 후보 목록·CN 코드·서류 필수 여부를 정하지 않는다).
export type SteamState =
  | { kind: "confirmed"; value: "yes" | "no"; field: SharedField }
  | { kind: "not_applicable"; field: SharedField }
  | { kind: "pending"; field: SharedField }
  | { kind: "ambiguous"; fields: SharedField[]; count: number }
  | { kind: "absent" };

export function read_steamed(field?: SharedField): SteamState {
  if (!field) return { kind: "absent" };
  if (field.status === "not_applicable") return { kind: "not_applicable", field };
  const value = field.value ?? (typeof field.raw === "string" ? field.raw : null);
  if (confirmed(field) && (value === "예" || value === "아니오")) return { kind: "confirmed", value: value === "예" ? "yes" : "no", field };
  return { kind: "pending", field };
}

export function steam_label(state: SteamState) {
  if (state.kind === "confirmed") return `${state.value === "yes" ? "예(증숙함)" : "아니오(증숙하지 않음)"} · 확인됨`;
  if (state.kind === "not_applicable") return "해당 없음 · 제품 관리 기록(미증숙·떡 여부로 해석하지 않음)";
  if (state.kind === "ambiguous") {
    if (!state.fields.length) return `같은 이름 구성품 ${state.count}개 · 증숙 기록 없음 · 어느 구성품의 답인지 구별할 수 없어 공통 질문을 하지 않음`;
    // 기록 내용은 보이되 어느 구성품의 것인지는 붙이지 않는다. 응답 순서와 무관하게 글자 순으로 정렬한다.
    const records = state.fields.map((item) => [item.value, field_note(item)].filter(Boolean).join(" · ")).sort();
    return `같은 이름 구성품 ${state.count}개 · 기록 ${state.fields.length}건(${records.join(" / ")})의 주인을 응답만으로 구별할 수 없음(확인값으로 쓰지 않음)`;
  }
  if (state.kind === "pending") return [state.field.value, field_note(state.field)].filter(Boolean).join(" · ");
  return "제품 관리 응답에 없음";
}

// 원재료 트리(제품 관리 SharedIngredient[])의 알레르기 표시에 알류·난류(달걀)가 있는지. 하위 원재료까지 본다.
const egg_allergen = /^(알류|난류|달걀|계란)/;
function has_egg_allergen(tree: unknown): boolean {
  if (!Array.isArray(tree)) return false;
  return tree.some((node) => {
    const item = node as { allergens?: unknown; children?: unknown };
    const allergens = Array.isArray(item?.allergens) ? item.allergens : [];
    return allergens.some((name) => typeof name === "string" && egg_allergen.test(name.trim())) || has_egg_allergen(item?.children);
  });
}

export function read_product(product: ProductInput) {
  const field = (key: string) => product.fields.find((item) => item.key === key);
  const hs = read_hs6(product.fields);

  // 제품 API는 구성품 칸을 이름으로 묶고 components[]와 같은 순서로 준다.
  const occurrences = new Map<string, number>();
  // 증숙 칸은 떡 구성품에만 있어 같은 이름 구성품 사이에서 순서가 맞지 않을 수 있다.
  // 같은 이름 구성품은 기록이 구성품 수만큼 있고 모두 ‘확인됨 + 같은 예/아니오’이거나 모두 ‘해당 없음’일 때만 그대로 쓴다(주인과 무관).
  // 그 밖(기록 없음·미확인·보류·확인 필요·값이 다름)은 주인을 구별할 수 없는 것으로 보고, 공통 증숙 질문도 만들지 않는다.
  const name_count = (name: string) => product.components.filter((item) => item.name === name).length;
  const read_part_steamed = (name: string, by_order?: SharedField): SteamState => {
    const count = name_count(name);
    if (count < 2) return read_steamed(by_order);
    const fields = product.fields.filter((item) => item.scope === "component" && item.component === name && item.field === "steamed");
    const states = fields.map((item) => read_steamed(item));
    const all_confirmed = states.every((item) => item.kind === "confirmed") && new Set(states.map((item) => item.kind === "confirmed" ? item.value : "")).size === 1;
    const all_na = states.every((item) => item.kind === "not_applicable");
    return fields.length === count && (all_confirmed || all_na) ? states[0] : { kind: "ambiguous", fields, count };
  };
  const parts = product.components.map((part, index) => {
    const occurrence = occurrences.get(part.name) ?? 0;
    occurrences.set(part.name, occurrence + 1);
    const component_field = (name: string) => part.id
      ? product.fields.find((item) => item.component_id === part.id && item.field === name)
      : product.fields.filter((item) => item.scope === "component" && item.component === part.name && item.field === name)[occurrence];
    const animal_field = component_field("animal_ingredient");
    const value = confirmed(animal_field) ? animal_field?.value ?? null : null;
    const animal: Answer | undefined = value === "없음" ? "no" : value === "있음" ? "yes" : undefined;
    const same_name = product.components.filter((item) => item.name === part.name);
    // 번호는 제품 화면의 구성품 순서(components[] 순서) 그대로다. ID(랜덤) 순으로 매기면 제품 화면과 번호가 달라진다 (12/4 리뷰)
    const ordinal = occurrence + 1;
    // display_name: 화면·저장 이력에 보이는 이름. 사용자가 입력한 이름(괄호 포함)을 그대로 두고 동명이면 번호만 붙인다(‘소스 (매운맛) 1번’).
    // label: 질문 제목용으로 display_name에 양을 덧붙인 것. 답의 주인은 이름이 아니라 구성품 ID(question_id)로 가린다.
    const display_name = same_name.length > 1 ? `${part.name} ${ordinal}번` : part.name;
    const label = same_name.length > 1 ? `${display_name} (${part.amount} ${part.unit} × ${part.quantity})` : part.name;
    const ingredients = component_field("ingredients");
    // ID 없는 동명 구성품의 식품유형은 어느 구성품의 값인지 구분할 수 없다.
    const type_field = part.id || same_name.length === 1 ? component_field("food_type_kr") : undefined;
    const food_type_kr = confirmed(type_field) ? type_field?.value?.trim() || null : null;
    // 달걀 원료: 원재료 칸이 ‘확인됨’이고 원재료 트리의 알레르기 표시에 알류(난류)가 있을 때만 ‘있음’. 표시가 없다고 ‘없음’으로 보지 않는다.
    // 원재료 이름 글자로 추정하지 않는다(싱가포르 가공란 규칙, sg_rule_engine.ts product_fact).
    const egg = confirmed(ingredients) && has_egg_allergen(part.ingredients) ? "yes" as const : undefined;
    return {
      id: part.id, name: part.name, display_name, label, amount: part.amount, unit: part.unit, quantity: part.quantity,
      question_id: `animal_${part.id ?? index}`, animal, animal_field, ingredients,
      egg, food_type_kr,
      // 제품 관리 확인값끼리의 충돌(PR #35 후속): 동물성 원료 ‘없음 · 확인됨’인데 ‘확인됨’ 원재료에 알류 표시가 있다.
      // 두 칸은 제품 관리에서 따로 입력한다. 싱가포르 검토는 어느 쪽도 먼저 적용하지 않고 이 구성품을 ‘제품 정보 불일치’로 판정 대기한다
      // (sg_rule_engine.ts product_fact, 검토자 답으로 덮어쓰지 않게 질문도 만들지 않는다). 미확인 원재료의 알류 표시는 egg가 없어 충돌이 아니다.
      animal_egg_conflict: animal === "no" && egg === "yes",
      // 원재료 구성(제품 관리 원재료 트리). 검토 초안이 구성품의 검토 근거가 바뀌었는지 비교할 때만 쓴다(review_draft.ts, 해시로만 저장).
      ingredient_tree: part.ingredients ?? null,
      steamed: part.id ? read_steamed(component_field("steamed")) : read_part_steamed(part.name, component_field("steamed")),
    };
  });
  // 시연용 가공 상태 후보는 가상 테스트 떡볶이에 확인된 HS 190190이 있을 때만 보여준다.
  const process_example = product.code === "demo-tteokbokki" && hs.code === "190190"
    && parts.some((part) => part.name === "조랭이떡");
  // 기존 흐름에서 증숙 여부가 필요한 구성품(시연 가공 상태 후보의 조랭이떡)
  const steam_parts = process_example ? parts.filter((part) => part.name === "조랭이떡") : [];
  const steam_part = steam_parts[0] ?? null;

  return {
    code: product.code, name: product.name_ko, updated_at: product.updated_at, hs, hs6: hs.code, parts,
    storage: field("product.storage_condition"), made_in: field("product.finished_country"),
    cooking_en: field("product.cooking_en"),
    process_example, steam_part, steam_parts,
  };
}

export type ReviewReferences = { fr_reference?: FrReference; sg_reference?: SgReference };
export type ReviewProduct = ReturnType<typeof read_product> & ReviewReferences;

/** 질문 ID 형식: 동물성 원료 `animal_<구성품ID>`, 증숙 `steam`(1개) · `steam_<구성품ID>`(2개 이상). 옛 형식 `animal_0`(순번)은 같은 이름 구성품에서 다른 구성품에 붙을 수 있어 자동으로 옮기지 않고, 저장된 답 중 현재 질문에 없는 ID를 이 함수로 찾아 안내한다 (12/4 리뷰) */
export function stale_answer_ids(product: ReviewProduct, answers: Answers): string[] {
  const current = new Set([...product.parts.map((part) => part.question_id), ...product.steam_parts.map((part) => steam_question_id(product, part))]);
  return Object.keys(answers).filter((id) => !current.has(id)
    && (/^animal_\d+$/.test(id) || id.startsWith("steam_") || (id === "steam" && product.steam_parts.length > 1)));
}
type Option = { value: Answer; label: string };
// inputs: 선택 답과 함께 받는 글자 입력. when이 있으면 그 선택지를 골랐을 때만 보인다.
// choices(2026-12-07): 글자 대신 목록에서 고르는 입력(값은 texts에 저장). 빈 값은 ‘선택 안 함’.
export type QuestionInput = { id: string; label: string; placeholder?: string; help?: string; when?: Answer[]; choices?: { value: string; label: string }[] };
export const input_value_label = (input: QuestionInput, value: string) => input.choices?.find((choice) => choice.value === value)?.label ?? value;
// part·topic(2026-12-06): 구성품(또는 구성품 봉지) 질문의 라벨을 이루는 구성품 표시와 질문 분류(label = part + 연결어 + topic).
//   저장 이력이 답변 당시 질문 원문과 별개로 ‘결과 저장 시점 구성품’을 따로 보이도록 결과에 함께 남긴다. 완제품 질문에는 없다.
export type Question = { id: string; label: string; part?: string; topic?: string; title: string; help: string; options: Option[]; inputs?: QuestionInput[] };
// 구성품 질문의 라벨 묶음(라벨 문자열은 예전과 같다)
export const part_label = (part: string, topic: string, joiner = "의 ") => ({ label: `${part}${joiner}${topic}`, part, topic });

const ingredient_options: Option[] = [
  { value: "yes", label: "동물성 원료가 있어요" },
  { value: "no", label: "동물성 원료가 없어요" },
  { value: "unknown", label: "공급처에 확인할게요" },
];

// 증숙 여부: 제품 관리 확인값(예/아니오)이 있으면 그 값, 해당 없음이면 답 없음, 그 밖에는 이번 검토 답.
export function steam_answer(product: ReviewProduct, answers: Answers): Answer | undefined {
  const resolved = product.steam_parts.map((part) => part.steamed.kind === "confirmed"
    ? part.steamed.value : steam_question_needed(product, part) ? answers[steam_question_id(product, part)] : undefined);
  return (resolved[0] === "yes" || resolved[0] === "no") && resolved.every((value) => value === resolved[0])
    ? resolved[0] : undefined;
}

type SteamPart = ReviewProduct["parts"][number];
export function steam_question_id(product: ReviewProduct, part: SteamPart) {
  return product.steam_parts.length === 1 ? "steam" : `steam_${part.id ?? part.question_id}`;
}

export function steam_part_label(product: ReviewProduct, part: SteamPart) {
  if (product.steam_parts.length === 1) return part.name;
  const number = product.steam_parts.indexOf(part) + 1;
  return `${part.name} ${number}번 (${part.amount} ${part.unit} × ${part.quantity})`;
}

export function steam_question_needed(product: ReviewProduct, part?: SteamPart): boolean {
  if (!part) return product.steam_parts.some((item) => steam_question_needed(product, item));
  const kind = part.steamed.kind;
  return product.steam_parts.includes(part) && kind !== "confirmed" && kind !== "not_applicable" && kind !== "ambiguous";
}

export function product_questions(product: ReviewProduct): Question[] {
  const questions: Question[] = [];
  for (const part of product.steam_parts.filter((item) => steam_question_needed(product, item))) {
    const record = part.steamed;
    const label = steam_part_label(product, part);
    questions.push({
      id: steam_question_id(product, part), ...(product.steam_parts.length === 1 ? { label: "떡의 제조공정" } : part_label(label, "제조공정", " ")),
      title: `${label}은 공장에서 한 번 찐 떡인가요?`,
      help: `증숙은 제조 중 증기로 찌는 공정이에요. 제품 관리 기록은 ‘${steam_label(record)}’입니다. 이 답은 시연용 가공 상태 후보에만 반영됩니다.`,
      options: [
        { value: "yes", label: "증숙했어요" },
        { value: "no", label: "증숙하지 않았어요" },
        { value: "unknown", label: "제조사에 확인할게요" },
      ],
    });
  }
  const settled = product.parts.filter((part) => part.animal === "no").map((part) => part.display_name);
  for (const part of product.parts) {
    if (part.animal) continue;
    const known = settled.length ? `${settled.join(", ")}은(는) 이미 ‘없음’으로 확인됐어요. ` : "";
    questions.push({
      id: part.question_id, ...part_label(part.label, "원재료"), title: `${part.label}에 동물성 원료가 들어가나요?`,
      help: `${known}제품 관리 기록은 ‘${field_note(part.animal_field)}’입니다. 원료 명세서나 공급처 회신에서 확인한 내용을 선택하세요.`,
      options: ingredient_options,
    });
  }
  return questions;
}

// 제품 관리 HS 6자리의 세 상태. ① HS 단계 화면, 제품 탭, ③ 체크리스트의 현지 품목코드가 모두 이 값을 쓴다.
//   missing: 값 없음 · needs_check: 값은 있으나 확인 전 · confirmed: 확인된 6자리(후보 조회 대상)
export type HsStage = "missing" | "needs_check" | "confirmed";
export function hs_stage(product: Pick<ReviewProduct, "hs" | "hs6">): HsStage {
  return product.hs6 ? "confirmed" : product.hs.kind === "registered" ? "needs_check" : "missing";
}

// country를 주면 HS 미등록 이유에 국가별 안내를 붙인다(싱가포르 후보 조회 조건 / 프랑스 CN 직접 입력). 판정은 국가와 무관하다.
export function classification(product: ReviewProduct, steam?: Answer, country?: HsNoticeCountry): {
  title: string; reason: string; follow_up?: FollowUp;
} {
  const { hs } = product;
  if (hs_stage(product) === "needs_check" && hs.kind === "registered") {
    return {
      title: `HS ${hs.value} 등록 · 확인 필요`,
      // 국가 공통 문구. 프랑스에는 자동 후보 조회가 없으므로 조회를 예고하지 않는다.
      reason: `제품 관리에 HS ${hs.value}가 등록돼 있지만 아직 확인된 코드가 아니어서(${hs.status_label}) 이 코드로 세부 품목 분류를 검토하지 않았습니다. 기본 선적서류와 원료 검토는 계속할 수 있습니다.`,
      follow_up: { owner: "수출 담당자", action: `제품 관리에서 등록된 HS 6자리(${hs.value})를 확인한 뒤, 수출국의 세부 품목 분류를 검토하세요.` },
    };
  }
  if (hs_stage(product) === "missing") {
    return {
      // ‘조회 대기’는 싱가포르 HS 카드에만 쓴다. 공통 문구 뒤에 국가별 안내를 붙인다.
      title: "HS 6자리 미등록",
      reason: country ? `${hs_missing_notice} ${hs_country_notice[country]}` : hs_missing_notice,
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
  const records = product.steam_parts.map((part) => part.steamed);
  const ambiguous = records.find((record) => record.kind === "ambiguous");
  const record = ambiguous ?? (records.every((item) => item.kind === "not_applicable") ? records[0] : undefined);
  const reason = "테스트 떡볶이의 가공 상태를 비교하는 시연 예시입니다. 현지 신고코드는 공식 품목 분류에서 확인하세요.";
  if (record?.kind === "not_applicable") {
    return {
      title: "시연 후보 2개 · 제품 관리 증숙 여부 ‘해당 없음’",
      reason: `${reason} 제품 관리에 조랭이떡의 공장 증숙 여부가 ‘해당 없음’으로 기록돼 있어 후보를 줄이지 않았습니다(미증숙이나 떡이 아닌 구성품으로 해석하지 않음).`,
      follow_up: { owner: "제품 담당자", action: "제품 관리에서 조랭이떡의 공장 증숙 여부가 ‘해당 없음’인 이유를 확인하고, 가공 상태 확인에 필요하면 예/아니오로 확인하세요." },
    };
  }
  if (record?.kind === "ambiguous") {
    return {
      title: "시연 후보 2개 · 같은 이름 구성품의 증숙 기록 구별 필요",
      reason: record.fields.length
        ? `${reason} ‘조랭이떡’ 구성품이 ${record.count}개라 제품 관리 증숙 기록 ${record.fields.length}건이 어느 구성품의 것인지 응답만으로 구별할 수 없어, 이름이나 순서로 확인값을 붙이지 않았습니다.`
        : `${reason} ‘조랭이떡’ 구성품이 ${record.count}개이고 확인된 증숙 기록이 없습니다. 하나의 답이 어느 구성품의 것인지 구별할 수 없어 공통 증숙 질문을 하지 않고 후보를 줄이지 않았습니다.`,
      follow_up: { owner: "제품 담당자", action: record.fields.length
        ? `제품 관리에서 같은 이름의 ‘조랭이떡’ 구성품 ${record.count}개 각각의 공장 증숙 여부가 어느 구성품의 기록인지 확인하세요(구성품 이름을 구별하면 다시 반영돼요).`
        : `제품 관리에서 같은 이름의 ‘조랭이떡’ 구성품 ${record.count}개 각각의 공장 증숙 여부를 구성품별로 확인하세요(구성품 이름을 구별하면 다시 반영돼요).` },
    };
  }
  const kept = steam === "yes" ? "증숙한 떡" : steam === "no" ? "증숙하지 않은 떡" : null;
  const from_record = records.length > 0 && records.every((item) => item.kind === "confirmed" && item.value === steam);
  const mixed = records.some((item) => item.kind === "confirmed" && item.value === "yes")
    && records.some((item) => item.kind === "confirmed" && item.value === "no");
  return {
    title: kept ? `시연 후보 1개 · ${kept}${from_record ? " (제품 관리 확인값)" : ""}` : mixed ? "시연 후보 2개 · 구성품별 증숙 상태가 다름" : "시연 후보 2개 · 증숙 여부 확인 필요",
    reason: from_record ? `${reason} 증숙 여부는 제품 관리의 조랭이떡 ‘공장 증숙 여부’ 확인값(${steam_label(records[0])})을 썼습니다.` : reason,
    follow_up: kept ? undefined : { owner: "제조사", action: "조랭이떡 구성품별 제조공정표에서 증숙 단계를 확인하세요." },
  };
}

// 제품 관리 확인값 충돌(싱가포르) 안내. 구성품 이름과 충돌한 두 값을 함께 보인다.
type ProductPart = ReviewProduct["parts"][number];
export function conflict_parts(product: Pick<ReviewProduct, "parts">): ProductPart[] {
  return product.parts.filter((part) => part.animal_egg_conflict);
}
export function conflict_note(part: ProductPart) {
  return `${part.display_name}의 ‘동물성 원료 없음’(제품 관리 확인됨)과 확인된 원재료의 ‘알류 포함’ 기록이 다릅니다. 제품 관리에서 두 값을 확인해 주세요.`;
}
export function conflict_follow_up(parts: ProductPart[]): FollowUp {
  const names = parts.map((part) => part.display_name).join(", ");
  return { owner: "제품 담당자", action: `제품 관리에서 ${names}의 동물성 원료 칸(없음 · 확인됨)과 원재료의 알레르기 표시(알류)를 대조해 맞는 값으로 고치세요. 고친 뒤 이 검토를 다시 열면 최신 값으로 다시 판정해요.` };
}

// egg_known(싱가포르): 원재료가 ‘확인됨’이고 알류 표시가 있는 구성품(part.egg)은 동물성 원료 ‘있음’으로 본다. 싱가포르는 이 경우
// 동물성 원료 질문을 하지 않으므로 같은 기준을 써야 판정 대기로 남지 않는다. 프랑스 흐름은 그대로(질문·답 기준).
// 싱가포르에서 두 확인값이 충돌하는 구성품(animal_egg_conflict)은 ‘없음’으로 세지 않고 conflict로 따로 센다.
export function animal_finding(product: ReviewProduct, answers: Answers, egg_known = false): {
  status: Applicability; reason: string; follow_ups: FollowUp[]; unknown?: number; conflict?: number;
} {
  if (!product.parts.length) {
    return { status: "판정 대기", reason: "등록된 구성품이 없어 동물성 원료 여부를 판단할 수 없습니다.",
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에서 구성품과 원료 확인 상태를 등록하세요." }] };
  }
  const unknown: ReviewProduct["parts"] = [];
  const present: string[] = [];
  const conflict = egg_known ? conflict_parts(product) : [];
  for (const part of product.parts) {
    if (conflict.includes(part)) continue;
    const answer = part.animal ?? (egg_known && part.egg === "yes" ? "yes" : answers[part.question_id]);
    if (answer === "yes") present.push(part.display_name);
    else if (answer !== "no") unknown.push(part);
  }
  if (!present.length && !unknown.length && !conflict.length) {
    return { status: "해당 없음", reason: "모든 구성품에서 동물성 원료가 없음을 확인했습니다. 지정 품목 검사 여부는 별도로 검토합니다.", follow_ups: [] };
  }
  const reasons: string[] = conflict.map(conflict_note);
  const follow_ups: FollowUp[] = conflict.length ? [conflict_follow_up(conflict)] : [];
  if (unknown.length) {
    const evidence = unknown.map((part) => `${part.display_name} (${field_note(part.animal_field)})`).join(", ");
    reasons.push(`동물성 원료 유무를 더 확인해야 하는 구성품은 ${evidence}입니다.`);
    follow_ups.push({ owner: "원료 공급처", action: `${unknown.map((part) => part.display_name).join(", ")}의 동물성 원료 유무를 확인하세요.` });
  }
  if (present.length) {
    reasons.push(`${present.join(", ")}에 동물성 원료가 있습니다. 필요한 서류는 원료 종류와 가공·보관 조건에 따라 달라집니다.`);
    follow_ups.push({ owner: "공급처·현지 수입자", action: `${present.join(", ")}의 원료 사양과 제조공정 자료로 적용 서류를 확인하세요.` });
  }
  return { status: "판정 대기", reason: reasons.join(" "), follow_ups, unknown: unknown.length, conflict: conflict.length };
}
