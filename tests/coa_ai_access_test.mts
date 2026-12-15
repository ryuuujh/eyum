import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { type TestContext } from "node:test";
import { GET, POST } from "../src/app/certificates/api/ai/route.ts";
import { ACCESS_COOKIE } from "../src/features/products/data.ts";

const origin = "https://dashboard.example";
const auth_path = "/auth/v1/user";
const member = { id: "test-member", app_metadata: { eyum_member: true } };

// Next 요청 저장소와 외부 HTTP 응답만 대신한다. 토큰 추출과 두 SDK는 실제 앱 코드를 사용한다.
function setup(t: TestContext, options: {
  cookie?: string; bearer?: string; user?: object; auth_status?: number; no_db?: boolean; no_ai?: boolean;
} = {}) {
  const headers = new Headers();
  if (options.bearer) headers.set("authorization", "Bearer " + options.bearer);
  const cookies = options.cookie ? [[ACCESS_COOKIE, { value: options.cookie }]] : [];
  const next_headers = [
    `export async function headers() { return new Headers(${JSON.stringify([...headers])}); }`,
    `export async function cookies() { return new Map(${JSON.stringify(cookies)}); }`,
  ].join("\n");
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "next/headers") return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(next_headers) };
      return next(specifier, context);
    },
  });
  t.after(() => hook.deregister());
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: options.no_db ? "" : "https://auth.example",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: options.no_db ? "" : "test-publishable",
    OPENAI_API_KEY: options.no_ai ? "" : "test-ai", OPENAI_BASE_URL: "https://model.example/v1",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    calls.push(url.pathname);
    if (url.origin === env.NEXT_PUBLIC_SUPABASE_URL && url.pathname === auth_path) {
      assert.equal(req.headers.get("authorization"), "Bearer " + (options.bearer ?? options.cookie));
      if (options.auth_status) return Response.json({ message: "internal auth details" }, { status: options.auth_status });
      return Response.json(options.user ?? member);
    }
    if (url.origin === "https://model.example" && url.pathname === "/v1/responses") {
      return Response.json({ object: "response", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "en" }] }] });
    }
    throw new Error("예상하지 않은 요청");
  });
  function request(site = "same-origin") {
    const body = new FormData();
    body.set("action", "detect");
    body.set("text", "Sample report");
    headers.set("sec-fetch-site", site);
    headers.set("origin", site === "same-origin" ? origin : "https://other.example");
    return new Request(origin + "/certificates/api/ai", { method: "POST", headers, body });
  }
  return { calls, request };
}

for (const [title, options, status, auth_calls] of [
  ["비로그인", {}, 401, 0],
  ["만료된 세션", { cookie: "expired", auth_status: 401 }, 401, 1],
  ["익명 계정", { cookie: "guest", user: { ...member, is_anonymous: true } }, 401, 1],
  ["제품 편집 권한이나 사용자 입력만 있는 계정", { bearer: "writer", user: {
    id: "writer", app_metadata: { product_writer: true }, user_metadata: { eyum_member: true },
  } }, 403, 1],
  ["인증 서버 장애", { cookie: "pending", auth_status: 503 }, 503, 1],
  ["인증 요청 제한", { cookie: "pending", auth_status: 429 }, 503, 1],
  ["DB 설정 누락", { cookie: "unused", no_db: true }, 503, 0],
] as const) {
  test("CoA AI " + title + " 시 상태·본문·외부 AI 접근 차단", async t => {
    const { calls, request } = setup(t, options);
    const info = await GET();
    assert.equal(info.status, status);
    assert.match(info.headers.get("cache-control") ?? "", /no-store/);
    const state = await info.json();
    assert.equal(state.enabled, false);
    assert.equal(state.model, "");
    assert.ok(state.reason);
    const req = request();
    const response = await POST(req);
    assert.equal(response.status, status);
    assert.equal(req.bodyUsed, false);
    const body = await response.json();
    assert.ok(body.error);
    assert.doesNotMatch(JSON.stringify([state, body]), /internal auth details/);
    assert.deepEqual(calls, Array(2 * auth_calls).fill(auth_path));
  });
}

for (const site of ["cross-site", "same-site", ""]) {
  test(`다른 출처의 CoA AI 요청 차단 (Sec-Fetch-Site ${site || "없음"})`, async t => {
    const { calls, request } = setup(t, { cookie: "member" });
    const req = request(site);
    if (!site) req.headers.delete("sec-fetch-site");
    assert.equal((await POST(req)).status, 403);
    assert.equal(req.bodyUsed, false);
    assert.deepEqual(calls, []);
  });
}

for (const [title, options] of [
  ["로그인 쿠키", { cookie: "member" }],
  ["쿠키보다 우선하는 Bearer", { cookie: "old", bearer: "fresh" }],
] as const) {
  test("CoA AI " + title + "로 팀원 확인 후에만 언어 판단", async t => {
    const { calls, request } = setup(t, options);
    const info = await GET();
    assert.equal(info.status, 200);
    assert.equal((await info.json()).enabled, true);
    assert.match(info.headers.get("cache-control") ?? "", /no-store/);
    const response = await POST(request());
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    assert.deepEqual(await response.json(), { language: "en" });
    assert.deepEqual(calls, [auth_path, auth_path, "/v1/responses"]);
  });
}

test("팀원이더라도 AI 미설정이면 기존 비활성 안내를 유지", async t => {
  const { calls, request } = setup(t, { cookie: "member", no_ai: true });
  const info = await GET();
  assert.equal(info.status, 200);
  assert.equal((await info.json()).enabled, false);
  assert.equal((await POST(request())).status, 503);
  assert.deepEqual(calls, [auth_path, auth_path]);
});
