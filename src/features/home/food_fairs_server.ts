import "server-only";
import { diff_days, today_key } from "./home_time";
import { active_fairs, active_notices, fair_id, fair_series_key, type FairFeed, type FairNotice, type FoodFair } from "./food_fairs";
import { bizinfo, find_plans, notice_url, organizer_period, parse_event, parse_notice, parse_plan, plan_download } from "./fair_sources";
import { load_at_notices, load_kotra_notices, load_sme_notices, merge_notices, type NoticeBatch, type NoticeChecks } from "./fair_notices";

// 2026-12-14 주최사에서 확인한 일정. 해당 출처를 못 읽을 때만 기한이 남은 항목을 보완한다.
const istanbul: FoodFair = {
  name: "월드푸드 이스탄불", code: "TR", city: "이스탄불", start: "2026-12-15", end: "2026-12-18",
  source: "박람회 주최사", url: "https://worldfood-istanbul.com/en",
};
const paris: FoodFair = {
  name: "파리 스낵쇼", code: "FR", city: "파리", start: "2027-03-24", end: "2027-03-25",
  source: "박람회 주최사", url: "https://www.snackshow.com/fr-fr/infos-pratiques.html",
};
const plan_backup: FoodFair[] = [
  { name: "ANUGA SELECT IBERICA", code: "ES", city: "마드리드", start: "2027-02-16", end: "2027-02-18",
    source: "박람회 주최사", url: "https://www.ifema.es/anuga-select-iberica/preguntas-frecuentes" },
  { name: "PROD EXPO", code: "RU", city: "모스크바", start: "2027-03-01", end: "2027-03-04",
    source: "박람회 주최사", url: "https://www.prod-expo.ru/en/" },
  { name: "NPEW", code: "US", city: "애너하임", start: "2027-03-03", end: "2027-03-05",
    source: "박람회 주최사", url: "https://www.expowest.com/" },
];

const endpoints = {
  notices: "https://apis.data.go.kr/1421000/bizinfo/pblancBsnsService",
  events: "https://apis.data.go.kr/B554618/bizinfo/eventService",
};

class BizinfoAccessError extends Error {}

async function read_source(url: URL, max_bytes: number, signal = AbortSignal.timeout(12000)) {
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal });
  if (url.hostname === "apis.data.go.kr" && (response.status === 401 || response.status === 403)) {
    throw new BizinfoAccessError();
  }
  if (!response.ok || !response.body) throw new Error("박람회 출처 응답 실패");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max_bytes) {
      await reader.cancel();
      throw new Error("박람회 자료 용량 초과");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function load_bizinfo<T>(kind: keyof typeof endpoints, parse: (row: Record<string, unknown>) => T | null) {
  const key = process.env.DATA_GO_KR_API_KEY?.trim();
  if (!key) throw new Error("공공데이터포털 키 미설정");
  const rows: T[] = [];
  let count = 0;
  const url = new URL(endpoints[kind]);
  url.search = new URLSearchParams({ serviceKey: decodeURIComponent(key), dataType: "json", numOfRows: "1500" }).toString();
  for (let page = 1; page <= 10; page++) {
    url.searchParams.set("pageNo", String(page));
    const data = JSON.parse((await read_source(url, 24_000_000)).toString("utf8")).response;
    const total = Number(data?.body?.totalCount);
    if (data?.header?.resultCode !== "00" || !Number.isInteger(total) || total < 0) throw new Error("기업마당 응답 오류");
    if (total === 0) return [];
    const items = data.body.items?.item;
    const batch = Array.isArray(items) ? items : [items];
    if (!batch.length || !batch.every((item) => item && typeof item === "object")) throw new Error("기업마당 목록 누락");
    for (const raw of batch) {
      const row = parse(raw);
      if (row) rows.push(row);
    }
    count += batch.length;
    if (count >= total) return rows;
  }
  throw new Error("기업마당 페이지 한도 초과");
}

async function load_plan(year: number, id: string) {
  const url = notice_url(id);
  const html = await read_source(new URL(url), 2_000_000);
  const bytes = await read_source(plan_download(html.toString("utf8")), 12_000_000);
  if (bytes.toString("ascii", 0, 5) !== "%PDF-") throw new Error("PDF 형식 오류");
  const { extractText } = await import("unpdf");
  const { text } = await extractText(new Uint8Array(bytes), { mergePages: false });
  return parse_plan(text, year, url);
}

async function load_plans() {
  // 연간계획은 참가 모집이 끝난 뒤에도 유효하다. 마감 공고까지 검색해 새 연도 공고를 찾는다.
  const url = new URL("/sii/siia/selectSIIA200View.do", bizinfo);
  url.search = new URLSearchParams({
    schEndAt: "Y", condition: "searchPblancNm", condition1: "AND", keyword: "국제식품박람회", rows: "30", cpage: "1",
  }).toString();
  const html = await read_source(url, 2_000_000);
  const plans = find_plans(html.toString("utf8"), Number(today_key().slice(0, 4)));
  if (!plans.size) throw new Error("연간계획 없음");
  const results = await Promise.allSettled([...plans].map(([year, id]) => load_plan(year, id)));
  const fairs = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (!fairs.length) throw new Error("연간계획 읽기 실패");
  return { fairs, partial: results.some((result) => result.status === "rejected") };
}

const hour = 3_600_000;
const notice_ttl = 6 * hour;
const retention_factor = 4;

// 서버 프로세스별로 출처마다 한 번만 요청한다. 실패한 출처만 짧게 재시도를 늦춘다.
export function cached_source<T>(load: () => Promise<T>, ttl: number, incomplete?: (data: T) => boolean) {
  let saved: { data: T; checked: number } | undefined;
  let failure: "access" | "other" | undefined;
  let retry_after = 0;
  let pending: Promise<void> | undefined;
  return async () => {
    if (Date.now() >= retry_after) {
      pending ??= load().then((data) => {
        saved = { data, checked: Date.now() };
        failure = undefined;
        retry_after = saved.checked + (incomplete?.(data) ? 10 * 60_000 : ttl);
      }).catch((error) => {
        // 외부 오류에는 인증키가 포함된 URL이 있을 수 있어 응답·로그로 전달하지 않는다.
        failure = error instanceof BizinfoAccessError ? "access" : "other";
        retry_after = Date.now() + 10 * 60_000;
      }).finally(() => { pending = undefined; });
      await pending;
    }
    const access_denied = failure === "access";
    if (!saved || Date.now() - saved.checked >= ttl * retention_factor) return { data: null, checked: null, stale: true, access_denied };
    return { data: saved.data, checked: new Date(saved.checked).toISOString(),
      stale: !!failure || Date.now() - saved.checked >= ttl, access_denied };
  };
}

const get_plans = cached_source(load_plans, 24 * hour);
const get_events = cached_source(() => load_bizinfo("events", parse_event), 6 * hour);
const get_istanbul = cached_source(() => load_organizer("istanbul", istanbul), 24 * hour);
const get_paris = cached_source(() => load_organizer("paris", paris), 24 * hour);

type SavedNotice = { item: FairNotice; checked: number };
type NoticeLoader = (read: (url: URL) => Promise<string>, today: string, checks: NoticeChecks) => Promise<NoticeBatch>;

function notice_cache(load: NoticeLoader) {
  const previous = new Map<string, SavedNotice>();
  return cached_source(async () => {
    // 한 출처의 모든 페이지와 상세 요청이 동일한 제한 시간을 공유한다.
    const signal = AbortSignal.timeout(12_000);
    const checks: NoticeChecks = { complete: false, resolved: new Map(), failed: new Set() };
    const batch = await load(async (url) => (await read_source(url, 2_000_000, signal)).toString("utf8"), today_key(), checks);
    const now = Date.now();
    const retained: SavedNotice[] = [];
    // 목록이 완전하면 상세 실패 건만, 페이지가 빠졌으면 확인하지 못한 건만 보완한다.
    // 정상적으로 제외되거나 사라진 공고는 지우고, 재시도 시점에 이전 공고의 수명을 늘리지 않는다.
    if (!batch.partial) previous.clear();
    for (const [key, saved] of previous) {
      if (checks.resolved.has(key) || (checks.complete && !checks.failed.has(key)) ||
          now - saved.checked >= notice_ttl * retention_factor) previous.delete(key);
      else retained.push(saved);
    }
    for (const [key, item] of checks.resolved) {
      if (item) previous.set(key, { item, checked: now });
    }
    return { ...batch, retained };
  }, notice_ttl, (data) => data.partial);
}

const notice_sources: Record<FairNotice["source"], ReturnType<typeof notice_cache>> = {
  "기업마당": notice_cache(async () => ({ items: await load_bizinfo("notices", parse_notice), partial: false })),
  "aT": notice_cache(load_at_notices),
  "중소기업 해외전시포털": notice_cache(load_sme_notices),
  "KOTRA": notice_cache(load_kotra_notices),
};

async function get_notices() {
  const results = await Promise.all(Object.entries(notice_sources).map(async ([source, read]) =>
    ({ source, ...await read() })));
  const fresh: FairNotice[] = [];
  const previous: FairNotice[] = [];
  const checked: string[] = [];
  const today = today_key();
  const now = Date.now();
  for (const { data, stale, checked: stamp } of results) {
    if (!data) continue;
    if (stamp) checked.push(stamp);
    for (const saved of data.retained) {
      if (now - saved.checked < notice_ttl * retention_factor) previous.push(saved.item);
    }
    if (stale) previous.push(...data.items);
    else fresh.push(...data.items);
  }

  // 마감된 이전 자료는 비교에서 제외한다. 최신 원문의 마감·접수 시각은 재게시본보다 우선한다.
  const retained = active_notices(previous, today, now).map((item) => ({ ...item, stale: true }));
  const items = active_notices(merge_notices([...fresh, ...retained]), today, now);
  const issues: string[] = [];
  for (const { source, data, stale, access_denied } of results) {
    const showing_previous = items.some((item) => item.source === source && item.stale);
    const suffix = showing_previous ? " · 이전 공고 표시 중" : "";
    if (source === "기업마당" && !process.env.DATA_GO_KR_API_KEY?.trim()) issues.push("기업마당 인증키 미설정");
    else if (access_denied) issues.push("기업마당 공고 인증·권한 확인 필요" + suffix);
    else if (!data) issues.push(source + " 공고 조회 실패");
    else if (stale) issues.push(source + " 갱신 실패" + suffix);
    else if (data.partial) issues.push(source + " 일부 공고 갱신 실패" + suffix);
  }
  return { items, status: issues.join(" · "), checked: checked.sort().at(-1) ?? null };
}

async function load_organizer(site: "istanbul" | "paris", item: FoodFair) {
  const html = await read_source(new URL(item.url), 2_000_000);
  return { ...item, ...organizer_period(site, html.toString("utf8")) };
}

// 개별 주최사 페이지에서 한 회차를 직접 읽는 행사에는 한 달 넘는 연기도 반영한다.
const tracked_series = new Set([istanbul, paris].map(fair_series_key));
const correction_days = 31;

function same_edition(host: FoodFair, item: FoodFair) {
  const series = fair_series_key(host);
  if (host.start.slice(0, 4) !== item.start.slice(0, 4) || series !== fair_series_key(item)) return false;
  return tracked_series.has(series) || /제\s*\d+\s*회/.test(host.name) ||
    Math.abs(diff_days(host.start, item.start)) <= correction_days;
}

export function merge_fairs(...groups: FoodFair[][]) {
  const rows = groups.flat();
  const merged = new Map<string, FoodFair>();
  for (const fair of rows) {
    const key = fair_id(fair);
    if (merged.get(key)?.source !== "박람회 주최사") merged.set(key, fair);
  }
  for (const host of merged.values()) {
    if (host.source !== "박람회 주최사") continue;
    for (const source of ["aT 참가계획", "기업마당 행사정보"]) {
      const matches = rows.filter((item) => item.source === source && same_edition(host, item));
      // 한 해에 여러 번 열리면 날짜가 가까운 한 회차만 정정한다. 여전히 모호하면 모두 보존한다.
      const ids = new Set(matches.map(fair_id));
      const candidates = ids.size > 1
        ? new Set(matches.filter((item) => Math.abs(diff_days(host.start, item.start)) <= correction_days).map(fair_id))
        : ids;
      if (candidates.size !== 1) continue;
      const [key] = candidates;
      if (merged.get(key)?.source !== "박람회 주최사") merged.delete(key);
    }
  }
  return [...merged.values()];
}

export async function get_food_fairs(): Promise<FairFeed> {
  const [plan, events, notices, turkiye, france] = await Promise.all([
    get_plans(), get_events(), get_notices(), get_istanbul(), get_paris(),
  ]);
  const today = today_key();
  const configured = !!process.env.DATA_GO_KR_API_KEY?.trim();
  const issues = [];
  if (plan.stale) issues.push(plan.data ? "aT 이전 계획 표시 중" : "aT 조회 실패 · 주최사 일정으로 보완");
  if (plan.data?.partial) issues.push("aT 일부 연도 누락");
  if (turkiye.stale || france.stale) issues.push("일부 주최사 일정 갱신 실패");
  if (!configured) issues.push("기업마당 인증키 미설정");
  else if (events.access_denied) issues.push("기업마당 행사 인증·권한 확인 필요" + (events.data?.length ? " · 이전 행사 표시 중" : ""));
  else if (events.stale) issues.push(events.data ? "기업마당 이전 행사 표시 중" : "기업마당 행사 조회 실패");
  // 조회 실패 시 쓰는 예비 날짜가 다른 출처에서 갱신한 날짜를 덮지 않도록 마지막에 보완한다.
  const organizers = [turkiye, france].flatMap((result) => result.data && !result.stale ? [result.data] : []);
  const fairs = merge_fairs(plan.data?.fairs ?? [], events.data ?? [], organizers);
  const fallback = [
    ...(!plan.data ? plan_backup : []),
    ...(turkiye.stale ? [turkiye.data ?? istanbul] : []),
    ...(france.stale ? [france.data ?? paris] : []),
  ];
  for (const item of fallback) {
    if (!fairs.some((fair) => same_edition(item, fair))) fairs.push(item);
  }
  return {
    fairs: active_fairs(fairs, today),
    notices: notices.items,
    schedule_status: issues.join(" · "),
    notice_status: notices.status,
    schedule_checked: plan.checked ?? events.checked,
    notice_checked: notices.checked,
  };
}
