// 제품 목록 (Claude)
import { render_stamp } from '@/features/accessories/data';
import Link from 'next/link';
import type { WorkspacePageProps } from '@/components/feature_screen';
import { ProductsScreen } from '@/components/ui/products_screen';
import { AccessoryList } from '@/features/accessories/components/accessory_list';
import { HsVersionBox } from '@/features/products/hs_data_banner';
import { ExportToggle } from './export_toggle';
import { ExportSelectionBulk } from './export_selection_bulk';
import { DeleteButton } from '@/components/ui/modal';
import { delete_product } from '@/features/products/save';
import { TRASH_DAYS, get_trashed_products } from '@/features/products/history';
import { cx, ui } from '@/components/ui';
import { ProductReadBlocked, get_product_detail, get_products, product_read_error_message, product_write_restricted, sample_write_blocked, SAMPLE_WRITE_BLOCKED } from '@/features/products/data';
import { build_detail_view } from '@/features/products/view';
import { RefreshOnAccountChange, RefreshOnLogin } from '@/features/products/components/refresh_on_login';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({ searchParams }: WorkspacePageProps) {
  const can_delete = !product_write_restricted();
  // 12/8: 권한 · 연결 문제로 못 읽으면 화면 전체 오류 대신 안내만 보여 준다 (부속물품 목록은 그대로)
  const loaded = await (async () => {
    const products = await get_products({ registration_order: true });
    const rows = await Promise.all(
      products.map(async (p) => {
        const d = await get_product_detail(p.code);
        const v = d ? build_detail_view(d) : null;
        const parts = v ? ([['모아야 할 자료', v.requests.reduce((n, r) => n + r.items.length, 0)], ['확인 필요', v.checks.length], ['기다리는 중', v.waiting.length]] as const).filter(([, n]) => n > 0) : [];
        return { p, components: d?.components.length ?? 0, total: v?.total ?? 0, parts };
      }),
    );
    return { products, rows, failed: '' };
  })().catch((e: unknown) => {
    if (!(e instanceof ProductReadBlocked)) console.error('[products] 제품 목록 읽기 실패', e);
    return { products: [], rows: [], failed: product_read_error_message(e), need_login: e instanceof ProductReadBlocked && e.kind === 'login' };
  });
  const { products, rows, failed } = loaded;
  const trashed = failed ? 0 : (await get_trashed_products().catch(() => [])).length;
  const need_login = 'need_login' in loaded && loaded.need_login;

  // 공통 틀(사이드바 · 제목) 안에 제품 목록과 부속물품 목록을 둔다.
  return (
    <ProductsScreen searchParams={searchParams}>
    <RefreshOnAccountChange />
    <div className={cx("mb-6 flex flex-wrap items-center justify-between gap-3")}>
      <div>
        <h1 className={cx("text-2xl font-bold text-slate-900")}>제품 관리</h1>
        <p className={cx("mt-1 text-sm text-slate-500")}>체크한 제품 · 부속물품만 다른 탭(서류 등)에서 선택 가능.</p>
      </div>
      <HsVersionBox />
    </div>
    {/* 12/9: 운영 모드인데 DB 설정이 빠졌으면 예시 제품이 보이고 저장은 막힌다는 걸 맨 위에 알린다 */}
    {sample_write_blocked() && <p role="alert" style={{ margin: '0 0 1rem', padding: '0.625rem 0.75rem', border: '1px solid #f1c27d', borderRadius: '0.375rem', background: '#fff7e6', color: '#8a4b00', fontSize: '0.875rem', fontWeight: 600 }}>지금 보이는 제품은 예시 데이터. {SAMPLE_WRITE_BLOCKED}</p>}
    <section className={cx("mb-10")}>
      <div className={cx("mb-3 flex items-center justify-between gap-3")}>
        <div className={cx("flex flex-wrap items-center gap-3")}>
          <h2 className={cx("text-base font-bold")}>제품 <span className={cx("ml-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600")}>{rows.length}개</span></h2>
        </div>
        <div className={cx("flex flex-wrap items-center justify-end gap-2")}>
          <ExportSelectionBulk kind="product" rows={products.map((product) => ({ id: product.code, selected: product.export_selected }))} />
          {trashed > 0 && <Link href="/products/trash" className={cx(ui.btnSecondary)}>휴지통 {trashed}</Link>}
          <Link href="/products/new" className={cx(ui.btnPrimary)}>+ 새 제품 등록</Link>
        </div>
      </div>
      {failed ? <p role="alert" className={cx(ui.note)}>{failed}{need_login && <RefreshOnLogin />}</p> : (
      <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
        <table className={cx("w-full min-w-[640px] text-sm")}>
          <thead className={cx("bg-slate-50 text-left text-slate-500")}>
            <tr>
              <th className={cx("px-4 py-3 font-medium")} title="체크한 제품만 다른 탭(서류 등)에서 선택 가능">수출</th>
              <th className={cx("px-4 py-3 font-medium")}>제품</th>
              <th className={cx("px-4 py-3 font-medium")}>내용량</th>
              <th className={cx("px-4 py-3 font-medium")}>구성품</th>
              <th className={cx("px-4 py-3 font-medium")}>남은 할 일</th>
              <th className={cx("px-4 py-3 font-medium")}>수정일</th>
              <th className={cx("px-4 py-3")} />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, components, total, parts }) => (
              <tr key={p.id} className={cx("border-t border-slate-100 hover:bg-slate-50")}>
                <td className={cx("px-4 py-3")}><ExportToggle key={String(p.export_selected)} code={p.code} selected={p.export_selected} /></td>
                <td className={cx("px-4 py-3")}>
                  <Link href={`/products/${p.code}`} className={cx("font-semibold text-primary hover:underline")}>{p.name_ko}</Link>
                  {p.name_en && <div className={cx("text-xs text-slate-500")}>{p.name_en}</div>}
                </td>
                <td className={cx("px-4 py-3")}>{p.net_content_value ? `${p.net_content_value}${p.net_content_unit ?? ''}` : '—'}</td>
                <td className={cx("px-4 py-3")}>{components}개</td>
                <td className={cx("px-4 py-3")}>
                  {total === 0 ? <span className={cx("text-slate-400")}>—</span> : <span className={cx("font-semibold")}>{total}개</span>}
                  {total > 0 && parts.length > 0 && <span className={cx("ml-2 text-xs text-slate-500")}>({parts.map(([k, n]) => `${k} ${n}`).join(' · ')})</span>}
                </td>
                <td className={cx("px-4 py-3 text-slate-500")}>{p.updated_at.slice(0, 10)}</td>
                <td className={cx("px-4 py-3 text-right")}>
                  {can_delete && <DeleteButton title={`${p.name_ko} 삭제`} action={delete_product.bind(null, p.code)} confirm="휴지통으로"
                    note={`휴지통에서 ${TRASH_DAYS}일 안에 되살릴 수 있음. ${TRASH_DAYS}일이 지나면 완전히 지워짐.`}
                    lines={['목록과 다른 탭(규제 · 라벨 · 서류)에서 빠지고, 수출 체크도 풀림.', `${TRASH_DAYS}일이 지나 완전히 지울 때 구성품 ${components}개 중 이 제품에만 쓰인 구성품도 같이 지움 (다른 제품과 같이 쓰는 구성품은 남김).`, 'HS 확인 기록은 지우지 않고 남겨 둬요.']} />}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={7} className={cx("px-4 py-10 text-center text-slate-500")}>등록된 제품 없음</td></tr>
            )}
          </tbody>
        </table>
      </div>
      )}
    </section>
    <AccessoryList stamp={render_stamp()} />
    </ProductsScreen>
  );
}
