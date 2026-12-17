import { db, product_read_status, request_access_token } from "@/features/products/data";
import { deployment_user_allowed } from "@/features/login_management/demo_access";
import { get_shared_product } from "@/features/products/share";
import { compare_candidates, comparison_facts, comparison_timeout_ms } from "@/features/regulations/hs_comparison";
import { comparison_model } from "@/features/regulations/hs_comparison_server";
import { read_fr_candidates, read_sg_candidates } from "@/features/regulations/hs_catalog_server";
import { is_same_origin } from "@/features/regulations/request_origin";
import { read_hs6 } from "@/features/regulations/hs6";
import { attach_customs_cases } from "@/features/regulations/hs_customs_cases";
import { get_regulation_reference } from "@/features/regulations/reference_store";

const headers = { "Cache-Control": "private, no-store" };
type ForbiddenReason = "invalid_origin" | "access_denied" | "member_required";
const fail = (status: number, reason?: ForbiddenReason) => Response.json({ error: true, reason }, { status, headers });
const recent = new Map<string, number[]>();

async function candidates(country: "sg" | "fr", hs6: string) {
  if (country === "fr") return read_fr_candidates(hs6);
  const result = await read_sg_candidates(hs6);
  if (result.status !== "ok") throw new Error("catalog_unavailable");
  return result.candidates;
}

export async function POST(request: Request) {
  if (!is_same_origin(request)) return fail(403, "invalid_origin");
  const body = await request.json().catch(() => null);
  if (!body || (body.country !== "sg" && body.country !== "fr") || typeof body.hs6 !== "string" ||
    !/^\d{6}$/.test(body.hs6) || typeof body.product_code !== "string" || !body.product_code.trim() || body.product_code.length > 160) return fail(400);
  const token = await request_access_token();
  if (!token) return fail(401);
  try {
    const client = db();
    if (!client) return fail(503);
    const { data, error } = await client.auth.getUser(token);
    if (error) return fail(error.status === 401 || error.status === 403 || error.status === 400 ? 401 : 503);
    if (!data.user || data.user.is_anonymous) return fail(401);
    if (!deployment_user_allowed(data.user.id)) return fail(403, "access_denied");
    // get_shared_product enforces the product reader's membership before reading team data.
    const product = await get_shared_product(body.product_code, { external: true });
    if (!product) return fail(404);
    if (read_hs6(product.fields).code !== body.hs6) return fail(409);
    const now = Date.now();
    for (const [id, times] of recent) if (times[times.length - 1] <= now - 60000) recent.delete(id);
    const times = (recent.get(data.user.id) ?? []).filter(t => t > now - 60000);
    if (times.length >= 10) return fail(429);
    recent.set(data.user.id, [...times, now]);
    const rows = await candidates(body.country, body.hs6);
    // 후보가 많으면 동시 요청 수를 제한한 채 여러 차례에 나누어 처리한다.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(comparison_timeout_ms(rows.length))]);
    const facts = comparison_facts(product);
    const [result, imports] = await Promise.all([
      compare_candidates(facts, rows, comparison_model(body.country, signal), body.country),
      get_regulation_reference(body.country, "verified_imports:" + product.item_id)
        .then(records => ({ records, unavailable: records !== null && !Array.isArray(records) }))
        .catch(() => ({ records: null, unavailable: true })),
    ]);
    const comparison = attach_customs_cases(result, body.country, product.item_id, facts.identity, imports.records);
    if (imports.unavailable) comparison.imports_unavailable = true;
    return Response.json(comparison, { headers });
  } catch (error) {
    const status = product_read_status(error);
    return fail(status, status === 403 ? "member_required" : undefined);
  }
}
