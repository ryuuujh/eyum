"use client";

// ① 업무 캘린더 (월간). cursor_test CalendarCard의 막대 배치·+N 표시·날짜 선택 흐름을 E:YUM 스타일로 옮겼다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name } from "./home_constants";
import { CountryFlag } from "./country_flag";
import { CountrySelect } from "./country_select";
import type { StoredEvent } from "./home_store";
import { holiday_countries, useHolidays, type Holiday } from "./holidays";
import { build_month_grid, format_date_ko, hidden_count_by_day, layout_week, parse_date_key, type MonthRef } from "./home_time";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
const number_row = 20; // 날짜 숫자 줄 (막대는 그 아래부터, CSS .calendar_bars 위치와 같게)
const lane_height = 15; // 막대 14px + 간격 1px (CSS .calendar_bars와 같게). 최소 칸 4.125rem(66px)에서도 3줄

/**
 * 주 행의 실제 높이를 재서 들어가는 만큼 일정 줄을 보여 준다. 넘치면 +N.
 * 넓은 화면에서는 캘린더가 남은 화면 높이를 채우므로 화면이 클수록 더 많이 보인다.
 */
function useLaneCount() {
  const ref = useRef<HTMLDivElement>(null);
  const [lanes, set_lanes] = useState(2);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      const row = box.querySelector<HTMLElement>("[data-week]");
      if (row) set_lanes(Math.min(6, Math.max(1, Math.floor((row.offsetHeight - number_row) / lane_height))));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return { ref, lanes };
}

export function CalendarCard({
  month,
  today,
  events,
  status_text,
  country_filter,
  on_country_filter,
  on_month_change,
  on_create,
  on_open_event,
  on_open_day,
}: {
  month: MonthRef;
  today: string;
  /** 국가 필터를 적용한 일정 */
  events: StoredEvent[];
  status_text: string | null;
  country_filter: string;
  on_country_filter: (code: string) => void;
  on_month_change: (delta: number | "today") => void;
  on_create: (day: string) => void;
  on_open_event: (event: StoredEvent) => void;
  on_open_day: (day: string) => void;
}) {
  const weeks = useMemo(() => build_month_grid(month), [month]);
  const { ref: calendar_ref, lanes } = useLaneCount();
  // 화면에 보이는 연도(12월·1월이 섞이면 두 해)의 대한민국·싱가포르·프랑스 공휴일
  const years = [...new Set([weeks[0][0], weeks[weeks.length - 1][6]].map((day) => parse_date_key(day).y))];
  const holidays = useHolidays(years);
  // 일정 국가를 고르면 그 나라 공휴일만. 대한민국(본사) 공휴일은 필터와 상관없이 늘 보인다
  const shown_countries = country_filter ? holiday_countries.filter((code) => code === "KR" || code === country_filter) : holiday_countries;
  const holidays_on = (day: string) => (holidays.by_date.get(day) ?? []).filter((holiday) => (shown_countries as readonly string[]).includes(holiday.country));

  return (
    <section className={`${styles.card} ${styles.calendar_card}`} aria-labelledby="home_calendar_heading">
      <div className={styles.card_head}>
        <div className={styles.month_nav}>
          <h2 id="home_calendar_heading">
            <span className={styles.sr_only}>업무 캘린더 </span>
            {month.year}년 <strong>{month.month}월</strong>
          </h2>
          <button type="button" className={styles.icon_button} onClick={() => on_month_change(-1)} aria-label="이전 달">‹</button>
          <button type="button" className={styles.icon_button} onClick={() => on_month_change(1)} aria-label="다음 달">›</button>
          <button type="button" className={styles.button_small} onClick={() => on_month_change("today")}>오늘</button>
        </div>
        <div className={styles.card_actions}>
          {holidays.failed && (
            <span className={styles.holiday_error} title="공휴일 정보를 받아 오지 못했습니다. 인터넷 연결을 확인하거나 잠시 뒤 새로고침해 주세요.">공휴일 정보를 불러오지 못함</span>
          )}
          <label className={styles.inline_select}>
            <span>일정 국가</span>
            <CountrySelect value={country_filter} on_change={on_country_filter} empty_label="전체" title="캘린더와 다가오는 일정에만 적용됩니다. 상단 수출국과는 별개입니다." />
          </label>
          <button type="button" className={styles.button_primary_small} onClick={() => on_create(today)}>+ 일정 등록</button>
        </div>
      </div>
      {status_text && <p className={styles.card_status}>{status_text}</p>}

      <div ref={calendar_ref} className={styles.calendar} role="table" aria-label={`${month.year}년 ${month.month}월 캘린더`}>
        <div className={styles.calendar_weekdays} role="row">
          {weekdays.map((weekday, index) => (
            <span key={weekday} role="columnheader" data-weekday={index}>{weekday}</span>
          ))}
        </div>
        {weeks.map((week) => {
          const segments = layout_week(week, events);
          const hidden = hidden_count_by_day(segments, lanes);
          return (
            <div key={week[0]} className={styles.calendar_week} role="row" data-week>
              {week.map((day, index) => {
                const { m, d } = parse_date_key(day);
                const in_month = m === month.month;
                const is_today = day === today;
                const day_holidays = holidays_on(day);
                return (
                  <div
                    key={day}
                    role="cell"
                    className={styles.calendar_day}
                    data-outside={!in_month || undefined}
                    data-today={is_today || undefined}
                    data-weekday={index}
                    data-holiday={day_holidays.length > 0 || undefined}
                    onDoubleClick={() => on_create(day)}
                  >
                    <button
                      type="button"
                      className={styles.day_number}
                      onClick={() => on_open_day(day)}
                      aria-label={`${format_date_ko(day)}${is_today ? " 오늘" : ""} 일정 보기`}
                    >
                      {d}
                    </button>
                    {day_holidays.length > 0 && <HolidayLabel holidays={day_holidays} />}
                    {hidden[index] > 0 && (
                      <button type="button" className={styles.more_button} onClick={() => on_open_day(day)} aria-label={`${format_date_ko(day)} 일정 ${hidden[index]}건 더 보기`}>
                        +{hidden[index]}
                      </button>
                    )}
                    <button type="button" className={styles.day_add} onClick={() => on_create(day)} aria-label={`${format_date_ko(day)} 일정 등록`} tabIndex={-1}>
                      +
                    </button>
                  </div>
                );
              })}
              <div className={styles.calendar_bars}>
                {segments
                  .filter((segment) => segment.lane < lanes)
                  .map((segment) => {
                    const event = segment.event;
                    const label = `${event.title}${event.country_code ? ` · ${country_name(event.country_code)}` : ""}`;
                    const single_timed = !event.all_day && segment.span === 1 && !segment.continues_before && !segment.continues_after;
                    return (
                      <button
                        key={`${event.id}-${week[0]}`}
                        type="button"
                        title={label}
                        aria-label={`${label} 상세 보기`}
                        className={single_timed ? styles.event_dot : styles.event_bar}
                        data-cont-before={segment.continues_before || undefined}
                        data-cont-after={segment.continues_after || undefined}
                        data-deadline={event.event_type === "doc_deadline" || undefined}
                        style={{ gridColumn: `${segment.start_col + 1} / span ${segment.span}`, gridRow: segment.lane + 1 }}
                        onClick={() => on_open_event(event)}
                      >
                        {!event.all_day && !segment.continues_before && event.start_time && <span className={styles.event_time}>{event.start_time}</span>}
                        <span className={styles.event_title}>{event.title}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 마우스를 올렸을 때 보이는 국가 이름 */
const country_label: Record<string, string> = { KR: "한국", SG: "싱가포르", FR: "프랑스" };
/** 같은 공휴일인데 나라마다 영어 이름이 다른 경우 한 묶음으로 */
const same_holiday: Record<string, string> = { "Chinese New Year": "Lunar New Year" };

/**
 * 날짜 옆 공휴일 표시: 같은 공휴일은 (국기)(국기)(국기) 이름 하나로 묶는다. 이름은 한국 공휴일이 있으면 한국 이름(예: 크리스마스).
 * 마우스를 올리면 나라별로 한 줄씩: "싱가포르 공휴일: 성탄절 (Christmas Day)"
 */
function HolidayLabel({ holidays }: { holidays: Holiday[] }) {
  const groups = new Map<string, Holiday[]>();
  holidays.forEach((holiday) => {
    const key = same_holiday[holiday.english] ?? (holiday.english || holiday.name);
    groups.set(key, [...(groups.get(key) ?? []), holiday]);
  });
  const full = holidays
    .map((holiday) => `${country_label[holiday.country] ?? holiday.country} 공휴일: ${holiday.name}${holiday.original && holiday.original !== holiday.name ? ` (${holiday.original})` : ""}`)
    .join("\n");
  return (
    <span className={styles.holiday_label} title={full}>
      {[...groups].map(([key, members]) => (
        <span key={key} className={styles.holiday_item}>
          {members.map((holiday) => (
            <CountryFlag key={holiday.country} code={holiday.country} />
          ))}
          {(members.find((holiday) => holiday.country === "KR") ?? members[0]).name}
        </span>
      ))}
      <span className={styles.sr_only}>{full}</span>
    </span>
  );
}
