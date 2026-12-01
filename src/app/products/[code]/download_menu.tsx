'use client';
// 제품 상세 내려받기 메뉴 (Claude): 파일 종류 → 넣을 항목 선택 → 외부 공유용 → 내려받기
import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';

export type Part = { key: string; label: string; count?: number };

export function DownloadMenu({ code, summaryParts }: { code: string; summaryParts: Part[] }) {
  const [open, setOpen] = useState(false);
  const [external, setExternal] = useState(false);
  const [sel, setSel] = useState<string[]>(summaryParts.map((p) => p.key));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const parts = summaryParts;
  const all = sel.length === parts.length;
  const toggle = (k: string) => setSel((x) => (x.includes(k) ? x.filter((y) => y !== k) : parts.map((p) => p.key).filter((y) => y === k || x.includes(y))));
  const href = `/products/${code}/download?${all ? '' : `parts=${sel.join(',')}`}${external ? `${all ? '' : '&'}external=1` : ''}`;

  return (
    <div ref={ref} className={cx("relative")}>
      <button onClick={() => setOpen((x) => !x)} className={cx("rounded-md border border-slate-300 bg-white px-3 py-2 text-sm")}>내려받기 ▾</button>
      {open && (
        <div className={cx("absolute right-0 z-10 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-lg")}>
          <p className={cx("text-xs text-slate-500")}>사내에서 제품 정보를 관리 · 보관하는 정리본이에요. 지금까지 모은 값만 정리되고 확인 상태 · 메모는 들어가지 않아요.</p>

          <div className={cx("mt-3 border-t border-slate-100 pt-3")}>
            <div className={cx("mb-2 flex items-center justify-between")}>
              <span className={cx("font-medium")}>넣을 항목</span>
              <button className={cx("text-xs text-primary")} onClick={() => setSel(all ? [] : parts.map((p) => p.key))}>
                {all ? '모두 해제' : '모두 선택'}
              </button>
            </div>
            {/* 11/29 채채: 체크 목록이 투박해서 → 칩(누르면 켜고 끔) */}
              <div className={cx("grid grid-cols-2 gap-1.5")}>
                {parts.map((p) => {
                  const on = sel.includes(p.key);
                  return (
                    <label key={p.key} className={cx(`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${on ? 'border-primary bg-primary_tint text-primary' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`)}>
                      <input type="checkbox" className={cx("hidden")} checked={on} onChange={() => toggle(p.key)} />
                      <span className={cx(`flex h-4 w-4 flex-none items-center justify-center rounded text-[10px] font-bold ${on ? 'bg-primary text-white' : 'border border-slate-300'}`)}>{on ? '✓' : ''}</span>
                      <span className={cx("min-w-0 flex-1 truncate")}>{p.label}</span>
                      {p.count != null && <span className={cx("text-xs opacity-70")}>{p.count}칸</span>}
                    </label>
                  );
                })}
              </div>
          </div>

          <label className={cx("mt-4 flex cursor-pointer gap-2 border-t border-slate-100 pt-3")}>
            <input type="checkbox" className={cx("mt-0.5")} checked={external} onChange={(e) => setExternal(e.target.checked)} />
            <span>
              <span className={cx("font-medium")}>외부 공유용으로 내려받기</span>
              <span className={cx("mt-0.5 block text-xs text-slate-500")}>단가와 라벨에 나오지 않는 위탁 제조사 이름을 빼고 내려받아요. 바이어 · 인증기관 등 회사 밖으로 보낼 때 켜 주세요.</span>
            </span>
          </label>

          {sel.length === 0 ? (
            <div className={cx("mt-4 rounded-md bg-slate-100 py-2.5 text-center text-sm text-slate-400")}>항목을 하나 이상 골라 주세요</div>
          ) : (
            <a download href={href} onClick={() => setOpen(false)}
              className={cx("mt-4 block rounded-md bg-primary py-2.5 text-center text-sm font-semibold text-white")}>
              {all ? '내려받기' : `${sel.length}개 항목만 내려받기`}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
