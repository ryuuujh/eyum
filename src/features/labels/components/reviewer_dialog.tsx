'use client';
// 2026-12-11(최유진, 담당자 요청 "확인 담당자는 저장할 때 확인 담당자 창이 뜨게 해"): [저장]을 누르면 확인 담당자 이름을 받는 창(모달 dialog)을 띄운다.
// 예전에는 저장 버튼 아래에 입력 줄이 펼쳐졌다. 저장 조건·저장 동작(save_work('final'))은 그대로이고 입력 위치만 창으로 바꿨다.
// Esc·[취소]로 닫으면 저장하지 않는다. 저장은 확인 담당자 기록일 뿐 법적 승인이 아니다.
import { useEffect, useRef } from 'react';
import styles from '../../../app/labels/labels.module.css';

export function ReviewerDialog({ value, on_change, on_submit, on_close }: { value: string; on_change: (v: string) => void; on_submit: () => void; on_close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return <dialog ref={ref} className={styles.reviewer_dialog} aria-labelledby="label_reviewer_title" onClose={on_close}>
    <form onSubmit={e => { e.preventDefault(); if (value.trim()) on_submit(); }}>
      <h2 id="label_reviewer_title">확인 담당자</h2>
      <label>이름<input className={styles.reviewer_input} autoFocus value={value} placeholder="이름" onChange={e => on_change(e.target.value)} /></label>
      <div className={styles.dialog_actions}>
        <button type="button" className={styles.btn_small} onClick={() => ref.current?.close()}>취소</button>
        <button type="submit" className={styles.btn_fill} disabled={!value.trim()}>저장</button>
      </div>
    </form>
  </dialog>;
}
