"use client";

import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

// position: 직급(예: 대리). 관리자가 Supabase 계정 정보(app_metadata 또는 user_metadata의 position)에 넣는다. 없으면 빈 글자.
type AccountProfile = { name: string; position: string; team: string; email: string };
// 비밀번호 바꾸기 실패 이유. 화면이 이 값으로 안내 문구를 고른다.
export type PasswordChangeFailure = "wrong_password" | "same_password" | "weak_password" | "failed";
export class PasswordChangeError extends Error {
  constructor(public reason: PasswordChangeFailure) { super(reason); }
}
// 로그인 화면의 '이메일 저장'에 쓰는 값(이메일만. 비밀번호 · 토큰은 저장하지 않는다).
export type LastAccount = { email: string };
type AccountState = {
  profile: AccountProfile | null;
  // 서버(Auth)에서 확인한 사용자 고유 ID. 확인 전·로그아웃·오류이면 null. 탭별 계정 저장의 소유자 확인에 쓴다.
  user_id: string | null;
  status: "unconfigured" | "loading" | "ready" | "error";
  // 마지막으로 확인된 계정. 같은 계정을 다시 확인하는 중 · 확인이 실패한 동안에도 남는다(login_gate가 그 계정의 탭 화면을 가린 채 유지).
  // 로그아웃 · 인증 만료 · 다른 계정의 로그인이 들어오면 바로 null.
  kept_user_id: string | null;
};
type AccountContext = AccountState & {
  access_denied: boolean;
  sign_in: (email: string, password: string) => Promise<void>;
  sign_out: () => Promise<void>;
  change_password: (current_password: string, new_password: string) => Promise<void>;
  /** 로그인 상태 확인이 실패했을 때 화면을 새로 고치지 않고 다시 확인한다 */
  recheck: () => Promise<void>;
};

const account_context = createContext<AccountContext | null>(null);
const supabase_url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const publishable_key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
const configured = Boolean(supabase_url && publishable_key);
let browser_client: SupabaseClient | undefined;

// 탭별 계정 저장(예: 규제 검토 초안)이 같은 로그인 세션을 쓰도록 이 클라이언트를 공유한다. 연결 설정이 없거나 잘못되면 null.
export function account_client(): SupabaseClient | null {
  if (!configured) return null;
  try {
    return get_client();
  } catch {
    return null;
  }
}

function get_client() {
  if (!supabase_url || !publishable_key) throw new Error("로그인 연결 설정이 필요합니다.");
  browser_client ??= createClient(supabase_url, publishable_key);
  return browser_client;
}

function profile_text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function account_profile(user: User): AccountProfile {
  const metadata = user.user_metadata ?? {};
  const email = user.email ?? "";
  const name = profile_text(metadata.display_name) || profile_text(metadata.full_name) ||
    profile_text(metadata.name) || email || "사용자";
  const team = profile_text(metadata.team) || profile_text(metadata.department);
  const position = profile_text(user.app_metadata?.position) || profile_text(metadata.position);
  return { name, position, team, email };
}

export const last_account_key = "eyum_last_account";

export function read_last_account(): LastAccount | null {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(last_account_key) ?? "null");
    if (!saved || typeof saved !== "object") return null;
    const { email } = saved as Record<string, unknown>;
    return typeof email === "string" && email ? { email } : null;
  } catch {
    return null;
  }
}

export function forget_last_account() {
  try { window.localStorage.removeItem(last_account_key); } catch { /* 저장소를 못 쓰는 브라우저에서는 지울 것도 없다 */ }
}

/** 로그인 화면에서 '이메일 저장'을 체크하고 로그인했을 때만 부른다 */
export function remember_last_account(email: string) {
  if (!email) return;
  try { window.localStorage.setItem(last_account_key, JSON.stringify({ email })); } catch { /* 저장 실패는 로그인에 영향 없음 */ }
}

// 12/8 (제품 관리): 서버 화면 · 통로가 "로그인한 팀원인지" 확인할 수 있게 로그인 토큰을 쿠키에도 적어 둔다.
// 같은 사이트 요청에는 쿠키가 자동으로 실려서, 다른 탭의 fetch를 고치지 않아도 서버가 토큰을 받는다.
// 토큰 자체는 이미 브라우저(localStorage)에 있는 값이라 새로 노출되는 정보는 없다. 이름은 src/features/products/data.ts ACCESS_COOKIE와 같아야 한다.
const access_cookie = "eyum_access_token";
function write_access_cookie(token: string | undefined, expires_at?: number) {
  if (typeof document === "undefined") return;
  const secure = location.protocol === "https:" ? "; Secure" : "";
  if (!token) { document.cookie = `${access_cookie}=; Path=/; Max-Age=0; SameSite=Lax${secure}`; return; }
  const max_age = expires_at ? Math.max(60, Math.floor(expires_at - Date.now() / 1000)) : 3600;
  document.cookie = `${access_cookie}=${encodeURIComponent(token)}; Path=/; Max-Age=${max_age}; SameSite=Lax${secure}`;
}

/** 서버로 보낼 로그인 쿠키가 지금 브라우저에 있는지. 로그인 뒤 서버 화면을 다시 불러올지 정할 때 쓴다 */
export function has_access_cookie() {
  return typeof document !== "undefined" && document.cookie.split("; ").some((item) => item.startsWith(`${access_cookie}=`));
}

export async function account_access_token() {
  if (!configured) return undefined;
  const { data, error } = await get_client().auth.getSession();
  if (error) throw error;
  return data.session?.access_token;
}

async function sign_in(email: string, password: string) {
  const { error } = await get_client().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

async function sign_out() {
  const { error } = await get_client().auth.signOut({ scope: "local" });
  if (error) throw error;
}

// 지금 비밀번호로 한 번 더 로그인해 본인인지 확인한 뒤 새 비밀번호를 Supabase Auth에 저장한다.
// 비밀번호는 Supabase에만 전달하고 이 앱의 DB · 기록 · 브라우저 저장소에는 남기지 않는다.
async function change_password(current_password: string, new_password: string) {
  const client = get_client();
  const { data, error: session_error } = await client.auth.getSession();
  const email = data.session?.user.email;
  if (session_error || !email) throw new PasswordChangeError("failed");
  const { error: check_error } = await client.auth.signInWithPassword({ email, password: current_password });
  if (check_error) throw new PasswordChangeError(check_error.code === "invalid_credentials" ? "wrong_password" : "failed");
  const { error } = await client.auth.updateUser({ password: new_password, current_password });
  if (!error) return;
  throw new PasswordChangeError(error.code === "same_password" ? "same_password" : error.code === "weak_password" ? "weak_password" : "failed");
}

export function AccountProvider({ children, demo_only = false }: { children: ReactNode; demo_only?: boolean }) {
  const [access_denied, set_access_denied] = useState(false);
  const [account, set_account] = useState<AccountState>({
    profile: null,
    user_id: null,
    status: configured ? "loading" : demo_only ? "error" : "unconfigured",
    kept_user_id: null,
  });

  // 다시 확인하는 함수는 아래 effect 안의 값(revision 등)을 쓰므로 ref로 꺼내 둔다.
  const recheck_ref = useRef<(() => Promise<void>) | undefined>(undefined);
  const recheck = useCallback(() => recheck_ref.current?.() ?? Promise.resolve(), []);

  useEffect(() => {
    if (!configured) return;
    let revision = 0;
    let verified_user_id: string | undefined;
    let kept_user_id: string | null = null;
    const publish = (state: Omit<AccountState, "kept_user_id">) => {
      if (state.user_id) kept_user_id = state.user_id;
      set_account({ ...state, kept_user_id });
    };
    let active = true;

    async function verify_user(access_token: string, request_revision: number, expires_at?: number, retried = false) {
      try {
        if (demo_only) {
          // 아직 확인하지 않은 토큰을 화면·업무 요청의 쿠키로 사용하지 않는다.
          const access = await fetch("/api/login_management/access", {
            headers: { Authorization: `Bearer ${access_token}` },
            credentials: "omit", cache: "no-store", redirect: "error",
          });
          if (!active || request_revision !== revision) return;
          if (access.status === 401 || access.status === 403) {
            verified_user_id = undefined;
            kept_user_id = null;
            write_access_cookie(undefined);
            set_access_denied(access.status === 403);
            publish({ profile: null, user_id: null, status: "ready" });
            // 이전 확인 결과로 다른 창에서 새로 로그인한 계정을 로그아웃시키지 않는다.
            const { data } = await get_client().auth.getSession();
            if (active && request_revision === revision && data.session?.access_token === access_token) {
              await get_client().auth.signOut({ scope: "local" });
            }
            return;
          }
          if (access.status !== 204) throw new Error("배포 접근 권한 확인 실패");
        }
        const { data, error } = await get_client().auth.getUser(access_token);
        if (!active || request_revision !== revision) return;
        if (error?.status === 401 || error?.status === 403) {
          verified_user_id = undefined;
          kept_user_id = null;
          write_access_cookie(undefined);
          publish({ profile: null, user_id: null, status: "ready" });
          return;
        }
        if (error || !data.user) throw new Error("사용자 정보를 확인할 수 없습니다.");
        if (demo_only) write_access_cookie(access_token, expires_at);
        set_access_denied(false);
        verified_user_id = data.user.id;
        publish({ profile: account_profile(data.user), user_id: data.user.id, status: "ready" });
      } catch {
        if (!active || request_revision !== revision) return;
        // 이미 확인된 계정의 재확인이 한 번 실패하면(잠깐의 네트워크 문제 등) 화면을 막기 전에 조용히 한 번 더 확인한다.
        if (verified_user_id && !retried) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (!active || request_revision !== revision) return;
          await verify_user(access_token, request_revision, expires_at, true);
          return;
        }
        verified_user_id = undefined;
        publish({ profile: null, user_id: null, status: "error" });
      }
    }

    // 12/11 PR #58 리뷰: 확인 실패 화면의 [다시 시도]. 페이지를 새로 고치지 않아 탭에서 작성 중이던 내용이 남는다.
    recheck_ref.current = async () => {
      const request_revision = ++revision;
      publish({ profile: null, user_id: null, status: "loading" });
      try {
        const { data, error } = await get_client().auth.getSession();
        // 토큰이 새로 발급되면 onAuthStateChange가 revision을 올리고 직접 확인하므로 여기서는 그만둔다.
        if (!active || request_revision !== revision) return;
        if (error) throw error;
        if (!data.session) {
          verified_user_id = undefined;
          kept_user_id = null;
          write_access_cookie(undefined);
          publish({ profile: null, user_id: null, status: "ready" });
          return;
        }
        // 그 사이 다른 계정의 세션으로 바뀌었으면 앞 계정의 탭 화면을 바로 없앤다.
        if (kept_user_id && data.session.user.id !== kept_user_id) {
          kept_user_id = null;
          publish({ profile: null, user_id: null, status: "loading" });
        }
        if (!demo_only) write_access_cookie(data.session.access_token, data.session.expires_at);
        await verify_user(data.session.access_token, request_revision, data.session.expires_at);
      } catch {
        if (!active || request_revision !== revision) return;
        publish({ profile: null, user_id: null, status: "error" });
      }
    };

    try {
      const { data } = get_client().auth.onAuthStateChange((event, session) => {
        if (!active) return;
        const request_revision = ++revision;
        if (event === "SIGNED_OUT" || !session) {
          write_access_cookie(undefined);
          verified_user_id = undefined;
          kept_user_id = null;
          publish({ profile: null, user_id: null, status: "ready" });
          return;
        }
        if (!demo_only) write_access_cookie(session.access_token, session.expires_at);
        if (verified_user_id !== session.user.id) {
          if (demo_only) write_access_cookie(undefined);
          if (kept_user_id !== session.user.id) kept_user_id = null;
          publish({ profile: null, user_id: null, status: "loading" });
        }
        // Auth notifies subscribers under a lock. Start verification after the callback returns.
        queueMicrotask(() => void verify_user(session.access_token, request_revision, session.expires_at));
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    } catch {
      // Invalid connection settings must still allow the public dashboard to render.
      queueMicrotask(() => { if (active) publish({ profile: null, user_id: null, status: "error" }); });
      return () => { active = false; };
    }
  }, [demo_only]);

  return (
    <account_context.Provider value={{ ...account, access_denied, sign_in, sign_out, change_password, recheck }}>
      {children}
    </account_context.Provider>
  );
}

/** login_gate가 탭 화면을 감싸는 틀 (12/11 PR #58 리뷰).
 *  같은 계정을 다시 확인하는 중이거나 확인이 실패해 탭 화면이 가려진 동안에는, 안쪽 탭에 마지막으로 확인된 계정 정보를 그대로 준다.
 *  그래서 라벨링 · 식품 규제처럼 계정 상태가 바뀌면 편집 화면을 새로 만드는 탭도 입력을 잃지 않는다.
 *  그동안 탭 화면은 가려져 있고 조작할 수 없다(inert). 다른 계정 · 로그아웃이면 login_gate가 이 틀을 통째로 없앤다. */
export function KeptAccountScope({ children }: { children: ReactNode }) {
  const live = useAccount();
  const confirmed = live.status === "ready" && Boolean(live.user_id);
  const [last, set_last] = useState<AccountContext | null>(confirmed ? live : null);
  if (confirmed && (last?.user_id !== live.user_id || last?.profile !== live.profile)) set_last(live);
  const value = confirmed ? live : last ?? live;
  return <account_context.Provider value={value}>{children}</account_context.Provider>;
}

export function useAccount() {
  const account = useContext(account_context);
  if (!account) throw new Error("useAccount requires AccountProvider");
  return account;
}
