'use client';
// 재질 · 용도처럼 목록에서 고르거나 직접 적는 입력칸. 브라우저 기본 목록 대신 입력칸 바로 아래에 같은 글꼴로 펼친다.
import { useState } from 'react';
import { cx, ui } from '@/components/ui';

export function ComboInput({ name, options, defaultValue, placeholder }: { name: string; options: string[]; defaultValue?: string; placeholder?: string }) {
  const [value, set_value] = useState(defaultValue ?? '');
  const [open, set_open] = useState(false);
  const typed = value.trim();
  const shown = typed && !options.includes(typed) ? options.filter((o) => o.includes(typed)) : options;
  return (
    <div style={{ position: 'relative' }}>
      <input name={name} value={value} autoComplete="off" placeholder={placeholder} className={cx(ui.input)}
        onChange={(e) => { set_value(e.target.value); set_open(true); }}
        onFocus={() => set_open(true)} onBlur={() => set_open(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') set_open(false); }} />
      {open && shown.length > 0 && (
        <ul role="listbox" style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 30, margin: 0, padding: 4, listStyle: 'none',
          background: '#fff', border: '1px solid #d5dae3', borderRadius: 10, boxShadow: '0 6px 18px rgba(20,30,60,.12)', maxHeight: 220, overflowY: 'auto', fontSize: 14 }}>
          {shown.map((o) => (
            <li key={o} role="option" aria-selected={o === value}
              onMouseDown={(e) => { e.preventDefault(); set_value(o); set_open(false); }}
              style={{ padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: o === value ? '#eef3f0' : undefined }}>{o}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
