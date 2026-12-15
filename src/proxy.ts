import { NextResponse, type NextRequest } from "next/server";
import { demo_access_enabled, demo_request_status } from "./features/login_management/demo_access";

// 시연 배포도 각 기능의 팀원·담당자 권한과 DB 정책을 그대로 적용한다.
export async function proxy(request: NextRequest) {
  if (!demo_access_enabled()) return NextResponse.next();
  const path = request.nextUrl.pathname;
  const read = request.method === "GET" || request.method === "HEAD";
  if (read && (path.startsWith("/_next/static/") || path === "/_next/image"
    || path.startsWith("/fonts/") || path.startsWith("/images/")
    || ["/favicon.ico", "/icon.png", "/apple-icon.png"].includes(path))) {
    return NextResponse.next();
  }

  const status = await demo_request_status(request);
  const headers = { "Cache-Control": "private, no-store" };
  if (status === 200) {
    // 로그인·세션 복원 시 브라우저에 허용 목록을 보내지 않고 결과만 돌려준다.
    if (read && path === "/api/login_management/access") return new NextResponse(null, { status: 204, headers });
    return NextResponse.next();
  }
  const api = path.startsWith("/api/") || path.startsWith("/certificates/api/") || path.endsWith("/download");
  if (read && !api && status !== 503) {
    // 실제 탭을 서버에서 렌더링하지 않고 원래 주소에서 공통 로그인 화면만 표시한다.
    const incoming = new Headers(request.headers);
    incoming.set("x-eyum-login-screen", "1");
    return NextResponse.next({ request: { headers: incoming }, headers });
  }
  const error = status === 401 ? "login_required" : status === 403 ? "access_denied" : "auth_unavailable";
  return NextResponse.json({ error }, { status, headers });
}
