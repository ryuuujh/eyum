// 싱가포르 HS 8자리 후보. 팀 DB에서는 로그인한 팀원에게 해당 6자리의 행만 반환한다.
// GET /api/regulations/sg_hs_candidates?hs6=190190
// DB 설정이 없는 개발 시연은 이전 로컬 파일을 사용한다.
import { NextResponse, type NextRequest } from 'next/server';
import { lookup_sg_hs, lookup_sg_hs_database } from '@/features/regulations/sg_hs_lookup';
import { get_regulation_reference, regulation_reference_configured } from '@/features/regulations/reference_store';
import { require_product_reader, product_read_status } from '@/features/products/data';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const hs6 = request.nextUrl.searchParams.get('hs6') ?? '';
  if (!/^\d{6}$/.test(hs6)) return NextResponse.json({ error: 'hs6는 숫자 6자리여야 해요.' }, { status: 400 });
  if (!regulation_reference_configured()) return NextResponse.json(await lookup_sg_hs(hs6));
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) throw new Error('missing_team_auth_config');
    await require_product_reader();
    const result = await lookup_sg_hs_database(hs6, key => get_regulation_reference('sg', key));
    return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ status: 'unavailable', reason: 'database_unavailable' }, { status: product_read_status(error) });
  }
}
