"use client";

// 캘린더 공휴일 (대한민국·싱가포르·프랑스).
// 브라우저가 공개 공휴일 서비스(Nager.Date, 키 없음)에서 연도·국가별 공휴일을 직접 받아 온다. 보내는 정보는 연도와 국가 코드뿐이다.
//  - 프랑스 날짜는 프랑스 정부 공휴일 서비스(calendrier.api.gouv.fr)와 같음을 확인했다 (2026·2027년).
//  - 싱가포르·대한민국은 공휴일이 주말이면 원래 날짜 대신 실제로 쉬는 날(대체공휴일) 날짜로 온다 (예: 2026년 3·1절 → 3/2).
//  - 대한민국은 이름이 한국어(localName)로 온다. 여러 나라에 같은 날이 있으면 같은 한국어 이름으로 묶이도록 영어 이름 표를 먼저 쓴다.
//  - 받은 목록은 이 브라우저에 하루 동안 보관해 매번 다시 받지 않는다. 못 받으면 지어내지 않고 '불러오지 못함'으로 둔다.
import { useEffect, useSyncExternalStore } from "react";

/** KR(본사)은 국가 필터와 상관없이 늘 보인다 (calendar_card.tsx) */
export const holiday_countries = ["KR", "SG", "FR"] as const;
export type HolidayCountry = (typeof holiday_countries)[number];

/**
 * name: 화면에 보이는 한국어 이름 (대한민국은 받은 한국어 이름 그대로, 그 외는 아래 표 → 없으면 현지 이름)
 * english: 서비스의 영어 이름 (여러 나라의 같은 공휴일을 한 묶음으로 보는 기준)
 * original: 현지 이름 (마우스를 올리면 괄호로 함께 보여 준다. 예: 성탄절 (Noël))
 */
export type Holiday = { date: string; country: HolidayCountry; name: string; english: string; original: string };

const source = "https://date.nager.at/api/v3/PublicHolidays";
const cache_key = "eyum_home:holidays:v2"; // v2: 영어·현지 이름을 함께 보관
const cache_ms = 24 * 60 * 60 * 1000;

/** 공휴일 영어 이름 → 한국어. 표에 없는 이름은 현지 이름 그대로 보여 준다 */
const korean_names: Record<string, string> = {
  "New Year's Day": "신정",
  "Chinese New Year": "설날(춘절)",
  "Hari Raya Puasa": "하리라야 푸아사",
  "Good Friday": "성금요일",
  "Labour Day": "노동절",
  "Hari Raya Haji": "하리라야 하지",
  "Vesak Day": "석가탄신일(베삭)",
  "National Day": "독립기념일",
  Deepavali: "디파발리",
  "Christmas Day": "성탄절",
  "Easter Monday": "부활절 월요일",
  "Victory in Europe Day": "전승기념일",
  "Ascension Day": "예수승천일",
  "Whit Monday": "성령강림 월요일",
  "Bastille Day": "혁명기념일",
  "Assumption Day": "성모승천일",
  "All Saints' Day": "만성절",
  "Armistice Day": "휴전기념일",
};

type Entry = { status: "loading" | "ready" | "error"; holidays: Holiday[] };
type Cached = Record<string, { at: number; holidays: Holiday[] }>;

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot_version = 0;

function notify() {
  snapshot_version += 1;
  listeners.forEach((listener) => listener());
}

function read_cache(): Cached {
  try {
    const raw = window.localStorage.getItem(cache_key);
    return raw ? (JSON.parse(raw) as Cached) : {};
  } catch {
    return {};
  }
}

function write_cache(key: string, holidays: Holiday[]) {
  try {
    const cached = read_cache();
    cached[key] = { at: Date.now(), holidays };
    window.localStorage.setItem(cache_key, JSON.stringify(cached));
  } catch {
    // 저장 공간이 없으면 보관만 건너뛴다 (화면 표시는 그대로)
  }
}

function parse(country: HolidayCountry, raw: unknown): Holiday[] {
  if (!Array.isArray(raw)) throw new Error("bad holiday data");
  return raw.flatMap((item): Holiday[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const date = typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : null;
    const types = Array.isArray(row.types) ? row.types : [];
    // 전국 공휴일만 (지역 한정 공휴일 제외)
    if (!date || row.global !== true || !types.includes("Public")) return [];
    const english = typeof row.name === "string" ? row.name : "";
    const local = typeof row.localName === "string" ? row.localName : english;
    return [{ date, country, name: country === "KR" ? local : (korean_names[english] ?? local), english, original: local }];
  });
}

function load(country: HolidayCountry, year: number) {
  const key = `${country}:${year}`;
  if (entries.has(key)) return;
  const cached = read_cache()[key];
  if (cached && Date.now() - cached.at < cache_ms && Array.isArray(cached.holidays)) {
    entries.set(key, { status: "ready", holidays: cached.holidays });
    notify();
    return;
  }
  entries.set(key, { status: "loading", holidays: [] });
  notify();
  fetch(`${source}/${year}/${country}`)
    .then((response) => {
      if (!response.ok) throw new Error(`holiday ${response.status}`);
      return response.json();
    })
    .then((raw: unknown) => {
      const holidays = parse(country, raw);
      entries.set(key, { status: "ready", holidays });
      write_cache(key, holidays);
      notify();
    })
    .catch(() => {
      // 예전에 받아 둔 목록이 있으면 그것을 보여 주고, 없으면 실패로 둔다
      if (cached && Array.isArray(cached.holidays)) entries.set(key, { status: "ready", holidays: cached.holidays });
      else entries.set(key, { status: "error", holidays: [] });
      notify();
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 화면에 보이는 연도들의 대한민국·싱가포르·프랑스 공휴일. 날짜(YYYY-MM-DD)별 목록과 불러오기 실패 여부 */
export function useHolidays(years: number[]) {
  const year_key = [...new Set(years)].sort().join(",");
  useEffect(() => {
    year_key.split(",").forEach((year) => holiday_countries.forEach((country) => load(country, Number(year))));
  }, [year_key]);
  const version = useSyncExternalStore(subscribe, () => snapshot_version, () => -1);

  const by_date = new Map<string, Holiday[]>();
  let failed = false;
  if (version >= 0) {
    for (const year of year_key.split(",")) {
      for (const country of holiday_countries) {
        const entry = entries.get(`${country}:${year}`);
        if (entry?.status === "error") failed = true;
        entry?.holidays.forEach((holiday) => by_date.set(holiday.date, [...(by_date.get(holiday.date) ?? []), holiday]));
      }
    }
  }
  return { by_date, failed };
}
