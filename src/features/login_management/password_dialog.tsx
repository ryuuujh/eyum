"use client";

// 비밀번호 바꾸기 팝업 (12/11 캔버스 '계정 메뉴: 비밀번호 바꾸기' 시안).
// 화면에서 먼저 길이 · 두 칸 일치 · 지금 비밀번호와 다른지 확인하고(password_rules.ts), 본인 확인과 저장은 account_session.tsx change_password가 한다.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PasswordChangeError, useAccount, type PasswordChangeFailure } from "./account_session";
import { password_input_error, password_min_length, same_password_text } from "./password_rules";
import styles from "./sidebar_account.module.css";

const failure_text: Record<PasswordChangeFailure, string> = {
  wrong_password: "지금 비밀번호가 맞지 않음",
  same_password: same_password_text,
  weak_password: "더 복잡한 비밀번호 필요",
  failed: "변경 실패. 잠시 후 다시 시도",
};

export function PasswordDialog({ email, on_close }: { email: string; on_close: () => void }) {
  const { change_password } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const first_field = useRef<HTMLInputElement>(null);
  const [submitting, set_submitting] = useState(false);
  const [message, set_message] = useState("");
  const [done, set_done] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // showModal은 첫 단추(닫기)에 초점을 두므로, 바로 입력할 수 있게 첫 칸으로 옮긴다.
    first_field.current?.focus();
  }, []);

  async function submit_password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const fields = new FormData(event.currentTarget);
    const current_password = String(fields.get("current_password") ?? "");
    const new_password = String(fields.get("new_password") ?? "");
    const input_error = password_input_error(current_password, new_password, String(fields.get("repeated_password") ?? ""));
    if (input_error) { set_message(input_error); return; }
    set_message("");
    set_submitting(true);
    try {
      await change_password(current_password, new_password);
      set_done(true);
    } catch (error) {
      set_message(failure_text[error instanceof PasswordChangeError ? error.reason : "failed"]);
    } finally {
      set_submitting(false);
    }
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="password_dialog_title"
      onClose={on_close} onCancel={(event) => { if (submitting) event.preventDefault(); }}>
      <div className={styles.dialog_head}>
        <h2 id="password_dialog_title">비밀번호 바꾸기</h2>
        <button type="button" className={styles.dialog_close} aria-label="닫기" disabled={submitting} onClick={on_close}>×</button>
      </div>
      {done ? (
        <div className={styles.dialog_form}>
          <p className={styles.dialog_done} role="status">비밀번호 변경 완료</p>
          <div className={styles.dialog_actions}>
            <button type="button" className={styles.button} autoFocus onClick={on_close}>확인</button>
          </div>
        </div>
      ) : (
        <form className={styles.dialog_form} onSubmit={submit_password} method="post" aria-busy={submitting} noValidate>
          {/* 비밀번호 관리 프로그램이 어느 계정의 비밀번호인지 알 수 있게 이메일을 함께 둔다 (화면에는 안 보임) */}
          <input className={styles.hidden_field} type="email" name="username" autoComplete="username" value={email} readOnly />
          <label className={styles.field}>
            지금 비밀번호
            <input ref={first_field} type="password" name="current_password" autoComplete="current-password" required readOnly={submitting} />
          </label>
          <label className={styles.field}>
            새 비밀번호
            <input type="password" name="new_password" autoComplete="new-password" required minLength={password_min_length}
              readOnly={submitting} aria-describedby="new_password_hint" />
            <span id="new_password_hint" className={styles.field_hint}>{password_min_length}자 이상</span>
          </label>
          <label className={styles.field}>
            새 비밀번호 다시
            <input type="password" name="repeated_password" autoComplete="new-password" required readOnly={submitting} placeholder="한 번 더 입력" />
          </label>
          {message && <p className={styles.dialog_error} role="alert">{message}</p>}
          <div className={styles.dialog_actions}>
            <button type="button" className={styles.button_soft} disabled={submitting} onClick={on_close}>취소</button>
            <button type="submit" className={styles.button} disabled={submitting}>{submitting ? "바꾸는 중…" : "바꾸기"}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
