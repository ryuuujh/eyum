// 제품 휴지통 (Claude, 12/9 채채: 실수로 지운 제품을 30일 안에 되살리기)
import { cx, PageHeader, ui } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import type { WorkspacePageProps } from '@/components/feature_screen';
import { ProductReadBlocked, product_read_error_message } from '@/features/products/data';
import { TRASH_DAYS, get_trashed_products } from '@/features/products/history';
import { purge_product, restore_product } from '@/features/products/save';
import { TrashTable } from '@/features/products/components/trash_table';
import { RefreshOnAccountChange, RefreshOnLogin } from '@/features/products/components/refresh_on_login';

export const dynamic = 'force-dynamic';

const kst = (at: string) => new Date(at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export default async function ProductTrashPage({ searchParams }: WorkspacePageProps) {
  let list: Awaited<ReturnType<typeof get_trashed_products>> = [];
  let failed = ''; let need_login = false;
  try { list = await get_trashed_products(); }
  catch (e) { if (!(e instanceof ProductReadBlocked)) throw e; failed = product_read_error_message(e); need_login = e.kind === 'login'; }
  return (
    <ProductsScreen searchParams={searchParams}>
      <RefreshOnAccountChange />
      <PageHeader back={{ href: '/products', label: '제품 목록' }} title="휴지통" sub={`지운 제품은 ${TRASH_DAYS}일 동안 여기 있고, 지나면 완전히 지워짐. 체크한 뒤 영구 삭제 또는 되살리기.`} />
      {failed ? <p role="alert" className={cx(ui.note)}>{failed}{need_login && <RefreshOnLogin />}</p> : (
        <TrashTable purge={purge_product} restore={restore_product}
          rows={list.map((p) => ({ code: p.code, name: p.name_ko, trashed_at: kst(p.trashed_at), trashed_by: p.trashed_by ?? '—', days_left: p.days_left }))} />
      )}
    </ProductsScreen>
  );
}
