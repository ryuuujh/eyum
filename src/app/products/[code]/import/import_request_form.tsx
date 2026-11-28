'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { apply_imported, preview_request_file } from '@/features/products/save';
import { ForbiddenNotice, ReadFlow } from '@/features/products/components/read_flow';
import type { Change } from '@/features/products/import_request';
import { cx } from '@/components/ui';

const ANSWER_LABEL: Record<string, string> = {
  asking_supplier: '제조사에 확인 중', undecided: '아직 정하지 않음', not_applicable: '해당 없음', unknown: '모름', confirm: '지금 값이 맞음',
};

export function ImportRequest({ code, initialMode = 'request' }: { code: string; initialMode?: 'request' | 'text' }) {
  const [mode, setMode] = useState<'request' | 'text'>(initialMode);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const router = useRouter();

  const on_file = (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    start(async () => {
      const r = await preview_request_file(code, fd);
      setChanges(r.changes); setWarnings(r.warnings); setPicked(r.changes.map((c) => c.key)); setErrors([]);
    });
  };
  const switch_mode = (m: 'request' | 'text') => { setMode(m); setChanges(null); setWarnings([]); };
  const apply = () => start(async () => {
    const r = await apply_imported(code, (changes ?? []).filter((c) => picked.includes(c.key)), 'company');
    if (!r.ok) { setErrors(r.errors); return; }
    router.push(`/products/${code}`); router.refresh();
  });

  return (
    <div className={cx("mt-4")}>
      <div className={cx("flex gap-6 border-b border-slate-200 text-sm")}>
        {([['request', '채운 요청 목록'], ['text', '메일 · 자료 글 (AI가 읽기)']] as const).map(([k, l]) => (
          <button key={k} onClick={() => switch_mode(k)}
            className={cx(`-mb-px border-b-2 pb-2.5 font-semibold ${mode === k ? 'border-primary text-primary' : 'border-transparent text-slate-500'}`)}>{l}</button>
        ))}
      </div>

      {mode === 'request' ? (
        <label className={cx("mt-5 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-white px-6 py-8 text-center hover:border-primary")}>
          <span className={cx("font-semibold")}>{pending && !changes ? '읽는 중…' : '요청 목록 엑셀 고르기'}</span>
          <span className={cx("mt-1 text-xs text-slate-500")}>.xlsx · 화면에서 내려받은 파일 그대로 (노란 칸만 채우면 돼요)</span>
          <input type="file" accept=".xlsx" className={cx("hidden")} onChange={(e) => on_file(e.target.files?.[0])} />
        </label>
      ) : (
        <div className={cx("mt-5 space-y-3 rounded-lg bg-white p-5 ring-1 ring-slate-200")}>
          <ForbiddenNotice />
          <ReadFlow target={{ code }} applyLabel={(n) => `${n}개 적용`} onPicked={async (picked_changes) => {
            const r = await apply_imported(code, picked_changes, 'ai');
            if (!r.ok) { setErrors(r.errors); return; }
            router.push(`/products/${code}`); router.refresh();
          }} />
          {errors.length > 0 && <ul className={cx("rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-700")}>{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}

      {warnings.length > 0 && <ul className={cx("mt-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800")}>{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

      {mode === 'request' && changes && (
        <section className={cx("mt-6")}>
          <h2 className={cx("mb-3 text-base font-bold")}>저장 전 확인할 내용 <span className={cx("text-sm font-normal text-slate-500")}>{changes.length}개</span></h2>
          {changes.length === 0 ? (
            <p className={cx("rounded-lg bg-white px-4 py-6 text-center text-sm text-slate-500 ring-1 ring-slate-200")}>채워진 칸이 없어요.</p>
          ) : (
            <div className={cx("overflow-x-auto rounded-lg border border-slate-200 bg-white")}>
              <table className={cx("w-full text-sm")}>
                <thead className={cx("bg-slate-50 text-left text-slate-500")}>
                  <tr>
                    <th className={cx("w-10 px-4 py-2.5")}><input type="checkbox" checked={picked.length === changes.length} onChange={(e) => setPicked(e.target.checked ? changes.map((c) => c.key) : [])} /></th>
                    {['구성품', '항목', '지금 값', '새 값'].map((h) => <th key={h} className={cx("px-4 py-2.5 font-medium")}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {changes.map((c) => (
                    <tr key={c.key} className={cx("border-t border-slate-100 align-top")}>
                      <td className={cx("px-4 py-3")}><input type="checkbox" checked={picked.includes(c.key)} onChange={() => setPicked((x) => (x.includes(c.key) ? x.filter((k) => k !== c.key) : [...x, c.key]))} /></td>
                      <td className={cx("whitespace-nowrap px-4 py-3 text-slate-600")}>{c.scope}</td>
                      <td className={cx("whitespace-nowrap px-4 py-3 font-semibold")}>{c.label}</td>
                      <td className={cx("px-4 py-3 text-slate-500")}>{c.current ?? '—'}</td>
                      <td className={cx("whitespace-pre-line px-4 py-3")}>
                        {c.value ?? <span className={cx("text-slate-600")}>{ANSWER_LABEL[c.answer]}</span>}
                        {c.restored && <span className={cx("mt-1 block text-xs text-slate-500")}>가렸던 값을 되돌렸어요</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {errors.length > 0 && <ul className={cx("mt-4 rounded-md bg-rose-50 px-4 py-3 text-sm text-rose-700")}>{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {changes.length > 0 && (
            <div className={cx("mt-4 flex items-center justify-end gap-3")}>
              <span className={cx("text-xs text-slate-500")}>적용한 값은 ‘확인됨’이 돼요.</span>
              <button disabled={pending || picked.length === 0} onClick={apply} className={cx("rounded-md bg-primary px-5 py-2 text-sm font-semibold text-white disabled:opacity-50")}>
                {pending ? '적용 중…' : `${picked.length}개 적용`}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
