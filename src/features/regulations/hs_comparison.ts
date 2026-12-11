import type { SharedProduct, SharedIngredient } from "../products/share";
import { prepare_for_ai } from "../../lib/sanitize";
import { reviewed_fr_cn } from "./fr_cn_ko";
import { reviewed_sg_guide } from "./sg_hs_lookup";
import type { CustomsCase } from "./hs_customs_cases";

export type OfficialCandidate = { code: string; description: string; detail?: string; unit?: string; ko?: string; detail_ko?: string };
export type ComparisonRow = {
  code: string; status: "우선 검토" | "추가 확인 필요"; official: string;
  label_ko?: string; evidence: string | null; ingredient: string | null; reason: string;
  first_reason?: string;
  short_name?: string;
  composition_check?: string;
  customs_cases?: CustomsCase[];
};
export type Comparison = { rows: ComparisonRow[]; unavailable: boolean; imports_unavailable?: boolean };
const identity_labels = { food_type: "완제품 식품유형", item_name_en: "완제품 영문명" };
type IdentityKey = keyof typeof identity_labels;

export function comparison_facts(product: Pick<SharedProduct, "fields" | "components">) {
  const identity: Partial<Record<IdentityKey, string>> = {};
  for (const [key, id] of [["food_type", "food_type_kr"], ["item_name_en", "name_en"]] as const) {
    const field = product.fields.find(f => f.scope === "product" && f.field === id && f.status === "confirmed" && f.usable);
    const value = field?.value?.trim();
    if (!value || value.length > 160 || /[%％]/.test(value)) continue;
    const checked = prepare_for_ai({ item_type: "food", fields: { [key]: value } });
    if (checked.ok && checked.fields[key] === value && !Object.keys(checked.removed).length) identity[key] = value;
  }
  const ingredients = new Set<string>();
  function collect(nodes: SharedIngredient[]) {
    for (const node of nodes) {
      for (const name of [node.name, node.name_en]) {
        if (name && name.trim().length >= 2 && name.length <= 80 && !/[%％]/.test(name)) ingredients.add(name.trim());
      }
      collect(node.children);
    }
  }
  for (const part of product.components) {
    if (part.id && product.fields.some(f => f.scope === "component" && f.component_id === part.id &&
      f.field === "ingredients" && f.status === "confirmed" && f.usable)) collect(part.ingredients);
  }
  return { identity, ingredients: [...ingredients] };
}

export type CandidateProposal = {
  code: string; status: "match" | "check"; field: "food_type" | "item_name_en" | "none";
  quote: string; condition: "identity" | "composition" | "processing" | "use" | "other";
};
type Facts = ReturnType<typeof comparison_facts>;
export type CompareModel = (identity: Facts["identity"], rows: {code: string; description: string; detail?: string}[]) => Promise<CandidateProposal[]>;

const checks = {
  identity: "완제품 자체가 이 품명에 해당하는지 확인하세요.",
  composition: "공식 품명의 성분·함량 조건을 제품 규격서에서 확인하세요.",
  processing: "완제품의 가공 방법과 최종 형태를 확인하세요.",
  use: "완제품의 용도와 판매 포장 조건을 확인하세요.",
  other: "공식 품명의 구분 조건을 확인할 자료가 더 필요해요.",
};

function normalize_name(value: string, unit?: string) {
  let name = value.trim().toLowerCase();
  const suffix = unit && "(" + unit.toLowerCase() + ")";
  if (suffix && name.endsWith(suffix)) name = name.slice(0, -suffix.length);
  return name.replace(/[\s-]+/g, "");
}

// 모델은 완제품 필드만 본다. 원료명 일치 표시는 모델 판정이 끝난 뒤 서버에서만 추가한다.
export async function compare_candidates(facts: Facts, rows: OfficialCandidate[], model: CompareModel | null, country?: "sg" | "fr"): Promise<Comparison> {
  if (!rows.length) return { rows: [], unavailable: false };
  let unavailable = false;
  const proposals = new Map<string, CandidateProposal>();
  if (Object.keys(facts.identity).length) {
    try {
      if (!model) throw new Error("model_unavailable");
      // 긴 후보 목록도 순서대로 모두 처리하며 응답에서 누락되거나 중복된 코드는 채택하지 않는다.
      for (let i = 0; i < rows.length; i += 12) {
        const batch = rows.slice(i, i + 12).map(({ code, description, detail }) => ({ code, description, detail }));
        const result = await model(facts.identity, batch);
        for (const { code } of batch) {
          const matches = result.filter(p => p.code === code);
          if (matches.length === 1) proposals.set(code, matches[0]);
        }
      }
    } catch {
      unavailable = true;
      proposals.clear();
    }
  }
  const finished_type = facts.identity.food_type?.replace(/\s+/g, "");
  const prepared_type = finished_type === "즉석조리식품" || finished_type === "떡류";
  // 완제품 이름 자체가 추출물·분말 또는 이 행들의 제외 용도를 나타내면 넓은 식품유형만으로 순서를 정하지 않는다.
  const conflicting_form = /\b(?:extract|powder|dough|baking mix)\s*$|\b(?:infant|baby food)\b/i.test(facts.identity.item_name_en ?? "");
  const sg_special_type = country === "sg" && /\b(?:medical foods?|filled milk|so(?:y|ya)[ -]based|young children|baby cereal)\b/i.test(facts.identity.item_name_en ?? "");
  const compared = rows.map<ComparisonRow>(row => {
    const p = proposals.get(row.code);
    const official = row.detail || row.description;
    const quote = p?.quote.trim();
    const valid_quote = !!quote && quote.length >= 3 && !/^(other|others|기타)$/i.test(quote) && official.includes(quote);
    const value = p && p.field !== "none" ? facts.identity[p.field] : undefined;
    // 배합·함량을 수집하지 않으므로 수치 조건이 있는 행을 이름 일치만으로 올리지 않는다.
    const numeric_condition = /%|per cent|percent/i.test(official + " " + row.description);
    const texts = [row.description, row.detail, row.ko, row.detail_ko].filter(Boolean).join(" ").toLowerCase();
    const ingredient = facts.ingredients.find(name => texts.includes(name.toLowerCase())) ?? null;
    // AI가 원료나 상표 일부를 완제품과 연결해도 승격하지 않는다. 공식 품명 전체 또는
    // 그 판본에 대응하는 검토 번역과 완제품 필드가 직접 대응할 때만 우선 표시한다.
    const labels = [official, row.detail ? row.detail_ko : row.ko].filter((label): label is string => !!label)
      .map(label => normalize_name(label, row.unit));
    const direct_identity = !!value && labels.includes(normalize_name(value, row.unit));
    const ambiguous_ingredient = !!ingredient && Object.values(facts.identity)
      .some(name => !labels.includes(normalize_name(name, row.unit)));
    const generic_type = !!value && /^(식품|즉석조리식품|기타가공품|가공식품|food|processed food|food preparation)$/i.test(value);
    const residual = /^(other|others)\b/i.test(row.description.trim());
    const priority = !!(p?.status === "match" && p.condition === "identity" && value && valid_quote &&
      !numeric_condition && !residual && direct_identity && !ambiguous_ingredient && !generic_type);
    const reason = priority ? "확인된 완제품 정보와 공식 품명이 대응해 먼저 검토할 후보예요."
      : !Object.keys(facts.identity).length ? "제품 관리에서 완제품 식품유형 또는 영문 제품명을 확인해 주세요."
      : numeric_condition ? checks.composition
      : ambiguous_ingredient ? "등록된 원료와 품명 일부가 겹쳐요. 완제품 자체의 유형을 확인하세요."
      : residual ? "같은 상위 분류의 다른 후보와 세부 설명의 제외 조건을 확인하세요."
      : checks[valid_quote && p ? p.condition : "identity"];
    const guide = country === "sg" ? reviewed_sg_guide(row)
      : country === "fr" && row.detail ? reviewed_fr_cn({ ...row, detail: row.detail }) : undefined;
    const first_reason = prepared_type && !conflicting_form && !sg_special_type ? guide?.prepared_reason : undefined;
    return { code: row.code, status: priority ? "우선 검토" : "추가 확인 필요",
      official, label_ko: row.ko,
      evidence: priority && value && p && p.field !== "none" ? identity_labels[p.field] + " · " + value : null,
      ingredient, reason, short_name: guide?.short_name, composition_check: guide?.check,
      first_reason: first_reason ? `확인된 완제품 식품유형은 ‘${facts.identity.food_type}’입니다. ${first_reason}` : undefined };
  });
  // 분류 상태를 올리지 않고 먼저 읽을 행만 앞으로 옮긴다. 그룹 안에서는 공식 품목표 순서다.
  if (compared.some(row => row.first_reason)) {
    const order = (row: ComparisonRow) => row.status === "우선 검토" ? 0 : row.first_reason ? 1 : 2;
    compared.sort((a, b) => order(a) - order(b));
  }
  return { unavailable, rows: compared };
}
