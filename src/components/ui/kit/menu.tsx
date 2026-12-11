'use client';
// [공용] 목록 상자가 열리는 버튼: 내려받기 ▾ · 다른 양식 ▾ · ⋯ 더보기 (12/11 UI 통일)
// 목록 상자 모서리 14, 항목 36 모서리 8. 위험한 항목(삭제)은 맨 아래, 구분선 뒤, 빨간 글자.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Caret, kit_button_class, type ButtonKind } from './button';
import s from './kit.module.css';

export type MenuItem =
  | { label: ReactNode; desc?: ReactNode; icon?: ReactNode; on_select: () => void; danger?: boolean; checked?: boolean; disabled?: boolean }
  | 'separator';

export function MenuButton({ label, items, kind = 'secondary', size = 'md', align = 'right', footer, more }: {
  label?: ReactNode; items: MenuItem[]; kind?: ButtonKind; size?: 'md' | 'sm'; align?: 'left' | 'right';
  /** 목록 아래 옵션 줄 (예: 외부 공유용 체크) */
  footer?: ReactNode;
  /** true면 ⋯ 버튼 (label 없이) */
  more?: boolean;
}) {
  const [open, set_open] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const on_down = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) set_open(false); };
    const on_key = (e: KeyboardEvent) => { if (e.key === 'Escape') set_open(false); };
    document.addEventListener('mousedown', on_down);
    document.addEventListener('keydown', on_key);
    return () => { document.removeEventListener('mousedown', on_down); document.removeEventListener('keydown', on_key); };
  }, [open]);
  return (
    <span className={s.menu_wrap} ref={wrap}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={more ? '더보기' : undefined}
        className={kit_button_class(more ? 'text' : kind, more ? 'sm' : size, more ? s.icon_btn : undefined)}
        onClick={() => set_open((v) => !v)}>
        {more ? '⋯' : <>{label}<Caret /></>}
      </button>
      {open && (
        <div role="menu" className={[s.menu, align === 'left' ? s.menu_left : ''].join(' ')}>
          {items.map((it, i) => it === 'separator'
            ? <div key={i} className={s.menu_sep} role="separator" />
            : (
              <button key={i} type="button" role={it.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={it.checked}
                disabled={it.disabled} className={[s.menu_item, it.danger ? s.menu_item_danger : ''].join(' ')}
                onClick={() => { set_open(false); it.on_select(); }}>
                {it.icon}
                <span>{it.label}{it.desc && <span className={s.menu_desc}>{it.desc}</span>}</span>
                {it.checked && <span className={s.menu_check} aria-hidden="true">✓</span>}
              </button>
            ))}
          {footer && <><div className={s.menu_sep} /><div style={{ padding: '6px 10px', fontSize: 13 }}>{footer}</div></>}
        </div>
      )}
    </span>
  );
}
