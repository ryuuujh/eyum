// 새 제품 등록 (Claude). 11/28 캔버스 D: 자료 올리기 팝업부터 열고, 읽은 값을 칸에 채운 뒤 저장한다.
import { product_write_restricted } from '@/features/products/data';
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
      <ProductForm requireWriter={product_write_restricted()} initial={to_form(null)} hints={{}} library={await library_items()} startWithUpload />
    </ProductsScreen>
  );
}
