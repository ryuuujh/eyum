import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";

// Docker는 기본값을 빈 문자열로 둔다. 목록을 넣지 않아도 개발 모드로 열리지 않는다.
export function demo_access_enabled() {
  return process.env.EYUM_DEMO_USER_IDS !== undefined;
}

function demo_user_ids() {
  const ids = process.env.EYUM_DEMO_USER_IDS?.split(",").map((id) => id.trim().toLowerCase());
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  return ids?.length === 2 && ids[0] !== ids[1] && ids.every((id) => uuid.test(id)) ? ids : null;
}

// 서버 액션의 인자로 온 세션도 기존 담당자 권한 확인과 함께 검사한다.
export function deployment_user_allowed(id: string) {
  return !demo_access_enabled() || demo_user_ids()?.includes(id.toLowerCase()) === true;
}

export async function demo_request_status(request: NextRequest): Promise<200 | 401 | 403 | 503> {
  const ids = demo_user_ids();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!ids || !url || !key) return 503;

  const authorization = request.headers.get("authorization");
  const bearer = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const cookie = request.cookies.get("eyum_access_token")?.value;
  if (authorization && (!bearer || (cookie && bearer !== cookie))) return 401;
  const token = bearer || cookie;
  if (!token) return 401;

  try {
    // getClaims는 서명과 만료를 확인한다. 비대칭 키는 SDK가 공개 키를 캐시하고, 대칭 키는 인증 서버가 검증한다.
    const auth = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
    const { data, error } = await auth.getClaims(token);
    if (error) {
      if (error.name === "AuthInvalidJwtError") return 401;
      return error.status && [400, 401, 403, 422].includes(error.status) ? 401 : 503;
    }
    const claims = data?.claims;
    if (!claims?.sub || claims.iss !== `${url}/auth/v1` || claims.aud !== "authenticated"
      || claims.role !== "authenticated" || claims.is_anonymous) return 401;
    return ids.includes(claims.sub.toLowerCase()) ? 200 : 403;
  } catch {
    return 503;
  }
}
