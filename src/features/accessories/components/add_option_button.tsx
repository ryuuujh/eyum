'use client';
// [+ 옵션] → 가운데 팝업 (Claude, 11/28 캔버스 F). 처음 나눌 때는 지금 옵션 이름도 받는다.
import { useState, useTransition } from 'react';
import { cx, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { add_option } from '../actions';
import { MATERIALS, PURPOSES } from '../hs_reasons';

export function AddOptionButton({ id, name, first }: { id: string; name: string; first: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ defaultName: '', optionName: '', material: '', purpose: '' });
  const [pending, start] = useTransition();
  const pill = (k: 'material' | 'purpose', x: string) => (
    <button key={x} type="button" onClick={() => setV({ ...v, [k]: v[k] === x ? '' : x })}
      className={cx(`rounded-full border px-3 py-1 text-sm ${v[k] === x ? 'border-primary bg-primary_tint font-semibold text-primary' : 'border-slate-300 bg-white text-slate-700 hover:border-primary'}`)}>{x}</button>
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cx("whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-primary hover:text-primary")}>+ 옵션</button>
      {open && (
        <Modal title={`${name}에 옵션 추가`} onClose={() => !pending && setOpen(false)}>
          <p className={cx("mb-4 text-sm text-slate-600")}>재질 · 크기처럼 HS가 달라질 수 있는 차이를 옵션으로 나눠요. 옵션마다 HS를 따로 정해요.</p>
          <div className={cx("space-y-3")}>
            {first && (
              <label className={cx("block")}><span className={cx(`block ${ui.label}`)}>지금 옵션 이름</span>
                <input className={cx(ui.input)} value={v.defaultName} placeholder="예: 폴리 (이미 등록한 것)" onChange={(e) => setV({ ...v, defaultName: e.target.value })} /></label>
            )}
            <label className={cx("block")}><span className={cx(`block ${ui.label}`)}>새 옵션 이름</span>
              <input className={cx(ui.input)} value={v.optionName} placeholder="예: 면" onChange={(e) => setV({ ...v, optionName: e.target.value })} /></label>
            <div><div className={cx(ui.label)}>재질 <span className={cx("font-normal text-slate-400")}>(선택)</span></div><div className={cx("flex flex-wrap gap-2")}>{MATERIALS.map((x) => pill('material', x))}</div></div>
            <div><div className={cx(ui.label)}>용도 <span className={cx("font-normal text-slate-400")}>(선택)</span></div><div className={cx("flex flex-wrap gap-2")}>{PURPOSES.map((x) => pill('purpose', x))}</div></div>
          </div>
          <div className={cx("mt-5 flex justify-end gap-2")}>
            <button type="button" className={cx(ui.btnSecondary)} disabled={pending} onClick={() => setOpen(false)}>취소</button>
            <button type="button" className={cx(ui.btnPrimary)} disabled={pending || !v.optionName.trim() || (first && !v.defaultName.trim())}
              onClick={() => start(() => add_option(id, v))}>{pending ? '추가하는 중…' : '추가하고 HS 찾기'}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
