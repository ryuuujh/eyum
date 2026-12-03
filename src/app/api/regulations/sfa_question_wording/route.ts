// [규제] 싱가포르 SFA 구성품별 육류·동물성 유지 질문의 제목 문구(생성형 AI)
// POST { question_kind: "sg_meat_fat" }
//   200 { status: "ok", wording: "{구성품}…?" }  · 503 { status: "unavailable" } 키·모델 미설정 · 502 { status: "failed" } 시간 초과·API 오류·검사 실패
// 요청에는 제품 정보가 없다. 화면은 실패 응답이면 기존 질문 문구를 그대로 쓴다.
// 로그인 확인 연동 전이라 주소 분리 API(export_documents/address_split)처럼 같은 사이트 요청만 받고 호출 횟수를 제한한다.
// TODO(로그인 연동 후): 공통 세션 확인 코드가 생기면 여기서도 확인한다. 공개 배포 전 필수.
import { is_same_origin } from "@/features/regulations/request_origin";
import { sfa_question_wording } from "@/features/regulations/sfa_wording_server";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const LIMIT = 20, WINDOW_MS = 60_000;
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
  // localhost·127.0.0.1 각각의 같은 출처 요청을 받는다. 다른 출처·Origin 누락은 거부(request_origin.ts).
  if (!is_same_origin(request)) {
    return Response.json({ status: "failed", reason: "invalid_origin" }, { status: 403, headers });
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (too_many(ip)) return Response.json({ status: "failed", reason: "too_many_requests" }, { status: 429, headers });
  const body = (await request.json().catch(() => null)) as { question_kind?: unknown } | null;
  if (body?.question_kind !== "sg_meat_fat") return Response.json({ status: "failed", reason: "invalid_input" }, { status: 400, headers });

  const result = await sfa_question_wording();
  const status = result.status === "ok" ? 200 : result.status === "unavailable" ? 503 : 502;
  return Response.json(result, { status, headers });
}
