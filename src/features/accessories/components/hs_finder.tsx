'use client';
// 부속물품 HS 찾기 (Claude, 11/28 캔버스 E-1 ~ E-3)
// E-1 이름만 → 후보(이유 두 줄 · 근거 카드) / E-2 못 찾으면 재질 · 용도 고르기 / E-3 그래도 없으면 AI에게 보낼 내용
// 새 부속물품이면 고른 후보로 등록(또는 HS 보류로 등록), 이미 있는 옵션이면 그 옵션에 확정(또는 보류).
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cx, ui } from '@/components/ui';
import { format_hs_code } from '@/features/products/hs_format';
import { ask_ai_hs, choose_option_hs, preview_accessory_hs, register_accessory, type Pick } from '../actions';
import { evidence_links, MATERIALS, PURPOSES, reasons_of, type HsHit, type HsQuery } from '../hs_reasons';

type Target = { id: string; optionId: string; name: string; material: string; purpose: string };
type Step = 'name' | 'results' | 'attr' | 'ai';
const BY_KEY = 'eyum_hs_confirmed_by';

function Pills({ label, items, value, onChange }: { label: string; items: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className={cx("mt-3")}>
      <div className={cx(ui.label)}>{label}</div>
      <div className={cx("flex flex-wrap gap-2")}>
        {items.map((v) => (
          <button key={v} type="button" onClick={() => onChange(value === v ? '' : v)}
            className={cx(`rounded-full border px-3 py-1 text-sm ${value === v ? 'border-primary bg-primary_tint font-semibold text-primary' : 'border-slate-300 bg-white text-slate-700 hover:border-primary'}`)}>{v}</button>
        ))}
      </div>
    </div>
  );
}

export function HsFinder({ target }: { target?: Target }) {
  const router = useRouter();
  const [name, setName] = useState(target?.name ?? '');
  const [material, setMaterial] = useState(target?.material ?? '');
  const [purpose, setPurpose] = useState(target?.purpose ?? '');
  const [step, setStep] = useState<Step>('name');
  const [hits, setHits] = useState<HsHit[]>([]);
  const [by_attr, setByAttr] = useState(false);
  const [sel, setSel] = useState(0);
  const [by, setBy] = useState('');
  const [ai, setAi] = useState({ shape: '', description: '' });
  const [message, setMessage] = useState('');
  const [pending, start] = useTransition();

  const q = (attrs: boolean): HsQuery => ({ name, ...(attrs ? { material, purpose } : {}) });
  const search = (attrs: boolean) => start(async () => {
    setMessage('');
    try {
      const r = await preview_accessory_hs(q(attrs));
      setHits(r); setSel(0); setByAttr(attrs);
      setStep(r.length ? 'results' : attrs ? 'ai' : 'attr');
    } catch { setMessage('후보를 찾지 못했어요. 공식 HS 코드표가 들어 있는지 확인해 주세요.'); }
  });
  // 처음 [HS 찾기]로 들어온 옵션은 바로 찾는다
  useEffect(() => { if (target) search(!!(target.material || target.purpose)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = (pick: Pick) => start(async () => {
    setMessage('');
    if (pick) { try { localStorage.setItem(BY_KEY, pick.by); } catch { /* 무시 */ } }
    try {
      const qq = q(by_attr || step === 'ai');
      if (target) await choose_option_hs(target.id, target.optionId, qq, pick);
      else await register_accessory(qq, pick);
      router.push('/products#accessories'); router.refresh();
    } catch { setMessage('저장하지 못했어요. 다시 찾은 뒤 골라 주세요.'); }
  });

  const cur = hits[sel];
  const why = cur ? reasons_of(cur, q(by_attr), by_attr) : null;
  const hold_label = target ? 'HS 보류' : 'HS 보류하고 등록';

  return (
    <div className={cx("mt-4")}>
      {/* 물품 이름 (새 등록일 때만 고칠 수 있음) */}
      <div className={cx(ui.card)}>
        <div className={cx("flex flex-wrap items-end gap-3")}>
          <label className={cx("block min-w-0 flex-1")}>
            <span className={cx(`block ${ui.label}`)}>물품 이름</span>
            <input className={cx(ui.input)} value={name} disabled={!!target} placeholder="예: 제품 카탈로그 · 에코백 · 키링"
              onChange={(e) => { setName(e.target.value); setStep('name'); }} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) search(false); }} />
          </label>
          {!target && <button className={cx(ui.btnPrimary)} disabled={pending || !name.trim()} onClick={() => search(false)}>{pending && step === 'name' ? '찾는 중…' : 'HS 찾기'}</button>}
        </div>
        {!target && step === 'name' && <p className={cx(ui.hint)}>이름만 넣으면 공식 코드표에서 HS 후보를 찾아요. 영문 이름 · 설명은 등록한 뒤 상세에서 넣어도 돼요.</p>}
      </div>

      {step === 'attr' && (
        <div className={cx(`mt-4 ${ui.card}`)}>
          <h2 className={cx("text-base font-bold")}>코드표에서 &ldquo;{name}&rdquo;을(를) 못 찾았어요</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>코드표에는 다른 말로 적혀 있을 수 있어요. 재질 · 용도를 고르면 그걸로 다시 찾아볼게요.</p>
          <Pills label="재질" items={MATERIALS} value={material} onChange={setMaterial} />
          <Pills label="용도" items={PURPOSES} value={purpose} onChange={setPurpose} />
          <div className={cx("mt-4 flex justify-end gap-2")}>
            <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
            <button className={cx(ui.btnPrimary)} disabled={pending || (!material && !purpose)} onClick={() => search(true)}>{pending ? '찾는 중…' : '다시 찾기'}</button>
          </div>
        </div>
      )}

      {step === 'ai' && (
        <div className={cx(`mt-4 ${ui.card}`)}>
          <h2 className={cx("text-base font-bold")}>재질 · 용도로도 맞는 후보가 없어요</h2>
          <p className={cx("mt-1 text-sm text-slate-600")}>코드표 낱말로는 찾기 어려운 물품이에요. 아래 내용을 AI에게 보내 후보를 받을 수 있어요. 보내기 전에 고쳐도 돼요.</p>
          <div className={cx("mt-4 grid gap-x-6 gap-y-3 lg:grid-cols-2")}>
            {([['물품 이름', name, setName], ['재질', material, setMaterial], ['용도', purpose, setPurpose]] as const).map(([l, v, set]) => (
              <label key={l} className={cx("block")}><span className={cx(`block ${ui.label}`)}>{l}</span><input className={cx(ui.input)} value={v} onChange={(e) => set(e.target.value)} /></label>
            ))}
            <label className={cx("block")}><span className={cx(`block ${ui.label}`)}>모양 · 크기 <span className={cx("font-normal text-slate-400")}>(선택)</span></span>
              <input className={cx(ui.input)} value={ai.shape} placeholder="예: 지름 4cm 원형 · 고리 달림" onChange={(e) => setAi({ ...ai, shape: e.target.value })} /></label>
            <label className={cx("block lg:col-span-2")}><span className={cx(`block ${ui.label}`)}>더 알릴 것 <span className={cx("font-normal text-slate-400")}>(선택)</span></span>
              <textarea rows={2} className={cx(ui.input)} value={ai.description} placeholder="예: 제품 로고 인쇄, 판매하지 않고 무료로 나눠 줌" onChange={(e) => setAi({ ...ai, description: e.target.value })} /></label>
          </div>
          <p className={cx(ui.hint)}>단가 · 공급처 · 주소는 적어도 보내지 않고 막아요.</p>
          <div className={cx("mt-4 flex justify-end gap-2")}>
            <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
            <button className={cx(ui.btnPrimary)} disabled={pending || !name.trim()}
              onClick={() => start(async () => { const r = await ask_ai_hs({ item_name: name, material, purpose, shape: ai.shape, description: ai.description }); setMessage(r.message); })}>AI 후보 받기</button>
          </div>
        </div>
      )}

      {step === 'results' && cur && why && (
        <div className={cx("mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]")}>
          <div className={cx(ui.card)}>
            <h2 className={cx("text-base font-bold")}>HS 후보 {hits.length}개 <span className={cx("ml-1 text-sm font-normal text-slate-500")}>{by_attr ? `재질 · 용도(${[material, purpose].filter(Boolean).join(' · ')})로 찾았어요` : '이름으로 찾았어요'}</span></h2>
            {hits.find((h) => h.ask)?.ask && (
              <p className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800")}>
                엔진이 확신하지 못했어요. 더 알면 정확해지는 것: <b>{hits.find((h) => h.ask)?.ask}</b>. 아래 후보를 근거와 함께 확인해 주세요.
              </p>
            )}
            <ul className={cx("mt-3 space-y-2")}>
              {hits.slice(0, 8).map((h, i) => {
                const r = reasons_of(h, q(by_attr), by_attr);
                return (
                  <li key={`${h.hs6}-${h.hsk10}`}>
                    <label className={cx(`flex cursor-pointer gap-3 rounded-md border px-4 py-3 ${i === sel ? 'border-primary bg-primary_tint' : 'border-slate-200 hover:border-slate-300'}`)}>
                      <input type="radio" name="hs" checked={i === sel} onChange={() => setSel(i)} className={cx("mt-1")} />
                      <span className={cx("min-w-0 flex-1")}>
                        <span className={cx("flex flex-wrap items-center gap-2")}>
                          <b className={cx("font-mono")}>{format_hs_code(h.hsk10 ?? h.hs6)}</b><span>{h.label}</span>
                          <span className={cx("rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700")}>{r.chip}</span>
                        </span>
                        <ul className={cx("mt-1 list-disc pl-5 text-xs leading-relaxed text-slate-600")}>{r.lines.map((l) => <li key={l}>{l}</li>)}</ul>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <button type="button" className={cx("mt-3 text-sm text-slate-500 hover:underline")} onClick={() => setStep(by_attr ? 'ai' : 'attr')}>맞는 후보가 없어요 →</button>
            <div className={cx("mt-4 flex flex-wrap items-end justify-end gap-2 border-t border-slate-100 pt-4")}>
              <label className={cx("mr-auto block")}>
                <span className={cx(`block ${ui.label}`)}>확인한 사람</span>
                <input className={cx(`${ui.input} max-w-xs`)} value={by} placeholder="이름" onChange={(e) => setBy(e.target.value)}
                  onFocus={() => { if (!by) { try { setBy(localStorage.getItem(BY_KEY) ?? ''); } catch { /* 저장소를 못 쓰면 비워 둔다 */ } } }} />
              </label>
              <button className={cx(ui.btnSecondary)} disabled={pending} onClick={() => finish(null)}>{hold_label}</button>
              <button className={cx(ui.btnPrimary)} disabled={pending || !by.trim()}
                onClick={() => finish({ hs6: cur.hs6, hsk10: cur.hsk10, by, why: [why.chip, ...why.lines].join(' / ') })}>
                {pending ? '저장 중…' : target ? '이 HS로 확정' : '이 HS로 등록'}
              </button>
            </div>
          </div>
          <aside>
            <div className={cx("mb-2 text-sm font-semibold text-slate-700")}>근거 확인 <span className={cx("font-normal text-slate-400")}>(누르면 새 창)</span></div>
            {cur.cases.length > 0 && (
              <div className={cx("mb-2 rounded-md bg-white px-4 py-3 text-sm ring-1 ring-slate-200")}>
                <b className={cx("block")}>우리가 확정한 사례</b>
                <span className={cx("text-slate-600")}>{cur.cases.slice(0, 5).join(', ')}</span>
              </div>
            )}
            {evidence_links(cur.hs6, cur.hsk10).map((l) => (
              <a key={l.title} href={l.url} target="_blank" rel="noreferrer"
                className={cx("mb-2 block rounded-md bg-white px-4 py-3 text-sm ring-1 ring-slate-200 hover:ring-primary")}>
                <b className={cx("block")}>{l.title} ↗</b><span className={cx("text-slate-600")}>{l.body}</span>
              </a>
            ))}
            <p className={cx("text-xs text-slate-500")}>누르면 {format_hs_code(cur.hsk10 ?? cur.hs6)} 결과가 새 창에서 바로 열려요.</p>
          </aside>
        </div>
      )}

      {message && <p className={cx("mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{message}</p>}
    </div>
  );
}
