// 부속물품 상세 (Claude, 11/28 캔버스 E-4): 물품 정보 + (12/7) 옵션별 CTN 입수 · 순중량 · 총중량. 가액은 서류 탭에서 다룬다.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { cx, PageHeader, StatusText, ui } from '@/components/ui';
import { DeleteButton } from '@/components/ui/modal';
import { format_hs_code } from '@/features/products/hs_format';
import { get_accessory } from '@/features/accessories/data';
import { delete_accessory, save_accessory_info } from '@/features/accessories/actions';
import { ProductsScreen } from '@/components/ui/products_screen';
import { MATERIALS, PURPOSES } from '@/features/accessories/hs_reasons';
import { ComboInput } from '@/features/accessories/components/combo_input';
import { AccessoryInfoForm } from '@/features/accessories/components/accessory_info_form';

export const dynamic = 'force-dynamic';

/** 제품 수정 화면과 같은 한 줄: 이름 110px · 입력 */
function Row({ label, optional, need, full, children }: { label: string; optional?: boolean; need?: boolean; full?: boolean; children: ReactNode }) {
  return (
    <label className={cx(`grid grid-cols-1 items-start gap-1.5 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-3 ${full ? 'lg:col-span-2' : ''}`)}>
      <span className={cx("text-sm font-medium text-slate-700 sm:pt-2")}>{label}{optional && <span className={cx("ml-1 font-normal text-slate-400")}>(선택)</span>}{need && <span className={cx("ml-1 text-xs font-semibold text-amber-800")}>꼭 필요</span>}</span>
      {children}
    </label>
  );
}

export default async function AccessoryDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string; weights?: string; weights_saved?: string; weights_error?: string; error?: string }> }) {
  const { id } = await params;
  const { saved, weights, weights_saved, weights_error, error } = await searchParams;
  const a = await get_accessory(id).catch(() => null);
  if (!a) notFound();
  const only = a.options.length === 1 ? a.options[0] : null;
  const two = 'grid gap-x-9 gap-y-3 lg:grid-cols-2';

  return (
    <ProductsScreen searchParams={searchParams}>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title={a.name}
        actions={<DeleteButton title={`${a.name} 삭제`} after="/products#accessories" action={delete_accessory.bind(null, a.id)}
          lines={[`물품${a.options.length > 1 ? `과 옵션 ${a.options.length}개` : ''}를 지웁니다.`, '목록과 서류 탭에서 빠집니다.', 'HS 확정 기록은 남겨 두어, 다음에 같은 물품을 찾으면 바로 후보로 나옵니다.']} />} />

      <AccessoryInfoForm action={save_accessory_info.bind(null, a.id)} className={cx(`mt-6 ${ui.card}`)}>
        <h2 className={cx("mb-4 text-base font-bold")}>물품 정보</h2>
        <div className={cx(two)}>
          <Row label="물품 이름"><input name="name" required defaultValue={a.name} className={cx(ui.input)} /></Row>
          <Row label="영문 이름" need={!a.nameEn.trim()}><input name="nameEn" required defaultValue={a.nameEn} className={cx(ui.input)} placeholder="예: Product catalog (PL · CI에 들어갑니다)" /></Row>
          {only ? (
            <>
              {/* HS 찾기 · 옵션 추가와 같은 목록에서 고르거나 직접 적기 */}
              <Row label="재질" optional><ComboInput name="material" options={MATERIALS} defaultValue={only.material} placeholder="목록에서 고르거나 직접 입력" /></Row>
              <Row label="용도" optional><ComboInput name="purpose" options={PURPOSES} defaultValue={only.purpose} placeholder="목록에서 고르거나 직접 입력" /></Row>            </>
          ) : null}
          <Row label="설명" optional full><textarea name="description" rows={2} defaultValue={a.description} className={cx(ui.input)} /></Row>
        </div>
        {!only && <p className={cx(ui.hint)}>재질 · 용도는 옵션마다 다릅니다. 옵션 줄의 [HS 찾기]에서 고릅니다.</p>}
        <p className={cx(ui.hint)}>이름 · 재질 · 용도를 바꾸면 확정한 HS는 &ldquo;재검토 필요&rdquo;가 됩니다.</p>

        {/* 12/7 채채: HS와 박스(CTN) 입수 · 중량을 한 표에, 저장은 한 번 */}
        <div id="weights" style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid #e1e5ed' }}>
          <h2 className={cx("mb-1 text-base font-bold")}>HS · 박스(CTN) 정보</h2>
          <p className={cx(ui.hint)} style={{ marginTop: 0, marginBottom: 8 }}>{weights ? 'HS를 저장했습니다. 이어서 박스 1개의 입수와 중량을 입력해 주세요. ' : ''}순중량 · 총중량은 PL의 N.W · G.W로 가져갑니다. 저장한 값은 확인된 값이 됩니다.</p>
          {weights_error && <p role="alert" className={cx("mb-2 text-sm text-rose-700")}>{weights_error}</p>}
          <div className={cx("overflow-x-auto")}><table className={cx("w-full text-sm")} style={{ minWidth: 720 }}>
            <thead><tr className={cx("text-left text-slate-500")}>
              {a.options.length > 1 && <th className={cx(ui.td)} style={{ fontWeight: 500 }}>옵션</th>}
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>HS</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>상태</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>입수 (개/CTN)</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>순중량 N.W (kg)</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>총중량 G.W (kg)</th>
              <th className={cx(ui.td)} />
            </tr></thead>
            <tbody>
              {a.options.map((o) => (
                <tr key={o.optionId} className={cx(ui.tr)}>
                  {a.options.length > 1 && <td className={cx(ui.td)}>{o.optionName || '기본'}</td>}
                  <td className={cx(ui.td)} style={{ whiteSpace: 'nowrap' }}>{o.hs6 && o.state !== 'on_hold' ? format_hs_code(o.hsk10 ?? o.hs6) : '—'}</td>
                  <td className={cx(ui.td)} style={{ whiteSpace: 'nowrap' }}>{o.state === 'needs_review' ? <span className={cx("text-amber-700")}>재검토 필요</span> : o.state === 'on_hold' ? <span className={cx("text-amber-700")}>HS 보류</span> : <StatusText status={o.state} />}
                    {o.hsConfirmedBy && <span className={cx("text-slate-400")}> · {o.hsConfirmedBy} {o.hsCheckedAt}</span>}</td>
                  <td className={cx(ui.td)}><input name={`units_${o.optionId}`} type="number" min="1" step="1" defaultValue={o.unitsPerCtn ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="입수" /></td>
                  <td className={cx(ui.td)}><input name={`net_${o.optionId}`} type="number" min="0" step="any" defaultValue={o.ctnNetKg ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="순중량" /></td>
                  <td className={cx(ui.td)}><input name={`gross_${o.optionId}`} type="number" min="0" step="any" defaultValue={o.ctnGrossKg ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="총중량" /></td>
                  <td className={cx(ui.td)} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><Link href={`/products/accessories/${a.id}/hs?option=${o.optionId}`} className={cx(ui.btnSmallSecondary)}>{o.hs6 ? 'HS 다시 찾기' : 'HS 찾기'}</Link></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>

        <div className={cx("mt-4 flex items-center justify-end gap-3")}>
          {error && <span role="alert" className={cx("text-sm text-rose-700")}>{error}</span>}
          {(saved || weights_saved) && <span className={cx("text-sm text-emerald-700")}>저장했습니다.</span>}
          <button className={cx(ui.btnPrimary)}>저장</button>
        </div>
      </AccessoryInfoForm>
    </ProductsScreen>
  );
}
