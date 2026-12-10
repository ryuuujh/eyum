// 구성품 식별(2026-12-07 분리). 진행 초안(review_draft.ts)과 ③ ‘준비 완료’ 체크의 대상 범위(ready_checks.ts)가 같은 기준을 쓴다.
//   - 구성품 참조(part_refs): 구성품 ID가 있으면 id:{ID}, 없으면 제품 안에서 이름이 하나뿐일 때만 name:{이름}, 그 밖에는 구별할 수 없음(null).
//     배열 순번·화면 번호(1번/2번)·표시명은 쓰지 않는다.
//   - 검토 근거(part_basis): 이름·원재료 트리·원재료와 동물성 원료 칸의 값과 상태를 해시한 값.
//   - 이 파일은 규칙 모듈(sfa_meat_fat·sg_processed_egg·eu_composite)에서도 부르므로 다른 규제 모듈을 가져오지 않는다(순환 참조 방지).
import type { ReviewProduct } from "./screening";

type Part = ReviewProduct["parts"][number];

// 구성품 참조(구성품 순서와 같은 배열). null이면 이 제품 안에서 구별할 수 없는 구성품이다.
export function part_refs(product: Pick<ReviewProduct, "parts">): (string | null)[] {
  const ids = new Map<string, number>();
  const names = new Map<string, number>();
  for (const part of product.parts) {
    if (part.id) ids.set(part.id, (ids.get(part.id) ?? 0) + 1);
    names.set(part.name, (names.get(part.name) ?? 0) + 1);
  }
  return product.parts.map((part) => {
    if (part.id && ids.get(part.id) === 1) return `id:${part.id}`;
    if (!part.id && names.get(part.name) === 1) return `name:${part.name}`;
    return null;
  });
}

// 검토 근거 해시(53비트 FNV 계열 cyrb53). 같은 근거면 같은 값, 원문은 남기지 않는다. 키 순서를 정렬해 응답 형식(필드 순서)에 흔들리지 않게 한다.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
export function hash(text: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
// 칸의 값과 상태만 쓴다(칸 이름·구성품 ID·표시 문구는 응답 형식마다 달라 근거로 보지 않는다).
export const field_basis = (field?: { value?: unknown; status?: unknown } | null) => field ? { value: field.value ?? null, status: field.status ?? null } : null;
// 구성품의 검토 근거: 동물성 원료·육류·유지·가공 원료 질문이 기대는 정보.
export function part_basis(part: Part) {
  return hash(canonical({ name: part.name, tree: part.ingredient_tree ?? null, ingredients: field_basis(part.ingredients), animal: field_basis(part.animal_field) }));
}
export function steam_basis(part: Part) {
  const state = part.steamed;
  return hash(canonical({ kind: state.kind, value: state.kind === "confirmed" ? state.value : null,
    field: "field" in state ? field_basis(state.field) : null }));
}

// 안전 가열 답, 해당 준비 체크, 첨부가 같은 배합·조리 지침을 가리키도록 한다.
// 구성품 ID별 양과 근거를 함께 정렬해 제품 관리에서 순서만 바꿔도 같은 값이 된다.
export function heating_basis(product: ReviewProduct, refs = part_refs(product)) {
  const parts = product.parts.map((part, index) => canonical([
    refs[index], part_basis(part), part.amount, part.unit, part.quantity, part.food_type_kr, steam_basis(part),
  ])).sort();
  return hash(canonical([parts, field_basis(product.storage), field_basis(product.cooking_en)]));
}

// ③ 준비 완료 체크의 대상 식별자(서류의 targets). 구성품 참조와 검토 근거를 함께 쓴다(이름이 같아도 원료 근거가 바뀌면 다른 대상).
// kind는 판정 단위 구분(예: EU COMP의 완제품 whole·봉지 bag). 구별할 수 없는 구성품(ID 없는 동명 구성품)은 unknown_target을 넣는다.
export const unknown_target = "?";
export function ready_targets(product: Pick<ReviewProduct, "parts">, parts: readonly Part[], kind?: string): string[] {
  const refs = part_refs(product);
  const prefix = kind ? `${kind}|` : "";
  return parts.map((part) => {
    const ref = refs[product.parts.indexOf(part)];
    return ref ? `${prefix}${ref}#${part_basis(part)}` : unknown_target;
  });
}
