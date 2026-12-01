// [규제] 싱가포르 HS 8자리 후보: 확인된 HS 6자리로 로컬 ‘HS codes only’ 자료를 찾는다.
// GET /api/regulations/sg_hs_candidates?hs6=190190
//   200 { status: 'ok', candidates: [...], 출처·확인일 } 또는 { status: 'unavailable' } (로컬 파일 없음·형식 오류)
import { NextResponse, type NextRequest } from 'next/server';
import { lookup_sg_hs } from '@/features/regulations/sg_hs_lookup';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const hs6 = request.nextUrl.searchParams.get('hs6') ?? '';
  if (!/^\d{6}$/.test(hs6)) return NextResponse.json({ error: 'hs6는 숫자 6자리여야 해요.' }, { status: 400 });
  return NextResponse.json(await lookup_sg_hs(hs6));
}
