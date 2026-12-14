// 규제 검토 진행 초안(계정 × 제품코드 × 수출국)의 저장 형식과 복원. 화면·저장 모듈·시험이 같은 함수를 거친다.
//   - 화면 질문 ID는 제품 관리 PR #23의 생성 함수가 만든다: 구성품 ID가 있으면 animal_<ID>·sg_meat_fat_<ID>·fr_cn_code_<ID> …, 없으면 끝이
//     구성품 순번이다. 증숙은 대상 떡이 하나면 steam, 여럿이면 steam_question_id()의 구성품별 ID다.
//     저장할 때는 ‘질문 종류(q) + 구성품 참조(part)’로 바꾼다. 변환은 양방향 모두 지금 제품의 구성품마다 그 생성 함수로 만든 표를 쓴다
//     (part_question_ids). 질문 ID의 끝 글자·표시 번호(1번/2번)·지금 배열 위치로 답의 주인을 추정하지 않는다.
//     구성품 참조: 구성품 ID가 있으면 id:{ID}, 없으면 제품 안에서 이름이 하나뿐일 때만 name:{이름}. 같은 이름 구성품이 여럿이고 ID가 없으면
//     어느 구성품의 답인지 가를 수 없어 그 답은 저장하지 않는다(skipped).
//   - 국가 공통 답(구성품 원료 animal_*, 증숙 steam)과 국가별 답(sg_*, fr_*)을 나눈다. 초안은 국가마다 1개이고, 공통 답은 모든 초안에 같이 넣는다.
//     복원할 때 공통 답은 가장 최근에 저장된 초안의 것을, 국가별 답·진행 위치는 그 국가 초안의 것을 쓴다(국가 전환 시 공통 답 유지와 같은 동작).
//   - 복원할 때 지금의 제품 관리 정보와 질문 의존성을 다시 적용한다(2026-12-04 보완, 초안 판본 2).
//     · 구성품마다 ‘검토 근거’(이름, 원재료 트리, 원재료·동물성 원료 칸의 값과 상태)를 해시로 저장한다. 지금 근거가 다르면(예: 같은 ID의 소스
//       원재료가 닭기름 → 탈지분유 단독, 동물성 원료 값은 둘 다 ‘있음’) 그 구성품의 답과 그 답에 의존하는 완제품 답(소량 함유, 프랑스 식물성·주된 특성)을 비운다.
//       앱이 원재료 글자를 보고 답을 정하지 않는다. 비운 질문은 최신 제품 정보로 다시 묻고, 답하기 전에는 해당 판정이 ‘판정 대기’다.
//     · 배합(구성품 근거 + 양, 순서 무관)이 바뀌면(구성품 추가·삭제·양 변경) 구성품 답에 의존하는 완제품 답만 다시 묻는다. 순서만 바뀌면 그대로다.
//     · 증숙 답은 그 답을 한 떡 구성품의 참조로 저장하고, 대상 떡마다 증숙 기록 해시(steams)를 둔다. 복원할 때 그 구성품이 지금도 증숙
//       대상이고 기록이 같을 때만 지금의 증숙 질문 ID(대상 1개 steam · 여러 개 구성품별)로 잇는다(대상이 1개↔2개로 바뀌어도 같은 규칙).
//     · 구성품 참조 없이 질문 종류·순번만 남은 답, ID 없는 동명 구성품의 답, 지금 없는 ID의 답(삭제·같은 이름의 새 ID로 교체)은 잇지 않는다.
//       삭제·교체된 구성품이 있으면 배합이 바뀐 것으로 보고 완제품 답도 다시 묻는다. stale_answer_ids(screening.ts)는 이 변환에 쓰지 않는다.
//     · 구형 응답에서 이름(name:)으로 저장한 답은 지금 그 이름이 하나뿐이고 근거가 같을 때만 같은 구성품(ID)으로 잇는다.
//     · 저장할 때 비운 답은 초안에 없으므로 되살아나지 않는다. 저장한 결과 이력(review_snapshot.ts)은 이 복원과 무관하게 저장 당시 그대로다.
//   - 2026-12-05 보완(선택 필드, 판본 2 그대로): shown = 답할 때 화면에 보인 질문 문구(답과 같은 키), flow.trail = ②에서 질문을 연 순서.
//     복원할 때 문구는 복원된 답이 있는 질문에만 잇는다(비운 답의 문구는 버린다). 두 필드가 없는 예전 초안은 문구 기록 없음·방문 기록 없음으로 연다
//     (기록되지 않은 AI 문구를 추정해 채우지 않는다).
//   - 2026-12-06 보완(선택 필드): shown[].template = 대상 자리를 비운 AI 문장. text(답한 순간의 문장)는 순서가 바뀌어도 그대로 저장·복원하고,
//     편집 화면 제목만 template + 지금 구성품 번호로 다시 만든다. template이 없는 기록은 그대로 열린다.
//   - 2026-12-07 보완(선택 필드, 판본 2 그대로): ready = ③에서 ‘준비 완료’로 체크한 서류 키(ready_checks.ts). 국가별 초안마다 따로이고
//     공통 답처럼 다른 국가 초안에 복사하지 않는다. 없으면(예전 초안·전부 해제) 미체크로 연다. 제품 정보가 바뀌어 답을 다시 묻는 경우에도
//     체크는 그대로 둔다(판정이 ‘필수’가 아니게 된 항목은 화면·결과 저장에 보이지 않을 뿐 지우지 않는다).
//     단, 대상 구성품·봉지가 정해지는 서류는 기록에 대상 범위가 있어 복원한 답으로 대상이 달라졌으면 그 기록만 잇지 않는다(ready_checks.ts).
import type { Country } from "@/lib/workspace_navigation";
import type { Answer, Answers, ReviewProduct, Texts } from "./screening";
import { apply_choice, keep_shown, recorded_wording, type ReviewInput, type Shown, type ShownWording } from "./review_input";
import { meat_fat_question_id, review_questions, small_amount_question_id } from "./sfa_meat_fat";
import { fr_ids, fr_part_question_ids, fr_product_question_ids, restored_entry_choice } from "./eu_composite";
import { steam_question_id } from "./screening";
import { sg_facts, sg_heating_purpose } from "./sg_rules";
import { start_flow, type FlowStage, type ReviewFlow } from "./review_flow";
import { parse_ready, prune_for, type ReadyKeys } from "./ready_checks";
import { canonical, hash, heating_basis, part_basis, part_refs, steam_basis } from "./part_identity";
import { draft_hs_candidates, read_hs_notes, type HsReviewNote } from "./hs_review_notes";

export { part_basis, part_refs, steam_basis };

export type CountryCode = Country["code"];
export const draft_countries: CountryCode[] = ["sg", "fr"];
export const draft_version = 2;

// 안정적인 질문 키. part가 있으면 구성품 질문(q는 질문 종류: animal, sg_meat_fat, fr_processed, fr_cn_code …).
export type DraftKey = { q: string; part?: string };
export type DraftPayload = {
  v: 2;
  answers: (DraftKey & { value: Answer })[];
  texts: (DraftKey & { value: string })[];
  // 답할 때 보인 질문 문구(2026-12-05 보완, 없으면 예전 초안)
  shown?: (DraftKey & ShownWording)[];
  // 저장 당시 구성품별 검토 근거 해시(구성품 참조 → 해시). 복원 때 지금 근거와 비교한다. 원문은 저장하지 않는다.
  parts: Record<string, string>;
  // 증숙 기록 해시. steam: 첫 증숙 대상 떡(5c6b1e8 형식, 대상이 하나라고 가정하던 때), steams: 증숙 대상 떡의 참조 → 해시(대상이 여럿일 수 있음)
  steam: string | null;
  steams?: Record<string, string>;
  composition: string;
  // 싱가포르 안전 가열 답을 남길 때만 저장하는 제품 규격 근거 해시.
  heating_basis?: string;
  // 구성품 참조 → ‘양|단위|수량’(2026-12-04 보완). 같은 근거의 동명 구성품끼리 양을 맞바꿔도 배합 변화를 잡는다. 없으면 예전 v2 초안.
  amounts?: Record<string, string>;
  flow: { reached: FlowStage; view: FlowStage; current: DraftKey | null; index: number; trail?: DraftKey[] };
  // ③ ‘준비 완료’로 체크한 서류 키(2026-12-07 보완, 정렬). 없으면 미체크(예전 초안 포함).
  ready?: string[];
  hs_notes?: HsReviewNote[];
  // 구성품을 구별할 수 없어 저장하지 못한 답의 수(같은 이름 구성품 · ID 없음)
  skipped: number;
  // 저장 순서(화면이 보낼 때 붙인다): 같은 페이지(client)에서 더 예전 순번의 초안은 DB가 무시한다.
  seq?: number;
  client?: string;
  // 이 창이 읽은 초안의 버전. 처음 만드는 경우에만 null이다.
  base_revision?: string | null;
};
export type StoredDraft = { country: CountryCode; draft: unknown; updated_at: string; revision?: string | null };

// 미전송 입력은 처음 읽었던 버전과 함께 복원한다. 새로 조회한 버전만 붙이면 다른 창의 편집을 덮게 된다.
export function draft_sources(loaded: StoredDraft[], unsent: (country: CountryCode) => DraftPayload | undefined) {
  const rows: StoredDraft[] = [];
  const bases = new Map<CountryCode, string | null>();
  for (const country of draft_countries) {
    const pending = unsent(country);
    const saved = loaded.find(row => row.country === country);
    if (pending) {
      rows.push({ country, draft: pending, updated_at: new Date().toISOString() });
      bases.set(country, pending.base_revision ?? null);
    } else if (saved) {
      rows.push(saved);
      bases.set(country, saved.revision ?? null);
    }
  }
  return { rows, bases };
}
// 복원 결과. resumed: 진행한 흔적(답·단계)이 있는 국가 초안과 저장 시각.
// recheck: 다시 확인할 답 수. changed는 제품 정보(구성품 근거·배합)가 바뀌어, unmatched는 어느 구성품의 답인지 확신할 수 없어 비운 답(질문마다 한 번).
export type Recheck = { changed: number; unmatched: number };
export type ReadyByCountry = Partial<Record<CountryCode, ReadyKeys>>;
export type NotesByCountry = Partial<Record<CountryCode, HsReviewNote[]>>;
export type RestoredReview = {
  input: ReviewInput;
  flows: Partial<Record<CountryCode, ReviewFlow>>;
  // 국가별 ‘준비 완료’ 체크(지금 답으로 대상이 바뀐 서류의 기록을 뺀 값)
  ready: ReadyByCountry;
  hs_notes?: NotesByCountry;
  // 위 정리로 기록이 빠진 국가의 초안 값(DB에 있던 그대로). remember_loaded가 이 값을 ‘알고 있는 초안’으로 둬,
  // 다음 자동 임시 저장이 사용자 입력 없이 정리된 초안을 그 국가에만 한 번 보낸다. 빠진 기록이 없는 국가는 넣지 않는다.
  ready_loaded?: ReadyByCountry;
  resumed: Partial<Record<CountryCode, string>>;
  recheck: Partial<Record<CountryCode, Recheck>>;
};

const stages: FlowStage[] = ["hs", "traits", "result"];
const answer_values: Answer[] = ["yes", "no", "unknown", "managed"];


// 질문 ID가 속한 국가. 공통 답이면 null.
export function id_country(id: string): CountryCode | null {
  return id.startsWith("sg_") ? "sg" : id.startsWith("fr_") ? "fr" : null;
}

type Part = ReviewProduct["parts"][number];
// 배합: 구성품 근거와 양의 묶음(순서 무관). 완제품 소량 함유처럼 구성품 전체에 기대는 답의 근거.
//   근거만으로 묶으므로 근거가 같은 구성품(이름·원재료·확인값이 같은 동명 구성품)끼리 양을 맞바꾸면 같은 값이 된다. 그래서 구성품별 양(amounts)을 따로 둔다.
export function composition_basis(product: Pick<ReviewProduct, "parts">) {
  return hash(canonical(product.parts.map((part) => `${part_basis(part)}|${part.amount}|${part.unit}|${part.quantity}`).sort()));
}
const amount_of = (part: Part) => `${part.amount}|${part.unit}|${part.quantity}`;
// 근거가 같은 구성품끼리 양·단위·수량이 서로 다른지(예전 배합 해시로는 어느 쪽이 몇 g인지 가를 수 없다).
// 근거가 같아도 양·단위·수량까지 모두 같으면 누가 어느 양이든 배합이 같으므로, 예전 배합 해시가 일치하면 확인된 것으로 본다.
const twins_differ = (product: ReviewProduct) => {
  const seen = new Map<string, string>();
  return product.parts.some((part) => {
    const basis = part_basis(part);
    const amount = seen.get(basis);
    if (amount === undefined) { seen.set(basis, amount_of(part)); return false; }
    return amount !== amount_of(part);
  });
};

// 구성품 한 개의 질문 종류 → 지금 화면의 질문 ID. 모두 #23의 ID 생성 함수로 만든다. 증숙은 지금 증숙 대상인 떡만 있다.
// 싱가포르 가공란 규칙의 구성품 질문 종류(sg_egg, sg_egg_item, sg_egg_preserved, 2026-12-05). 규칙 데이터의 question_kind를 그대로 쓴다.
const sg_extra_kinds = Object.values(sg_facts)
  .filter((fact) => fact.scope === "component" && fact.question_kind !== "animal" && fact.question_kind !== "sg_meat_fat")
  .map((fact) => fact.question_kind);
function part_question_ids(product: ReviewProduct, part: Part): Record<string, string> {
  const no = part.question_id.replace(/^animal_/, "");
  const ids: Record<string, string> = {
    animal: part.question_id, sg_meat_fat: meat_fat_question_id(part), ...fr_part_question_ids(part),
    ...Object.fromEntries(sg_extra_kinds.map((kind) => [kind, `${kind}_${no}`])),
  };
  if (product.steam_parts.includes(part)) ids.steam = steam_question_id(product, part);
  return ids;
}
// 완제품·제품 전체 질문(구성품 참조 없이 저장)
// 싱가포르 완제품 사실(소량 함유 sg_small_amount, 달걀 제품 수입 단위 sg_egg_unit …)은 규칙 데이터의 question_kind 그대로.
const sg_product_kinds = Object.values(sg_facts).filter((fact) => fact.scope === "product").map((fact) => fact.question_kind);
const product_question_ids = new Set<string>([small_amount_question_id, ...sg_product_kinds, ...fr_product_question_ids]);
// 구성품별 질문 종류. 참조 없이 이 종류(또는 종류_순번)만 남은 답은 주인을 알 수 없다.
const part_kinds = ["animal", "sg_meat_fat", "steam", ...sg_extra_kinds, ...Object.keys(fr_part_question_ids({ question_id: "animal_x", name: "" } as Part))];
const looks_part = (q: string) => part_kinds.some((kind) => q === kind || q.startsWith(`${kind}_`));

// 지금 제품의 질문 ID → 질문 종류·구성품 위치
function id_table(product: ReviewProduct) {
  const table = new Map<string, { q: string; index: number }>();
  product.parts.forEach((part, index) => {
    for (const [q, id] of Object.entries(part_question_ids(product, part))) table.set(id, { q, index });
  });
  return table;
}

// ②에서 초안과 같은 기준으로 대상 구성품을 찾는다. 완제품·경로 질문은 구성품을 가리키지 않는다.
export function question_part(product: ReviewProduct, id: string) {
  if (product_question_ids.has(id)) return undefined;
  const hit = id_table(product).get(id);
  return hit && product.parts[hit.index];
}

// 화면 질문 ID → 저장 키. null: 구성품을 구별할 수 없어 저장하지 않음(skipped). undefined: 지금 질문에 없는 ID라 저장하지 않음.
function to_key(id: string, table: ReturnType<typeof id_table>, refs: (string | null)[]): DraftKey | null | undefined {
  if (product_question_ids.has(id)) return { q: id };
  const hit = table.get(id);
  if (!hit) return undefined;
  const part = refs[hit.index];
  return part ? { q: hit.q, part } : null;
}

// 지금 화면의 입력에서 한 국가의 초안을 만든다. 공통 답 + 그 국가의 답·글자 입력 + 그 국가의 진행 위치.
export function encode_draft(product: ReviewProduct, country: CountryCode, input: ReviewInput, flow: ReviewFlow = start_flow, ready?: ReadyKeys, hs_notes?: HsReviewNote[]): DraftPayload {
  const refs = part_refs(product);
  const table = id_table(product);
  let skipped = 0;
  const pick = <T>(record: Partial<Record<string, T>>) => Object.entries(record).flatMap(([id, value]) => {
    if (value === undefined || value === "") return [];
    const owner = id_country(id);
    if (owner && owner !== country) return [];
    const key = to_key(id, table, refs);
    if (key === undefined) return [];
    if (!key) { skipped += 1; return []; }
    return [{ ...key, value: value as T }];
  });
  const parts: Record<string, string> = {};
  const steams: Record<string, string> = {};
  const amounts: Record<string, string> = {};
  product.parts.forEach((part, index) => {
    if (!refs[index]) return;
    parts[refs[index]!] = part_basis(part);
    amounts[refs[index]!] = amount_of(part);
    if (product.steam_parts.includes(part)) steams[refs[index]!] = steam_basis(part);
  });
  // 문구는 답과 같은 키로 저장한다. 구별할 수 없는 구성품의 문구는 답처럼 저장하지 않는다(건수는 답에서 이미 셌으므로 다시 세지 않음).
  const shown = Object.entries(input.shown ?? {}).flatMap(([id, wording]) => {
    if (!wording || input.answers[id] === undefined) return [];
    const owner = id_country(id);
    if (owner && owner !== country) return [];
    const key = to_key(id, table, refs);
    return key ? [{ ...key, ...recorded_wording(wording) }] : [];
  });
  const trail = (flow.trail ?? []).flatMap((id) => { const key = to_key(id, table, refs); return key ? [key] : []; });
  const notes = draft_hs_candidates(hs_notes, product.hs6 ?? null);
  return {
    v: 2, answers: pick(input.answers), texts: pick(input.texts), ...(shown.length ? { shown } : {}), parts,
    steam: product.steam_part ? steam_basis(product.steam_part) : null, steams, composition: composition_basis(product), amounts,
    ...(country === "sg" && input.answers[sg_heating_purpose] ? { heating_basis: heating_basis(product, refs) } : {}),
    flow: { reached: flow.reached, view: flow.view, current: flow.current ? to_key(flow.current, table, refs) ?? null : null, index: flow.index,
      ...(trail.length ? { trail } : {}) },
    ...(ready?.length ? { ready: [...new Set(ready)].sort() } : {}),
    ...(notes.length ? { hs_notes: notes } : {}),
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
  const ready = parse_ready(draft.ready);
  const notes = read_hs_notes(draft.hs_notes);
  return {
    v: 2,
    ...(notes.length ? { hs_notes: notes } : {}),
    answers: draft.answers.filter((item) => is_key(item) && answer_values.includes(item.value)),
    texts: draft.texts.filter((item) => is_key(item) && typeof item.value === "string"),
    ...(Array.isArray(draft.shown) ? { shown: draft.shown.filter((item) => is_key(item) && typeof item.text === "string" && item.text.length <= 300
      && (item.by === "ai" || item.by === "base") && (item.template === undefined || (typeof item.template === "string" && item.template.length <= 300)))
      .map(({ q, part, text, by, template }) => ({ q, ...(part !== undefined ? { part } : {}), ...recorded_wording({ text, by, template }) })) } : {}),
    parts: Object.fromEntries(Object.entries(draft.parts).filter(([, v]) => typeof v === "string")),
    steam: typeof draft.steam === "string" ? draft.steam : null,
    ...(draft.steams && typeof draft.steams === "object" ? { steams: Object.fromEntries(Object.entries(draft.steams).filter(([, v]) => typeof v === "string")) } : {}),
    composition: draft.composition,
    ...(typeof draft.heating_basis === "string" ? { heating_basis: draft.heating_basis } : {}),
    ...(draft.amounts && typeof draft.amounts === "object" ? { amounts: Object.fromEntries(Object.entries(draft.amounts).filter(([, v]) => typeof v === "string")) } : {}),
    flow: { reached: flow.reached, view: flow.view, current: is_key(flow.current) ? flow.current : null, index: Math.max(0, Math.floor(flow.index)),
      ...(Array.isArray(flow.trail) ? { trail: flow.trail.filter(is_key).slice(0, 200) } : {}) },
    ...(ready?.length ? { ready } : {}),
    skipped: typeof draft.skipped === "number" ? draft.skipped : 0,
  };
}

// 예전 프랑스 경로 답(fr_eu_entry, 2026-12-07 이전) 옮기기. 그 질문은 ‘프랑스로 처음 들어와 EU에서 판매’ 하나로 물어
// ‘아니에요’가 다른 회원국 최초 입국(판매)인지 경유인지 구별할 수 없다.
//   - 예 → EU 판매(fr_eu_purpose 예) + 프랑스 최초 입국(fr_first_entry 예)으로 옮기고, 그때 묻지 않은 수입통관 회원국(fr_clearance)만 다시 묻는다.
//   - 아니에요·모름 → 옮기지 않고 EU 판매·경유(fr_eu_purpose)부터 다시 묻는다.
//   - 다른 답·글자 입력·준비 완료 체크는 그대로 둔다. 예전 질문 문구 기록은 새 질문에 붙이지 않는다(저장된 이력 스냅샷은 그대로라 저장 당시 문구로 보인다).
// recheck: 다시 물을 질문 ID(없으면 null).
export function migrate_legacy_route(draft: DraftPayload): { draft: DraftPayload; recheck: string | null } {
  const legacy = draft.answers.find((item) => item.q === fr_ids.legacy_entry && !item.part);
  if (!legacy) return { draft, recheck: null };
  const answers = draft.answers.filter((item) => item.q !== fr_ids.legacy_entry);
  const has = (q: string) => answers.some((item) => item.q === q && !item.part);
  if (legacy.value === "yes") {
    if (!has(fr_ids.purpose)) answers.push({ q: fr_ids.purpose, value: "yes" });
    if (!has(fr_ids.first_entry)) answers.push({ q: fr_ids.first_entry, value: "yes" });
  }
  const shown = draft.shown?.filter((item) => item.q !== fr_ids.legacy_entry);
  const recheck = legacy.value === "yes" ? (has(fr_ids.clearance) ? null : fr_ids.clearance) : (has(fr_ids.purpose) ? null : fr_ids.purpose);
  return { draft: { ...draft, answers, ...(shown ? { shown } : {}) }, recheck };
}

// 진행한 흔적이 있는 초안인지(① 첫 화면 그대로면 ‘이어서 검토’ 안내를 하지 않는다).
export function has_progress(draft: DraftPayload) {
  return draft.answers.length > 0 || draft.texts.length > 0 || draft.flow.reached !== "hs" || !!draft.ready?.length || !!draft.hs_notes?.length;
}

// ‘새로 시작’ 후 다른 나라에서 쓰는 공통 답만 남았다면 현재 나라에는 이어서 할 작업이 없다.
export function has_country_progress(draft: DraftPayload, country: CountryCode) {
  return draft.flow.reached !== "hs" || !!draft.ready?.length || !!draft.hs_notes?.length
    || draft.answers.some(answer => id_country(answer.q) === country)
    || draft.texts.some(text => id_country(text.q) === country);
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
    return { lost: product.parts.some((part) => !part.id) ? "uncertain" : "gone" };
  };
}

// 구성품 답에 의존하는 완제품 답: 배합(구성품 구성·양)이 바뀌면 다시 확인한다.
//   프랑스 완제품의 원료 종류 답(육제품·첨가물·뼈 유래·젤라틴 캡슐, 2026-12-07 2차)도 구성품이 바뀌면 다시 묻는다(예: 치즈 소스 → 새 ID의 육가공 소스).
const composition_dependents = new Set([small_amount_question_id, ...sg_product_kinds, "fr_plant", "fr_character", "fr_meat", "fr_minor", "fr_bone", "fr_capsule", "fr_residue"]);

type DraftRead = {
  decode: <T>(items: (DraftKey & { value: T })[], keep: (id: string) => boolean) => Record<string, T>;
  current: string | null;
  trail: string[];
  changed: number[];          // 검토 근거가 바뀐 구성품(지금 순번)
  uncertain: boolean;         // 어느 구성품인지 확신할 수 없는 답이 있었는지
  composition_changed: boolean;
  dropped: Set<string>;       // 다시 확인할 답(중복 없이): 지금 질문 ID, 찾지 못한 구성품은 q|참조
  unmatched: Set<string>;
  fresh: number[];            // 저장 뒤 새로 생긴 구성품(지금 순번). 같은 이름의 새 ID로 교체된 구성품도 여기에 든다.
};

function read_one(product: ReviewProduct, refs: (string | null)[], draft: DraftPayload): DraftRead {
  const resolve = resolver(product, refs);
  const changed = new Set<number>();
  const status = new Map<string, Resolved & { changed?: boolean }>();
  let gone = false;
  const look = (ref: string) => {
    let found = status.get(ref);
    if (!found) {
      const resolved = resolve(ref);
      found = "index" in resolved ? { ...resolved, changed: draft.parts[ref] !== part_basis(product.parts[resolved.index]) } : resolved;
      if ("index" in found && found.changed) changed.add(found.index);
      if ("lost" in found && found.lost === "gone") gone = true;
      status.set(ref, found);
    }
    return found;
  };
  // 저장된 모든 구성품 참조의 근거를 먼저 본다(답이 없는 구성품이라도 근거가 바뀌었으면 그 구성품에 의존하는 답을 다시 확인한다).
  for (const ref of Object.keys(draft.parts)) look(ref);
  // 배합이 바뀐 것으로 보는 경우(완제품 의존 답을 다시 묻는다):
  //   - 구성품 근거·양의 묶음(예전 해시)이 다르다.
  //   - 저장 때의 구성품이 지금 없다(삭제·같은 이름의 새 ID로 교체).
  //   - 구성품 참조별 양·단위·수량(amounts)이 다르다(동명 구성품끼리 양을 맞바꾼 경우 포함). 앱이 양으로 소량 여부를 정하지는 않는다.
  //   - 예전 v2 초안(amounts 없음)인데 근거가 같은 구성품끼리 양·단위·수량이 달라 예전 해시로 어느 구성품이 어느 양인지 확인할 수 없다.
  //     (근거가 같은 구성품의 양까지 모두 같으면 예전 해시 일치로 배합을 확인한 것으로 본다.)
  let amounts_changed = false;
  for (const [ref, saved] of Object.entries(draft.amounts ?? {})) {
    const found = look(ref);
    if ("index" in found && saved !== amount_of(product.parts[found.index])) amounts_changed = true;
  }
  const unverifiable = !draft.amounts && twins_differ(product);
  const composition_changed = draft.composition !== composition_basis(product) || gone || amounts_changed || unverifiable;
  // 저장 뒤 새로 생긴 구성품: 저장된 어느 참조로도 찾지 못한 구성품. 이름 참조를 확신할 수 없게 된 이름(같은 이름이 새로 생김)은 뺀다(그쪽은 unmatched로 센다).
  const known = new Set([...status.values()].flatMap((item) => "index" in item ? [item.index] : []));
  const blurred = new Set([...status.entries()].flatMap(([ref, item]) => ref.startsWith("name:") && "lost" in item && item.lost === "uncertain" ? [ref.slice(5)] : []));
  const fresh = product.parts.flatMap((part, index) => refs[index] && !known.has(index) && !blurred.has(part.name) ? [index] : []);
  const dropped = new Set<string>();
  const unmatched = new Set<string>();
  let uncertain = false;
  const to_id = (item: DraftKey): string | null => {
    if (!item.part) {
      if (product_question_ids.has(item.q)) {
        if (composition_changed && composition_dependents.has(item.q)) { dropped.add(item.q); return null; }
        if (item.q === sg_heating_purpose && draft.heating_basis !== heating_basis(product, refs)) { dropped.add(item.q); return null; }
        return item.q;
      }
      // 구성품 참조 없이 질문 종류·순번만 남은 답(예: steam, animal_0): 주인을 알 수 없어 잇지 않고 다시 묻는다.
      if (looks_part(item.q)) { uncertain = true; unmatched.add(item.q); }
      return null;
    }
    const found = look(item.part);
    if ("lost" in found) {
      if (found.lost === "uncertain") { uncertain = true; unmatched.add(`${item.q}|${item.part}`); }
      return null;
    }
    const part = product.parts[found.index];
    const id = part_question_ids(product, part)[item.q];
    if (!id) {
      // 그 떡이 지금은 증숙 대상이 아니다(대상 조건이 바뀜). 다른 질문 종류는 지금 화면에 없는 질문이라 무시한다.
      if (item.q === "steam") unmatched.add(`steam|${item.part}`);
      return null;
    }
    if (item.q === "steam") {
      // 대상이 여럿인 초안은 떡마다, 5c6b1e8 형식(대상 하나)은 steam 하나에 증숙 기록 해시가 있다.
      const saved = draft.steams ? draft.steams[item.part] : draft.steam;
      if (found.changed || saved !== steam_basis(part)) { dropped.add(id); return null; }
      return id;
    }
    if (found.changed) { dropped.add(id); return null; }
    return id;
  };
  const decode = <T>(items: (DraftKey & { value: T })[], keep: (id: string) => boolean) => {
    const record: Record<string, T> = {};
    for (const item of items) {
      const id = to_id(item);
      if (id && keep(id)) record[id] = item.value;
    }
    return record;
  };
  // 진행 위치·방문 기록의 키 → 지금 질문 ID(답을 비우는 판단에는 쓰지 않는다)
  const key_id = (key: DraftKey): string | null => {
    if (!key.part) return product_question_ids.has(key.q) ? key.q : null;
    const found = look(key.part);
    return "index" in found ? part_question_ids(product, product.parts[found.index])[key.q] ?? null : null;
  };
  const current = draft.flow.current ? key_id(draft.flow.current) : null;
  const trail = (draft.flow.trail ?? []).flatMap((key) => { const id = key_id(key); return id ? [id] : []; });
  return { decode, current, trail, changed: [...changed], get uncertain() { return uncertain; }, composition_changed, dropped, unmatched, fresh };
}

function readable_drafts(stored: StoredDraft[]) {
  return stored
    .map((row) => ({ country: row.country, updated_at: row.updated_at, draft: parse_draft(row.draft) }))
    .filter((row): row is { country: CountryCode; updated_at: string; draft: DraftPayload } => !!row.draft && draft_countries.includes(row.country))
    // 예전 프랑스 경로 답을 새 경로 질문으로 옮긴다(migrate_legacy_route). 다시 물을 질문은 아래에서 재확인으로 센다.
    .map((row) => { const moved = migrate_legacy_route(row.draft); return { ...row, draft: moved.draft, route_recheck: moved.recheck }; })
    .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
}

// 같은 제품의 국가별 초안을 지금 제품 정보에 맞춰 화면 입력과 진행 위치로 되돌린다.
// 검토 근거가 바뀐 구성품의 답과 그 답에 의존하는 완제품 답, 어느 구성품인지 확신할 수 없는 답만 비우고(다시 묻기),
// 그 밖의 답은 그대로 되돌린다. 비운 답이 있으면 그 국가는 ②의 첫 재확인 질문을 연다.
export function restore_drafts(product: ReviewProduct, stored: StoredDraft[], refreshed?: StoredDraft[]): RestoredReview {
  const refs = part_refs(product);
  const drafts = readable_drafts(stored);
  const restored: RestoredReview = { input: { answers: {}, texts: {} }, flows: {}, ready: {}, resumed: {}, recheck: {} };
  if (!drafts.length) return restored;

  // 공통 답: 가장 최근 초안의 것. 지금 제품 관리가 확인한 구성품의 동물성 원료 답은 제품 관리 값이 우선하므로 지운다.
  // ‘최신 초안 불러오기’에서만 사용자가 확인한 DB의 공통 답·문구를 쓴다.
  // 다른 나라의 미저장 입력에 붙인 로컬 시각은 실제로 저장된 시각과 비교하면 안 된다.
  const latest = (refreshed ? readable_drafts(refreshed) : drafts).at(-1)?.draft;
  if (!latest) return restored;
  const latest_read = read_one(product, refs, latest);
  const common_answers: Answers = latest_read.decode(latest.answers, (id) => id_country(id) === null);
  for (const part of product.parts) if (part.animal) delete common_answers[part.question_id];
  const common_dropped = new Set([...latest_read.dropped].filter((key) => id_country(key) === null));
  const common_unmatched = new Set([...latest_read.unmatched].filter((key) => id_country(key) === null));

  const answers: Answers = { ...common_answers };
  const texts: Texts = {};
  // 문구: 공통 답의 문구는 가장 최근 초안에서, 국가별 답의 문구는 그 국가 초안에서. 마지막에 복원된 답이 있는 질문만 남긴다.
  const shown: Shown = {};
  for (const [id, wording] of Object.entries(latest_read.decode(shown_items(latest), (id) => id_country(id) === null))) shown[id] = recorded_wording(wording);
  const reviews: { country: CountryCode; draft: DraftPayload; current: string | null; dropped: Set<string>; unmatched: Set<string> }[] = [];
  for (const { country, updated_at, draft, route_recheck } of drafts) {
    const read = draft === latest ? latest_read : read_one(product, refs, draft);
    const own_answers = read.decode(draft.answers, (id) => id_country(id) === country);
    const own_texts = read.decode(draft.texts, (id) => id_country(id) === country);
    const entry = own_texts[fr_ids.first_entry_state];
    if (entry !== undefined) {
      const choice = restored_entry_choice(entry);
      if (choice) own_texts[fr_ids.first_entry_state] = choice;
      else delete own_texts[fr_ids.first_entry_state];
    }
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
    // 저장 뒤 새로 생긴 구성품(예: 증숙 답을 끝낸 떡을 삭제하고 같은 이름의 새 ID 떡을 추가)의 미답 질문은 제품 정보가 바뀌어 새로 확인할 답으로 센다.
    // 그래서 ③까지 갔던 초안도 재확인 안내와 함께 ②의 첫 미답 질문에서 이어진다. 옛 구성품의 답은 새 구성품에 붙이지 않는다(위 to_id).
    if (has_progress(draft) && read.fresh.length) {
      const asked = new Set(review_questions(product, country, local.answers).map((question) => question.id));
      for (const index of read.fresh) {
        for (const id of Object.values(part_question_ids(product, product.parts[index]))) if (asked.has(id) && local.answers[id] === undefined) dropped.add(id);
      }
    }
    if (route_recheck && country === "fr") dropped.add(route_recheck);
    for (const id of unmatched) dropped.delete(id);
    for (const [id, value] of Object.entries(local.answers)) if (id_country(id) === country) answers[id] = value;
    for (const [id, value] of Object.entries(local.texts)) if (id_country(id) === country) texts[id] = value;
    for (const [id, wording] of Object.entries(read.decode(shown_items(draft), (id) => id_country(id) === country))) shown[id] = recorded_wording(wording);
    restored.flows[country] = { reached: draft.flow.reached, view: draft.flow.view, current: read.current, index: draft.flow.index,
      ...(read.trail.length ? { trail: read.trail } : {}) };
    if (draft.ready?.length) restored.ready[country] = draft.ready;
    const notes = draft_hs_candidates(draft.hs_notes, product.hs6 ?? null);
    if (notes.length) (restored.hs_notes ??= {})[country] = notes;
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
      // 다시 확인할 답(비운 답)의 질문을 먼저 연다. 그 질문이 지금 없으면 첫 미답 질문(예: 저장 뒤 새로 생긴 규칙의 질문)으로 간다.
      const at_dropped = questions.findIndex((question) => dropped.has(question.id) && answers[question.id] === undefined);
      const at = at_dropped >= 0 ? at_dropped : questions.findIndex((question) => answers[question.id] === undefined);
      if (at >= 0) restored.flows[country] = { ...flow, view: "traits", current: questions[at].id, index: at };
    }
  }
  const kept = keep_shown(shown, answers) ?? {};
  restored.input = Object.keys(kept).length ? { answers, texts, shown: kept } : { answers, texts };
  // 준비 완료 체크: 복원한 답으로 대상이 바뀐 서류의 기록은 잇지 않는다(ready_checks.ts prune_for). 되살아나지 않도록 다음 자동 저장에서 초안에서도 빠진다.
  for (const code of Object.keys(restored.ready) as CountryCode[]) {
    const loaded = restored.ready[code]!;
    const keys = prune_for(code, product, answers, texts, loaded);
    if (keys === loaded) continue;
    (restored.ready_loaded ??= {})[code] = loaded;
    if (keys.length) restored.ready[code] = keys; else delete restored.ready[code];
  }
  return restored;
}

// 문구 기록을 답과 같은 디코더로 읽는 형태로(키는 답과 같다)
const shown_items = (draft: DraftPayload) => (draft.shown ?? []).map(({ text, by, template, ...key }) => ({ ...key, value: recorded_wording({ text, by, template }) }));

function without_answers(input: ReviewInput, ids: Set<string>): ReviewInput {
  if (![...ids].some((id) => id in input.answers)) return input;
  const answers: Answers = { ...input.answers };
  for (const id of ids) delete answers[id];
  return { answers, texts: input.texts };
}

// 재확인 건수의 중복 없는 키: 지금 질문 ID(구성품마다 다르다)
const dedupe_key = (id: string) => id;

// ‘새 검토 시작’(현재 국가): 그 국가의 답·글자 입력과 진행 위치를 비운다. 공통 답(구성품 원료·증숙)은 다른 국가 검토가 진행 중이면
// 그 검토가 쓰므로 남기고, 다른 국가 검토가 없으면 함께 비운다. 저장해 둔 결과 이력은 바꾸지 않는다.
export function restart_country(input: ReviewInput, country: CountryCode, other_active: boolean): ReviewInput {
  const keep = (id: string) => id_country(id) ? id_country(id) !== country : other_active;
  const answers: Answers = {};
  const texts: Texts = {};
  for (const [id, value] of Object.entries(input.answers)) if (keep(id)) answers[id] = value;
  for (const [id, value] of Object.entries(input.texts)) if (keep(id)) texts[id] = value;
  const shown = keep_shown(input.shown, answers);
  return shown && Object.keys(shown).length ? { answers, texts, shown } : { answers, texts };
}

// 다른 나라에서 복구한 공통 답을 대기 중인 초안에도 반영한다. 재시도할 때 비교할 원래 버전은 유지한다.
export function refreshed_pending_draft(product: ReviewProduct, country: CountryCode, restored: RestoredReview,
  pending: DraftPayload, seq: number): DraftPayload {
  return {
    ...encode_draft(product, country, restored.input, restored.flows[country], restored.ready[country], restored.hs_notes?.[country]),
    client: pending.client, seq, base_revision: pending.base_revision ?? null,
  };
}

// 자동 임시 저장(화면의 persist)이 보낼 국가별 초안. 진행 상태가 있거나 이미 알고 있는(불러오거나 맡긴) 국가 가운데, 마지막으로 알고 있는 값(known)과
// 다른 초안만 고르고 known을 그 값으로 바꾼다. 같은 값이면 보내지 않는다. 화면과 시험이 같은 함수를 거친다(2026-12-06 분리).
// ready: 국가별 ‘준비 완료’ 체크. 답을 바꾸지 않고 체크만 바꿔도 그 국가 초안이 달라져 저장된다.
export function changed_drafts(product: ReviewProduct, input: ReviewInput, flows: Partial<Record<CountryCode, ReviewFlow>>,
  known: Map<CountryCode, string>, ready: ReadyByCountry = {}, hs_notes: NotesByCountry = {},
  awaiting: Partial<Record<CountryCode, string>> = {}): { country: CountryCode; payload: DraftPayload }[] {
  const out: { country: CountryCode; payload: DraftPayload }[] = [];
  for (const country of draft_countries) {
    // 복원 시 정리된 후보·준비 체크도 사용자가 이 초안을 선택하기 전까지는 DB와 비교 기준 양쪽에 남긴다.
    if (awaiting[country]) continue;
    if (!flows[country] && !known.has(country) && !ready[country]?.length && !hs_notes[country]?.length) continue;
    const payload = encode_draft(product, country, input, flows[country], ready[country], hs_notes[country]);
    const json = JSON.stringify(payload);
    if (known.get(country) === json) continue;
    known.set(country, json);
    out.push({ country, payload });
  }
  return out;
}
// 불러온 초안을 known에 기록한다(불러온 값 그대로면 다시 보내지 않게). 복원한 답·진행 상태로 다시 만든 값을 쓴다.
// ready: 복원 중 대상이 바뀌어 체크가 빠진 국가는 DB에 있던 체크(ready_loaded)로 기억해, 화면의 다음 자동 임시 저장이 그 국가 초안만 다시 보낸다.
export function remember_loaded(product: ReviewProduct, rows: StoredDraft[], restored: RestoredReview, known: Map<CountryCode, string>) {
  for (const row of rows) {
    const ready = restored.ready_loaded?.[row.country] ?? restored.ready[row.country];
    const payload = encode_draft(product, row.country, restored.input, restored.flows[row.country], ready, restored.hs_notes?.[row.country]);
    // HS 변경으로 제외된 후보도 DB에서 정리하도록 이전 코드와 메모를 비교에 포함한다.
    const saved_notes = parse_draft(row.draft)?.hs_notes;
    if (saved_notes?.length) payload.hs_notes = saved_notes;
    known.set(row.country, JSON.stringify(payload));
  }
}
