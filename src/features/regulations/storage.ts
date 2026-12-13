// 규제 탭 계정 저장 모듈: 진행 초안(regulation_review_drafts)과 저장한 검토 결과(regulation_review_results).
// 화면은 이 모듈의 ReviewStore로만 저장·조회한다(docs/db_rules.md ‘저장·불러오기 함수 모으기’).
//   - 기존 로그인 세션(account_session.tsx의 Supabase 클라이언트)을 그대로 쓴다. 소유자는 DB가 로그인 사용자 ID(auth.uid())로 정하고
//     초안·쓰기는 개인 단위이고 보관함과 그 증빙은 같은 팀도 읽는다.
//   - 쓰기에는 이 저장소를 만든 사용자(작성을 시작한 계정)를 owner_id로 함께 보낸다. SDK는 실제 전송 때 현재 세션을 다시 읽으므로,
//     확인 직후 다른 계정으로 바뀌면 다른 계정의 토큰으로 나갈 수 있다. DB 트리거가 owner_id ≠ auth.uid()인 쓰기를 거절해
//     A가 쓴 내용이 B 소유로 기록되지 않는다(마이그레이션 20261204001000). owner_id는 소유권을 주지 않고 거절 조건으로만 쓰인다.
//   - 요청 전후마다 지금 로그인 세션이 이 저장소의 사용자와 같은지 확인한다. 다르면 account_changed로 끝내고 성공으로 알리지 않는다.
//   - 국가 코드는 DB에 ISO 2글자 대문자(SG, FR)로 저장하고 화면에서는 소문자 코드(sg, fr)를 쓴다.
//   - 서류별 증빙(2026-12-07, evidence.ts): 파일은 비공개 버킷 regulation_evidence의 ‘<사용자 ID>/<파일 ID>’에, 연결 정보는
//     regulation_evidence_files에 둔다(마이그레이션 20261207000300). 파일 ID는 화면이 고른 파일 한 개마다 만들고 다시 시도해도 같다.
//     그래서 올리기가 중간에 실패해 다시 보내도 파일·연결 정보가 한 건씩만 생긴다(이미 있는 파일·이미 있는 행은 성공으로 본다).
//     연결된 파일은 고치거나 지우지 않는다. 보관함 첨부 충돌로 연결되지 않은 업로드만 정리한다. 열 때는 60초짜리 서명 주소를 만든다.
//     목록은 최신 순으로 페이지를 끝까지 읽는다(교체가 500건을 넘어도 서류마다 최신 파일과 오래전 한 번만 올린 서류가 모두 온다).
//     올릴 때는 앱이 확인한 형식(확장자로 정한 경우 포함)을 파일 자체에 붙여 보낸다. 설치된 SDK는 Blob을 multipart로 보내며
//     contentType 옵션 대신 파일의 type을 쓰므로, type이 빈 파일은 application/octet-stream으로 가 버킷에서 거절된다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draft_countries, draft_version, type CountryCode, type DraftPayload, type StoredDraft } from "./review_draft";
import { snapshot_version, type ReviewSnapshot } from "./review_snapshot";
import { evidence_types, type EvidenceFile } from "./evidence";
import { clean_result_title } from "./result_title";
import type { ArchiveValue, ArchiveChange } from "./archive_preparation";
import { check_evidence_file, type EvidenceRef } from "./evidence";

export const evidence_bucket = "regulation_evidence";
// 올릴 증빙 한 건. id는 화면이 만든 파일 ID(UUID), 다시 시도할 때도 같은 값이다.
export type EvidenceUpload = {
  id: string; product_code: string; country: CountryCode; doc_key: string; entry: string;
  file: Blob; file_name: string; mime_type: string;
};

// title: 사용자가 저장할 때 정한 이력 제목(2026-12-09). 제목 칸 이전 이력은 null(화면이 result_title.ts title_of로 기본 형식을 보인다).
export type ResultSummary = { id: string; owner_id: string; product_code: string; product_name: string; country: CountryCode; pending_count: number; saved_at: string; title: string | null };
export type SavedResult = ResultSummary & { snapshot: unknown; archive_version: string | null };
export type EvidenceScope = { product_code: string; country: CountryCode; owner_id?: string };
export type ReviewStore = {
  user_id: string;
  load_drafts: (product_code: string) => Promise<StoredDraft[]>;
  save_draft: (product_code: string, country: CountryCode, draft: DraftPayload) => Promise<{ updated_at: string }>;
  // 페이지를 떠날 때(새로고침·탭 닫기) 보내는 초안. 페이지가 닫혀도 끝까지 가는 요청(keepalive)으로 넘기고 응답은 받지 않는다.
  // 이 사용자로 확인한 토큰이 없거나 본문이 너무 크면 false(화면이 저장하지 않은 내용으로 알린다).
  save_draft_on_exit: (product_code: string, country: CountryCode, draft: DraftPayload) => boolean;
  list_results: () => Promise<ResultSummary[]>;
  get_result: (id: string) => Promise<SavedResult | null>;
  // 현재 사용자가 보낸 저장 요청만 확인한다. 조회 실패와 저장된 건이 없는 경우(null)를 구분한다.
  find_saved_result: (request_id: string) => Promise<ResultSummary | null>;
  // 보관함 사본 전용. DB가 원본 버전 확인과 새 행 생성을 같은 트랜잭션에서 처리한다.
  copy_archive_result: (id: string, request_id: string, expected_version: string, changes: Record<string, boolean>, title: string,
    files?: Record<string, EvidenceRef>) => Promise<ResultSummary | null>;
  // request_id가 같은 저장은 한 건이다(중복 클릭·네트워크 재시도). 이미 저장됐으면 그 결과(처음 저장한 제목 포함)를 돌려준다.
  // 전달한 제목은 화면과 같은 기준으로 검사한다. 생략한 예전 호출은 제목 없이 저장한다.
  save_result: (request_id: string, snapshot: ReviewSnapshot, title?: string) => Promise<ResultSummary>;
  // 본인 또는 팀원 이력 한 건 삭제. 이미 삭제됐거나 권한이 없으면 false.
  delete_result: (id: string, expected_version: string) => Promise<boolean>;
  // 진행 중인 검토는 본인 증빙만 쓴다. 보관함에서는 결과 작성자·제품·국가와 일치하는 파일을 연다.
  list_evidence: (product_code: string) => Promise<EvidenceFile[]>;
  upload_evidence: (upload: EvidenceUpload) => Promise<EvidenceFile>;
  detach_evidence: (id: string) => Promise<void>;
  open_evidence: (id: string, expect: EvidenceScope, archive_file?: boolean) => Promise<string | null>;
  list_archive_changes: (id: string) => Promise<ArchiveChange[]>;
  upload_archive_file: (id: string, file: File) => Promise<EvidenceRef>;
  cleanup_archive_uploads: (ids: string[]) => Promise<void>;
  edit_archive_item: (id: string, request_id: string, key: string, field: ArchiveChange["field"], previous: ArchiveValue, next: ArchiveValue) => Promise<unknown>;
};

export class AccountChangedError extends Error {
  constructor() { super("account_changed"); }
}

export class ArchiveCleanupError extends Error {
  readonly code: string;
  constructor(code: string, cause?: unknown) {
    super("archive_cleanup_unconfirmed", { cause });
    this.code = code;
  }
}

const db_country = (code: CountryCode) => code.toUpperCase();
const app_country = (code: string): CountryCode | null => {
  const lower = code.toLowerCase() as CountryCode;
  return draft_countries.includes(lower) ? lower : null;
};
const summary_columns = "id, owner_id, product_code, product_name, country_code, pending_count, saved_at, title";
const evidence_columns = "id, product_code, country_code, doc_key, entry, file_name, mime_type, size_bytes, created_at, detached";
type EvidenceRow = { id: string; product_code: string; country_code: string; doc_key: string; entry: string; file_name: string; mime_type: string; size_bytes: number; created_at: string };
function to_evidence(row: EvidenceRow & { detached?: boolean }): EvidenceFile | null {
  const country = app_country(row.country_code);
  return country ? { id: row.id, product_code: row.product_code, country, doc_key: row.doc_key, entry: row.entry, file_name: row.file_name,
    mime_type: row.mime_type, size: row.size_bytes, created_at: row.created_at, detached: row.detached === true } : null;
}
// Storage의 ‘이미 있는 파일’ 응답(같은 파일 ID로 다시 올림)
const already_uploaded = (error: { statusCode?: string | number; status?: number; message?: string }) =>
  String(error.statusCode ?? error.status ?? "") === "409" || /already exists|duplicate/i.test(error.message ?? "");
// 증빙 목록 한 번에 읽는 건수. 서버가 이보다 적게 주어도(max_rows) 빈 페이지가 올 때까지 이어 읽는다.
export const evidence_page = 500;
// 올릴 본문: 파일 형식이 앱이 확인한 형식과 다르면(빈 type 등) 같은 내용에 그 형식을 붙인다.
export function evidence_body(file: Blob, mime_type: string): Blob {
  if (!evidence_types[mime_type]) throw new Error("evidence_type_not_allowed");
  return file.type === mime_type ? file : new Blob([file], { type: mime_type });
}

type ResultRow = { id: string; owner_id: string; product_code: string; product_name: string; country_code: string; pending_count: number; saved_at: string; title?: string | null; snapshot?: unknown };

function to_summary(row: ResultRow): ResultSummary | null {
  const country = app_country(row.country_code);
  return country ? { id: row.id, owner_id: row.owner_id, product_code: row.product_code, product_name: row.product_name, country, pending_count: row.pending_count, saved_at: row.saved_at,
    title: typeof row.title === "string" && row.title ? row.title : null } : null;
}

// 페이지를 떠날 때의 요청 한도(브라우저 keepalive 본문 합계 64KiB)보다 작게 둔다. 단위는 최종 JSON 본문의 UTF-8 바이트.
const exit_body_limit = 60_000;

export function supabase_review_store(client: SupabaseClient, user_id: string, endpoint?: { url: string; key: string }): ReviewStore {
  // 이 사용자로 확인한 마지막 접근 토큰(페이지를 떠날 때의 요청에만 쓴다). 다른 사용자의 세션이면 지운다.
  let verified_token: string | null = null;
  // 지금 세션이 이 저장소의 사용자일 때만 요청한다.
  async function ensure() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== user_id) { verified_token = null; throw new AccountChangedError(); }
    verified_token = data.session.access_token;
  }
  // 쓰기가 거절됐을 때 계정이 바뀐 탓이면 account_changed로 바꾼다(화면은 실패 대신 조용히 버린다).
  async function account_or(error: unknown) {
    try { await ensure(); } catch (changed) { return changed; }
    return error;
  }
  async function after<T>(value: T) {
    await ensure();
    return value;
  }
  const drafts = () => client.from("regulation_review_drafts");
  const results = () => client.from("regulation_review_results");
  const archive = () => client.from("regulation_review_archive");
  const evidence = () => client.from("regulation_evidence_files");
  const bucket = () => client.storage.from(evidence_bucket);

  // 정리 대상은 이 요청에서 업로드한 UUID뿐이다. Storage 정책이 이미 연결된 파일을 보호한다.
  async function cleanup_archive_uploads(ids: string[]) {
    if (!ids.length) return;
    await ensure();
    const paths = ids.map(id => `${user_id}/${id}`);
    try {
      const removed = await bucket().remove(paths);
      if (removed.error || !paths.every(path => removed.data?.some(file => file.name === path))) {
        throw new Error("cleanup_failed");
      }
    } catch (error) {
      throw await account_or(error);
    }
  }

  async function find_saved_result(request_id: string) {
    await ensure();
    const { data, error } = await results().select(summary_columns).eq("owner_id", user_id).eq("request_id", request_id).maybeSingle();
    if (error) throw await account_or(error);
    if (data === null) return after(null);
    const summary = data ? to_summary(data as ResultRow) : null;
    if (!summary?.id || summary.owner_id !== user_id) throw new Error("result_lookup_failed");
    return after(summary);
  }

  return {
    user_id,
    async load_drafts(product_code) {
      await ensure();
      // revision 열이 없는 이전 DB에서도 읽을 수 있도록, 본인 초안 행에서 버전을 함께 가져온다.
      const { data, error } = await drafts().select("*").eq("product_code", product_code);
      if (error) throw error;
      return after((data ?? []).flatMap((row): StoredDraft[] => {
        const country = app_country(row.country_code);
        return country ? [{ country, draft: row.draft, updated_at: row.updated_at, revision: row.revision ?? null }] : [];
      }));
    },
    async save_draft(product_code, country, draft) {
      await ensure();
      const { data, error } = await drafts()
        .upsert({ owner_id: user_id, product_code, country_code: db_country(country), draft, draft_version }, { onConflict: "owner_id,product_code,country_code" })
        .select("updated_at").single();
      if (error) throw await account_or(error);
      return after({ updated_at: data.updated_at as string });
    },
    save_draft_on_exit(product_code, country, draft) {
      if (!endpoint || !verified_token || typeof fetch !== "function") return false;
      const body = JSON.stringify({ owner_id: user_id, product_code, country_code: db_country(country), draft, draft_version });
      // 문자열 길이(UTF-16 단위)가 아니라 실제로 보내는 UTF-8 바이트로 잰다(한글은 한 글자 3바이트).
      if (new TextEncoder().encode(body).byteLength > exit_body_limit) return false;
      try {
        void fetch(`${endpoint.url}/rest/v1/regulation_review_drafts?on_conflict=owner_id,product_code,country_code`, {
          method: "POST", keepalive: true, body,
          headers: { apikey: endpoint.key, Authorization: `Bearer ${verified_token}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        }).catch(() => {});
        return true;
      } catch {
        return false;
      }
    },
    async list_results() {
      await ensure();
      const { data, error } = await archive().select(summary_columns).order("saved_at", { ascending: false }).order("id", { ascending: false }).limit(200);
      if (error) throw error;
      return after((data ?? []).flatMap((row) => to_summary(row as ResultRow) ?? []));
    },
    async get_result(id) {
      await ensure();
      // 보관함 뷰의 스냅샷과 삭제 버전을 한 번에 읽는다. 이전 뷰에서도 열람은 허용하되 삭제는 막는다.
      const { data, error } = await archive().select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      const summary = data ? to_summary(data as ResultRow) : null;
      return after(summary ? { ...summary, snapshot: (data as ResultRow).snapshot,
        archive_version: typeof data?.archive_version === "string" ? data.archive_version : null } : null);
    },
    find_saved_result,
    async copy_archive_result(id, request_id, expected_version, changes, title, files) {
      const clean = clean_result_title(title);
      if (!clean) throw new Error("invalid_result_title");
      if (!expected_version) throw new Error("missing_archive_version");
      await ensure();
      // 체크만 바꿀 때는 기존 함수를 사용한다. 첨부가 있으면 새 함수 한 번으로 모두 저장한다.
      const with_files = files && Object.keys(files).length > 0;
      const { data, error } = await client.rpc(with_files ? "copy_regulation_archive_with_files" : "copy_regulation_archive_result", {
        source_key: id, actor: user_id, request_key: request_id, expected_version,
        ready_changes: changes, copy_title: clean,
        ...(with_files ? { evidence_changes: files } : {}),
      });
      if (error) throw await account_or(error);
      if (data === null) return after(null);
      const summary = data ? to_summary(data as ResultRow) : null;
      if (!summary?.id || summary.owner_id !== user_id || summary.id === id) throw new Error("invalid_archive_copy");
      return after(summary);
    },
    async save_result(request_id, snapshot, title) {
      if (title !== undefined) {
        const clean = clean_result_title(title);
        if (!clean) throw new Error("invalid_result_title");
        title = clean;
      }
      await ensure();
      const row = {
        owner_id: user_id, request_id, product_code: snapshot.product.code, product_name: snapshot.product.name, country_code: db_country(snapshot.country.code),
        pending_count: snapshot.pending_count, snapshot, snapshot_version, ...(title ? { title } : {}),
      };
      const inserted = await results().insert(row).select(summary_columns).single();
      if (inserted.error) {
        // 같은 요청이 이미 저장됐다(응답만 못 받은 재시도 등): 그 결과를 쓴다.
        if (inserted.error.code !== "23505") throw await account_or(inserted.error);
        const existing = await find_saved_result(request_id);
        if (!existing) throw new Error("result_save_failed");
        return existing;
      }
      const data = inserted.data as ResultRow | null;
      const summary = data ? to_summary(data) : null;
      if (!summary) throw new Error("result_save_failed");
      return after(summary);
    },
    async delete_result(id, expected_version) {
      await ensure();
      if (!expected_version) throw new Error("missing_archive_version");
      const { data, error } = await client.rpc("delete_regulation_archive_result", {
        result_key: id, actor: user_id, expected_version,
      });
      if (error) throw await account_or(error);
      return after(data === true);
    },
    async list_evidence(product_code) {
      await ensure();
      // 최신 순(created_at, 같으면 id)으로 페이지를 이어 읽는다. 읽는 사이 새 파일이 들어와도 뒤로 밀린 행이 다시 올 뿐 빠지지 않는다(같은 id는 한 번만).
      const files: EvidenceFile[] = [];
      const seen = new Set<string>();
      for (let from = 0; ;) {
        const { data, error } = await evidence().select(evidence_columns).eq("owner_id", user_id).eq("product_code", product_code)
          .order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + evidence_page - 1);
        if (error) throw error;
        const rows = (data ?? []) as EvidenceRow[];
        const fresh = rows.filter((row) => !seen.has(row.id));
        if (!fresh.length) break;
        for (const row of fresh) {
          seen.add(row.id);
          const file = to_evidence(row);
          if (file) files.push(file);
        }
        from += rows.length;
      }
      return after(files);
    },
    async upload_evidence(upload) {
      await ensure();
      // 1) 파일: 경로는 사용자 ID/파일 ID(원래 파일명은 넣지 않는다). 덮어쓰지 않는다(upsert false). 이미 있으면 앞선 시도가 올린 것이다.
      const object_path = `${user_id}/${upload.id}`;
      const put = await bucket().upload(object_path, evidence_body(upload.file, upload.mime_type), { contentType: upload.mime_type, upsert: false, cacheControl: "3600" });
      if (put.error && !already_uploaded(put.error as never)) throw await account_or(put.error);
      // 2) 연결 정보: 같은 id가 이미 있으면(응답만 못 받은 재시도) 그 행을 쓴다.
      const row = {
        id: upload.id, owner_id: user_id, product_code: upload.product_code, country_code: db_country(upload.country), doc_key: upload.doc_key,
        entry: upload.entry, object_path, file_name: upload.file_name, mime_type: upload.mime_type, size_bytes: upload.file.size,
      };
      const inserted = await evidence().insert(row).select(evidence_columns).single();
      let data = inserted.data as EvidenceRow | null;
      if (inserted.error) {
        if (inserted.error.code !== "23505") throw await account_or(inserted.error);
        const existing = await evidence().select(evidence_columns).eq("owner_id", user_id).eq("id", upload.id).single();
        if (existing.error) throw existing.error;
        data = existing.data as EvidenceRow;
      }
      const file = data ? to_evidence(data) : null;
      if (!file) throw new Error("evidence_save_failed");
      return after(file);
    },
    async detach_evidence(id) {
      await ensure();
      const { error } = await client.rpc("detach_regulation_evidence", { file_id: id });
      if (error) throw await account_or(error);
      await ensure();
    },
    async list_archive_changes(id) {
      await ensure();
      const changes: ArchiveChange[] = [];
      for (;;) {
        const { data, error } = await client.from("regulation_archive_changes")
          .select("id,actor_name,changed_at,item_name,field,previous_value,next_value").eq("result_id", id)
          .order("id", { ascending: true }).gt("id", changes.at(-1)?.id ?? 0).limit(200);
        if (error) throw error;
        if (!data?.length) return after(changes.reverse());
        changes.push(...data as ArchiveChange[]);
      }
    },
    cleanup_archive_uploads,
    async upload_archive_file(id, file) {
      const checked = check_evidence_file(file);
      if (!checked.ok) throw new Error(checked.message);
      await ensure();
      const put = await bucket().upload(`${user_id}/${id}`, evidence_body(file, checked.type), { upsert: false });
      if (put.error && !already_uploaded(put.error as never)) throw await account_or(put.error);
      return after({ id, name: checked.name, archive: true });
    },
    async edit_archive_item(id, request_id, key, field, previous, next) {
      await ensure();
      const { data, error } = await client.rpc("edit_regulation_archive_item", {
        result_key: id, actor: user_id, request_key: request_id, item_key: key, field_name: field, expected: previous, replacement: next,
      });
      // SELECT INTO STRICT에서 원본·서류가 없거나(P0002) 중복된 경우(P0003)도 연결 실패가 확정된다.
      // 새 파일 한 건만 정리하고, 응답 유실·일반 오류는 같은 ID로 재시도할 수 있게 둔다.
      if (error && ((error.code === "40001" && error.message === "archive_item_changed") ||
          error.code === "P0002" || error.code === "P0003") &&
          field === "evidence" && next && typeof next === "object" && next.archive && next.id === request_id) {
        try {
          await cleanup_archive_uploads([request_id]);
        } catch (failure) {
          if (failure instanceof AccountChangedError) throw failure;
          throw new ArchiveCleanupError(error.code, error);
        }
      }
      if (error) throw await account_or(error);
      return after(data);
    },
    async open_evidence(id, expect, archive_file) {
      await ensure();
      let object_path: string | null;
      if (archive_file || (expect.owner_id && expect.owner_id !== user_id)) {
        const { data, error } = await client.rpc(archive_file ? "regulation_collaboration_file_path" : "regulation_archive_evidence_path", {
          file_id: id, author_id: expect.owner_id, product: expect.product_code, country: db_country(expect.country),
        });
        if (error) throw error;
        object_path = data;
      } else {
        const { data, error } = await evidence().select("object_path").eq("id", id).eq("owner_id", user_id)
          .eq("product_code", expect.product_code).eq("country_code", db_country(expect.country)).maybeSingle();
        if (error) throw error;
        object_path = data?.object_path;
      }
      if (!object_path) return after(null);
      const signed = await bucket().createSignedUrl(object_path, 60);
      if (signed.error) throw await account_or(signed.error);
      return after(signed.data?.signedUrl ?? null);
    },
  };
}
