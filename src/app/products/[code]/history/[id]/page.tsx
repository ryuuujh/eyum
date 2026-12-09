// 변경 기록 한 줄: 예전 값과 지금 값의 차이 + [이 때로 되돌리기] (Claude, 12/9)
import { notFound } from 'next/navigation';
import { cx, PageHeader, Table, ui } from '@/components/ui';
import { ProductsScreen } from '@/components/ui/products_screen';
import { ProductReadBlocked, get_component_library, get_product_detail, product_read_error_message } from '@/features/products/data';
import { get_history_snapshot } from '@/features/products/history';
import { detached_components, history_base, history_diff } from '@/features/products/history_view';
import { restore_version } from '@/features/products/save';
import { ConfirmAction } from '@/features/products/components/confirm_action';
import { RefreshOnAccountChange, RefreshOnLogin } from '@/features/products/components/refresh_on_login';

export const dynamic = 'force-dynamic';

const kst = (at: string) => new Date(at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

export default async function ProductHistoryPage({ params, searchParams }: { params: Promise<{ code: string; id: string }>; searchParams: Promise<unknown> }) {
  const { code, id } = await params;
  let now: Awaited<ReturnType<typeof get_product_detail>>;
  try { now = await get_product_detail(code); }
  catch (e) {
    if (!(e instanceof ProductReadBlocked)) throw e;
    return (
      <ProductsScreen searchParams={searchParams}>
        <RefreshOnAccountChange />
        <PageHeader back={{ href: `/products/${code}`, label: '제품 상세' }} title="변경 기록" />
        <p role="alert" className={cx(ui.note)}>{product_read_error_message(e)}{e.kind === 'login' && <RefreshOnLogin />}</p>
      </ProductsScreen>
    );
  }
  if (!now) notFound();
  const h = await get_history_snapshot(now.product.id, id);
  if (!h) notFound();
  const diff = history_diff(h.snapshot, now);
  // 같이 쓰는 구성품은 되돌리면 그 제품에도 반영된다
  const lib = await get_component_library().catch(() => []);
  const shared = h.snapshot.components.flatMap((c) => {
    const others = (lib.find((l) => l.component.id === c.component.id)?.usedBy ?? []).filter((u) => u.code !== code);
    return others.length ? [`${c.component.name} (${others.map((u) => u.name).join(', ')})`] : [];
  });
  return (
    <ProductsScreen searchParams={searchParams}>
      <RefreshOnAccountChange />
      <PageHeader back={{ href: `/products/${code}`, label: now.product.name_ko }} title={`${kst(h.created_at)} ${h.change_kind === 'restore' ? '되돌리기 전' : '저장 전'} 값`}
        sub={`${h.changed_by ?? '누가 저장했는지 기록 없음'} · 지금 값과 다른 칸 ${diff.length}개`}
        actions={diff.length > 0 && (
          <ConfirmAction label="이 때로 되돌리기" title="이 때로 되돌리기" confirm="되돌리기" primary action={restore_version.bind(null, code, id, history_base(now, detached_components(h.snapshot, now, lib)))} after={`/products/${code}`}
            lines={[
              '아래 표의 "그때 값"과 그때의 확인 상태로 다시 저장함.',
              '지금 값도 변경 기록에 남아서 다시 되돌릴 수 있음.',
              '수출 체크는 지금 그대로. HS 찾기로 확정한 코드는 바뀌지 않음.',
              ...(shared.length ? [`같이 쓰는 구성품은 다른 제품에도 함께 바뀜: ${shared.join(', ')}`] : []),
            ]} />
        )} />
      {diff.length === 0 ? <p className={cx(ui.note)}>지금 값과 같음. 되돌릴 것 없음.</p> : (
        <Table head={['구역', '칸', '그때 값', '지금 값']}>
          {diff.map((x, i) => (
            <tr key={i} className={cx("border-t border-slate-100 align-top")}>
              <td className={cx("px-4 py-3 whitespace-nowrap text-slate-500")}>{x.group}</td>
              <td className={cx("px-4 py-3 whitespace-nowrap")}>{x.label}</td>
              <td className={cx("px-4 py-3 whitespace-pre-line")}>{x.then || '—'}</td>
              <td className={cx("px-4 py-3 whitespace-pre-line text-slate-600")}>{x.now || '—'}</td>
            </tr>
          ))}
        </Table>
      )}
    </ProductsScreen>
  );
}
