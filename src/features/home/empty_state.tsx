// HOME 카드·창의 빈 화면·불러오는 중·오류 안내를 한 가지 모양으로 (2026-12-10 담당자 요청).
// 제목 한 줄(짧게, 명사로 끝남) + 설명 한 줄(선택) + 버튼 하나(선택). 색은 쓰지 않는다: 오류도 같은 회색 글자, 대신 [다시 시도]를 둔다.
// 입력 창의 저장 오류처럼 바로 고쳐야 하는 알림은 여기 말고 alert_error를 쓴다.
import type { ReactNode } from "react";
import styles from "../../app/home.module.css";

export function EmptyState({
  title,
  sub,
  action,
  alert,
}: {
  title: string;
  sub?: ReactNode;
  /** 버튼 하나 (예: 다시 시도) */
  action?: { label: string; on_click: () => void };
  /** 오류 안내면 true: 화면 낭독기가 바로 읽는다 */
  alert?: boolean;
}) {
  return (
    <div className={styles.state_box} role={alert ? "alert" : "status"}>
      <p className={styles.state_title}>{title}</p>
      {sub && <p className={styles.state_sub}>{sub}</p>}
      {action && (
        <button type="button" className={styles.state_action} onClick={action.on_click}>{action.label}</button>
      )}
    </div>
  );
}
