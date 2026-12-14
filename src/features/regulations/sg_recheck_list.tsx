// 규제 탭 ‘재확인할 SFA 공식 자료’ (HOME 재확인 알림의 이동 주소 /regulations?country=sg&recheck=예정일).
// - 서버에서 HOME 알림과 같은 계산(sg_recheck_documents)으로 그 예정일의 남은 자료를 그린다 → HOME 설명과 같은 자료명·같은 수.
// - 제품 선택·로그인 없이 보인다. 제품별 검토(SelectedProducts)를 띄우지 않으므로 검토 단계·응답·초안 저장을 건드리지 않는다.
// - 자료명을 누르면 SFA 공식 원문이 새 탭에서 열린다.
import Link from "next/link";
import type { RuleSource } from "./sg_rules";
import { is_date_key, sfa_recheck_days, sg_recheck_documents } from "./sg_source_notices";
import styles from "./regulations.module.css";

// now·sources는 시험에서 날짜·가상 출처를 고정할 때만 넘긴다(화면은 오늘·규칙 데이터)
export function SgRecheckList({ due_on, now, sources }: { due_on: string; now?: Date; sources?: Record<string, RuleSource> }) {
  const documents = sg_recheck_documents(due_on, { now, sources });
  return (
    <div className={styles.workspace}>
      <section className={styles.recheck} aria-labelledby="sg_recheck_heading">
        <div className={styles.header}>
          <h1 id="sg_recheck_heading">재확인할 SFA 공식 자료</h1>
          <Link href="/regulations?country=sg" className={styles.recheck_back} prefetch={false}>싱가포르 규제 검토로 돌아가기</Link>
        </div>
        <p className={styles.recheck_meta}>
          {/* 날짜가 아닌 주소값은 그대로 보이지 않는다(PR #45 검토, 2026-12-08) */}
          {is_date_key(due_on) ? <>재확인 예정일 <strong>{due_on}</strong></> : <>재확인 예정일을 알 수 없는 주소입니다</>}
          {documents.length > 0 && <> · 남은 자료 {documents.length}건</>}
        </p>
        {documents.length > 0 ? (
          <ol className={styles.recheck_list} data-testid="sg_recheck_list">
            {documents.map((doc) => (
              <li key={doc.url} className={styles.recheck_item}>
                <a href={doc.url} target="_blank" rel="noopener noreferrer">{doc.name}</a>
                <span className={styles.recheck_checked}>마지막 확인 {doc.last_checked_on}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.recheck_empty} role="status">이 날짜에 재확인할 자료가 없습니다.</p>
        )}
        <p className={styles.note}>
          공식 자료를 {sfa_recheck_days}일마다 다시 확인하는 팀 내부 주기에 따른 목록이며, 법령·요건이 바뀌었다는 뜻은 아닙니다. 담당자가 원문을 다시 확인하면 해당 자료는 목록에서 제외됩니다.
        </p>
      </section>
    </div>
  );
}
