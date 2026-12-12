'use client';
// [공용] 목록 상자가 열리는 버튼: 내려받기 ▾ · 다른 양식 ▾ · ⋯ 더보기 (12/11 UI 통일)
// 목록 상자 모서리 14, 항목 36 모서리 8. 위험한 항목(삭제)은 맨 아래, 구분선 뒤, 빨간 글자.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
  const [pos, set_pos] = useState<CSSProperties>({});
  const wrap = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // 표 안(가로 스크롤 상자)에서도 잘리지 않게 목록 상자는 body에 띄우고 버튼 바로 아래에 붙인다
  const place = useCallback(() => {
    const r = wrap.current?.getBoundingClientRect();
    if (r) set_pos(align === 'left' ? { position: 'fixed', top: r.bottom + 6, left: r.left } : { position: 'fixed', top: r.bottom + 6, right: window.innerWidth - r.right });
  }, [align]);
  useEffect(() => {
    if (!open) return;
    const on_down = (e: MouseEvent) => { const t = e.target as Node; if (!wrap.current?.contains(t) && !box.current?.contains(t)) set_open(false); };
    const on_key = (e: KeyboardEvent) => { if (e.key === 'Escape') set_open(false); };
    // 스크롤 · 창 크기가 바뀌면 버튼 자리로 따라간다
    const on_scroll = () => place();
    document.addEventListener('mousedown', on_down);
    document.addEventListener('keydown', on_key);
    window.addEventListener('scroll', on_scroll, true);
    window.addEventListener('resize', on_scroll);
    return () => {
      document.removeEventListener('mousedown', on_down); document.removeEventListener('keydown', on_key);
      window.removeEventListener('scroll', on_scroll, true); window.removeEventListener('resize', on_scroll);
    };
  }, [open, place]);
  const toggle = () => { place(); set_open((v) => !v); };
  return (
    <span className={s.menu_wrap} ref={wrap}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={more ? '더보기' : undefined}
        className={kit_button_class(more ? 'text' : kind, more ? 'sm' : size, more ? s.icon_btn : undefined)}
        onClick={toggle}>
        {more ? '⋯' : <>{label}<Caret /></>}
      </button>
      {open && createPortal(
        <div role="menu" ref={box} className={s.menu} style={pos}>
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
        </div>, document.body,
      )}
    </span>
  );
}
