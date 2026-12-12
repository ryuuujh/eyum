'use client';
// 부속물품 상세 화면 내용 (Claude, 11/28 캔버스 E-4): 물품 정보 + (12/7) 옵션별 CTN 입수 · 순중량 · 총중량. 가액은 서류 탭에서 다룬다.
// 12/8 PR #42 리뷰: 로그인한 팀원만 읽는다(useAccessories). 저장 때 충돌을 알 수 있게 화면을 연 때의 값을 base_… 칸으로 같이 보낸다.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx, PageHeader, StatusText, ui } from '@/components/ui';
import { DeleteButton } from '@/components/ui/modal';
import { format_hs_code } from '@/features/products/hs_format';
import { delete_accessory, save_accessory_info } from '../actions';
import { MATERIALS, PURPOSES, REVIEW_LABEL, review_reason_of } from '../hs_reasons';
import { ComboInput } from './combo_input';
import { AccessoryInfoForm } from './accessory_info_form';
import { AccessoryReadNote, useAccessories } from './use_accessories';

/** 제품 수정 화면과 같은 한 줄: 이름 110px · 입력 */
function Row({ label, optional, need, full, children }: { label: string; optional?: boolean; need?: boolean; full?: boolean; children: ReactNode }) {
  return (
    <label className={cx(`grid grid-cols-1 items-start gap-1.5 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-3 ${full ? 'lg:col-span-2' : ''}`)}>
      <span className={cx("text-sm font-medium text-slate-700 sm:pt-2")}>{label}{optional && <span className={cx("ml-1 font-normal text-slate-400")}>(선택)</span>}{need && <span className={cx("ml-1 text-xs font-semibold text-amber-800")}>꼭 필요</span>}</span>
      {children}
    </label>
  );
}

const Base = ({ name, value }: { name: string; value: string | number | null | undefined }) => <input type="hidden" name={`base_${name}`} value={value == null ? '' : String(value)} />;

export function AccessoryDetail({ id, stamp, saved, weights, weights_saved, weights_error, error }: {
  id: string; stamp: string; saved?: string; weights?: string; weights_saved?: string; weights_error?: string; error?: string;
}) {
  const read = useAccessories(stamp);
  if (!read?.ok) return <div className={cx("mt-6")}><AccessoryReadNote read={read} /></div>;
  const a = read.list.find((x) => x.id === id);
  if (!a) return <p className={cx(`mt-6 ${ui.note}`)}>부속물품을 찾을 수 없음. 이미 지워졌을 수 있음. <Link href="/products#accessories" className={cx("text-primary hover:underline")}>목록으로</Link></p>;
  const only = a.options.length === 1 ? a.options[0] : null;
  const two = 'grid gap-x-9 gap-y-3 lg:grid-cols-2';
  const locked = (o: (typeof a.options)[number]) => !!o.hs6 && o.state !== 'on_hold' && o.state !== 'needs_review';

  return (
    <>
      <PageHeader back={{ href: '/products#accessories', label: '제품 목록' }} title={a.name}
        actions={<DeleteButton title={`${a.name} 삭제`} after="/products#accessories" action={delete_accessory.bind(null, a.id)}
          lines={[`물품${a.options.length > 1 ? `과 옵션 ${a.options.length}개` : ''}를 지움.`, '목록과 서류 탭에서 빠짐.', 'HS 확정 기록은 남겨 두어, 다음에 같은 물품을 찾으면 바로 후보로 나옴.']} />} />

      <AccessoryInfoForm action={save_accessory_info.bind(null, a.id)} className={cx(`mt-6 ${ui.card}`)} hs_locked={a.options.some(locked)}>
        <h2 className={cx("mb-4 text-base font-bold")}>물품 정보</h2>
        <Base name="name" value={a.name} /><Base name="nameEn" value={a.nameEn} /><Base name="description" value={a.description} />
        {only && <><Base name="material" value={only.material} /><Base name="purpose" value={only.purpose} /></>}
        {a.options.map((o) => <span key={o.optionId} hidden><Base name={`units_${o.optionId}`} value={o.unitsPerCtn} /><Base name={`net_${o.optionId}`} value={o.ctnNetKg} /><Base name={`gross_${o.optionId}`} value={o.ctnGrossKg} /><Base name={`origin_${o.optionId}`} value={o.origin} /></span>)}
        <div className={cx(two)}>
          <Row label="물품 이름"><input name="name" required defaultValue={a.name} className={cx(ui.input)} /></Row>
          <Row label="영문 이름" need={!a.nameEn.trim()}><input name="nameEn" required defaultValue={a.nameEn} className={cx(ui.input)} placeholder="예: Product catalog (PL과 CI에 들어감)" /></Row>
          {only && locked(only) ? (
            <>
              {/* 12/10 채채: HS 찾기에서 정한 재질 · 용도를 상세에서 고치면 'HS 다시 확인'이 떠 당황스럽다 → HS가 정해진 뒤엔 보여 주기만 하고, 바꾸는 곳은 [HS 다시 찾기] 한 곳 */}
              <input type="hidden" name="material" value={only.material} /><input type="hidden" name="purpose" value={only.purpose} />
              <Row label="재질" optional><p className={cx("py-2 text-sm")}>{only.material || '—'}</p></Row>
              <Row label="용도" optional><p className={cx("py-2 text-sm")}>{only.purpose || '—'}</p></Row>
            </>
          ) : only ? (
            <>
              {/* HS 찾기 · 옵션 추가와 같은 목록에서 고르거나 직접 적기 */}
              <Row label="재질" optional><ComboInput name="material" options={MATERIALS} defaultValue={only.material} placeholder="목록에서 고르거나 직접 입력" /></Row>
              <Row label="용도" optional><ComboInput name="purpose" options={PURPOSES} defaultValue={only.purpose} placeholder="목록에서 고르거나 직접 입력" /></Row>            </>
          ) : null}
          <Row label="설명" optional full><textarea name="description" rows={2} defaultValue={a.description} className={cx(ui.input)} /></Row>
        </div>
        {only && locked(only) && <p className={cx(ui.hint)}>재질과 용도는 [HS 다시 찾기]에서 바꿈.</p>}

        {/* 12/7 채채: HS와 박스(CTN) 입수 · 중량을 한 표에, 저장은 한 번 */}
        <div id="weights" style={{ marginTop: 24, paddingTop: 16, borderTop: '1px solid #e1e5ed' }}>
          <h2 className={cx("mb-1 text-base font-bold")}>HS · 박스(CTN) 정보</h2>
          {weights && <p className={cx(ui.hint)} style={{ marginTop: 0, marginBottom: 8 }}>HS를 저장함. 이어서 박스 1개의 입수와 중량을 입력 필요.</p>}
          {weights_error && <p role="alert" className={cx("mb-2 text-sm text-rose-700")}>{weights_error}</p>}
          <div className={cx("overflow-x-auto")}><table className={cx("w-full text-sm")} style={{ minWidth: 860 }}>
            <thead><tr className={cx("text-left text-slate-500")}>
              {a.options.length > 1 && <th className={cx(ui.td)} style={{ fontWeight: 500 }}>옵션</th>}
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>HS</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>상태</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>입수 (개/CTN)</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>순중량 N.W (kg)</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>총중량 G.W (kg)</th>
              <th className={cx(ui.td)} style={{ fontWeight: 500 }}>원산지</th>
              <th className={cx(ui.td)} />
            </tr></thead>
            <tbody>
              {a.options.map((o) => (
                <tr key={o.optionId} className={cx(ui.tr)}>
                  {a.options.length > 1 && <td className={cx(ui.td)}>{o.optionName || '기본'}</td>}
                  <td className={cx(ui.td)} style={{ whiteSpace: 'nowrap' }}>{o.hs6 && o.state !== 'on_hold' ? format_hs_code(o.hsk10 ?? o.hs6) : '—'}</td>
                  <td className={cx(ui.td)} style={{ whiteSpace: 'nowrap' }}>{o.state === 'needs_review' ? <span className={cx("text-amber-700")}>{REVIEW_LABEL}{review_reason_of(o) && <span className={cx("text-slate-500")}> ({review_reason_of(o)})</span>}</span> : o.state === 'on_hold' ? <span className={cx("text-amber-700")}>HS 보류</span> : <StatusText status={o.state} />}
                    {o.hsConfirmedBy && <span className={cx("text-slate-400")}> · {o.hsConfirmedBy} {o.hsCheckedAt}</span>}</td>
                  <td className={cx(ui.td)}><input name={`units_${o.optionId}`} type="number" min="1" step="1" defaultValue={o.unitsPerCtn ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="입수" /></td>
                  <td className={cx(ui.td)}><input name={`net_${o.optionId}`} type="number" min="0" step="any" defaultValue={o.ctnNetKg ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="순중량" /></td>
                  <td className={cx(ui.td)}><input name={`gross_${o.optionId}`} type="number" min="0" step="any" defaultValue={o.ctnGrossKg ?? ''} className={cx(ui.input)} style={{ width: 120 }} aria-label="총중량" /></td>
                  <td className={cx(ui.td)}><input name={`origin_${o.optionId}`} list="accessory_origins" defaultValue={o.origin ?? ''} placeholder="대한민국" className={cx(ui.input)} style={{ width: 120 }} aria-label="원산지" /></td>
                  <td className={cx(ui.td)} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><Link href={`/products/accessories/${a.id}/hs?option=${o.optionId}`} className={cx(ui.btnSmallSecondary)}>{o.hs6 ? 'HS 다시 찾기' : 'HS 찾기'}</Link></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <datalist id="accessory_origins">{['대한민국', '중국', '베트남', '일본', '미국'].map((c) => <option key={c} value={c} />)}</datalist>
        </div>

        <div className={cx("mt-4 flex items-center justify-end gap-3")}>
          {error && <span role="alert" className={cx("text-sm text-rose-700")}>{error}</span>}
          {(saved || weights_saved) && <span className={cx("text-sm text-emerald-700")}>저장함.</span>}
          <button className={cx(ui.btnPrimary)}>저장</button>
        </div>
      </AccessoryInfoForm>
    </>
  );
}
