"use client";

// ② 다가오는 일정. 캘린더와 같은 저장 데이터를 쓰고(중복 저장 없음), 보고 있는 달과 상관없이 오늘(한국 시간) 기준으로 계산한다.
// 카드에는 남은 일정 앞 20건(+ 오늘 끝난 일정), 제목 줄 오른쪽 [전체 보기] 창에는 남은 일정 전부.
// 날짜별 묶음(2026-12-09 담당자 요청): 오늘 / 내일 / 요일별(모레~6일 뒤) / 이후. 줄마다 '오늘' 배지와 날짜를 되풀이하지 않고 묶음 제목에 한 번만.
import { Fragment, useState } from "react";
import styles from "../../app/home.module.css";
import { country_name, event_type_label, hq_timezone } from "./home_constants";
import { EmptyState } from "./empty_state";
import { HomeDialog } from "./home_dialog";
import { useHomePrefs, type StoredEvent } from "./home_store";
import { add_days, d_day_label, diff_days, format_date_ko, parse_date_key, weekday_of, type UpcomingItem } from "./home_time";

type Item = UpcomingItem<StoredEvent>;
/** 0 = 오늘(진행 중·오늘 끝난 일정 포함), 1 = 내일, 2~6 = 그 요일(하루씩), 7 = 다음 주, 8 = 이후 */
type GroupId = number;
const next_week_group = 7;
const later_group = 8;

const weekday_names = ["일", "월", "화", "수", "목", "금", "토"];

/** "12/16 수" */
function short_date(key: string) {
  const { m, d } = parse_date_key(key);
  return `${m}/${d} ${weekday_names[weekday_of(key)]}`;
}

/** "12/24" */
function month_day(key: string) {
  const { m, d } = parse_date_key(key);
  return `${m}/${d}`;
}

/** 오늘 / 내일 / 모레~6일 뒤는 하루씩(제목은 요일: 일주일 안이라 같은 요일이 겹치지 않음) / 다음 주 / 이후.
 *  '다음 주' = 7일 뒤부터 다음 주 토요일까지(요일 묶음에 이미 들어간 날은 빼고). 그 뒤는 '이후' (2026-12-09 담당자 제안: '이후' 하나로는 너무 길어짐).
 *  유형과 상관없이 같은 기준 (서류 일정을 따로 구분하지 않음) */
function group_of(item: Item, today: string): GroupId {
  if (item.status !== "upcoming" || item.days_until_start <= 0) return 0;
  if (item.days_until_start < next_week_group) return item.days_until_start;
  // 다음 주 토요일까지 남은 날 수: 이번 주 토요일(6 - 요일) + 7
  return item.days_until_start <= 13 - weekday_of(today) ? next_week_group : later_group;
}

/** 카드 한 줄: 여러 날 일정은 하루짜리 묶음(오늘~6일 뒤)마다 그날 줄로 되풀이한다 (2026-12-10 담당자 요청 — 12/10~12/12 일정이 12/10에만 보였음).
 *  part: 그날이 일정의 첫날·가운데 날·마지막 날 중 어디인지 (하루짜리 일정·다음 주·이후 묶음은 single) */
type Row = { item: Item; group: GroupId; part: "single" | "first" | "middle" | "last" };

function rows_of(list: Item[], today: string): Row[] {
  return list.flatMap((item): Row[] => {
    const group = group_of(item, today);
    const event = item.event;
    if (item.status === "ended" || event.start_date === event.end_date || group >= next_week_group) return [{ item, group, part: "single" }];
    const first = diff_days(today, event.start_date);
    const last = Math.min(diff_days(today, event.end_date), next_week_group - 1);
    const out: Row[] = [];
    for (let day = group; day <= last; day++) out.push({ item, group: day, part: day === first ? "first" : day === diff_days(today, event.end_date) ? "last" : "middle" });
    return out.length ? out : [{ item, group, part: "single" }];
  });
}

function group_items(list: Item[], today: string) {
  const rows = rows_of(list, today);
  return Array.from({ length: later_group + 1 }, (_, id) => ({ id, rows: rows.filter((row) => row.group === id) })).filter((group) => group.rows.length > 0);
}

/** 묶음 색: 오늘 = 초록, 이번 일주일(내일~6일 뒤) = 파랑, 다음 주·이후 = 회색 (home.module.css의 data-tone) */
function tone_of(group: GroupId) {
  return group === 0 ? "today" : group < next_week_group ? "week" : "later";
}

/** 날짜가 줄마다 다른 묶음(다음 주·이후): 줄 오른쪽에 날짜와 D-n */
function is_dated(group: GroupId) {
  return group >= next_week_group;
}

/** 제목 줄 오른쪽 끝: 하루짜리 묶음(오늘·내일·요일)은 시각(이미 시작한 여러 날 일정은 '진행 중', 종일 일정은 비움), '이후' 묶음은 날짜.
 *  처음에는 줄 왼쪽 칸에 두었는데 종일 일정이 많아 '종일'만 줄줄이 보여 오른쪽으로 옮기고 '종일'은 뺌 (2026-12-09 담당자 요청: 깔끔하게) */
function side_of(item: Item, group: GroupId, part: Row["part"] = "single") {
  const event = item.event;
  // 여러 날 일정을 날마다 보일 때(2026-12-10 담당자 요청 — 오른쪽에 '~12/12' 대신 시간): 날마다 '12:00~13:00'처럼 시작~끝 시간, 종일은 비움.
  // (처음에는 첫날 '12:00~'·마지막 날 '~13:00'으로 나눴는데 시간이 끊겨 보인다는 담당자 지적으로 날마다 같은 시간)
  if (part !== "single") {
    if (event.all_day || !event.start_time) return "";
    return event.end_time && event.end_time !== event.start_time ? `${event.start_time}~${event.end_time}` : event.start_time;
  }
  const multi_day = event.start_date !== event.end_date;
  const until = multi_day ? `~${month_day(event.end_date)}` : "";
  // 하루 안에 끝나는 일정은 '10:00~11:30'처럼 끝나는 시간까지 (2026-12-09 담당자 제안). 여러 날 일정은 줄이 길어져 시작 시간과 끝나는 날짜만
  const start = !event.all_day && event.start_time ? event.start_time : "";
  const time = start && !multi_day && event.end_time && event.end_time !== start ? `${start}~${event.end_time}` : start;
  // 다음 주·이후 묶음은 날짜만(여러 날이면 ~끝나는 날) — 날짜·시간·D-n이 한 줄에 몰려 제목이 잘렸음 (2026-12-10 담당자 요청). 시간은 눌러서 여는 상세와 [전체 보기]에서
  if (is_dated(group)) return [short_date(event.start_date), until].filter(Boolean).join(" ");
  // '진행 중' 글자는 쓰지 않는다 (2026-12-10 담당자 요청): 오늘 하루짜리 종일 일정에는 안 붙고 전날 시작한 일정에만 붙어 헷갈림.
  // 이어지는 일정은 진한 초록 띠와 '~끝나는 날'로 구분된다
  return [time, until].filter(Boolean).join(" ");
}

/** [전체 보기] 창의 줄 맨 앞 칩: 오늘 / D-n / 종료 */
function chip_of(item: Item) {
  if (item.status === "ended") return { text: "종료", tone: "ended" };
  // 전날부터 이어지는 일정도 '오늘' (카드와 같이 '진행 중'이라는 말은 쓰지 않음, 2026-12-10)
  if (item.status === "ongoing" || item.days_until_start <= 0) return { text: "오늘", tone: "today" };
  return { text: d_day_label(item.days_until_start), tone: item.days_until_start < next_week_group ? "week" : "later" };
}

/** [전체 보기] 창의 줄 오른쪽: 날짜 칸("12/16 수 ~12/18")과 시간 칸("10:00~11:00", 없으면 "종일")을 나눠 세로로 맞춘다.
 *  현지 시간 일정은 날짜가 현지 기준이라 한국 날짜의 '오늘'·D-n과 하루 어긋나 보일 수 있어 '현지'를 붙인다 (2026-12-10 담당자 요청) */
function when_of(event: StoredEvent) {
  const multi_day = event.start_date !== event.end_date;
  const start = !event.all_day && event.start_time ? event.start_time : "";
  const time = start && !multi_day && event.end_time && event.end_time !== start ? `${start}~${event.end_time}` : start;
  return {
    date: [short_date(event.start_date), multi_day ? `~${month_day(event.end_date)}` : ""].filter(Boolean).join(" "),
    time: time || "종일",
    local: event.timezone !== hq_timezone,
  };
}

/** 카드에 보이는 남은 일정 수 (오늘 끝난 일정은 따로 맨 끝에) */
const card_limit = 20;

export function UpcomingCard({
  items,
  today,
  status_text,
  on_open,
}: {
  items: UpcomingItem<StoredEvent>[];
  /** 한국 날짜 기준 오늘 (묶음 제목의 날짜·이번 주 경계) */
  today: string;
  status_text: string | null;
  /** 일정 국가 필터가 걸려 있으면 그 국가 이름 */
  on_open: (event: StoredEvent) => void;
}) {
  const remaining = items.filter((item) => item.status !== "ended").length;
  const custom_types = useHomePrefs().value.custom_event_types;
  const [show_all, set_show_all] = useState(false);
  const card_items = [...items.filter((item) => item.status !== "ended").slice(0, card_limit), ...items.filter((item) => item.status === "ended")];

  function group_head(id: GroupId) {
    if (id === later_group) return { label: "이후", date: "", d_day: "" };
    if (id === next_week_group) return { label: "다음 주", date: "", d_day: "" };
    const day = add_days(today, id);
    if (id === 0) return { label: "오늘", date: format_date_ko(day), d_day: "" };
    // 내일에도 D-1 (2026-12-09 담당자 확인: 금요일 D-2부터만 있으면 내일 줄만 오른쪽이 비어 보임)
    if (id === 1) return { label: "내일", date: format_date_ko(day), d_day: d_day_label(1) };
    const { m, d } = parse_date_key(day);
    return { label: `${weekday_names[weekday_of(day)]}요일`, date: `${m}월 ${d}일`, d_day: d_day_label(id) };
  }

  function render_list(list: Item[], full: boolean) {
    return (
      <ul className={`${styles.plain_list} ${styles.up_list} ${full ? "" : styles.scroll_list}`}>
        {group_items(list, today).map((group) => {
          const head = group_head(group.id);
          return (
            <Fragment key={group.id}>
              <li className={styles.up_group} data-today={group.id === 0 || undefined} data-tone={tone_of(group.id)}>
                <span className={styles.up_group_label}>{head.label}</span>
                {head.date && <span className={styles.up_group_date}>{head.date}</span>}
                {head.d_day && <span className={styles.up_group_dday}>{head.d_day}</span>}
              </li>
              {group.rows.map(({ item, part }) => {
                const event = item.event;
                const dated = is_dated(group.id);
                const side = side_of(item, group.id, part);
                // 국가·유형은 줄에 보이지 않고(2026-12-09 담당자: 아랫줄 상세는 없어도 됨) 마우스를 올리거나 눌러서 상세로 확인
                const detail = [event.country_code ? country_name(event.country_code) : "", event_type_label(event.event_type, custom_types), item.status === "ended" ? "종료" : ""].filter(Boolean).join(" · ");
                return (
                  <li key={`${event.id}:${group.id}`} data-tone={tone_of(group.id)}>
                    <button
                      type="button"
                      className={styles.upcoming_row}
                      data-ended={item.status === "ended" || undefined}
                      title={`${event.title} — ${detail}`}
                      onClick={() => {
                        // 전체 보기 창에서 누르면 창을 닫고 일정 상세를 연다
                        if (full) set_show_all(false);
                        on_open(event);
                      }}
                    >
                      {/* 전날부터 이어지는 일정도 띠·글자 색을 따로 두지 않는다 (2026-12-10 담당자 확인: '진행 중' 구분을 없앴으므로) */}
                      <span className={styles.up_dot} aria-hidden="true" />
                      {/* 국가 코드(SG·VN)는 줄에서 뺌 (2026-12-10 담당자 요청: 국가 없는 일정의 줄표(–)가 많고 제목에 나라가 들어 있는 경우가 많음).
                          국가는 마우스 올림·상세에서 확인(이 목록은 캘린더 국가 필터와 상관없이 전체 국가) */}
                      <span className={styles.up_line}>
                        <span className={styles.list_title}>{event.title}</span>
                        {side && <span className={styles.up_side}>{side}</span>}
                        {dated && <span className={styles.up_dday}>{d_day_label(item.days_until_start)}</span>}
                      </span>
                      <span className={styles.sr_only}>{detail}</span>
                    </button>
                  </li>
                );
              })}
            </Fragment>
          );
        })}
      </ul>
    );
  }

  // [전체 보기] 창: 카드와 달리 묶음 없이 D-n 순서로 한 줄씩 쭉 (2026-12-09 담당자 제안). 줄은 칩 · 국가 코드 · 제목 ……… 날짜
  function render_flat(list: Item[]) {
    return (
      <ul className={`${styles.plain_list} ${styles.up_flat}`}>
        {list.map((item) => {
          const event = item.event;
          const chip = chip_of(item);
          const when = when_of(event);
          const detail = [event.country_code ? country_name(event.country_code) : "", event_type_label(event.event_type, custom_types)].filter(Boolean).join(" · ");
          return (
            <li key={event.id}>
              <button
                type="button"
                className={styles.upcoming_row}
                data-ended={item.status === "ended" || undefined}
                title={`${event.title} — ${detail}`}
                onClick={() => {
                  // 창을 닫고 일정 상세를 연다
                  set_show_all(false);
                  on_open(event);
                }}
              >
                <span className={styles.up_chip} data-tone={chip.tone}>{chip.text}</span>
                {/* 국가·유형 글자는 뺌 (2026-12-10 담당자 요청). 국가 코드도 카드와 같게 뺌 — 국가·유형은 마우스 올림·상세에서 */}
                <span className={styles.list_title}>{event.title}</span>
                <span className={styles.sr_only}>{detail}</span>
                <span className={styles.up_flat_when}>
                  {when.date}
                  {when.local && <span className={styles.up_flat_local}>현지</span>}
                </span>
                <span className={styles.up_flat_time} data-all_day={when.time === "종일" || undefined}>{when.time}</span>
              </button>
            </li>
          );
        })}
      </ul>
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
        {/* 일정이 있으면 오른쪽 위에 [전체 보기] (확인할 알림·이어서 할 작업 카드와 같은 모양) */}
        {!status_text && items.length > 0 && (
          <div className={styles.card_actions}>
            {!status_text && items.length > 0 && (
              <button type="button" className={styles.link_button} onClick={() => set_show_all(true)}>전체 보기</button>
            )}
          </div>
        )}
      </div>
      {status_text ? (
        <EmptyState title={status_text.split(" · ")[0]} sub={status_text.split(" · ")[1]} />
      ) : items.length === 0 ? (
        <EmptyState
          title="다가오는 일정 없음"
          sub="캘린더에 등록하면 여기에 표시"
        />
      ) : (
        render_list(card_items, false)
      )}
      {show_all && (
        <HomeDialog
          // 기본 폭(480px) 창. 카드(날짜별 묶음)와 달리 D-n 순서의 한 줄 목록
          title={`다가오는 일정 전체${remaining > 0 ? ` (${remaining}건)` : ""}`}
          on_close={() => set_show_all(false)}
        >
          {render_flat(items)}
        </HomeDialog>
      )}
    </section>
  );
}
