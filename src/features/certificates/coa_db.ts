// CoA 팀 공용 저장소: 원본(coa_originals)·원본 파일(coa_files + 비공개 버킷 coa_files)·번역본(coa_translations)을 팀 DB(Supabase)에서 읽고 쓴다.
// 표·권한·함수는 supabase/migrations/20261208000100_coa_shared_storage.sql. 화면은 coa_storage.ts의 함수로만 쓴다.
//   - 로그인 세션은 내 계정 화면과 같은 클라이언트(account_session.tsx account_client). 팀원 판별·사람·시각은 DB가 정한다.
//   - 로그인하지 않았으면 읽지도 쓰지도 않는다 (CoaLoginRequired).
//   - 새 원본: 파일을 버킷 '<원본 ID>/<파일 ID>'에 올린 뒤 coa_register_original() 한 번. 실패하면 올린 파일을 지운다.
//   - 번역본 저장: 추가·고침. 검수 완료는 coa_approve_translation()으로만 (화면에서 대조한 원본 파일 ID를 함께 보냄).
//   - PM 저장 기준(2026-12-10, 20261210000200_coa_private_drafts.sql): 임시 저장본은 만든 사람만 보고, [검수 완료 저장]한 결과(shared)는 팀원 모두.
//     같은 원본·언어에 내 임시 저장본과 저장한 결과가 함께 있으면 목록에는 내 임시 저장본 하나만 보인다(shared_id로 저장한 결과를 가리킴).
//     저장한 결과를 열어 고친 뒤 임시 저장하면 내 임시 저장본이 새로 생기고, 검수 완료 저장하면 저장한 결과에 덮어쓴다.
//   - 삭제: deleted_at만 채운다(실제로 지우지 않음). 원본을 지우면 그 번역본은 화면에서 함께 숨긴다(행은 그대로).
//   - 원본 파일은 목록을 읽을 때 받지 않는다(한 건이 20MB까지). 열 때 original_file()로 받아 이 화면이 떠 있는 동안 기억한다.
// 이 파일은 React를 쓰지 않는다 (시험에서 가짜 클라이언트로 돌릴 수 있게).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocBlock } from "./coa_document";
import type { CoaOriginal, CoaStatus, CoaTranslation, HistoryEntry, ReadMethod } from "./coa_storage";

export class CoaStoreError extends Error {}
/** 로그인하지 않아 팀 보관함을 읽거나 쓸 수 없음 */
export class CoaLoginRequired extends CoaStoreError {}
/**
 * 일을 시작한 계정과 쓰는 순간의 계정이 다르거나 계정을 확인할 수 없어 쓰지 않음 (PR #56 4차 리뷰 — 다른 화면으로 옮겨 간 뒤 끝난 AI 번역을
 * 저장하는 도중에 계정이 바뀌면 앞 계정의 번역이 새 계정의 초안으로 들어갈 수 있었음)
 */
export class CoaAccountChanged extends CoaStoreError {
  constructor() {
    super("작업 중에 계정이 바뀌어 저장하지 않았습니다.");
  }
}

export const coa_bucket = "coa_files";
/** 버킷·표가 받는 파일 형식 (마이그레이션과 같은 목록) */
const allowed_mimes = [
  "application/pdf", "image/png", "image/jpeg", "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain", "text/csv",
];
const max_file_bytes = 20 * 1024 * 1024;

type Row = Record<string, unknown>;
type DbError = { message?: string; code?: string; details?: string | null; hint?: string | null; statusCode?: string | number; status?: number };
type Result = { data: unknown; error: DbError | null };

const original_columns = "id, product_code, product_name, title, current_file_id, file_hash, pages, missing_pages, read_version, source_lang, lang_by, read_status, read_method, read_note, source_text, lot_no, note, pinned, created_by, created_at, updated_at";
const translation_columns = "id, original_id, target_lang, country_code, label, note, pages_confirmed, blocks, status, ai_model, edited_at, approved_by, approved_at, history, shared, created_by, created_at, updated_by, updated_at";
const file_columns = "id, original_id, file_name, mime_type, size_bytes";
const page_size = 500;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const nullable_text = (value: unknown) => (typeof value === "string" && value ? value : null);
/**
 * DB에서 읽은 칸 하나가 화면이 쓸 수 있는 모양인지 (종류·글·표 행과 칸). 깨진 칸이 하나라도 있으면 그 번역본은 목록에서 뺀다 —
 * DB를 앱 밖에서 고쳐 [{"kind":"table"}]·[null]처럼 되면 화면의 대조 계산이 멈췄다 (2026-12-11 무작위 시험)
 */
const cell_shape_ok = (cell: unknown) => typeof cell === "object" && cell !== null && typeof (cell as { source?: unknown }).source === "string" && typeof (cell as { target?: unknown }).target === "string";
function block_shape_ok(block: unknown) {
  if (typeof block !== "object" || block === null) return false;
  const { id, kind } = block as { id?: unknown; kind?: unknown };
  if (typeof id !== "string" || typeof kind !== "string") return false;
  if (kind === "table") {
    const rows = (block as { rows?: unknown }).rows;
    return Array.isArray(rows) && rows.every((row) => typeof row === "object" && row !== null && Array.isArray((row as { cells?: unknown }).cells) && (row as { cells: unknown[] }).cells.every(cell_shape_ok));
  }
  return ["title", "heading", "paragraph", "bullet", "signature"].includes(kind) && cell_shape_ok(block);
}
const numbers = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
const statuses: CoaStatus[] = ["draft", "review", "needs_fix", "approved", "needs_rereview"];
const read_methods: ReadMethod[] = ["pdf_text", "office_text", "plain_text", "ai_ocr", "manual"];

/** DB 오류 → 화면 안내 */
function error_text(error: unknown, fallback: string) {
  const db = (error && typeof error === "object" ? error : {}) as DbError;
  const message = text(db.message);
  if (/duplicate file/i.test(message)) return "같은 파일이 이미 보관함에 있습니다. 보관함에서 열어 주세요.";
  if (/coa_translations_live_shared/i.test(message)) return "그사이 다른 팀원이 같은 언어의 번역본을 저장했습니다. 새로고침한 뒤 다시 저장해 주세요.";
  if (/coa_translations_live_draft/i.test(message)) return "이 원본에는 같은 언어의 내 임시 저장본이 이미 있습니다. 새로고침한 뒤 그 번역본을 열어 주세요.";
  if (/coa_translations_live_lang/i.test(message) || (db.code === "23505" && /target_lang/i.test(`${message} ${text(db.details)}`))) return "이 원본에는 같은 언어의 번역본이 이미 있습니다. 새로고침한 뒤 그 번역본을 열어 주세요.";
  if (/original file changed/i.test(message) || db.code === "40001") return "그사이 다른 팀원이 원본 파일을 바꿨습니다. 새로고침해 새 원본과 대조한 뒤 다시 검수 완료해 주세요.";
  if (/translation not found|original deleted|original not found/i.test(message)) return "그사이 삭제된 자료입니다. 새로고침해 주세요.";
  if (db.code === "42501" || /row-level security|permission denied|not allowed/i.test(message)) return "저장 권한이 없습니다. 혜윰 팀원 계정인지 관리자에게 확인해 주세요.";
  if (/mime|not supported|invalid_mime_type/i.test(message)) return "이 파일 형식은 팀 보관함에 올릴 수 없습니다.";
  if (/exceeded the maximum|too large|payload too large/i.test(message) || String(db.statusCode ?? db.status ?? "") === "413") return "파일이 너무 큽니다. 20MB 이하 파일만 올릴 수 있습니다.";
  if (error instanceof TypeError || /failed to fetch|network|load failed/i.test(message)) return "팀 DB에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.";
  // 팀 DB에 이 코드가 쓰는 칸·함수가 없다 = 마이그레이션이 덜 적용됨 (2026-12-12 — coa_translations.shared 칸이 없어 보관함이 비어 보였음)
  if (db.code === "42703" || db.code === "42883" || db.code === "PGRST202" || db.code === "PGRST204") return "팀 DB가 최신이 아니어서 보관함을 읽거나 쓸 수 없습니다. DB 담당자에게 CoA 마이그레이션 적용을 요청해 주세요.";
  // 안내로 바꾸지 못한 오류는 원인을 찾을 수 있게 브라우저 콘솔에 남긴다 (2026-12-12 — '보관함을 불러오지 못했습니다'만 떠서 어느 조회가 왜 실패했는지 알 수 없었음).
  // DB가 돌려준 오류 코드·문구뿐이고 키·자료 내용은 들어 있지 않다
  console.error("[coa_db]", fallback, { code: db.code, message, details: text(db.details), hint: text((db as { hint?: unknown }).hint) });
  return fallback;
}

/** 화면의 원본 값 → DB 열. 화면이 정하지 않는 값(파일·사람·시각)은 보내지 않는다 */
function original_fields(patch: Partial<CoaOriginal>): Row {
  const fields: Row = {};
  if (patch.product_code !== undefined) fields.product_code = patch.product_code;
  if (patch.product_name !== undefined) fields.product_name = patch.product_name.slice(0, 200);
  if (patch.title !== undefined) fields.title = patch.title.trim().slice(0, 200);
  if ("pages" in patch) fields.pages = patch.pages ?? null;
  if ("missing_pages" in patch) fields.missing_pages = patch.missing_pages ?? [];
  if (patch.read_version !== undefined) fields.read_version = patch.read_version;
  if (patch.source_lang !== undefined) fields.source_lang = patch.source_lang;
  if (patch.lang_by !== undefined) fields.lang_by = patch.lang_by;
  if (patch.read_status !== undefined) fields.read_status = patch.read_status;
  if ("read_method" in patch) fields.read_method = patch.read_method ?? null;
  if (patch.read_note !== undefined) fields.read_note = patch.read_note.slice(0, 1000);
  if ("source_text" in patch) fields.source_text = patch.source_text ?? null;
  if ("lot" in patch) fields.lot_no = patch.lot ? patch.lot.slice(0, 100) : null;
  if ("note" in patch) fields.note = (patch.note ?? "").slice(0, 2000);
  if (patch.pinned !== undefined) fields.pinned = patch.pinned;
  return fields;
}

/** 화면의 번역본 값 → DB 열 (상태는 따로 다룬다: 검수 완료는 함수로만) */
function translation_fields(patch: Partial<CoaTranslation>): Row {
  const fields: Row = {};
  if ("country" in patch) fields.country_code = patch.country && /^[A-Za-z]{2}$/.test(patch.country) ? patch.country.toUpperCase() : null;
  if (patch.label !== undefined) fields.label = patch.label.slice(0, 200);
  if ("note" in patch) fields.note = (patch.note ?? "").slice(0, 2000);
  if (patch.blocks !== undefined) fields.blocks = patch.blocks;
  if ("ai_model" in patch) fields.ai_model = patch.ai_model ? patch.ai_model.slice(0, 100) : null;
  if (patch.history !== undefined) fields.history = patch.history;
  return fields;
}

export function create_coa_db(get_client: () => SupabaseClient | null, on_changed: () => void) {
  /** 받은 원본 파일 (파일 ID → Blob). 이 화면이 떠 있는 동안만 기억한다 */
  const files = new Map<string, Blob>();
  let names: Record<string, string> = {};
  let names_at = 0;
  let watching = false;

  /** 로그인한 팀 DB 클라이언트와 지금 사용자 */
  async function session() {
    const db = get_client();
    if (!db) throw new CoaLoginRequired("팀 DB 연결 설정을 확인해 주세요.");
    if (!watching) {
      watching = true;
      try {
        // 로그인·로그아웃하면 보관함을 다시 읽게 알린다 (알림은 잠금 안에서 불리므로 끝난 뒤에)
        let last: string | null | undefined;
        db.auth.onAuthStateChange((event, next) => {
          const id = event === "SIGNED_OUT" ? null : (next?.user.id ?? null);
          if (last !== undefined && id !== last) {
            files.clear();
            setTimeout(on_changed, 0);
          }
          last = id;
        });
      } catch {
        // 알림을 못 걸어도 읽기·쓰기는 된다
      }
    }
    const { data } = await db.auth.getSession();
    const user = data.session?.user;
    if (!user) throw new CoaLoginRequired("로그인하면 팀 CoA 보관함이 보입니다. 왼쪽 아래 계정에서 로그인해 주세요.");
    const meta = (user.user_metadata ?? {}) as Row;
    const name = [meta.display_name, meta.full_name, meta.name].map((value) => text(value).trim()).find(Boolean) ?? "";
    return { db, user_id: user.id, name };
  }

  /**
   * expected(일을 시작한 계정 ID)가 주어지면, 지금 로그인한 계정이 그 계정일 때만 지나간다. 다르거나 확인할 수 없으면(로그아웃·오류·빈 값) CoaAccountChanged.
   * 쓰기 요청 바로 앞마다 부른다. 주어지지 않으면(undefined) 확인하지 않는다 (담당자가 직접 누른 저장)
   */
  async function same_account(expected: string | null | undefined) {
    if (expected === undefined) return;
    let now: string | null = null;
    try {
      now = (await get_client()?.auth.getSession())?.data.session?.user.id ?? null;
    } catch {
      now = null;
    }
    if (!expected || now !== expected) throw new CoaAccountChanged();
  }

  async function send(request: PromiseLike<Result>, fallback: string): Promise<unknown> {
    let result: Result;
    try {
      result = await request;
    } catch (error) {
      throw new CoaStoreError(error_text(error, fallback));
    }
    if (result.error) throw new CoaStoreError(error_text(result.error, fallback));
    return result.data;
  }

  async function read_all(page: (from: number, to: number) => PromiseLike<Result>, fallback: string): Promise<Row[]> {
    const rows: Row[] = [];
    for (let from = 0; ; from += page_size) {
      const chunk = await send(page(from, from + page_size - 1), fallback);
      const list = Array.isArray(chunk) ? (chunk as Row[]) : [];
      rows.push(...list);
      if (list.length < page_size) return rows;
    }
  }

  /** 팀원 이름 (계정 ID → 표시 이름, 10분마다 다시). 함수가 DB에 없거나 실패하면 전에 읽은 값 유지(내 이름만 보임) */
  async function load_names(db: SupabaseClient) {
    if (Date.now() - names_at < 600_000) return;
    names_at = Date.now();
    try {
      const { data, error } = await db.rpc("eyum_member_names");
      if (error || !Array.isArray(data)) return;
      const found: Record<string, string> = {};
      for (const row of data as Row[]) if (text(row.user_id) && text(row.display_name).trim()) found[text(row.user_id)] = text(row.display_name).trim();
      names = found;
    } catch {
      // 이름을 못 읽어도 목록은 보인다
    }
  }
  const namer = (me: { user_id: string; name: string }) => (id: unknown) => {
    const key = text(id);
    return key ? names[key] || (key === me.user_id ? me.name : "") : "";
  };

  function to_original(row: Row, file: Row | undefined): CoaOriginal | null {
    if (!text(row.id) || !file) return null;
    const file_id = text(file.id);
    const mime = text(file.mime_type);
    const missing = numbers(row.missing_pages);
    return {
      id: text(row.id),
      product_code: text(row.product_code),
      product_name: text(row.product_name),
      title: text(row.title),
      file_name: text(file.file_name),
      mime,
      size: typeof file.size_bytes === "number" ? file.size_bytes : Number(file.size_bytes) || 0,
      pages: typeof row.pages === "number" ? row.pages : null,
      ...(missing.length ? { missing_pages: missing } : {}),
      read_version: typeof row.read_version === "number" ? row.read_version : 1,
      // 아직 받지 않은 파일은 빈 Blob (original_file()로 받는다)
      file: files.get(file_id) ?? new Blob([], { type: mime }),
      file_id,
      file_hash: text(row.file_hash),
      source_lang: text(row.source_lang) || "unknown",
      lang_by: row.lang_by === "ai" || row.lang_by === "person" ? row.lang_by : "rule",
      read_status: row.read_status === "extracted" || row.read_status === "ocr_required" ? row.read_status : "failed",
      read_method: read_methods.includes(row.read_method as ReadMethod) ? (row.read_method as ReadMethod) : null,
      read_note: text(row.read_note),
      source_text: nullable_text(row.source_text),
      lot: nullable_text(row.lot_no),
      ...(text(row.note) ? { note: text(row.note) } : {}),
      pinned: row.pinned === true,
      created_at: text(row.created_at),
      created_by: "",
      updated_at: text(row.updated_at),
    };
  }

  function to_translation(row: Row, name_of: (id: unknown) => string): CoaTranslation | null {
    if (!text(row.id) || !text(row.original_id) || !Array.isArray(row.blocks) || !row.blocks.every(block_shape_ok)) return null;
    const pages = numbers(row.pages_confirmed);
    return {
      id: text(row.id),
      original_id: text(row.original_id),
      target_lang: text(row.target_lang),
      country: nullable_text(row.country_code),
      label: text(row.label),
      ...(text(row.note) ? { note: text(row.note) } : {}),
      ...(pages.length ? { pages_confirmed: pages } : {}),
      blocks: row.blocks as DocBlock[],
      status: statuses.includes(row.status as CoaStatus) ? (row.status as CoaStatus) : "draft",
      ai_model: nullable_text(row.ai_model),
      created_at: text(row.created_at),
      created_by: name_of(row.created_by),
      updated_at: text(row.updated_at),
      updated_by: name_of(row.updated_by),
      ...(text(row.edited_at) ? { edited_at: text(row.edited_at) } : {}),
      approved_at: nullable_text(row.approved_at),
      approved_by: row.approved_at ? name_of(row.approved_by) || null : null,
      history: Array.isArray(row.history) ? (row.history as HistoryEntry[]) : [],
      shared: row.shared === true,
    };
  }

  /**
   * 화면에 보일 번역본: 원본·언어마다 하나. 내 임시 저장본이 있으면 그것, 없으면 저장한 결과.
   * shared_id = 같은 원본·언어의 저장한 결과 ID (없으면 null). 다른 사람의 임시 저장본은 DB가 주지 않지만 한 번 더 거른다
   */
  function visible(rows: Row[], me: { user_id: string }, name_of: (id: unknown) => string): CoaTranslation[] {
    const key = (row: Row) => `${text(row.original_id)}\n${text(row.target_lang)}`;
    const own = rows.filter((row) => row.shared !== true && text(row.created_by) === me.user_id);
    const shared_of = new Map(rows.filter((row) => row.shared === true).map((row) => [key(row), text(row.id)]));
    const drafted = new Set(own.map(key));
    return rows.flatMap((row) => {
      const shown = row.shared === true ? !drafted.has(key(row)) : own.includes(row);
      const translation = shown ? to_translation(row, name_of) : null;
      return translation ? [{ ...translation, shared_id: shared_of.get(key(row)) ?? null }] : [];
    });
  }

  /** 한 원본·언어에서 화면에 보일 번역본 */
  async function read_visible(me: { db: SupabaseClient; user_id: string }, original_id: string, target_lang: string, name_of: (id: unknown) => string) {
    const rows = (await send(
      me.db.from("coa_translations").select(translation_columns).eq("original_id", original_id).eq("target_lang", target_lang).is("deleted_at", null),
      "번역본을 불러오지 못했습니다.",
    )) as Row[] | null;
    return visible(rows ?? [], me, name_of)[0] ?? null;
  }

  /** 한 번역본에 같은 원본·언어의 저장한 결과 ID를 붙인다 */
  async function with_shared_id(me: { db: SupabaseClient }, translation: CoaTranslation): Promise<CoaTranslation> {
    if (translation.shared) return { ...translation, shared_id: translation.id };
    const row = (await send(
      me.db.from("coa_translations").select("id").eq("original_id", translation.original_id).eq("target_lang", translation.target_lang).eq("shared", true).is("deleted_at", null).maybeSingle(),
      "번역본을 불러오지 못했습니다.",
    )) as Row | null;
    return { ...translation, shared_id: row ? text(row.id) : null };
  }

  /** 원본 행들에 지금 파일 정보(이름·형식·크기)를 붙인다 */
  async function with_files(db: SupabaseClient, rows: Row[], name_of: (id: unknown) => string): Promise<CoaOriginal[]> {
    const ids = [...new Set(rows.map((row) => text(row.current_file_id)).filter(Boolean))];
    const found = new Map<string, Row>();
    for (let index = 0; index < ids.length; index += 100) {
      const chunk = (await send(db.from("coa_files").select(file_columns).in("id", ids.slice(index, index + 100)), "보관함을 불러오지 못했습니다.")) as Row[] | null;
      for (const file of chunk ?? []) found.set(text(file.id), file);
    }
    return rows.flatMap((row): CoaOriginal[] => {
      const original = to_original(row, found.get(text(row.current_file_id)));
      return original ? [{ ...original, created_by: name_of(row.created_by) }] : [];
    });
  }

  async function read_original(db: SupabaseClient, id: string, name_of: (id: unknown) => string) {
    const row = (await send(db.from("coa_originals").select(original_columns).eq("id", id).is("deleted_at", null).maybeSingle(), "원본을 불러오지 못했습니다.")) as Row | null;
    if (!row) return undefined;
    return (await with_files(db, [row], name_of))[0];
  }

  async function read_translation(db: SupabaseClient, id: string, name_of: (id: unknown) => string) {
    const row = (await send(db.from("coa_translations").select(translation_columns).eq("id", id).is("deleted_at", null).maybeSingle(), "번역본을 불러오지 못했습니다.")) as Row | null;
    return row ? to_translation(row, name_of) : null;
  }

  return {
    async list_originals(): Promise<CoaOriginal[]> {
      const me = await session();
      await load_names(me.db);
      const fallback = "보관함을 불러오지 못했습니다.";
      const rows = await read_all((from, to) => me.db.from("coa_originals").select(original_columns).is("deleted_at", null).order("created_at").order("id").range(from, to), fallback);
      return with_files(me.db, rows, namer(me));
    },

    async get_original(id: string): Promise<CoaOriginal | undefined> {
      const me = await session();
      return read_original(me.db, id, namer(me));
    },

    /** 번역본 목록 (지운 번역본과, 지운 원본의 번역본은 빼고) */
    async list_translations(): Promise<CoaTranslation[]> {
      const me = await session();
      await load_names(me.db);
      const fallback = "보관함을 불러오지 못했습니다.";
      const [rows, live] = await Promise.all([
        read_all((from, to) => me.db.from("coa_translations").select(translation_columns).is("deleted_at", null).order("created_at").order("id").range(from, to), fallback),
        read_all((from, to) => me.db.from("coa_originals").select("id").is("deleted_at", null).order("id").range(from, to), fallback),
      ]);
      const live_ids = new Set(live.map((row) => text(row.id)));
      return visible(rows.filter((row) => live_ids.has(text(row.original_id))), me, namer(me));
    },

    /** 원본 파일을 받는다 (이미 받았으면 그대로). 화면이 떠 있는 동안 기억한다 */
    async original_file(original: CoaOriginal): Promise<Blob> {
      if (original.file.size > 0 || !original.file_id) return original.file;
      const cached = files.get(original.file_id);
      if (cached) return cached;
      const me = await session();
      let result: { data: Blob | null; error: DbError | null };
      try {
        result = await me.db.storage.from(coa_bucket).download(`${original.id}/${original.file_id}`);
      } catch (error) {
        throw new CoaStoreError(error_text(error, "원본 파일을 받지 못했습니다. 다시 시도해 주세요."));
      }
      if (result.error || !result.data) throw new CoaStoreError(error_text(result.error, "원본 파일을 받지 못했습니다. 다시 시도해 주세요."));
      const blob = result.data.type === original.mime ? result.data : new Blob([result.data], { type: original.mime });
      files.set(original.file_id, blob);
      return blob;
    },

    /** 새 원본 등록: 파일을 올리고 원본·파일 기록을 한 번에 남긴다. 실패하면 올린 파일을 지운다 */
    async register_original(original: CoaOriginal): Promise<CoaOriginal> {
      const me = await session();
      if (!allowed_mimes.includes(original.mime)) throw new CoaStoreError("이 파일 형식은 팀 보관함에 올릴 수 없습니다.");
      if (original.file.size < 1 || original.file.size > max_file_bytes) throw new CoaStoreError("20MB 이하 파일만 올릴 수 있습니다.");
      const file_id = crypto.randomUUID();
      const path = `${original.id}/${file_id}`;
      // SDK는 Blob의 type을 형식으로 보낸다. 앱이 확장자로 정한 형식과 다르면(빈 type 등) 같은 내용에 그 형식을 붙인다
      const body = original.file.type === original.mime ? original.file : new Blob([original.file], { type: original.mime });
      const bucket = me.db.storage.from(coa_bucket);
      let uploaded: { error: DbError | null };
      try {
        uploaded = await bucket.upload(path, body, { contentType: original.mime, upsert: false });
      } catch (error) {
        throw new CoaStoreError(error_text(error, "원본 파일을 올리지 못했습니다. 다시 시도해 주세요."));
      }
      if (uploaded.error) throw new CoaStoreError(error_text(uploaded.error, "원본 파일을 올리지 못했습니다. 다시 시도해 주세요."));
      try {
        await send(
          me.db.rpc("coa_register_original", {
            p_original: { id: original.id, ...original_fields(original) },
            p_file: { id: file_id, file_name: original.file_name.slice(0, 200), mime_type: original.mime, size_bytes: original.file.size, file_hash: original.file_hash },
          }),
          "원본을 등록하지 못했습니다. 다시 시도해 주세요.",
        );
      } catch (failure) {
        // 기록에 연결되지 않은 내 파일만 지울 수 있다. 못 지워도 등록 실패 안내는 그대로
        await bucket.remove([path]).then(() => undefined, () => undefined);
        throw failure;
      }
      files.set(file_id, body);
      on_changed();
      return (await read_original(me.db, original.id, namer(me))) ?? { ...original, file_id, file: body };
    },

    /** 원본의 일부만 바꾼다 (DB의 최신 값 기준, 지워졌으면 null). 바꾼 열만 보낸다 */
    async update_original(id: string, change: (current: CoaOriginal) => Partial<CoaOriginal>): Promise<CoaOriginal | null> {
      const me = await session();
      const name_of = namer(me);
      const current = await read_original(me.db, id, name_of);
      if (!current) return null;
      const patch = change(current);
      let fields = original_fields(patch);
      // 수정 시각만 올리는 저장(번역본을 저장한 원본을 보관함 맨 위로)은 값을 그대로 다시 보내 DB가 시각을 새로 찍게 한다
      if (Object.keys(fields).length === 0) {
        if (!("updated_at" in patch)) return current;
        fields = { pinned: current.pinned };
      }
      const row = (await send(db_update(me.db, "coa_originals", fields, id).select(original_columns).maybeSingle(), "원본을 저장하지 못했습니다. 다시 시도해 주세요.")) as Row | null;
      if (!row) return null;
      on_changed();
      return (await with_files(me.db, [row], name_of))[0] ?? null;
    },

    /**
     * 번역본 저장 (없으면 추가, 있으면 고침). 검수 완료로 저장하면 먼저 내용을 저장한 뒤 검수 완료 함수를 부른다.
     * reviewed_file_id: 검수한 사람이 화면에서 대조한 원본 파일 ID (그사이 원본 파일이 바뀌었으면 DB가 거절)
     */
    async save_translation(record: CoaTranslation, reviewed_file_id: string | null, expected_user?: string | null): Promise<CoaTranslation> {
      // expected_user: 이 저장을 시작한 계정 (끝난 AI 번역의 백그라운드 저장). 처음과 쓰기 요청 바로 앞마다 확인한다
      await same_account(expected_user);
      const me = await session();
      if (expected_user !== undefined && me.user_id !== expected_user) throw new CoaAccountChanged();
      const name_of = namer(me);
      const fallback = "번역본을 저장하지 못했습니다. 다시 시도해 주세요.";
      const gone = "그사이 삭제된 번역본입니다. 저장되지 않았습니다. 새로고침해 주세요.";
      const approving = record.status === "approved";
      // 원본 파일을 모르면 아무것도 쓰기 전에 멈춘다 (안내 '검수 완료하지 못했습니다'와 실제가 같게)
      if (approving && !reviewed_file_id) throw new CoaStoreError("원본 파일을 확인하지 못해 검수 완료하지 못했습니다. 새로고침한 뒤 다시 시도해 주세요.");
      const exists = (await send(me.db.from("coa_translations").select("id, status, deleted_at, shared").eq("id", record.id).maybeSingle(), fallback)) as Row | null;
      if (exists?.deleted_at) throw new CoaStoreError(gone);
      // 내 임시 저장본 한 행 고치기. 고쳐진 행이 없으면(조회 뒤 다른 창에서 삭제 등) 저장 성공으로 알리지 않는다 (PR #56 리뷰 ①)
      // 쓰는 순간에도 '내 비공개 임시 저장본'인 행만 고친다 (PR #56 2차 리뷰 — 조회와 쓰기 사이에 다른 창이 그 초안을 검수 완료하면
      // 같은 행이 팀이 보는 저장한 결과가 되어, 임시 수정 내용이 저장한 결과에 들어갔음). 고쳐진 행이 없으면 false
      const put = async (target: string) => {
        const fields = translation_fields(record);
        // 검수 완료 전 임시 저장: 번역 칸은 저장하고, 작업 기록('검수 완료' 줄)과 상태는 검수 완료 함수가 정한다
        if (approving) delete fields.history;
        else fields.status = record.status;
        await same_account(expected_user);
        const row = await send(db_update(me.db, "coa_translations", fields, target).eq("shared", false).eq("created_by", me.user_id).select("id").maybeSingle(), fallback);
        return Boolean(row);
      };
      const add = async (target: string) => {
        const fields = translation_fields(record);
        // 검수 완료로 처음 저장: 이번 저장의 작업 기록 줄('… → 검수 완료', 맨 끝)은 검수 완료 함수가 성공할 때만 적힌다
        // (2차 리뷰 — 검수가 실패해도 임시 저장본 작업 기록에 '검수 완료'가 남았음)
        if (approving && Array.isArray(fields.history)) fields.history = fields.history.slice(0, -1);
        await same_account(expected_user);
        await send(
          me.db.from("coa_translations").insert({ id: target, original_id: record.original_id, target_lang: record.target_lang, ...fields, status: approving ? "draft" : record.status }).select("id").single(),
          fallback,
        );
      };
      /** 저장한 결과는 그대로 두고 내 임시 저장본에 넣는다 (있으면 고치고, 없으면 새로) */
      const to_my_draft = async () => {
        const mine = (await send(
          me.db.from("coa_translations").select("id").eq("original_id", record.original_id).eq("target_lang", record.target_lang).eq("shared", false).eq("created_by", me.user_id).is("deleted_at", null).maybeSingle(),
          fallback,
        )) as Row | null;
        if (mine && (await put(text(mine.id)))) return text(mine.id);
        const fresh = crypto.randomUUID();
        await add(fresh);
        return fresh;
      };
      // 고친 내용은 늘 내 임시 저장본에 먼저 넣는다. 팀원 모두가 보는 저장한 결과는 검수 완료 함수만 바꾼다
      // (PR #56 리뷰 ② — 전에는 검수 완료로 저장할 때 저장한 결과의 AI 모델·이름을 먼저 고쳐, 검수가 거절돼도 그 값만 바뀌어 남았음)
      let id = record.id;
      if (exists?.shared === true) id = await to_my_draft();
      else if (!exists) {
        // 처음 저장: 검수 완료로 저장하더라도 먼저 임시 저장본으로 넣는다 (검수 완료는 함수로만)
        await add(id);
      } else if (!(await put(id))) {
        // 고쳐진 행이 없다: 그사이 삭제됐거나, 다른 창이 이 초안을 검수 완료해 저장한 결과가 됐다
        const now = (await send(me.db.from("coa_translations").select("id, shared, deleted_at").eq("id", id).maybeSingle(), fallback)) as Row | null;
        if (!now || now.deleted_at || now.shared !== true) throw new CoaStoreError(gone);
        id = await to_my_draft();
      }
      if (approving) {
        // 내 임시 저장본을 저장한 결과에 덮어쓰고(없으면 이 번역본이 저장한 결과가 됨) 임시 저장본은 삭제 표시된다 (DB 함수가 한 번에)
        const draft_id = id;
        let published: unknown;
        await same_account(expected_user);
        try {
          published = await send(
            me.db.rpc("coa_approve_translation", { p_id: draft_id, p_blocks: record.blocks, p_file_id: reviewed_file_id, p_pages_confirmed: record.pages_confirmed ?? [], p_history: record.history }),
            "검수 완료하지 못했습니다. 다시 시도해 주세요.",
          );
        } catch (error) {
          if (!(error instanceof CoaStoreError)) throw error;
          on_changed();
          // 안내는 실제 저장 결과대로: 임시 저장본이 남아 있는지 다시 읽어 본다 (못 읽으면 덧붙이지 않음)
          let kept: Row | null | undefined;
          try {
            kept = (await send(me.db.from("coa_translations").select("id").eq("id", draft_id).is("deleted_at", null).maybeSingle(), fallback)) as Row | null;
          } catch {
            kept = undefined;
          }
          const note = kept === undefined ? "" : kept ? " 고친 내용은 나만 보는 임시 저장본에 저장됐고, 팀이 보는 저장한 결과는 그대로입니다." : " 고친 내용은 저장되지 않았습니다.";
          throw new CoaStoreError(`${error.message}${note}`);
        }
        if (typeof published === "string" && published) id = published;
      }
      on_changed();
      const shown = (await read_visible(me, record.original_id, record.target_lang, name_of)) ?? (await read_translation(me.db, id, name_of));
      // 저장한 행을 다시 읽지 못하면(그사이 삭제) 성공으로 돌려주지 않는다
      if (!shown) throw new CoaStoreError(gone);
      return with_shared_id(me, shown);
    },

    /** 로그인한 팀원 ID (이 브라우저에만 두는 자료를 계정별로 나누는 데 쓴다) */
    async user_id() {
      return (await session()).user_id;
    },

    /** 번역본의 일부만 바꾼다 (DB의 최신 값 기준, 지워졌으면 null). 검수 완료로는 바꿀 수 없다(save_translation) */
    async update_translation(id: string, change: (current: CoaTranslation) => Partial<CoaTranslation>, expected_user?: string | null): Promise<CoaTranslation | null> {
      await same_account(expected_user);
      const me = await session();
      if (expected_user !== undefined && me.user_id !== expected_user) throw new CoaAccountChanged();
      const name_of = namer(me);
      const found = await read_translation(me.db, id, name_of);
      if (!found) return null;
      const current = await with_shared_id(me, found);
      const patch = change(current);
      let fields = translation_fields(patch);
      if (patch.status !== undefined && patch.status !== "approved" && patch.status !== current.status) fields.status = patch.status;
      if (Object.keys(fields).length === 0) {
        if (!("updated_at" in patch)) return current;
        fields = { label: current.label };
      }
      // 읽을 때 내 임시 저장본이었으면 쓰는 순간에도 내 임시 저장본일 때만 (그사이 저장한 결과가 됐으면 고치지 않음 → null)
      const update = db_update(me.db, "coa_translations", fields, id);
      const guarded = found.shared === true ? update : update.eq("shared", false).eq("created_by", me.user_id);
      await same_account(expected_user);
      const row = (await send(guarded.select(translation_columns).maybeSingle(), "번역본을 저장하지 못했습니다. 다시 시도해 주세요.")) as Row | null;
      if (!row) return null;
      on_changed();
      const next = to_translation(row, name_of);
      return next ? { ...next, shared_id: current.shared_id } : null;
    },

    async delete_translation(id: string) {
      const me = await session();
      await send(db_update(me.db, "coa_translations", { deleted_at: new Date().toISOString() }, id).select("id").maybeSingle(), "번역본을 삭제하지 못했습니다. 다시 시도해 주세요.");
      on_changed();
    },

    /** 원본 삭제 표시. 그 원본의 번역본 행은 그대로 두고 목록에서 함께 숨긴다 (원본을 복구하면 함께 보임) */
    async delete_original(id: string) {
      const me = await session();
      await send(db_update(me.db, "coa_originals", { deleted_at: new Date().toISOString() }, id).select("id").maybeSingle(), "원본을 삭제하지 못했습니다. 다시 시도해 주세요.");
      on_changed();
    },
  };
}

/** 지우지 않은 한 행 고치기 */
function db_update(db: SupabaseClient, table: "coa_originals" | "coa_translations", fields: Row, id: string) {
  return db.from(table).update(fields).eq("id", id).is("deleted_at", null);
}

export type CoaDb = ReturnType<typeof create_coa_db>;
