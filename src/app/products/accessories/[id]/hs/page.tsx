// 이미 있는 부속물품 · 옵션의 HS 찾기 (Claude, 11/28). 목록 [HS 찾기] · 옵션 추가 뒤 여기로 온다
// 12/8 PR #42 리뷰: 내용은 로그인한 팀원만 보이도록 브라우저에서 읽는다 (AccessoryHsPage)
import { render_stamp } from '@/features/accessories/data';
import { ProductsScreen } from '@/components/ui/products_screen';
import { AccessoryHsPage } from '@/features/accessories/components/accessory_hs_page';

export const dynamic = 'force-dynamic';

export default async function AccessoryHsRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ option?: string }> }) {
  const { id } = await params;
  const { option } = await searchParams;
  return (
    <ProductsScreen searchParams={searchParams}>
      <AccessoryHsPage id={id} option={option} stamp={render_stamp()} />
    </ProductsScreen>
  );
}
