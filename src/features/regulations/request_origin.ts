// [규제] 같은 출처 요청 판별 (AI 문구 라우트용).
// 기본은 기존 검사: Origin이 request.url의 출처와 같아야 한다(운영 환경 기준).
// 로컬 호환 예외: Next 로컬 서버(next dev/start, -H 없음)는 request.url의 호스트를 Host 헤더가 아니라
// 실행 hostname(기본 localhost)으로 만든다(next/dist/server/lib/router-utils/resolve-routes.js의 initUrl).
// 그래서 127.0.0.1로 연 페이지의 같은 출처 요청이 request.url(localhost)과 어긋난다. 이 어긋남만 아래 조건을 모두 만족할 때 받는다.
//   - request.url과 Origin의 호스트 이름이 각각 localhost 또는 127.0.0.1 (그 밖의 호스트 불일치는 거부)
//   - 프로토콜과 유효 포트(생략 시 http 80·https 443)가 request.url과 Origin에서 같음
//   - 브라우저가 실제로 요청한 호스트(Host 헤더)가 Origin의 호스트(포트 포함)와 같음
//   - 브라우저가 붙이는 Sec-Fetch-Site가 same-origin (페이지 스크립트가 바꿀 수 없는 헤더)
// 어느 경우든 Host 헤더가 있으면 Origin과 같아야 한다(localhost 페이지 → 127.0.0.1 주소 같은 교차 출처 거부).
// X-Forwarded-* 같은 전달 헤더는 쓰지 않는다. Origin이 없거나 형식이 틀리면 거부한다.
const local_hosts = new Set(["localhost", "127.0.0.1"]);
const effective_port = (url: URL) => url.port || (url.protocol === "https:" ? "443" : url.protocol === "http:" ? "80" : "");

export function is_same_origin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let from: URL;
  try {
    from = new URL(origin);
  } catch {
    return false;
  }
  if (from.origin !== origin) return false;
  const host = request.headers.get("host")?.toLowerCase();
  if (host && from.host !== host) return false;
  const own = new URL(request.url);
  if (from.origin === own.origin) return true;
  return !!host && request.headers.get("sec-fetch-site") === "same-origin"
    && local_hosts.has(own.hostname) && local_hosts.has(from.hostname)
    && from.protocol === own.protocol && effective_port(from) === effective_port(own);
}
