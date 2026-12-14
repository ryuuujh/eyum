import { hs6_state_label, type Hs6Reading } from "./hs6";
import styles from "./regulations.module.css";

// 규제 탭 2단계에서 검증한 HS 6자리 표시. 제품 관리에 등록된 값과 확인 상태를 그대로 보여준다.
export function Hs6Status({ hs6 }: { hs6: Hs6Reading }) {
  const wait = hs6.wait_label ? ` (${hs6.wait_label})` : "";
  return <div className={styles.hs_record}>
    <small>제품 관리 · HS 6자리</small>
    {hs6.kind === "not_registered" ? <p>HS 6자리가 등록되지 않았습니다</p> : <>
      <strong className={styles.hs_value}>{hs6.value}</strong>
      <p>{hs6.confirmed ? "확인된 코드" : "아직 확인된 코드가 아닙니다"}</p>
    </>}
    <span className={hs6.code ? styles.badge_confirmed : styles.badge_pending}>{hs6_state_label(hs6)}{wait}</span>
  </div>;
}
