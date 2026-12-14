import "server-only";

// ③ 환율 서버 조회 (cursor_test rates.ts · rates-exim.ts의 검증된 해석 로직을 옮겼다)
// 출처: 한국수출입은행 환율 Open API 매매기준율 (영업일 오전 11시 무렵 1일 1회 고시)
//  - 인증키는 서버 환경변수 KOREAEXIM_API_KEY 에서만 읽는다. 브라우저로 보내지 않는다.
//  - 고시 전·주말·공휴일에는 빈 응답 → 하루씩 거슬러 직전 영업일 값을 고시일과 함께 쓴다.
//  - E:YUM에는 환율 저장 테이블이 없어서 서버 메모리에만 캐시한다(같은 고시일은 다시 호출하지 않음).
//    조회가 실패하면 마지막으로 받은 값을 '갱신 실패'와 함께 돌려주고, 받은 적이 없으면 오류를 돌려준다.
import { currencies } from "./home_constants";
import { add_days, today_key } from "./home_time";

const api_url = "https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON";
const lookback_days = 7; // 연휴를 고려해 최대 7일 전까지
const ttl_today_ms = 6 * 60 * 60 * 1000; // 오늘 고시분은 하루 동안 바뀌지 않음
const ttl_other_ms = 10 * 60 * 1000; // 고시 전이면 10분 뒤 다시 확인
const ttl_failed_ms = 2 * 60 * 1000; // 조회 실패('갱신 실패')면 2분 뒤 다시 시도
const timeout_ms = 8000;

export const rates_source = {
  name: "한국수출입은행 매매기준율",
  url: "https://www.koreaexim.go.kr/",
  basis: "한국수출입은행 고시 매매기준율 (영업일 오전 11시 무렵 1일 1회). 실제 은행 거래 환율·수수료와 다를 수 있음",
};

export type RateTable = {
  /** 매매기준율: 외화 1단위 = N원 (JPY도 1엔 기준으로 저장, 화면에서 100엔으로 곱함) */
  rates: Record<string, number>;
  /** 전신환 송금 받을 때 */
  ttb: Record<string, number>;
  /** 전신환 송금 보낼 때 */
  tts: Record<string, number>;
  /** 장부가격 */
  book: Record<string, number>;
};

export type RatesPayload = RateTable & {
  reference_date: string;
  fetched_at: string;
  /** 최신 값을 받지 못해 마지막 값을 보여 주는 중 */
  stale: boolean;
  notice?: string;
  /** 직전 고시일 매매기준율 (전 영업일 대비 표시용, 못 구하면 없음) */
  previous?: { reference_date: string; rates: Record<string, number> };
  source: typeof rates_source;
};

export class RatesNotConfiguredError extends Error {
  constructor() {
    super("환율 API 인증키(KOREAEXIM_API_KEY)가 서버에 설정되지 않았습니다.");
  }
}

// ---------------- 응답 해석 (외부 호출 없음) ----------------

/** 화면 통화 코드 → 수출입은행 통화 코드 (위안화는 역외 위안 CNH로 고시) */
const exim_code: Record<string, string> = { CNY: "CNH" };
const result_errors: Record<number, string> = {
  2: "요청 데이터 코드가 올바르지 않습니다.",
  3: "인증키가 올바르지 않습니다. KOREAEXIM_API_KEY 값을 확인해 주세요.",
  4: "하루 호출 한도(1,000회)를 넘었습니다. 내일 다시 조회됩니다.",
};

function to_number(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const number = Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** 빈 배열(고시 전·휴일)이면 null. 형식 오류·result 오류 코드면 예외 */
export function parse_exim_response(json: unknown, codes: readonly string[]): RateTable | null {
  if (!Array.isArray(json)) throw new Error("환율 API 응답 형식이 올바르지 않습니다.");
  if (json.length === 0) return null;
  const rows = new Map<string, { unit: number; deal: number | null; ttb: number | null; tts: number | null; book: number | null }>();
  for (const item of json as Record<string, unknown>[]) {
    const result = Number(item?.result);
    if (result_errors[result]) throw new Error(result_errors[result]);
    const raw = typeof item?.cur_unit === "string" ? item.cur_unit.trim() : "";
    const match = raw.match(/^([A-Z]{3})(?:\((\d+)\))?$/);
    if (!match) continue;
    rows.set(match[1], { unit: match[2] ? Number(match[2]) : 1, deal: to_number(item.deal_bas_r), ttb: to_number(item.ttb), tts: to_number(item.tts), book: to_number(item.bkpr) });
  }
  const table: RateTable = { rates: {}, ttb: {}, tts: {}, book: {} };
  for (const code of codes) {
    const row = rows.get(exim_code[code] ?? code);
    if (!row) continue;
    if (row.deal !== null) table.rates[code] = row.deal / row.unit;
    if (row.ttb !== null) table.ttb[code] = row.ttb / row.unit;
    if (row.tts !== null) table.tts[code] = row.tts / row.unit;
    if (row.book !== null) table.book[code] = row.book / row.unit;
  }
  if (Object.keys(table.rates).length === 0) throw new Error("환율 API 응답에서 필요한 통화를 찾지 못했습니다.");
  return table;
}

// ---------------- 조회 ----------------

const codes = currencies.map((currency) => currency.code);
/** 고시일 → 받은 값 (같은 고시일은 다시 호출하지 않는다) */
const by_date = new Map<string, RateTable & { fetched_at: string }>();
/** 고시가 없던 지난 날(주말·공휴일). 오늘 이전 날은 나중에 고시가 생기지 않으므로 다시 호출하지 않는다 (추이 조회 호출 수 줄이기) */
const empty_days = new Set<string>();
let cache: { until: number; data: RatesPayload } | null = null;
let last_good: RatesPayload | null = null;

async function fetch_day(key: string, date: string) {
  const saved = by_date.get(date);
  if (saved) return saved;
  if (empty_days.has(date)) return null;
  const url = `${api_url}?authkey=${encodeURIComponent(key)}&searchdate=${date.replace(/-/g, "")}&data=AP01`;
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeout_ms), headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`환율 API 응답 오류 (HTTP ${response.status})`);
  const json: unknown = await response.json().catch(() => {
    throw new Error("환율 API 응답 형식이 올바르지 않습니다.");
  });
  const table = parse_exim_response(json, codes);
  if (!table) {
    if (date < today_key()) empty_days.add(date);
    return null;
  }
  const row = { ...table, fetched_at: new Date().toISOString() };
  by_date.set(date, row);
  return row;
}

/** 직전 고시일 값 (전 영업일 대비 ▲▼ 표시용). 실패해도 화면 표시는 막지 않는다 */
async function find_previous(key: string, reference_date: string) {
  try {
    for (let i = 1; i <= lookback_days; i += 1) {
      const day = add_days(reference_date, -i);
      const row = await fetch_day(key, day);
      if (row) return { reference_date: day, rates: row.rates };
    }
  } catch {
    // 이전 값이 없으면 ▲▼만 표시하지 않는다
  }
  return undefined;
}

export async function get_krw_rates(): Promise<RatesPayload> {
  if (cache && Date.now() < cache.until) return cache.data;
  const key = process.env.KOREAEXIM_API_KEY?.trim();
  if (!key) throw new RatesNotConfiguredError();

  const today = today_key();
  const remember = (data: RatesPayload) => {
    const ttl = data.stale ? ttl_failed_ms : data.reference_date === today ? ttl_today_ms : ttl_other_ms;
    cache = { until: Date.now() + ttl, data };
    if (!data.stale) last_good = data;
    return data;
  };
  const fallback = (reason: string) => {
    if (!last_good) throw new Error(reason);
    return remember({ ...last_good, stale: true, notice: reason });
  };

  try {
    for (let i = 0; i <= lookback_days; i += 1) {
      const day = add_days(today, -i);
      const row = await fetch_day(key, day);
      if (!row) continue; // 고시 전·휴일 → 하루 전으로
      const { fetched_at, ...table } = row;
      return remember({
        ...table,
        reference_date: day,
        fetched_at,
        stale: false,
        previous: await find_previous(key, day),
        source: rates_source,
      });
    }
    return fallback(`최근 ${lookback_days}일 동안 고시된 환율이 없습니다.`);
  } catch (error) {
    return fallback(error instanceof Error ? error.message : "알 수 없는 오류");
  }
}

// ---------------- 최근 추이 (환율 상세 창) ----------------

/** 그래프 기간: 최신 고시일부터 거슬러 올라가는 달력 날 수 (주말·공휴일은 고시가 없어 빠짐) */
export const history_periods = { "1w": 7, "1m": 31, "3m": 92 } as const;
export type HistoryPeriod = keyof typeof history_periods;
const history_parallel = 6; // 한 번에 보내는 요청 수. 날짜마다 1회 호출(모든 통화가 한 번에 옴), 받은 날은 서버 메모리에 저장해 다시 부르지 않음
// 처음 한 번 호출 수: 1주 약 7회, 1개월 약 31회, 3개월 약 92회 (하루 한도 1,000회). 1년·날짜 직접 지정은 한도·속도 때문에 두지 않음 (2026-12-07)

export type RateHistory = {
  code: string;
  period: HistoryPeriod;
  /** 오래된 날 → 최근. rate는 외화 1단위 = N원 (JPY·IDR도 1단위, 화면에서 100을 곱함) */
  points: { date: string; rate: number }[];
  reference_date: string;
};

export function is_history_period(value: string): value is HistoryPeriod {
  return Object.hasOwn(history_periods, value);
}

/** 통화 하나의 기간별 매매기준율. 최신 고시일(get_krw_rates와 같은 날)부터 기간만큼 거슬러 모은다 */
export async function get_rate_history(code: string, period: HistoryPeriod = "1m"): Promise<RateHistory> {
  const key = process.env.KOREAEXIM_API_KEY?.trim();
  if (!key) throw new RatesNotConfiguredError();
  const latest = await get_krw_rates();
  const span = history_periods[period];
  const points: { date: string; rate: number }[] = [];
  for (let start = 0; start < span; start += history_parallel) {
    const days = Array.from({ length: Math.min(history_parallel, span - start) }, (_, i) => add_days(latest.reference_date, -(start + i)));
    const rows = await Promise.all(days.map((day) => fetch_day(key, day)));
    rows.forEach((row, i) => {
      const rate = row?.rates[code];
      if (typeof rate === "number") points.push({ date: days[i], rate });
    });
  }
  if (points.length < 2) throw new Error("이 기간의 환율 추이를 충분히 받지 못했습니다.");
  return { code, period, points: points.reverse(), reference_date: latest.reference_date };
}
