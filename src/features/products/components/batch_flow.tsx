'use client';
// 여러 파일 올리기 (Claude, 12/1): 파일마다 가린 결과를 한 줄씩 목록으로 보여 준다.
// 코드가 흔적을 찾은 파일은 자동으로 펼쳐 지우게 하고, 문제 없는 파일도 눌러서 가린 글 전체를 볼 수 있다. (파일 하나 · 메일 · 메모는 read_flow.tsx)
import { useEffect, useRef, useState, useTransition } from 'react';
import { cx, ui } from '@/components/ui';
import { prepare_material, read_material } from '@/features/products/save';
import type { Change } from '@/features/products/change';
import type { ProductForm } from '@/features/products/form';

type Target = { code: string } | { form: ProductForm };
type Item = {
  name: string; original: string; clean: string; masks: Record<string, string>; removed: string[]; manual: string[]; warnings: string[];
  open: boolean; state: 'prep' | 'ready' | 'failed'; result?: { changes: Change[]; warnings: string[] }; picked: string[];
};
const ANSWER_LABEL: Record<string, string> = {
  asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', not_applicable: '해당 없음', unknown: '모름', confirm: '지금 값이 맞음',
};

export function BatchFlow({ target, files, applyLabel, onPicked, onFinish, onBack }: {
  target: Target; files: File[]; applyLabel: (n: number) => string;
  onPicked: (changes: Change[], source: string) => Promise<void> | void; onFinish: () => void; onBack: () => void;
}) {
  const [items, setItems] = useState<Item[]>(() => files.map((f) => ({ name: f.name, original: '', clean: '', masks: {}, removed: [], manual: [], warnings: [], open: false, state: 'prep', picked: [] })));
  const [phase, setPhase] = useState<'review' | 'results'>('review');
  const [notice, setNotice] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const areas = useRef<Record<number, HTMLTextAreaElement | null>>({});
  const patch = (i: number, p: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));

  // 파일을 하나씩 코드로 가린다 (AI는 아직 안 부름)
  useEffect(() => {
    let stop = false;
    (async () => {
      for (let i = 0; i < files.length; i++) {
        const fd = new FormData(); fd.append('text', ''); fd.append('file', files[i]);
        const r = await prepare_material(fd);
        if (stop) return;
        patch(i, { original: r.original, clean: r.clean, masks: r.masks, removed: r.removed, warnings: r.warnings, state: r.clean ? 'ready' : 'failed', open: !r.clean || r.warnings.length > 0 });
      }
    })();
    return () => { stop = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const mask_selection = (i: number) => {
    const el = areas.current[i]; const it = items[i]; if (!el || !it) return;
    const v = el.value; const [a, b] = [el.selectionStart, el.selectionEnd];
    const text = v.slice(a, b).trim();
    if (!text) { patch(i, { warnings: ['오른쪽 글에서 가릴 부분을 끌어서 먼저 골라 주세요.'] }); return; }
    const token = `[직접 가림${it.manual.length + 1}]`;
    patch(i, { clean: v.slice(0, a) + v.slice(a, b).replace(text, token) + v.slice(b), masks: { ...it.masks, [token]: text }, manual: [...it.manual, token], warnings: [], result: undefined });
  };
  const unmask = (i: number, token: string) => {
    const it = items[i]; if (!it) return;
    const m = { ...it.masks }; const original = m[token] ?? ''; delete m[token];
    patch(i, { clean: it.clean.replace(token, original), masks: m, manual: it.manual.filter((t) => t !== token), result: undefined });
  };

  const sendable = items.filter((it) => it.state === 'ready' && it.clean.trim());
  const send = () => start(async () => {
    const seen = new Set<string>();
    const next: Item[] = [];
    for (const it of items) {
      if (it.state !== 'ready' || !it.clean.trim()) { next.push(it); continue; }
      const r = await read_material(target, it.clean, it.masks);
      // 같은 칸이 앞 파일에도 있으면 처음부터 체크하지 않는다 (나중 파일이 앞 값을 덮어쓰지 않게)
      const picked = r.changes.filter((c) => !seen.has(c.key)).map((c) => c.key);
      r.changes.forEach((c) => seen.add(c.key));
      next.push({ ...it, result: { changes: r.changes, warnings: r.warnings }, picked });
    }
    setItems(next);
    const ok = next.some((it) => it.result && !(it.result.changes.length === 0 && it.result.warnings.length > 0));
    if (!ok) { setNotice([...new Set(next.flatMap((it) => it.result?.warnings ?? []))]); return; }   // AI를 못 불렀으면(키 없음 · 차단) 안내만 보여 준다
    setNotice([]); setPhase('results');
  });

  if (phase === 'results') {
    const shown = items.filter((it) => it.result);
    const total = items.reduce((n, it) => n + it.picked.length, 0);
    const key_files = new Map<string, number>();
    shown.forEach((it) => it.result!.changes.forEach((c) => key_files.set(c.key, (key_files.get(c.key) ?? 0) + 1)));
    const dup = [...key_files.values()].some((n) => n > 1);
    return (
      <div>
        <h3 className={cx("mb-2 text-sm font-bold")}>읽은 값 <span className={cx("font-normal text-slate-500")}>파일 {shown.length}개 · 넣을 것만 체크</span></h3>
        {dup && <p className={cx("mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>같은 칸이 여러 파일에 있어요. 앞 파일 값만 미리 체크해 뒀어요. 다른 파일 값을 쓰려면 그 줄을 체크하세요. 둘 다 체크하면 아래 파일의 값이 나중에 들어가요.</p>}
        <div className={cx("space-y-4")}>
          {shown.map((it) => {
            const i = items.indexOf(it); const cs = it.result!.changes;
            return (
              <div key={it.name + i}>
                <div className={cx("mb-1 text-sm font-semibold")}>{it.name} <span className={cx("font-normal text-slate-500")}>· 읽은 값 {cs.length}개</span></div>
                {cs.length === 0 ? (
                  <p className={cx("rounded-lg bg-white px-4 py-4 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>{it.result!.warnings[0] ?? '이 파일에서 읽은 값이 없어요.'}</p>
                ) : (
                  <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
                    <table className={cx("w-full min-w-[560px] text-sm")}>
                      <thead className={cx("bg-slate-50 text-left text-slate-500")}>
                        <tr>
                          <th className={cx("w-10 px-3 py-2")}><input type="checkbox" aria-label={`${it.name} 모두 선택`} checked={it.picked.length === cs.length} onChange={(e) => patch(i, { picked: e.target.checked ? cs.map((c) => c.key) : [] })} /></th>
                          {['구성품', '항목', '지금 값', '새 값', '자료 속 근거'].map((h) => <th key={h} className={cx("px-3 py-2 font-medium")}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {cs.map((c) => (
                          <tr key={c.key} className={cx("border-t border-slate-100 align-top")}>
                            <td className={cx("px-3 py-2")}><input type="checkbox" checked={it.picked.includes(c.key)} onChange={() => patch(i, { picked: it.picked.includes(c.key) ? it.picked.filter((k) => k !== c.key) : [...it.picked, c.key] })} /></td>
                            <td className={cx("whitespace-nowrap px-3 py-2 text-slate-600")}>{c.scope}</td>
                            <td className={cx("whitespace-nowrap px-3 py-2 font-semibold")}>{c.label}</td>
                            <td className={cx("px-3 py-2 text-slate-500")}>{c.current ?? '—'}</td>
                            <td className={cx("whitespace-pre-line px-3 py-2")}>{c.value ?? <span className={cx("text-slate-600")}>{ANSWER_LABEL[c.answer]}</span>}
                              {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가렸던 값을 되돌렸어요</span>}</td>
                            <td className={cx("px-3 py-2 text-xs text-slate-500")}>{c.evidence}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className={cx("mt-4 flex items-center justify-between gap-3")}>
          <button onClick={() => setPhase('review')} className={cx("text-sm text-slate-500 hover:underline")}>← 가린 글로 돌아가기</button>
          <div className={cx("flex items-center gap-3")}>
            <span className={cx("text-xs text-slate-500")}>AI가 읽은 값은 &lsquo;확인 필요&rsquo;로 저장돼요.</span>
            <button disabled={pending || total === 0} className={cx(ui.btnPrimary)}
              onClick={() => start(async () => {
                for (const it of items) { if (it.result && it.picked.length) await onPicked(it.result.changes.filter((c) => it.picked.includes(c.key)), it.name); }
                onFinish();
              })}>{applyLabel(total)}</button>
          </div>
        </div>
      </div>
    );
  }

  const preparing = items.some((it) => it.state === 'prep');
  const flagged = items.filter((it) => it.warnings.length > 0 && it.state === 'ready').length;
  return (
    <div>
      <p className={cx("text-sm text-slate-600")}>파일마다 주소 · 연락처 · 단가를 가린 결과예요. 코드가 못 가린 것 같은 내용이 있는 파일은 펼쳐 두었어요. 문제가 없어 보여도 <b>파일 이름을 눌러 가린 글을 확인</b>할 수 있어요. 구성품 제조원 · 단가 같은 내부 값은 AI에 보내지 않아요.</p>
      <ul className={cx("mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white")}>
        {items.map((it, i) => (
          <li key={it.name + i} className={cx("px-3 py-2")}>
            <button type="button" disabled={it.state === 'prep'} onClick={() => patch(i, { open: !it.open })} className={cx("flex w-full items-center justify-between gap-3 text-left")}>
              <span className={cx("min-w-0 flex-1 truncate text-sm font-semibold")}>{it.name}</span>
              <span className={cx("flex-none text-xs")}>
                {it.state === 'prep' ? <span className={cx("text-slate-500")}>가리는 중…</span>
                  : it.state === 'failed' ? <span className={cx("text-rose-700")}>읽을 수 없어요</span>
                  : it.warnings.length > 0 ? <span className={cx("text-amber-700")}>남은 흔적 확인 필요</span>
                  : <span className={cx("text-emerald-700")}>자동으로 가린 것 {it.removed.length + it.manual.length}개 · 남은 흔적 없음</span>}
                <span className={cx("ml-2 text-slate-400")}>{it.open ? '접기 ▲' : '펼치기 ▼'}</span>
              </span>
            </button>
            {it.state === 'ready' && !it.open && it.removed.length > 0 && <div className={cx("mt-0.5 text-xs text-slate-500")}>{it.removed.join(' · ')}</div>}
            {it.open && it.state === 'failed' && <ul className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{it.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {it.open && it.state === 'ready' && (
              <div className={cx("mt-2")}>
                <div className={cx("grid gap-3 lg:grid-cols-2")}>
                  <div>
                    <div className={cx("mb-1 text-xs font-semibold text-slate-500")}>원래 글 <span className={cx("font-normal")}>(이 화면에만 보여요)</span></div>
                    <pre className={cx("h-48 overflow-y-auto whitespace-pre-line rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200")}>{it.original}</pre>
                  </div>
                  <div>
                    <div className={cx("mb-1 flex items-center justify-between text-xs font-semibold text-slate-500")}>
                      <span>AI로 보낼 글 <span className={cx("font-normal")}>(고칠 수 있어요)</span></span>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => mask_selection(i)} className={cx(ui.btnSmallSecondary)}>선택한 글 가리기</button>
                    </div>
                    <textarea ref={(el) => { areas.current[i] = el; }} value={it.clean} onChange={(e) => patch(i, { clean: e.target.value, result: undefined })}
                      className={cx("h-48 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs leading-relaxed outline-none focus:border-primary")} />
                  </div>
                </div>
                <p className={cx("mt-1 text-xs text-slate-500")}>자동으로 가린 것 {it.removed.length}개: {it.removed.length ? it.removed.join(' · ') : '없음'}{it.manual.length > 0 && ` · 직접 가린 것 ${it.manual.length}곳`}</p>
                {it.manual.length > 0 && (
                  <div className={cx("mt-1 flex flex-wrap gap-2")}>
                    {it.manual.map((t) => (
                      <span key={t} className={cx("inline-flex items-center gap-1 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs text-orange-800")}>
                        {t} = {(it.masks[t] ?? '').slice(0, 20)}{(it.masks[t] ?? '').length > 20 ? '…' : ''}
                        <button type="button" onClick={() => unmask(i, t)} aria-label={`${t} 되돌리기`} className={cx("ml-1 font-bold")}>×</button>
                      </span>
                    ))}
                  </div>
                )}
                {it.warnings.length > 0 && <ul className={cx("mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800")}>{it.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {notice.length > 0 && <ul className={cx("mt-3 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{notice.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className={cx("mt-4 flex items-center justify-between gap-3")}>
        <button onClick={onBack} className={cx("text-sm text-slate-500 hover:underline")}>← 다른 자료 고르기</button>
        <div className={cx("flex items-center gap-3")}>
          {flagged > 0 && <span className={cx("text-xs text-amber-700")}>흔적이 남은 파일 {flagged}개를 확인해 주세요</span>}
          <button disabled={pending || preparing || sendable.length === 0} onClick={send} className={cx(ui.btnPrimary)}>
            {pending ? 'AI가 읽는 중…' : preparing ? '가리는 중…' : `모두 확인했어요, AI로 보내기 (${sendable.length}개 파일)`}
          </button>
        </div>
      </div>
    </div>
  );
}
