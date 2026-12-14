"use client";

// ② 다가오는 일정. 캘린더와 같은 저장 데이터를 쓰고(중복 저장 없음), 보고 있는 달과 상관없이 오늘(한국 시간) 기준으로 계산한다.
// 카드에 남은 일정 전부(+ 오늘 끝난 일정), '앞으로' 칸 안에서 스크롤 (2026-12-12 채채: 전체 보기 창 없앰).
// 날짜별 묶음(2026-12-09 담당자 요청): 오늘 / 내일 / 요일별(모레~6일 뒤) / 이후. 줄마다 '오늘' 배지와 날짜를 되풀이하지 않고 묶음 제목에 한 번만.
import { Fragment, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name, event_type_label, hq_timezone, type_color_vars } from "./home_constants";
import { EmptyState } from "./empty_state";
import { HomeDialog } from "./home_dialog";
import { useEventTypeColors, useHomePrefs, type StoredEvent } from "./home_store";
import { d_day_label, diff_days, parse_date_key, weekday_of, type UpcomingItem } from "./home_time";

type Item = UpcomingItem<StoredEvent>;

const weekday_names = ["일", "월", "화", "수", "목", "금", "토"];

/** "12/14 (월)" */
function day_label(key: string) {
  const { m, d } = parse_date_key(key);
  return `${m}/${d} (${weekday_names[weekday_of(key)]})`;
}

/** 지금 한국 시각 "13:20" */
/** 카드 '앞으로'에 보이는 날 수 (오늘 다음 날부터 5일 뒤까지, 12/14 채채) */
const future_days = 5;

function now_clock() {
  return new Intl.DateTimeFormat("ko-KR", { timeZone: hq_timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}

/** "12/24" */
function month_day(key: string) {
  const { m, d } = parse_date_key(key);
  return `${m}/${d}`;
}

export function UpcomingCard({
  items,
  today,
  status_text,
  on_open,
  all_events = [],
  originals = [],
}: {
  /** 현지 시각 표시용: 한국 시간으로 바꾸기 전 일정 (같은 id) */
  originals?: StoredEvent[];
  items: UpcomingItem<StoredEvent>[];
  /** 전체 보기 창의 '지난 일정'용: 한국 시간으로 바꾼 일정 전체 */
  all_events?: StoredEvent[];
  /** 한국 날짜 기준 오늘 (묶음 제목의 날짜·이번 주 경계) */
  today: string;
  status_text: string | null;
  /** 일정 국가 필터가 걸려 있으면 그 국가 이름 */
  on_open: (event: StoredEvent) => void;
}) {
  const remaining = items.filter((item) => item.status !== "ended").length;
  const custom_types = useHomePrefs().value.custom_event_types;
  // 줄 앞 점은 캘린더와 같은 일정 유형 색 (2026-12-11 담당자 요청)
  const { color_of } = useEventTypeColors();
  const [show_all, set_show_all] = useState(false);
  // 전체 보기 창 (2026-12-12 채채 시안 PopUpcomingAll): 앞으로 / 지난 일정 전환, 유형·국가 칩으로 거르기
  const [view, set_view] = useState<"next" | "past">("next");
  const [type_filter, set_type_filter] = useState<string>("");
  const [country_filter, set_country_filter] = useState<string>("");
  const past_events = all_events.filter((event) => event.end_date < today).sort((a, b) => (a.start_date === b.start_date ? ((a.start_time ?? "") < (b.start_time ?? "") ? 1 : -1) : a.start_date < b.start_date ? 1 : -1));
  const pool = view === "next" ? items.map((item) => item.event) : past_events;
  const type_options = [...new Set(pool.map((event) => event.event_type as string))];
  const country_options = [...new Set(pool.map((event) => event.country_code).filter((code): code is string => Boolean(code)))].sort();
  const pass = (event: StoredEvent) => (!type_filter || event.event_type === type_filter) && (!country_filter || event.country_code === country_filter);
  const card_items = items;

  /** 2026-12-12 채채 시안(HomeV2): 진행 중(여러 날 일정) → 오늘(시각 순, 끝난 일정 흐리게·줄 긋기, '지금' 선, 현지 시각) → 앞으로(날짜 묶음, 여러 날은 시작 날짜에 한 번 'N일')  */
  function render_v2(list: Item[], full: boolean) {
    const by_id = new Map(originals.map((event) => [event.id, event]));
    const now_time = now_clock();
    const multi = (event: StoredEvent) => event.start_date !== event.end_date;
    const ongoing = list.filter((item) => multi(item.event) && item.event.start_date <= today && item.event.end_date >= today);
    const today_items = list
      .filter((item) => !multi(item.event) && item.event.start_date === today)
      .sort((a, b) => ((a.event.all_day ? "" : a.event.start_time ?? "") < (b.event.all_day ? "" : b.event.start_time ?? "") ? -1 : 1));
    // 12/14 채채: 카드의 '앞으로'는 5일 뒤까지만(스크롤 줄이기). 그 뒤 일정은 아래 [이후 일정 N건] → 전체 보기 창
    const all_later = list.filter((item) => item.event.start_date > today);
    // 12/14 채채('잘려' → '내일 일정까지만'): 카드는 오늘 일정이 있으면 오늘만('앞으로' 삭제, 채채 '앞으로 부분을 삭제해줘'), 앞 일정은 캘린더에서. 오늘 일정이 없으면 빈 카드 대신 5일 뒤까지
    const today_only = !full && today_items.length > 0;
    const later = full ? all_later : today_only ? [] : all_later.filter((item) => diff_days(today, item.event.start_date) <= future_days);
    const days = [...new Set(later.map((item) => item.event.start_date))].sort();
    const done = today_items.filter((item) => item.status === "ended").length;
    // 12/14 채채('지금 표시 없어졌나'): 지금 선은 아직 시작 안 한 첫 시각 일정 앞(모두 시작했으면 맨 아래). 전에는 끝난 일정이 하나 이상일 때만 보였음
    const next_index = today_items.findIndex((item) => !item.event.all_day && Boolean(item.event.start_time) && (item.event.start_time ?? "") > now_time);
    const now_index = next_index === -1 ? today_items.length : next_index;
    const now_line = (
      <div className={styles.up2_now} aria-label={`지금 ${now_time}`}>
        지금 {now_time}
        <span aria-hidden="true" />
      </div>
    );
    const local_of = (event: StoredEvent) => {
      const original = by_id.get(event.id);
      if (!original || original.timezone === hq_timezone || original.all_day || !original.start_time) return "";
      return `${original.country_code ?? ""} ${original.start_time}`.trim();
    };
    const open = (event: StoredEvent) => {
      if (full) set_show_all(false);
      on_open(event);
    };
    const which_day = (event: StoredEvent) => {
      const total = diff_days(event.start_date, event.end_date) + 1;
      const nth = diff_days(event.start_date, today) + 1;
      return nth === 1 ? "첫날" : nth === total ? "마지막 날" : `${nth}일째`;
    };
    return (
      <div className={`${styles.up2} ${full ? "" : styles.up2_card}`}>
        {ongoing.length > 0 && (
          <>
            <p className={styles.up2_head}>진행 중</p>
            {ongoing.map(({ event }) => (
              <button key={event.id} type="button" className={styles.up2_ongoing} style={type_color_vars(color_of(event.event_type))} onClick={() => open(event)}>
                <span className={styles.up2_bar} aria-hidden="true" />
                <span className={styles.up2_title}>{event.title}</span>
                <span className={styles.up2_side}>{month_day(event.start_date)}~{month_day(event.end_date)} · {which_day(event)}</span>
              </button>
            ))}
          </>
        )}
        {today_items.length > 0 && (
          <>
            <p className={styles.up2_head}>
              <span>오늘 {day_label(today)}</span>
              <span className={styles.up2_head_side}>{today_items.length}개 중 {today_items.length - done}개 남음</span>
            </p>
            <div className={styles.up2_box}>
              {today_items.map(({ event, status }, index) => (
                <Fragment key={event.id}>
                  {index === now_index && now_line}
                  <button type="button" className={styles.up2_row} data-ended={status === "ended" || undefined} onClick={() => open(event)}>
                    <span className={styles.up2_time}>{event.all_day || !event.start_time ? "종일" : event.start_time}</span>
                    <span className={styles.up2_dot} style={type_color_vars(color_of(event.event_type))} aria-hidden="true" />
                    <span className={styles.up2_text}>
                      <span className={styles.up2_title}>{event.title}</span>
                      {/* 등록할 때 적은 메모는 제목 아래 연한 한 줄 (2026-12-12 채채) */}
                      {event.memo?.trim() && <span className={styles.up2_memo}>{event.memo.trim()}</span>}
                    </span>
                    <span className={styles.up2_side}>{local_of(event)}</span>
                  </button>
                </Fragment>
              ))}
              {now_index === today_items.length && now_line}
            </div>
          </>
        )}
        {days.length > 0 && (
          <>
            <p className={styles.up2_head}>앞으로</p>
            {/* 2026-12-12 채채: 전체 보기 창 대신 카드의 '앞으로' 칸 안에서만 스크롤 */}
            <div className={`${styles.up2_box} ${full ? "" : `${styles.up2_future} ${styles.scroll_list}`}`}>
              {days.map((day) => {
                const rows = later
                  .filter((item) => item.event.start_date === day)
                  .sort((a, b) => (multi(a.event) !== multi(b.event) ? (multi(a.event) ? -1 : 1) : (a.event.start_time ?? "") < (b.event.start_time ?? "") ? -1 : 1));
                return (
                  <div key={day} className={styles.up2_day}>
                    <div className={styles.up2_day_head}>
                      <span>{day_label(day)}</span>
                      <span>{d_day_label(diff_days(today, day))}</span>
                    </div>
                    {rows.map(({ event }) => {
                      const span = multi(event);
                      return (
                        <button key={event.id} type="button" className={styles.up2_row} data-later="" onClick={() => open(event)}>
                          <span className={styles.up2_time}>{span ? `${diff_days(event.start_date, event.end_date) + 1}일` : event.all_day || !event.start_time ? "종일" : event.start_time}</span>
                          <span className={span ? styles.up2_bar : styles.up2_dot} style={type_color_vars(color_of(event.event_type))} aria-hidden="true" />
                          <span className={styles.up2_text}>
                            <span className={styles.up2_title}>{event.title}</span>
                            {event.memo?.trim() && <span className={styles.up2_memo}>{event.memo.trim()}</span>}
                          </span>
                          <span className={styles.up2_side}>{span ? `~${month_day(event.end_date)}` : local_of(event)}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  /** 전체 보기 창 '앞으로' (2026-12-12 채채 시안 PopUpcomingAll): 날짜 머리 '12/14 (월) · D-3' 아래 한 줄씩 (시각 · 색 점 · 제목 · 국가 코드).
   *  여러 날 일정은 시작 날짜 묶음에 한 번만('2일' · 색 막대), 머리는 '12/16 (수) ~ 12/17 (목) · D-5'. 진행 중인 여러 날 일정은 맨 위 '진행 중' 묶음 */
  function render_all(list: Item[]) {
    const multi = (event: StoredEvent) => event.start_date !== event.end_date;
    const ongoing = list.filter((item) => multi(item.event) && item.event.start_date < today && item.event.end_date >= today);
    const rest = list.filter((item) => !ongoing.includes(item));
    const days = [...new Set(rest.map((item) => item.event.start_date))].sort();
    const open = (event: StoredEvent) => {
      set_show_all(false);
      on_open(event);
    };
    const row = ({ event, status }: Item) => {
      const span = multi(event);
      return (
        <button key={event.id} type="button" className={styles.all_row} data-ended={status === "ended" || undefined} onClick={() => open(event)}>
          <span className={styles.all_time}>{span ? `${diff_days(event.start_date, event.end_date) + 1}일` : event.all_day || !event.start_time ? "종일" : event.start_time}</span>
          <span className={span ? styles.up2_bar : styles.up2_dot} style={type_color_vars(color_of(event.event_type))} aria-hidden="true" />
          <span className={styles.all_title}>{event.title}</span>
          <span className={styles.all_code} title={event.country_code ? country_name(event.country_code) : undefined}>{event.country_code ?? ""}</span>
        </button>
      );
    };
    return (
      <div className={styles.all_list}>
        {ongoing.length > 0 && (
          <div className={styles.all_group}>
            <p className={styles.all_head}>진행 중</p>
            {ongoing.map(row)}
          </div>
        )}
        {days.map((day) => {
          const rows = rest
            .filter((item) => item.event.start_date === day)
            .sort((a, b) => (multi(a.event) !== multi(b.event) ? (multi(a.event) ? -1 : 1) : (a.event.start_time ?? "") < (b.event.start_time ?? "") ? -1 : 1));
          // 그날 시작하는 일정이 여러 날 하나뿐이면 머리에 끝 날짜까지
          const only_span = rows.length === 1 && multi(rows[0].event) ? rows[0].event.end_date : "";
          const gap = diff_days(today, day);
          return (
            <div key={day} className={styles.all_group}>
              <p className={styles.all_head}>
                {day_label(day)}
                {only_span && ` ~ ${day_label(only_span)}`} · {gap === 0 ? "오늘" : d_day_label(gap)}
              </p>
              {rows.map(row)}
            </div>
          );
        })}
      </div>
    );
  }

  /** 지난 일정: '앞으로'와 같은 모양, 날짜 묶음은 최근 날짜부터 */
  function render_past(list: StoredEvent[]) {
    const days = [...new Set(list.map((event) => event.start_date))];
    return (
      <div className={styles.all_list}>
        {days.map((day) => (
          <div key={day} className={styles.all_group}>
            <p className={styles.all_head}>{day_label(day)}</p>
            {list
              .filter((event) => event.start_date === day)
              .map((event) => {
                const span = event.start_date !== event.end_date;
                return (
                  <button key={event.id} type="button" className={styles.all_row} data-ended="" onClick={() => { set_show_all(false); on_open(event); }}>
                    <span className={styles.all_time}>{span ? `${diff_days(event.start_date, event.end_date) + 1}일` : event.all_day || !event.start_time ? "종일" : event.start_time}</span>
                    <span className={span ? styles.up2_bar : styles.up2_dot} style={type_color_vars(color_of(event.event_type))} aria-hidden="true" />
                    <span className={styles.all_title}>{event.title}</span>
                    <span className={styles.all_code}>{event.country_code ?? ""}</span>
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    );
  }

  return (
    <section className={`${styles.card} ${styles.upcoming_card}`} aria-labelledby="home_upcoming_heading">
      <div className={styles.card_head}>
        <h2 id="home_upcoming_heading">
          다가오는 일정
          {/* 건수는 아직 남은 일정만 센다 (오늘 끝난 일정은 목록 맨 끝에 '종료'로만 보인다) */}
          {remaining > 0 && <span className={styles.count}> {remaining}건</span>}
        </h2>
        {/* 2026-12-12 채채: [전체 보기] 없앰 — 남은 일정은 카드 '앞으로' 칸에서 스크롤해서 본다 */}
      </div>
      {status_text ? (
        <EmptyState title={status_text.split(" · ")[0]} sub={status_text.split(" · ")[1]} />
      ) : items.length === 0 ? (
        <EmptyState
          title="다가오는 일정 없음"
          sub="캘린더에 등록하면 여기에 표시"
        />
      ) : (
        render_v2(card_items, false)
      )}
      {show_all && (
        <HomeDialog
          title="다가오는 일정 전체"
          on_close={() => set_show_all(false)}
          footer={
            <>
              <span className={styles.foot_hint}>{view === "next" ? "여러 날 일정은 시작 날짜 묶음에 한 번만" : "최근 날짜부터"}</span>
              <button type="button" className={styles.button_secondary} onClick={() => set_show_all(false)}>닫기</button>
            </>
          }
        >
          <div className={styles.up_all_tools}>
            <div className={styles.seg} role="tablist" aria-label="보기">
              <button type="button" role="tab" aria-selected={view === "next"} className={styles.seg_item} onClick={() => { set_view("next"); set_type_filter(""); set_country_filter(""); }}>
                앞으로 <span className={styles.seg_count}>{items.filter((item) => item.status !== "ended").length}</span>
              </button>
              <button type="button" role="tab" aria-selected={view === "past"} className={styles.seg_item} onClick={() => { set_view("past"); set_type_filter(""); set_country_filter(""); }}>지난 일정</button>
            </div>
            <span className={styles.up_all_space} />
            {type_options.length > 1 && (
              <label className={styles.filter_chip} data-select="" aria-pressed={!type_filter}>
                {!type_filter ? (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
                ) : (
                  <span className={styles.type_square} style={type_color_vars(color_of(type_filter as StoredEvent["event_type"]))} aria-hidden="true" />
                )}
                {type_filter ? event_type_label(type_filter as StoredEvent["event_type"], custom_types) : "전체 유형"}
                <select value={type_filter} onChange={(e) => set_type_filter(e.target.value)} aria-label="유형으로 거르기">
                  <option value="">전체 유형</option>
                  {type_options.map((key) => (
                    <option key={key} value={key}>{event_type_label(key as StoredEvent["event_type"], custom_types)}</option>
                  ))}
                </select>
              </label>
            )}
            {country_options.map((code) => (
              <button key={code} type="button" className={styles.filter_chip} aria-pressed={country_filter === code} onClick={() => set_country_filter(country_filter === code ? "" : code)} title={country_name(code)}>
                {code}
              </button>
            ))}
          </div>
          {view === "next" ? (
            items.filter((item) => pass(item.event)).length === 0 ? <EmptyState title="조건에 맞는 일정 없음" /> : render_all(items.filter((item) => pass(item.event)))
          ) : past_events.filter(pass).length === 0 ? (
            <EmptyState title="지난 일정 없음" />
          ) : (
            render_past(past_events.filter(pass))
          )}
        </HomeDialog>
      )}
    </section>
  );
}
