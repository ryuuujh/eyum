'use client';
// [+ 옵션] → 가운데 팝업 (Claude, 11/28 캔버스 F, 12/1 채채 "지금 옵션 / 새 옵션 헷갈림" → 두 칸으로 나눠 보여 줌).
// 처음 나눌 때는 이미 등록한 것(지금 옵션)에도 이름을 붙여야 목록에서 두 줄이 구분된다.
import { useState, useTransition } from 'react';
import { cx, ui } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { add_option } from '../actions';
import { MATERIALS, PURPOSES } from '../hs_reasons';

type Current = { material: string; purpose: string; hs: string | null };

export function AddOptionButton({ id, name, first, current }: { id: string; name: string; first: boolean; current?: Current }) {
  const [open, setOpen] = useState(false);
  const blank = { defaultName: '', optionName: '', material: '', purpose: '' };
  const [v, setV] = useState(blank);
  const [pending, start] = useTransition();
  const show = () => { setV({ ...blank, defaultName: current?.material ?? '' }); setOpen(true); };
  // 재질을 고르면 새 옵션 이름이 비어 있을 때 그 재질로 채워 준다 (이름은 고칠 수 있음)
  const pick = (k: 'material' | 'purpose', x: string) => {
    const val = v[k] === x ? '' : x;
    const auto = k === 'material' && (!v.optionName || v.optionName === v.material) ? val : v.optionName;
    setV({ ...v, [k]: val, optionName: auto });
  };
  const pill = (k: 'material' | 'purpose', x: string) => (
    <button key={x} type="button" onClick={() => pick(k, x)}
      className={cx(`rounded-full border px-3 py-1 text-sm ${v[k] === x ? 'border-primary bg-primary_tint font-semibold text-primary' : 'border-slate-300 bg-white text-slate-700 hover:border-primary'}`)}>{x}</button>
  );
  const about = current ? [current.material && `재질 ${current.material}`, current.purpose && `용도 ${current.purpose}`, `HS ${current.hs ?? '아직 없음'}`].filter(Boolean).join(' · ') : '';
  const box = "rounded-lg border border-slate-200 p-4";
  return (
    <>
      <button type="button" onClick={show} className={cx("whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-primary hover:text-primary")}>+ 옵션</button>
      {open && (
        <Modal title={`${name}에 옵션 추가`} onClose={() => !pending && setOpen(false)}>
          <p className={cx("mb-4 text-sm text-slate-600")}>재질 · 크기가 달라 HS가 달라질 수 있으면 옵션으로 나눠요. 옵션마다 HS를 따로 정해요.</p>
          <div className={cx("space-y-3")}>
            {first && (
              <div className={cx(`${box} bg-slate-50`)}>
                <div className={cx("text-sm font-bold text-slate-800")}>① 이미 등록한 {name}</div>
                {about && <div className={cx("mt-0.5 text-xs text-slate-500")}>{about}</div>}
                <label className={cx("mt-3 block")}><span className={cx(`block ${ui.label}`)}>목록에서 부를 이름</span>
                  <input className={cx(ui.input)} value={v.defaultName} placeholder="예: 종이" onChange={(e) => setV({ ...v, defaultName: e.target.value })} /></label>
                <p className={cx("mt-1 text-xs text-slate-500")}>옵션이 둘이 되면 목록에 &quot;└ {v.defaultName || '이 이름'}&quot;처럼 따로 보여요. HS는 그대로예요.</p>
              </div>
            )}
            <div className={cx(box)}>
              <div className={cx("text-sm font-bold text-slate-800")}>{first ? '② ' : ''}새로 추가할 옵션</div>
              <div className={cx("mt-3")}><div className={cx(ui.label)}>재질 <span className={cx("font-normal text-slate-400")}>(선택)</span></div><div className={cx("flex flex-wrap gap-2")}>{MATERIALS.map((x) => pill('material', x))}</div></div>
              <label className={cx("mt-3 block")}><span className={cx(`block ${ui.label}`)}>목록에서 부를 이름</span>
                <input className={cx(ui.input)} value={v.optionName} placeholder="예: 플라스틱 (재질을 고르면 자동으로 채워져요)" onChange={(e) => setV({ ...v, optionName: e.target.value })} /></label>
              <div className={cx("mt-3")}><div className={cx(ui.label)}>용도 <span className={cx("font-normal text-slate-400")}>(선택)</span></div><div className={cx("flex flex-wrap gap-2")}>{PURPOSES.map((x) => pill('purpose', x))}</div></div>
            </div>
          </div>
          <div className={cx("mt-5 flex justify-end gap-2")}>
            <button type="button" className={cx(ui.btnSecondary)} disabled={pending} onClick={() => setOpen(false)}>취소</button>
            <button type="button" className={cx(ui.btnPrimary)} disabled={pending || !v.optionName.trim() || (first && !v.defaultName.trim())}
              onClick={() => start(() => add_option(id, v))}>{pending ? '추가하는 중…' : '추가하고 새 옵션 HS 찾기'}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
