"use client";

// CoA 저장소 (팀 규칙: 탭별 저장 함수 모으기). 화면은 이 파일의 함수로만 읽고 쓴다.
// 원본 파일·원본·번역본을 팀 DB(Supabase eyum_dev)에 저장한다 (2026-12-10 연결, coa_db.ts).
//  - 원본과 [검수 완료 저장]한 번역본은 팀원 모두에게 보인다. [임시 저장]한 번역본은 저장한 사람에게만 보인다 (PM 저장 기준).
//  - 로그인하지 않으면 읽지도 쓰지도 않는다 (CoaLoginRequired 안내).
//  - 원본 파일은 목록을 읽을 때 받지 않는다. 쓰기 전에 original_file()로 받는다.
//  - 팀 DB 연결 설정(.env.local의 NEXT_PUBLIC_SUPABASE_URL·NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)이 없는 개발 PC에서는
//    전처럼 이 브라우저의 IndexedDB('eyum_coa')에 저장한다(team_mode = false, 다른 기기·팀원과 공유되지 않음).
//  - '끝난 AI 번역'(pending_ai: 다른 화면에 가 있는 동안 끝나 아직 적용하지 않은 번역)은 팀 DB에 열이 없어 이 브라우저에만 둔다.
import { account_client } from "../login_management/account_session";
import { CoaAccountChanged, CoaLoginRequired, CoaStoreError, create_coa_db } from "./coa_db";
import type { DocBlock } from "./coa_document";
import { pending_key, pending_of, type CoaPending, type PendingRecord } from "./coa_pending";

export type ReadMethod = "pdf_text" | "office_text" | "plain_text" | "ai_ocr" | "manual";

/** 원본 성적서 (국가와 무관하게 한 번만 등록) */
export type CoaOriginal = {
  id: string;
  product_code: string;
  product_name: string;
  title: string;
  file_name: string;
  mime: string;
  size: number;
  /** PDF 쪽수 (읽어 낸 경우만) */
  pages?: number | null;
  /** 글자층이 없어 읽지 못한 PDF 쪽 (글자 표지 + 스캔 결과표 등). 있으면 AI 번역 때 원본 파일을 함께 읽는다 */
  missing_pages?: number[];
  /** 원본 읽기 규칙 버전. 2 = 그림 결과표 쪽 확인(PR #18). 낮으면 열 때 다시 확인한다 */
  read_version?: number;
  /** 원본 파일. 팀 DB에서는 목록을 읽을 때 받지 않아 빈 Blob일 수 있다 → 쓰기 전에 original_file()로 받는다 */
  file: Blob;
  /** 팀 DB의 지금 파일 ID (coa_files). 검수 완료 때 '이 파일과 대조했다'로 보낸다. 브라우저 저장에는 없음 */
  file_id?: string;
  /** 같은 파일 중복 등록을 막는 내용 지문 (SHA-256) */
  file_hash: string;
  source_lang: string;
  lang_by: "rule" | "ai" | "person";
  read_status: "extracted" | "ocr_required" | "failed";
  read_method: ReadMethod | null;
  read_note: string;
  source_text: string | null;
  lot: string | null;
  /** 담당자 메모 (보관함 '편집'에서 입력) */
  note?: string;
  pinned: boolean;
  created_at: string;
  created_by: string;
  updated_at: string;
};

/**
 * 원본 읽기 규칙 버전. 글자 읽기·쪽 확인 규칙(coa_extract_server.ts)을 바꾸면 반드시 이 숫자를 올린다.
 * 이보다 낮은 버전으로 등록된 원본은 열 때 한 번 다시 읽어(AI 사용 안 함) 새 규칙을 적용한다.
 * 1: 처음 / 2: 쪽 번호만 있는 스캔 쪽(2차 리뷰) / 3: 큰·작은 그림 결과표 쪽, 엑셀 서식·1904 날짜, CSV 구분자·빈칸(3·4차 리뷰)
 * 4: Word 표 안의 표·글상자 중복, 일본어 엑셀 후리가나(2026-12-04)
 */
export const read_rules_version = 4;

/** 원문 칸 구조가 확실한 원본인지 (CSV·엑셀·Word·TXT는 칸이 정확, PDF는 글자 간격으로 어림) */
export const strict_columns_of = (original: Pick<CoaOriginal, "read_method">) => original.read_method === "office_text" || original.read_method === "plain_text";

/**
 * 번역본에서 담당자가 원본 PDF와 직접 대조했다고 확인한 '확인 필요' 쪽.
 * 검수 완료 상태일 때만 유효하다 (다시 번역하거나 고쳐 초안이 되면 다시 확인해야 함)
 */
export const confirmed_pages_of = (translation: Pick<CoaTranslation, "status" | "pages_confirmed"> | null | undefined) =>
  translation?.status === "approved" ? (translation.pages_confirmed ?? []) : [];

/**
 * needs_rereview(재검수 필요): 검수 완료본의 번역 내용을 고쳐 저장했거나 다시 번역한 경우 (PR #44 리뷰 — 팀 공용 DB 초안과 같은 상태).
 * 고친 사람이 새 승인자가 되지 않고, 다시 [검수 완료]를 눌러야 검수 완료가 된다. 마지막 검수 완료(approved_at·approved_by)는 남긴다
 */
export type CoaStatus = "draft" | "review" | "needs_fix" | "approved" | "needs_rereview";
export const status_labels: Record<CoaStatus, string> = { draft: "임시 저장", review: "검수 대기", needs_fix: "보완 필요", approved: "검수 완료", needs_rereview: "임시 저장" };
// needs_rereview도 화면에는 '임시 저장'으로 보인다 (2026-12-08 담당자 요청). 상태 값은 팀 공용 DB 초안과 맞춰 그대로 둔다

export type HistoryEntry = { at: string; by: string; action: string };

/** 번역본 (원본 하나에 언어별로 여러 개) */
export type CoaTranslation = {
  id: string;
  original_id: string;
  target_lang: string;
  country: string | null;
  /** 번역본 이름 (선택, 보관함 '편집'에서 입력). Word·PDF 제목과 파일 이름에도 들어간다 */
  label: string;
  /** 담당자 메모 (보관함 '편집'에서 입력) */
  note?: string;
  /** 검수 완료할 때 담당자가 원본 PDF와 직접 대조했다고 확인한 '확인 필요' 쪽. 원본의 확인 필요 쪽이 여기 없으면 Word·PDF에 경고가 남는다 */
  pages_confirmed?: number[];
  blocks: DocBlock[];
  status: CoaStatus;
  ai_model: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  /**
   * 번역 내용을 고쳐 저장한 마지막 시각. 보관함 '수정' 표시는 이 값이 마지막 검수 완료와 같은 때이거나 그 뒤일 때만 (coa_edit_mark.ts).
   * 브라우저 보관함: 검수 완료한 적이 있는 번역본의 내용을 고쳐 저장할 때만 적는다. 팀 보관함: DB가 번역 칸이 바뀔 때마다 적는다(임시저장본 포함)
   */
  edited_at?: string;
  /** 마지막 검수 완료 시각·사람. 재검수 필요가 되어도 남는다 (지금 검수 완료인지는 status로 본다) */
  approved_at: string | null;
  approved_by: string | null;
  history: HistoryEntry[];
  /**
   * 끝났지만 아직 적용하지 않은 AI 다시 번역 (2026-12-09 담당자 요청). 번역 중에 다른 성적서를 열거나 언어를 바꾸면 결과를 여기에만 적어 두고
   * 저장된 번역문(blocks)과 상태는 그대로 둔다. 이 번역본을 다시 열었을 때 [적용](화면에 넣음, 저장 전)·[버리기]로 없어진다
   */
  pending_ai?: CoaPending;
  /**
   * 팀 보관함(PM 저장 기준, 2026-12-10): true = [검수 완료 저장]한 결과(팀원 모두 보고 고치고 지움), false = 나만 보는 임시 저장본.
   * 브라우저 보관함에는 없다(나 혼자 쓰므로)
   */
  shared?: boolean;
  /** 팀 보관함: 같은 원본·언어의 저장한 결과 ID (저장한 결과면 자기 ID, 내 임시 저장본 뒤에 있으면 그 ID, 없으면 null) */
  shared_id?: string | null;
};

const db_name = "eyum_coa";
const change_event = "eyum_coa:change";
export const last_key = "eyum_coa:last";

export { CoaAccountChanged, CoaLoginRequired, CoaStoreError };

/** 팀 DB 연결 설정이 있으면 true (팀 보관함). 없으면 이 브라우저에 저장 */
export const team_mode = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim());
const team = create_coa_db(account_client, () => notify());

let db_promise: Promise<IDBDatabase> | null = null;

function open_db() {
  if (db_promise) return db_promise;
  db_promise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new CoaStoreError("이 브라우저는 파일 저장소(IndexedDB)를 지원하지 않습니다."));
    const request = indexedDB.open(db_name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("originals")) db.createObjectStore("originals", { keyPath: "id" });
      if (!db.objectStoreNames.contains("translations")) db.createObjectStore("translations", { keyPath: "id" }).createIndex("original_id", "original_id");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      db_promise = null;
      reject(new CoaStoreError("브라우저 저장소를 열지 못했습니다. 사이트 데이터 설정을 확인해 주세요."));
    };
  });
  return db_promise;
}

function run<T>(store: "originals" | "translations", mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open_db().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const request = work(tx.objectStore(store));
        tx.oncomplete = () => resolve(request ? request.result : (undefined as T));
        tx.onerror = () => reject(new CoaStoreError(tx.error?.name === "QuotaExceededError" ? "브라우저 저장 공간이 부족합니다." : "저장하지 못했습니다. 다시 시도해 주세요."));
        tx.onabort = () => reject(new CoaStoreError(tx.error?.name === "QuotaExceededError" ? "브라우저 저장 공간이 부족합니다." : "저장하지 못했습니다. 다시 시도해 주세요."));
      }),
  );
}

function notify() {
  window.dispatchEvent(new Event(change_event));
}

export function on_change(callback: () => void) {
  window.addEventListener(change_event, callback);
  // 팀 보관함: 이 창으로 돌아오면 다른 팀원이 바꾼 내용을 다시 읽게 알린다 (15초 안에 알렸으면 생략)
  let last = Date.now();
  const on_focus = () => {
    if (!team_mode || document.visibilityState === "hidden" || Date.now() - last < 15_000) return;
    last = Date.now();
    callback();
  };
  window.addEventListener("focus", on_focus);
  return () => {
    window.removeEventListener(change_event, callback);
    window.removeEventListener("focus", on_focus);
  };
}

export const new_id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// ---------------- 끝난 AI 번역 (팀 보관함일 때 이 브라우저에만 둔다) ----------------
// IndexedDB 'translations'에 { id: 'pending:계정 ID:번역본 ID', pending_only: true, user_id, translation_id, pending_ai }로 적는다.
// 계정별로 나눈다 (PR #56 리뷰 ③ — 번역본 ID만으로 적어, 같은 브라우저에서 계정을 바꾸면 앞 계정의 끝난 AI 번역이
// 팀원 모두가 보는 번역본에 섞여 보였음). 계정 표시 없이 적힌 예전 기록은 누구 것인지 알 수 없어 보이지 않는다.
type Pending = CoaPending;

/**
 * 지금 로그인한 계정 ID (팀 보관함이 아니면 늘 "local", 로그인하지 않았으면 null).
 * 오래 걸리는 일(AI 번역)을 시작한 계정과 끝났을 때의 계정이 같은지 볼 때 쓴다 (PR #56 2차 리뷰)
 */
export async function account_id(): Promise<string | null> {
  if (!team_mode) return "local";
  try {
    return await team.user_id();
  } catch {
    return null;
  }
}

async function pending_all(): Promise<Map<string, Pending>> {
  try {
    const user_id = await team.user_id();
    return pending_of(await run<unknown[]>("translations", "readonly", (s) => s.getAll()), user_id);
  } catch {
    // 이 브라우저 저장소를 못 써도 팀 보관함은 보인다
    return new Map();
  }
}

// expected_user: 일을 시작한 계정 (주어지면 그 계정으로 로그인해 있을 때만 적는다 — 기록 키에 계정 ID가 들어가므로, 확인 없이 적으면 바뀐 계정 것으로 적힌다)
async function pending_set(id: string, pending: Pending | undefined, expected_user?: string | null) {
  let user_id: string;
  try {
    user_id = await team.user_id();
  } catch (failure) {
    if (expected_user !== undefined) throw new CoaAccountChanged();
    throw failure;
  }
  if (expected_user !== undefined && (!expected_user || user_id !== expected_user)) throw new CoaAccountChanged();
  const key = pending_key(user_id, id);
  if (pending) await run("translations", "readwrite", (s) => s.put({ id: key, original_id: "", pending_only: true, user_id, translation_id: id, pending_ai: pending } satisfies PendingRecord));
  else await run("translations", "readwrite", (s) => s.delete(key));
}

const with_pending = (translation: CoaTranslation, pending: Map<string, Pending>): CoaTranslation => {
  const found = pending.get(translation.id);
  return found ? { ...translation, pending_ai: found } : translation;
};

// ---------------- 읽기·쓰기 (팀 DB 또는 이 브라우저) ----------------

export function list_originals(): Promise<CoaOriginal[]> {
  if (team_mode) return team.list_originals();
  return run<CoaOriginal[]>("originals", "readonly", (s) => s.getAll());
}

export function get_original(id: string): Promise<CoaOriginal | undefined> {
  if (team_mode) return team.get_original(id);
  return run<CoaOriginal | undefined>("originals", "readonly", (s) => s.get(id));
}

/** 원본 파일 (팀 보관함은 처음 쓸 때 받아 온다) */
export function original_file(original: CoaOriginal): Promise<Blob> {
  return team_mode ? team.original_file(original) : Promise.resolve(original.file);
}

/** 원본 파일을 아직 받지 않았는지 (팀 보관함 목록의 원본) */
export const file_pending = (original: Pick<CoaOriginal, "file" | "size">) => team_mode && original.file.size === 0 && original.size > 0;

/** 새 원본 등록. 저장된 기록을 돌려준다 (팀 보관함은 DB가 정한 시각·파일 ID 포함) */
export async function save_original(original: CoaOriginal): Promise<CoaOriginal> {
  if (team_mode) return team.register_original(original);
  await run("originals", "readwrite", (s) => s.put(original));
  notify();
  return original;
}

/**
 * 저장된 최신 기록에 바꿀 부분만 덮어쓴다. 읽기와 쓰기를 한 트랜잭션에서 해서, 그사이 다른 화면·작업이 바꾼 이름·메모가 옛 값으로 돌아가지 않는다.
 * 그사이 지워졌으면 아무것도 쓰지 않고 null (지운 원본이 다시 생기지 않게)
 */
function update_record<T extends { id: string }>(store: "originals" | "translations", id: string, change: (current: T) => Partial<T>): Promise<T | null> {
  return open_db().then(
    (db) =>
      new Promise<T | null>((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        const objects = tx.objectStore(store);
        let next: T | null = null;
        const request = objects.get(id);
        request.onsuccess = () => {
          const current = request.result as T | undefined;
          if (!current) return;
          next = { ...current, ...change(current) };
          objects.put(next);
        };
        tx.oncomplete = () => resolve(next);
        tx.onerror = () => reject(new CoaStoreError("저장하지 못했습니다. 다시 시도해 주세요."));
        tx.onabort = () => reject(new CoaStoreError("저장하지 못했습니다. 다시 시도해 주세요."));
      }),
  );
}

/** 원본의 일부만 바꾼다 (최신 기록 기준, 지워졌으면 null) */
export async function update_original(id: string, change: (current: CoaOriginal) => Partial<CoaOriginal>) {
  if (team_mode) return team.update_original(id, change);
  const next = await update_record<CoaOriginal>("originals", id, change);
  if (next) notify();
  return next;
}

/**
 * 번역본의 일부만 바꾼다 (최신 기록 기준, 지워졌으면 null).
 * expected_user: 이 일을 시작한 계정 ID (account_id() 값). 주어지면 쓰는 순간에도 그 계정일 때만 쓰고, 다르거나 확인할 수 없으면 CoaAccountChanged
 * (PR #56 4차 리뷰). 이 브라우저 저장(team_mode 아님)은 계정이 없어 보지 않는다
 */
export async function update_translation(id: string, change: (current: CoaTranslation) => Partial<CoaTranslation>, expected_user?: string | null) {
  if (team_mode) {
    // 끝난 AI 번역(pending_ai)은 이 브라우저에, 나머지는 팀 DB에
    const pending = await pending_all();
    let pending_change: { value: Pending | undefined } | null = null;
    const next = await team.update_translation(id, (current) => {
      const patch = { ...change(with_pending(current, pending)) };
      if ("pending_ai" in patch) {
        pending_change = { value: patch.pending_ai };
        delete patch.pending_ai;
      }
      return patch;
    }, expected_user);
    if (!next) return null;
    const found = pending_change as { value: Pending | undefined } | null;
    if (!found) return with_pending(next, pending);
    await pending_set(id, found.value, expected_user);
    notify();
    return found.value ? { ...next, pending_ai: found.value } : next;
  }
  const next = await update_record<CoaTranslation>("translations", id, change);
  if (next) notify();
  return next;
}

export async function list_translations(): Promise<CoaTranslation[]> {
  if (team_mode) {
    const [list, pending] = await Promise.all([team.list_translations(), pending_all()]);
    return list.map((translation) => with_pending(translation, pending));
  }
  return run<CoaTranslation[]>("translations", "readonly", (s) => s.getAll());
}

/**
 * 번역본 저장. 저장된 기록을 돌려준다 (팀 보관함은 DB가 정한 상태·사람·시각).
 * reviewed_file_id: 검수 완료로 저장할 때, 화면에서 대조한 원본 파일 ID (CoaOriginal.file_id). 브라우저 저장에는 쓰지 않는다
 * expected_user: update_translation과 같음 (끝난 AI 번역의 백그라운드 저장에서 넘긴다)
 */
export async function save_translation(translation: CoaTranslation, reviewed_file_id: string | null = null, expected_user?: string | null): Promise<CoaTranslation> {
  if (team_mode) {
    const { pending_ai, ...record } = translation;
    const stored = await team.save_translation(record, reviewed_file_id, expected_user);
    return pending_ai ? { ...stored, pending_ai } : stored;
  }
  await run("translations", "readwrite", (s) => s.put(translation));
  notify();
  return translation;
}

export async function delete_translation(id: string) {
  if (team_mode) {
    await team.delete_translation(id);
    await pending_set(id, undefined).catch(() => undefined);
    return;
  }
  await run("translations", "readwrite", (s) => s.delete(id));
  notify();
}

/** 원본과 그 원본의 번역본을 모두 지운다 (팀 보관함: 원본에 삭제 표시, 번역본은 함께 숨김) */
export async function delete_original(id: string) {
  if (team_mode) return team.delete_original(id);
  const translations = (await list_translations()).filter((translation) => translation.original_id === id);
  for (const translation of translations) await run("translations", "readwrite", (s) => s.delete(translation.id));
  await run("originals", "readwrite", (s) => s.delete(id));
  notify();
}
