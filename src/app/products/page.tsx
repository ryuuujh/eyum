// 제품 목록 (Claude)
import { render_stamp } from '@/features/accessories/data';
import Link from 'next/link';
import type { WorkspacePageProps } from '@/components/feature_screen';
import { ProductsScreen } from '@/components/ui/products_screen';
import { AccessoryList } from '@/features/accessories/components/accessory_list';
import { HsVersionBox } from '@/features/products/hs_data_banner';
import { ExportToggle } from './export_toggle';
import { ExportSelectionBulk } from './export_selection_bulk';
import { PageHead, CountPill, kit_button_class } from '@/components/ui/kit';
import { ProductRowMenu } from '@/features/products/components/product_row_menu';
import { delete_product } from '@/features/products/save';
import { TRASH_DAYS, get_trashed_products } from '@/features/products/history';
import { cx, ui } from '@/components/ui';
import { ProductReadBlocked, get_product_detail, get_products, product_read_error_message, product_writer_now, sample_write_blocked, SAMPLE_WRITE_BLOCKED } from '@/features/products/data';
import { build_detail_view } from '@/features/products/view';
import { KoTextFill } from '@/features/products/components/ko_text_fill';
import { RefreshOnAccountChange, RefreshOnLogin } from '@/features/products/components/refresh_on_login';

export const dynamic = 'force-dynamic';

export default async function ProductsPage({ searchParams }: WorkspacePageProps) {
  const can_delete = await product_writer_now();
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
    <KoTextFill enabled={can_delete} />
    {/* 12/11 화면 규격: 제목 22 + 아래 설명, 오른쪽에 화면 전체 동작(주 버튼은 맨 끝) */}
    <PageHead title="제품 관리" desc="체크한 제품과 부속물품만 서류 등 다른 탭에서 선택 가능"
      actions={<>
        <HsVersionBox />
      </>} />
    {/* 12/9: 운영 모드인데 DB 설정이 빠졌으면 예시 제품이 보이고 저장은 막힌다는 걸 맨 위에 알린다 */}
    {sample_write_blocked() && <p role="alert" style={{ margin: '0 0 1rem', padding: '0.625rem 0.75rem', border: '1px solid #f1c27d', borderRadius: '0.375rem', background: '#fff7e6', color: '#8a4b00', fontSize: '0.875rem', fontWeight: 600 }}>지금 보이는 제품은 예시 데이터. {SAMPLE_WRITE_BLOCKED}</p>}
    <section className={cx("k_card")}>
      <div className={cx("mb-3 flex items-center gap-2")}>
        <h2 className={cx("text-base font-bold")}>제품</h2><CountPill>{rows.length}개</CountPill>
        {/* 12/13 채채: 휴지통 · 새 제품 등록은 제품 상자 안 오른쪽 (제목 줄에는 공식 HS 코드표만) */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          {trashed > 0 && <Link href="/products/trash" className={kit_button_class('secondary')}>휴지통 {trashed}</Link>}
          <Link href="/products/new" className={kit_button_class('primary')}>+ 새 제품 등록</Link>
        </div>
      </div>
      {failed ? <p role="alert" className={cx(ui.note)}>{failed}{need_login && <RefreshOnLogin />}</p> : (
      <div className={cx("overflow-x-auto")}>
        <table className={cx("w-full min-w-[640px] text-sm")}>
          <thead className={cx("bg-slate-50 text-left text-slate-500")}>
            <tr>
              <th className={cx("px-4 py-3 font-medium")} title="체크한 제품만 다른 탭(서류 등)에서 선택 가능"><ExportSelectionBulk kind="product" label="" rows={products.map((product) => ({ id: product.code, selected: product.export_selected }))} /></th>
              <th className={cx("px-4 py-3 font-medium")}>제품</th>
              <th className={cx("px-4 py-3 font-medium text-right")} style={{ paddingRight: 28 }}>내용량</th>
              <th className={cx("px-4 py-3 font-medium")} style={{ paddingLeft: 28 }}>구성품</th>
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
                <td className={cx("px-4 py-3 text-right")} style={{ paddingRight: 28 }}>{p.net_content_value ? `${p.net_content_value}${p.net_content_unit ?? ''}` : '—'}</td>
                <td className={cx("px-4 py-3")} style={{ paddingLeft: 28 }}>{components}개</td>
                <td className={cx("px-4 py-3")}>
                  {total === 0 ? <span className={cx("text-slate-400")}>—</span> : <span className={cx("font-semibold")}>{total}개</span>}
                  {total > 0 && parts.length > 0 && <span className={cx("ml-2 text-xs text-slate-500")}>({parts.map(([k, n]) => `${k} ${n}`).join(' · ')})</span>}
                </td>
                <td className={cx("px-4 py-3 text-slate-500")}>{p.updated_at.slice(0, 10)}</td>
                <td className={cx("px-4 py-3 text-right")}>
                  {can_delete && <ProductRowMenu name={p.name_ko} action={delete_product.bind(null, p.code)}
                    note={`${TRASH_DAYS}일 동안 휴지통에서 되살릴 수 있음`}
                    lines={['목록과 규제·라벨·서류 탭에서 빠지고 수출 체크도 풀림', '이 제품에만 쓰인 구성품은 완전히 지울 때 함께 지워짐']} />}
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
