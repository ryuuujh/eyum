// HOME 전용 상수. cursor_test HOME(constants.ts)의 도시·통화·일정 유형·메모 업무 구분을 옮겨 왔다.
import type { Country } from "../../lib/workspace_navigation";

export const hq_timezone = "Asia/Seoul";

/**
 * 현지 시각에서 고를 수 있는 곳 (IANA 시간대).
 * label: 화면에 보이는 이름. 시간대가 하나인 나라는 나라 이름만(프랑스는 어느 도시든 같은 시각), 시간대가 여러 개인 나라(미국·호주)만 도시를 덧붙인다 (2026-12-07 담당자 요청)
 */
export const cities = [
  { timezone: "Asia/Seoul", city: "서울", country: "대한민국", label: "대한민국" },
  { timezone: "Asia/Singapore", city: "싱가포르", country: "싱가포르", label: "싱가포르" },
  { timezone: "Europe/Paris", city: "파리", country: "프랑스", label: "프랑스" },
  { timezone: "Asia/Shanghai", city: "상하이", country: "중국", label: "중국" },
  { timezone: "Asia/Dubai", city: "두바이", country: "아랍에미리트", label: "아랍에미리트" },
  { timezone: "America/New_York", city: "뉴욕", country: "미국", label: "미국(뉴욕)" },
  { timezone: "America/Los_Angeles", city: "로스앤젤레스", country: "미국", label: "미국(LA)" },
  { timezone: "Asia/Tokyo", city: "도쿄", country: "일본", label: "일본" },
  { timezone: "Asia/Hong_Kong", city: "홍콩", country: "홍콩", label: "홍콩" },
  { timezone: "Asia/Ho_Chi_Minh", city: "호찌민", country: "베트남", label: "베트남" },
  { timezone: "Asia/Bangkok", city: "방콕", country: "태국", label: "태국" },
  { timezone: "Europe/London", city: "런던", country: "영국", label: "영국" },
  { timezone: "Australia/Sydney", city: "시드니", country: "호주", label: "호주(시드니)" },
] as const;

/**
 * 기본 도시 (본사 서울 + 현재 수출국 싱가포르·프랑스). 처음에 이 순서로 보이고, 선택돼 있으면 맨 앞에서 [+N]에 들어가지 않는다.
 * 싱가포르·파리는 지울 수 있다. 서울은 시차 기준이라 항상 포함한다.
 */
export const fixed_timezones = ["Asia/Seoul", "Asia/Singapore", "Europe/Paris"];
export const default_timezones = fixed_timezones;

/** 환율·현지 시각 칸에 둘 수 있는 최대 개수 (현지 시각은 한국 포함). 넘치는 것을 묶던 [+N]은 쓰지 않는다 (2026-12-09) */
export const strip_max = 4;

export function city_of(timezone: string) {
  return cities.find((city) => city.timezone === timezone);
}

/** 일정·메모의 관련 국가 선택지 (대문자 ISO 코드) */
export const home_countries = [
  { code: "SG", name: "싱가포르" },
  { code: "FR", name: "프랑스" },
  { code: "CN", name: "중국" },
  { code: "AE", name: "아랍에미리트" },
  { code: "US", name: "미국" },
  { code: "CA", name: "캐나다" },
  { code: "JP", name: "일본" },
  { code: "HK", name: "홍콩" },
  { code: "VN", name: "베트남" },
  { code: "TH", name: "태국" },
  { code: "GB", name: "영국" },
  { code: "DE", name: "독일" },
  { code: "AU", name: "호주" },
  { code: "KR", name: "대한민국" },
] as const;

/** 국가 선택 목록에 처음부터 보이는 국가 (현재 수출국). 나머지는 [+ 국가 추가]로 목록에 넣는다 */
export const default_countries = ["SG", "FR"];

export function country_name(code: string | null | undefined) {
  if (!code) return "";
  const own = home_countries.find((country) => country.code === code)?.name;
  if (own) return own;
  // 목록 밖 국가([+ 국가 추가]로 넣은 국가)는 표준 한국어 국가명
  try {
    return new Intl.DisplayNames(["ko"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** 상단 수출국(소문자 sg/fr) → HOME 국가 코드 */
export function export_country_code(country: Country | undefined) {
  return country ? country.code.toUpperCase() : null;
}

/** 한국수출입은행 고시 통화 중 실무에서 자주 쓰는 통화 (JPY는 100엔 기준) */
/**
 * 한국수출입은행이 고시하는 통화 전부 (원화 제외). 앞 10개는 처음부터 쓰던 주요 통화, 그 뒤는 가나다순.
 * 환율 카드의 [통화 추가]에서 이 중 원하는 것을 고른다. unit: 화면에 보이는 단위 (엔·루피아는 100 단위로 고시)
 */
export const currencies = [
  { code: "USD", name: "미국 달러", unit: 1 },
  { code: "EUR", name: "유로", unit: 1 },
  { code: "SGD", name: "싱가포르 달러", unit: 1 },
  { code: "CNY", name: "중국 위안(CNH)", unit: 1 },
  { code: "JPY", name: "일본 엔", unit: 100 },
  { code: "HKD", name: "홍콩 달러", unit: 1 },
  { code: "GBP", name: "영국 파운드", unit: 1 },
  { code: "THB", name: "태국 바트", unit: 1 },
  { code: "AUD", name: "호주 달러", unit: 1 },
  { code: "CAD", name: "캐나다 달러", unit: 1 },
  { code: "NZD", name: "뉴질랜드 달러", unit: 1 },
  { code: "DKK", name: "덴마크 크로네", unit: 1 },
  { code: "MYR", name: "말레이시아 링기트", unit: 1 },
  { code: "BHD", name: "바레인 디나르", unit: 1 },
  { code: "BND", name: "브루나이 달러", unit: 1 },
  { code: "SAR", name: "사우디 리얄", unit: 1 },
  { code: "SEK", name: "스웨덴 크로나", unit: 1 },
  { code: "CHF", name: "스위스 프랑", unit: 1 },
  { code: "AED", name: "아랍에미리트 디르함", unit: 1 },
  { code: "NOK", name: "노르웨이 크로네", unit: 1 },
  { code: "IDR", name: "인도네시아 루피아", unit: 100 },
  { code: "KWD", name: "쿠웨이트 디나르", unit: 1 },
] as const;

/**
 * 기본 통화: 달러(결제 기준) → 유로(프랑스) → 싱가포르 달러 순. 원화(한국)는 모든 값의 기준 단위.
 * 처음에 이 순서로 보이고, 선택돼 있으면 맨 앞에서 [+N]에 들어가지 않는다. 해제할 수 있다 (최소 1개는 남김).
 */
export const fixed_currencies = ["USD", "EUR", "SGD"];
export const default_currencies = fixed_currencies;

/**
 * [통화 추가] 목록에 처음부터 보이는 통화 (앞 10개 주요 통화. 띠에 있는 것은 목록에서 빠진다).
 * 나머지 고시 통화는 목록 맨 아래 [+ 통화 추가] 창에서 찾아 목록에 넣고, [✎ 목록 편집]으로 뺀다 (현지 시각 [국가 추가]와 같은 방식)
 */
export const listed_currencies_default: string[] = currencies.slice(0, 10).map((currency) => currency.code);

export function currency_of(code: string) {
  return currencies.find((currency) => currency.code === code);
}

export const event_types = {
  fair: "전시회·상담회",
  trip: "해외 출장",
  buyer_meeting: "바이어 미팅",
  doc_deadline: "서류",
  payment: "결제·대금",
  other: "기타",
} as const;
export type EventType = keyof typeof event_types;
export const event_type_keys = Object.keys(event_types) as EventType[];

/**
 * 일정 유형 목록은 회사마다 다르게 쓴다: 기본 유형 중 안 쓰는 것은 숨기고(기타는 숨길 수 없음), 필요한 유형은 직접 만든다.
 * 직접 만든 유형의 값은 'custom:<id>'. 목록에서 지워도(hidden) 이름은 남아, 그 유형으로 저장된 예전 일정에 이름이 그대로 보인다.
 */
export type CustomTypeId = `custom:${string}`;
export type EventTypeId = EventType | CustomTypeId;
/** hidden: 목록에서 뺌(되돌리기 가능) / deleted: 삭제(편집 창에서도 사라짐, 같은 이름으로 다시 추가하면 되살아남). 이름은 예전 일정 표시에 계속 쓴다 */
export type CustomListItem = { id: CustomTypeId; label: string; hidden: boolean; deleted: boolean };
export type CustomEventType = CustomListItem;
export const custom_type_max = 30;
export const custom_label_max = 20;
export const is_custom_type = (value: unknown): value is CustomTypeId => typeof value === "string" && /^custom:[a-z0-9-]{1,40}$/.test(value);
export const is_event_type = (value: unknown): value is EventTypeId => (typeof value === "string" && (event_type_keys as string[]).includes(value)) || is_custom_type(value);

/** 일정 유형 이름 (직접 만든 유형은 이름을, 찾을 수 없으면 '기타') */
export function event_type_label(type: string, custom: CustomEventType[]) {
  if ((event_type_keys as string[]).includes(type)) return event_types[type as EventType];
  return custom.find((item) => item.id === type)?.label ?? event_types.other;
}

/**
 * 메모의 관련 업무 (메모 성격으로 나눈 분류. 탭 이름이 아니다).
 * 예전 분류(제품 관리·라벨링·C/I·P/L·수출신고서·CoA)로 저장된 메모는 '기타'로 보이고, '식품규제'는 '규제·인증'으로 이어진다.
 */
export const note_categories = {
  buyer_request: "바이어 요청",
  issue: "클레임·이슈",
  logistics: "선적·물류",
  regulation: "규제·인증",
  payment: "결제·대금",
  other: "기타",
} as const;
export type NoteCategory = keyof typeof note_categories;
export const note_category_keys = Object.keys(note_categories) as NoteCategory[];
/** 관련 업무도 일정 유형처럼 목록을 고칠 수 있다: 직접 만든 업무는 'custom:<id>' */
export type NoteCategoryId = NoteCategory | CustomTypeId;
export const is_note_category = (value: unknown): value is NoteCategoryId => (typeof value === "string" && (note_category_keys as string[]).includes(value)) || is_custom_type(value);

/** 관련 업무 이름 (직접 만든 업무는 이름을, 찾을 수 없으면 '기타') */
export function note_category_label(type: string, custom: CustomListItem[]) {
  if ((note_category_keys as string[]).includes(type)) return note_categories[type as NoteCategory];
  return custom.find((item) => item.id === type)?.label ?? note_categories.other;
}
