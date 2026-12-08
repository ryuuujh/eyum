// 부속물품 상세 (Claude, 11/28 캔버스 E-4). 12/8 PR #42 리뷰: 내용은 로그인한 팀원만 보이도록 브라우저에서 읽는다 (AccessoryDetail)
import { render_stamp } from '@/features/accessories/data';
import { ProductsScreen } from '@/components/ui/products_screen';
import { AccessoryDetail } from '@/features/accessories/components/accessory_detail';

export const dynamic = 'force-dynamic';

export default async function AccessoryDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; weights?: string; weights_saved?: string; weights_error?: string; error?: string }> }) {
  const { id } = await params;
  const q = await searchParams;
  return (
    <ProductsScreen searchParams={searchParams}>
      <AccessoryDetail id={id} stamp={render_stamp()} {...q} />
    </ProductsScreen>
  );
}
