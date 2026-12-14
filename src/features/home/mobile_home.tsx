"use client";

// HOME 좁은 화면(800px 이하) 전용 부품 (2026-12-14 채채: 모바일 시안 B안).
//   - MobileTabs: [일정][메모][이어서 할 작업] 탭. 고른 탭은 대시보드의 data-mobile-tab으로 넘기고, 보이고 숨기는 일은 home.module.css 끝 '좁은 화면' 구역이 한다.
//   - SideTabs: [일정] 탭 안에서 다가오는 일정 · 식품 박람회 중 하나만 보이게 고르는 작은 탭 (data-side-tab).
//   - WeekStrip: 이번 주 한 줄(날짜마다 일정 유형 색 점) + [월 달력 보기] + [+ 일정 등록]. 날짜를 누르면 그날 일정 창(DayDialog)이 열린다.
//     월 달력을 펼치면 주 줄은 숨기고 머리 줄([주 달력 보기][+ 일정 등록])만 남는다. 월 캘린더 안의 [일정 등록]은 겹쳐서 숨긴다(CSS).
// 넓은 화면에서는 두 부품 모두 CSS로 숨겨 지금 화면이 그대로다.
import styles from "../../app/home.module.css";
import { PlusGlyph } from "./glyph_icons";
import { type_color_vars } from "./home_constants";
import { useEventTypeColors, type StoredEvent } from "./home_store";
import { add_days, events_on, parse_date_key, to_date_key, weekday_of } from "./home_time";

export type MobileTab = "schedule" | "notes" | "work";

const tab_list: { key: MobileTab; label: string }[] = [
  { key: "schedule", label: "일정" },
  { key: "notes", label: "메모" },
  { key: "work", label: "이어서 할 작업" },
];

export function MobileTabs({ tab, on_change }: { tab: MobileTab; on_change: (tab: MobileTab) => void }) {
  return (
    <div className={styles.m_tabs} role="tablist" aria-label="홈 보기">
      {tab_list.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          id={`home_m_tab_${item.key}`}
          aria-selected={tab === item.key}
          className={styles.m_tab}
          onClick={() => on_change(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export type SideTab = "upcoming" | "fairs";

/** [일정] 탭 안의 [다가오는 일정][식품 박람회] 작은 탭 (12/14 채채: 둘을 쌓지 말고 탭으로). 넓은 화면에서는 CSS로 숨긴다 */
export function SideTabs({ tab, on_change }: { tab: SideTab; on_change: (tab: SideTab) => void }) {
  return (
    <div className={styles.m_side_tabs} role="tablist" aria-label="일정 아래 보기">
      {([["upcoming", "다가오는 일정"], ["fairs", "식품 박람회"]] as const).map(([key, label]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} className={styles.m_side_tab} onClick={() => on_change(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

/** 이번 주(월요일 시작) 7일 */
function week_of(today: string) {
  const back = (weekday_of(today) + 6) % 7;
  const monday = add_days(today, -back);
  return Array.from({ length: 7 }, (_, index) => add_days(monday, index));
}

export function WeekStrip({
  today,
  events,
  month_open,
  on_toggle_month,
  on_open_day,
  on_create,
}: {
  today: string;
  /** 국가 필터를 적용한 일정 (한국 시간 기준) */
  events: StoredEvent[];
  month_open: boolean;
  on_toggle_month: () => void;
  on_open_day: (day: string) => void;
  on_create: (day: string) => void;
}) {
  const color_of = useEventTypeColors().color_of;
  const days = week_of(today);
  // 몇째 주: 월요일이 속한 달에서, 그 달 1일이 있는 주를 1주로 센다 (월요일 시작)
  const { y, m, d } = parse_date_key(days[0]);
  const first_offset = (weekday_of(to_date_key(y, m, 1)) + 6) % 7;
  const week_number = Math.ceil((d + first_offset) / 7);

  return (
    <section className={styles.m_week} aria-label="이번 주 일정">
      <div className={styles.m_week_head}>
        <h2 className={styles.m_week_title}>{month_open ? "월 달력" : `${m}월 ${week_number}주`}</h2>
        <div className={styles.m_week_actions}>
          <button type="button" className={styles.m_pill} aria-expanded={month_open} onClick={on_toggle_month}>
            {month_open ? "주 달력 보기" : "월 달력 보기"}
          </button>
          <button type="button" className={styles.m_pill} data-tone="primary" onClick={() => on_create(today)}>
            <PlusGlyph />
            일정 등록
          </button>
        </div>
      </div>
      {/* 월 달력을 펼치면 주 달력 줄은 숨긴다 (2026-12-14 채채) */}
      {!month_open && (
      <div className={styles.m_days}>
        {days.map((day) => {
          const list = events_on(events, day);
          const week_day = weekday_of(day);
          return (
            <button
              key={day}
              type="button"
              className={styles.m_day}
              data-today={day === today ? "" : undefined}
              data-weekday={week_day === 0 ? "sun" : week_day === 6 ? "sat" : undefined}
              aria-label={`${parse_date_key(day).m}월 ${parse_date_key(day).d}일 일정 ${list.length}건`}
              onClick={() => on_open_day(day)}
            >
              <span className={styles.m_day_name}>{weekdays[week_day]}</span>
              <span className={styles.m_day_num}>{parse_date_key(day).d}</span>
              <span className={styles.m_day_dots} aria-hidden="true">
                {list.slice(0, 3).map((event) => (
                  <span key={event.id} className={styles.m_dot} style={type_color_vars(color_of(event.event_type))} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      )}
    </section>
  );
}
