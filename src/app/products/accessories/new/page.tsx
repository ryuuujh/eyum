// 새 부속물품 (Claude, 11/28 캔버스 E-1): 이름만 받고 HS 후보부터 보여 준다
import { PageHeader } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import { HsFinder } from '@/features/accessories/components/hs_finder';

export default function NewAccessoryPage({ searchParams }: { searchParams: Promise<unknown> }) {
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title="새 부속물품" sub="카탈로그 · 포장상자 · 굿즈처럼 제품과 함께 나가는 물품" />
      <HsFinder />
    </ProductsScreen>
  );
}
