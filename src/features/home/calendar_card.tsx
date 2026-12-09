"use client";

// ① 업무 캘린더 (월간). cursor_test CalendarCard의 막대 배치·+N 표시·날짜 선택 흐름을 E:YUM 스타일로 옮겼다.
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { CountryFlag } from "./country_flag";
import { CountrySelect } from "./country_select";
import { HomeStoreError, save_prefs, useHomePrefs, type StoredEvent } from "./home_store";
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
  // 한국 공휴일은 늘 표시. [해외 공휴일](싱가포르·프랑스)을 끄면 한국만, 일정 국가를 고르면 한국 + 그 나라 (2026-12-07)
  const show_foreign = !useHomePrefs().value.hide_foreign_holidays;
  const shown_countries = holiday_countries.filter((code) => code === "KR" || (show_foreign && (!country_filter || code === country_filter)));
  const toggle_foreign = () => {
    try {
      save_prefs({ hide_foreign_holidays: show_foreign });
    } catch (caught) {
      window.alert(caught instanceof HomeStoreError ? caught.message : "설정을 저장하지 못했습니다.");
    }
  };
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
          <button type="button" className={styles.holiday_toggle} aria-pressed={show_foreign} onClick={toggle_foreign}>
            <span className={styles.holiday_toggle_box} aria-hidden="true">{show_foreign ? "✓" : ""}</span>
            해외 공휴일
          </button>
          <label className={styles.inline_select}>
            <span>일정 국가</span>
            <CountrySelect value={country_filter} on_change={on_country_filter} empty_label="전체" />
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
                    // 마우스를 올리면 제목 전체만 (잘린 제목 확인용, 국가는 붙이지 않음 2026-12-07)
                    const label = event.title;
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
/** 공휴일이 둘인 날 이름 끝에 비워 두는 폭: 마우스를 올리면 칸 여백(4px) 안쪽에 뜨는 [+](14px, 다른 날과 같은 자리)를 위한 자리.
 *  '+' 글자는 상자 가운데에 있어 상자 왼쪽 4px만큼은 겹쳐도 글자끼리 닿지 않는다. 늘 비워 두어 마우스를 올려도 이름이 바뀌지 않게 한다 */
const plus_room = 10;

/** 글자 폭 재기용 캔버스 (한 번만 만든다) */
let measure_canvas: HTMLCanvasElement | null = null;

/** text를 width 안에 넣는다. 넘치면 들어가는 만큼만 남기고 끝에 '…' */
function fit_text(text: string, width: number, font: string) {
  measure_canvas ??= document.createElement("canvas");
  const context = measure_canvas.getContext("2d");
  if (!context) return text;
  context.font = font;
  if (context.measureText(text).width <= width) return text;
  const chars = [...text];
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (context.measureText(`${chars.slice(0, middle).join("").trimEnd()}…`).width <= width) low = middle;
    else high = middle - 1;
  }
  return `${chars.slice(0, low).join("").trimEnd()}…`;
}

/** 이름마다 쓸 폭: 남는 폭을 똑같이 나누되, 짧아서 덜 쓰는 이름의 남는 폭은 다른 이름에 준다 */
function share_width(needs: number[], total: number) {
  const shares = needs.map(() => 0);
  let left = total;
  let open = needs.map((_, index) => index).sort((a, b) => needs[a] - needs[b]);
  while (open.length) {
    const each = left / open.length;
    const index = open[0];
    if (needs[index] <= each) {
      shares[index] = needs[index];
      left -= needs[index];
      open = open.slice(1);
    } else {
      open.forEach((item) => (shares[item] = each));
      break;
    }
  }
  return shares;
}

/**
 * 날짜 옆 공휴일 표시: 같은 공휴일은 (국기)(국기)(국기) 이름 하나로 묶는다. 이름은 한국 공휴일이 있으면 한국 이름(예: 크리스마스).
 * 마우스를 올리면 나라별로 한 줄씩: "싱가포르 공휴일: 성탄절 (Christmas Day)"
 * 한 날에 서로 다른 공휴일이 둘 이상이면 공휴일마다 '국기 + 이름'(예: 🇸🇬 하리라… 🇫🇷 성령강…). 국기가 늘 자기 이름 바로 앞에 붙어 어느 나라 것인지 헷갈리지 않게.
 * 이때 이름은 칸 폭을 재서 들어가는 글자까지 자르고 '…'를 붙인다. CSS '…'는 칸을 반씩 고정해 한글이 글자 단위로 잘린 뒤 빈 곳이 남아서,
 * 잘린 이름 바로 뒤에 다음 공휴일이 이어지게 한다 (남는 폭은 짧은 이름에서 긴 이름으로 넘김).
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
  const names = [...groups.values()].map((members) => (members.find((holiday) => holiday.country === "KR") ?? members[0]).name);
  const multi = names.length > 1;
  const names_key = names.join("\u0001");
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, set_shown] = useState<{ key: string; names: string[] } | null>(null);

  useEffect(() => {
    const label = ref.current;
    if (!label || !multi) return;
    const list = names_key.split("\u0001");
    const fit = () => {
      const items = [...label.querySelectorAll<HTMLElement>(`.${styles.holiday_item}`)];
      const name_elements = items.map((item) => item.querySelector<HTMLElement>(`.${styles.holiday_name}`));
      const first_name = name_elements[0];
      if (!first_name || items.length !== list.length) return;
      const style = getComputedStyle(label);
      const gap = parseFloat(style.columnGap) || 0;
      // 이름이 아닌 부분(국기·국기와 이름 사이 간격)의 폭
      const fixed = items.reduce((sum, item, index) => sum + item.getBoundingClientRect().width - (name_elements[index]?.getBoundingClientRect().width ?? 0), 0);
      const total = label.clientWidth - plus_room - gap * (items.length - 1) - fixed;
      const font = getComputedStyle(first_name).font;
      measure_canvas ??= document.createElement("canvas");
      const context = measure_canvas.getContext("2d");
      if (!context) return;
      context.font = font;
      const shares = share_width(list.map((name) => Math.ceil(context.measureText(name).width)), Math.max(0, total));
      // '…'로 자르면 글자 단위라 몫보다 조금 덜 쓰므로, 덜 쓴 폭은 다음 이름에 넘긴다
      let spare = 0;
      const next = list.map((name, index) => {
        const room = Math.floor(shares[index] + spare);
        const text = fit_text(name, room, font);
        spare = Math.max(0, room - Math.ceil(context.measureText(text).width));
        return text;
      });
      set_shown((before) => (before && before.key === names_key && before.names.join("\u0001") === next.join("\u0001") ? before : { key: names_key, names: next }));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(label);
    return () => observer.disconnect();
  }, [multi, names_key]);

  const display = multi && shown?.key === names_key ? shown.names : names;
  return (
    <span ref={ref} className={styles.holiday_label} title={full} data-multi={multi || undefined}>
      {[...groups].map(([key, members], index) => (
        <span key={key} className={styles.holiday_item}>
          {members.map((holiday) => (
            <CountryFlag key={holiday.country} code={holiday.country} />
          ))}
          <span className={styles.holiday_name}>{display[index]}</span>
        </span>
      ))}
      <span className={styles.sr_only}>{full}</span>
    </span>
  );
}
