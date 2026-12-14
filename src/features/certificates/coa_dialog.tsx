"use client";

// CoA 전용 팝업 (브라우저 기본 dialog). Esc·바깥 누름으로 닫고, 닫으면 원래 누른 버튼으로 초점을 돌려준다.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./coa.module.css";

/** fixed_height: 내용이 줄어도 창 높이를 고정한다 (보관함처럼 필터로 목록 길이가 바뀌는 창) */
export function CoaDialog({ title, on_close, children, footer, wide = false, fixed_height = false }: { title: string; on_close: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean; fixed_height?: boolean }) {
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
    // 처음 초점: data-autofocus 칸이 있으면 그 칸 (글자 칸이면 전체 선택). 없으면 브라우저 기본(첫 버튼)
    const first = dialog.querySelector<HTMLElement>("[data-autofocus]");
    if (first) {
      first.focus();
      if (first instanceof HTMLInputElement) first.select();
    }
    const on_cancel = (event: Event) => {
      // 파일 고르기 창에서 [취소]를 누르면 파일 칸(input)도 'cancel'을 보내고, 그 신호가 이 창까지 올라온다.
      // 창 자신에게 온 취소(Esc)만 창을 닫고, 안쪽 칸에서 올라온 취소는 무시한다.
      if (event.target !== dialog) return;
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
      className={`${styles.dialog} ${wide ? styles.dialog_wide : ""} ${fixed_height ? styles.dialog_fixed : ""}`}
      aria-labelledby={heading_id}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close_ref.current();
      }}
    >
      <div className={styles.dialog_head}>
        <h2 id={heading_id}>{title}</h2>
        <button type="button" className={styles.close} onClick={() => close_ref.current()} aria-label="닫기">
          {/* 글자 ×는 글꼴 기준선 때문에 원 가운데서 어긋나므로 선으로 그린다 */}
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M1 1 11 11M11 1 1 11" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div className={styles.dialog_body}>{children}</div>
      {footer && <div className={styles.dialog_foot}>{footer}</div>}
    </dialog>
  );
}

/** note: 아래쪽 ⓘ 안내 한 줄 (예: 검수 완료의 뜻) */
type Ask = { title: string; message: ReactNode; confirm: string; danger?: boolean; check?: string; checks?: string[]; note?: ReactNode };

/**
 * 확인 창을 띄우고 결과를 기다린다: const ok = await ask({...}).
 * check를 주면 체크해야 확인 버튼이 켜진다 (예: 원본 대조 확인).
 */
export function useAsk() {
  const [state, set_state] = useState<(Ask & { resolve: (ok: boolean) => void }) | null>(null);
  // 확인 항목이 여러 개면 모두 체크해야 확인 버튼이 켜진다
  const [checked, set_checked] = useState<boolean[]>([]);
  const items = state ? [...(state.check ? [state.check] : []), ...(state.checks ?? [])] : [];
  const all_checked = items.every((_, index) => checked[index]);

  const ask = (options: Ask) =>
    new Promise<boolean>((resolve) => {
      set_checked([]);
      set_state({ ...options, resolve });
    });

  const finish = (ok: boolean) => {
    state?.resolve(ok);
    set_state(null);
  };

  const node = state ? (
    <CoaDialog
      title={state.title}
      on_close={() => finish(false)}
      footer={
        <>
          <button type="button" className={styles.button} onClick={() => finish(false)}>취소</button>
          <button type="button" className={state.danger ? styles.button_danger : styles.button_primary} disabled={!all_checked} onClick={() => finish(true)}>
            {state.confirm}
          </button>
        </>
      }
    >
      <div className={styles.ask_message}>{state.message}</div>
      {/* 확인 항목: 체크해야 확인 버튼이 켜진다 */}
      {items.map((label, index) => (
        <label key={label} className={styles.ask_check} data-checked={checked[index] || undefined}>
          <input
            type="checkbox"
            checked={Boolean(checked[index])}
            onChange={(event) => {
              const value = event.target.checked;
              set_checked((current) => {
                const next = [...current];
                next[index] = value;
                return next;
              });
            }}
          />
          <span>{label}</span>
        </label>
      ))}
      {state.note && (
        <p className={styles.ask_note}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11v5M12 7.5v.5" />
          </svg>
          <span>{state.note}</span>
        </p>
      )}
    </CoaDialog>
  ) : null;

  return { ask, node };
}
