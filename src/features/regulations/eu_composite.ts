// 프랑스(EU) 공식 규칙 1건: 상온 보관이 불가능한(non shelf-stable) 복합식품의 EU 공식 증명서(COMP) 준비.
// 대상: 프랑스가 EU 최초 입국지이고 EU 시장에 판매할 식품.
//
// 읽은 근거(2026-12-01 확인):
//   - EU 집행위원회 ‘Composite products’ 반입 요건 페이지와 요건표 PDF
//     · Non shelf-stable 복합식품: 이행규정 (EU) 2020/2235 부속서 III 제50장 공식 증명서(생산국 관할 당국 서명), BCP 검사
//   - EU 집행위원회 ‘Import of composite products into the EU – Questions & Answers’(2026-09-08판)
//     · 1.1 판단 순서: 동물성 원료 → 가공 여부 → 식물성 원료 동반 → 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸는가
//     · 1.4·1.16 허브를 넣은 치즈·과일을 넣은 요거트는 유제품으로 남는다(사례별 판단, 의심되면 BCP에 자료 제출)
//     · 1.11 ‘controlled temperatures’ = 제조 방식상 상온 운송·보관이 불가능. 품질 때문에 온도 관리하는 shelf-stable 제품은 shelf-stable
//     · 1.12 제20조 CN 목록 밖 복합식품은 2022/2292 적용 대상이 아니며, 가공 동물성 원료는 853/2004 제6조(4)을 따른다
//     · 1.20 같은 캡슐이면 복합식품, 캡슐이 따로면 복합식품이 아니고 유제품 쪽은 유제품 요건을 따른다
//     · 4.7 비상온 복합식품은 항상 제50장 COMP, 제조국 관할 당국 서명 / 4.27 한 포장 안의 복합식품마다 따로 본다
// 원문 미대조(EUR-Lex 자동 접근 불가): 위임규정 (EU) 2022/2292 제20·21조(CN 목록 본문 포함),
//   이행규정 (EU) 2020/2235 제28조·부속서 III 제50장 본문, 지침 C/2026/3013 3.2절.
//   그래서 앱은 CN 목록·shelf-stable 법적 정의를 자체 판정하지 않고, 사용자 확인 답과 그 근거를 따로 표시한다.
import type { Answer, Answers, Applicability, FollowUp, Question, ReviewProduct, Texts } from "./screening";
import { field_note, part_label } from "./screening";
import { hs6_state_label } from "./hs6";
import { ready_targets } from "./part_identity";

const eu_food = "https://food.ec.europa.eu/";
export const eu_composite_source = {
  name: "EU 집행위원회 · 복합식품 반입 요건", url: `${eu_food}horizontal-topics/international-affairs/eu-entry-conditions/composite-products_en`, checked_on: "2026-12-01",
};
export const eu_composite_table = {
  name: "EU 집행위원회 · 복합식품 요건표(PDF)",
  url: `${eu_food}document/download/46e169fa-b69c-446b-a25d-e5ebe5137933_en?filename=ia_ic_composite-prods_table-cp.pdf`, checked_on: "2026-12-01",
};
export const eu_composite_qna = {
  name: "EU 집행위원회 · 복합식품 Q&A(2026-09-08판, PDF)",
  url: `${eu_food}document/download/caef7035-91fc-491a-a0b2-b40dad2ec43b_en?filename=ia_ic_composite-prods_qandas.pdf`, checked_on: "2026-12-01",
};
// 리뷰에서 지정한 법령·지침 중 이 앱에서 원문을 아직 대조하지 못한 부분
export const eu_composite_unverified = [
  { name: "위임규정 (EU) 2022/2292 제20·21조(CN 목록)", url: "https://eur-lex.europa.eu/eli/reg_del/2022/2292/oj" },
  { name: "이행규정 (EU) 2020/2235 제28조·부속서 III 제50장", url: "https://eur-lex.europa.eu/eli/reg_impl/2020/2235/oj" },
  { name: "복합식품 지침 C/2026/3013 3.2절", url: "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX%3A52026XC03013" },
];

type Part = ReviewProduct["parts"][number];
const part_no = (part: Part) => part.question_id.replace(/^animal_/, "");
// 판정 단위: 한 제품으로 섞였으면 완제품 하나, 구성품별로 따로 포장됐으면 가공 동물성 원료가 든 봉지마다 하나(Q&A 1.20, 4.27)
type Unit = { key: string; name: string; part?: Part };
// 판정 단위 질문의 라벨: 구성품 봉지면 구성품 표시(봉지 이름)와 분류를 함께 둔다. 완제품 단위(whole)는 구성품 표시 없이 라벨만.
const unit_label = (unit: Unit, topic: string) => unit.part ? part_label(unit.name, topic) : { label: `${unit.name}의 ${topic}` };
const unit_id = (unit: Unit, base: string) => unit.key === "whole" ? `fr_${base}` : `fr_${base}_${unit.key}`;
export const fr_ids = {
  processed: (part: Part) => `fr_processed_${part_no(part)}`,
  packaging: "fr_packaging", entry: "fr_eu_entry",
  plant: (unit: Unit) => unit_id(unit, "plant"),
  character: (unit: Unit) => unit_id(unit, "character"),
  temp: (unit: Unit) => unit_id(unit, "temp"),
  cn: (unit: Unit) => unit_id(unit, "cn"),
  // 글자 입력(Texts) id
  cn_code: (unit: Unit) => unit_id(unit, "cn_code"),
  cn_basis: (unit: Unit) => unit_id(unit, "cn_basis"),
  min_temp: (unit: Unit) => unit_id(unit, "min_temp"),
};

// 구성품 한 개의 프랑스 질문·글자 입력 ID(질문 종류 → ID). 구성품별 포장이면 봉지 판정 단위의 key가 part_no(구성품)이다(fr_units와 같다).
// 검토 초안(review_draft.ts)이 화면 질문 ID와 ‘질문 종류 + 구성품 참조’를 서로 바꿀 때 쓴다.
export function fr_part_question_ids(part: Part): Record<string, string> {
  const unit: Unit = { key: part_no(part), name: `${part.display_name} 봉지`, part };
  return {
    fr_processed: fr_ids.processed(part), fr_plant: fr_ids.plant(unit), fr_character: fr_ids.character(unit), fr_temp: fr_ids.temp(unit),
    fr_cn: fr_ids.cn(unit), fr_cn_code: fr_ids.cn_code(unit), fr_cn_basis: fr_ids.cn_basis(unit), fr_min_temp: fr_ids.min_temp(unit),
  };
}
// 완제품(한 제품으로 섞인 경우) 판정 단위와 제품 전체 질문의 ID
const whole_unit: Unit = { key: "whole", name: "" };
export const fr_product_question_ids = [fr_ids.packaging, fr_ids.entry, fr_ids.plant(whole_unit), fr_ids.character(whole_unit), fr_ids.temp(whole_unit),
  fr_ids.cn(whole_unit), fr_ids.cn_code(whole_unit), fr_ids.cn_basis(whole_unit), fr_ids.min_temp(whole_unit)];

// CN 8자리: 공백·점·하이픈만 지우고 문자열로 둔다(선행 0 보존). 숫자 8자리가 아니면 null.
export function normalize_cn(value?: string) {
  const code = (value ?? "").replace(/[\s.\-]/g, "");
  return /^\d{8}$/.test(code) ? code : null;
}
export function format_cn(code: string) { return `${code.slice(0, 4)} ${code.slice(4, 6)} ${code.slice(6)}`; }
// 최저 운송·보관 온도(°C): "+4", "0", "-1", "4°C" 등을 숫자로 읽는다. 읽을 수 없으면 null.
export function parse_min_temp(value?: string) {
  const text = (value ?? "").replace(/\s|°C|℃|도/gi, "");
  return /^[+-]?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}
// 단위 접미사: 완제품이면 "", 봉지면 "_{n}", 해당 id가 아니면 null
const suffix_of = (id: string, base: string) => {
  const match = new RegExp(`^fr_${base}(_[\\da-z-]+)?$`, "i").exec(id);
  return match ? match[1] ?? "" : null;
};

// 선택 답이 바뀔 때 함께 비울 글자 입력: 온도 선택을 바꾸면 그 단위의 최저온도 입력을 비운다.
export function fr_texts_cleared_by_choice(id: string): string[] {
  const suffix = suffix_of(id, "temp");
  return suffix === null ? [] : [`fr_min_temp${suffix}`];
}
// 글자 입력이 바뀔 때 함께 비울 선택 답: 유효하던 CN 코드를 다른 값으로 바꾸거나 대조 근거를 지우면
// 그 단위의 CN 범위 판단(fr_cn*)을 비운다. 비어 있던 코드·근거를 처음 채울 때는 비우지 않는다.
export function fr_choices_cleared_by_text(id: string, previous: string | undefined, next: string): string[] {
  const code = suffix_of(id, "cn_code");
  if (code !== null) {
    const before = normalize_cn(previous);
    return before !== null && before !== normalize_cn(next) ? [`fr_cn${code}`] : [];
  }
  const basis = suffix_of(id, "cn_basis");
  if (basis !== null && (previous ?? "").trim() && !next.trim()) return [`fr_cn${basis}`];
  return [];
}
export function is_fr_question(id: string) { return id.startsWith("fr_"); }
export function fr_question_kind(id: string) {
  return /^fr_(processed|packaging|eu_entry|plant|character|temp|cn)/.exec(id)?.[1] ?? "processed";
}

// 답변 변경 시 함께 비울 프랑스 답. apply_answer(sfa_meat_fat.ts)가 호출한다. 다른 구성품·다른 봉지의 답은 건드리지 않는다.
//   - 구성품의 동물성 원료·가공 동물성 원료 답 → 그 봉지의 식물성 동반·주된 특성 답 + 완제품의 식물성 동반·주된 특성 답
//   - 포장 형태 답 → 식물성 동반·주된 특성 답 전체(판정 단위가 바뀌므로)
//   - 식물성 동반 답 → 같은 단위의 주된 특성 답
//   온도(fr_temp*)·CN 범위(fr_cn*)·최초 입국(fr_eu_entry)은 단위·화물 자체의 사실이라 지우지 않는다. 바꾸면 판정이 바로 다시 계산된다.
export function fr_dependents(id: string, answers: Answers): string[] {
  const part = /^(?:animal|fr_processed)_([\da-z-]+)$/i.exec(id);
  if (part) {
    return [...(id.startsWith("animal_") ? [`fr_processed_${part[1]}`] : []),
      `fr_plant_${part[1]}`, `fr_character_${part[1]}`, "fr_plant", "fr_character"];
  }
  if (id === fr_ids.packaging) return Object.keys(answers).filter((key) => /^fr_(plant|character)(_[\da-z-]+)?$/i.test(key));
  const plant = /^fr_plant(_[\da-z-]+)?$/i.exec(id);
  if (plant) return [`fr_character${plant[1] ?? ""}`];
  return [];
}

function animal_answer(part: Part, answers: Answers): Answer | undefined {
  return part.animal ?? answers[part.question_id];
}
function processed(part: Part, answers: Answers): "yes" | "no" | "unknown_animal" | "unknown" {
  const animal = animal_answer(part, answers);
  if (animal === "no") return "no";
  if (animal !== "yes") return "unknown_animal";
  const reply = answers[fr_ids.processed(part)];
  return reply === "yes" || reply === "no" ? reply : "unknown";
}
const known = (value?: Answer) => value === "yes" || value === "no";

export const fr_why = {
  processed: "EU에서 복합식품은 식물성 제품과 가공 동물성 제품(유제품·난가공품·육가공품·수산가공품 등)을 함께 포함한 식품입니다(Q&A 1.1). ‘동물성 원료 있음’만으로는 가공 동물성 제품인지 알 수 없어 따로 확인합니다.",
  packaging: "같은 캡슐·봉지 안에 함께 있으면 복합식품이지만, 따로 포장돼 있으면 세트 전체가 복합식품이 되지 않고 각 봉지를 따로 봅니다(Q&A 1.20, 4.27). 한 상자에 함께 들어 있다는 것만으로는 정하지 않습니다.",
  plant: "복합식품이 되려면 가공 동물성 제품과 식물성 제품이 같은 제품(봉지) 안에 함께 있어야 합니다(Q&A 1.1).",
  character: "식물성 원료가 들어 있어도 가공 동물성 제품의 주된 특성을 바꾸지 않으면 복합식품이 아닙니다. 예: 허브를 넣은 치즈, 과일을 넣은 요거트는 유제품입니다(Q&A 1.4·1.16). 사례별 판단이며, 의심되면 BCP에 제품 자료를 내야 할 수 있습니다.",
  temp: "EU 요건표와 Q&A 4.7에 따라 상온 보관이 불가능한(non shelf-stable) 복합식품에는 생산국 관할 당국이 서명한 COMP가 필요합니다. Q&A 1.11: 제조 방식상 상온 운송·보관이 불가능하면 ‘온도 관리 필요’입니다. 상온 보관이 가능한 제품을 품질·기술 목적으로 온도 관리하는 경우는 온도가 0°C 미만으로 내려가지 않을 때만 상온 제품 요건을 따릅니다(0°C 포함). ‘냉동’ 보관 표시만으로 확정하지 않습니다.",
  cn: "Q&A 1.12: 위임규정 (EU) 2022/2292 제20조에 열거된 CN 코드 밖의 복합식품은 그 규정의 적용 대상이 아니고, 가공 동물성 원료는 규정 (EC) 853/2004 제6조(4)을 따릅니다. 앱은 CN 목록을 원문으로 대조하지 못해 자동 판정하지 않습니다. 실제로 확인한 CN 8자리와 대조 근거(문서·조항, 수입자·통관 대리인 확인 자료)를 함께 적어야 CN 확인이 완료됩니다.",
  entry: "이 규칙은 프랑스가 EU 최초 입국지이고 EU 시장에 판매하는 화물 기준입니다. 경유 화물은 입국 요건 대신 TRANSIT-COMP(제52장) 등 다른 요건을 따릅니다(Q&A 1.22).",
};

const options = {
  processed: [
    { value: "yes" as const, label: "가공 동물성 원료가 있어요" },
    { value: "no" as const, label: "가공 동물성 원료가 아니에요" },
    { value: "unknown" as const, label: "모름 · 공급처에 확인할게요" },
  ],
  packaging: [
    { value: "yes" as const, label: "한 제품 안에 섞여 있어요" },
    { value: "no" as const, label: "구성품마다 따로 포장돼 있어요" },
    { value: "unknown" as const, label: "모름" },
  ],
  plant: [
    { value: "yes" as const, label: "식물성 원료도 함께 있어요" },
    { value: "no" as const, label: "동물성 제품만 있어요" },
    { value: "unknown" as const, label: "모름" },
  ],
  character: [
    { value: "yes" as const, label: "주된 특성을 바꿔요 (복합식품)" },
    { value: "no" as const, label: "특성을 더하거나 제조에 필요한 정도예요 (동물성 제품 유지)" },
    { value: "unknown" as const, label: "모름 · 분류 근거가 부족해요" },
  ],
  temp: [
    { value: "yes" as const, label: "상온 운송·보관이 불가능해요 (냉장·냉동 필요)" },
    { value: "no" as const, label: "상온 보관이 가능해요 (온도 관리 없이 운송·보관)" },
    { value: "managed" as const, label: "상온 보관은 가능하지만 품질·기술 목적으로 냉장 등 온도 관리해요" },
    { value: "unknown" as const, label: "모름" },
  ],
  cn: [
    { value: "yes" as const, label: "해당해요 · CN 코드를 제20조 목록과 대조했어요" },
    { value: "no" as const, label: "해당하지 않아요 · CN 코드가 목록 밖이에요" },
    { value: "unknown" as const, label: "모름 · CN 코드가 확정되지 않았어요" },
  ],
  entry: [
    { value: "yes" as const, label: "프랑스로 처음 들어와 EU에서 판매해요" },
    { value: "no" as const, label: "아니에요 (경유·다른 회원국 최초 입국 등)" },
    { value: "unknown" as const, label: "모름" },
  ],
};

type UnitClass = "composite" | "animal_only" | "not_modified" | "pending_plant" | "pending_character";
type State = {
  processed_yes: Part[]; animal_unknown: Part[]; processed_unknown: Part[];
  multi: boolean; packaging?: Answer; units: { unit: Unit; kind: UnitClass }[];
};
function state_of(product: ReviewProduct, answers: Answers): State {
  const state: State = { processed_yes: [], animal_unknown: [], processed_unknown: [], multi: product.parts.length > 1, units: [] };
  for (const part of product.parts) {
    const value = processed(part, answers);
    if (value === "yes") state.processed_yes.push(part);
    else if (value === "unknown_animal") state.animal_unknown.push(part);
    else if (value === "unknown") state.processed_unknown.push(part);
  }
  if (!state.processed_yes.length) return state;
  state.packaging = state.multi ? answers[fr_ids.packaging] : "yes";
  const units: Unit[] = state.packaging === "yes" ? [{ key: "whole", name: `완제품(${product.name})` }]
    // 봉지 이름: 동명 구성품은 번호를 붙인 이름(‘소스 (매운맛) 1번 봉지’)이라 봉지별 질문·결과에서 구별된다.
    : state.packaging === "no" ? state.processed_yes.map((part) => ({ key: part_no(part), name: `${part.display_name} 봉지`, part }))
    : [];
  state.units = units.map((unit) => {
    const plant = answers[fr_ids.plant(unit)];
    const character = answers[fr_ids.character(unit)];
    const kind: UnitClass = plant === "no" ? "animal_only" : plant !== "yes" ? "pending_plant"
      : character === "yes" ? "composite" : character === "no" ? "not_modified" : "pending_character";
    return { unit, kind };
  });
  return state;
}

// 프랑스 전용 질문
export function fr_review_questions(product: ReviewProduct, base: Question[], answers: Answers): Question[] {
  const by_id = new Map(base.map((question) => [question.id, question]));
  const part_ids = new Set(product.parts.map((part) => part.question_id));
  const questions = base.filter((question) => !part_ids.has(question.id));
  for (const part of product.parts) {
    const animal = by_id.get(part.question_id);
    if (animal) questions.push(animal);
    if (animal_answer(part, answers) === "yes") {
      const recorded = part.animal === "yes" ? `제품 관리에서 ‘동물성 원료 있음’(${field_note(part.animal_field)})으로 확인된 구성품이에요. ` : "";
      questions.push({
        id: fr_ids.processed(part), ...part_label(part.label, "가공 동물성 원료 · 프랑스(EU)"),
        title: `${part.label}의 동물성 원료가 가공 동물성 제품(유제품·난가공품·육가공품·수산가공품 등)인가요?`,
        help: `${recorded}원료 명세서에서 우유·치즈·버터·분유, 계란 가공품, 햄·육수·고기 분말, 어묵·젓갈 같은 가공 동물성 원료가 있는지 확인하세요.`,
        options: options.processed,
      });
    }
  }
  const state = state_of(product, answers);
  if (!state.processed_yes.length) return questions;
  if (state.multi) {
    questions.push({
      id: fr_ids.packaging, label: "수입 시점의 제품 구성·포장 형태 · 프랑스(EU)",
      title: "수입할 때 구성품이 한 제품 안에 섞여 있나요, 아니면 구성품마다 따로 포장돼 있나요?",
      help: `구성품: ${product.parts.map((part) => part.display_name).join(", ")}. 한 상자에 함께 들어 있다는 것만으로 섞였다고 보지 않아요. 제품 사양서나 포장 도면에서 확인하세요.`,
      options: options.packaging,
    });
  }
  const storage = product.storage?.value ? `제품 관리 보관 조건은 ‘${product.storage.value}’(${field_note(product.storage)})이고 참고값이에요. ` : "";
  const hs = product.hs6 ? `참고값: 제품 관리 HS 6자리 ${product.hs6}(확인됨). CN 8자리 판단 근거로는 쓰지 않아요. ` : `참고값: 제품 관리 HS 6자리 ${hs6_state_label(product.hs)}. HS 등록·확인 여부와 관계없이 CN 8자리와 대조 근거를 직접 입력할 수 있어요. `;
  for (const { unit, kind } of state.units) {
    const where = unit.key === "whole" ? "한 제품 안에" : `${unit.name} 안에`;
    questions.push({
      id: fr_ids.plant(unit), ...unit_label(unit, "식물성 원료 동반 · 프랑스(EU)"),
      title: `${where} 가공 동물성 원료와 함께 식물성 원료(곡류·채소·과일·식물성 유지 등)도 들어 있나요?`,
      help: "원재료 표시나 배합표에서 확인하세요.", options: options.plant,
    });
    if (kind === "pending_plant" || kind === "animal_only") continue;
    questions.push({
      id: fr_ids.character(unit), ...unit_label(unit, "분류(주된 특성 변경) · 프랑스(EU)"),
      title: `${unit.name}에서 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸나요?`,
      help: "제품 사양서·배합표·제조공정에서 확인하세요. 식물성 원료가 동물성 제품에 맛·특성을 더하거나 제조에 필요한 정도면 그 동물성 제품(예: 유제품)으로 분류돼요. 근거가 부족하면 ‘모름’을 고르세요.",
      options: options.character,
    });
    if (kind !== "composite") continue;
    questions.push({
      id: fr_ids.temp(unit), ...unit_label(unit, "보관·온도 관리 · 프랑스(EU)"),
      title: `${unit.name}은(는) 제조 방식상 상온에서 운송·보관할 수 없나요?`,
      help: `${storage}제조사의 보관 조건과 공정 자료로 답하세요. 상온 보관이 가능한데 품질·기술 목적으로만 냉장 등 온도 관리를 한다면 세 번째 선택지를 고르고 실제 최저 운송·보관 온도를 적어 주세요(Q&A 1.11: 0°C 미만으로 내려가지 않을 때만 상온 제품 요건).`,
      options: options.temp,
      inputs: [{ id: fr_ids.min_temp(unit), label: "실제 운송·보관 최저온도(°C)", placeholder: "예: 4, 0, -1", when: ["managed"],
        help: "운송 계약·보관 지침에 적힌 가장 낮은 온도를 숫자로 적어 주세요. 확인되지 않았으면 비워 두세요." }],
    });
    questions.push({
      id: fr_ids.cn(unit), ...unit_label(unit, "적용 품목 범위(CN) · 프랑스(EU)"),
      title: `${unit.name}의 CN 코드가 위임규정 (EU) 2022/2292 제20조의 CN 목록에 해당하나요?`,
      help: `${hs}범위를 고르고 실제로 확인한 CN 8자리와 대조 근거를 적어 주세요. 코드나 근거가 비어 있으면 CN 확인은 미완료로 남고, 입력했던 코드를 바꾸거나 근거를 지우면 범위 선택이 비워져 다시 대조해야 해요.`,
      options: options.cn,
      inputs: [
        { id: fr_ids.cn_code(unit), label: `${unit.name}의 CN 8자리`, placeholder: "예: 19019099",
          help: "공백·점은 지워도 돼요. 앞자리 0은 그대로 남아요." },
        { id: fr_ids.cn_basis(unit), label: "대조 근거", placeholder: "예: 위임규정 (EU) 2022/2292 제20조 CN 목록 대조, 통관 대리인 확인서(날짜)",
          help: "대조한 문서·조항이나 수입자·통관 대리인의 확인 자료를 적어 주세요." },
      ],
    });
  }
  if (state.units.some((item) => item.kind === "composite")) {
    questions.push({
      id: fr_ids.entry, label: "EU 최초 입국지·판매 목적 · 프랑스(EU)",
      title: "이 화물은 프랑스로 EU에 처음 들어와 EU 시장에서 판매하나요?",
      help: "운송 계획서나 수입자와의 계약에서 도착항·통관지와 판매 목적을 확인하세요.",
      options: options.entry,
    });
  }
  return questions;
}

// id: ③ ‘준비 완료’ 체크의 안정적인 식별자(ready_checks.ts). 서류명에는 대상 봉지 이름이 붙어 바뀔 수 있다.
// targets: 서류가 다루는 판정 단위(part_identity.ts ready_targets). 완제품 단위는 whole|, 봉지 단위는 bag|를 붙여 같은 구성품이라도
// 완제품용과 봉지용 증명서를 다른 대상으로 본다. 증명서와 원료 자료는 대상 단위가 늘거나 바뀌면 다른 서류다.
export type CompDocument = { id: string; name: string; owner: string; reference?: string; targets?: string[] };
// cn: 이 단위에 사용한 CN 코드·범위·대조 근거 한 줄(입력 전이면 미입력 표시)
// check: "certificate_type"은 상온 보관 가능 + 제20조 CN 목록 해당 단위. 증명서 종류(공식/사적)는 자동으로 정하지 않고 판정 대기로 둔다.
export type CompUnitResult = { name: string; status: Applicability; note: string; cn?: string; check?: "certificate_type" | "cn_first" };
export const certificate_type_note = "증명서 유형 별도 확인";

// 단위별 CN 확인: 범위 선택 + 유효한 CN 8자리 + 대조 근거가 모두 있어야 완료다.
function cn_check(unit: Unit, answers: Answers, texts: Texts) {
  const choice = answers[fr_ids.cn(unit)];
  const raw = texts[fr_ids.cn_code(unit)]?.trim() ?? "";
  const code = normalize_cn(raw);
  const basis = texts[fr_ids.cn_basis(unit)]?.trim() ?? "";
  const scope_text = choice === "yes" ? "제20조 목록 해당" : choice === "no" ? "제20조 목록 밖" : choice === "unknown" ? "범위 모름" : "범위 미선택";
  const code_text = code ? `CN ${format_cn(code)}` : raw ? `CN 형식 오류(${raw})` : "CN 미입력";
  const line = `${code_text} · ${scope_text} · 근거: ${basis || "미입력"}`;
  const problems: string[] = [];
  if (!known(choice)) problems.push("CN 범위 판단");
  if (!code) problems.push(raw ? "CN 8자리 형식(숫자 8자리)" : "CN 8자리");
  if (!basis) problems.push("대조 근거");
  const complete = !problems.length;
  return {
    code, basis, line, complete,
    scope: complete ? (choice === "yes" ? "in" as const : "out" as const) : null,
    problem: complete ? null : `적용 품목 범위(CN) 확인 미완료 · ${problems.join("·")} 입력 필요`,
  };
}

// 단위별 온도: 품질·기술 목적 온도 관리는 실제 최저온도가 0°C 이상(0°C 포함)일 때만 상온 제품 경로(Q&A 1.11).
function temp_check(unit: Unit, answers: Answers, texts: Texts):
  { kind: "non_shelf" | "shelf" | "pending"; note: string; task: string } {
  const choice = answers[fr_ids.temp(unit)];
  if (choice === "yes") return { kind: "non_shelf", note: "상온 보관 불가", task: "" };
  if (choice === "no") return { kind: "shelf", note: "상온 보관 가능", task: "" };
  if (choice === "managed") {
    const raw = texts[fr_ids.min_temp(unit)]?.trim() ?? "";
    const min = parse_min_temp(raw);
    if (min !== null && min >= 0) {
      return { kind: "shelf", note: `품질·기술 목적 온도 관리 · 최저 ${min}°C(0°C 이상) · 상온 제품 요건(Q&A 1.11)`, task: "" };
    }
    if (min !== null) {
      return { kind: "pending", note: `품질·기술 목적 온도 관리지만 최저 ${min}°C(영하) · Q&A 1.11 예외 적용 불가`,
        task: `최저 운송·보관 온도가 ${min}°C로 0°C 미만입니다. 상온 제품 예외를 적용할 수 없으니, 제조 방식상 상온 운송·보관이 가능한지와 영하로 관리하는 이유를 제조사·포워더 자료로 확인하세요.` };
    }
    return { kind: "pending", note: raw ? `품질·기술 목적 온도 관리 · 최저온도 형식 오류(${raw})` : "품질·기술 목적 온도 관리 · 최저 운송·보관 온도 미확인",
      task: "운송 계약·보관 지침에서 실제 최저 운송·보관 온도(°C)를 확인해 입력하세요. 0°C 이상일 때만 상온 제품 요건을 적용합니다(Q&A 1.11)." };
  }
  return { kind: "pending", note: "상온 보관 가능 여부 확인 필요",
    task: "보관 조건과 공정 자료로 제조 방식상 상온 운송·보관이 불가능한지 확인하세요. 제품 관리의 보관 조건은 참고값입니다." };
}
// needs: 이 판정에 실제로 부족한 입력(비어 있거나 형식이 틀린 선택 답·글자 입력 ID). 체크리스트 COMP 행의 ‘답이 필요한 질문’ 버튼이 이 입력으로 이동한다.
// owner·timing: 체크리스트 행의 담당자·준비 시점. 판정에 맞춰 정한다(관할 당국 발급은 COMP 필수 단위가 있을 때만).
export type CompFinding = {
  status: Applicability; title: string; reason: string; follow_ups: FollowUp[];
  composite: string[]; documents: CompDocument[]; units: CompUnitResult[]; scope_basis: string;
  needs: string[]; owner: string; timing: string;
};
const issue_owner = "수출자·생산국 관할 당국·현지 수입자";
export const comp_timing = {
  issue: "선적 전 발급", certificate_type: "선적 전 증명서 유형 확인", cn: "선적 전 CN 코드·근거 확인", other: "선적 전 확인",
} as const;
// 남은 확인 사항의 담당자를 한 줄로(‘현지 수입자·통관 대리인’ + ‘현지 수입자·수출자’ → ‘현지 수입자·통관 대리인·수출자’)
function owners_of(tasks: FollowUp[]) {
  return [...new Set(tasks.flatMap((task) => task.owner.split("·")))].join("·") || "—";
}

function documents(product: ReviewProduct, targets: string[], target_ids: string[]): CompDocument[] {
  const made_in = product.made_in?.status === "confirmed" && product.made_in.usable && product.made_in.value
    ? `제조국 참고값 · ${product.made_in.value} (생산국 관할 당국 확인 필요)` : undefined;
  return [
    { id: "comp_certificate", name: `EU 공식 증명서 COMP (이행규정 (EU) 2020/2235 부속서 III 제50장) · ${targets.join(", ")}`, owner: "생산국 관할 당국 서명 · 수출자 신청", reference: made_in, targets: target_ids },
    { id: "comp_origin", name: "가공 동물성 원료가 EU 승인 시설에서 생산되고 EU 수출이 허용된 국가산임을 보여 주는 자료", owner: "원료 공급처·제조사", targets: target_ids },
    { id: "comp_residue", name: "생산국의 EU 승인 잔류물질 관리계획 또는 이행규정 (EU) 2021/405 부속서 -I 등재 확인", owner: "수출자" },
    { id: "comp_bcp", name: "EU 국경검사소(BCP) 검사 대비 · 증명서에 CN 코드 기재(Q&A 4.31)", owner: "현지 수입자" },
  ];
}

export function fr_comp_finding(product: ReviewProduct, answers: Answers, texts: Texts = {}): CompFinding {
  // 제품 관리 HS 6자리는 참고값으로만 쓴다. CN 판단 근거는 단위별 입력(코드·대조 근거)이다.
  const scope_basis = product.hs6 ? `HS 6자리 참고값 ${product.hs6}(제품 관리 확인됨)` : `HS 6자리 참고값 없음(제품 관리 ${hs6_state_label(product.hs)})`;
  const needs: string[] = [];
  // 비어 있는 선택 답만 부족한 입력으로 본다(‘모름’처럼 답한 질문은 남은 확인 사항으로 안내한다).
  const need_answer = (id: string) => { if (!answers[id] && !needs.includes(id)) needs.push(id); };
  const need_text = (id: string) => { if (!needs.includes(id)) needs.push(id); };
  const none = { composite: [], documents: [], units: [], scope_basis, needs, owner: "—", timing: "—" };
  if (!product.parts.length) {
    return { ...none, status: "판정 대기", title: "구성품 정보 필요", reason: "등록된 구성품이 없어 복합식품 여부를 판단할 수 없습니다.",
      owner: "제품 담당자", timing: comp_timing.other,
      follow_ups: [{ owner: "제품 담당자", action: "제품 관리에 구성품과 원료 확인 상태를 등록하세요." }] };
  }
  const state = state_of(product, answers);
  const scope_note = "이 결과는 COMP 규칙 한 건에 대한 것이며, 다른 위생·검사 요건은 각 항목에서 따로 판단합니다.";
  const part_reasons: string[] = [];
  const part_tasks: FollowUp[] = [];
  for (const part of state.animal_unknown) need_answer(part.question_id);
  for (const part of state.processed_unknown) need_answer(fr_ids.processed(part));
  if (state.animal_unknown.length) {
    part_reasons.push(`${state.animal_unknown.map((part) => `${part.display_name}(동물성 원료 ${field_note(part.animal_field)})`).join(", ")}은(는) 동물성 원료 유무가 확인되지 않았습니다.`);
    part_tasks.push({ owner: "원료 공급처", action: `${state.animal_unknown.map((part) => part.display_name).join(", ")}에 동물성 원료가 있다면 가공 동물성 제품(유제품·난가공품·육가공품 등)인지도 원료 명세서로 확인하세요.` });
  }
  if (state.processed_unknown.length) {
    const names = state.processed_unknown.map((part) => part.display_name).join(", ");
    part_reasons.push(`${names}은(는) 동물성 원료가 있지만 가공 동물성 제품인지 확인되지 않았습니다.`);
    part_tasks.push({ owner: "원료 공급처", action: `${names}의 동물성 원료가 가공 동물성 제품인지 원료 명세서로 확인하세요.` });
  }

  if (!state.processed_yes.length) {
    if (part_tasks.length) {
      return { ...none, status: "판정 대기", title: "가공 동물성 원료 사용 여부 확인 필요", follow_ups: part_tasks,
        owner: owners_of(part_tasks), timing: comp_timing.other,
        reason: `${part_reasons.join(" ")} 가공 동물성 원료가 있으면 수입 시점의 포장 형태, 분류(주된 특성 변경), 상온 보관 가능 여부, 적용 품목 범위(CN), EU 최초 입국지·판매 목적도 확인해야 COMP 필요 여부가 정해집니다.` };
    }
    return { ...none, status: "해당 없음", title: "가공 동물성 원료 없음 · 이 규칙 범위 밖", follow_ups: [],
      reason: `모든 구성품에서 가공 동물성 원료가 없음을 확인해 복합식품 COMP 규칙은 적용되지 않습니다. ${scope_note}` };
  }

  const tasks: FollowUp[] = [];
  const pending: string[] = [];
  // 준비 시점에 쓸 대기 종류: CN 코드·근거, 그 밖의 확인(포장·식물성·분류·온도·입국지·원료)
  const waits = new Set<"cn" | "other">();
  if (part_tasks.length) waits.add("other");
  if (state.multi && !known(state.packaging)) {
    need_answer(fr_ids.packaging);
    waits.add("other");
    pending.push("포장 형태");
    tasks.push({ owner: "제조사·수출자", action: "제품 사양서·포장 도면에서 수입 시점의 구성품 포장 형태(한 제품으로 섞임/구성품별 별도 포장)를 확인하세요." });
  }
  const entry = answers[fr_ids.entry];
  const units: CompUnitResult[] = [];
  const required: string[] = [];
  // 필수 단위의 구성품(봉지면 그 구성품, 한 제품으로 섞였으면 가공 동물성 원료가 든 구성품 전체)
  const required_ids: string[] = [];
  const outs: string[] = [];
  for (const { unit, kind } of state.units) {
    if (kind === "pending_plant") {
      need_answer(fr_ids.plant(unit));
      waits.add("other");
      units.push({ name: unit.name, status: "판정 대기", note: "식물성 원료 동반 여부 확인 필요" });
      tasks.push({ owner: "제조사", action: `${unit.name}의 원재료 표시에서 식물성 원료가 가공 동물성 원료와 함께 들어 있는지 확인하세요.` });
      continue;
    }
    if (kind === "pending_character") {
      need_answer(fr_ids.character(unit));
      waits.add("other");
      units.push({ name: unit.name, status: "판정 대기", note: "분류 근거 부족 · 식물성 원료가 주된 특성을 바꾸는지 확인 필요" });
      tasks.push({ owner: "제조사·현지 수입자", action: `${unit.name}의 제품 사양서·배합표·제조공정으로 식물성 원료가 가공 동물성 제품의 주된 특성을 바꾸는지 확인하세요. 의심되면 BCP에 제출할 제품 자료를 준비하세요(Q&A 1.16).` });
      continue;
    }
    if (kind === "animal_only" || kind === "not_modified") {
      outs.push("animal");
      units.push({ name: unit.name, status: "해당 없음", note: kind === "animal_only" ? "동물성 제품만 있음 · 복합식품 아님" : "동물성 제품으로 분류(주된 특성 유지) · 복합식품 아님" });
      tasks.push({ owner: "현지 수입자", action: `${unit.name}은(는) 복합식품이 아닌 동물성 제품(예: 유제품)으로 답했습니다. 해당 동물성 제품의 EU 반입 요건을 따로 확인하세요(Q&A 1.16·1.20).` });
      continue;
    }
    const cn = cn_check(unit, answers, texts);
    const temp = temp_check(unit, answers, texts);
    const cn_line = cn.line;
    // CN 확인에 부족한 입력: 범위 선택(비어 있을 때), 유효한 CN 8자리, 대조 근거
    const need_cn = () => {
      waits.add("cn");
      need_answer(fr_ids.cn(unit));
      if (!cn.code) need_text(fr_ids.cn_code(unit));
      if (!cn.basis) need_text(fr_ids.cn_basis(unit));
    };
    // CN 목록 밖이 유효한 코드·근거로 확인되면 온도와 관계없이 2022/2292 밖: 853/2004 제6조(4) 원료 요건만 남긴다(Q&A 1.12).
    if (cn.scope === "out") {
      outs.push("cn");
      units.push({ name: unit.name, status: "해당 없음", note: "제20조 CN 목록 밖 · 가공 동물성 원료 요건(853/2004 제6조(4)) 확인", cn: cn_line });
      tasks.push({ owner: "현지 수입자", action: `${unit.name}은(는) CN ${format_cn(cn.code!)}로 제20조 목록 밖임을 확인했습니다(근거: ${cn.basis}). 포함된 가공 동물성 원료가 규정 (EC) 853/2004 제6조(4)의 요건을 충족하는지 확인하세요(Q&A 1.12).` });
      continue;
    }
    // 상온 보관 가능 단위: 이 COMP(상온 보관 불가) 규칙은 아니지만 ‘준비할 증명서 없음’으로 보이지 않게 판정 대기로 둔다.
    //   CN 목록 해당 → 증명서 유형 별도 확인(공식/사적 증명서를 자동 확정하지 않음) · CN 미확인 → 코드·대조 근거 확인 먼저
    if (temp.kind === "shelf") {
      if (cn.scope === "in") {
        units.push({ name: unit.name, status: "판정 대기", check: "certificate_type", cn: cn_line,
          note: `${temp.note} · 제20조 CN 목록 해당 · ${certificate_type_note}(공식 증명서 또는 사적 증명서)` });
        tasks.push({ owner: "현지 수입자·수출자", action: `${unit.name}은(는) 상온 보관 가능 복합식품이고 CN ${format_cn(cn.code!)}가 제20조 목록에 해당합니다. 육제품·초유 제품 포함 여부로 공식 증명서 또는 사적 증명서(이행규정 (EU) 2020/2235 부속서 V) 요건을 따로 확인하세요.` });
      } else {
        need_cn();
        units.push({ name: unit.name, status: "판정 대기", check: "cn_first", cn: cn_line, note: `${temp.note} · ${cn.problem}` });
        tasks.push({ owner: "현지 수입자·통관 대리인", action: `${unit.name}은(는) 상온 보관 가능으로 답했습니다. CN 8자리와 대조 근거로 제20조 목록 해당 여부를 먼저 확인하세요. 목록에 해당하면 상온 복합식품 증명서 요건을, 목록 밖이면 가공 동물성 원료의 853/2004 제6조(4) 요건을 확인합니다.` });
      }
      continue;
    }
    if (entry === "no") {
      outs.push("entry");
      units.push({ name: unit.name, status: "해당 없음", note: "프랑스 최초 입국·EU 판매 조건 아님", cn: cn_line });
      continue;
    }
    const missing: string[] = [];
    if (temp.kind === "pending") {
      // 온도 선택이 비었거나, 품질 목적 관리인데 최저온도가 비었거나 형식이 틀리면 그 입력이 부족하다(영하로 입력한 경우는 판단 문제라 입력 부족이 아니다).
      waits.add("other");
      need_answer(fr_ids.temp(unit));
      if (answers[fr_ids.temp(unit)] === "managed" && parse_min_temp(texts[fr_ids.min_temp(unit)]?.trim() ?? "") === null) need_text(fr_ids.min_temp(unit));
      missing.push(temp.note);
      tasks.push({ owner: "제조사·포워더", action: `${unit.name}: ${temp.task}` });
    }
    if (!cn.complete) {
      need_cn();
      missing.push(cn.problem!);
      tasks.push({ owner: "현지 수입자·통관 대리인", action: `${unit.name}의 CN 8자리를 확정해 위임규정 (EU) 2022/2292 제20조 CN 목록과 대조하고, 확인한 코드와 대조 근거를 입력하세요. 제품 관리 HS 6자리는 참고값입니다(${scope_basis}).` });
    }
    if (!known(entry)) {
      waits.add("other");
      need_answer(fr_ids.entry);
      missing.push("EU 최초 입국지·판매 목적 확인 필요");
    }
    if (missing.length) {
      units.push({ name: unit.name, status: "판정 대기", note: missing.join(" · "), cn: cn_line });
      continue;
    }
    required.push(unit.name);
    required_ids.push(...(unit.part ? ready_targets(product, [unit.part], "bag") : ready_targets(product, state.processed_yes, "whole")));
    units.push({ name: unit.name, status: "필수", note: "상온 보관 불가 · 제20조 CN 목록 해당 · 프랑스 최초 입국·EU 판매", cn: cn_line });
  }
  if (entry === "no") {
    tasks.push({ owner: "현지 수입자", action: "실제 EU 최초 입국 회원국과 경유·판매 조건 기준으로 복합식품 반입 요건을 확인하세요. 경유 화물은 TRANSIT-COMP 요건을 확인하세요(Q&A 1.22)." });
  } else if (state.units.some((item) => item.kind === "composite") && !known(entry)) {
    tasks.push({ owner: "현지 수입자·포워더", action: "운송 계획에서 EU 최초 입국지(프랑스 여부)와 판매 목적을 확인하세요." });
  }
  tasks.push(...part_tasks);
  const unit_pending = units.some((unit) => unit.status === "판정 대기");
  const cert_units = units.filter((unit) => unit.check === "certificate_type").map((unit) => unit.name);
  const cert_reason = cert_units.length
    ? ` ${cert_units.join(", ")}은(는) 상온 보관 가능 복합식품이고 제20조 CN 목록에 해당해 이 COMP 규칙 대신 상온 복합식품의 증명서 유형(공식 증명서 또는 사적 증명서, 이행규정 (EU) 2020/2235 부속서 V)을 별도로 확인해야 합니다. 이 화면은 증명서 종류를 확정하지 않습니다.` : "";

  // 준비 시점: 발급(COMP 필수 단위가 있을 때만) → 증명서 유형 확인 → CN 코드·근거 → 그 밖의 확인 순으로 이어 쓴다.
  const timing = [
    required.length ? comp_timing.issue : null,
    cert_units.length ? comp_timing.certificate_type : null,
    waits.has("cn") ? comp_timing.cn : null,
    waits.has("other") ? comp_timing.other : null,
  ].filter(Boolean).join(" · ");

  if (required.length) {
    return { needs, timing, owner: owners_of([{ owner: issue_owner, action: "" }, ...tasks]),
      status: "필수", title: cert_units.length ? `EU 공식 증명서(COMP) 준비 · ${cert_units.join(", ")} ${certificate_type_note}` : "EU 공식 증명서(COMP) 준비", composite: required, documents: documents(product, required, required_ids), units, scope_basis,
      reason: `${required.join(", ")}은(는) 가공 동물성 원료와 식물성 원료가 함께 들어 주된 특성이 바뀐 복합식품이고, 제조 방식상 상온 보관이 불가능하며, 입력한 CN 코드와 대조 근거로 제20조 CN 목록에 해당함을 확인했고(${units.filter((unit) => unit.status === "필수").map((unit) => `${unit.name}: ${unit.cn}`).join("; ")}, ${scope_basis}), 프랑스로 EU에 처음 들어와 판매한다고 확인했습니다. EU 요건표와 Q&A 4.7은 이런 복합식품에 생산국 관할 당국이 서명한 공식 증명서(COMP)를 요구합니다. 준비 자료 확인은 발급이 아닙니다. 발급 여부는 생산국 관할 당국의 증명서로만 확인합니다.${units.length > required.length ? " 다른 판정 단위의 결과는 아래 단위별 판정을 보세요." : ""}${part_reasons.length ? ` ${part_reasons.join(" ")}` : ""}${cert_reason}`,
      follow_ups: [
        { owner: "수출자", action: `${required.join(", ")}에 대해 생산국 관할 당국에 EU 공식 증명서(COMP) 발급을 신청하고, 가공 동물성 원료의 EU 승인 시설·허용 국가 자료를 준비하세요.` },
        { owner: "현지 수입자", action: "프랑스 EU 국경검사소(BCP) 검사 절차를 확인하세요." },
        ...tasks,
      ],
    };
  }
  if (pending.length || unit_pending || part_tasks.length) {
    const missing = [...pending, ...units.filter((unit) => unit.status === "판정 대기" && unit.check !== "certificate_type").map((unit) => `${unit.name}: ${unit.note}`)];
    const only_cert = !missing.length && !part_reasons.length;
    // 관할 당국 발급 지시가 없으므로 담당자에 관할 당국을 넣지 않는다(남은 확인 사항의 담당자만).
    return { ...none, units, status: "판정 대기", owner: owners_of(tasks), timing,
      title: pending.length ? `${pending.join("·")} 확인 필요`
        : only_cert ? `상온 보관 가능 · 제20조 CN 목록 해당 · ${certificate_type_note}`
        : units.find((unit) => unit.status === "판정 대기")?.note ?? "구성품 확인 필요",
      reason: only_cert ? cert_reason.trim()
        : `${[...part_reasons, ...missing.map((item) => `${item}.`)].join(" ")} 확인되면 COMP 필요 여부가 정해집니다.${cert_reason}`, follow_ups: tasks };
  }
  const kinds = new Set(outs);
  const title = kinds.size === 1 && kinds.has("cn") ? "CN 목록 밖 · 가공 동물성 원료 요건(853/2004 제6조(4)) 확인"
    : kinds.size === 1 && kinds.has("animal") ? "복합식품 아님 · 동물성 제품 요건 별도 확인"
    : kinds.size === 1 && kinds.has("entry") ? "프랑스 최초 입국·EU 판매 조건 아님 · 다른 요건 확인"
    : "이 규칙 범위 밖 · 단위별 별도 요건 확인";
  return { ...none, units, status: "해당 없음", title, follow_ups: tasks,
    reason: `${units.map((unit) => `${unit.name}: ${unit.note}`).join(". ")}. 그래서 ‘상온 보관 불가 복합식품의 COMP’ 규칙은 적용하지 않습니다. ${scope_note}` };
}
