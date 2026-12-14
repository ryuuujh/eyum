"use client";

// 팀원 공유 자료(일정·메모)를 지울 때의 확인 문구와 확인 창.
// 2026-12-10 PM 기준: 저장한 결과는 혜윰 팀원 모두가 보고 고치고 지울 수 있으므로, 지울 때 "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제할까요?"를 띄운다.
// 팀 DB 연결 설정이 없는 개발 PC(team_mode = false)는 이 브라우저에만 저장되므로 그에 맞는 문구를 쓴다.
import styles from "../../app/home.module.css";
import { HomeDialog } from "./home_dialog";
import { team_mode } from "./home_store";

export const delete_shared_text = team_mode ? "삭제하면 모든 팀원의 목록에서 사라집니다. 삭제할까요?" : "삭제하면 이 브라우저의 목록에서 사라집니다. 삭제할까요?";

/** 메모처럼 줄이 좁아 문구를 줄 안에 둘 수 없는 곳의 삭제 확인 창 */
export function DeleteConfirmDialog({ title, busy = false, on_cancel, on_confirm }: { title: string; busy?: boolean; on_cancel: () => void; on_confirm: () => void }) {
  return (
    <HomeDialog
      title={title}
      on_close={on_cancel}
      compact
      footer={
        <>
          <button type="button" className={styles.button_secondary} onClick={on_cancel}>
            취소
          </button>
          <button type="button" className={styles.button_danger} onClick={on_confirm} disabled={busy}>
            {busy ? "삭제 중…" : "삭제"}
          </button>
        </>
      }
    >
      <p className={styles.confirm_text}>{delete_shared_text}</p>
    </HomeDialog>
  );
}
