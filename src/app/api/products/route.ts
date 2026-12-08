// [공용] 제품 목록 (다른 탭에서 제품 고르기용)
// GET /api/products             전체
// GET /api/products?selected=1  "수출할 제품"으로 체크한 것만 (없으면 [])
import { NextResponse } from 'next/server';
import { list_shared_products } from '@/features/products/share';
import { product_read_error_message } from '@/features/products/data';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const selected = new URL(req.url).searchParams.get('selected') === '1';
  // 12/8: 읽기 실패(권한 · 연결)는 500 대신 503 + 안내 (다른 탭이 "제품 없음"과 구분할 수 있게)
  try { return NextResponse.json(await list_shared_products({ selected })); }
  catch (e) { console.error('[api/products] 읽기 실패', e); return NextResponse.json({ error: 'product_read_failed', message: product_read_error_message(e) }, { status: 503 }); }
}
