// [공용] 제품 관리 알림 (홈 탭에서 모아 보기용)
// GET /api/products/notices        처리 안 된 알림만
// GET /api/products/notices?all=1  처리한 것까지 (최근 30개)
// 부속물품 HS 상태 알림(kind hs_review · hs_hold)은 팀 DB · 배포 환경에서도 나온다(건수만). HS 기준 자료 알림(kind hs_data)은 로컬 DB에서만.
// DB 연결이 전혀 없으면 { available: false, unresolved: 0, notices: [] }
import { NextResponse } from 'next/server';
import { list_product_notices } from '@/features/products/notice_passage';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const all = new URL(req.url).searchParams.get('all') === '1';
  return NextResponse.json(await list_product_notices({ all }));
}
