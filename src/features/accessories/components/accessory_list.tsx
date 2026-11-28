// 제품 목록 화면 아래 부속물품 목록 (Claude, 11/27). 옵션마다 한 줄, "서류 포함" 체크.
import Link from 'next/link';
import { cx, Empty, StatusText, ui } from '@/components/ui';
import { format_hs_code } from '@/features/products/hs_format';
import { list_accessories } from '../data';
import { ExportSelectionCheckbox } from '../export_selection_checkbox';

// 관리 코드가 자동으로 만든 긴 UUID면 앞 8자리만 보여 주고, 전체는 마우스를 올리면 보이게 한다.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const short_code = (code: string) => (UUID.test(code) ? code.slice(0, 8) : code);

export async function AccessoryList() {
  const items = await list_accessories().catch(() => null);
  return (
    <section id="accessories">
      <div className={cx("mb-3 flex items-center justify-between gap-3")}>
        <h2 className={cx("text-base font-bold")}>부속물품</h2>
        {items && <Link href="/products/accessories/new" className={cx(ui.btnPrimary)}>+ 새 부속물품</Link>}
      </div>
      {!items ? (
        <p className={cx(ui.note)}>부속물품은 로컬 Supabase에 연결했을 때만 보여요. (로그인 기능이 생기기 전 안전장치)</p>
      ) : (
        <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
          <table className={cx("w-full text-sm")}>
            <thead className={cx("bg-slate-50")}><tr>{['서류', '물품', '옵션', 'HS', '확인 상태', '관리 코드'].map((h) => <th key={h} className={cx(ui.th)}>{h}</th>)}</tr></thead>
            <tbody>
              {items.filter((a) => !a.archived).flatMap((a) => a.options.filter((o) => !o.archived).map((o) => (
                <tr key={o.optionId} className={cx(ui.tr)}>
                  <td className={cx(ui.td)}><ExportSelectionCheckbox option_id={o.optionId} selected={o.exportSelected} archived={false} label={`${a.name} ${o.optionName}`} /></td>
                  <td className={cx(ui.td)}><Link href={`/products/accessories/${a.id}?option=${o.optionId}`} className={cx("font-semibold text-primary hover:underline")}>{a.name}</Link>
                    {a.nameEn && <div className={cx("text-xs text-slate-500")}>{a.nameEn}</div>}</td>
                  <td className={cx(ui.td)}>{o.optionName || (a.options.filter((x) => !x.archived).length > 1 ? '기본' : <Empty />)}</td>
                  <td className={cx(ui.td)}>{o.hs6 ? format_hs_code(o.hsk10 ?? o.hs6) : <Empty />}</td>
                  <td className={cx(ui.td)}>{o.state === 'needs_review' ? <span className={cx("text-amber-700")}>재검토 필요</span> : <StatusText status={o.state} />}</td>
                  <td className={cx(`${ui.td} font-mono text-xs text-slate-500`)} title={o.code}>{short_code(o.code)}</td>
                </tr>
              )))}
              {items.filter((a) => !a.archived).length === 0 && <tr><td colSpan={6} className={cx("px-4 py-10 text-center text-slate-500")}>등록된 부속물품이 없어요.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {items && items.some((a) => a.archived) && (
        <p className={cx(ui.hint)}>보관한 물품: {items.filter((a) => a.archived).map((a, i) => <span key={a.id}>{i > 0 && ' · '}<Link href={`/products/accessories/${a.id}`} className={cx("hover:underline")}>{a.name}</Link></span>)}</p>
      )}
    </section>
  );
}
