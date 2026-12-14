"use client";

// ① 업무 캘린더 (월간). cursor_test CalendarCard의 막대 배치·+N 표시·날짜 선택 흐름을 E:YUM 스타일로 옮겼다.
import { PlusGlyph } from "./glyph_icons";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "../../app/home.module.css";
import { CountrySelect } from "./country_select";
import { country_name, event_type_keys, event_type_label, type_color_vars, type EventTypeId } from "./home_constants";
import { visible_items } from "./editable_list_select";
import { HomeStoreError, save_prefs, useEventTypeColors, useHomeEvents, useHomePrefs, type StoredEvent } from "./home_store";
import { HolidayDialog } from "./holiday_dialog";
import { holiday_home, holiday_max, holiday_supported, useHolidays, type Holiday } from "./holidays";
import { build_month_grid, format_date_ko, hidden_count_by_day, layout_week, month_of, parse_date_key, to_date_key, type MonthRef } from "./home_time";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
const number_row = 20; // 날짜 숫자 줄 (막대는 그 아래부터, CSS .calendar_bars 위치와 같게)
const lane_height = 15; // 막대 14px + 간격 1px (CSS .calendar_bars와 같게). 최소 칸 4.125rem(66px)에서도 3줄
const compact_number_row = 19; // 6주인 달의 촘촘한 모양: 막대 시작을 1px 올리고
const compact_lane_height = 12; // 막대 11px + 간격 1px → 주 높이 55px에서도 3줄 (CSS .calendar[data-compact]와 같게)

/**
 * 주 행의 실제 높이를 재서 들어가는 만큼 일정 줄을 보여 준다. 넘치면 +N.
 * 넓은 화면에서는 캘린더가 남은 화면 높이를 채우므로 화면이 클수록 더 많이 보인다.
 */
/** week_count: 그 달의 주 수(4~6). 주 수가 바뀌면 캘린더 높이는 같아도 한 주의 높이가 달라지므로 다시 잰다 */
function useLaneCount(week_count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, set_fit] = useState({ lanes: 2, compact: false });
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      const row = box.querySelector<HTMLElement>("[data-week]");
      if (!row) return;
      const normal = Math.floor((row.offsetHeight - number_row) / lane_height);
      // 6주인 달에 주 높이가 낮아 3줄이 안 들어가면, 막대를 얇게(촘촘하게) 해서 3줄을 유지한다 (2026-12-09 담당자 확인, home.module.css data-compact)
      const compact = week_count === 6 && normal < 3 && Math.floor((row.offsetHeight - compact_number_row) / compact_lane_height) >= 3;
      const lanes = compact ? 3 : Math.min(6, Math.max(1, normal));
      set_fit((before) => (before.lanes === lanes && before.compact === compact ? before : { lanes, compact }));
    });
    observer.observe(box);
    // 첫 주 줄도 지켜본다: 캘린더 전체 높이가 그대로여도 주 높이가 바뀌면 알 수 있게 (처음 지켜볼 때 한 번 잰다)
    const first_row = box.querySelector<HTMLElement>("[data-week]");
    if (first_row) observer.observe(first_row);
    return () => observer.disconnect();
  }, [week_count]);
  return { ref, lanes: fit.lanes, compact: fit.compact };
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
  // [+ 일정 등록]의 기본 날짜: 이번 달을 보고 있으면 오늘, 다른 달을 보고 있으면 그 달 1일
  // (2026-12-09 담당자 지적: 1월 화면에서 눌러도 오늘 날짜(12월)로 등록 창이 열려 12월에 등록됨)
  const today_month = month_of(today);
  const default_day = today_month.year === month.year && today_month.month === month.month ? today : to_date_key(month.year, month.month, 1);
  const { ref: calendar_ref, lanes, compact } = useLaneCount(weeks.length);
  // 화면에 보이는 연도(12월·1월이 섞이면 두 해)의 공휴일: 한국(늘 표시) + [해외 공휴일] 창에서 고른 국가 (2026-12-09, 그 전에는 싱가포르·프랑스 고정)
  const years = [...new Set([weeks[0][0], weeks[weeks.length - 1][6]].map((day) => parse_date_key(day).y))];
  const prefs = useHomePrefs().value;
  const color_of = useEventTypeColors().color_of;
  const all_events = useHomeEvents().value;
  // 아직 고른 적이 없으면 일정에 많이 쓰인 국가부터 최대 3곳 (예전에 [해외 공휴일]을 꺼 둔 경우는 없음)
  const saved_countries = useMemo(() => {
    // 전에 3곳을 골라 둔 경우도 앞에서부터 최대 개수만 켠다
    if (prefs.holiday_countries) return prefs.holiday_countries.slice(0, holiday_max);
    if (prefs.hide_foreign_holidays) return [];
    const counts = new Map<string, number>();
    all_events.forEach((event) => {
      const code = event.country_code;
      if (code && code !== holiday_home && holiday_supported.has(code)) counts.set(code, (counts.get(code) ?? 0) + 1);
    });
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, holiday_max).map(([code]) => code);
  }, [prefs.holiday_countries, prefs.hide_foreign_holidays, all_events]);
  // 2026-12-12 채채 시안(PopCountry): 일정 국가와 휴일 국가를 따로 고른다 (일정은 전체로 두고 FR 휴일만 켜는 식).
  // 예전에는 일정 국가를 고르면 휴일도 그 나라로 따라갔다
  const foreign_countries = saved_countries;
  // 휴일 칩 후보: 켜 둔 국가 + 일정에 쓰인 국가(공휴일 정보가 있는 곳), 일정에 쓰는 국가가 먼저
  // 휴일 국가 창에서 ×로 뺀 국가는 일정에 쓰여도 안 보이고, 창에서 넣은 국가는 꺼 둬도 남는다 (2026-12-12 채채)
  const used_countries = useMemo(
    () => [...new Set(all_events.map((event) => event.country_code).filter((code): code is string => Boolean(code) && code !== holiday_home && holiday_supported.has(code!)))],
    [all_events],
  );
  const holiday_candidates = useMemo(
    () => [...new Set([...used_countries.filter((code) => !prefs.holiday_chip_hidden.includes(code)), ...prefs.holiday_chip_extra, ...saved_countries])],
    [used_countries, saved_countries, prefs.holiday_chip_hidden, prefs.holiday_chip_extra],
  );
  const [holiday_error, set_holiday_error] = useState("");
  // 최대 개수 안내는 머리 줄 글자 대신 칩 아래 작은 말풍선으로 잠깐 (2026-12-12 채채)
  const [holiday_tip, set_holiday_tip] = useState(false);
  useEffect(() => {
    if (!holiday_tip) return;
    const timer = window.setTimeout(() => set_holiday_tip(false), 2500);
    return () => window.clearTimeout(timer);
  }, [holiday_tip]);
  const toggle_holiday = (code: string) => {
    const on = saved_countries.includes(code);
    if (!on && saved_countries.length >= holiday_max) return set_holiday_tip(true);
    set_holiday_tip(false);
    set_holiday_error("");
    try {
      save_prefs({ holiday_countries: on ? saved_countries.filter((item) => item !== code) : [...saved_countries, code], hide_foreign_holidays: false });
    } catch (caught) {
      set_holiday_error(caught instanceof HomeStoreError ? caught.message : "설정을 저장하지 못했습니다.");
    }
  };
  const holidays = useHolidays(years, [holiday_home, ...foreign_countries]);
  const holidays_on = (day: string) => holidays.by_date.get(day) ?? [];
  const [picking_holidays, set_picking_holidays] = useState(false);
  const holiday_button_ref = useRef<HTMLButtonElement>(null);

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
            <span className={styles.holiday_error} title="공휴일 정보를 받아 오지 못했습니다. 인터넷 연결을 확인하거나 잠시 뒤 새로고침해 주세요.">공휴일을 불러오지 못함</span>
          )}
          {/* 일정 국가(드롭다운, 캘린더 일정만 거름) | 휴일 국가(칩 켜고 끄기 + 추가). 한국 휴일은 늘 표시 */}
          <div className={styles.calendar_filters}>
            <label className={styles.inline_select}>
              <span>일정</span>
              <CountrySelect value={country_filter} on_change={on_country_filter} empty_label="전체 국가" only="events" />
            </label>
            <span className={styles.cal_divider} aria-hidden="true" />
            <div className={styles.holiday_chips} role="group" aria-label="휴일 표시 국가">
              <span className={styles.holiday_head_label}>휴일</span>
              {holiday_tip && <span className={styles.holiday_tip} role="status">휴일은 한국 포함 {holiday_max + 1}곳까지 · 켜 둔 국가를 먼저 끄기</span>}
              <span className={styles.holiday_chip} data-on="" data-fixed="" title="한국 공휴일은 늘 표시">{holiday_home}</span>
              {holiday_candidates.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={styles.holiday_chip}
                  aria-pressed={saved_countries.includes(code)}
                  data-on={saved_countries.includes(code) || undefined}
                  title={`${country_name(code)} 휴일 ${saved_countries.includes(code) ? "끄기" : "켜기"}`}
                  onClick={() => toggle_holiday(code)}
                >
                  {code}
                </button>
              ))}
              <button ref={holiday_button_ref} type="button" className={styles.holiday_chip_add} aria-haspopup="dialog" aria-label="휴일 국가 편집" title="휴일 국가 넣기·빼기" onClick={() => set_picking_holidays(true)}>
                <PlusGlyph size={11} />
              </button>
            </div>
            {holiday_error && <span className={styles.holiday_error} role="alert">{holiday_error}</span>}
            {picking_holidays && <HolidayDialog selected={saved_countries} chips={holiday_candidates} used={used_countries} anchor={holiday_button_ref} on_close={() => set_picking_holidays(false)} />}
          </div>
          <button type="button" className={styles.button_primary_small} onClick={() => on_create(default_day)}>
            {/* '+'는 글자 대신 선 아이콘으로 (글자 '+'는 글꼴마다 굵기·높이가 달라 어긋나 보임, 2026-12-10 담당자 요청 — 깔끔하게) */}
            <svg className={styles.add_icon} viewBox="0 0 12 12" aria-hidden="true">
              <path d="M6 2.25v7.5M2.25 6h7.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
            일정 등록
          </button>
        </div>
      </div>
      {status_text && <p className={styles.state_line}>{status_text}</p>}
      {/* 유형 색 범례 (2026-12-12 채채 시안 HomeV2): 등록 창 목록에 있는 유형 + 해외 휴일 표시 */}
      <div className={styles.cal_legend} aria-label="일정 유형 색">
        {visible_items(event_type_keys.map((key) => ({ key })), "other", { hidden: prefs.hidden_event_types, deleted: prefs.deleted_event_types, custom: prefs.custom_event_types, order: prefs.event_type_order }).map((key) => (
          <span key={key} className={styles.cal_legend_item}>
            <span className={styles.cal_legend_dot} style={type_color_vars(color_of(key as EventTypeId))} aria-hidden="true" />
            {event_type_label(key as EventTypeId, prefs.custom_event_types)}
          </span>
        ))}
        {foreign_countries.length > 0 && (
          <span className={styles.cal_legend_item}>
            <span className={styles.cal_legend_holiday} aria-hidden="true" />
            해외 휴일
          </span>
        )}
      </div>

      <div ref={calendar_ref} className={styles.calendar} data-weeks={weeks.length} data-compact={compact || undefined} role="table" aria-label={`${month.year}년 ${month.month}월 캘린더`}>
        <div className={styles.calendar_weekdays} role="row">
          {weekdays.map((weekday, index) => (
            <span key={weekday} role="columnheader" data-weekday={index}>{weekday}</span>
          ))}
        </div>
        {weeks.map((week, week_index) => {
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
                    data-foreign-holiday={(day_holidays.length > 0 && day_holidays.every((holiday) => holiday.country !== holiday_home)) || undefined}
                  >
                    {/* 날짜 숫자: 일정이 있는 날만 눌러서 그날 일정 목록. 일정 등록은 [+]로만 (2026-12-09 담당자 요청, 그 전에는 숫자·칸 두 번 누르기로도 등록) */}
                    {segments.some((segment) => index >= segment.start_col && index < segment.start_col + segment.span) ? (
                      <button
                        type="button"
                        className={styles.day_number}
                        onClick={() => on_open_day(day)}
                        aria-label={`${format_date_ko(day)}${is_today ? " 오늘" : ""} 일정 보기`}
                      >
                        {d}
                      </button>
                    ) : (
                      <span className={styles.day_number} aria-label={`${format_date_ko(day)}${is_today ? " 오늘" : ""}`}>{d}</span>
                    )}
                    {day_holidays.length > 0 && <HolidayLabel holidays={day_holidays} />}
                    {/* 좁은 화면(반응형 12/14 채채 "주간처럼 점만"): 막대·글자 대신 그날 일정 유형 색 점. 넓은 화면은 CSS로 숨김 */}
                    <span className={styles.m_cal_dots} aria-hidden="true">
                      {segments
                        .filter((segment) => index >= segment.start_col && index < segment.start_col + segment.span)
                        .slice(0, 3)
                        .map((segment) => <span key={segment.event.id} className={styles.m_dot} style={type_color_vars(color_of(segment.event.event_type))} />)}
                    </span>
                    {hidden[index] > 0 && (
                      <button type="button" className={styles.more_button} onClick={() => on_open_day(day)} aria-label={`${format_date_ko(day)} 일정 ${hidden[index]}건 더 보기`}>
                        +{hidden[index]}
                      </button>
                    )}
                    <button type="button" className={styles.day_add} onClick={() => on_create(day)} aria-label={`${format_date_ko(day)} 일정 등록`} tabIndex={-1}>
                      <PlusGlyph size={11} />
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
                    // 여러 주에 걸친 일정의 제목은 시작하는 주에만 (2026-12-09 담당자 요청: 같은 달 안에서 줄마다 되풀이할 필요 없음).
                    // 지난달에서 넘어온 일정은 이 달 첫 줄에 제목을 보인다. 제목 없는 막대도 마우스를 올리면 제목, 누르면 상세
                    const show_title = !segment.continues_before || week_index === 0;
                    return (
                      <button
                        key={`${event.id}-${week[0]}`}
                        type="button"
                        title={label}
                        aria-label={`${label} 상세 보기`}
                        className={single_timed ? styles.event_dot : styles.event_bar}
                        data-cont-before={segment.continues_before || undefined}
                        data-cont-after={segment.continues_after || undefined}
                        // 유형 색 (2026-12-11): 막대 바탕·글자, 시간 일정 점 (home.module.css --type_*)
                        style={{ gridColumn: `${segment.start_col + 1} / span ${segment.span}`, gridRow: segment.lane + 1, ...type_color_vars(color_of(event.event_type)) }}
                        onClick={() => on_open_event(event)}
                      >
                        {!event.all_day && !segment.continues_before && event.start_time && <span className={styles.event_time}>{event.start_time}</span>}
                        {show_title ? <span className={styles.event_title}>{event.title}</span> : <span className={styles.event_title} aria-hidden="true">&nbsp;</span>}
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

/** 같은 공휴일인데 나라마다 영어 이름이 다른 경우 한 묶음으로 */
const same_holiday: Record<string, string> = { "Chinese New Year": "Lunar New Year" };

/** 공휴일 국가 배지는 해외만 (2026-12-09 담당자: 한국 공휴일은 날짜 숫자·이름이 빨간색이라 KR 배지가 필요 없음).
 *  나라마다 배지를 따로 두지 않고 배지 하나에 'FR·SG·VN'으로 붙여 쓴다(머리줄 [해외 공휴일] 칸과 같은 표기):
 *  따로 두면 셋일 때 자리가 모자라 'FR +2'·'해외 3'으로 묶어야 했고, 일정 더 보기 [+1]·[+]와 겹치거나 헷갈렸다 (같은 날 담당자 지적) */
function badge_text(members: Holiday[]) {
  return [...new Set(members.map((holiday) => holiday.country))].filter((code) => code !== holiday_home).join("·");
}

function HolidayLabel({ holidays }: { holidays: Holiday[] }) {
  const groups = new Map<string, Holiday[]>();
  holidays.forEach((holiday) => {
    const key = same_holiday[holiday.english] ?? (holiday.english || holiday.name);
    groups.set(key, [...(groups.get(key) ?? []), holiday]);
  });
  const full = holidays
    .map((holiday) => `${country_name(holiday.country) || holiday.country} 공휴일: ${holiday.name}${holiday.original && holiday.original !== holiday.name ? ` (${holiday.original})` : ""}`)
    .join("\n");
  const names = [...groups.values()].map((members) => (members.find((holiday) => holiday.country === "KR") ?? members[0]).name);
  const multi = names.length > 1;
  // 표시 규칙 (2026-12-09 담당자와 정리): 빨간 날짜·빨간 이름 = 한국 공휴일, 배지 = 같은 날 쉬는 해외 국가.
  // - 한국이 쉬는 날: 한국 공휴일 이름을 먼저, 그 뒤에 해외 배지 ('성탄절 FR'). 해외 배지가 앞에 있으면 그 나라만의 공휴일로 읽혔다
  // - 해외만 쉬는 날: 이름(회색) + 배지 (2026-12-10부터 한국 공휴일과 같은 순서, 그 전엔 배지가 앞). 서로 다른 공휴일이 겹치면 이름 없이 배지만 (다 넣으면 모두 '…'로 줄었다)
  // 이름 전체는 마우스를 올리면 나라별로 나온다
  const home = holidays.find((holiday) => holiday.country === holiday_home);
  const codes = badge_text(holidays);
  // 한국 공휴일 이름이 있는 날은 이름을 온전히 두고 배지가 줄어든다('FR·SG…'). 해외만 쉬는 날은 배지를 온전히 두고 이름이 줄어든다
  const badges = codes ? <span className={styles.holiday_flag} data-shrink={Boolean(home) || undefined}>{codes}</span> : null;
  return (
    <span className={styles.holiday_label} title={full}>
      <span className={styles.holiday_item}>
        {/* 순서는 늘 '이름 · 국가' (2026-12-10 담당자 요청 — '노동절 JP'와 'JP 녹색의 날'처럼 날마다 순서가 달라 헷갈림).
            한국 공휴일인지는 빨간 날짜·이름으로 구분한다 */}
        {home ? <span className={styles.holiday_name}>{home.name}</span> : !multi && <span className={styles.holiday_name}>{names[0]}</span>}
        {badges}
      </span>
      <span className={styles.sr_only}>{full}</span>
    </span>
  );
}
