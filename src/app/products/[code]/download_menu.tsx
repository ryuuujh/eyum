'use client';
// 제품 상세 내려받기 메뉴 (Claude): 파일 종류 → 넣을 항목 선택 → 외부 공유용 → 내려받기
import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';

export type Part = { key: string; label: string; count?: number };
type Kind = 'summary' | 'request';

export function DownloadMenu({ code, summaryParts, requestParts }: { code: string; summaryParts: Part[]; requestParts: Part[] }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('summary');
  const [external, setExternal] = useState(false);
  const [picked, setPicked] = useState<Record<Kind, string[]>>({ summary: summaryParts.map((p) => p.key), request: requestParts.map((p) => p.key) });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const parts = kind === 'summary' ? summaryParts : requestParts;
  const sel = picked[kind];
  const all = sel.length === parts.length;
  const toggle = (k: string) => setPicked((x) => ({ ...x, [kind]: x[kind].includes(k) ? x[kind].filter((y) => y !== k) : parts.map((p) => p.key).filter((y) => y === k || x[kind].includes(y)) }));
  const href = `/products/${code}/download?type=${kind}${all ? '' : `&parts=${sel.join(',')}`}${external ? '&external=1' : ''}`;

  // 11/29 채채: 어떤 용도인지 먼저 보이게 (쓰임 · 설명)
  const KINDS: [Kind, string, string, string][] = [
    ['summary', '제품 정보 정리본', '회사 보관 · 바이어 · 인증기관에 보내기', '지금까지 모은 값만 깔끔하게 정리돼요. 확인 상태 · 메모는 들어가지 않아요.'],
    ['request', '자료 요청 목록', '제조사 · 담당자에게 빈 자료 받기', '비어 있거나 확인이 필요한 칸만 모아요. 노란 칸을 채워 돌려받으면 아래 링크로 다시 올려요.'],
  ];

  return (
    <div ref={ref} className={cx("relative")}>
      <button onClick={() => setOpen((x) => !x)} className={cx("rounded-md border border-slate-300 bg-white px-3 py-2 text-sm")}>내려받기 ▾</button>
      {open && (
        <div className={cx("absolute right-0 z-10 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-4 text-sm shadow-lg")}>
          <div className={cx("space-y-1")}>
            {KINDS.map(([k, label, use, desc]) => (
              <label key={k} className={cx(`flex cursor-pointer gap-2.5 rounded-md px-3 py-2.5 ${kind === k ? 'bg-primary_tint ring-1 ring-primary' : 'hover:bg-slate-50'}`)}>
                <input type="radio" name="kind" className={cx("mt-1")} checked={kind === k} onChange={() => setKind(k)} />
                <span><span className={cx("font-semibold")}>{label}</span><span className={cx("mt-0.5 block text-xs font-medium text-primary")}>쓰임: {use}</span><span className={cx("mt-0.5 block text-xs text-slate-500")}>{desc}</span></span>
              </label>
            ))}
          </div>

          <div className={cx("mt-4 border-t border-slate-100 pt-3")}>
            <div className={cx("mb-2 flex items-center justify-between")}>
              <span className={cx("font-medium")}>넣을 항목</span>
              <button className={cx("text-xs text-primary")} onClick={() => setPicked((x) => ({ ...x, [kind]: all ? [] : parts.map((p) => p.key) }))}>
                {all ? '모두 해제' : '모두 선택'}
              </button>
            </div>
            {parts.length === 0 ? (
              <p className={cx("text-xs text-slate-500")}>요청할 칸이 없어요.</p>
            ) : (
              // 11/29 채채: 체크 목록이 투박해서 → 칩(누르면 켜고 끔). 이름이 긴 요청 목록 묶음은 한 줄에 하나
              <div className={cx(`grid gap-1.5 ${kind === 'summary' ? 'grid-cols-2' : ''}`)}>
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
            )}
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
          <a href={`/products/${code}/import`} className={cx("mt-3 block border-t border-slate-100 pt-3 text-center text-xs text-primary hover:underline")}>
            제조사가 채워 돌려준 요청 목록 올리기 →
          </a>
        </div>
      )}
    </div>
  );
}
