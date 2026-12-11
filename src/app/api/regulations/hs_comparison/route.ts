import { db, product_read_status, request_access_token } from "@/features/products/data";
import { get_shared_product } from "@/features/products/share";
import { compare_candidates, comparison_facts } from "@/features/regulations/hs_comparison";
import { comparison_model } from "@/features/regulations/hs_comparison_server";
import { read_fr_candidates, read_sg_candidates } from "@/features/regulations/hs_catalog_server";
import { is_same_origin } from "@/features/regulations/request_origin";
import { read_hs6 } from "@/features/regulations/hs6";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => Response.json({ error: true }, { status, headers });
const recent = new Map<string, number[]>();

async function candidates(country: "sg" | "fr", hs6: string) {
  if (country === "fr") return read_fr_candidates(hs6);
  const result = await read_sg_candidates(hs6);
  if (result.status !== "ok") throw new Error("catalog_unavailable");
  return result.candidates;
}

export async function POST(request: Request) {
  if (!is_same_origin(request)) return fail(403);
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
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(45000)]);
    return Response.json(await compare_candidates(comparison_facts(product), rows, comparison_model(body.country, signal), body.country), { headers });
  } catch (error) {
    return fail(product_read_status(error));
  }
}
