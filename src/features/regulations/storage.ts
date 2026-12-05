// 규제 탭 계정 저장 모듈: 진행 초안(regulation_review_drafts)과 저장한 검토 결과(regulation_review_results).
// 화면은 이 모듈의 ReviewStore로만 저장·조회한다(docs/db_rules.md ‘저장·불러오기 함수 모으기’).
//   - 기존 로그인 세션(account_session.tsx의 Supabase 클라이언트)을 그대로 쓴다. 소유자는 DB가 로그인 사용자 ID(auth.uid())로 정하고
//     RLS가 본인 행만 읽고 쓰게 한다.
//   - 쓰기에는 이 저장소를 만든 사용자(작성을 시작한 계정)를 owner_id로 함께 보낸다. SDK는 실제 전송 때 현재 세션을 다시 읽으므로,
//     확인 직후 다른 계정으로 바뀌면 다른 계정의 토큰으로 나갈 수 있다. DB 트리거가 owner_id ≠ auth.uid()인 쓰기를 거절해
//     A가 쓴 내용이 B 소유로 기록되지 않는다(마이그레이션 20261204001000). owner_id는 소유권을 주지 않고 거절 조건으로만 쓰인다.
//   - 요청 전후마다 지금 로그인 세션이 이 저장소의 사용자와 같은지 확인한다. 다르면 account_changed로 끝내고 성공으로 알리지 않는다.
//   - 국가 코드는 DB에 ISO 2글자 대문자(SG, FR)로 저장하고 화면에서는 소문자 코드(sg, fr)를 쓴다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { draft_countries, draft_version, type CountryCode, type DraftPayload, type StoredDraft } from "./review_draft";
import { snapshot_version, type ReviewSnapshot } from "./review_snapshot";

export type ResultSummary = { id: string; product_code: string; product_name: string; country: CountryCode; pending_count: number; saved_at: string };
export type SavedResult = ResultSummary & { snapshot: unknown };
export type ReviewStore = {
  user_id: string;
  load_drafts: (product_code: string) => Promise<StoredDraft[]>;
  save_draft: (product_code: string, country: CountryCode, draft: DraftPayload) => Promise<{ updated_at: string }>;
  // 페이지를 떠날 때(새로고침·탭 닫기) 보내는 초안. 페이지가 닫혀도 끝까지 가는 요청(keepalive)으로 넘기고 응답은 받지 않는다.
  // 이 사용자로 확인한 토큰이 없거나 본문이 너무 크면 false(화면이 저장하지 않은 내용으로 알린다).
  save_draft_on_exit: (product_code: string, country: CountryCode, draft: DraftPayload) => boolean;
  list_results: () => Promise<ResultSummary[]>;
  get_result: (id: string) => Promise<SavedResult | null>;
  // request_id가 같은 저장은 한 건이다(중복 클릭·네트워크 재시도). 이미 저장됐으면 그 결과를 돌려준다.
  save_result: (request_id: string, snapshot: ReviewSnapshot) => Promise<ResultSummary>;
};

export class AccountChangedError extends Error {
  constructor() { super("account_changed"); }
}

const db_country = (code: CountryCode) => code.toUpperCase();
const app_country = (code: string): CountryCode | null => {
  const lower = code.toLowerCase() as CountryCode;
  return draft_countries.includes(lower) ? lower : null;
};
const summary_columns = "id, product_code, product_name, country_code, pending_count, saved_at";
type ResultRow = { id: string; product_code: string; product_name: string; country_code: string; pending_count: number; saved_at: string; snapshot?: unknown };

function to_summary(row: ResultRow): ResultSummary | null {
  const country = app_country(row.country_code);
  return country ? { id: row.id, product_code: row.product_code, product_name: row.product_name, country, pending_count: row.pending_count, saved_at: row.saved_at } : null;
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

  return {
    user_id,
    async load_drafts(product_code) {
      await ensure();
      const { data, error } = await drafts().select("country_code, draft, updated_at").eq("product_code", product_code);
      if (error) throw error;
      return after((data ?? []).flatMap((row): StoredDraft[] => {
        const country = app_country(row.country_code);
        return country ? [{ country, draft: row.draft, updated_at: row.updated_at }] : [];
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
      const { data, error } = await results().select(summary_columns).order("saved_at", { ascending: false }).limit(200);
      if (error) throw error;
      return after((data ?? []).flatMap((row) => to_summary(row as ResultRow) ?? []));
    },
    async get_result(id) {
      await ensure();
      const { data, error } = await results().select(`${summary_columns}, snapshot`).eq("id", id).maybeSingle();
      if (error) throw error;
      const summary = data ? to_summary(data as ResultRow) : null;
      return after(summary ? { ...summary, snapshot: (data as ResultRow).snapshot } : null);
    },
    async save_result(request_id, snapshot) {
      await ensure();
      const row = {
        owner_id: user_id, request_id, product_code: snapshot.product.code, product_name: snapshot.product.name, country_code: db_country(snapshot.country.code),
        pending_count: snapshot.pending_count, snapshot, snapshot_version,
      };
      const inserted = await results().insert(row).select(summary_columns).single();
      let data = inserted.data as ResultRow | null;
      if (inserted.error) {
        // 같은 요청이 이미 저장됐다(응답만 못 받은 재시도 등): 그 결과를 쓴다.
        if (inserted.error.code !== "23505") throw await account_or(inserted.error);
        const existing = await results().select(summary_columns).eq("request_id", request_id).single();
        if (existing.error) throw existing.error;
        data = existing.data as ResultRow;
      }
      const summary = data ? to_summary(data) : null;
      if (!summary) throw new Error("result_save_failed");
      return after(summary);
    },
  };
}
