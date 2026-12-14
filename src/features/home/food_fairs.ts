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

type NoticeSource = {
  source: "기업마당" | "aT" | "중소기업 해외전시포털" | "KOTRA";
  title: string;
  category: "참가 모집" | "홍보 지원";
  agency: string;
  summary: string;
  period: string;
  start?: string;
  deadline: string | null;
  // 원문이 한국 시각으로 접수 시작·종료 시각까지 제공한 경우에만 쓴다.
  opens_at?: number;
  closes_at?: number;
  stale?: boolean;
  url: string;
};

export type FairNotice = NoticeSource & {
  // 정상 조회한 같은 모집 중 마감 정보가 다른 원문. 별도의 공고로 집계하지 않는다.
  other_sources?: NoticeSource[];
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

export function notice_window(item: NoticeSource, today: string, now: number) {
  if ((item.start && item.start > today) || (item.opens_at !== undefined && item.opens_at > now)) return "접수 전";
  if ((item.deadline && item.deadline < today) || (item.closes_at !== undefined && item.closes_at <= now)) return "마감";
  return "기간 내";
}

function notice_name(title: string) {
  return title.toLowerCase().replace(/^\[모집공고[^\]]*\]/, "").replace(/(20\d\d)년/g, "$1")
    .replace(/\(농식품 수출지원사업 모집\)/g, "").replace(/[^a-z0-9가-힣]/g, "")
    .replace(/(?:참가|참여)?(?:업체|기업|사)?모집(?:공고|안내)?/g, "");
}

// 주관처 두 곳은 같은 전시라도 별도의 신청 창구일 수 있다. 기업마당 재게시본만 비교한다.
function same_application(a: FairNotice, b: FairNotice) {
  if ((a.source === "기업마당") === (b.source === "기업마당")) return false;
  return a.category === b.category && notice_name(a.title) === notice_name(b.title) &&
    ((a.deadline !== null && a.deadline === b.deadline) || (a.start !== undefined && a.start === b.start));
}

export function merge_notices(notices: FairNotice[]) {
  const by_url = new Map<string, FairNotice>();
  for (const item of notices) {
    const previous = by_url.get(item.url);
    if (!previous || previous.stale || !item.stale) by_url.set(item.url, item);
  }
  // 마감이 연장된 최신 공고를 이전 원문이 지우지 않도록 최신 여부를 먼저 비교한다.
  const unique = [...by_url.values()];
  const fresh = unique.filter((item) => !item.stale);
  const preferred = unique.filter((item) => !item.stale || !fresh.some((other) => same_application(item, other)));
  return preferred.filter((item) => item.source !== "기업마당" ||
    !preferred.some((other) => same_application(item, other)));
}

export function active_notices(notices: FairNotice[], today: string, now = Date.now()) {
  return notices.filter((item) => notice_window(item, today, now) === "기간 내")
    .sort((a, b) => (a.deadline ?? "상시").localeCompare(b.deadline ?? "상시", "ko"));
}

export function visible_notices(notices: FairNotice[], today: string, now = Date.now()): FairNotice[] {
  // 창을 열어 둔 사이 대표 공고가 마감돼도 남은 원문으로 다시 판단할 수 있게 한다.
  const sources = notices.flatMap(({ other_sources, ...source }) => [source, ...(other_sources ?? [])]);
  const visible = merge_notices(active_notices(sources, today, now));

  // 기간 밖의 원문은 마감 정보 대조에만 쓴다. 이전 자료는 정상 조회한 기한과 섞지 않는다.
  const fresh = [...new Map(sources.filter((item) => !item.stale).map((item) => [item.url, item])).values()];
  return visible.map((item) => {
    if (item.stale) return item;
    const other_sources = fresh.filter((other) => same_application(item, other) &&
      (item.deadline !== other.deadline || item.closes_at !== other.closes_at));
    return other_sources.length ? { ...item, other_sources } : item;
  });
}
