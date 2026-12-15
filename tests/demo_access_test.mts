import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { GoTrueClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server.js";
import { proxy } from "../src/proxy.ts";
import { product_editor_db, SharedDbWriteBlocked, team_reader_check } from "../src/features/products/data.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const staff = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
const project = "https://example.supabase.co";

// Supabase의 세션 검증 결과만 대신한다. 테스트 도중 실제 네트워크 요청이 나가지 않도록 차단한다.
function setup(t: TestContext) {
  const env = {
    EYUM_DEMO_USER_IDS: [owner, staff].join(","),
    NEXT_PUBLIC_SUPABASE_URL: project,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    PRODUCT_WRITE_SERVICE_KEY: "test-only",
  };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  const network = t.mock.method(globalThis, "fetch", async () => assert.fail("외부 요청"));
  t.after(() => assert.equal(network.mock.callCount(), 0));
  return t.mock.method(GoTrueClient.prototype, "getClaims", async (token?: string) => {
    if (token === "unavailable") throw new Error("Auth unavailable");
    if (token === "invalid") return { data: null, error: { status: 401 } };
    const sub = token === "owner" || token === "anonymous" ? owner : token === "staff" ? staff : other;
    const claims = {
      sub, role: "authenticated", aud: "authenticated", iss: project + "/auth/v1",
      exp: Math.floor(Date.now() / 1000) + 3600, is_anonymous: token === "anonymous",
    };
    return { data: { claims }, error: null };
  });
}

function request(path: string, headers: Record<string, string> = {}, method = "GET") {
  return proxy(new NextRequest("https://eyum.example" + path, { method, headers }));
}

function assert_next(response: Response) {
  assert.equal(response.headers.get("x-middleware-next"), "1");
}

test("시연 설정을 정의하지 않은 로컬 개발은 기존 요청 처리를 유지한다", async t => {
  const claims = setup(t);
  delete process.env.EYUM_DEMO_USER_IDS;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert_next(await request("/products"));
  assert_next(await request("/api/products"));
  assert.equal(claims.mock.callCount(), 0);
});

test("시연 UID가 없거나 중복되거나 형식과 개수가 맞지 않으면 접근을 차단한다", async t => {
  setup(t);
  for (const ids of ["", owner, owner + "," + owner, owner + ",invalid", [owner, staff, other].join(",")]) {
    process.env.EYUM_DEMO_USER_IDS = ids;
    assert.equal((await request("/api/products", { authorization: "Bearer owner" })).status, 503);
  }
});

for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) {
  test("시연 배포에서 " + name + " 누락 시 개발 모드로 열리지 않는다", async t => {
    setup(t);
    delete process.env[name];
    assert.equal((await request("/products")).status, 503);
  });
}

test("비로그인 방문자에게는 정적 자산과 로그인 화면만 제공한다", async t => {
  const claims = setup(t);
  for (const path of ["/_next/static/chunks/main.js", "/images/eyum_wordmark.png"]) assert_next(await request(path));
  const page = await request("/products?country=fr");
  assert.equal(page.headers.get("x-middleware-request-x-eyum-login-screen"), "1");
  for (const path of ["/api/products", "/certificates/api/ai", "/products/sample/download"]) {
    assert.equal((await request(path)).status, 401, path);
  }
  assert.equal((await request("/products/hs_data/upload", {}, "POST")).status, 401);
  assert.equal((await request("/products", { "next-action": "save" }, "POST")).status, 401);
  assert.equal(claims.mock.callCount(), 0);
});

test("등록된 두 계정은 쿠키 또는 Bearer 세션으로 기존 권한 검사까지 진행한다", async t => {
  const claims = setup(t);
  assert_next(await request("/products", { cookie: "eyum_access_token=owner" }));
  assert_next(await request("/api/products", { authorization: "Bearer staff" }));
  assert.deepEqual(claims.mock.calls.map(call => call.arguments[0]), ["owner", "staff"]);
});

test("로그인 확인 응답은 허용된 UID 목록을 노출하지 않고 계정 전환 뒤 캐시되지 않는다", async t => {
  setup(t);
  const path = "/api/login_management/access";
  const allowed = await request(path, { authorization: "Bearer owner" });
  assert.equal(allowed.status, 204);
  assert.equal(await allowed.text(), "");
  const denied = await request(path, { authorization: "Bearer other" });
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { error: "access_denied" });
  for (const response of [allowed, denied]) assert.match(response.headers.get("cache-control") ?? "", /no-store/);
});

test("서로 다른 세션의 쿠키와 Bearer를 함께 보낸 요청은 거절한다", async t => {
  setup(t);
  const response = await request("/api/products", { cookie: "eyum_access_token=owner", authorization: "Bearer staff" });
  assert.equal(response.status, 401);
});

test("허용 목록 밖 계정, 익명 세션, 잘못된 세션과 인증 장애는 차단한다", async t => {
  setup(t);
  for (const [token, status] of [["other", 403], ["anonymous", 401], ["invalid", 401], ["unavailable", 503]] as const) {
    const response = await request("/api/products", { authorization: "Bearer " + token });
    assert.equal(response.status, status, token);
  }
});

test("시연 계정도 제품 권한을 따로 확인하고, 다른 팀원은 액션 인자로도 허용하지 않는다", async t => {
  setup(t);
  t.mock.method(GoTrueClient.prototype, "getUser", async (token?: string) => ({
    data: { user: {
      id: token === "owner" ? owner : token === "staff" ? staff : other,
      app_metadata: { eyum_member: true, product_writer: token !== "staff" },
    } }, error: null,
  }));
  assert.equal(await team_reader_check("staff"), "ok");
  assert.equal(await team_reader_check("other"), "member");
  await assert.rejects(product_editor_db("other"), SharedDbWriteBlocked);
  await assert.rejects(product_editor_db("staff"), SharedDbWriteBlocked);
  assert.ok(await product_editor_db("owner"));
});
