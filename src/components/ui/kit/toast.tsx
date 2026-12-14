'use client';
// [공용] 저장 알림 (12/11 UI 통일). 화면 오른쪽 아래. 성공은 3초 뒤 사라짐, 실패는 ×를 누를 때까지 남음.
import { useEffect, type ReactNode } from 'react';
import s from './kit.module.css';

export function Toast({ kind = 'done', children, action, on_close }: {
  kind?: 'done' | 'error'; children: ReactNode; action?: { label: string; on_click: () => void }; on_close: () => void;
}) {
  useEffect(() => {
    if (kind !== 'done') return;
    const t = window.setTimeout(on_close, 3000);
    return () => window.clearTimeout(t);
  }, [kind, on_close]);
  return (
    <div role="status" className={[s.toast, kind === 'error' ? s.toast_error : ''].join(' ')}>
      <span>{children}</span>
      {action && <button type="button" className={s.toast_action} onClick={action.on_click}>{action.label}</button>}
      {kind === 'error' && <button type="button" className={s.toast_action} aria-label="닫기" onClick={on_close}>×</button>}
    </div>
  );
}
