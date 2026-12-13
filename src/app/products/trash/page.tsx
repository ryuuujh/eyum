// 제품 휴지통 (Claude, 12/9 채채: 실수로 지운 제품을 30일 안에 되살리기)
import { cx, PageHeader, Table, ui } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import type { WorkspacePageProps } from '@/components/feature_screen';
import { ProductReadBlocked, product_read_error_message } from '@/features/products/data';
import { TRASH_DAYS, get_trashed_products } from '@/features/products/history';
import { purge_product, restore_product } from '@/features/products/save';
import { ConfirmAction } from '@/features/products/components/confirm_action';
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
      <PageHeader back={{ href: '/products', label: '제품 목록' }} title="휴지통" sub={`지운 제품은 ${TRASH_DAYS}일 동안 여기 있고, 지나면 완전히 지워짐. 바로 지우려면 영구 삭제.`} />
      {failed ? <p role="alert" className={cx(ui.note)}>{failed}{need_login && <RefreshOnLogin />}</p> : (
        <Table head={['제품', '지운 때', '지운 사람', '남은 날', '']}>
          {list.map((p) => (
            <tr key={p.id} className={cx("border-t border-slate-100")}>
              <td className={cx("px-4 py-3 font-semibold")}>{p.name_ko}</td>
              <td className={cx("px-4 py-3 text-slate-600")}>{kst(p.trashed_at)}</td>
              <td className={cx("px-4 py-3 text-slate-600")}>{p.trashed_by ?? '—'}</td>
              <td className={cx("px-4 py-3")}>{p.days_left}일</td>
              <td className={cx("whitespace-nowrap px-4 py-3 text-right")}>
                <span className={cx("inline-flex gap-1.5")}>
                <ConfirmAction label="영구 삭제" title={`${p.name_ko} 영구 삭제`} confirm="영구 삭제" action={purge_product.bind(null, p.code)}
                  lines={['지금 바로 완전히 지워지고 되살릴 수 없음.', '이 제품에만 쓰인 구성품과 변경 기록도 함께 삭제.', '다른 제품과 같이 쓰는 구성품은 남음.']} />
                <ConfirmAction label="되살리기" title={`${p.name_ko} 되살리기`} confirm="되살리기" primary action={restore_product.bind(null, p.code)} after={`/products/${p.code}`}
                  lines={['지우기 전 값과 확인 상태 그대로 제품 목록에 돌아옴.', '수출 체크는 풀린 채로 돌아옴. 필요하면 다시 체크.']} />
                </span>
              </td>
            </tr>
          ))}
          {list.length === 0 && <tr><td colSpan={5} className={cx("px-4 py-10 text-center text-slate-500")}>휴지통이 비어 있음</td></tr>}
        </Table>
      )}
    </ProductsScreen>
  );
}
