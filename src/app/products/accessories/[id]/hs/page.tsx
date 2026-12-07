// 이미 있는 부속물품 · 옵션의 HS 찾기 (Claude, 11/28). 목록 [HS 찾기] · 옵션 추가 뒤 여기로 온다
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import { get_accessory } from '@/features/accessories/data';
import { HsFinder } from '@/features/accessories/components/hs_finder';

export const dynamic = 'force-dynamic';

export default async function AccessoryHsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ option?: string }> }) {
  const { id } = await params;
  const { option } = await searchParams;
  const a = await get_accessory(id).catch(() => null);
  const o = a?.options.find((x) => x.optionId === option) ?? a?.options.find((x) => x.isDefault);
  if (!a || !o) notFound();
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title={`HS 찾기 · ${a.name}${o.optionName ? ` (${o.optionName})` : ''}`}
        sub={o.hs6 ? '지금 확정한 HS가 있습니다. 새로 고르면 이전 기록은 남고 새 코드로 바뀝니다.' : undefined} />
      <HsFinder key={o.optionId} target={{ id: a.id, optionId: o.optionId, name: a.name, material: o.material, purpose: o.purpose }} />
    </ProductsScreen>
  );
}
