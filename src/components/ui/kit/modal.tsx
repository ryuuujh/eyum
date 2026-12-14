'use client';
// [공용] 팝업 · 확인창 (12/11 UI 통일). 작은 팝업 440 / 큰 팝업 720, 모서리 24, 버튼은 오른쪽 아래 [취소][실행].
// 기존 ../modal.tsx는 그대로 두고, 탭을 규격에 맞출 때 이쪽으로 옮긴다.
import { useEffect, type ReactNode } from 'react';
import { Button } from './button';
import s from './kit.module.css';

export function KitModal({ title, on_close, children, footer, size = 'sm' }: {
  title: string; on_close: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'lg';
}) {
  useEffect(() => {
    const on_key = (e: KeyboardEvent) => { if (e.key === 'Escape') on_close(); };
    window.addEventListener('keydown', on_key);
    // 팝업이 떠 있는 동안 터치패드 밀기로 뒤 화면이 이동·스크롤되지 않게 (12/9)
    const root = document.documentElement, body = document.body;
    const before = [root.style.overscrollBehavior, body.style.overscrollBehavior];
    root.style.overscrollBehavior = 'none'; body.style.overscrollBehavior = 'none';
    return () => {
      window.removeEventListener('keydown', on_key);
      root.style.overscrollBehavior = before[0]; body.style.overscrollBehavior = before[1];
    };
  }, [on_close]);
  return (
    <div className={s.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) on_close(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={[s.modal, size === 'lg' ? s.modal_lg : ''].join(' ')}>
        <div className={s.modal_head}>
          <h2 className={s.modal_title}>{title}</h2>
          <button type="button" className={s.close} aria-label="닫기" onClick={on_close}>×</button>
        </div>
        <div className={s.modal_body}>{children}</div>
        {footer && <div className={s.modal_foot}>{footer}</div>}
      </div>
    </div>
  );
}

/** 확인창. danger면 실행 버튼이 삭제 빨강(#a3382c). 제목은 무엇을 하는지(예: 제품 삭제) */
export function ConfirmDialog({ title, children, confirm_label, on_confirm, on_close, danger, busy }: {
  title: string; children: ReactNode; confirm_label: string; on_confirm: () => void; on_close: () => void; danger?: boolean; busy?: boolean;
}) {
  return (
    <KitModal title={title} on_close={on_close} footer={<>
      <Button onClick={on_close} disabled={busy}>취소</Button>
      <Button kind={danger ? 'danger' : 'primary'} onClick={on_confirm} disabled={busy}>{confirm_label}</Button>
    </>}>
      {children}
    </KitModal>
  );
}
