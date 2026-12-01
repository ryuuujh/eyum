// 엑셀 내려받기 (Claude): ?external=1&parts=...
import { get_product_detail } from '@/features/products/data';
import { summary_workbook } from '@/features/products/excel';

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  // 예전 제조사 자료 요청 링크(?type=request 등)는 종료됨: type이 없거나 summary가 아니면 막는다 (내부 단가 · 비공개 제조원이 든 사내 정리본이 내려가지 않게)
  const type = new URL(req.url).searchParams.get('type');
  if (type !== null && type.trim().toLowerCase() !== 'summary') {
    return new Response('제조사 자료 요청 파일은 더 이상 제공하지 않아요. 제품 상세의 [내려받기]에서 사내 정리본을 받아 주세요.', {
      status: 410,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const { code } = await params;
  const d = await get_product_detail(code);
  if (!d) return new Response('제품을 찾을 수 없어요.', { status: 404 });
  const url = new URL(req.url);
  const external = url.searchParams.get('external') === '1';
  const parts = url.searchParams.get('parts')?.split(',').filter(Boolean);
  const { buffer, name } = await summary_workbook(d, external, parts);
  return new Response(buffer as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${code}.xlsx"; filename*=UTF-8''${encodeURIComponent(name.replace(/[\\/:*?"<>|\r\n]/g, '_')).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Cache-Control': 'no-store',
    },
  });
}
