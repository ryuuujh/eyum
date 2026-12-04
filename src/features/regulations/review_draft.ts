// 규제 검토 진행 초안(계정 × 제품코드 × 수출국)의 저장 형식과 복원. 화면·저장 모듈·시험이 같은 함수를 거친다.
//   - 화면 안의 질문 ID는 구성품 배열 순서(animal_0, sg_meat_fat_1, fr_processed_0 …)로 만든다. 순서는 제품 관리에서 바뀔 수 있으므로
//     저장할 때는 구성품을 안정적인 참조(part)로 바꾼다: 구성품 ID가 있으면 id:{ID}(제품 관리 PR #23 계약), 없으면 제품 안에서 이름이
//     하나뿐일 때만 name:{이름}. 같은 이름 구성품이 여럿이고 ID가 없으면 어느 구성품의 답인지 가를 수 없어 그 답은 저장하지 않는다(skipped).
//   - 국가 공통 답(구성품 원료 animal_*, 증숙 steam)과 국가별 답(sg_*, fr_*)을 나눈다. 초안은 국가마다 1개이고, 공통 답은 모든 초안에 같이 넣는다.
//     복원할 때 공통 답은 가장 최근에 저장된 초안의 것을, 국가별 답·진행 위치는 그 국가 초안의 것을 쓴다(국가 전환 시 공통 답 유지와 같은 동작).
//   - 복원할 때 지금의 제품 관리 정보와 질문 의존성을 다시 적용한다(2026-12-04 보완, 초안 판본 2).
//     · 구성품마다 ‘검토 근거’(이름, 원재료 트리, 원재료·동물성 원료 칸의 값과 상태)를 해시로 저장한다. 지금 근거가 다르면(예: 같은 ID의 소스
//       원재료가 닭기름 → 탈지분유 단독, 동물성 원료 값은 둘 다 ‘있음’) 그 구성품의 답과 그 답에 의존하는 완제품 답(소량 함유, 프랑스 식물성·주된 특성)을 비운다.
//       앱이 원재료 글자를 보고 답을 정하지 않는다. 비운 질문은 최신 제품 정보로 다시 묻고, 답하기 전에는 해당 판정이 ‘판정 대기’다.
//     · 배합(구성품 근거 + 양, 순서 무관)이 바뀌면(구성품 추가·삭제·양 변경) 구성품 답에 의존하는 완제품 답만 다시 묻는다. 순서만 바뀌면 그대로다.
//     · 증숙 답은 그 답을 한 떡 구성품의 참조와 증숙 기록 해시를 함께 저장한다. 지금 질문하는 떡이 같은 구성품이 아니면 다시 묻는다.
//     · 구형 응답에서 이름(name:)으로 저장한 답은 지금 그 이름이 하나뿐이고 근거가 같을 때만 같은 구성품(ID)으로 잇는다.
//     · 저장할 때 비운 답은 초안에 없으므로 되살아나지 않는다. 저장한 결과 이력(review_snapshot.ts)은 이 복원과 무관하게 저장 당시 그대로다.
import type { Country } from "@/lib/workspace_navigation";
import type { Answer, Answers, ReviewProduct, Texts } from "./screening";
import { apply_choice, type ReviewInput } from "./review_input";
import { review_questions, small_amount_question_id } from "./sfa_meat_fat";
import { start_flow, type FlowStage, type ReviewFlow } from "./review_flow";

export type CountryCode = Country["code"];
export const draft_countries: CountryCode[] = ["sg", "fr"];
export const draft_version = 2;

// 안정적인 질문 키. part가 있으면 구성품 질문(q는 질문 종류: animal, sg_meat_fat, fr_processed, fr_cn_code …).
export type DraftKey = { q: string; part?: string };
export type DraftPayload = {
  v: 2;
  answers: (DraftKey & { value: Answer })[];
  texts: (DraftKey & { value: string })[];
  // 저장 당시 구성품별 검토 근거 해시(구성품 참조 → 해시). 복원 때 지금 근거와 비교한다. 원문은 저장하지 않는다.
  parts: Record<string, string>;
  // 증숙 질문을 한 떡 구성품의 증숙 기록 해시(없으면 null)와 배합 해시
  steam: string | null;
  composition: string;
  flow: { reached: FlowStage; view: FlowStage; current: DraftKey | null; index: number };
  // 구성품을 구별할 수 없어 저장하지 못한 답의 수(같은 이름 구성품 · ID 없음)
  skipped: number;
  // 저장 순서(화면이 보낼 때 붙인다): 같은 페이지(client)에서 더 예전 순번의 초안은 DB가 무시한다.
  seq?: number;
  client?: string;
};
export type StoredDraft = { country: CountryCode; draft: unknown; updated_at: string };
// 복원 결과. resumed: 진행한 흔적(답·단계)이 있는 국가 초안과 저장 시각.
// recheck: 다시 확인할 답 수. changed는 제품 정보(구성품 근거·배합)가 바뀌어, unmatched는 어느 구성품의 답인지 확신할 수 없어 비운 답(질문마다 한 번).
export type Recheck = { changed: number; unmatched: number };
export type RestoredReview = {
  input: ReviewInput;
  flows: Partial<Record<CountryCode, ReviewFlow>>;
  resumed: Partial<Record<CountryCode, string>>;
  recheck: Partial<Record<CountryCode, Recheck>>;
};

const stages: FlowStage[] = ["hs", "traits", "result"];
const answer_values: Answer[] = ["yes", "no", "unknown", "managed"];

// 구성품 참조(구성품 순서와 같은 배열). null이면 이 제품 안에서 구별할 수 없는 구성품이다.
export function part_refs(product: Pick<ReviewProduct, "parts">): (string | null)[] {
  const ids = new Map<string, number>();
  const names = new Map<string, number>();
  for (const part of product.parts) {
    if (part.component_id) ids.set(part.component_id, (ids.get(part.component_id) ?? 0) + 1);
    names.set(part.name, (names.get(part.name) ?? 0) + 1);
  }
  return product.parts.map((part) => {
    if (part.component_id && ids.get(part.component_id) === 1) return `id:${part.component_id}`;
    if (!part.component_id && names.get(part.name) === 1) return `name:${part.name}`;
    return null;
  });
}

// 질문 ID가 속한 국가. 공통 답이면 null.
export function id_country(id: string): CountryCode | null {
  return id.startsWith("sg_") ? "sg" : id.startsWith("fr_") ? "fr" : null;
}

// 구성품 질문 ID는 끝이 _{구성품 순번}이다(animal_0, sg_meat_fat_0, fr_processed_0, fr_cn_code_0 …). 완제품·공통 질문 ID는 숫자로 끝나지 않는다.
function split_id(id: string) {
  const match = /^(.+)_(\d+)$/.exec(id);
  return match ? { q: match[1], index: Number(match[2]) } : { q: id, index: null };
}

// 검토 근거 해시(53비트 FNV 계열 cyrb53). 같은 근거면 같은 값, 원문은 남기지 않는다. 키 순서를 정렬해 응답 형식(필드 순서)에 흔들리지 않게 한다.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
function hash(text: string) {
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
type Part = ReviewProduct["parts"][number];
// 칸의 값과 상태만 쓴다(칸 이름·구성품 ID·표시 문구는 응답 형식마다 달라 근거로 보지 않는다).
const field_basis = (field?: { value?: unknown; status?: unknown } | null) => field ? { value: field.value ?? null, status: field.status ?? null } : null;
// 구성품의 검토 근거: 동물성 원료·육류·유지·가공 원료 질문이 기대는 정보.
export function part_basis(part: Part) {
  return hash(canonical({ name: part.name, tree: part.ingredient_tree ?? null, ingredients: field_basis(part.ingredients), animal: field_basis(part.animal_field) }));
}
export function steam_basis(part: Part) {
  const state = part.steamed;
  return hash(canonical({ kind: state.kind, value: state.kind === "confirmed" ? state.value : null,
    field: "field" in state ? field_basis(state.field) : null }));
}
// 배합: 구성품 근거와 양의 묶음(순서 무관). 완제품 소량 함유처럼 구성품 전체에 기대는 답의 근거.
export function composition_basis(product: Pick<ReviewProduct, "parts">) {
  return hash(canonical(product.parts.map((part) => `${part_basis(part)}|${part.amount}|${part.unit}|${part.quantity}`).sort()));
}

function to_key(id: string, refs: (string | null)[], steam_index = -1): DraftKey | null {
  if (id === "steam") {
    const part = steam_index >= 0 ? refs[steam_index] : null;
    return part ? { q: id, part } : null;
  }
  const { q, index } = split_id(id);
  if (index === null) return { q };
  const part = refs[index];
  return part ? { q, part } : null;
}

// 지금 화면의 입력에서 한 국가의 초안을 만든다. 공통 답 + 그 국가의 답·글자 입력 + 그 국가의 진행 위치.
export function encode_draft(product: ReviewProduct, country: CountryCode, input: ReviewInput, flow: ReviewFlow = start_flow): DraftPayload {
  const refs = part_refs(product);
  const steam_index = product.steam_part ? product.parts.indexOf(product.steam_part) : -1;
  let skipped = 0;
  const pick = <T>(record: Partial<Record<string, T>>) => Object.entries(record).flatMap(([id, value]) => {
    if (value === undefined || value === "") return [];
    const owner = id_country(id);
    if (owner && owner !== country) return [];
    const key = to_key(id, refs, steam_index);
    if (!key) { skipped += 1; return []; }
    return [{ ...key, value: value as T }];
  });
  const parts: Record<string, string> = {};
  product.parts.forEach((part, index) => { if (refs[index]) parts[refs[index]!] = part_basis(part); });
  return {
    v: 2, answers: pick(input.answers), texts: pick(input.texts), parts,
    steam: product.steam_part ? steam_basis(product.steam_part) : null, composition: composition_basis(product),
    flow: { reached: flow.reached, view: flow.view, current: flow.current ? to_key(flow.current, refs, steam_index) : null, index: flow.index },
    skipped,
  };
}

function is_key(value: unknown): value is DraftKey {
  const item = value as DraftKey;
  return !!item && typeof item.q === "string" && item.q.length > 0 && (item.part === undefined || typeof item.part === "string");
}

// DB에서 읽은 값을 검사한다. 형식이 다르면(다른 판본·손상) 그 초안은 쓰지 않는다.
// 판본 1(구성품 근거 해시 없음)은 근거를 비교할 수 없어 쓰지 않는다(공유 DB에 적용 전이라 실제 판본 1 초안은 없다).
export function parse_draft(value: unknown): DraftPayload | null {
  const draft = value as DraftPayload;
  if (!draft || typeof draft !== "object" || draft.v !== 2 || !Array.isArray(draft.answers) || !Array.isArray(draft.texts)) return null;
  if (typeof draft.composition !== "string" || !draft.parts || typeof draft.parts !== "object") return null;
  const flow = draft.flow;
  if (!flow || !stages.includes(flow.reached) || !stages.includes(flow.view) || typeof flow.index !== "number") return null;
  return {
    v: 2,
    answers: draft.answers.filter((item) => is_key(item) && answer_values.includes(item.value)),
    texts: draft.texts.filter((item) => is_key(item) && typeof item.value === "string"),
    parts: Object.fromEntries(Object.entries(draft.parts).filter(([, v]) => typeof v === "string")),
    steam: typeof draft.steam === "string" ? draft.steam : null, composition: draft.composition,
    flow: { reached: flow.reached, view: flow.view, current: is_key(flow.current) ? flow.current : null, index: Math.max(0, Math.floor(flow.index)) },
    skipped: typeof draft.skipped === "number" ? draft.skipped : 0,
  };
}

// 진행한 흔적이 있는 초안인지(① 첫 화면 그대로면 ‘이어서 검토’ 안내를 하지 않는다).
export function has_progress(draft: DraftPayload) {
  return draft.answers.length > 0 || draft.texts.length > 0 || draft.flow.reached !== "hs";
}

// 한 답의 의존 답을 비운다(그 답은 그대로 둔다). 답 변경 함수(apply_choice)가 비우는 범위와 같다.
function clear_dependents(input: ReviewInput, id: string): ReviewInput {
  const current = input.answers[id];
  const next = apply_choice(input, id, current === "yes" ? "no" : "yes");
  const answers: Answers = { ...next.answers };
  if (current) answers[id] = current; else delete answers[id];
  return { answers, texts: next.texts };
}

// 지금 제품에서 저장된 구성품 참조를 찾는다.
//   - 같은 참조(id:… 또는 name:…)가 있으면 그 구성품.
//   - 구형 응답(ID 없음)에서 이름이 하나뿐이라 name:으로 저장했는데 지금 응답에 구성품 ID가 생긴 경우: 지금도 그 이름이 하나뿐일 때만
//     같은 구성품으로 본다(검토 근거 해시가 같은지는 뒤에서 따로 본다). 같은 이름이 둘 이상이면 어느 쪽인지 알 수 없어 uncertain.
//   - id:로 저장했는데 지금 그 ID가 없으면: ID 없는 구성품이 있으면(응답 형식이 바뀌었을 수 있음) uncertain, 아니면 삭제된 구성품(gone).
type Resolved = { index: number } | { lost: "gone" | "uncertain" };
function resolver(product: ReviewProduct, refs: (string | null)[]) {
  return (ref: string): Resolved => {
    const index = refs.indexOf(ref);
    if (index >= 0) return { index };
    if (ref.startsWith("name:")) {
      const name = ref.slice(5);
      const same = product.parts.flatMap((part, at) => part.name === name ? [at] : []);
      if (same.length === 1) return { index: same[0] };
      return { lost: same.length ? "uncertain" : "gone" };
    }
    return { lost: product.parts.some((part) => !part.component_id) ? "uncertain" : "gone" };
  };
}

// 구성품 답에 의존하는 완제품 답: 배합(구성품 구성·양)이 바뀌면 다시 확인한다.
const composition_dependents = new Set([small_amount_question_id, "fr_plant", "fr_character"]);

type DraftRead = {
  decode: <T>(items: (DraftKey & { value: T })[], keep: (id: string) => boolean) => Record<string, T>;
  current: string | null;
  changed: number[];          // 검토 근거가 바뀐 구성품(지금 순번)
  uncertain: boolean;         // 어느 구성품인지 확신할 수 없는 답이 있었는지
  composition_changed: boolean;
  dropped: Set<string>;       // 다시 확인할 답(중복 없이): 지금 구성품 순번 기준 q#순번, 찾지 못한 구성품은 q|참조, 완제품 답은 q
  unmatched: Set<string>;
};

function read_one(product: ReviewProduct, refs: (string | null)[], draft: DraftPayload): DraftRead {
  const resolve = resolver(product, refs);
  const now_composition = composition_basis(product);
  const composition_changed = draft.composition !== now_composition;
  const changed = new Set<number>();
  const status = new Map<string, Resolved & { changed?: boolean }>();
  const look = (ref: string) => {
    let found = status.get(ref);
    if (!found) {
      const resolved = resolve(ref);
      found = "index" in resolved ? { ...resolved, changed: draft.parts[ref] !== part_basis(product.parts[resolved.index]) } : resolved;
      if ("index" in found && found.changed) changed.add(found.index);
      status.set(ref, found);
    }
    return found;
  };
  const dropped = new Set<string>();
  const unmatched = new Set<string>();
  let uncertain = false;
  const steam_index = product.steam_part ? product.parts.indexOf(product.steam_part) : -1;
  const to_id = (item: DraftKey): string | null => {
    if (!item.part) {
      if (item.q === "steam") { unmatched.add("steam"); return null; }   // 구성품이 없는 증숙 답(이전 형식): 주인을 알 수 없다
      if (composition_changed && composition_dependents.has(item.q)) { dropped.add(item.q); return null; }
      return item.q;
    }
    const found = look(item.part);
    if ("lost" in found) {
      if (found.lost === "uncertain") { uncertain = true; unmatched.add(`${item.q}|${item.part}`); }
      return null;
    }
    if (item.q === "steam") {
      // 증숙 답은 그 답을 한 떡 구성품의 것이다. 지금 질문하는 떡이 그 구성품이고 증숙 기록이 그대로일 때만 되돌린다.
      if (found.index !== steam_index) { unmatched.add("steam"); return null; }
      if (found.changed || draft.steam !== steam_basis(product.parts[found.index])) { dropped.add("steam"); return null; }
      return "steam";
    }
    if (found.changed) { dropped.add(`${item.q}#${found.index}`); return null; }
    return `${item.q}_${found.index}`;
  };
  const decode = <T>(items: (DraftKey & { value: T })[], keep: (id: string) => boolean) => {
    const record: Record<string, T> = {};
    for (const item of items) {
      const id = to_id(item);
      if (id && keep(id)) record[id] = item.value;
    }
    return record;
  };
  const current_key = draft.flow.current;
  let current: string | null = null;
  if (current_key) {
    if (!current_key.part) current = current_key.q;
    else {
      const found = look(current_key.part);
      current = "index" in found ? `${current_key.q}_${found.index}` : null;
    }
  }
  // 저장된 모든 구성품 참조의 근거를 본다(답이 없는 구성품이라도 근거가 바뀌었으면 그 구성품에 의존하는 답을 다시 확인한다).
  for (const ref of Object.keys(draft.parts)) look(ref);
  return { decode, current, changed: [...changed], get uncertain() { return uncertain; }, composition_changed, dropped, unmatched };
}

// 같은 제품의 국가별 초안을 지금 제품 정보에 맞춰 화면 입력과 진행 위치로 되돌린다.
// 검토 근거가 바뀐 구성품의 답과 그 답에 의존하는 완제품 답, 어느 구성품인지 확신할 수 없는 답만 비우고(다시 묻기),
// 그 밖의 답은 그대로 되돌린다. 비운 답이 있으면 그 국가는 ②의 첫 재확인 질문을 연다.
export function restore_drafts(product: ReviewProduct, stored: StoredDraft[]): RestoredReview {
  const refs = part_refs(product);
  const drafts = stored
    .map((row) => ({ country: row.country, updated_at: row.updated_at, draft: parse_draft(row.draft) }))
    .filter((row): row is { country: CountryCode; updated_at: string; draft: DraftPayload } => !!row.draft && draft_countries.includes(row.country))
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const restored: RestoredReview = { input: { answers: {}, texts: {} }, flows: {}, resumed: {}, recheck: {} };
  if (!drafts.length) return restored;

  // 공통 답: 가장 최근 초안의 것. 지금 제품 관리가 확인한 구성품의 동물성 원료 답은 제품 관리 값이 우선하므로 지운다.
  const latest = drafts[drafts.length - 1].draft;
  const latest_read = read_one(product, refs, latest);
  const common_answers: Answers = latest_read.decode(latest.answers, (id) => id_country(id) === null);
  for (const part of product.parts) if (part.animal) delete common_answers[part.question_id];
  const common_dropped = new Set([...latest_read.dropped].filter((key) => id_country(key) === null));
  const common_unmatched = new Set([...latest_read.unmatched].filter((key) => id_country(key) === null));

  const answers: Answers = { ...common_answers };
  const texts: Texts = {};
  const reviews: { country: CountryCode; draft: DraftPayload; current: string | null; dropped: Set<string>; unmatched: Set<string> }[] = [];
  for (const { country, updated_at, draft } of drafts) {
    const read = draft === latest ? latest_read : read_one(product, refs, draft);
    const own_answers = read.decode(draft.answers, (id) => id_country(id) === country);
    const own_texts = read.decode(draft.texts, (id) => id_country(id) === country);
    const then_common = read.decode(draft.answers, (id) => id_country(id) === null);
    let local: ReviewInput = { answers: { ...common_answers, ...own_answers }, texts: own_texts };
    const before = { ...local.answers };
    // 의존 답 비우기: 검토 근거가 바뀐 구성품, 그리고 이 국가 초안을 저장할 때의 동물성 원료 답과 지금 공통 답이 다른 구성품.
    const touched = new Set(read.changed);
    product.parts.forEach((part, index) => {
      if (!part.animal && then_common[part.question_id] !== common_answers[part.question_id]) touched.add(index);
    });
    for (const index of touched) local = clear_dependents(local, product.parts[index].question_id);
    const dropped = new Set([...read.dropped, ...common_dropped]);
    const unmatched = new Set([...read.unmatched, ...common_unmatched]);
    for (const id of Object.keys(before)) if (before[id] !== undefined && local.answers[id] === undefined) dropped.add(dedupe_key(id));
    // 어느 구성품인지 확신할 수 없는 답이 있으면 그 답에 의존할 수 있는 완제품 답도 다시 확인한다(확신할 수 없음으로 센다).
    //   - 복원할 때 확신할 수 없게 된 답(uncertain)과, 저장할 때부터 주인을 가를 수 없어 빼 둔 답(skipped, ID 없는 동명 구성품) 모두.
    if (read.uncertain || latest_read.uncertain || draft.skipped > 0 || latest.skipped > 0) {
      const kept = { ...local.answers };
      local = without_answers(local, composition_dependents);
      for (const id of Object.keys(kept)) if (local.answers[id] === undefined && !dropped.has(dedupe_key(id))) unmatched.add(dedupe_key(id));
    }
    for (const id of unmatched) dropped.delete(id);
    for (const [id, value] of Object.entries(local.answers)) if (id_country(id) === country) answers[id] = value;
    for (const [id, value] of Object.entries(local.texts)) if (id_country(id) === country) texts[id] = value;
    restored.flows[country] = { reached: draft.flow.reached, view: draft.flow.view, current: read.current, index: draft.flow.index };
    if (has_progress(draft)) restored.resumed[country] = updated_at;
    reviews.push({ country, draft, current: read.current, dropped, unmatched });
  }
  // 국가별 재확인 건수(질문 하나는 한 번만 센다). 다른 국가 질문은 그 국가에서만 센다.
  for (const { country, draft, dropped, unmatched } of reviews) {
    const mine = (key: string) => { const owner = id_country(key); return owner === null || owner === country; };
    const changed = [...dropped].filter(mine).length;
    const unknown = [...unmatched].filter(mine).length + draft.skipped;
    if (changed || unknown) restored.recheck[country] = { changed, unmatched: unknown };
    // 다시 확인할 답이 있으면 최신 제품 정보로 ②를 열고 첫 미답 질문으로 간다(① 첫 화면 그대로였던 국가는 그대로).
    const flow = restored.flows[country]!;
    if ((changed || unknown) && flow.reached !== "hs") {
      const questions = review_questions(product, country, answers);
      const at = questions.findIndex((question) => answers[question.id] === undefined);
      if (at >= 0) restored.flows[country] = { ...flow, view: "traits", current: questions[at].id, index: at };
    }
  }
  restored.input = { answers, texts };
  return restored;
}

function without_answers(input: ReviewInput, ids: Set<string>): ReviewInput {
  if (![...ids].some((id) => id in input.answers)) return input;
  const answers: Answers = { ...input.answers };
  for (const id of ids) delete answers[id];
  return { answers, texts: input.texts };
}

// 재확인 건수의 중복 없는 키: 구성품 질문은 q#지금 순번, 완제품 질문은 질문 ID
function dedupe_key(id: string) {
  const { q, index } = split_id(id);
  return index === null ? q : `${q}#${index}`;
}

// ‘새 검토 시작’(현재 국가): 그 국가의 답·글자 입력과 진행 위치를 비운다. 공통 답(구성품 원료·증숙)은 다른 국가 검토가 진행 중이면
// 그 검토가 쓰므로 남기고, 다른 국가 검토가 없으면 함께 비운다. 저장해 둔 결과 이력은 바꾸지 않는다.
export function restart_country(input: ReviewInput, country: CountryCode, other_active: boolean): ReviewInput {
  const keep = (id: string) => id_country(id) ? id_country(id) !== country : other_active;
  const answers: Answers = {};
  const texts: Texts = {};
  for (const [id, value] of Object.entries(input.answers)) if (keep(id)) answers[id] = value;
  for (const [id, value] of Object.entries(input.texts)) if (keep(id)) texts[id] = value;
  return { answers, texts };
}
