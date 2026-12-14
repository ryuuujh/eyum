import Link from "next/link";
import type { Country } from "@/lib/workspace_navigation";
import { load_regulation_changes } from "./regulation_changes";
import styles from "./regulations.module.css";

export async function RegulationChangeDetail({ country, id }: { country: Country; id: string }) {
  let change;
  try {
    change = (await load_regulation_changes(country.code)).find(item => item.id === id);
  } catch {
    return <p role="alert">규정 변경 자료를 불러오지 못했어요. <a href={`/regulations?country=${country.code}&change=${encodeURIComponent(id)}`}>다시 불러오기</a></p>;
  }
  return <div className={styles.workspace}><section className={styles.recheck}>
    <div className={styles.header}>
      <h1>{country.name} 규정 변경</h1>
      <Link className={styles.recheck_back} href={`/regulations?country=${country.code}`}>{country.name} 규제 검토로 돌아가기</Link>
    </div>
    {change ? <>
      <h2>{change.title}</h2>
      <p className={styles.recheck_meta}>시행일 <strong>{change.effective_on}</strong> · 원문 확인일 {change.confirmed_on}</p>
      <dl className={styles.change_comparison}>
        <dt>변경 전</dt><dd>{change.before}</dd>
        <dt>변경 후</dt><dd>{change.after}</dd>
      </dl>
      <p>공식 원문 · <a href={change.source_url} target="_blank" rel="noopener noreferrer">{change.source_name} ↗</a></p>
    </> : <p role="status">이 국가에서 확인된 규정 변경 기록을 찾을 수 없어요.</p>}
  </section></div>;
}
