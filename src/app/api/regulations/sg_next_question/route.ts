// [규제] 싱가포르 제품 특성 ‘다음 질문’ 선택(생성형 AI + 검토된 규칙 데이터)
// POST { sheet: FactSheet }  (sg_rule_engine.ts build_fact_sheet: 익명 구성품 c1…·사실 ID·값만, 제품명·구성품 이름 없음)
//   200 { status: "done" }  열린 사실 없음(질문 없이 다음 단계)
//   200 { status: "ok", pick: { rule_id, source_id, fact_id, target, question }, by: "ai" | "default", fallback? }
//       모델이 없거나(키·모델 미설정) 시간 초과·API 오류·검증 실패면 by "default"(규칙 데이터의 기본 질문)
//   400 형식 오류 · 403 다른 출처 · 429 호출 횟수 초과
// 로그인 확인 연동 전이라 문구 API처럼 같은 사이트 요청만 받고 호출 횟수를 제한한다.
// TODO(로그인 연동 후): 공통 세션 확인 코드가 생기면 여기서도 확인한다. 공개 배포 전 필수.
import { is_same_origin } from "@/features/regulations/request_origin";
import { load_sg_reference } from "@/features/regulations/sg_reference_server";
import { parse_fact_sheet } from "@/features/regulations/sg_rule_engine";
import { sg_next_question } from "@/features/regulations/sg_next_question_server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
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
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (too_many(ip)) return Response.json({ status: "failed", reason: "too_many_requests" }, { status: 429, headers });
  const body = (await request.json().catch(() => null)) as { sheet?: unknown } | null;
  const reference = await load_sg_reference().catch(() => null);
  if (!reference) return Response.json({ status: "failed", reason: "rules_unavailable" }, { status: 503, headers });
  const sheet = parse_fact_sheet(body?.sheet, reference);
  if (!sheet) return Response.json({ status: "failed", reason: "invalid_input" }, { status: 400, headers });
  return Response.json(await sg_next_question(sheet), { status: 200, headers });
}
