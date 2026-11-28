// 제품 목록 (Claude)
import Link from 'next/link';
import type { WorkspacePageProps } from '@/components/feature_screen';
import { ProductsScreen } from '@/components/ui/products_screen';
import { AccessoryList } from '@/features/accessories/components/accessory_list';
import { HsDataBanner } from '@/features/products/hs_data_banner';
import { ExportToggle } from './export_toggle';
import { cx, ui } from '@/components/ui';
import { get_product_detail, get_products } from '@/features/products/data';
import { build_detail_view } from '@/features/products/view';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({ searchParams }: WorkspacePageProps) {
  const products = await get_products();
  const rows = await Promise.all(
    products.map(async (p) => {
      const d = await get_product_detail(p.code);
      const v = d ? build_detail_view(d) : null;
      return { p, components: d?.components.length ?? 0, total: v?.total ?? 0, waiting: v?.waiting.length ?? 0 };
    }),
  );

  // 공통 틀(사이드바 · 제목) 안에 제품 목록과 부속물품 목록을 둔다.
  return (
    <ProductsScreen searchParams={searchParams}>
    <section className={cx("mb-10")}>
      <HsDataBanner />
      <div className={cx("mb-3 flex items-center justify-between gap-3")}>
        <h2 className={cx("text-base font-bold")}>제품 <span className={cx("ml-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600")}>{rows.length}개</span></h2>
        <Link href="/products/new" className={cx(ui.btnPrimary)}>+ 새 제품 등록</Link>
      </div>
      <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
        <table className={cx("w-full text-sm")}>
          <thead className={cx("bg-slate-50 text-left text-slate-500")}>
            <tr>
              <th className={cx("px-4 py-3 font-medium")} title="체크한 제품만 다른 탭(서류 등)에서 고를 수 있어요">수출</th>
              <th className={cx("px-4 py-3 font-medium")}>제품</th>
              <th className={cx("px-4 py-3 font-medium")}>내용량</th>
              <th className={cx("px-4 py-3 font-medium")}>구성품</th>
              <th className={cx("px-4 py-3 font-medium")}>남은 할 일</th>
              <th className={cx("px-4 py-3 font-medium")}>수정일</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, components, total, waiting }) => (
              <tr key={p.id} className={cx("border-t border-slate-100 hover:bg-slate-50")}>
                <td className={cx("px-4 py-3")}><ExportToggle code={p.code} selected={p.export_selected} /></td>
                <td className={cx("px-4 py-3")}>
                  <Link href={`/products/${p.code}`} className={cx("font-semibold text-primary hover:underline")}>{p.name_ko}</Link>
                  {p.name_en && <div className={cx("text-xs text-slate-500")}>{p.name_en}</div>}
                </td>
                <td className={cx("px-4 py-3")}>{p.net_content_value ? `${p.net_content_value}${p.net_content_unit ?? ''}` : '—'}</td>
                <td className={cx("px-4 py-3")}>{components}개</td>
                <td className={cx("px-4 py-3")}>
                  {total === 0 ? <span className={cx("text-emerald-700")}>없음</span> : <span className={cx("font-semibold")}>{total}개</span>}
                  {waiting > 0 && <span className={cx("ml-2 text-xs text-slate-500")}>(기다리는 중 {waiting})</span>}
                </td>
                <td className={cx("px-4 py-3 text-slate-500")}>{p.updated_at.slice(0, 10)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className={cx("px-4 py-10 text-center text-slate-500")}>등록된 제품이 없어요.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
    <AccessoryList />
    </ProductsScreen>
  );
}
