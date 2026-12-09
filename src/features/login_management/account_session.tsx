"use client";

import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type AccountProfile = { name: string; team: string; email: string };
type AccountState = {
  profile: AccountProfile | null;
  // 서버(Auth)에서 확인한 사용자 고유 ID. 확인 전·로그아웃·오류이면 null. 탭별 계정 저장의 소유자 확인에 쓴다.
  user_id: string | null;
  status: "unconfigured" | "loading" | "ready" | "error";
};
type AccountContext = AccountState & {
  sign_in: (email: string, password: string) => Promise<void>;
  sign_out: () => Promise<void>;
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
  return { name, team, email };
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

export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, set_account] = useState<AccountState>({
    profile: null,
    user_id: null,
    status: configured ? "loading" : "unconfigured",
  });

  useEffect(() => {
    if (!configured) return;
    let revision = 0;
    let verified_user_id: string | undefined;
    let active = true;

    async function verify_user(access_token: string, request_revision: number) {
      try {
        const { data, error } = await get_client().auth.getUser(access_token);
        if (!active || request_revision !== revision) return;
        if (error?.status === 401 || error?.status === 403) {
          verified_user_id = undefined;
          set_account({ profile: null, user_id: null, status: "ready" });
          return;
        }
        if (error || !data.user) throw new Error("사용자 정보를 확인할 수 없습니다.");
        verified_user_id = data.user.id;
        set_account({ profile: account_profile(data.user), user_id: data.user.id, status: "ready" });
      } catch {
        if (!active || request_revision !== revision) return;
        verified_user_id = undefined;
        set_account({ profile: null, user_id: null, status: "error" });
      }
    }

    try {
      const { data } = get_client().auth.onAuthStateChange((event, session) => {
        if (!active) return;
        const request_revision = ++revision;
        write_access_cookie(event === "SIGNED_OUT" ? undefined : session?.access_token, session?.expires_at);
        if (event === "SIGNED_OUT" || !session) {
          verified_user_id = undefined;
          set_account({ profile: null, user_id: null, status: "ready" });
          return;
        }
        if (verified_user_id !== session.user.id) {
          set_account({ profile: null, user_id: null, status: "loading" });
        }
        // Auth notifies subscribers under a lock. Start verification after the callback returns.
        queueMicrotask(() => void verify_user(session.access_token, request_revision));
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    } catch {
      // Invalid connection settings must still allow the public dashboard to render.
      queueMicrotask(() => { if (active) set_account({ profile: null, user_id: null, status: "error" }); });
      return () => { active = false; };
    }
  }, []);

  return (
    <account_context.Provider value={{ ...account, sign_in, sign_out }}>
      {children}
    </account_context.Provider>
  );
}

export function useAccount() {
  const account = useContext(account_context);
  if (!account) throw new Error("useAccount requires AccountProvider");
  return account;
}
