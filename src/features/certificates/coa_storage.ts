"use client";

// CoA 저장소 (팀 규칙: 탭별 저장 함수 모으기).
// E:YUM 공용 DB(Supabase)는 아직 연결 전이고 이번 작업에서 DB 구조를 바꿀 수 없어서,
// 원본 파일과 번역본을 이 브라우저의 IndexedDB('eyum_coa')에 실제로 저장한다.
//  - 새로고침·재접속(같은 브라우저)에는 남는다. 다른 기기·다른 팀원과는 공유되지 않는다 (화면에 표시).
//  - 공용 DB가 생기면 이 파일의 함수만 바꾸면 된다. 화면 코드는 그대로 쓴다.
import type { DocBlock } from "./coa_document";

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
  file: Blob;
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
  /** 처음 저장한 뒤 번역 내용을 고쳐 저장한 마지막 시각 (보관함 '수정' 표시). 처음 저장·상태만 바꾼 저장·이름·메모 편집에는 생기지 않음 */
  edited_at?: string;
  /** 마지막 검수 완료 시각·사람. 재검수 필요가 되어도 남는다 (지금 검수 완료인지는 status로 본다) */
  approved_at: string | null;
  approved_by: string | null;
  history: HistoryEntry[];
  /**
   * 끝났지만 아직 적용하지 않은 AI 다시 번역 (2026-12-09 담당자 요청). 번역 중에 다른 성적서를 열거나 언어를 바꾸면 결과를 여기에만 적어 두고
   * 저장된 번역문(blocks)과 상태는 그대로 둔다. 이 번역본을 다시 열었을 때 [적용](화면에 넣음, 저장 전)·[버리기]로 없어진다
   */
  pending_ai?: { blocks: DocBlock[]; model: string; at: string };
};

const db_name = "eyum_coa";
const change_event = "eyum_coa:change";
export const last_key = "eyum_coa:last";

export class CoaStoreError extends Error {}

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
  return () => window.removeEventListener(change_event, callback);
}

export const new_id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function list_originals() {
  return run<CoaOriginal[]>("originals", "readonly", (s) => s.getAll());
}

export function get_original(id: string) {
  return run<CoaOriginal | undefined>("originals", "readonly", (s) => s.get(id));
}

export async function save_original(original: CoaOriginal) {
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
  const next = await update_record<CoaOriginal>("originals", id, change);
  if (next) notify();
  return next;
}

/** 번역본의 일부만 바꾼다 (최신 기록 기준, 지워졌으면 null) */
export async function update_translation(id: string, change: (current: CoaTranslation) => Partial<CoaTranslation>) {
  const next = await update_record<CoaTranslation>("translations", id, change);
  if (next) notify();
  return next;
}

export function list_translations() {
  return run<CoaTranslation[]>("translations", "readonly", (s) => s.getAll());
}

export async function save_translation(translation: CoaTranslation) {
  await run("translations", "readwrite", (s) => s.put(translation));
  notify();
  return translation;
}

export async function delete_translation(id: string) {
  await run("translations", "readwrite", (s) => s.delete(id));
  notify();
}

/** 원본과 그 원본의 번역본을 모두 지운다 */
export async function delete_original(id: string) {
  const translations = (await list_translations()).filter((translation) => translation.original_id === id);
  for (const translation of translations) await run("translations", "readwrite", (s) => s.delete(translation.id));
  await run("originals", "readwrite", (s) => s.delete(id));
  notify();
}
