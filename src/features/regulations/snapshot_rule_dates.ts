import type { ReviewSnapshot } from "./review_snapshot";
import { is_date_key } from "./sg_source_notices";

/** 저장된 공식 판정 행의 원문 확인일. 담당자가 다른 날 확인한 출처도 함께 표시한다. */
export function snapshot_rule_checked_on(snapshot: ReviewSnapshot): string {
  const dates = new Set<string>();
  let missing = false;
  for (const group of snapshot.groups) {
    for (const row of group.rows) {
      if (!row.official) continue;
      for (const source of [row.source, ...(row.more_sources ?? [])]) {
        if (is_date_key(source?.checked_on)) dates.add(source.checked_on);
        else missing = true;
      }
    }
  }

  if (!dates.size) return "기록 없음";
  const labels = [...dates].sort();
  if (missing) labels.push("일부 미기록");
  return labels.join(" · ");
}
