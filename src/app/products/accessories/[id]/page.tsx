// 부속물품 상세 (Claude, 11/28 캔버스 E-4): 물품 정보만. 서류용 칸(CTN · 가액)은 선적마다 달라 서류 탭에서 다룬다.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cx, Field, PageHeader, StatusText, ui } from '@/components/ui';
import { DeleteButton } from '@/components/ui/modal';
import { format_hs_code } from '@/features/products/hs_format';
import { get_accessory } from '@/features/accessories/data';
import { delete_accessory, save_accessory_info } from '@/features/accessories/actions';
import { ProductsScreen } from '@/components/ui/products_screen';

export const dynamic = 'force-dynamic';

export default async function AccessoryDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const a = await get_accessory(id).catch(() => null);
  if (!a) notFound();
  const only = a.options.length === 1 ? a.options[0] : null;
  const two = 'grid gap-x-6 gap-y-4 lg:grid-cols-2';

  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title={a.name}
        actions={<DeleteButton title={`${a.name} 삭제`} after="/products#accessories" action={delete_accessory.bind(null, a.id)}
          lines={[`물품${a.options.length > 1 ? `과 옵션 ${a.options.length}개` : ''}를 지워요.`, 'HS 확정 · 검토 기록도 같이 지워져요.', '서류 탭에서 이 물품을 더는 고를 수 없어요.']} />} />

      <form action={save_accessory_info.bind(null, a.id)} className={cx(`mt-6 ${ui.card}`)}>
        <h2 className={cx("mb-4 text-base font-bold")}>물품 정보</h2>
        <div className={cx(two)}>
          <Field label="물품 이름"><input name="name" required defaultValue={a.name} className={cx(ui.input)} /></Field>
          <Field label="영문 이름" optional><input name="nameEn" defaultValue={a.nameEn} className={cx(ui.input)} placeholder="예: Product catalog" /></Field>
          {only ? (
            <>
              <Field label="재질" optional><input name="material" defaultValue={only.material} className={cx(ui.input)} placeholder="예: 종이" /></Field>
              <Field label="용도" optional><input name="purpose" defaultValue={only.purpose} className={cx(ui.input)} placeholder="예: 광고 · 홍보" /></Field>
            </>
          ) : null}
          <div className={cx("lg:col-span-2")}><Field label="설명" optional><textarea name="description" rows={2} defaultValue={a.description} className={cx(ui.input)} /></Field></div>
        </div>
        {!only && <p className={cx(ui.hint)}>재질 · 용도는 옵션마다 달라요. 목록의 옵션 줄 [HS 찾기]에서 골라요.</p>}
        <p className={cx(ui.hint)}>이름 · 재질 · 용도를 바꾸면 확정한 HS는 &ldquo;재검토 필요&rdquo;가 돼요.</p>
        <div className={cx("mt-4 flex items-center justify-end gap-3")}>
          {saved && <span className={cx("text-sm text-emerald-700")}>저장했어요.</span>}
          <button className={cx(ui.btnPrimary)}>저장</button>
        </div>
      </form>

      <div className={cx(`mt-4 ${ui.card}`)}>
        <h2 className={cx("mb-3 text-base font-bold")}>HS</h2>
        <table className={cx("w-full text-sm")}>
          <tbody>
            {a.options.map((o) => (
              <tr key={o.optionId} className={cx(ui.tr)}>
                {a.options.length > 1 && <td className={cx(ui.td)}>{o.optionName || '기본'}</td>}
                <td className={cx(`${ui.td} font-mono`)}>{o.hs6 ? format_hs_code(o.hsk10 ?? o.hs6) : '—'}</td>
                <td className={cx(ui.td)}>{o.state === 'needs_review' ? <span className={cx("text-amber-700")}>재검토 필요</span> : o.state === 'on_hold' ? <span className={cx("text-amber-700")}>HS 보류</span> : <StatusText status={o.state} />}</td>
                <td className={cx(`${ui.td} text-slate-500`)}>{o.hsConfirmedBy ? `${o.hsConfirmedBy} · ${o.hsCheckedAt}` : ''}</td>
                <td className={cx(`${ui.td} text-right`)}><Link href={`/products/accessories/${a.id}/hs?option=${o.optionId}`} className={cx(ui.btnSmallSecondary)}>{o.hs6 ? 'HS 다시 찾기' : 'HS 찾기'}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ProductsScreen>
  );
}
