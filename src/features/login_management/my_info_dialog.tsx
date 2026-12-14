"use client";

// 내 정보 팝업 (12/14 채채: 계정 메뉴에 '내 정보' 추가). 읽기 전용: 이름·직급·소속은 관리자가 계정 정보에 넣는 값이라 여기서 바꾸지 않는다.
import { useEffect, useRef } from "react";
import styles from "./sidebar_account.module.css";

type MyInfo = { name: string; position: string; team: string; email: string };

export function MyInfoDialog({ profile, on_close }: { profile: MyInfo; on_close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const rows: Array<[string, string]> = [
    ["이름", profile.name],
    ["직급", profile.position],
    ["소속", profile.team],
    ["이메일", profile.email],
  ];

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="my_info_dialog_title" onClose={on_close}>
      <div className={styles.dialog_head}>
        <h2 id="my_info_dialog_title">내 정보</h2>
        <button type="button" className={styles.dialog_close} aria-label="닫기" onClick={on_close}>×</button>
      </div>
      <dl className={styles.info_list}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.info_row}>
            <dt>{label}</dt>
            <dd data-empty={value ? undefined : ""}>{value || "미등록"}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.field_hint}>이름·직급·소속 변경은 관리자에게 요청</p>
      <div className={styles.dialog_actions}>
        <button type="button" className={styles.button} onClick={on_close}>확인</button>
      </div>
    </dialog>
  );
}
