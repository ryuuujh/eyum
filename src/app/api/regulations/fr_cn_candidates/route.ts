import { NextResponse, type NextRequest } from "next/server";
import { require_product_reader, product_read_status } from "@/features/products/data";
import { read_fr_candidates } from "@/features/regulations/hs_catalog_server";
import { regulation_reference_configured } from "@/features/regulations/reference_store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const hs6 = request.nextUrl.searchParams.get("hs6") ?? "";
  if (!/^\d{6}$/.test(hs6)) return NextResponse.json({ error: "invalid_hs6" }, { status: 400 });
  const team = regulation_reference_configured();
  try {
    if (team) {
      if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) throw new Error("missing_team_auth_config");
      await require_product_reader();
    }
    const rows = await read_fr_candidates(hs6);
    return NextResponse.json(rows, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: "cn_catalog_unavailable" }, { status: product_read_status(error), headers: { "Cache-Control": "private, no-store" } });
  }
}
