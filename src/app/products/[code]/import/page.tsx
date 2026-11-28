// 자료 올리기 (Claude): 채운 요청 목록 엑셀 · 메일 · 자료 글(AI)
import { notFound } from 'next/navigation';
import { get_product_detail } from '@/features/products/data';
import { ImportRequest } from './import_request_form';
import { PageHeader } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';

export const dynamic = 'force-dynamic';

export default async function ImportPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ mode?: string }> }) {
  const { code } = await params;
  const { mode } = await searchParams;
  const d = await get_product_detail(code);
  if (!d) notFound();
  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: `/products/${code}`, label: d.product.name_ko }} title="자료 올리기" sub="올린 자료에서 읽은 값을 저장 전에 먼저 보여드려요. 체크한 줄만 저장돼요." />
      <ImportRequest code={code} initialMode={mode === 'text' ? 'text' : 'request'} />
    </ProductsScreen>
  );
}
