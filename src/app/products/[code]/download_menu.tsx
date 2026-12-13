'use client';
// 제품 상세 내려받기 메뉴 (Claude): 파일 종류 → 넣을 항목 선택 → 외부 공유용 → 내려받기
import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { Caret, kit_button_class } from '@/components/ui/kit';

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
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className={kit_button_class('secondary')}>내려받기<Caret /></button>
      {open && (
        // 12/13 채채 '이상해' → 다른 메뉴와 같은 흰 상자(모서리 14) 안에 제목 · 체크 칸 목록 · 작은 알약 단추. 초록 바탕 줄은 뺌
        <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 20, width: 300, maxWidth: 'calc(100vw - 2rem)', background: '#fff', borderRadius: 14, boxShadow: '0 12px 32px rgba(28,33,31,.16)', padding: '16px 18px', fontSize: 13, color: '#1c211f', textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <strong style={{ fontSize: 14, fontWeight: 800 }}>엑셀에 넣을 항목</strong>
            <button type="button" onClick={() => setSel(all ? [] : parts.map((p) => p.key))} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 12, fontWeight: 600, color: '#5d6461', cursor: 'pointer' }}>
              {all ? '모두 해제' : '모두 선택'}
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 12px' }}>
            {parts.map((p) => (
              <label key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, cursor: 'pointer' }}>
                <input type="checkbox" checked={sel.includes(p.key)} onChange={() => toggle(p.key)} style={{ width: 15, height: 15, margin: 0, flex: 'none', accentColor: 'var(--color_primary)' }} />
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.label}</span>
                {p.count != null && <span style={{ fontSize: 12, color: '#8a908d' }}>{p.count}칸</span>}
              </label>
            ))}
          </div>
          <div style={{ height: 1, background: '#eceeed', margin: '12px 0' }} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} title="단가와 라벨에 없는 위탁 제조사 이름을 뺌. 바이어 · 인증기관에 보낼 때">
            <input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} style={{ width: 15, height: 15, margin: 0, flex: 'none', accentColor: 'var(--color_primary)' }} />
            <span style={{ fontWeight: 600 }}>외부 공유용</span>
            <span style={{ fontSize: 12, color: '#5d6461' }}>단가 · 위탁 제조사 제외</span>
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
            {sel.length === 0 ? (
              <span className={kit_button_class('primary', 'sm')} aria-disabled style={{ opacity: 0.45, cursor: 'not-allowed' }}>항목 선택 필요</span>
            ) : (
              <a download href={href} onClick={() => setOpen(false)} className={kit_button_class('primary', 'sm')}>
                {all ? '내려받기' : `${sel.length}개 항목 내려받기`}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
