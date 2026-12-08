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

// 작업 키별 번호(수정 번호·불러오기 번호). 화면이 올리고 저장 응답 시점의 값과 비교한다.
export type EditVersions = Record<string, number>;
export const edit_version_of = (versions: EditVersions, key: string): number => versions[key] ?? 0;
export function bump_edit_version(versions: EditVersions, key: string): void { versions[key] = edit_version_of(versions, key) + 1; }

// 저장 결과 SavedWork가 "다음 저장의 기준이 되는 임시저장"이면 그 ID·revision. 최종 저장·모의 저장소(revision 없음)는 null.
export const link_of = (work: SavedWork): WorkLink | null => work.state === 'temp' && typeof work.revision === 'number' ? { id: work.id, revision: work.revision } : null;

export type SaveRun =
  | { kind: 'busy' }                                                       // 같은 작업의 저장·삭제가 이미 진행 중이라 시작하지 않음
  | { kind: 'failed'; reason: WorkFailure }                                // 저장되지 않음(입력·미저장 상태·연결은 그대로)
  | { kind: 'saved'; work: SavedWork; link: WorkLink | null; edited_since: boolean; load_changed: boolean };
  // link: 응답으로 받은 임시저장 ID·revision(다음 저장 기준). load_changed: 저장하는 동안 같은 작업 키에 다른 저장본을 불러오는 등 화면의 연결이 바뀜 → 화면 상태는 건드리지 않는다.

export type SaveArgs = {
  repo: WorkRepository; in_flight: Set<string>; versions: EditVersions; loads: EditVersions; key: string; state: WorkState; info: WorkInfo;
  base: LabelDraft; output: OutputModel; now: Date; area_input: AreaInput | undefined; base_link: WorkLink | null;
};
// 계정이 바뀌면 저장소가 AccountChangedError를 던진다(그대로 전달 — 화면이 결과를 버린다). 진행 중 표시는 어떤 경우에도 해제한다.
export async function run_save(a: SaveArgs): Promise<SaveRun> {
  if (a.in_flight.has(a.key)) return { kind: 'busy' };
  const started = edit_version_of(a.versions, a.key), loaded = edit_version_of(a.loads, a.key);
  a.in_flight.add(a.key);
  try {
    const result = await a.repo.save(a.state, a.info, a.base, a.output, a.now, a.area_input, a.base_link);
    if (!result.ok) return { kind: 'failed', reason: result.reason };
    return { kind: 'saved', work: result.work, link: link_of(result.work), edited_since: edit_version_of(a.versions, a.key) !== started, load_changed: edit_version_of(a.loads, a.key) !== loaded };
  } finally { a.in_flight.delete(a.key); }
}

// 삭제: 저장소가 삭제를 확인(true)한 경우에만 "지운 기록"을 돌려준다(임시저장일 때만 — 최종 저장 이력 삭제는 임시저장 연결에 영향이 없다).
// 같은 작업 키로 저장(또는 다른 임시저장 삭제)이 진행 중이면 삭제를 시작하지 않는다(busy). 임시저장 삭제는 진행 중에 그 작업 키를 잠가 저장과 겹치지 않게 한다.
export async function run_delete(repo: WorkRepository, id: string, target: WorkSummary | undefined, in_flight?: Set<string>): Promise<{ ok: boolean; busy: boolean; reset: WorkSummary | null }> {
  const lock = target?.state === 'temp' && in_flight ? target.key : null;
  if (lock !== null && in_flight!.has(lock)) return { ok: false, busy: true, reset: null };
  if (lock !== null) in_flight!.add(lock);
  try {
    const ok = await repo.remove(id);
    return { ok, busy: false, reset: ok && target?.state === 'temp' ? target : null };
  } finally { if (lock !== null) in_flight!.delete(lock); }
}
// 지운 임시저장이 "지금 이 작업 키에 연결된 바로 그 임시저장(ID 일치)"일 때만 연결을 비운다. 늦게 도착한 삭제 응답이 같은 작업 키의 새 임시저장 연결을 지우지 않게 한다.
// 연결이 없던 키는 새로 만들지 않고, 다른 작업 키·ID가 다른 연결은 그대로다.
export function links_after_delete(links: Record<string, WorkLink | null>, deleted: WorkSummary | null): Record<string, WorkLink | null> {
  if (!deleted) return links;
  const current = links[deleted.key];
  return current && current.id === deleted.id ? { ...links, [deleted.key]: null } : links;
}
