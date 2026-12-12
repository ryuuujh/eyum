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
        // 12/11 채채 '구려요' → 화면 규격의 목록 상자 모양: 모서리 14, 항목 36 높이 · 모서리 8, 고른 항목은 연초록 + 체크, 테두리 상자 없음
        <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 20, width: 320, maxWidth: 'calc(100vw - 2rem)', background: '#fff', borderRadius: 14, boxShadow: '0 8px 28px rgba(28,33,31,.14), 0 0 0 1px #e6e8e6', padding: 8, fontSize: 14, color: '#1c211f', textAlign: 'left' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px 4px' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#5d6461' }}>넣을 항목</span>
            <button type="button" onClick={() => setSel(all ? [] : parts.map((p) => p.key))} style={{ background: 'none', border: 0, padding: 0, fontSize: 12, fontWeight: 600, color: 'var(--color_primary)', cursor: 'pointer' }}>
              {all ? '모두 해제' : '모두 선택'}
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            {parts.map((p) => {
              const on = sel.includes(p.key);
              return (
                <button key={p.key} type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => toggle(p.key)}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, height: 36, padding: '0 10px', borderRadius: 8, border: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit', fontSize: 14,
                    background: on ? '#e6efe7' : 'transparent', color: on ? '#1c211f' : '#8a908d' }}>
                  <span aria-hidden style={{ width: 14, flex: 'none', color: 'var(--color_primary)', fontWeight: 700 }}>{on ? '✓' : ''}</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.label}</span>
                  {p.count != null && <span style={{ fontSize: 12, color: '#8a908d' }}>{p.count}칸</span>}
                </button>
              );
            })}
          </div>

          <div style={{ height: 1, background: '#eef0ee', margin: '8px 4px' }} />
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '6px 8px', borderRadius: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={external} onChange={(e) => setExternal(e.target.checked)} style={{ marginTop: 3, accentColor: 'var(--color_primary)' }} />
            <span>
              <span style={{ display: 'block', fontWeight: 600 }}>외부 공유용</span>
              <span style={{ display: 'block', marginTop: 2, fontSize: 12, color: '#5d6461', lineHeight: 1.5 }}>단가와 라벨에 없는 위탁 제조사 이름을 뺌. 바이어 · 인증기관에 보낼 때.</span>
            </span>
          </label>

          <div style={{ padding: '8px 4px 4px' }}>
            {sel.length === 0 ? (
              <div className={kit_button_class('primary')} aria-disabled style={{ width: '100%', opacity: 0.45, cursor: 'not-allowed' }}>항목을 하나 이상 선택</div>
            ) : (
              <a download href={href} onClick={() => setOpen(false)} className={kit_button_class('primary')} style={{ width: '100%' }}>
                {all ? '엑셀 내려받기' : `${sel.length}개 항목만 엑셀 내려받기`}
              </a>
            )}
            <p style={{ margin: '8px 4px 0', fontSize: 12, color: '#8a908d' }}>사내 보관용 정리본. 값만 담고 확인 상태 · 메모는 뺌.</p>
          </div>
        </div>
      )}
    </div>
  );
}
