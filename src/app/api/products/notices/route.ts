// [공용] 제품 관리 알림 (홈 탭에서 모아 보기용)
// GET /api/products/notices        처리 안 된 알림만
// GET /api/products/notices?all=1  처리한 것까지 (최근 30개)
// 부속물품 HS 상태 알림(kind hs_review · hs_hold)은 팀 DB · 배포 환경에서도 나온다(건수만). HS 기준 자료 알림(kind hs_data)은 로컬 DB에서만.
// DB 연결이 전혀 없으면 { available: false, unresolved: 0, notices: [] }
// 12/8 (정현 님 리뷰): 팀 DB에서는 로그인한 팀원만 본다. 홈이 Authorization: Bearer <로그인 토큰>을 보내야 하고,
// 토큰이 없거나 틀리면 401 + { error: 'login_required', available: false, unresolved: 0, notices: [] }.
// 제품 수정 권한(product_writer)은 필요 없다. 로컬 DB에서는 로그인 없이 읽힌다 (서류 통로 /api/accessories와 같은 기준)
import { NextResponse } from 'next/server';
import { accessory_reader_ok } from '@/features/accessories/data';
import { list_product_notices } from '@/features/products/notice_passage';

export const dynamic = 'force-dynamic';

const bearer = (req: Request) => req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];

export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'no-store' };
  if (!(await accessory_reader_ok(bearer(req)).catch(() => false))) {
    return NextResponse.json({ error: 'login_required', available: false, unresolved: 0, notices: [] }, { status: 401, headers });
  }
  const all = new URL(req.url).searchParams.get('all') === '1';
  return NextResponse.json(await list_product_notices({ all }), { headers });
}
