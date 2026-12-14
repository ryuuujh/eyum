import { d_day_label, diff_days } from "./home_time";

export type FoodFair = {
  name: string;
  code: string;
  city: string;
  start: string;
  end: string;
  source: "aT 참가계획" | "기업마당 행사정보" | "박람회 주최사";
  url: string;
  tentative?: boolean;
};

export type FairNotice = {
  source: "기업마당" | "aT" | "중소기업 해외전시포털" | "KOTRA";
  title: string;
  category: "참가 모집" | "홍보 지원";
  agency: string;
  summary: string;
  period: string;
  start?: string;
  deadline: string | null;
  // aT는 한국 시각으로 접수 시작·종료 시각까지 제공한다.
  opens_at?: number;
  closes_at?: number;
  stale?: boolean;
  url: string;
};

export type FairFeed = {
  fairs: FoodFair[];
  notices: FairNotice[];
  // 출처별 마지막 성공 시각. 장애 시 이전 조회 결과와 빈 결과를 구분한다.
  schedule_status: string;
  notice_status: string;
  schedule_checked: string | null;
  notice_checked: string | null;
};

// 개최일을 정정해도 바뀌지 않는 정보. 이름에 적힌 회차는 남겨 둔다.
export function fair_series_key(item: FoodFair) {
  const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const name = normalize(item.name)
    .replace("월드푸드이스탄불", "worldfoodistanbul").replace("파리스낵쇼", "snackshowparis");
  return [item.code, normalize(item.city), name].join("/");
}

// 실제 표시하는 각 회차는 여전히 기간까지 비교해 독립적으로 선택할 수 있게 한다.
export function fair_id(item: FoodFair) {
  return [fair_series_key(item), item.start, item.end].join("/");
}

export function fair_day(today: string, start: string) {
  return start < today ? "진행 중" : d_day_label(diff_days(today, start));
}

export function is_fair_soon(today: string, date: string) {
  const days = diff_days(today, date);
  return days >= 0 && days <= 7;
}

export function fair_period(start: string, end: string, full = false) {
  const first = full ? start.replaceAll("-", ".") : start.slice(5).replace("-", "/");
  if (start === end) return first;
  const last = full ? end.replaceAll("-", ".") : end.slice(5).replace("-", "/");
  return first + " ~ " + last;
}

// 자정을 넘기거나 서버가 이전 결과를 반환해도 이미 끝난 행은 표시하지 않는다.
export function active_fairs(fairs: FoodFair[], today: string) {
  return fairs.filter((item) => item.end >= today)
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name, "ko"));
}

export function active_notices(notices: FairNotice[], today: string, now = Date.now()) {
  return notices.filter((item) =>
    (!item.start || item.start <= today) && (!item.deadline || item.deadline >= today) &&
    (item.opens_at === undefined || item.opens_at <= now) && (item.closes_at === undefined || item.closes_at > now))
    .sort((a, b) => (a.deadline ?? "상시").localeCompare(b.deadline ?? "상시", "ko"));
}
