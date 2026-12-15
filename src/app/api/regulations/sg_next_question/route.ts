// [규제] 싱가포르 제품 특성 ‘다음 질문’ 선택(생성형 AI + 검토된 규칙 데이터)
// POST { sheet: FactSheet }  (sg_rule_engine.ts build_fact_sheet: 익명 구성품 c1…·사실 ID·값만, 제품명·구성품 이름 없음)
//   200 { status: "done" }  열린 사실 없음(질문 없이 다음 단계)
//   200 { status: "ok", pick: { rule_id, source_id, fact_id, target, question }, by: "ai" | "default", fallback? }
//       모델이 없거나(키·모델 미설정) 시간 초과·API 오류·검증 실패면 by "default"(규칙 데이터의 기본 질문)
//   400 형식 오류 · 401 로그인 필요 · 403 다른 출처 · 429 호출 횟수 초과 · 503 인증/규칙 조회 불가
import { db, request_access_token } from "@/features/products/data";
import { deployment_user_allowed } from "@/features/login_management/demo_access";
import { is_same_origin } from "@/features/regulations/request_origin";
import { load_sg_reference } from "@/features/regulations/sg_reference_server";
import { parse_fact_sheet } from "@/features/regulations/sg_rule_engine";
import { sg_next_question } from "@/features/regulations/sg_next_question_server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
async function session_status(token: string): Promise<200 | 401 | 503> {
  try {
    const client = db();
    if (!client) return 503;
    const { data, error } = await client.auth.getUser(token);
    if (error) {
      const status = error.status;
      return status && status >= 400 && status < 500 && status !== 408 && status !== 429 ? 401 : 503;
    }
    return data.user?.id && !data.user.is_anonymous && deployment_user_allowed(data.user.id) ? 200 : 401;
  } catch {
    return 503;
  }
}
const LIMIT = 30, WINDOW_MS = 60_000;
const hits = new Map<string, number[]>();
function too_many(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 1000) hits.clear();
  return recent.length > LIMIT;
}

export async function POST(request: Request) {
  if (!is_same_origin(request)) {
    return Response.json({ status: "failed", reason: "invalid_origin" }, { status: 403, headers });
  }
  const token = await request_access_token();
  if (!token) return Response.json({ status: "failed", reason: "login_required" }, { status: 401, headers });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (too_many(ip)) return Response.json({ status: "failed", reason: "too_many_requests" }, { status: 429, headers });
  const status = await session_status(token);
  if (status !== 200) {
    return Response.json({ status: "failed", reason: status === 401 ? "login_required" : "auth_unavailable" }, { status, headers });
  }
  const body = (await request.json().catch(() => null)) as { sheet?: unknown } | null;
  const reference = await load_sg_reference().catch(() => null);
  if (!reference) return Response.json({ status: "failed", reason: "rules_unavailable" }, { status: 503, headers });
  const sheet = parse_fact_sheet(body?.sheet, reference);
  if (!sheet) return Response.json({ status: "failed", reason: "invalid_input" }, { status: 400, headers });
  return Response.json(await sg_next_question(sheet), { status: 200, headers });
}
