import { hs6_state_label, type Hs6Reading } from "./hs6";
import styles from "./regulations.module.css";

// 규제 탭 2단계에서 검증한 HS 6자리 표시. 제품 관리에 등록된 값과 확인 상태를 그대로 보여준다.
export function Hs6Status({ hs6 }: { hs6: Hs6Reading }) {
  const wait = hs6.wait_label ? ` (${hs6.wait_label})` : "";
  return <div className={styles.message}>
    <h3>HS 6자리 <span className={hs6.code ? styles.badge_confirmed : styles.badge_pending}>{hs6_state_label(hs6)}</span></h3>
    {hs6.kind === "not_registered" ? <>
      <p>HS 6자리가 등록되지 않았습니다</p>
      {hs6.status_label && <p className="hint">확인 상태 · {hs6.status_label}{wait}</p>}
    </> : <>
      <p className={styles.hs_value}>{hs6.value}</p>
      <p className="hint">확인 상태 · {hs6.status_label}{wait}</p>
      <p className={hs6.confirmed ? styles.badge_confirmed : styles.badge_pending}>
        {hs6.confirmed ? "확인된 코드" : "아직 확인된 코드가 아닙니다"}
      </p>
    </>}
    <p className="hint">제품 관리에 등록된 정보를 그대로 보여줍니다.</p>
  </div>;
}
