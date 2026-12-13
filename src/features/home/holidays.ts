"use client";

// 캘린더 공휴일 (대한민국 + 담당자가 고른 해외 국가, 최대 holiday_max곳. 2026-12-09 그 전에는 싱가포르·프랑스 고정).
// 브라우저가 공개 공휴일 서비스(Nager.Date, 키 없음)에서 연도·국가별 공휴일을 직접 받아 온다. 보내는 정보는 연도와 국가 코드뿐이다.
//  - 프랑스 날짜는 프랑스 정부 공휴일 서비스(calendrier.api.gouv.fr)와 같음을 확인했다 (2026·2027년).
//  - 싱가포르·대한민국은 공휴일이 주말이면 원래 날짜 대신 실제로 쉬는 날(대체공휴일) 날짜로 온다 (예: 2026년 3·1절 → 3/2).
//  - 대한민국은 이름이 한국어(localName)로 온다. 여러 나라에 같은 날이 있으면 같은 한국어 이름으로 묶이도록 영어 이름 표를 먼저 쓴다.
//  - 받은 목록은 이 브라우저에 하루 동안 보관해 매번 다시 받지 않는다. 못 받으면 지어내지 않고 '불러오지 못함'으로 둔다.
import { useEffect, useSyncExternalStore } from "react";

/** KR(본사)은 늘 보인다. 해외는 [해외 공휴일] 창에서 고른 국가 (calendar_card.tsx) */
export const holiday_home = "KR";
/** 한 번에 표시할 해외 국가 수 (날짜 칸이 좁아 더 늘리지 않는다) */
// 2026-12-12 채채: 캘린더 머리 휴일 칩은 한국 포함 3개까지 켜짐 → 해외는 2곳 (전에는 3곳)
export const holiday_max = 2;
export type HolidayCountry = string;

/** 공휴일 서비스(Nager.Date)가 제공하는 국가 (2026-12-09 AvailableCountries 기준 204곳). 여기 없는 국가(말레이시아·태국·인도·UAE·대만 등)는 고를 수 없다 */
export const holiday_supported: ReadonlySet<string> = new Set(
  "AD AG AI AL AM AO AR AT AU AW AX BA BB BD BE BF BG BH BI BJ BL BM BO BQ BR BS BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GW GY HK HN HR HT HU ID IE IM IQ IS IT JE JM JP KE KH KI KM KN KR KY KZ LC LI LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MN MP MQ MR MS MT MW MX MZ NA NC NE NF NG NI NL NO NR NU NZ PA PE PF PG PH PL PM PN PR PT PW PY RO RS RU RW SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TK TN TO TR TT TV TZ UA UG US UY VA VC VE VG VI VN VU WF WS YE ZA ZM ZW".split(" "),
);

/**
 * name: 화면에 보이는 이름 (대한민국은 받은 한국어 이름 그대로, 그 외는 아래 한국어 표 → 없으면 영어 이름)
 * english: 서비스의 영어 이름 (여러 나라의 같은 공휴일을 한 묶음으로 보는 기준)
 * original: 현지 이름 (마우스를 올리면 괄호로 함께 보여 준다. 예: 성탄절 (Noël))
 */
export type Holiday = { date: string; country: HolidayCountry; name: string; english: string; original: string };

const source = "https://date.nager.at/api/v3/PublicHolidays";
const cache_key = "eyum_home:holidays:v4"; // v2: 영어·현지 이름을 함께 보관, v3: 국가 선택(표에 없는 이름은 영어), v4: 한국 이름 고침(성탄절·신정)
const cache_ms = 24 * 60 * 60 * 1000;

/** 공휴일 영어 이름 → 한국어. '국가:이름'이 먼저(나라마다 뜻이 다른 이름). 표에 없는 이름은 영어 이름 그대로 보여 준다(현지 이름은 마우스를 올리면) */
const korean_names: Record<string, string> = {
  "SG:National Day": "독립기념일",
  "CN:National Day": "국경절",
  "VN:National Day": "국경일(독립기념일)",
  "National Day": "국경일",
  "Chinese New Year (Spring Festival)": "춘절",
  "Lunar New Year": "설날",
  "Dragon Boat Festival": "단오절",
  "Mid-Autumn Festival": "중추절",
  "Reunification Day": "통일의 날",
  "Independence Day": "독립기념일",
  "Easter Sunday": "부활절",
  "St. Stephen's Day": "성 스테파노의 날(박싱데이)",
  "Boxing Day": "박싱데이",
  "German Unity Day": "독일 통일의 날",
  "Martin Luther King, Jr. Day": "마틴 루서 킹의 날",
  "Presidents Day": "대통령의 날",
  "Memorial Day": "현충일(메모리얼 데이)",
  "Juneteenth National Independence Day": "준틴스",
  "Veterans Day": "재향군인의 날",
  "Thanksgiving Day": "추수감사절",
  Thanksgiving: "추수감사절",
  "Canada Day": "캐나다의 날",
  "Victoria Day": "빅토리아 데이",
  "Australia Day": "호주의 날",
  "Early May Bank Holiday": "5월 초 은행 휴일",
  "Spring Bank Holiday": "봄 은행 휴일",
  "Summer Bank Holiday": "여름 은행 휴일",
  "Coming of Age Day": "성인의 날",
  "Foundation Day": "건국기념일",
  "The Emperor's Birthday": "일왕 탄생일",
  "Vernal Equinox Day": "춘분의 날",
  "Shōwa Day": "쇼와의 날",
  "Constitution Memorial Day": "헌법기념일",
  "Greenery Day": "녹색의 날",
  "Children's Day": "어린이날",
  "Marine Day": "바다의 날",
  "Mountain Day": "산의 날",
  "Respect for the Aged Day": "경로의 날",
  "Autumnal Equinox Day": "추분의 날",
  "Sports Day": "스포츠의 날",
  "Culture Day": "문화의 날",
  "Labour Thanksgiving Day": "근로감사의 날",
  "New Year's Day": "신정",
  "Chinese New Year": "설날(춘절)",
  "Hari Raya Puasa": "하리라야 푸아사",
  "Good Friday": "성금요일",
  "Labour Day": "노동절",
  "Hari Raya Haji": "하리라야 하지",
  "Vesak Day": "석가탄신일(베삭)",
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

/** 대한민국 공휴일 중 받은 이름 대신 달력에서 흔히 쓰는 이름으로 보일 것 (2026-12-09 담당자 요청) */
const korean_home_names: Record<string, string> = { 크리스마스: "성탄절", 새해: "신정" };
/** 날짜가 해마다 같은 한국 공휴일 (KR 목록을 못 받았을 때만 씀) */
const kr_fixed: [string, string, string][] = [
  ["01-01", "신정", "New Year's Day"],
  ["03-01", "삼일절", "Independence Movement Day"],
  ["05-05", "어린이날", "Children's Day"],
  ["06-06", "현충일", "Memorial Day"],
  ["08-15", "광복절", "Liberation Day"],
  ["10-03", "개천절", "National Foundation Day"],
  ["10-09", "한글날", "Hangul Day"],
  ["12-25", "성탄절", "Christmas Day"],
];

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
    return [{ date, country, name: country === "KR" ? (korean_home_names[local] ?? local) : (korean_names[`${country}:${english}`] ?? korean_names[english] ?? (english || local)), english, original: local }];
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

/** 화면에 보이는 연도들의 공휴일 (countries: 국가 코드, 서비스가 제공하지 않는 국가는 건너뜀). 날짜(YYYY-MM-DD)별 목록과 불러오기 실패 여부 */
export function useHolidays(years: number[], countries: string[]) {
  const year_key = [...new Set(years)].sort().join(",");
  const country_key = [...new Set(countries)].filter((code) => holiday_supported.has(code)).join(",");
  const holiday_countries = country_key ? country_key.split(",") : [];
  useEffect(() => {
    if (!country_key) return;
    year_key.split(",").forEach((year) => country_key.split(",").forEach((country) => load(country, Number(year))));
  }, [year_key, country_key]);
  const version = useSyncExternalStore(subscribe, () => snapshot_version, () => -1);

  const by_date = new Map<string, Holiday[]>();
  let failed = false;
  if (version >= 0) {
    for (const year of year_key.split(",")) {
      for (const country of holiday_countries) {
        const entry = entries.get(`${country}:${year}`);
        if (entry?.status === "error") failed = true;
        entry?.holidays.forEach((holiday) => by_date.set(holiday.date, [...(by_date.get(holiday.date) ?? []), holiday]));
        // 본사(KR) 목록을 못 받았거나 빈 목록이면 날짜가 고정된 공휴일만이라도 표시 (2026-12-12 채채: 2027-01-01이 해외 휴일로만 보임)
        if (country === holiday_home && entry && entry.status !== "loading" && entry.holidays.length === 0) {
          kr_fixed.forEach(([md, name, english]) => {
            const date = `${year}-${md}`;
            by_date.set(date, [{ date, country, name, english, original: name }, ...(by_date.get(date) ?? [])]);
          });
        }
      }
    }
  }
  return { by_date, failed };
}
