// HOME 현지 시각·일정에서 함께 쓰는 나라별 시간대 도구.
// 나라 시간대를 같은 시각 지역으로 묶고(country_regions), 지역 이름을 한국어로(zone_place), 결과 목록 위치 잡기(toggle_list).
// 국가 추가 창(city_dialog.tsx)과 일정 등록 창(event_dialogs.tsx)의 지역 고르기(region_picker.tsx)가 쓴다.
import { cities } from "./home_constants";
import { is_valid_time_zone, offset_minutes } from "./home_time";

/**
 * 지역마다 시각이 다른 주요 나라의 지역 대표 도시 한국어 이름.
 * 같은 시각 묶음 안에 여기 있는 시간대가 있으면 그것을 대표로 쓴다(목록 순서가 우선순위).
 */
const zone_names_ko: Record<string, string> = {
  // 미국
  "America/New_York": "뉴욕",
  "America/Chicago": "시카고",
  "America/Denver": "덴버",
  "America/Phoenix": "피닉스",
  "America/Los_Angeles": "LA",
  "America/Anchorage": "앵커리지",
  "Pacific/Honolulu": "호놀룰루",
  "America/Adak": "알류샨 열도",
  // 캐나다
  "America/Toronto": "토론토",
  "America/Vancouver": "밴쿠버",
  "America/Winnipeg": "위니펙",
  "America/Edmonton": "에드먼턴",
  "America/Halifax": "핼리팩스",
  "America/St_Johns": "세인트존스",
  "America/Regina": "리자이나",
  "America/Whitehorse": "화이트호스",
  "America/Coral_Harbour": "코럴하버",
  "America/Blanc-Sablon": "블랑사블롱",
  // 멕시코
  "America/Mexico_City": "멕시코시티",
  "America/Cancun": "칸쿤",
  "America/Tijuana": "티후아나",
  "America/Hermosillo": "에르모시요",
  "America/Ciudad_Juarez": "시우다드후아레스",
  "America/Matamoros": "마타모로스",
  // 브라질
  "America/Sao_Paulo": "상파울루",
  "America/Manaus": "마나우스",
  "America/Rio_Branco": "히우브랑쿠",
  "America/Noronha": "페르난두지노로냐",
  // 호주
  "Australia/Sydney": "시드니",
  "Australia/Brisbane": "브리즈번",
  "Australia/Adelaide": "애들레이드",
  "Australia/Darwin": "다윈",
  "Australia/Perth": "퍼스",
  "Australia/Eucla": "유클라",
  "Australia/Lord_Howe": "로드하우섬",
  // 인도네시아
  "Asia/Jakarta": "자카르타",
  "Asia/Makassar": "발리·마카사르",
  "Asia/Jayapura": "자야푸라",
  // 러시아
  "Europe/Moscow": "모스크바",
  "Asia/Vladivostok": "블라디보스토크",
  "Asia/Novosibirsk": "노보시비르스크",
  "Europe/Kaliningrad": "칼리닌그라드",
  "Asia/Kamchatka": "캄차카",
  // 그 밖
  "Europe/Madrid": "마드리드",
  "Atlantic/Canary": "카나리아 제도",
  "Europe/Lisbon": "리스본",
  "Atlantic/Azores": "아조레스 제도",
  "America/Santiago": "산티아고",
  "Pacific/Easter": "이스터섬",
  "America/Punta_Arenas": "푼타아레나스",
  "Pacific/Auckland": "오클랜드",
  "Pacific/Chatham": "채텀 제도",
  "America/Guayaquil": "과야킬",
  "Pacific/Galapagos": "갈라파고스",
  "Asia/Ulaanbaatar": "울란바토르",
  "America/Godthab": "누크",
  "America/Nuuk": "누크",
  "America/Danmarkshavn": "단마르크스하운",
  "America/Thule": "피투피크",
  "Pacific/Port_Moresby": "포트모르즈비",
  "Pacific/Bougainville": "부갱빌",
  "Africa/Kinshasa": "킨샤사",
  "Africa/Lubumbashi": "루붐바시",
  "Europe/Berlin": "베를린",
  "America/Buenos_Aires": "부에노스아이레스",
  "Asia/Kuala_Lumpur": "쿠알라룸푸르",
  "Asia/Almaty": "알마티",
};

/** 브라우저마다 같은 시간대를 다른 이름으로 줄 수 있어(Asia/Saigon ↔ Asia/Ho_Chi_Minh) 비교할 때는 브라우저 표준 이름으로 맞춘다 */
export function canonical(zone: string) {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return zone;
  }
}

/**
 * 공식적으로는 나라 전체가 한 시각인데 표준 시간대 목록에 따로 있는 곳을 하나로 본다.
 * 중국: 신장 우루무치(Asia/Urumqi, UTC+6)는 비공식 시각이고 공식은 전국 베이징 시각.
 * 우크라이나: 크림반도(Europe/Simferopol)가 모스크바 시각으로 따로 있어 '우크라이나(모스크바)'가 되지 않게 키이우 시각 하나로 본다.
 * (Europe/Kiev는 모든 브라우저가 아는 이름. 새 이름 Europe/Kyiv와 같은 시간대)
 */
const official_zone: Record<string, string> = { CN: "Asia/Shanghai", UA: "Europe/Kiev" };

/** 국가의 시간대 목록 (브라우저가 지원하지 않으면 빈 목록 → 전체 시간대에서 고른다) */
export function country_zones(code: string): string[] {
  if (!code) return [];
  if (official_zone[code]) return [official_zone[code]];
  try {
    const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] };
    return (locale.getTimeZones?.() ?? locale.timeZones ?? []).filter(is_valid_time_zone);
  } catch {
    return [];
  }
}

export function all_zones(): string[] {
  const list = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : cities.map((city) => city.timezone);
  const now = new Date();
  return [...list].sort((a, b) => offset_minutes(a, now) - offset_minutes(b, now) || a.localeCompare(b));
}

/** 지역 이름(한국어): 주요 도시 표 → 브라우저의 한국어 시간대 이름에서 '표준시·시간'을 뺀 것 → 시간대의 영문 도시명 */
export function zone_place(zone: string) {
  const own = zone_names_ko[zone];
  if (own) return own;
  try {
    const generic = new Intl.DateTimeFormat("ko", { timeZone: zone, timeZoneName: "longGeneric" })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    if (generic && !/GMT|UTC/.test(generic)) return generic.replace(/\s*(표준시|시간)$/, "");
  } catch {
    // 아래 영문 이름으로
  }
  return (zone.split("/").pop() ?? zone).replace(/_/g, " ");
}

/** "UTC+7" (지금 기준 시차) */
export function offset_text(zone: string, now: Date) {
  const minutes = offset_minutes(zone, now);
  const abs = Math.abs(minutes);
  return `UTC${minutes < 0 ? "−" : "+"}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, "0")}` : ""}`;
}

export type Region = { zone: string; place: string };


/**
 * 나라의 시간대를 같은 시각끼리 묶는다: 1월·7월(서머타임 포함) 시차가 모두 같으면 같은 지역.
 * 예: 미국 29개 → 8곳, 독일 Berlin·Busingen → 1곳, 아르헨티나 12개 → 1곳.
 * 대표는 한국어 도시명이 있는 것 → 기본 목록에 있는 것 → 이름순 첫째. 지금 시차가 큰 쪽(동쪽)부터.
 */
export function country_regions(zones: string[]): Region[] {
  const year = new Date().getUTCFullYear();
  const january = new Date(Date.UTC(year, 0, 15));
  const july = new Date(Date.UTC(year, 6, 15));
  const groups = new Map<string, string[]>();
  for (const zone of zones) {
    const key = `${offset_minutes(zone, january)}|${offset_minutes(zone, july)}`;
    groups.set(key, [...(groups.get(key) ?? []), zone]);
  }
  const named = Object.keys(zone_names_ko);
  return [...groups.values()]
    .map((group) => {
      const zone =
        named.find((item) => group.includes(item)) ??
        group.find((item) => cities.some((city) => city.timezone === item)) ??
        [...group].sort()[0];
      return { zone, place: zone_place(zone) };
    })
    // 목록에 보이는 지금 시차 순서로
    .sort((a, b) => offset_minutes(b.zone) - offset_minutes(a.zone) || a.place.localeCompare(b.place, "ko"));
}

/** 결과 목록(popover)을 검색 칸 바로 아래에 칸과 같은 폭으로 띄우거나 닫는다 */
export function toggle_list(list: HTMLElement | null, input: HTMLElement | null, open: boolean) {
  if (!list) return;
  if (!open || !input) {
    if (list.matches(":popover-open")) list.hidePopover();
    return;
  }
  const rect = input.getBoundingClientRect();
  list.style.left = `${rect.left}px`;
  list.style.top = `${rect.bottom + 4}px`;
  list.style.width = `${rect.width}px`;
  if (!list.matches(":popover-open")) list.showPopover();
}

/** 나라 안 시각이 하나면 그 시간대, 여러 곳이거나 모르면 null */
export function single_zone_of(code: string): string | null {
  const regions = country_regions(country_zones(code));
  return regions.length === 1 ? regions[0].zone : null;
}
