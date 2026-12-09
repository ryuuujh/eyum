// [공용] 제품 목록 (다른 탭에서 제품 고르기용)
// GET /api/products             전체
// GET /api/products?selected=1  "수출할 제품"으로 체크한 것만 (없으면 [])
import { NextResponse } from 'next/server';
import { list_shared_products } from '@/features/products/share';
import { product_read_error_message, product_read_status } from '@/features/products/data';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const selected = new URL(req.url).searchParams.get('selected') === '1';
  try { return NextResponse.json(await list_shared_products({ selected })); }
  catch (e) {
    // 12/8: 팀 DB에서는 로그인한 혜윰 팀원만 (로그인 쿠키 또는 Authorization: Bearer). 401 로그인 필요 · 403 팀원 아님 · 503 읽기 실패
    const status = product_read_status(e);
    if (status === 503) console.error('[api/products] 읽기 실패', e);
    return NextResponse.json({ error: status === 401 ? 'login_required' : status === 403 ? 'member_required' : 'product_read_failed', message: product_read_error_message(e) }, { status });
  }
}
