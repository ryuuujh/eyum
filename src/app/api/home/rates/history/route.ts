// [HOME] 환율 상세 창의 기간별 추이 (HOME 탭 전용). 로직은 src/features/home/rates_server.ts
// GET /api/home/rates/history?code=USD&period=1w|1m|3m(기본 1m) → 200 추이 / 400 통화 코드·기간 오류 / 503 인증키 미설정 / 502 조회 실패
import { NextResponse } from "next/server";
import { currencies } from "../../../../../features/home/home_constants";
import { get_rate_history, is_history_period, RatesNotConfiguredError } from "../../../../../features/home/rates_server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get("code") ?? "";
  const period = params.get("period") ?? "1m";
  if (!currencies.some((currency) => currency.code === code)) {
    return NextResponse.json({ code: "bad_request", error: "통화 코드가 올바르지 않습니다." }, { status: 400 });
  }
  if (!is_history_period(period)) {
    return NextResponse.json({ code: "bad_request", error: "기간은 1w·1m·3m 중 하나여야 합니다." }, { status: 400 });
  }
  try {
    return NextResponse.json(await get_rate_history(code, period), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof RatesNotConfiguredError) {
      return NextResponse.json({ code: "not_configured", error: error.message }, { status: 503 });
    }
    const message = error instanceof Error ? error.message : "알 수 없는 오류";
    return NextResponse.json({ code: "failed", error: `환율 추이를 가져오지 못했습니다: ${message}` }, { status: 502 });
  }
}
