// Next는 request.url에 브라우저가 접속한 주소 대신 실행 호스트와 포트를 넣을 수 있다.
// HS 추천과 싱가포르 다음 질문에서 동일한 기준을 적용한다. 전달 헤더로 출처를 추정하지 않는다.
const local_hosts = new Set(["localhost", "127.0.0.1"]);
const next_hosts = new Set(["localhost", "0.0.0.0"]);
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
  if (!host || request.headers.get("sec-fetch-site") !== "same-origin") return false;

  // 로컬 개발에서는 두 루프백 주소의 프로토콜과 유효 포트가 같아야 한다.
  if (local_hosts.has(own.hostname) && local_hosts.has(from.hostname)) {
    return from.protocol === own.protocol && effective_port(from) === effective_port(own);
  }

  // 프록시 뒤에서는 서버에 등록한 HTTPS 출처 한 곳과 Next의 내부 실행 주소만 짝으로 허용한다.
  const public_origin = process.env.EYUM_PUBLIC_ORIGIN?.trim().replace(/\/$/, "");
  return from.protocol === "https:" && from.origin === public_origin
    && (own.protocol === "http:" || own.protocol === "https:")
    && next_hosts.has(own.hostname) && effective_port(own) === (process.env.PORT || "3000");
}
