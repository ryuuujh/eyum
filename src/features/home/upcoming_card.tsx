"use client";

// ② 다가오는 일정. 캘린더와 같은 저장 데이터를 쓰고(중복 저장 없음), 보고 있는 달과 상관없이 오늘(한국 시간) 기준으로 계산한다.
import styles from "../../app/home.module.css";
import { country_name, event_type_label } from "./home_constants";
import { useHomePrefs, type StoredEvent } from "./home_store";
import { d_day_label, format_range, type UpcomingItem } from "./home_time";

function badge_of({ event, status, days_until_start, days_until_end }: UpcomingItem<StoredEvent>) {
  // 오늘 이미 끝난 시간 일정 (오늘 밤까지 남김)
  if (status === "ended") return { text: "종료", tone: "ended" };
  // 서류 제출기한은 마감일(종료일) 기준 D-day
  if (event.event_type === "doc_deadline") return { text: d_day_label(days_until_end), tone: days_until_end <= 3 ? "urgent" : "deadline" };
  if (status === "ongoing") return { text: "진행 중", tone: "ongoing" };
  if (status === "today") return { text: "오늘", tone: "today" };
  return { text: d_day_label(days_until_start), tone: "later" };
}

export function UpcomingCard({
  items,
  status_text,
  country_label,
  on_open,
}: {
  items: UpcomingItem<StoredEvent>[];
  status_text: string | null;
  /** 일정 국가 필터가 걸려 있으면 그 국가 이름 */
  country_label: string | null;
  on_open: (event: StoredEvent) => void;
}) {
  const remaining = items.filter((item) => item.status !== "ended").length;
  const custom_types = useHomePrefs().value.custom_event_types;
  return (
    <section className={`${styles.card} ${styles.upcoming_card}`} aria-labelledby="home_upcoming_heading">
      <div className={styles.card_head}>
        <h2 id="home_upcoming_heading">
          다가오는 일정
          {/* 건수는 아직 남은 일정만 센다 (오늘 끝난 일정은 목록 맨 끝에 '종료'로만 보인다) */}
          {remaining > 0 && <span className={styles.count}> {remaining}건</span>}
        </h2>
        {country_label && <span className={styles.filter_badge}>{country_label}만</span>}
      </div>
      {status_text ? (
        <p className={styles.card_status}>{status_text}</p>
      ) : items.length === 0 ? (
        <p className={styles.empty_text}>
          {country_label ? `${country_label} 관련 다가오는 일정이 없습니다.` : "다가오는 일정이 없습니다. 캘린더에 일정을 등록하면 자동으로 표시됩니다."}
        </p>
      ) : (
        <ul className={`${styles.plain_list} ${styles.scroll_list}`}>
          {items.map((item) => {
            const badge = badge_of(item);
            const event = item.event;
            return (
              <li key={event.id}>
                <button type="button" className={styles.upcoming_row} data-ended={item.status === "ended" || undefined} onClick={() => on_open(event)}>
                  <span className={styles.d_badge} data-tone={badge.tone}>{badge.text}</span>
                  <span className={styles.row_text}>
                    <span className={styles.list_title}>{event.title}</span>
                    <span className={styles.list_meta}>
                      {format_range(event.start_date, event.end_date)}
                      {!event.all_day && event.start_time && ` ${event.start_time}`}
                      {event.event_type === "doc_deadline" ? " · 마감" : ` · ${event_type_label(event.event_type, custom_types)}`}
                      {event.country_code && ` · ${country_name(event.country_code)}`}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
