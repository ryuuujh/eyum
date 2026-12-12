import type { SharedProduct, SharedIngredient } from "../products/share";
import { prepare_for_ai } from "../../lib/sanitize";
import { reviewed_fr_cn } from "./fr_cn_ko";
import { reviewed_sg_guide } from "./sg_hs_lookup";
import type { CustomsCase } from "./hs_customs_cases";
import { positive_phrase, verified_conditions, type HsCondition } from "./hs_conditions";
import { related_product_type } from "./hs_product_terms";

export type OfficialCandidate = { code: string; description: string; detail?: string; unit?: string; ko?: string; detail_ko?: string };
export type ComparisonRow = {
  code: string; status: "우선 검토" | "추가 확인 필요"; official: string;
  label_ko?: string; evidence: string | null; ingredient: string | null; reason: string;
  first_reason?: string;
  short_name?: string;
  composition_check?: string;
  conditions?: HsCondition[];
  description?: string;
  detail_ko?: string;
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
  code: string; status: "match" | "review" | "check"; field: IdentityKey | "none";
  product_quote: string; quote: string; conditions: HsCondition[];
};
type Facts = ReturnType<typeof comparison_facts>;
export type CompareModel = (identity: Facts["identity"], rows: {code: string; description: string; detail?: string}[]) => Promise<CandidateProposal[]>;

function normalize_name(value: string, unit?: string) {
  let name = value.trim().toLowerCase();
  const suffix = unit && "(" + unit.toLowerCase() + ")";
  if (suffix && name.endsWith(suffix)) name = name.slice(0, -suffix.length);
  return name.replace(/[\s-]+/g, "");
}

const generic = /^(?:other|others|기타|식품|즉석조리식품|기타가공품|가공식품|food|processed food|(?:other )?(?:food )?preparations?|products?|goods|mixtures?)$/i;

function supports_type(p: CandidateProposal, value: string, facts: Facts) {
  const product = p.product_quote.trim();
  const phrase = p.quote.trim();
  if (generic.test(product) || generic.test(value)) return false;
  // 원료만 지목하거나 원료와 완제품 유형이 충돌하면 AI가 대조를 제안해도 보류한다.
  const named_ingredient = facts.ingredients.some(item => [phrase, product].some(
    text => normalize_name(item) === normalize_name(text)));
  if (named_ingredient && (normalize_name(value) !== normalize_name(phrase) ||
    Object.values(facts.identity).some(name => normalize_name(name) !== normalize_name(value)))) return false;
  if (p.field === "food_type") return product === value;
  // 영문명 중 'Malt extract rice cakes'의 'Malt extract'처럼 다른 제품을 수식하는 말은 제외한다.
  const words = (s: string) => s.toLowerCase().match(/[a-z]+/g)?.map(w => w.replace(/s$/, "")) ?? [];
  const name = value.split(/\b(?:with|containing|flavou?red with)\b/i)[0].replace(/\s*\d+(?:\.\d+)?\s*(?:kg|g|ml|l)$/i, "");
  const head = words(name).at(-1);
  const registered = words(product);
  const tariff = words(phrase);
  // 둘 다 sauce로 끝난다고 해서 Fish sauce를 Chilli sauce와 연결하지 않는다.
  return !!head && head === registered.at(-1) && tariff.includes(head) &&
    (registered.every(word => tariff.includes(word)) || tariff.every(word => registered.includes(word)));
}

const batch_size = 10;
const concurrent_batches = 3;

// 같은 제품명이 가격 경계의 양쪽에서 각각 세부 품명과 상위 품명으로 나올 수 있다.
// 예: Lemon juice(이하)와 Single citrus fruit juice(초과). 다른 수치나 단위는 묶지 않는다.
function opposite_prices(a: ComparisonRow, b: ComparisonRow) {
  const price = (row: ComparisonRow) => row.conditions?.map(c =>
    /([<>]=?)\s*(\d+(?:[.,]\d+)?\s*€\s+per\s+\d+\s*kg)\b/i.exec(c.quote)).find(Boolean);
  const x = price(a);
  const y = price(b);
  return x && y && normalize_name(x[2]) === normalize_name(y[2]) &&
    ((x[1][0] !== y[1][0]) && (x[1].length !== y[1].length));
}

export function comparison_timeout_ms(count: number) {
  return count > batch_size * concurrent_batches ? 105000 : 45000;
}

async function collect_proposals(facts: Facts, rows: OfficialCandidate[], model: CompareModel | null) {
  const proposals = new Map<string, CandidateProposal>();
  let unavailable = false;
  if (!Object.keys(facts.identity).length) return { proposals, unavailable };
  if (!model) return { proposals, unavailable: true };
  // 전체 후보를 한 번씩만 요청한다. 느린 한 묶음 때문에 앞서 검증한 다른 결과를 버리지 않는다.
  let next = 0;
  async function worker(compare: CompareModel) {
    while (next < rows.length) {
      const batch = rows.slice(next, next + batch_size).map(({ code, description, detail }) => ({ code, description, detail }));
      next += batch_size;
      try {
        const result = await compare(facts.identity, batch);
        for (const { code } of batch) {
          const matches = result.filter(p => p.code === code);
          if (matches.length === 1) proposals.set(code, matches[0]);
          else unavailable = true;
        }
      } catch {
        unavailable = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrent_batches, Math.ceil(rows.length / batch_size)) }, () => worker(model)));
  return { proposals, unavailable };
}

// 모델은 완제품 필드만 본다. 원료명 일치 표시는 모델 판정이 끝난 뒤 서버에서만 추가한다.
export async function compare_candidates(facts: Facts, rows: OfficialCandidate[], model: CompareModel | null, country?: "sg" | "fr"): Promise<Comparison> {
  if (!rows.length) return { rows: [], unavailable: false };
  const { proposals, unavailable } = await collect_proposals(facts, rows, model);
  const finished_type = facts.identity.food_type?.replace(/\s+/g, "");
  const prepared_type = finished_type === "즉석조리식품" || finished_type === "떡류";
  // 완제품 이름 자체가 추출물·분말 또는 이 행들의 제외 용도를 나타내면 넓은 식품유형만으로 순서를 정하지 않는다.
  const conflicting_form = /\b(?:extract|powder|dough|baking mix)\s*$|\b(?:infant|baby food)\b/i.test(facts.identity.item_name_en ?? "");
  const sg_special_type = country === "sg" && /\b(?:medical foods?|filled milk|so(?:y|ya)[ -]based|young children|baby cereal)\b/i.test(facts.identity.item_name_en ?? "");
  const related_reasons = new Map<string, string>();
  const compared = rows.map<ComparisonRow>(row => {
    const p = proposals.get(row.code);
    const official = row.detail || row.description;
    const value = p && p.field !== "none" ? facts.identity[p.field] : undefined;
    const { conditions, invalid, incomplete } = verified_conditions([official, row.description], p?.conditions ?? []);
    if (p && incomplete) {
      conditions.push({ kind: "other", check_ko: "원문에서 수치·제외 조건을 직접 확인하세요.", quote: incomplete });
    }
    const valid_pair = !!(p && value && !invalid && !generic.test(p.quote.trim()) &&
      positive_phrase(official, p.quote.trim()) && positive_phrase(value, p.product_quote.trim()));
    // 배합·함량을 수집하지 않으므로 수치 조건이 있는 행을 이름 일치만으로 올리지 않는다.
    const numeric_condition = /%|per cent|percent/i.test(official + " " + row.description);
    const restricted = numeric_condition || /\d|\b(?:excl|excluding|except|other than|not|without)\b/i.test(official + " " + row.description);
    const texts = [row.description, row.detail, row.ko, row.detail_ko].filter(Boolean).join(" ").toLowerCase();
    const ingredient = facts.ingredients.find(name => texts.includes(name.toLowerCase())) ?? null;
    // AI가 원료나 상표 일부를 완제품과 연결해도 승격하지 않는다. 공식 품명 전체 또는
    // 그 판본에 대응하는 검토 번역과 완제품 필드가 직접 대응할 때만 우선 표시한다.
    const labels = [official, row.detail ? row.detail_ko : row.ko].filter((label): label is string => !!label)
      .map(label => normalize_name(label, row.unit));
    const direct_identity = !!value && labels.includes(normalize_name(value, row.unit));
    const ambiguous_ingredient = !!ingredient && Object.values(facts.identity)
      .some(name => !labels.includes(normalize_name(name, row.unit)));
    const residual = /^(other|others)\b/i.test(row.description.trim());
    const priority = !!(p?.status === "match" && value && valid_pair && !generic.test(value) &&
      !restricted && !conditions.length && !residual && direct_identity && !ambiguous_ingredient);
    // 식품 종류만 대조된 경우는 우선 검토로 판정하지 않고 먼저 볼 순서와 근거만 제공한다.
    const can_review = !priority && p && p.status !== "check" && value && valid_pair && !incomplete && (!restricted || conditions.length > 0);
    const reason = priority ? "확인된 완제품 정보와 공식 품명이 대응해 먼저 검토할 후보예요."
      : !Object.keys(facts.identity).length ? "제품 관리에서 완제품 식품유형 또는 영문 제품명을 확인해 주세요."
      : ambiguous_ingredient ? "등록된 원료와 품명 일부가 겹쳐요. 완제품 자체의 유형을 확인하세요."
      : residual ? "같은 상위 분류의 다른 후보와 세부 설명의 제외 조건을 확인하세요."
      : numeric_condition ? "공식 품명의 성분·함량 조건을 제품 규격서에서 확인하세요."
      : "완제품 자체가 이 품명에 해당하는지 확인하세요.";
    const guide = country === "sg" ? reviewed_sg_guide(row)
      : country === "fr" && row.detail ? reviewed_fr_cn({ ...row, detail: row.detail }) : undefined;
    const prepared_reason = prepared_type && !conflicting_form && !sg_special_type ? guide?.prepared_reason : undefined;
    let first_reason: string | undefined;
    if (prepared_reason) {
      first_reason = `확인된 완제품 식품유형은 ‘${facts.identity.food_type}’입니다. ${prepared_reason}`;
    } else if (can_review && p.field !== "none" && supports_type(p, value, facts)) {
      first_reason = normalize_name(value) === normalize_name(p.quote)
        ? `‘${value}’가 ${identity_labels[p.field]}과 공식 품명에 모두 나와요.`
        : `${identity_labels[p.field]} ‘${value}’와 공식 품명의 ‘${p.quote.trim()}’가 같은 제품군을 가리켜요.`;
    } else if (can_review && !unavailable && !ingredient && p.status === "review" && p.field === "item_name_en" &&
      facts.identity.food_type && related_product_type(facts.identity.food_type, value, p.product_quote, p.quote, official)) {
      related_reasons.set(row.code, `완제품 유형과 영문명(${facts.identity.food_type} · ${p.product_quote.trim()})을 바탕으로 공식 품명 ‘${p.quote.trim()}’과 먼저 대조해요.`);
    }
    return { code: row.code, status: priority ? "우선 검토" : "추가 확인 필요",
      official, label_ko: row.ko, detail_ko: row.detail_ko,
      description: row.detail && row.description !== row.detail ? row.description : undefined,
      evidence: priority && value && p && p.field !== "none" ? identity_labels[p.field] + " · " + value : null,
      ingredient, reason, short_name: guide?.short_name, composition_check: guide?.check, first_reason,
      conditions: !guide?.check && conditions.length ? conditions : undefined };
  });
  // 전부 제안했다면 일부 행의 검증 실패를 후보 선별로 오해하지 않게 한다.
  if (related_reasons.size && rows.some(row => proposals.get(row.code)?.status === "check")) {
    const direct = compared.filter(row => row.first_reason || row.status === "우선 검토");
    for (const row of compared) {
      const reason = related_reasons.get(row.code);
      if (!reason) continue;
      const product_quote = proposals.get(row.code)?.product_quote;
      // 직접 대응하는 후보가 이미 있으면 같은 완제품의 반대쪽 가격 구간만 보완한다.
      const compatible = direct.every(item => {
        const other = proposals.get(item.code);
        return item.status === "추가 확인 필요" && other?.field === "item_name_en" &&
          other.product_quote === product_quote && opposite_prices(item, row);
      });
      if (compatible) row.first_reason = reason;
    }
  }
  // 분류 상태를 올리지 않고 먼저 읽을 행만 앞으로 옮긴다. 그룹 안에서는 공식 품목표 순서다.
  if (compared.some(row => row.first_reason)) {
    const order = (row: ComparisonRow) => row.status === "우선 검토" ? 0 : row.first_reason ? 1 : 2;
    compared.sort((a, b) => order(a) - order(b));
  }
  return { unavailable, rows: compared };
}
