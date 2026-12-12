import type { EvidenceRef } from "./evidence";
import { ready_items, ready_key } from "./ready_checks";
import { parse_snapshot, type ReviewSnapshot } from "./review_snapshot";
import type { ReviewStore } from "./storage";

export function archive_item(snapshot: ReviewSnapshot, entry: string) {
  for (const group of snapshot.groups) for (const row of group.rows) {
    const item = ready_items(row).find(i => i.entry === entry);
    if (!item) continue;
    const target = row.documents?.length ? row.documents.find(d => d.id && ready_key(row.id, d.id) === item.key) : row;
    if (target) return { item, target };
  }
}

// 편집 중인 화면의 미리보기. 실제 사본은 DB에서 잠근 원본으로 만든다.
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

// 화면의 대상 범위까지 확인한 뒤 서버에 전달할 서류 키와 체크 값만 추린다.
export async function prepare_archive_copy(store: ReviewStore, id: string, opened: ReviewSnapshot, edits: ReadonlyMap<string, boolean>) {
  const saved = await store.get_result(id);
  if (!saved || saved.id !== id || saved.owner_id !== store.user_id) throw new ArchiveSourceUnavailable();
  if (!saved.archive_version) throw new Error("missing_archive_version");
  const latest = parse_snapshot(saved.snapshot);
  if (!latest) throw new Error("invalid_snapshot");
  const changes = new Map<string, boolean>();
  for (const [entry, value] of edits) {
    const before = archive_item(opened, entry);
    const current = archive_item(latest, entry);
    if (!before || !current || (current.target.ready !== before.target.ready && current.target.ready !== value)) {
      throw Object.assign(new Error("archive_item_changed"), { code: "40001" });
    }
    changes.set(current.item.key, value);
  }
  return { version: saved.archive_version, changes: Object.fromEntries(changes) };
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
    // 조회와 잠금 사이에 원본이 바뀌면 DB가 삽입 전에 거절한다. 이 경우에만 한 번 다시 대조한다.
    for (let attempt = 0; ; attempt++) {
      const { version, changes } = await prepare_archive_copy(store, id, opened, edits);
      sent = true;
      try {
        const saved = await store.copy_archive_result(id, request_id, version, changes, title);
        if (!saved) throw new ArchiveSourceUnavailable();
        return saved;
      } catch (error) {
        const failure = error as { code?: string; message?: string } | null;
        if (attempt || failure?.code !== "40001" || failure.message !== "archive_source_changed") throw error;
      }
    }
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
