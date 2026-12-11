// HOME 날짜·시간 계산. cursor_test HOME(datetime.ts · calendar.ts · events.ts)의 검증된 로직을 옮겨 왔다.
// 외부 API 없이 Intl + IANA 시간대만 쓴다. 날짜 키(YYYY-MM-DD)는 시간대와 무관한 달력 날짜로 다룬다.
import { hq_timezone, is_event_type, type EventTypeId } from "./home_constants";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

// ---------------- 시간대 ----------------

/** 그 순간 해당 시간대의 UTC 오프셋(분). 서머타임 자동 반영 */
export function offset_minutes(time_zone: string, at: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: time_zone, timeZoneName: "longOffset" }).formatToParts(at);
  const name = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? 0));
}

/** 지금 서머타임 중인지 */
export function is_dst(time_zone: string, at: Date = new Date()) {
  const year = at.getUTCFullYear();
  const jan = offset_minutes(time_zone, new Date(Date.UTC(year, 0, 1)));
  const jul = offset_minutes(time_zone, new Date(Date.UTC(year, 6, 1)));
  if (jan === jul) return false;
  return offset_minutes(time_zone, at) === Math.max(jan, jul);
}

export function date_key_in_zone(at: Date, time_zone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 한국 시간 기준 오늘 */
export function today_key(at: Date = new Date()) {
  return date_key_in_zone(at, hq_timezone);
}

export function format_clock(at: Date, time_zone: string) {
  return new Intl.DateTimeFormat("ko-KR", { timeZone: time_zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
}

/**
 * 그 시간대의 지금이 하루 중 언제인지 (현지 시각에서 바로 나오는 사실만. '업무 중'처럼 알 수 없는 것은 말하지 않는다, 2026-12-09).
 * 토·일은 '주말', 평일은 새벽(0~6시) · 아침(6~9시) · 낮(9~18시) · 저녁(18~22시) · 밤(22~24시).
 * tone: 화면 색 — day(평일 낮, 초록) · edge(아침·저녁, 주황) · off(새벽·밤·주말, 회색)
 */
export function day_part(at: Date, time_zone: string): { label: string; tone: "day" | "edge" | "off" } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: time_zone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  if (["Sat", "Sun"].includes(get("weekday"))) return { label: "주말", tone: "off" };
  const hour = Number(get("hour"));
  const label = hour < 6 ? "새벽" : hour < 9 ? "아침" : hour < 18 ? "낮" : hour < 22 ? "저녁" : "밤";
  return { label, tone: label === "낮" ? "day" : label === "아침" || label === "저녁" ? "edge" : "off" };
}

/** "한국보다 8시간 느림" / "한국과 같음" (기준 시간대는 서울이지만 화면 칸 이름이 나라라 '한국', 2026-12-10 담당자 요청) */
export function diff_from_seoul(time_zone: string, at: Date = new Date()) {
  const diff = offset_minutes(time_zone, at) - offset_minutes(hq_timezone, at);
  if (diff === 0) return "한국과 같음";
  const abs = Math.abs(diff);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  const text = minutes ? `${hours}시간 ${minutes}분` : `${hours}시간`;
  return diff < 0 ? `한국보다 ${text} 느림` : `한국보다 ${text} 빠름`;
}

/** 좁은 칸용 짧은 시차: "−1h" / "+2h" / "−3.5h" (한국과 같으면 "" — 시각 띠는 그 자리에 '같음'을 씀). 한 줄 칸에 '1시간 느림'이 들어갈 자리가 없어 씀 */
export function diff_short(time_zone: string, at: Date = new Date()) {
  const diff = offset_minutes(time_zone, at) - offset_minutes(hq_timezone, at);
  if (diff === 0) return "";
  return `${diff < 0 ? "−" : "+"}${Math.round((Math.abs(diff) / 60) * 100) / 100}h`;
}

export function is_valid_time_zone(time_zone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: time_zone });
    return true;
  } catch {
    return false;
  }
}

// ---------------- 날짜 키 ----------------

export function parse_date_key(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

export function to_date_key(y: number, m: number, d: number) {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}

export function add_days(key: string, days: number) {
  const { y, m, d } = parse_date_key(key);
  return to_date_key(y, m, d + days);
}

/**
 * 여러 날 시간 일정을 '날마다 같은 시간'으로 볼지 (2026-12-10, PR #51 3차 검토).
 * 끝 시간이 시작보다 늦을 때만(예: 12/10~12/12 12:00~13:00 박람회) 날마다 그 시간. 끝 시간이 시작과 같거나 이르면
 * (예: 12/11 14:00 출발 ~ 12/13 11:00 도착) 첫날 시작부터 마지막 날 끝까지 이어지는 일정
 */
export function is_daily_time(event: { start_date: string; end_date: string; all_day: boolean; start_time: string | null; end_time: string | null }) {
  return event.start_date !== event.end_date && !event.all_day && Boolean(event.start_time) && Boolean(event.end_time) && (event.end_time ?? "") > (event.start_time ?? "");
}

/**
 * 다가오는 일정 카드에서 여러 날 시간 일정의 그날 오른쪽 시간. 날마다 같은 시간이면 '12:00~13:00',
 * 이어지는 일정이면 첫날 '14:00~' · 마지막 날 '~11:00' · 가운데 날 빈칸. 종일은 빈칸
 */
export function multiday_day_time(event: { start_date: string; end_date: string; all_day: boolean; start_time: string | null; end_time: string | null }, part: "first" | "middle" | "last") {
  if (event.all_day || !event.start_time) return "";
  if (is_daily_time(event)) return `${event.start_time}~${event.end_time}`;
  if (part === "first") return `${event.start_time}~`;
  if (part === "last") return event.end_time ? `~${event.end_time}` : "";
  return "";
}

/**
 * 일정 상세의 'HH:MM ~ HH:MM'. 시작 날짜가 기준 날짜(상세 위 '날짜' 줄)와 다르면 시작 앞에 날짜를 붙인다.
 * 날마다 같은 시간(daily)이면 끝나는 날짜 없이 '12:00 ~ 13:00'(기간은 위 '날짜' 줄), 아니면 끝나는 날이 다를 때 끝 앞에 날짜
 * ('14:00 ~ 12월 13일 (일) 11:00', 시차로 자정을 넘긴 하루 일정도)
 */
export function time_range_text(start_date: string, start_time: string, end_date: string, end_time: string, base_date: string, daily: boolean) {
  const start = start_date === base_date ? start_time : `${format_date_ko(start_date)} ${start_time}`;
  if (daily) return `${start} ~ ${end_time}`;
  const end = end_date === start_date ? end_time : `${format_date_ko(end_date)} ${end_time}`;
  return `${start} ~ ${end}`;
}

/** b - a (일) */
export function diff_days(a: string, b: string) {
  const pa = parse_date_key(a);
  const pb = parse_date_key(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86_400_000);
}

export function weekday_of(key: string) {
  const { y, m, d } = parse_date_key(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "12월 9일 (화)" */
export function format_date_ko(key: string, with_year = false) {
  const { y, m, d } = parse_date_key(key);
  const base = `${m}월 ${d}일 (${weekdays[weekday_of(key)]})`;
  return with_year ? `${y}년 ${base}` : base;
}

export function format_range(start: string, end: string) {
  return start === end ? format_date_ko(start) : `${format_date_ko(start)} ~ ${format_date_ko(end)}`;
}

export function format_date_time_ko(iso: string) {
  const at = new Date(iso);
  return `${format_date_ko(date_key_in_zone(at, hq_timezone))} ${format_clock(at, hq_timezone)}`;
}

/** 특정 시간대의 벽시계 시각을 실제 순간으로 */
export function zoned_wall_time_to_utc(date_key: string, time: string, time_zone: string) {
  const { y, m, d } = parse_date_key(date_key);
  const [hh, mm] = time.split(":").map(Number);
  const as_utc = Date.UTC(y, m - 1, d, hh, mm);
  let ts = as_utc - offset_minutes(time_zone, new Date(as_utc)) * 60_000;
  ts = as_utc - offset_minutes(time_zone, new Date(ts)) * 60_000;
  return new Date(ts);
}

/** 현지 시각 → "12월 9일 (화) 17:00" (한국 시간) */
export function to_seoul_text(date_key: string, time: string, time_zone: string) {
  // 날짜·시간을 아직 다 입력하지 않았으면(예: 시작일을 지운 중) 계산하지 않는다
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date_key) || !/^\d{2}:\d{2}$/.test(time) || !is_valid_time_zone(time_zone)) return "";
  const instant = zoned_wall_time_to_utc(date_key, time, time_zone);
  if (Number.isNaN(instant.getTime())) return "";
  return `${format_date_ko(date_key_in_zone(instant, hq_timezone))} ${format_clock(instant, hq_timezone)}`;
}

/**
 * 캘린더·날짜 목록·다가오는 일정에 보여 줄 모양: 현지 시간으로 넣은 시간 일정은 한국 날짜·시간으로 바꾼 사본
 * (예: 텍사스 12/6 20:00 ~ 21:00 → 한국 12/7 11:00 ~ 12:00). 저장 값은 그대로이고 상세·수정은 원래 일정을 쓴다.
 * 종일 일정은 '그 나라의 그날'이 핵심이라 입력한 날짜 그대로(한국 시간으로 바꾸면 하루가 이틀에 걸침). 한국 시간 일정도 그대로.
 */
export function to_korea_view<
  T extends { start_date: string; end_date: string; all_day: boolean; start_time: string | null; end_time: string | null; timezone: string; timezone_place?: string | null },
>(event: T): T {
  if (event.all_day || event.timezone === hq_timezone || !event.start_time || !event.end_time) return event;
  if (!/^\d{2}:\d{2}$/.test(event.start_time) || !/^\d{2}:\d{2}$/.test(event.end_time) || !is_valid_time_zone(event.timezone)) return event;
  const start = zoned_wall_time_to_utc(event.start_date, event.start_time, event.timezone);
  const end = zoned_wall_time_to_utc(event.end_date, event.end_time, event.timezone);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return event;
  return {
    ...event,
    start_date: date_key_in_zone(start, hq_timezone),
    end_date: date_key_in_zone(end, hq_timezone),
    start_time: format_clock(start, hq_timezone),
    end_time: format_clock(end, hq_timezone),
    timezone: hq_timezone,
    timezone_place: null,
  };
}

// ---------------- 월간 캘린더 ----------------

export type MonthRef = { year: number; month: number };

export function month_of(key: string): MonthRef {
  const { y, m } = parse_date_key(key);
  return { year: y, month: m };
}

export function shift_month({ year, month }: MonthRef, delta: number): MonthRef {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function month_distance(from: MonthRef, to: MonthRef) {
  return (to.year - from.year) * 12 + (to.month - from.month);
}

/** 일요일 시작 주 단위 격자 (4~6주) */
export function build_month_grid({ year, month }: MonthRef) {
  const first = to_date_key(year, month, 1);
  const grid_start = add_days(first, -weekday_of(first));
  const last = to_date_key(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate());
  const weeks: string[][] = [];
  let cursor = grid_start;
  while (diff_days(cursor, last) >= 0) {
    const week: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      week.push(cursor);
      cursor = add_days(cursor, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export type SpanLike = { id: string; start_date: string; end_date: string; all_day?: boolean; start_time?: string | null };

export type WeekSegment<T extends SpanLike> = {
  event: T;
  start_col: number;
  span: number;
  lane: number;
  continues_before: boolean;
  continues_after: boolean;
};

/** 하루 안에 끝나는 시간 일정 (캘린더에서 막대가 아니라 '● 10:00 제목'으로 보이는 것) */
function is_timed_single(event: SpanLike) {
  return event.all_day === false && event.start_date === event.end_date;
}

/** 한 주 안의 일정 막대 배치. 여러 날 일정은 이어진 막대 하나, 겹치면 아래 줄로.
 *  하루 안의 시간 일정은 그날의 막대(종일·여러 날)보다 항상 아래, 시작 시간 순서 (2026-12-09 담당자 요청: 날마다 위아래가 섞이지 않게) */
export function layout_week<T extends SpanLike>(week: string[], events: T[]): WeekSegment<T>[] {
  const week_start = week[0];
  const week_end = week[6];
  const in_week = events.filter((event) => event.start_date <= week_end && event.end_date >= week_start);
  const bars = in_week
    .filter((event) => !is_timed_single(event))
    .sort((a, b) => {
      if (a.start_date !== b.start_date) return a.start_date < b.start_date ? -1 : 1;
      return diff_days(b.start_date, b.end_date) - diff_days(a.start_date, a.end_date);
    });
  const lane_ends: number[] = [];
  // 날짜(열)마다 막대가 차지한 가장 아래 줄 다음 줄: 시간 일정은 여기부터 쌓는다
  const next_lane = [0, 0, 0, 0, 0, 0, 0];
  const placed = bars.map((event) => {
    const start = event.start_date < week_start ? week_start : event.start_date;
    const end = event.end_date > week_end ? week_end : event.end_date;
    const start_col = diff_days(week_start, start);
    const end_col = diff_days(week_start, end);
    let lane = lane_ends.findIndex((lane_end) => lane_end < start_col);
    if (lane === -1) {
      lane = lane_ends.length;
      lane_ends.push(end_col);
    } else {
      lane_ends[lane] = end_col;
    }
    for (let col = start_col; col <= end_col; col += 1) next_lane[col] = Math.max(next_lane[col], lane + 1);
    return {
      event,
      start_col,
      span: end_col - start_col + 1,
      lane,
      continues_before: event.start_date < week_start,
      continues_after: event.end_date > week_end,
    };
  });
  const timed = in_week
    .filter(is_timed_single)
    .sort((a, b) => {
      if (a.start_date !== b.start_date) return a.start_date < b.start_date ? -1 : 1;
      const a_time = a.start_time ?? "";
      const b_time = b.start_time ?? "";
      return a_time < b_time ? -1 : a_time > b_time ? 1 : 0;
    })
    .map((event) => {
      const col = diff_days(week_start, event.start_date);
      const lane = next_lane[col];
      next_lane[col] += 1;
      return { event, start_col: col, span: 1, lane, continues_before: false, continues_after: false };
    });
  return [...placed, ...timed];
}

/** 표시 줄 수를 넘는 일정 개수 (날짜별) */
export function hidden_count_by_day<T extends SpanLike>(segments: WeekSegment<T>[], max_lanes: number) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const segment of segments) {
    if (segment.lane < max_lanes) continue;
    for (let col = segment.start_col; col < segment.start_col + segment.span; col += 1) counts[col] += 1;
  }
  return counts;
}

/** 그 날짜에 걸친 일정 (시작일 → 시간 순) */
export function events_on<T extends SpanLike & { start_time: string | null }>(events: T[], day: string) {
  return events
    .filter((event) => event.start_date <= day && event.end_date >= day)
    .sort((a, b) => (a.start_date !== b.start_date ? (a.start_date < b.start_date ? -1 : 1) : (a.start_time ?? "") < (b.start_time ?? "") ? -1 : 1));
}

// ---------------- 일정 입력 검증 ----------------

export type EventInput = {
  title: string;
  event_type: EventTypeId;
  start_date: string;
  end_date: string;
  all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  timezone: string;
  /** 현지 시간대로 넣을 때 고른 지역 이름 (예: 텍사스). 나라 안 시각이 하나거나 한국 시간이면 null */
  timezone_place?: string | null;
  country_code: string | null;
  memo: string;
};

export type EventErrors = Partial<Record<keyof EventInput, string>>;

const date_re = /^\d{4}-\d{2}-\d{2}$/;
const time_re = /^\d{2}:\d{2}$/;

export function validate_event(input: EventInput): EventErrors {
  const errors: EventErrors = {};
  const title = input.title.trim();
  if (!title) errors.title = "일정 제목을 입력해 주세요.";
  else if (title.length > 200) errors.title = "제목은 200자 이내로 입력해 주세요.";
  if (!is_event_type(input.event_type)) errors.event_type = "일정 유형을 선택해 주세요.";
  if (!date_re.test(input.start_date)) errors.start_date = "시작 날짜를 입력해 주세요.";
  if (!date_re.test(input.end_date)) errors.end_date = "종료 날짜를 입력해 주세요.";
  if (!errors.start_date && !errors.end_date && input.end_date < input.start_date) {
    errors.end_date = "종료일은 시작일보다 빠를 수 없습니다.";
  }
  if (!input.all_day) {
    if (!input.start_time || !time_re.test(input.start_time)) errors.start_time = "시작 시간을 입력해 주세요.";
    if (!input.end_time || !time_re.test(input.end_time)) errors.end_time = "종료 시간을 입력해 주세요.";
    if (!errors.start_time && !errors.end_time && !errors.start_date && !errors.end_date) {
      if (`${input.end_date}T${input.end_time}` <= `${input.start_date}T${input.start_time}`) {
        errors.end_time = "종료 시간은 시작 시간보다 늦어야 합니다.";
      }
    }
    if (!is_valid_time_zone(input.timezone)) errors.timezone = "올바른 시간대를 선택해 주세요.";
  }
  if (input.memo.length > 5000) errors.memo = "상세 메모는 5000자 이내로 입력해 주세요.";
  return errors;
}

// ---------------- 다가오는 일정 ----------------

/** ended: 오늘(한국 날짜) 끝난 시간 일정. 오늘 밤 12시까지 "종료"로 남긴다 */
export type UpcomingStatus = "ongoing" | "today" | "upcoming" | "ended";
export type UpcomingItem<T extends SpanLike> = {
  event: T;
  status: UpcomingStatus;
  days_until_start: number;
  days_until_end: number;
};

type TimedSpan = SpanLike & { all_day?: boolean; start_time?: string | null; end_time?: string | null; timezone?: string };

/**
 * 일정의 실제 시작·끝 시각과, 그 시각의 한국 날짜.
 * - 시간 일정: 입력한 현지 시간대(예: 파리)의 시작·종료 시각
 * - 종일 일정: 종료일 다음 날 0시(일정 시간대 기준)에 끝남
 */
function event_span(event: TimedSpan) {
  const zone = event.timezone && is_valid_time_zone(event.timezone) ? event.timezone : hq_timezone;
  if (!event.all_day && event.start_time && event.end_time && time_re.test(event.start_time) && time_re.test(event.end_time)) {
    const start = zoned_wall_time_to_utc(event.start_date, event.start_time, zone);
    const end = zoned_wall_time_to_utc(event.end_date, event.end_time, zone);
    return { end, start_key: date_key_in_zone(start, hq_timezone), end_key: date_key_in_zone(end, hq_timezone) };
  }
  return { end: zoned_wall_time_to_utc(add_days(event.end_date, 1), "00:00", zone), start_key: event.start_date, end_key: event.end_date };
}

/**
 * 끝나지 않은 일정(진행 중 포함)을 오늘 기준 가까운 순으로.
 * 끝났는지는 날짜가 아니라 일정의 현지 종료 시각으로 판단한다
 * (예: 파리 12/1 20:00 미팅은 한국 12/2 04:00이므로, 한국 날짜가 12/2로 바뀌어도 끝나기 전까지 남는다).
 * 오늘·D-day는 시작 시각을 한국 날짜로 바꿔 센다. 진행 중인 여러 날 일정은 오늘 시작한 것으로 보고, 같으면 먼저 끝나는 일정 우선.
 * 오늘 끝난 시간 일정(예: 10:00~11:00 미팅)은 바로 빼지 않고 오늘 밤까지 "종료"로 남겨, 오늘 무엇이 있었는지 보이게 한다.
 * 끝난 일정은 개수 한도(limit)를 쓰지 않고 목록 맨 끝에 따로 붙인다(최근에 끝난 것부터, 최대 limit건).
 * 그래서 오늘 끝난 일정이 많아도 아직 남은 일정(내일 일정 등)이 밀려나지 않는다 (PR #24 리뷰).
 */
export function select_upcoming<T extends TimedSpan>(events: T[], today: string, now: Date = new Date(), limit = 20): UpcomingItem<T>[] {
  const rows = events
    .flatMap((event) => {
      if (!date_re.test(event.start_date) || !date_re.test(event.end_date)) return [];
      const span = event_span(event);
      if (Number.isNaN(span.end.getTime())) return [];
      const ended = span.end.getTime() <= now.getTime();
      // 끝난 일정은 끝난 날(한국 날짜)이 오늘일 때만 남긴다
      if (ended && span.end_key !== today) return [];
      return [{ event, span, ended }];
    })
    .map(({ event, span, ended }) => ({
      event,
      start_key: span.start_key,
      end_key: span.end_key,
      end_at: span.end.getTime(),
      status: (ended ? "ended" : span.start_key < today ? "ongoing" : span.start_key === today ? "today" : "upcoming") as UpcomingStatus,
      days_until_start: Math.max(0, diff_days(today, span.start_key)),
      days_until_end: Math.max(0, diff_days(today, span.end_key)),
    }));
  // 그날 시작하는 시간 일정은 "10:00" 같은 시작 시간(글자 순서 = 시간 순서), 종일·전날부터 이어지는 일정은 그 뒤로 가도록 "~"
  const clock_rank = (row: (typeof rows)[number]) => (row.status !== "ongoing" && !row.event.all_day && row.event.start_time ? row.event.start_time : "~");
  // 아직 남은 일정: 진행 중은 오늘 시작한 것으로 보고 가까운 순, 같은 날이면 먼저 끝나는 일정 우선. 한도(limit)는 이 일정들만 쓴다
  const active = rows
    .filter((row) => row.status !== "ended")
    .sort((a, b) => {
      const ka = a.status === "ongoing" ? today : a.start_key;
      const kb = b.status === "ongoing" ? today : b.start_key;
      if (ka !== kb) return ka < kb ? -1 : 1;
      // 같은 날 안에서는 시간이 정해진 일정이 위(시작 시간 순), 종일·이어지는 일정은 그 아래 (2026-12-10 담당자 요청)
      const ta = clock_rank(a);
      const tb = clock_rank(b);
      if (ta !== tb) return ta < tb ? -1 : 1;
      return a.end_key < b.end_key ? -1 : a.end_key > b.end_key ? 1 : 0;
    })
    .slice(0, limit);
  // 오늘 끝난 일정: 한도와 따로, 목록 맨 끝에 최근에 끝난 것부터
  const ended = rows
    .filter((row) => row.status === "ended")
    .sort((a, b) => b.end_at - a.end_at)
    .slice(0, limit);
  return [...active, ...ended].map(({ event, status, days_until_start, days_until_end }) => ({ event, status, days_until_start, days_until_end }));
}

export function d_day_label(days: number) {
  if (days === 0) return "D-Day";
  return days > 0 ? `D-${days}` : `D+${-days}`;
}
