// 새 제품 등록 (Claude)
import { to_form } from '@/features/products/form';
import { ProductForm } from '@/features/products/components/product_form';
import { library_items } from '@/features/products/library';
import { PageHeader } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';

export const dynamic = 'force-dynamic';

export default async function NewProductPage({ searchParams }: { searchParams: Promise<unknown> }) {
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products', label: '제품 목록' }} title="새 제품 등록" />
      <ProductForm initial={to_form(null)} hints={{}} library={await library_items()} />
    </ProductsScreen>
  );
}
