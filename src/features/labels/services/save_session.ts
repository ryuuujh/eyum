// 12/8 박진혁(발견 사항 29~31·39): 저장·삭제 비동기 흐름의 상태 처리(화면 상태와 분리한 순수·비동기 함수).
// 화면(label_workspace.tsx)은 이 함수의 결과대로 상태만 바꾼다. 저장소(WorkRepository)는 모의/DB 어느 쪽이든 같은 인터페이스라 그대로 연결해 검증할 수 있다.
//  - 31: 저장 요청을 시작한 순간의 "수정 번호"를 기억했다가 응답이 오면 그동안 더 수정됐는지 비교한다. 더 수정됐으면 미저장(dirty) 상태를 지우지 않는다.
//        같은 작업 키로 저장(또는 임시저장 삭제)이 진행 중이면 두 번째 저장·삭제는 시작하지 않는다(다른 작업 키는 막지 않음).
//  - 30: 임시저장 삭제가 성공했을 때, 지금 화면이 연결해 둔 임시저장이 **바로 그 ID**일 때만 연결(ID·revision)을 비운다(화면 입력·초안은 건드리지 않는다).
//  - 29: 고유 제약 충돌의 분류는 supabase_work_repository.classify_work_error가 맡는다(여기서는 실패 사유를 그대로 전달하고 자동 재시도하지 않는다).
//  - 39: 화면은 작업 키마다 임시저장의 ID와 revision(WorkLink)을 함께 기억하고 저장할 때 둘 다 보낸다. 저장을 시작한 뒤 같은 작업 키에 다른 저장본을 불러오거나 연결이 바뀌면(불러오기 번호가 달라지면)
//        늦게 도착한 저장 응답은 화면의 연결·미저장·메시지를 바꾸지 않는다(서버에는 이미 저장된 사실만 남는다).
import type { LabelDraft } from './label_generator';
import type { OutputModel } from './label_output';
import type { AreaInput } from './draft_storage';
import type { SavedWork, WorkState } from './label_storage';
import type { WorkFailure, WorkInfo, WorkLink, WorkRepository, WorkSummary } from './work_repository';

// 12/8(발견 사항 40): 저장 요청이 보낸 내용(원본·출력 모델·면적)과 응답 시점의 화면 내용을 비교하기 위한 "저장 대상 스냅샷". 번역 결과 반영·제품 원자료 갱신·초안 재생성처럼 사용자의 직접 입력이 아닌 경로로 저장 대상이 바뀌어도 알아챈다.
// UI 상태(선택·펼침·안내 문구 등)는 포함하지 않으므로 그런 변경은 미저장으로 만들지 않는다.
export type SavePayload = { base: unknown; output: unknown; area_input: unknown };
// 12/8(자동 번역): 자동으로 받은 한국어 뜻(back)은 저장 대상 변경(미저장 판단)으로 세지 않는다 — 문구·입력이 아닌 부가 정보라 보기만 해도 미저장이 되지 않게 한다. 저장하면 줄에 붙은 값이 함께 저장된다.
export const payload_fp = (p: SavePayload): string => JSON.stringify([p.base, p.output, p.area_input ?? null], (k, v) => (k === 'back' ? undefined : v));

// 작업 키별 번호(수정 번호·불러오기 번호). 화면이 올리고 저장 응답 시점의 값과 비교한다.
export type EditVersions = Record<string, number>;
export const edit_version_of = (versions: EditVersions, key: string): number => versions[key] ?? 0;
export function bump_edit_version(versions: EditVersions, key: string): void { versions[key] = edit_version_of(versions, key) + 1; }

// 저장 결과 SavedWork가 "다음 저장의 기준이 되는 임시저장"이면 그 ID·revision. 최종 저장·모의 저장소(revision 없음)는 null.
export const link_of = (work: SavedWork): WorkLink | null => work.state === 'temp' && typeof work.revision === 'number' ? { id: work.id, revision: work.revision } : null;
// 12/10(유정현 확정): 화면이 불러왔거나 방금 저장한 "결과 저장본"의 ID·revision. 다음 결과 저장은 새 행이 아니라 이 행을 갱신한다(DB·revision 충돌 검사). 임시저장 연결(link_of)과 별개다.
export const shared_link_of = (work: SavedWork): WorkLink | null => work.state === 'final' && typeof work.revision === 'number' ? { id: work.id, revision: work.revision } : null;

export type SaveRun =
  | { kind: 'busy' }                                                       // 같은 작업의 저장·삭제가 이미 진행 중이라 시작하지 않음
  | { kind: 'blocked'; reasons: string[] }                                 // 12/8(35): 최종 저장 조건 미충족 — 저장소를 부르지 않음(입력·미저장 상태·연결 그대로)
  | { kind: 'failed'; reason: WorkFailure }                                // 저장되지 않음(입력·미저장 상태·연결은 그대로)
  | { kind: 'saved'; work: SavedWork; link: WorkLink | null; edited_since: boolean; load_changed: boolean; fp: string };
  // link: 응답으로 받은 임시저장 ID·revision(다음 저장 기준). load_changed: 저장하는 동안 같은 작업 키에 다른 저장본을 불러오는 등 화면의 연결이 바뀜 → 화면 상태는 건드리지 않는다.

export type SaveArgs = {
  repo: WorkRepository; in_flight: Set<string>; versions: EditVersions; loads: EditVersions; key: string; state: WorkState; info: WorkInfo;
  base: LabelDraft; output: OutputModel; now: Date; area_input: AreaInput | undefined; base_link: WorkLink | null;
  // 12/10: 결과 저장(final)이 이미 저장된 결과 저장본을 고치는 경우의 그 행(없으면 새 결과 저장). 임시저장에는 쓰지 않는다.
  shared_link?: WorkLink | null;
  // 응답 시점에 "이 작업 키가 지금 화면에 있을 때" 그 화면의 저장 대상을 돌려준다(다른 작업을 보고 있으면 null → 수정 번호로만 판단).
  current_payload?: (key: string) => SavePayload | null;
  // 12/8(35): 최종 저장 직전에 "지금 화면" 기준 차단 사유를 다시 구한다(버튼·확인 창이 열린 뒤 상태가 바뀌었어도 통과하지 못함). 비어 있지 않으면 저장소를 호출하지 않는다. 임시저장에는 쓰지 않는다.
  final_blockers?: (key: string) => string[];
};
// 계정이 바뀌면 저장소가 AccountChangedError를 던진다(그대로 전달 — 화면이 결과를 버린다). 진행 중 표시는 어떤 경우에도 해제한다.
export async function run_save(a: SaveArgs): Promise<SaveRun> {
  if (a.state === 'final' && a.final_blockers) { const reasons = a.final_blockers(a.key); if (reasons.length) return { kind: 'blocked', reasons }; }
  if (a.in_flight.has(a.key)) return { kind: 'busy' };
  const started = edit_version_of(a.versions, a.key), loaded = edit_version_of(a.loads, a.key);
  const started_fp = payload_fp({ base: a.base, output: a.output, area_input: a.area_input });
  a.in_flight.add(a.key);
  try {
    const result = await a.repo.save(a.state, a.info, a.base, a.output, a.now, a.area_input, a.base_link, a.state === 'final' ? a.shared_link ?? null : null);
    if (!result.ok) return { kind: 'failed', reason: result.reason };
    const now_payload = a.current_payload?.(a.key) ?? null;
    // 사용자 수정(수정 번호) 또는 저장 대상 내용 자체가 저장 시작 시점과 달라졌으면(번역 결과 반영 등) 추가 변경이 있는 것이다.
    const edited_since = edit_version_of(a.versions, a.key) !== started || (now_payload !== null && payload_fp(now_payload) !== started_fp);
    return { kind: 'saved', work: result.work, link: link_of(result.work), edited_since, load_changed: edit_version_of(a.loads, a.key) !== loaded, fp: started_fp };
  } finally { a.in_flight.delete(a.key); }
}

// 삭제: 저장소가 삭제를 확인(true)한 경우에만 "지운 기록"을 돌려준다(임시저장일 때만 — 최종 저장 이력 삭제는 임시저장 연결에 영향이 없다).
// 같은 작업 키로 저장(또는 다른 임시저장 삭제)이 진행 중이면 삭제를 시작하지 않는다(busy). 임시저장 삭제는 진행 중에 그 작업 키를 잠가 저장과 겹치지 않게 한다.
export async function run_delete(repo: WorkRepository, id: string, target: WorkSummary | undefined, in_flight?: Set<string>): Promise<{ ok: boolean; busy: boolean; reset: WorkSummary | null; conflict?: boolean }> {
  const lock = target?.state === 'temp' && in_flight ? target.key : null;
  if (lock !== null && in_flight!.has(lock)) return { ok: false, busy: true, reset: null };
  if (lock !== null) in_flight!.add(lock);
  try {
    // 12/8(발견 사항 44): 목록에서 본 작업 키·상태·revision을 함께 보내 저장소가 같은 행일 때만 지우게 한다. 오래된 목록의 삭제가 다른 창이 갱신한 최신 초안을 지우지 않는다.
    const ok = await repo.remove(id, target ? { key: target.key, state: target.state, revision: target.revision } : undefined);
    return { ok, busy: false, reset: ok && target?.state === 'temp' ? target : null };
  } catch (error) {
    if (error instanceof Error && error.message === 'work_conflict') return { ok: false, busy: false, reset: null, conflict: true };   // 다른 창이 먼저 갱신해 지우지 않음(성공으로 알리지 않음)
    throw error;
  } finally { if (lock !== null) in_flight!.delete(lock); }
}
// 지운 임시저장이 "지금 이 작업 키에 연결된 바로 그 임시저장(ID 일치)"일 때만 연결을 비운다. 늦게 도착한 삭제 응답이 같은 작업 키의 새 임시저장 연결을 지우지 않게 한다.
// 연결이 없던 키는 새로 만들지 않고, 다른 작업 키·ID가 다른 연결은 그대로다.
export function links_after_delete(links: Record<string, WorkLink | null>, deleted: WorkSummary | null): Record<string, WorkLink | null> {
  if (!deleted) return links;
  const current = links[deleted.key];
  return current && current.id === deleted.id ? { ...links, [deleted.key]: null } : links;
}

// 12/8 추가 보완(40): 저장된 내용의 지문(fp) 기록. 저장이 끝난 뒤(저장과 무관한 시점) 번역 결과 등이 반영돼 화면의 저장 대상이 저장본과 달라졌는지 판단한다.
// 기록이 없으면(저장한 적 없음·저장본을 불러온 직후) 비교하지 않는다. UI 상태는 지문에 들어 있지 않다.
export type SavedFingerprints = Record<string, string>;
export const drifted_since_save = (saved: SavedFingerprints, key: string | null, payload: SavePayload | null): boolean =>
  key !== null && payload !== null && saved[key] !== undefined && payload_fp(payload) !== saved[key];

// 12/8(발견 사항 45): 이전 작업·HOME 링크 불러오기. 요청을 시작한 순간의 화면 상태(선택·수정 번호·불러오기 번호)를 기억했다가, 응답이 왔을 때 그사이 바뀌었으면 응답을 적용하지 않는다.
// 부분 병합은 하지 않는다 — 현재 입력을 그대로 두고 사용자가 다시 불러오게 한다. 더 새로운 불러오기 요청(B)이 있으면 늦게 온 이전 요청(A)의 응답은 무시한다(이전 작업·HOME 자동 불러오기가 같은 번호를 공유).
// 보호 대상 작업 키: ① 불러올 저장본의 키 ② (HOME 링크처럼) 요청 전에 알고 있는 키 ③ 요청을 시작할 때 화면에 있던 작업 키 — 다른 작업을 불러오는 중에도 지금 화면의 입력은 지켜진다. 그 밖의 작업 키 수정은 막지 않는다.
// nav: 제품·포장 이동 횟수(이동했다가 이전 선택으로 돌아와도 달라짐).
export type OpenSelection = { country?: string; code?: string; pack?: string };
export type OpenOutcome =
  | { kind: 'apply'; work: SavedWork }
  | { kind: 'missing' }   // 불러올 저장본이 없음(HOME 링크 전용)
  | { kind: 'ignored'; reason: 'superseded' | 'selection_changed' | 'edited' | 'link_changed' };
type OpenGuard = { seq: { current: number }; edits: EditVersions; loads: EditVersions; selection: () => OpenSelection; screen_key?: () => string | null; nav?: () => number; known_key?: string };
async function guarded_open(a: OpenGuard, load: () => Promise<SavedWork | null>): Promise<OpenOutcome> {
  const mine = (a.seq.current += 1);
  const selection_at_start = JSON.stringify(a.selection());
  const nav_at_start = a.nav?.() ?? 0, screen_at_start = a.screen_key?.() ?? null;
  const edits_at_start = { ...a.edits }, loads_at_start = { ...a.loads };
  let work: SavedWork | null;
  try { work = await load(); }
  catch (error) { if (a.seq.current !== mine) return { kind: 'ignored', reason: 'superseded' }; throw error; }   // 이미 다른 불러오기가 시작됐으면 옛 요청의 실패는 알리지 않는다
  if (a.seq.current !== mine) return { kind: 'ignored', reason: 'superseded' };
  if (JSON.stringify(a.selection()) !== selection_at_start || (a.nav?.() ?? 0) !== nav_at_start) return { kind: 'ignored', reason: 'selection_changed' };
  const keys = [work?.saved.key, a.known_key, screen_at_start ?? undefined].filter((k): k is string => typeof k === 'string');
  if (keys.some(k => edit_version_of(a.edits, k) !== (edits_at_start[k] ?? 0))) return { kind: 'ignored', reason: 'edited' };
  if (keys.some(k => edit_version_of(a.loads, k) !== (loads_at_start[k] ?? 0))) return { kind: 'ignored', reason: 'link_changed' };
  return work ? { kind: 'apply', work } : { kind: 'missing' };
}
export async function run_open(a: OpenGuard & { repo: WorkRepository; id: string }): Promise<OpenOutcome> {
  return guarded_open(a, () => a.repo.open(a.id));
}
// HOME [이어서] 링크: 작업 키로 임시저장을 한 번 불러온다. 이전 작업 불러오기와 같은 보호·같은 요청 번호를 쓴다(known_key = 링크의 작업 키).
export async function run_open_temp(a: OpenGuard & { repo: WorkRepository; work_key: string }): Promise<OpenOutcome> {
  return guarded_open({ ...a, known_key: a.work_key }, () => a.repo.open_temp_by_key(a.work_key));
}

// 12/8 추가 보완(44): [이전 작업] 목록 새로고침. 가장 나중 요청의 결과만 'fresh'로 돌려주고(옛 응답은 'stale'), 조회가 실패하면 'failed' — 화면은 'fresh'일 때만 "새로 불러왔다"고 안내한다.
// 계정이 바뀌면 저장소가 AccountChangedError를 던지고 이 함수는 'failed'로 돌려 화면 상태를 바꾸지 않는다.
export async function run_list_refresh(list: () => Promise<WorkSummary[]>, seq: { current: number }): Promise<{ kind: 'fresh'; list: WorkSummary[] } | { kind: 'stale' } | { kind: 'failed' }> {
  const mine = (seq.current += 1);
  try { const rows = await list(); return seq.current === mine ? { kind: 'fresh', list: rows } : { kind: 'stale' }; }
  catch { return { kind: 'failed' }; }
}
