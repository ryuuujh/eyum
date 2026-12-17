import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { POST } from "../src/app/api/regulations/hs_comparison/route.ts";
import { sample_products, sample_status } from "../src/features/products/sample.ts";

const origin = "https://dashboard.example";
const make_request = (body: object, from = origin) => new Request(origin + "/api/regulations/hs_comparison", {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify(body),
});
const deployed_request = (body: object) => new Request("https://localhost:3000/api/regulations/hs_comparison", {
  method: "POST", headers: { origin, host: new URL(origin).host, "sec-fetch-site": "same-origin", "content-type": "application/json" },
  body: JSON.stringify(body),
});
async function assert_forbidden(request: Request, reason: string) {
  const response = await POST(request);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: true, reason });
}
const source_product = sample_products[0];
const body = { country: "sg", hs6: "190190", product_code: source_product.code };
const catalog = JSON.parse(readFileSync(new URL("../src/features/regulations/data/fr_cn_2026_en.json", import.meta.url), "utf8"));

test("비교 POST · 잘못된 출처·HS·국가와 비로그인 요청은 제품 조회 전에 거부", async () => {
  await assert_forbidden(make_request(body, "https://different.example"), "invalid_origin");
  assert.equal((await POST(make_request({ ...body, hs6: "0000" }))).status, 400);
  assert.equal((await POST(make_request({ ...body, country: "unknown" }))).status, 400);
  assert.equal((await POST(make_request(body))).status, 401);
});

test("팀원 POST · 두 나라 공식 자료와 확인된 제품 필드만 실제 SDK에 전달하고 비팀원·변경된 HS는 차단", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-11T03:00:00Z") });
  const owner = "11111111-1111-4111-8111-111111111111", staff = "22222222-2222-4222-8222-222222222222";
  let user_id = owner;
  const defaults = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "example-public",
    EYUM_DEMO_USER_IDS: [owner, staff].join(","), EYUM_PUBLIC_ORIGIN: origin, PORT: "3000",
    PRODUCT_WRITE_SERVICE_KEY: "example-server", OPENAI_API_KEY: "example-model", OPENAI_MODEL: "example", OPENAI_BASE_URL: "https://model.example/v1" };
  const previous = { ...process.env };
  for (const [key, value] of Object.entries(defaults)) process.env[key] = value;
  t.after(() => { for (const key of Object.keys(defaults)) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; } });
  const hook = registerHooks({ resolve(specifier, context, next) {
    return specifier === "next/headers" ? { shortCircuit: true, url: "data:text/javascript,export async function headers(){return new Headers({authorization:'Bearer test'})}" } : next(specifier, context);
  } });
  t.after(() => hook.deregister());

  let team_member = true;
  let prepared_meal = false;
  let pasta = false;
  let imports_offline = false;
  const version = "a".repeat(64);
  const seen: { country: string; identity: unknown; rows: { code: string; description: string; detail?: string }[] }[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin === "https://model.example") {
      const data = await req.json();
      assert.equal(data.store, false);
      const comparison = JSON.parse(data.input);
      seen.push(comparison);
      const rows = comparison.rows.map(r => {
        if (r.code === "19023010") return { code: r.code, status: "review", field: "food_type",
          product_quote: "건조 파스타", quote: "Dried, prepared pasta", conditions: [
            { kind: "processing", quote: "Dried", check_ko: "건조 제품인지" },
            { kind: "exclusion", quote: "excl. stuffed", check_ko: "속을 채운 제품은 제외되는지" },
          ] };
        if (r.code === "19023090") return { code: r.code, status: "check", field: "none", product_quote: "", quote: "", conditions: [] };
        return { code: r.code, status: "match", field: "item_name_en",
          product_quote: comparison.identity.item_name_en, conditions: [], quote: r.detail || r.description };
      });
      return Response.json({ output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ rows }) }] }] });
    }
    assert.equal(url.origin, defaults.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(req.method, "GET");
    if (url.pathname === "/auth/v1/user") return Response.json({ id: user_id, aud: "authenticated", created_at: "",
      app_metadata: { eyum_member: team_member, product_writer: user_id === owner } });
    const table = url.pathname.replace("/rest/v1/", "");
    if (table === "products") return Response.json([{ ...source_product, name_en: pasta ? null : prepared_meal ? "CUP-TOTTEOK" : "Malt extract",
      food_type_kr: pasta ? "건조 파스타" : prepared_meal ? "즉석조리식품" : null }]);
    if (table === "product_export") return Response.json([{ product_id: source_product.id, hs6: pasta ? "190230" : body.hs6 }]);
    if (table === "field_status") return Response.json([...sample_status, { ...sample_status[0], field_key: "hs6" },
      { ...sample_status[0], field_key: "food_type_kr" }]);
    if (table === "regulation_reference_data") {
      const key = url.searchParams.get("reference_key");
      if (key === "eq.verified_imports:" + source_product.id) {
        if (imports_offline) return Response.json({}, { status: 400 });
        const country = url.searchParams.get("country_code")?.slice(3);
        return Response.json([{ payload: [{ product_id: source_product.id, country,
          code: country === "fr" ? "19019099" : "19019020", kind: "import_declaration", reference: "EXAMPLE-A",
          verified: true, document_on: "2025-02-01", checked_on: "2025-02-02", private_note: "not for clients" }] }]);
      }
      const refs = {
        "eq.hs:metadata": { version, source_name: "Test", source_url: "https://source.example", file_name: "sample", checked_on: "2026-12-01", row_count: 1, prefixes: { "190190": 1 } },
        ["eq.hs:" + version + ":190190"]: [{ code: "19019020", description: "MALT EXTRACT (KGM)", unit: "KGM" }],
        "eq.cn_2026_en_1901": catalog["1901"],
        "eq.cn_2026_en_1902": catalog["1902"],
      };
      assert.ok(key && key in refs);
      return Response.json([{ payload: refs[key] }]);
    }
    return Response.json([]);
  });

  for (const country of ["sg", "fr"]) {
    user_id = country === "sg" ? owner : staff;
    const result = await POST(deployed_request({ ...body, country, fields: { item_name_en: "forged" }, rows: [{ code: "00000000" }] }));
    assert.equal(result.status, 200);
    const value = await result.json();
    assert.equal(value.unavailable, false);
    const imports = value.rows.flatMap(r => r.customs_cases ?? []);
    assert.deepEqual(imports.map(item => item.reference), ["EXAMPLE-A"]);
    assert.ok(!JSON.stringify(value).includes("not for clients"));
    assert.ok(!JSON.stringify(seen).includes("EXAMPLE-A"));
    assert.equal(value.rows.length, country === "sg" ? 1 : 5);
    assert.equal(value.rows.filter(r => r.status === "우선 검토").length, country === "sg" ? 1 : 0);
    assert.deepEqual(seen.at(-1)?.identity, { item_name_en: "Malt extract" });
    assert.equal(seen.at(-1)?.country, country);
  }
  assert.equal((await POST(make_request({ ...body, hs6: "190230" }))).status, 409);
  prepared_meal = true;
  imports_offline = true;
  const meal = await POST(make_request({ ...body, country: "fr" }));
  assert.equal(meal.status, 200);
  const { rows, imports_unavailable } = await meal.json();
  assert.equal(imports_unavailable, true);
  assert.deepEqual(rows.flatMap(row => row.customs_cases ?? []).map(item => item.reference), ["DEBTI36418/25-1"]);
  assert.deepEqual(rows.filter(r => r.first_reason).map(r => r.code), ["19019091", "19019099"]);
  assert.equal(rows[0].code, "19019091");
  assert.ok(rows.every(r => r.status === "추가 확인 필요" && r.composition_check));
  pasta = true;
  const compared = await POST(make_request({ ...body, hs6: "190230", country: "fr", conditions: ["무시할 값"] }));
  assert.equal(compared.status, 200);
  const result = await compared.json();
  assert.equal(result.unavailable, false);
  assert.deepEqual(seen.at(-1)?.identity, { food_type: "건조 파스타" });
  assert.deepEqual(result.rows.filter(r => r.first_reason).map(r => r.code), ["19023010"]);
  assert.deepEqual(result.rows[0].conditions.map(c => c.quote), ["Dried", "excl. stuffed"]);
  assert.ok(!JSON.stringify(seen).includes("무시할 값"));
  user_id = "33333333-3333-4333-8333-333333333333";
  await assert_forbidden(deployed_request(body), "access_denied");
  user_id = staff;
  team_member = false;
  await assert_forbidden(deployed_request(body), "member_required");
  assert.equal(seen.length, 4);
});
