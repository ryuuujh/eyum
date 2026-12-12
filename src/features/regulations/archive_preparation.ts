import type { EvidenceRef } from "./evidence";
import { ready_items, ready_key } from "./ready_checks";
import type { ReviewSnapshot } from "./review_snapshot";
import type { ReviewStore } from "./storage";

export function archive_item(snapshot: ReviewSnapshot, entry: string) {
  for (const group of snapshot.groups) for (const row of group.rows) {
    const item = ready_items(row).find(i => i.entry === entry);
    if (!item) continue;
    const target = row.documents?.length ? row.documents.find(d => d.id && ready_key(row.id, d.id) === item.key) : row;
    if (target) return { item, target };
  }
}

// 복사할 때 저장된 모든 필드를 보존하고 편집한 준비 체크만 덮어쓴다.
export function with_archive_checks(snapshot: ReviewSnapshot, edits: ReadonlyMap<string, boolean>): ReviewSnapshot {
  if (!edits.size) return snapshot;
  const next = structuredClone(snapshot);
  for (const [entry, ready] of edits) {
    const found = archive_item(next, entry);
    if (!found) throw new Error("archive_target_missing");
    found.target.ready = ready;
  }
  return next;
}

export class ArchiveSourceUnavailable extends Error {
  constructor() { super("archive_source_unavailable"); }
}

// 팀원이 그사이 붙인 증빙과 다른 서류의 상태까지 새 이력에서 이어간다.
export async function prepare_archive_copy(store: ReviewStore, id: string, opened: ReviewSnapshot, edits: ReadonlyMap<string, boolean>) {
  const saved = await store.get_result(id);
  if (!saved || saved.owner_id !== store.user_id) throw new ArchiveSourceUnavailable();
  const latest = saved.snapshot as ReviewSnapshot;
  for (const [entry, value] of edits) {
    const target = archive_item(latest, entry)?.target;
    if (!target || (target.ready !== archive_item(opened, entry)?.target.ready && target.ready !== value)) {
      throw Object.assign(new Error("archive_item_changed"), { code: "40001" });
    }
  }
  return with_archive_checks(latest, edits);
}

// 재시도 때는 요청 ID만 재사용한다. 이미 저장됐다면 그 이력을 열고,
// 미저장임을 확인한 경우에만 최신 원본에 사용자가 바꾼 체크를 다시 반영한다.
export function archive_copy_request(
  store: ReviewStore, id: string, opened: ReviewSnapshot, edits: ReadonlyMap<string, boolean>, title: string
) {
  const request_id = crypto.randomUUID();
  let sent = false;
  return async () => {
    if (sent) {
      const saved = await store.find_saved_result(request_id);
      if (saved) return saved;
    }
    const snapshot = await prepare_archive_copy(store, id, opened, edits);
    sent = true;
    return store.save_result(request_id, snapshot, title);
  };
}

export type ArchiveValue = boolean | EvidenceRef | null;
export type ArchiveChange = {
  id: number; actor_name: string; changed_at: string; item_name: string; field: "ready" | "evidence";
  previous_value: ArchiveValue; next_value: ArchiveValue;
};
export function archive_value(value: ArchiveValue, field: ArchiveChange["field"]) {
  if (typeof value === "boolean") return value ? "완료" : "미완료";
  return value?.name ?? (field === "ready" ? "기록 없음" : "첨부 없음");
}
