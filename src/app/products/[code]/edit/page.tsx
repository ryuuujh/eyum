// 제품 수정 (Claude)
import { notFound } from 'next/navigation';
import { get_product_detail, product_write_restricted } from '@/features/products/data';
import { status_key, to_form } from '@/features/products/form';
import { ProductForm, type StatusHint } from '@/features/products/components/product_form';
import { library_items } from '@/features/products/library';
import { PageHeader } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';

export const dynamic = 'force-dynamic';

const TABS = ['basic', 'comps', 'nutrition', 'label', 'export'] as const;

export default async function EditProductPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ tab?: string; upload?: string }> }) {
  const { code } = await params;
  const { tab, upload } = await searchParams;
  const initial_tab = TABS.find((t) => t === tab) ?? 'basic';
  const d = await get_product_detail(code);
  if (!d) notFound();
  const hints: StatusHint = Object.fromEntries(d.statuses.map((s) => [status_key(s.entity_type as 'product' | 'component', s.entity_id, s.field_key), { status: s.status, note: s.note }]));
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: `/products/${code}`, label: d.product.name_ko }} title={`${d.product.name_ko} 수정`} />
      <ProductForm requireWriter={product_write_restricted()} initial={to_form(d)} hints={hints} library={await library_items()} initialTab={initial_tab} startWithUpload={upload === '1'} />
    </ProductsScreen>
  );
}
