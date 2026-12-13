import type { EvidenceRef } from "./evidence";
import { ready_items, ready_key } from "./ready_checks";
import { parse_snapshot, type ReviewSnapshot } from "./review_snapshot";
import { AccountChangedError, ArchiveCleanupError, type ReviewStore } from "./storage";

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

// 체크와 증빙은 별개로 대조한다. 팀원이 같은 서류의 다른 칸을 고친 경우는 최신 값을 보존한다.
export async function prepare_archive_copy(store: ReviewStore, id: string, opened: ReviewSnapshot,
  edits: ReadonlyMap<string, boolean>, files: ReadonlyMap<string, File> = new Map()) {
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
  for (const entry of files.keys()) {
    const before = archive_item(opened, entry);
    const current = archive_item(latest, entry);
    const old = before?.target.evidence;
    const now = current?.target.evidence;
    if (!before || !current || old?.id !== now?.id || old?.name !== now?.name || old?.archive !== now?.archive) {
      throw Object.assign(new Error("archive_item_changed"), { code: "40001" });
    }
  }
  return { version: saved.archive_version, changes: Object.fromEntries(changes) };
}

// 재시도 때는 요청 ID만 재사용한다. 이미 저장됐다면 그 이력을 열고,
// 미저장임을 확인한 경우에만 최신 원본에 사용자가 바꾼 체크를 다시 반영한다.
export function archive_copy_request(
  store: ReviewStore, id: string, opened: ReviewSnapshot, edits: ReadonlyMap<string, boolean>, title: string,
  files: ReadonlyMap<string, File> = new Map()
) {
  const request_id = crypto.randomUUID();
  const uploads = Array.from(files, ([entry, file]) => ({ entry, file, id: crypto.randomUUID() }));
  const uploaded = new Map<string, EvidenceRef>();
  let sent = false;
  return async () => {
    if (sent) {
      const saved = await store.find_saved_result(request_id);
      if (saved) return saved;
    }
    let awaiting_reply = false;
    try {
      for (let attempt = 0; ; attempt++) {
        const { version, changes } = await prepare_archive_copy(store, id, opened, edits, files);
        for (const upload of uploads) {
          const key = archive_item(opened, upload.entry)!.item.key;
          if (!uploaded.has(key)) uploaded.set(key, await store.upload_archive_file(upload.id, upload.file));
        }
        sent = true;
        awaiting_reply = true;
        try {
          const saved = await store.copy_archive_result(id, request_id, version, changes, title,
            uploaded.size ? Object.fromEntries(uploaded) : undefined);
          awaiting_reply = false;
          if (!saved) throw new ArchiveSourceUnavailable();
          return saved;
        } catch (error) {
          // 조회와 잠금 사이에 버전이 바뀐 경우에만 파일과 요청 ID를 유지한 채 한 번 더 대조한다.
          const failure = error as { code?: string; message?: string } | null;
          if (failure?.code !== "40001" || failure.message !== "archive_source_changed") throw error;
          awaiting_reply = false;
          if (attempt) throw error;
        }
      }
    } catch (error) {
      // 응답 유실은 성공했을 수도 있다. 원본 변경·삭제, 입력 거절, 함수 누락 등 확정된 실패만 정리한다.
      const code = (error as { code?: string } | null)?.code ?? "";
      const rejected = ["PGRST202", "22023", "42501", "P0002", "P0003"].includes(code);
      if (uploaded.size && !(error instanceof AccountChangedError) && (!awaiting_reply || rejected)) {
        const ids = Array.from(uploaded.values(), file => file.id);
        uploaded.clear();
        try { await store.cleanup_archive_uploads(ids); }
        catch (failure) {
          if (failure instanceof AccountChangedError) throw failure;
          throw new ArchiveCleanupError(code, error);
        }
      }
      throw error;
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
