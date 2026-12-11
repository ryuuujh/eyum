// CI/PL 문서 저장소 (2026-12-10 대시보드 저장 권한 공지 반영, 마이그레이션 20261211001000_export_document_saves.sql)
//   - 임시 저장: 작성한 계정 본인만 보고 불러온다 (export_document_drafts, RLS가 본인 행만).
//   - 저장한 결과: 혜윰 팀원 모두가 조회·불러오기·수정·삭제한다 (export_document_results). 삭제는 삭제 표시(deleted_at).
//     고칠 때는 불러온 순번(revision)과 같을 때만 고친다 → 다른 팀원이 먼저 고쳤으면 ResultConflictError.
//   - Supabase 연결 설정이 없는 개발 환경에서는 이 브라우저 저장소(storage.ts)를 같은 방식으로 쓴다 (local_saves). 결과는 이 브라우저의 모든 문서.
// 화면은 이 모듈의 DocSaves로만 저장·조회한다(docs/db_rules.md ‘저장·불러오기 함수 모으기’).
// account_session은 가져오지 않는다(클라이언트를 받아 쓴다) → 서버 조건(react-server) 시험에서도 열린다.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocData } from "./calc";
import { is_country_code } from "./countries";
import { load_drafts, normalize_doc, remove_draft, upsert_draft } from "./storage";
import type { Draft } from "./types";

/** 저장한 결과 1건 (팀 공유). Draft에 사람·순번을 붙인다 */
export type SharedResult = Draft & {
  status: "saved";
  revision: number;
  created_by_name: string;
  updated_by_name: string;
  updated_at: string;   // ISO
  mine: boolean;        // 내가 처음 저장한 결과인가 (표시용, 권한과 무관)
};

export type DocSaves = {
  kind: "account" | "local";
  list_drafts: () => Promise<Draft[]>;
  /**
   * expect가 있으면 이미 있는 임시 저장을 덮어쓴다: 덮어쓰는 순간 DB 값의 save_token이 expect.token(덮어쓰기 확인 창에서 본 값)과 같을 때만.
   * 다르면(확인 창을 연 사이 다른 창이 다시 임시 저장했거나 지웠음) 덮지 않고 DraftChangedError (#48 11ad282 이후 점검). 없으면 새로 저장
   */
  save_draft: (draft: Draft, expect?: { token: string | null }) => Promise<void>;
  /**
   * token: 확인 창을 열 때(또는 이 화면이 마지막으로) 본 임시 저장 표시(save_token, 예전 임시 저장은 null).
   * 지우는 순간 DB 값의 표시가 다르면(다른 창이 그 사이 다시 임시 저장) 지우지 않고 DraftChangedError (#48 75a6202 재검토 3)
   */
  delete_draft: (id: string, token: string | null) => Promise<void>;
  list_results: () => Promise<SharedResult[]>;
  /** base가 있으면 그 결과를 고친다(불러온 순번과 같을 때만), 없으면 새로 저장 */
  save_result: (draft: Draft, base: { id: string; revision: number } | null) => Promise<SharedResult>;
  /** 불러온(목록에서 본) 순번과 같을 때만 지운다. 그 사이 다른 팀원이 고쳤거나 지웠으면 ResultConflictError (#48 415ee43 검토 3a) */
  delete_result: (id: string, revision: number) => Promise<void>;
};

export class AccountChangedError extends Error { constructor() { super("account_changed"); } }
/** 지우려던 임시 저장을 그 사이 다른 창에서 다시 저장함(또는 이미 지워짐) */
export class DraftChangedError extends Error { constructor() { super("draft_changed"); } }
/** 다른 팀원이 먼저 고쳤거나 지운 결과를 고치려 함 */
export class ResultConflictError extends Error { constructor() { super("result_conflict"); } }

export const PAYLOAD_VERSION = 1;
/** 문서 이름 최대 길이: DB check (char_length(title) between 1 and 200)와 같다 (PR #48 리뷰: 200자 넘으면 네트워크 오류 안내로 실패) */
export const TITLE_MAX = 200;
/** 자동으로 만든 이름은 200자에 맞춰 자른다 (직접 입력한 이름은 화면에서 "너무 깁니다"로 알림) */
export const fit_title = (t: string) => Array.from(t.trim()).slice(0, TITLE_MAX).join("").trim();
const db_country = (c: string) => c.toUpperCase();
const app_country = (c: unknown) => { const v = String(c ?? "").toLowerCase(); return is_country_code(v) ? v : null; };
const ko_time = (iso: string) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? iso : t.toLocaleString("ko-KR"); };
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {});
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** 저장 내용: 화면 Draft에서 DB에 넣을 부분만 */
export function payload_of(d: Draft, with_snapshot: boolean) {
  return {
    doc: d.doc, product_codes: d.product_codes, option_ids: d.option_ids, item_names: d.item_names ?? {},
    ...(d.save_token ? { save_token: d.save_token } : {}),
    ...(with_snapshot && d.snapshot ? { snapshot: d.snapshot } : {}),
  };
}

export type DraftRow = { id: string; title: string; country_code: string; payload: unknown; updated_at: string };
export type ResultRow = DraftRow & {
  checked_by: string; revision: number; created_by: string; created_by_name: string; updated_by_name: string; deleted_at?: string | null;
};

/** DB 행 → 화면 Draft. 국가를 알 수 없거나 형식이 깨졌으면 null(그 한 건만 뺀다) */
export function draft_from_row(row: DraftRow, owner: string): Draft | null {
  const country = app_country(row.country_code);
  if (!country || typeof row.id !== "string" || !row.id) return null;
  const p = obj(row.payload);
  try {
    return {
      id: row.id, title: String(row.title ?? "") || "CI/PL", country, owner, saved_at: ko_time(row.updated_at), status: "temp",
      doc: normalize_doc(obj(p.doc)), product_codes: strings(p.product_codes), option_ids: strings(p.option_ids),
      item_names: Object.fromEntries(Object.entries(obj(p.item_names)).filter(([, v]) => typeof v === "string")) as Record<string, string>,
      ...(typeof p.save_token === "string" && p.save_token ? { save_token: p.save_token } : {}),
    };
  } catch {
    return null;
  }
}

export function result_from_row(row: ResultRow, my_id: string): SharedResult | null {
  const d = draft_from_row(row, row.created_by_name || "");
  if (!d) return null;
  const snap = obj(row.payload).snapshot;
  return {
    ...d, status: "saved", checked_by: String(row.checked_by ?? ""),
    ...(snap && typeof snap === "object" ? { snapshot: snap as DocData } : {}),
    revision: Number(row.revision) || 1, created_by_name: String(row.created_by_name ?? ""), updated_by_name: String(row.updated_by_name ?? ""),
    updated_at: row.updated_at, mine: row.created_by === my_id,
  };
}

const draft_columns = "id, title, country_code, payload, updated_at";
const result_columns = "id, title, country_code, payload, updated_at, checked_by, revision, created_by, created_by_name, updated_by_name";

/** 로그인 계정 저장소. user_id = 이 화면의 로그인 사용자(account_session의 user_id), owner_label = 화면 표시용(이메일) */
export function account_saves(client: SupabaseClient, user_id: string, owner_label: string): DocSaves {
  // 요청 전후로 지금 세션이 이 사용자인지 확인한다 (계정을 바꾸는 사이 A의 내용이 B 이름으로 저장되지 않게. 임시 저장은 DB 트리거도 막는다)
  async function ensure() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id !== user_id) throw new AccountChangedError();
  }
  async function after<T>(v: T) { await ensure(); return v; }
  const drafts = () => client.from("export_document_drafts");
  const results = () => client.from("export_document_results");

  return {
    kind: "account",
    async list_drafts() {
      await ensure();
      const { data, error } = await drafts().select(draft_columns).order("updated_at", { ascending: false }).limit(500);
      if (error) throw error;
      return after((data ?? []).flatMap((r) => draft_from_row(r as DraftRow, owner_label) ?? []));
    },
    async save_draft(d, expect) {
      await ensure();
      const fields = { title: d.title, country_code: db_country(d.country), payload: payload_of(d, false), payload_version: PAYLOAD_VERSION };
      if (expect) {
        const q = drafts().update(fields).eq("id", d.id);
        const { data, error } = await (expect.token == null ? q.is("payload->>save_token", null) : q.eq("payload->>save_token", expect.token)).select("id");
        if (error) throw error;
        if (!(data ?? []).length) throw new DraftChangedError();
      } else {
        const { error } = await drafts().upsert({ id: d.id, owner_id: user_id, ...fields }, { onConflict: "id" });
        if (error) throw error;
      }
      await ensure();
    },
    async delete_draft(id, token) {
      await ensure();
      // 지우는 순간의 DB 값으로 확인한다: 내용의 save_token이 본 값과 같을 때만 지운다
      const q = drafts().delete().eq("id", id);
      const { data, error } = await (token == null ? q.is("payload->>save_token", null) : q.eq("payload->>save_token", token)).select("id");
      if (error) throw error;
      if (!(data ?? []).length) throw new DraftChangedError();
      await ensure();
    },
    async list_results() {
      await ensure();
      const { data, error } = await results().select(result_columns).is("deleted_at", null).order("updated_at", { ascending: false }).limit(500);
      if (error) throw error;
      return after((data ?? []).flatMap((r) => result_from_row(r as ResultRow, user_id) ?? []));
    },
    async save_result(d, base) {
      await ensure();
      const fields = { title: d.title, country_code: db_country(d.country), checked_by: d.checked_by ?? "", payload: payload_of(d, true), payload_version: PAYLOAD_VERSION };
      const q = base
        ? results().update(fields).eq("id", base.id).eq("revision", base.revision).is("deleted_at", null).select(result_columns)
        : results().insert({ id: d.id, ...fields }).select(result_columns);
      const { data, error } = await q;
      if (error) throw error;
      const row = (data ?? [])[0] as ResultRow | undefined;
      if (!row) throw new ResultConflictError();   // 고칠 행이 없다 = 다른 팀원이 먼저 고쳤거나 지웠다
      const r = result_from_row(row, user_id);
      if (!r) throw new Error("result_save_failed");
      return after(r);
    },
    async delete_result(id, revision) {
      await ensure();
      const { data, error } = await results().update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("revision", revision).is("deleted_at", null).select("id");
      if (error) throw error;
      if (!(data ?? []).length) throw new ResultConflictError();   // 그 사이 다른 팀원이 고쳤거나(순번이 바뀜) 이미 지움
      await ensure();
    },
  };
}

/** 연결 설정이 없는 개발 환경: 이 브라우저 저장소. 임시 저장은 owner가 같은 것만, 결과는 이 브라우저의 저장 문서 전부 */
export function local_saves(owner: string): DocSaves {
  const fail = (ok: boolean) => { if (!ok) throw new Error("local_storage_failed"); };
  const as_result = (w: Draft): SharedResult => ({
    ...w, status: "saved", revision: 1, created_by_name: w.owner, updated_by_name: w.owner, updated_at: w.saved_at, mine: w.owner === owner,
  });
  return {
    kind: "local",
    list_drafts: async () => load_drafts().filter((w) => w.status !== "saved" && w.owner === owner),
    async save_draft(d, expect) {
      if (expect) {
        const now = load_drafts().find((w) => w.id === d.id && w.status !== "saved" && w.owner === owner);
        if (!now || (now.save_token ?? null) !== expect.token) throw new DraftChangedError();
      }
      fail(upsert_draft({ ...d, owner, status: "temp" }).ok);
    },
    async delete_draft(id, token) {
      const now = load_drafts().find((w) => w.id === id && w.status !== "saved" && w.owner === owner);
      if (!now || (now.save_token ?? null) !== token) throw new DraftChangedError();
      fail(remove_draft(id).ok);
    },
    list_results: async () => load_drafts().filter((w) => w.status === "saved").map(as_result),
    async save_result(d, base) {
      const w: Draft = { ...d, id: base?.id ?? d.id, owner, status: "saved" };
      fail(upsert_draft(w).ok);
      return as_result(w);
    },
    delete_result: async (id) => fail(remove_draft(id).ok),   // 이 브라우저 저장소는 순번이 없다(항상 1)
  };
}
