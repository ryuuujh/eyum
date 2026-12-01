// [HOME] 환율 조회 (HOME 탭 전용). 로직은 src/features/home/rates_server.ts
// GET /api/home/rates → 200 환율 / 503 인증키 미설정 / 502 조회 실패(받은 값도 없음)
import { NextResponse } from "next/server";
import { get_krw_rates, RatesNotConfiguredError } from "../../../../features/home/rates_server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await get_krw_rates(), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof RatesNotConfiguredError) {
      return NextResponse.json({ code: "not_configured", error: error.message }, { status: 503 });
    }
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    return NextResponse.json({ code: "failed", error: `환율 정보를 가져오지 못했습니다: ${message}` }, { status: 502 });
  }
}
