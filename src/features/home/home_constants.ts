// HOME 전용 상수. cursor_test HOME(constants.ts)의 도시·통화·일정 유형·메모 업무 구분을 옮겨 왔다.
import type { Country } from "../../lib/workspace_navigation";
import { is_note_tab, note_tabs } from "./note_tabs";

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

/**
 * 일정 유형 (2026-12-11 담당자 결정: 담당자가 쓰던 목록을 기본으로 — 전시회·상담회 / 바이어 미팅 / 결제·대금 / 선적·물류 / 서류·인증 / 기타).
 * 값(키)은 일정에 저장되므로 지우거나 바꾸지 않는다: 서류는 이름만 서류·인증으로(값 doc_deadline 그대로), 선적·물류는 새 값 logistics.
 * 해외 출장(trip)은 목록에서 빠지고 예전 일정의 이름으로만 남는다.
 */
export const event_types = {
  fair: "전시회·상담회",
  buyer_meeting: "바이어 미팅",
  payment: "결제·대금",
  logistics: "선적·물류",
  doc_deadline: "서류·인증",
  other: "기타",
  trip: "해외 출장",
} as const;
export type EventType = keyof typeof event_types;
/** 목록에 보이는 기본 유형 (이 순서) */
export const event_type_keys: EventType[] = ["fair", "buyer_meeting", "payment", "logistics", "doc_deadline", "other"];
/** 일정에 저장될 수 있는 기본 유형 값 전부 (목록에서 빠진 trip 포함, DB 허용 값과 같게) */
export const all_event_type_keys = Object.keys(event_types) as EventType[];

/**
 * 일정 유형 목록은 회사마다 다르게 쓴다: 안 쓰는 유형은 목록에서 빼고(기타는 뺄 수 없음), 필요한 유형은 추가한다.
 * 팀 DB 연결 시 기본 유형 빼기도 직접 만든 유형처럼 팀 공용 (2026-12-11 담당자 요청: 기본·직접 만든 유형을 구분하지 않음, 그 전에는 각자 브라우저).
 * 직접 만든 유형의 값은 'custom:<id>'. 목록에서 지워도(hidden) 이름은 남아, 그 유형으로 저장된 예전 일정에 이름이 그대로 보인다.
 */
export type CustomTypeId = `custom:${string}`;
export type EventTypeId = EventType | CustomTypeId;
/** hidden: 목록에서 뺌(되돌리기 가능) / deleted: 삭제(편집 창에서도 사라짐, 같은 이름으로 다시 추가하면 되살아남). 이름은 예전 일정 표시에 계속 쓴다 */
/** purged: 팀 목록에서 완전히 지운 유형 (편집 목록에서도 빠짐, 이름은 예전 일정·메모 표시에만, 마이그레이션 20261212000900) */
export type CustomListItem = { id: CustomTypeId; label: string; hidden: boolean; deleted: boolean; purged?: boolean };
export type CustomEventType = CustomListItem;
export const custom_type_max = 30;
export const custom_label_max = 20;
export const is_custom_type = (value: unknown): value is CustomTypeId => typeof value === "string" && /^custom:[a-z0-9-]{1,40}$/.test(value);
export const is_event_type = (value: unknown): value is EventTypeId => (typeof value === "string" && (all_event_type_keys as string[]).includes(value)) || is_custom_type(value);
/** 이름 비교 기준 (공백·대소문자 무시, 편집 창·DB home_label_key와 같게) */
export const label_key = (text: string) => text.replace(/\s+/g, "").toLowerCase();
/**
 * 기본 유형과 이름이 같은 직접 만든 유형 → 그 기본 유형 (2026-12-11: 담당자가 직접 만들어 쓰던 선적·물류·서류·인증이 기본 유형이 되어 하나로 합침).
 * 그 유형으로 저장된 일정은 기본 유형으로 보이고, 목록·편집 창에는 기본 유형 하나만 보인다. DB에 저장된 일정 값은 바꾸지 않는다
 */
export function builtin_aliases(custom: readonly { id: string; label: string }[]): Map<string, EventType> {
  const by_label = new Map(event_type_keys.map((key) => [label_key(event_types[key]), key] as const));
  const found = new Map<string, EventType>();
  for (const item of custom) {
    const key = by_label.get(label_key(item.label));
    if (key) found.set(item.id, key);
  }
  return found;
}

/** 일정 유형 이름 (직접 만든 유형은 이름을, 찾을 수 없으면 '기타') */
export function event_type_label(type: string, custom: CustomEventType[]) {
  if ((all_event_type_keys as string[]).includes(type)) return event_types[type as EventType];
  return custom.find((item) => item.id === type)?.label ?? event_types.other;
}

/**
 * 일정 유형 색 (2026-12-11 담당자 결정: 유형마다 색. 같은 날 색 고르기는 빼고 겹치지 않게 자동으로).
 * 쓰는 색은 이 8가지뿐: 모두 옅은 바탕 + 같은 계열 진한 글자로 글자가 잘 읽히게 맞춘 값.
 * 바탕은 아주 연하게 두고 유형은 주로 글자 색으로 구분한다 (같은 날 바탕을 진하게 바꿔 봤다가 담당자가 원래의 가벼운 느낌을 골라 되돌림).
 * 바탕이 비슷한 두 쌍만 글자·점 색을 벌림: 초록 글자는 더 초록(#1f6a35)·청록 글자는 더 푸르게(#0a5f7a) → 글자 색 차이 17.7 → 50.4,
 * 보라 글자는 더 붉은 보라(#6b3aa6) → 파랑과 26.4 → 34.6. 글자 대비는 바탕에서 5.5 이상, 마우스 올림 바탕에서 5.2 이상.
 * 빨강은 쓰지 않는다(일요일·한국 공휴일 글자). 파랑은 옅은 바탕이라 토요일 숫자와 겹치지 않는다.
 * bg 막대 바탕 / hover 마우스 올림 바탕 / fg 막대 글자 / dot 시간 일정 점·색 고르기 점
 */
export const type_colors = {
  // 2026-12-12 채채: 한때 갈색으로 바꿨다가 다시 대시보드 초록으로 되돌림 (전시회·상담회 기본 색)
  green: { name: "초록", bg: "#e6efe7", hover: "#d6e4d8", fg: "#2f5b3a", dot: "#38643f" },
  blue: { name: "파랑", bg: "#e6eefb", hover: "#d5e2f7", fg: "#24569e", dot: "#4a7fd0" },
  purple: { name: "보라", bg: "#efeafb", hover: "#e2d9f6", fg: "#6b3aa6", dot: "#8466cf" },
  orange: { name: "주황", bg: "#fdefdf", hover: "#f9e0c4", fg: "#94470b", dot: "#e08a2e" },
  teal: { name: "청록", bg: "#e1f3f4", hover: "#cce9eb", fg: "#0a5f7a", dot: "#2b93b0" },
  pink: { name: "분홍", bg: "#fbe9f1", hover: "#f5d6e4", fg: "#9e3362", dot: "#d9669a" },
  yellow: { name: "노랑", bg: "#faf3d2", hover: "#f3e7b3", fg: "#735800", dot: "#c9a10f" },
  gray: { name: "회색", bg: "#eef1f5", hover: "#e1e6ee", fg: "#55607a", dot: "#8a94a8" },
} as const;
export type TypeColor = keyof typeof type_colors;
export const type_color_keys = Object.keys(type_colors) as TypeColor[];
export const is_type_color = (value: unknown): value is TypeColor => typeof value === "string" && (type_color_keys as string[]).includes(value);
/** 처음 색 (아무도 고르지 않았을 때). 기타는 회색, 해외 출장(예전 일정만)은 노랑 */
export const default_type_colors: Record<EventType, TypeColor> = { fair: "green", buyer_meeting: "purple", payment: "teal", logistics: "blue", doc_deadline: "orange", other: "gray", trip: "yellow" };
/**
 * 직접 만든 유형의 처음 색: 만든 순서대로 이 차례 (2026-12-11 담당자 지적 — 직접 만든 유형이 모두 회색이라 구분이 안 됨).
 * 기본 유형이 안 쓰는 분홍·노랑부터, 그다음은 기본 유형 색을 다시 쓴다(빼 둔 기본 유형 색이 빌 수 있음). 회색은 기타 몫이라 넣지 않는다.
 * 순서는 팀 공용 목록(만든 시각 순, 지운 유형 포함)이라 팀원 모두 같은 색이고, 하나를 지워도 다른 유형 색이 바뀌지 않는다
 */
export const custom_type_color_order: TypeColor[] = ["pink", "yellow", "blue", "orange", "teal", "purple", "green"];
/** 유형 → 색 (고른 색 → 처음 색: 기본 유형은 정해 둔 색, 직접 만든 유형은 만든 순서 차례 → 회색). custom_ids: 직접 만든 유형 ID (만든 순서, 지운 것 포함) */
export function event_type_color(type: string, picked: Record<string, TypeColor>, custom_ids: readonly string[] = []): TypeColor {
  if (picked[type]) return picked[type];
  if (type in default_type_colors) return default_type_colors[type as EventType];
  const index = custom_ids.indexOf(type);
  return index >= 0 ? custom_type_color_order[index % custom_type_color_order.length] : "gray";
}
/**
 * 새로 넣거나 다시 넣는 유형에 줄 색 (2026-12-11 담당자 요청 — 색 고르기를 빼고 겹치지 않게 자동으로):
 * 지금 목록에서 아무도 안 쓰는 색을 custom_type_color_order 차례로, 회색(기타 몫)은 마지막. 다 쓰였으면 가장 적게 쓰인 색
 */
export function free_type_color(used: readonly TypeColor[]): TypeColor {
  const order: TypeColor[] = [...custom_type_color_order, ...type_color_keys.filter((color) => !custom_type_color_order.includes(color))];
  const count = (color: TypeColor) => used.filter((item) => item === color).length;
  return order.find((color) => count(color) === 0) ?? order.reduce((best, color) => (count(color) < count(best) ? color : best), order[0]);
}
/**
 * 목록에서 색이 겹치는 유형을 정리한다: 앞(목록 위쪽)에 있는 유형은 그대로 두고, 뒤에서 같은 색을 쓰는 유형에 안 쓰는 색을 준다.
 * keys: 보이는 순서(기타 포함), of: 지금 색. 바꿀 [유형, 새 색] 목록을 돌려준다 (겹치지 않으면 빈 목록)
 */
export function dedupe_type_colors(keys: readonly string[], of: (key: string) => TypeColor): [string, TypeColor][] {
  const used: TypeColor[] = [];
  const changes: [string, TypeColor][] = [];
  // 기타(회색)는 늘 그대로이므로 먼저 자리를 잡는다
  const ordered = [...keys.filter((key) => key === "other"), ...keys.filter((key) => key !== "other")];
  for (const key of ordered) {
    const color = of(key);
    if (!used.includes(color) || key === "other" || used.length >= type_color_keys.length) {
      used.push(color);
      continue;
    }
    const next = free_type_color(used);
    changes.push([key, next]);
    used.push(next);
  }
  return changes;
}
/**
 * 아직 안 끝난 일정(끝나는 날이 오늘 이후)이 남아 있는 유형. 이 유형들의 색은 목록에서 빠졌어도 새 유형에 주지 않는다 (2026-12-11 담당자 요청).
 * 지난 일정까지 세면 쓰던 유형 색이 계속 묶여 색이 모자라므로 끝난 일정은 세지 않는다. today·end_date는 'YYYY-MM-DD'
 */
export function types_with_remaining_events(events: readonly { event_type: string; end_date: string }[], today: string): string[] {
  return [...new Set(events.filter((event) => event.end_date >= today).map((event) => event.event_type))];
}
/** 막대·칩·점이 같이 쓰는 CSS 변수 (home.module.css의 --type_bg·--type_hover·--type_fg·--type_dot) */
export function type_color_vars(color: TypeColor) {
  const value = type_colors[color];
  return { "--type_bg": value.bg, "--type_hover": value.hover, "--type_fg": value.fg, "--type_dot": value.dot } as Record<string, string>;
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
/** HOME에서 고른 관련 탭 (2026-12-12 채채: 관련 업무 '탭' 묶음). 값 'tab:<사이드바 slug>' (예: tab:labels) */
export type NoteTabCategory = `tab:${string}`;
export type NoteCategoryId = NoteCategory | CustomTypeId | NoteTabCategory;
export const is_note_tab_category = (value: unknown): value is NoteTabCategory => typeof value === "string" && value.startsWith("tab:") && is_note_tab(value.slice(4));
export const is_note_category = (value: unknown): value is NoteCategoryId =>
  (typeof value === "string" && (note_category_keys as string[]).includes(value)) || is_custom_type(value) || is_note_tab_category(value);
/** 관련 업무 '탭' 묶음 항목 (사이드바 순서) */
export const note_tab_categories = Object.entries(note_tabs).map(([slug, label]) => ({ key: `tab:${slug}` as NoteTabCategory, label }));

/** 관련 업무 이름 (직접 만든 업무는 이름을, 찾을 수 없으면 '기타') */
export function note_category_label(type: string, custom: CustomListItem[]) {
  if ((note_category_keys as string[]).includes(type)) return note_categories[type as NoteCategory];
  if (is_note_tab_category(type)) return note_tabs[type.slice(4)];
  return custom.find((item) => item.id === type)?.label ?? note_categories.other;
}
