"use client";

// HOME 팝업. 브라우저 기본 <dialog>를 써서 Esc 닫기, 바깥 클릭 닫기, 닫은 뒤 원래 버튼으로 초점 복귀를 처리한다.
import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "../../app/home.module.css";

export function HomeDialog({
  title,
  on_close,
  children,
  footer,
  wide = false,
}: {
  title: string;
  on_close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close_ref = useRef(on_close);
  const heading_id = useId();

  useEffect(() => {
    close_ref.current = on_close;
  }, [on_close]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    const on_cancel = (event: Event) => {
      event.preventDefault();
      close_ref.current();
    };
    dialog.addEventListener("cancel", on_cancel);
    return () => {
      dialog.removeEventListener("cancel", on_cancel);
      if (dialog.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`${styles.dialog} ${wide ? styles.dialog_wide : ""}`}
      aria-labelledby={heading_id}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close_ref.current();
      }}
    >
      <div className={styles.dialog_head}>
        <h2 id={heading_id}>{title}</h2>
        <button type="button" className={styles.icon_button} onClick={() => close_ref.current()} aria-label="닫기">
          ×
        </button>
      </div>
      <div className={styles.dialog_body}>{children}</div>
      {footer && <div className={styles.dialog_foot}>{footer}</div>}
    </dialog>
  );
}
