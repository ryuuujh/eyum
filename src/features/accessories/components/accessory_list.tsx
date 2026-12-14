'use client';
// 제품 목록 화면 아래 부속물품 목록 (Claude). 11/28 캔버스 F · G:
// 물품 한 줄 + 옵션이 둘 이상이면 아래에 들여쓴 옵션 줄(└ 면 …). 줄마다 오른쪽에 [+ 옵션] [삭제].
// 12/8 PR #42 리뷰: 서류 통로처럼 로그인한 팀원만 읽는다 → 브라우저에서 로그인 토큰으로 읽는다(useAccessories)
import Link from 'next/link';
import { cx, ui } from '@/components/ui';
import { kit_button_class } from '@/components/ui/kit';
import { DeleteButton } from '@/components/ui/modal';
import { format_hs_code } from '@/features/products/hs_format';
import type { AccessoryOption } from '../data';
import { AccessoryReadNote, useAccessories } from './use_accessories';
import { ExportSelectionCheckbox } from '../export_selection_checkbox';
import { delete_accessory, delete_option } from '../actions';
import { AddOptionButton } from './add_option_button';
import { REVIEW_LABEL, review_reason_of } from '../hs_reasons';
import { ExportSelectionBulk } from '@/app/products/export_selection_bulk';

type State = AccessoryOption['state'];
// 나쁜 순서 (물품 줄에는 옵션 중 가장 나쁜 상태를 보여 준다)
const ORDER: State[] = ['needs_review', 'missing', 'on_hold', 'needs_check', 'confirmed', 'not_applicable'];
const LABEL: Record<State, [string, string]> = {
  needs_review: [REVIEW_LABEL, 'text-amber-700'], missing: ['HS 찾기 전', 'text-amber-700'], on_hold: ['HS 보류', 'text-amber-700'],
  needs_check: ['확인 필요', 'text-amber-700'], confirmed: ['확인됨', 'text-emerald-700'], not_applicable: ['해당 없음', 'text-slate-400'],
};
const StateText = ({ s, why }: { s: State; why?: string | null }) => <span className={cx(`k_chip k_s_${s} whitespace-nowrap ${LABEL[s][1]}`)}>{LABEL[s][0]}{why && <span className={cx("text-slate-500")}> ({why})</span>}</span>;
const current_hs = (o: AccessoryOption) => o.hs6 && o.state !== 'on_hold' ? format_hs_code(o.hsk10 ?? o.hs6) : null;
const hs_of = (o: AccessoryOption) => <span className={cx("font-mono")}>{current_hs(o) ?? '—'}</span>;
const hs_link = (id: string, o: AccessoryOption) => !current_hs(o) || o.state === 'needs_review'
  ? <Link href={`/products/accessories/${id}/hs?option=${o.optionId}`} className={cx(ui.btnSmallPrimary)}>HS 찾기</Link> : null;

export function AccessoryList({ stamp }: { stamp: string }) {
  // 11/28부터 보관 기능이 없다. 그 전에 보관해 둔 물품 · 옵션은 목록에서 뺀다 (다른 탭에서도 안 보임)
  // 12/8: 연결 설정이 없을 때 · 읽다가 실패했을 때 · 로그인 전을 나눠 안내한다
  const read = useAccessories(stamp);
  const items = read?.ok ? read.list.filter((a) => !a.archived).map((a) => ({ ...a, options: a.options.filter((o) => !o.archived) })).filter((a) => a.options.length) : null;
  return (
    <section id="accessories" className={cx("k_card")}>
      <div className={cx("mb-3 flex items-center justify-between gap-3")}>
        <h2 className={cx("text-base font-bold")}>부속물품 {items && <span className={cx("k_tag ml-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600")}>{items.length}개</span>}</h2>
        {items && <div className={cx("flex flex-wrap items-center justify-end gap-2")}>
          {/* 12/14 채채: [+ 새 제품 등록]과 같은 크기 */}<Link href="/products/accessories/new" className={kit_button_class('primary')}>+ 새 부속물품</Link>
        </div>}
      </div>
      {!items ? (
        <AccessoryReadNote read={read && !read.ok ? read : null} />
      ) : (
        <div className={cx("overflow-x-auto")}>
          <table className={cx("w-full min-w-[640px] text-sm")}>
            <thead className={cx("bg-slate-50")}><tr><th className={cx(ui.th)}><ExportSelectionBulk kind="accessory" label="" rows={items.flatMap((item) => item.options.map((option) => ({ id: option.optionId, selected: option.exportSelected })))} /></th>{['물품', 'HS', '확인 상태', ''].map((h, i) => <th key={i} className={cx(ui.th)}>{h}</th>)}</tr></thead>
            <tbody>
              {items.flatMap((a) => {
                const opts = a.options;
                const many = opts.length > 1;
                const one = opts[0];
                const worst = ORDER.find((s) => opts.some((o) => o.state === s)) ?? 'missing';
                const same_hs = opts.every((o) => current_hs(o) === current_hs(one));
                const del = (
                  <DeleteButton title={`${a.name} 삭제`} action={delete_accessory.bind(null, a.id)}
                    lines={[`물품${many ? `과 옵션 ${opts.length}개` : ''}를 지움.`, '목록과 서류 탭에서 빠짐.', 'HS 확정 기록은 남겨 두어, 다음에 같은 물품을 찾으면 바로 후보로 나옴.']} />
                );
                const parent = (
                  <tr key={a.id} className={cx("border-t border-slate-100")}>
                    <td className={cx(ui.td)}>{!many && <ExportSelectionCheckbox key={String(one.exportSelected)} option_id={one.optionId} selected={one.exportSelected} archived={false} label={a.name} />}</td>
                    <td className={cx(ui.td)}>
                      <Link href={`/products/accessories/${a.id}`} className={cx("font-semibold text-primary hover:underline")}>{a.name}</Link>
                      {many && <span className={cx("ml-2 text-xs text-slate-500")}>옵션 {opts.length}개</span>}
                      {a.nameEn && <div className={cx("text-xs text-slate-500")}>{a.nameEn}</div>}
                    </td>
                    <td className={cx(ui.td)}>{!many || same_hs ? hs_of(one) : <span className={cx("text-slate-500")}>옵션마다 다름</span>}</td>
                    <td className={cx(ui.td)}><StateText s={worst} why={worst === 'needs_review' ? review_reason_of(opts.find((o) => o.state === 'needs_review')!) : null} /></td>
                    <td className={cx(`${ui.td} text-right`)}>
                      <div className={cx("flex items-center justify-end gap-2")}>
                        {!many && hs_link(a.id, one)}
                        <AddOptionButton id={a.id} name={a.name} first={!many && !one.optionName}
                          current={{ material: one.material, purpose: one.purpose, hs: current_hs(one) }} />
                        {del}
                      </div>
                    </td>
                  </tr>
                );
                const children = many ? opts.map((o) => (
                  <tr key={o.optionId} className={cx("border-t border-slate-100 bg-slate-50")}>
                    <td className={cx(ui.td)}><ExportSelectionCheckbox key={String(o.exportSelected)} option_id={o.optionId} selected={o.exportSelected} archived={false} label={`${a.name} ${o.optionName}`} /></td>
                    <td className={cx(`${ui.td} pl-8 text-slate-700`)}>└ {o.optionName || '기본'}{[o.material, o.purpose].some((x) => x && x !== o.optionName) && <span className={cx("ml-2 text-xs text-slate-500")}>{[o.material, o.purpose].filter((x) => x && x !== o.optionName).join(' · ')}</span>}</td>
                    <td className={cx(ui.td)}>{hs_of(o)}</td>
                    <td className={cx(ui.td)}><StateText s={o.state} why={review_reason_of(o)} /></td>
                    <td className={cx(`${ui.td} text-right`)}>
                      <div className={cx("flex items-center justify-end gap-2")}>
                        {hs_link(a.id, o)}
                        <DeleteButton title={`${a.name} · ${o.optionName || '기본'} 옵션 삭제`} action={delete_option.bind(null, a.id, o.optionId)}
                          lines={['이 옵션을 목록과 서류 탭에서 뺌.', 'HS 확정 기록은 남겨 두어 다음 검색에 다시 쓰임.', ...(opts.length === 2 ? ['옵션이 하나만 남으면 옵션 줄 없이 물품 한 줄로 표시됨.'] : [])]} />
                      </div>
                    </td>
                  </tr>
                )) : [];
                return [parent, ...children];
              })}
              {items.length === 0 && <tr><td colSpan={5} className={cx("px-4 py-10 text-center text-slate-500")}>등록된 부속물품이 없음.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
