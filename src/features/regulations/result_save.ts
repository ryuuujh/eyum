// ‘검토 결과 저장’의 판단(2026-12-07 보완). 화면(regulation_review.tsx)과 회귀 시험(tests/regulations_evidence_save_fix_test.mts)이 같은 함수를 쓴다.
//   - 증빙 목록을 불러오는 중이거나 불러오지 못했으면 결과를 저장하지 않는다(요청 0건). 이미 첨부한 파일이 빠진 이력이 생기지 않게 한다.
//     목록을 불러왔고 첨부 파일이 0개면 지금처럼 저장한다.
//   - 지금 제품·국가에서 증빙을 올리는 중(파일 올리기·연결 정보 저장이 끝나 지금 증빙에 반영되기 전)에도 저장하지 않는다(2026-12-07 2차 보완).
//     다른 제품·국가의 업로드는 막지 않는다.
//   - 저장 상태(저장 중·실패·저장됨, 다시 시도할 요청 ID·스냅샷)는 국가마다 따로 둔다(ResultSaves). 응답은 요청을 시작한 국가의 상태에만 반영한다.
//     그래서 SG 저장 실패 뒤 FR에서 저장해도 SG의 ‘다시 시도’와 요청 ID가 남는다. 화면은 제품마다 따로 만들어지므로 제품도 섞이지 않는다.
//   - 저장할 내용은 같은 제품·국가의 답·입력·답한 질문 문구, 준비 완료 체크, 서류별 증빙 파일 ID로 비교한다(content key).
//     국가를 오가며 새로 만들어진 배열·Map이라도 내용이 같으면 같은 저장이다. 그래서 응답만 잃은 저장을 다시 시도하면 기존 요청 ID로 보낸다
//     (storage.ts save_result가 같은 요청 ID를 한 건으로 끝낸다). 내용이 달라지면(답 수정·체크·증빙 교체) 다음 저장은 새 요청 ID·새 이력이다.
import { id_country, type CountryCode } from "./review_draft";
import type { ReviewInput } from "./review_input";
import type { ReadyKeys } from "./ready_checks";
import type { EvidenceRef } from "./evidence";
import type { ReviewSnapshot } from "./review_snapshot";
import type { HsReviewNote } from "./hs_review_notes";
import { AccountChangedError, type ResultSummary, type ReviewStore } from "./storage";

export type EvidenceLoad = "loading" | "ready" | "failed";
export type ResultBlock = "account" | "evidence_loading" | "evidence_failed" | "evidence_uploading";

// 결과 저장을 막는 이유. null이면 저장할 수 있다. uploading: 지금 제품·국가에서 올리는 중인 증빙이 있는지.
export function result_block(has_store: boolean, evidence_load: EvidenceLoad, uploading = false): ResultBlock | null {
  if (!has_store) return "account";
  if (evidence_load === "loading") return "evidence_loading";
  if (evidence_load === "failed") return "evidence_failed";
  if (uploading) return "evidence_uploading";
  return null;
}

// 같은 제품·국가의 저장 내용 열쇠. 다른 국가 질문의 답은 넣지 않는다(공통 답은 넣는다). 순서와 객체 참조에 영향받지 않는다.
export function result_state_key(product_code: string, country: CountryCode, input: ReviewInput, ready: ReadyKeys,
  evidence: ReadonlyMap<string, EvidenceRef>, hs_notes?: HsReviewNote[]): string {
  const mine = (id: string) => { const owner = id_country(id); return owner === null || owner === country; };
  const pick = <T,>(record: Record<string, T> | undefined) =>
    Object.keys(record ?? {}).filter(mine).sort().map((id) => [id, record![id]] as const);
  return JSON.stringify({
    product_code, country,
    ...(hs_notes?.length ? { hs_notes } : {}),
    answers: pick(input.answers), texts: pick(input.texts), shown: pick(input.shown),
    ready: [...ready].sort(),
    evidence: [...evidence].map(([entry, ref]) => [entry, ref.id] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  });
}

// title: 이 요청의 이력 제목(2026-12-09). ‘다시 시도’는 같은 요청 ID·스냅샷·제목으로 보낸다.
export type ResultSave = { status: "idle" }
  | { status: "saving" | "failed"; request_id: string; snapshot: ReviewSnapshot; key: string; country: CountryCode; title?: string }
  | { status: "saved"; summary: ResultSummary; key: string; country: CountryCode };

// 국가별 저장 상태(한 제품 화면 안). 없는 국가는 idle.
export type ResultSaves = Partial<Record<CountryCode, ResultSave>>;
export const idle_save: ResultSave = { status: "idle" };
export const save_of = (saves: ResultSaves, country: CountryCode): ResultSave => saves[country] ?? idle_save;
// 한 국가의 저장 상태만 바꾼다(다른 국가 상태는 그대로).
export const with_save = (saves: ResultSaves, country: CountryCode, next: ResultSave): ResultSaves => ({ ...saves, [country]: next });

// 내 검토 이력에서 지운 결과(2026-12-10 보완). ③이 표시 중인 ‘저장됨’ 결과의 ID와 같을 때만 그 국가를 ‘검토 결과 저장’(idle)으로 돌린다.
// 이전 이력·다른 제품·다른 국가의 결과를 지우면 지금 저장 안내는 그대로다(바뀐 것이 없으면 같은 객체를 돌려준다).
export function forget_deleted(saves: ResultSaves, id: string): ResultSaves {
  let next: ResultSaves | null = null;
  for (const [code, save] of Object.entries(saves) as [CountryCode, ResultSave | undefined][]) {
    if (save?.status === "saved" && save.summary.id === id) (next ??= { ...saves })[code] = idle_save;
  }
  return next ?? saves;
}
// 지운 결과 알림: 이력 창(review_history.tsx)이 알리고, 제품마다 만들어지는 검토 화면이 각자 받는다.
// 지운 결과 ID는 이 페이지가 열려 있는 동안 기억한다(3차 보완). 지운 뒤에 늦게 도착한 저장 응답(apply_result_state)과
// 지우기 전에 보낸 목록 조회 응답(review_history.tsx)이 지운 결과를 되살리지 않게 한다. ID는 UUID라 다른 결과와 겹치지 않는다.
const deleted_listeners = new Set<(id: string) => void>();
const deleted_ids = new Set<string>();
export const was_deleted = (id: string) => deleted_ids.has(id);
export function announce_result_deleted(id: string) {
  deleted_ids.add(id);
  for (const listener of [...deleted_listeners]) listener(id);
}
// 저장 응답을 국가별 저장 상태에 넣는다(화면의 on_state). idle은 무시(기존과 같음).
// 이미 지운 결과의 ‘저장됨’ 응답이면(저장은 DB에 들어갔는데 응답이 삭제 뒤에 옴) 그 국가는 ‘검토 결과 저장’(idle)으로 둔다.
// 다른 국가·다른 결과의 상태는 그대로다.
export function apply_result_state(saves: ResultSaves, next: ResultSave): ResultSaves {
  if (next.status === "idle") return saves;
  if (next.status === "saved" && was_deleted(next.summary.id)) return with_save(saves, next.country, idle_save);
  return with_save(saves, next.country, next);
}
export function on_result_deleted(listener: (id: string) => void) {
  deleted_listeners.add(listener);
  return () => { deleted_listeners.delete(listener); };
}

// 지금 화면(국가·내용 열쇠)에 해당하는 저장 상태. 저장 중은 그대로, 실패·저장됨은 내용이 같을 때만 보인다.
export function result_for(save: ResultSave, country: CountryCode, key: string): Exclude<ResultSave, { status: "idle" }> | null {
  if (save.status === "idle" || save.country !== country) return null;
  return save.status === "saving" || save.key === key ? save : null;
}

// 이번에 보낼 요청: 지금 내용의 실패한 저장이면 그 요청 ID·스냅샷·제목 그대로(다시 시도), 아니면 새 요청 ID와 지금 스냅샷·입력한 제목.
export function result_request(save: ResultSave, country: CountryCode, key: string, build: () => ReviewSnapshot, new_id: () => string, title?: string) {
  const shown = result_for(save, country, key);
  if (shown?.status === "failed") return { request_id: shown.request_id, snapshot: shown.snapshot, title: shown.title, retry: true };
  return { request_id: new_id(), snapshot: build(), title, retry: false };
}

// 저장 한 번(화면의 버튼과 같은 순서). 막혀 있으면 요청하지 않고 null. on_state로 저장 중·저장됨·실패 상태를 알린다.
// save는 이 국가의 저장 상태이고, on_state가 받는 상태의 country가 요청을 시작한 국가다(화면은 그 국가 상태에만 넣는다).
// 계정이 바뀌어 끝난 저장(AccountChangedError)은 성공·실패 어느 쪽으로도 알리지 않는다(기존 화면과 같음).
export async function send_result_save(args: {
  store: ReviewStore | null; evidence_load: EvidenceLoad; uploading?: boolean; save: ResultSave; country: CountryCode; key: string;
  build: () => ReviewSnapshot; new_id?: () => string; on_state: (next: ResultSave) => void; title?: string;
}): Promise<ResultSave | null> {
  const { store, country, key, on_state } = args;
  if (result_block(!!store, args.evidence_load, !!args.uploading) || !store) return null;
  const { request_id, snapshot, title } = result_request(args.save, country, key, args.build, args.new_id ?? (() => crypto.randomUUID()), args.title);
  on_state({ status: "saving", request_id, snapshot, key, country, title });
  try {
    const summary = await store.save_result(request_id, snapshot, title);
    const next: ResultSave = { status: "saved", summary, key, country };
    on_state(next);
    return next;
  } catch (error) {
    if (error instanceof AccountChangedError) return null;
    const next: ResultSave = { status: "failed", request_id, snapshot, key, country, title };
    on_state(next);
    return next;
  }
}
