"use client";

// ⑤ 이어서 할 작업. 각 서류 탭이 저장한 작업 상태를 HOME은 조회만 한다 (cursor_test work-items 계약).
// 현재 E:YUM의 라벨링·CI/PL·수출신고서·CoA 탭은 '기능 준비 중'이라 작업을 저장하지 않는다.
// 그래서 공급자(providers)가 비어 있고, 없는 작업을 만들어 보여 주지 않는다. 탭이 작업 저장을 시작하면 공급자를 한 줄 추가한다.
import Link from "next/link";
import { useState } from "react";
import styles from "../../app/home.module.css";
import { country_name, hq_timezone } from "./home_constants";
import { HomeDialog } from "./home_dialog";
import { date_key_in_zone, format_clock, format_date_time_ko } from "./home_time";

export const work_types = { labeling: "라벨링", ci_pl: "C/I·P/L", export_declaration: "수출신고서", coa: "CoA 번역" } as const;
type WorkType = keyof typeof work_types;

/** 미완료 상태만 HOME에 보인다. 완료·불필요는 각 탭이 기록하되 여기서는 뺀다 */
const status_labels = { needs_revision: "보완 필요", review_pending: "검수 대기", in_progress: "작성 중", editing: "수정 중", draft: "임시 저장" } as const;
type IncompleteStatus = keyof typeof status_labels;
type WorkStatus = IncompleteStatus | "completed" | "not_required";
/** 중요한 상태 먼저 (보완 필요 → 검수 대기 → 작성·수정 중 → 임시 저장) */
const status_rank: Record<IncompleteStatus, number> = { needs_revision: 0, review_pending: 1, in_progress: 2, editing: 2, draft: 3 };

export type WorkItem = {
  work_id: string;
  work_type: WorkType;
  title: string | null;
  product_name: string | null;
  country_code: string | null;
  status: WorkStatus;
  last_action: string | null;
  last_saved_at: string;
  /** 해당 탭의 정확한 문서 경로 (앱 내부 경로) */
  resume_url: string;
};

type Provider = { label: string; list_incomplete: () => WorkItem[] };
const providers: Provider[] = [];
const waiting_tabs = Object.values(work_types).join(" · ");
const preview_count = 4;

const is_incomplete = (status: WorkStatus): status is IncompleteStatus => status in status_labels;
const safe_url = (url: string) => url.startsWith("/") && !url.startsWith("//");

/** 미완료·안전한 경로만, 같은 작업은 최근 저장 1건만, 정렬은 중요도 → 최근순 */
export function prepare_work_items(items: WorkItem[], order: "priority" | "recent") {
  const latest = new Map<string, WorkItem>();
  for (const item of items) {
    if (!is_incomplete(item.status) || !safe_url(item.resume_url)) continue;
    const key = `${item.work_type}:${item.work_id}`;
    const before = latest.get(key);
    if (!before || before.last_saved_at < item.last_saved_at) latest.set(key, item);
  }
  const newest = (a: WorkItem, b: WorkItem) => (a.last_saved_at < b.last_saved_at ? 1 : a.last_saved_at > b.last_saved_at ? -1 : 0);
  return [...latest.values()].sort((a, b) =>
    order === "recent" ? newest(a, b) : status_rank[a.status as IncompleteStatus] - status_rank[b.status as IncompleteStatus] || newest(a, b),
  );
}

function stamp(iso: string) {
  const at = new Date(iso);
  return `${date_key_in_zone(at, hq_timezone).slice(5).replace("-", "/")} ${format_clock(at, hq_timezone)}`;
}

function WorkRow({ item }: { item: WorkItem }) {
  const meta = [work_types[item.work_type], country_name(item.country_code), item.product_name, item.last_action].filter(Boolean).join(" · ");
  return (
    <li className={styles.work_row}>
      <span className={styles.status_chip} data-status={item.status}>{status_labels[item.status as IncompleteStatus]}</span>
      <span className={styles.row_text}>
        <span className={styles.list_title}>{item.title || work_types[item.work_type]}</span>
        <span className={styles.list_meta}>{meta}</span>
      </span>
      <span className={styles.row_time} title={`마지막 저장 ${format_date_time_ko(item.last_saved_at)}`}>{stamp(item.last_saved_at)}</span>
      <Link href={item.resume_url} prefetch={false} className={styles.button_small}>이어서</Link>
    </li>
  );
}

export function WorkItemsCard() {
  const [order, set_order] = useState<"priority" | "recent">("priority");
  const [show_all, set_show_all] = useState(false);
  const items = prepare_work_items(providers.flatMap((provider) => provider.list_incomplete()), order);

  return (
    <section className={`${styles.card} ${styles.work_card}`} aria-labelledby="home_work_heading">
      <div className={styles.card_head}>
        <h2 id="home_work_heading">
          이어서 할 작업
          {items.length > 0 && <span className={styles.count}> {items.length}건</span>}
        </h2>
        {providers.length > 0 && (
          <div className={styles.card_actions}>
            <div className={styles.segment} role="group" aria-label="정렬">
              <button type="button" aria-pressed={order === "priority"} onClick={() => set_order("priority")}>중요도순</button>
              <button type="button" aria-pressed={order === "recent"} onClick={() => set_order("recent")}>최근순</button>
            </div>
            {items.length > preview_count && (
              <button type="button" className={styles.link_button} onClick={() => set_show_all(true)}>전체 보기</button>
            )}
          </div>
        )}
      </div>
      {providers.length === 0 ? (
        <div className={styles.not_connected}>
          <span className={styles.state_badge} data-state="off">미연동</span>
          <p>
            작업을 저장하는 서류 탭이 아직 없습니다. {waiting_tabs} 탭이 임시 저장을 시작하면 이곳에 표시되고, 누르면 그 문서로 바로 이동합니다.
          </p>
        </div>
      ) : items.length === 0 ? (
        <p className={styles.empty_text}>이어서 할 작업이 없습니다.</p>
      ) : (
        <ul className={styles.plain_list}>
          {items.slice(0, preview_count).map((item) => (
            <WorkRow key={`${item.work_type}:${item.work_id}`} item={item} />
          ))}
        </ul>
      )}
      {show_all && (
        <HomeDialog title={`이어서 할 작업 전체 (${items.length})`} on_close={() => set_show_all(false)} wide>
          <ul className={styles.plain_list}>
            {items.map((item) => (
              <WorkRow key={`${item.work_type}:${item.work_id}`} item={item} />
            ))}
          </ul>
        </HomeDialog>
      )}
    </section>
  );
}
