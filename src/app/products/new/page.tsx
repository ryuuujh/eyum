// 새 제품 등록 (Claude). 11/28 캔버스 D: 자료 올리기 팝업부터 열고, 읽은 값을 칸에 채운 뒤 저장한다. ?from=코드면 그 제품을 복사해 시작
import { get_product_detail, product_write_restricted, sample_write_blocked } from '@/features/products/data';
import { copy_form, status_key, to_form } from '@/features/products/form';
import { ProductForm } from '@/features/products/components/product_form';
import { library_items } from '@/features/products/library';
import { ProductsScreen } from '@/components/ui/products_screen';

export const dynamic = 'force-dynamic';

// ?from=<제품 코드>: 그 제품을 복사해서 새로 등록 (12/8 채채: 또떡 GF처럼 성분 · HS가 같은 제품)
export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  const source = typeof from === 'string' && from ? await get_product_detail(from) : null;
  if (source) {
    // 함께 쓰는 구성품의 상태(확인 필요 등)는 그대로 보여 준다. 제품 칸 상태는 새 제품이라 복사하지 않는다
    const hints = Object.fromEntries(source.statuses.filter((x) => x.entity_type === 'component')
      .map((x) => [status_key('component', x.entity_id, x.field_key), { status: x.status, note: x.note }]));
    return (
      <ProductsScreen searchParams={searchParams}>
        <ProductForm requireWriter={product_write_restricted() || sample_write_blocked()} initial={copy_form(source)} hints={hints} library={await library_items()}
          copiedFrom={{ code: source.product.code, name: source.product.name_ko }} />
      </ProductsScreen>
    );
  }
  return (
    <ProductsScreen searchParams={searchParams}>
      <ProductForm requireWriter={product_write_restricted() || sample_write_blocked()} initial={to_form(null)} hints={{}} library={await library_items()} startWithUpload />
    </ProductsScreen>
  );
}
