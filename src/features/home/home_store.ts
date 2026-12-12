"use client";

// HOME 저장소 (화면이 쓰는 훅과 저장 함수).
// 일정·특이사항 메모·직접 만든 유형은 팀 DB(Supabase eyum_dev)에 저장한다 (2026-12-10 연결, home_db.ts).
//  - 팀원 모두에게 같은 일정·메모가 보인다. 로그인하지 않으면 읽지도 쓰지도 않고 로그인 안내를 보인다.
//  - 저장 함수는 모두 Promise를 돌려준다. 실패하면 HomeStoreError(화면에 보일 안내)로 끝난다.
//  - 팀 DB 연결 설정(.env.local의 NEXT_PUBLIC_SUPABASE_URL·NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)이 없는 개발 PC에서는
//    전처럼 이 브라우저 localStorage에 저장한다(team_mode = false). 다른 기기·팀원과 공유되지 않는다.
// 개인 화면 설정(도시·통화·국가 목록, 기본 유형 숨기기)과 알림 읽음 표시는 계속 이 브라우저 localStorage에 둔다 (2026-12-08 협의).
// 개발용 예시 데이터는 넣지 않는다. 비어 있으면 빈 상태를 보여 준다.
import { useMemo, useSyncExternalStore } from "react";
import { account_client } from "../login_management/account_session";
import { colors_missing_text, create_team_store, edited_elsewhere, HomeStoreError, new_id, normalize_event, type CustomKind, type StoredEvent, type TeamData } from "./home_db";
import {
  cities,
  currencies,
  default_countries,
  default_currencies,
  default_timezones,
  fixed_currencies,
  listed_currencies_default,
  fixed_timezones,
  event_type_keys,
  custom_label_max,
  custom_type_max,
  is_custom_type,
  is_event_type,
  type CustomEventType,
  type CustomTypeId,
  note_category_keys,
  type CustomListItem,
  type NoteCategory,
  hq_timezone,
  type EventType,
  is_type_color,
  event_type_color,
  builtin_aliases,
  type TypeColor,
} from "./home_constants";
import { is_valid_time_zone, type EventInput } from "./home_time";
import { world_country_codes } from "./world_countries";

export const keys = {
  events: "eyum_home:events:v1",
  notes: "eyum_home:notes:v1",
  prefs: "eyum_home:prefs:v1",
  notices_done: "eyum_home:notices_done:v1",
  notices_read: "eyum_home:notices_read:v1",
  notices_purged: "eyum_home:notices_purged:v1",
  /** 각 탭 메모 아이콘을 끌어 옮긴 자리 (화면 오른쪽·아래에서 떨어진 거리 px) */
  note_button: "eyum_home:note_button:v1",
} as const;
type StoreKey = (typeof keys)[keyof typeof keys];

const change_event = "eyum_home:change";
const unavailable = "\u0000unavailable";

export { HomeStoreError, new_id };
export type { StoredEvent };

/** 팀 DB 연결 설정이 있으면 true (일정·메모·직접 만든 유형을 팀 DB에 저장). 없으면 이 브라우저에 저장 */
export const team_mode = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim());
/** 팀 DB 저장소 (team_mode일 때만 쓴다) */
export const team = create_team_store(account_client);

/** 팀 DB에서 읽은 일정·메모·유형 (화면이 떠 있는 동안 구독) */
export function useTeamData(): TeamData {
  return useSyncExternalStore(team.subscribe, team.get, team.get_server);
}

/**
 * countries: 국가 선택 목록에 보이는 국가 (기본 싱가포르·프랑스 + 사용자가 추가한 국가)
 * removed_default_countries: 목록에서 뺀 기본 국가 (다시 [+ 국가 추가]로 넣으면 지워진다)
 */
/** hidden_event_types: 목록에서 뺀 기본 일정 유형(기타 제외) / deleted_event_types: 그중 삭제한 것(편집 창에도 안 보임) / custom_event_types: 직접 만든 일정 유형 */
export type HomePrefs = {
  timezones: string[];
  currencies: string[];
  countries: string[];
  removed_default_countries: string[];
  hidden_event_types: EventType[];
  deleted_event_types: EventType[];
  custom_event_types: CustomEventType[];
  /** 메모의 관련 업무 목록 (일정 유형과 같은 방식) */
  hidden_note_categories: NoteCategory[];
  deleted_note_categories: NoteCategory[];
  custom_note_categories: CustomListItem[];
  /** 현지 시각에서 사용자가 직접 추가한 곳 (국가 추가 목록의 '직접 추가한 곳') */
  custom_cities: CustomCity[];
  /** 국가 추가 목록에서 ✎ 목록 편집으로 숨긴 기본 항목(시간대). 직접 추가에서 그 나라를 고르면 되살린다 */
  hidden_cities: string[];
  /** 통화 추가 목록에서 ✎ 목록 편집으로 뺀 기본 통화(앞 10개). [+ 통화 추가]에서 다시 고르면 되살린다 */
  hidden_currencies: string[];
  /** [+ 통화 추가]로 목록에 넣은 통화 (기본 10개 밖) */
  extra_currencies: string[];
  /** 캘린더 [해외 공휴일]을 끈 상태 (싱가포르·프랑스 공휴일 숨김, 한국은 늘 표시). 기본 false = 켜짐 */
  hide_foreign_holidays: boolean;
  /** [해외 공휴일] 창에서 고른 국가 (한국 제외, 최대 3곳). null = 아직 고른 적 없음 → 일정에 쓰인 국가를 자동으로 (calendar_card.tsx) */
  holiday_countries: string[] | null;
  /** 휴일 국가 창에서 넣은 국가 (일정에 안 쓰는 국가도 칩 줄에 남게, 꺼 둔 것 포함, 2026-12-12 채채) */
  holiday_chip_extra: string[];
  /** 휴일 국가 창에서 ×로 칩 줄에서 뺀 국가 (일정에 쓰여도 칩에 안 나옴, 다시 넣으면 되살림) */
  holiday_chip_hidden: string[];
  /** 일정 등록 창 [관련 국가] 목록에서 ×로 뺀 국가 (2026-12-10 담당자 요청). 그 창 목록에서만 빠지고 캘린더 [국가] 필터에는 그대로 남는다.
   *  [+ 국가 추가]에서 그 국가를 다시 고르면 되살린다 */
  hidden_event_countries: string[];
  /** 메모 작성·수정 창 [관련 국가] 목록에서 ×로 뺀 국가 (2026-12-11 담당자 요청). 일정 창 목록·메모 [국가] 필터에는 영향 없음.
   *  [+ 국가 추가]에서 그 국가를 다시 고르면 되살린다 */
  hidden_note_countries: string[];
  /** 일정 유형 색 (팀 DB 연결 설정이 없는 PC만 여기에. 연결 시에는 팀 공용 표 home_event_type_colors, 2026-12-11) */
  event_type_colors: Record<string, TypeColor>;
  /** 일정 유형 목록 순서 (앞부터 유형 ID, 기타 제외). 팀 DB 연결 시 팀 공용 (home_event_type_colors.sort_order), 2026-12-11 */
  event_type_order: string[];
  /** 유형 편집 목록에서 [삭제]한 직접 만든 유형 (팀 DB에는 지우는 권한이 없어 이 브라우저 목록에서만 안 보임, 2026-12-12 채채 요청). 같은 이름으로 다시 추가하면 되살아남 */
  removed_custom_types: string[];
};

/** 직접 추가한 곳. timezone(IANA)이 시각 띠의 키라서 같은 시간대는 한 번만 넣는다.
 *  city는 시간대가 여러 개인 나라만(예: 인도네시아(자카르타)), 시간대가 하나인 나라는 빈 값(나라 이름만 보임) */
export type CustomCity = { timezone: string; city: string; country_code: string };
export const custom_city_name_max = 20;

function parse_custom_cities(raw: unknown): CustomCity[] {
  if (!Array.isArray(raw)) return [];
  const list: CustomCity[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const timezone = text(entry.timezone);
    const city = text(entry.city).trim().slice(0, custom_city_name_max);
    const country_code = text(entry.country_code);
    if (!is_valid_time_zone(timezone) || !world_country_codes.has(country_code) || list.some((saved) => saved.timezone === timezone)) continue;
    list.push({ timezone, city, country_code });
  }
  // 개수 제한 없음 (2026-12-07 담당자: 많으면 이용자가 목록 편집에서 정리)
  return list;
}

/** unavailable: 이 브라우저 저장소를 쓸 수 없음 / signed_out: 로그인 안 함(팀 DB) / error: 팀 DB에서 읽지 못함(message에 안내) */
export type StoreState<T> = { status: "loading" | "ready" | "unavailable" | "signed_out" | "error"; value: T; message?: string };

/** 일정·메모 목록 자리에 보일 상태 안내 (없으면 null). noun: 일정·메모 */
export function store_notice(state: Pick<StoreState<unknown>, "status" | "message">, noun: string): { title: string; sub?: string; alert?: boolean } | null {
  if (state.status === "loading") return { title: `${noun} 불러오는 중…` };
  if (state.status === "unavailable") return { title: `${noun}${noun === "메모" ? "를" : "을"} 불러올 수 없음`, sub: "이 브라우저의 저장소 사용 불가", alert: true };
  if (state.status === "signed_out") return { title: `로그인하면 팀 ${noun} 표시`, sub: "왼쪽 아래 계정에서 로그인" };
  if (state.status === "error") return { title: `${noun}${noun === "메모" ? "를" : "을"} 불러올 수 없음`, sub: state.message || "잠시 뒤 다시 시도", alert: true };
  return null;
}

// ---------------- 공통 읽기·쓰기 ----------------

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(change_event, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(change_event, callback);
  };
}

export function read_raw(key: StoreKey): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return unavailable;
  }
}

export function write(key: StoreKey, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new HomeStoreError("이 브라우저에 저장하지 못했습니다. 저장 공간이나 브라우저의 사이트 데이터 설정을 확인해 주세요.");
  }
  window.dispatchEvent(new Event(change_event));
}

export function parse_json(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function useStored<T>(key: StoreKey, parse: (raw: unknown) => T): StoreState<T> {
  const raw = useSyncExternalStore(subscribe, () => read_raw(key), () => undefined);
  return useMemo(() => {
    if (raw === undefined) return { status: "loading", value: parse(null) };
    if (raw === unavailable) return { status: "unavailable", value: parse(null) };
    return { status: "ready", value: parse(parse_json(raw)) };
  }, [raw, parse]);
}

export const text = (value: unknown) => (typeof value === "string" ? value : "");
export const nullable_text = (value: unknown) => (typeof value === "string" && value ? value : null);
/** 작성자 이름. 예전에 로그인 없이 저장된 '로그인 전 사용자'는 이름이 없는 것으로 본다 */
export const author_text = (value: unknown) => {
  const name = text(value).trim();
  return name === "로그인 전 사용자" ? "" : name;
};
const is_date = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

// ---------------- 일정 ----------------

function parse_events(raw: unknown): StoredEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): StoredEvent[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (!text(row.id) || !text(row.title) || !is_date(row.start_date) || !is_date(row.end_date)) return [];
    // 기본 유형이거나 직접 만든 유형(custom:…)이면 그대로, 모르는 값이면 '기타'
    const event_type = is_event_type(row.event_type) ? row.event_type : "other";
    const all_day = row.all_day !== false;
    return [
      {
        id: text(row.id),
        title: text(row.title),
        event_type,
        start_date: text(row.start_date),
        end_date: text(row.end_date) < text(row.start_date) ? text(row.start_date) : text(row.end_date),
        all_day,
        start_time: all_day ? null : nullable_text(row.start_time),
        end_time: all_day ? null : nullable_text(row.end_time),
        timezone: is_valid_time_zone(text(row.timezone)) ? text(row.timezone) : hq_timezone,
        timezone_place: nullable_text(row.timezone_place)?.slice(0, 40) ?? null,
        country_code: nullable_text(row.country_code),
        memo: text(row.memo),
        created_by: author_text(row.created_by),
        created_at: text(row.created_at),
        updated_at: text(row.updated_at),
      },
    ];
  });
}

/** 기본 유형과 이름이 같은 직접 만든 유형으로 저장된 일정은 기본 유형으로 보인다 (home_constants builtin_aliases, DB 값은 그대로) */
function merge_event_types(list: StoredEvent[], custom: CustomEventType[]): StoredEvent[] {
  const aliases = builtin_aliases(custom);
  if (aliases.size === 0) return list;
  return list.map((event) => (aliases.has(event.event_type) ? { ...event, event_type: aliases.get(event.event_type)! } : event));
}

export function useHomeEvents(): StoreState<StoredEvent[]> {
  // team_mode는 화면이 떠 있는 동안 바뀌지 않으므로 훅 순서가 늘 같다
  if (team_mode) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const data = useTeamData();
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useMemo(() => ({ status: data.status, value: merge_event_types(data.events, data.event_types), message: data.message }), [data]);
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const stored = useStored(keys.events, parse_events);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const custom = useStored(keys.prefs, parse_prefs).value.custom_event_types;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useMemo(() => ({ ...stored, value: merge_event_types(stored.value, custom) }), [stored, custom]);
}

/** 일정 저장. 작성자는 팀 DB가 로그인한 사람으로 정한다 (author는 이 브라우저에 저장할 때만 쓴다) */
export async function create_event(input: EventInput, author: string): Promise<StoredEvent> {
  if (team_mode) return team.create_event(input);
  const now = new Date().toISOString();
  const saved: StoredEvent = { ...normalize_event(input), id: new_id(), created_by: author, created_at: now, updated_at: now };
  write(keys.events, [...parse_events(parse_json(read_raw(keys.events))), saved]);
  return saved;
}

/** opened_updated_at: 수정 창을 열 때 본 일정의 updated_at. 그 사이 다른 곳에서 먼저 저장했으면 덮어쓰지 않는다 (PR #51 검토) */
export async function update_event(id: string, input: EventInput, opened_updated_at?: string): Promise<StoredEvent> {
  if (team_mode) return team.update_event(id, input, opened_updated_at);
  const list = parse_events(parse_json(read_raw(keys.events)));
  const before = list.find((event) => event.id === id);
  if (!before) throw new HomeStoreError("이미 삭제된 일정입니다.");
  if (opened_updated_at && before.updated_at && before.updated_at !== opened_updated_at) throw new HomeStoreError(edited_elsewhere.replace("다른 팀원이", "다른 창에서"));
  const saved: StoredEvent = { ...before, ...normalize_event(input), updated_at: new Date().toISOString() };
  write(keys.events, list.map((event) => (event.id === id ? saved : event)));
  return saved;
}

export async function delete_event(id: string): Promise<void> {
  if (team_mode) return team.delete_event(id);
  const list = parse_events(parse_json(read_raw(keys.events)));
  if (!list.some((event) => event.id === id)) throw new HomeStoreError("이미 삭제된 일정입니다.");
  write(keys.events, list.filter((event) => event.id !== id));
}

// 특이사항 메모는 notes_store.ts (탭 공용 메모로 바뀔 예정이라 따로 둔다)

// ---------------- 화면 설정 (도시·통화) ----------------

const currency_codes: string[] = currencies.map((currency) => currency.code);


/** 고칠 수 있는 목록 하나(뺀 기본 항목·삭제한 기본 항목·직접 만든 항목)를 저장값에서 읽는다. 삭제한 항목은 늘 뺀 상태 */
function parse_editable<K extends string>(row: Record<string, unknown>, names: { hidden: string; deleted: string; custom: string }, keys: readonly K[]) {
  const keys_of = (value: unknown) =>
    Array.isArray(value) ? [...new Set(value.filter((key): key is K => typeof key === "string" && key !== "other" && (keys as readonly string[]).includes(key)))] : [];
  const deleted = keys_of(row[names.deleted]);
  const hidden = [...new Set([...keys_of(row[names.hidden]), ...deleted])];
  const custom: CustomListItem[] = [];
  for (const item of Array.isArray(row[names.custom]) ? (row[names.custom] as unknown[]) : []) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, custom_label_max) : "";
    if (!is_custom_type(entry.id) || !label || custom.some((saved) => saved.id === entry.id)) continue;
    const is_deleted = entry.deleted === true;
    custom.push({ id: entry.id, label, hidden: is_deleted || entry.hidden === true, deleted: is_deleted });
  }
  return { hidden, deleted, custom: custom.slice(0, custom_type_max) };
}

function parse_type_colors(raw: unknown): Record<string, TypeColor> {
  const found: Record<string, TypeColor> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return found;
  for (const [type, color] of Object.entries(raw as Record<string, unknown>)) if (is_event_type(type) && is_type_color(color)) found[type] = color;
  return found;
}

function parse_prefs(raw: unknown): HomePrefs {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const zones = Array.isArray(row.timezones) ? [...new Set(row.timezones.filter((zone): zone is string => typeof zone === "string" && is_valid_time_zone(zone)))] : [];
  const codes_of = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((code): code is string => typeof code === "string" && currency_codes.includes(code)))] : []);
  const picked = codes_of(row.currencies);
  // 고른 것 중 기본 항목은 정해진 순서로 맨 앞에, 그 뒤에 사용자가 추가한 항목. 처음(저장값 없음)에는 기본 항목 전부
  const front_first = (picked_list: string[], fixed: string[]) => [
    ...fixed.filter((item) => picked_list.includes(item)),
    ...picked_list.filter((item) => !fixed.includes(item)),
  ];
  const removed_default_countries = Array.isArray(row.removed_default_countries) ? [...new Set(row.removed_default_countries.filter((code): code is string => typeof code === "string" && default_countries.includes(code)))] : [];
  const countries = Array.isArray(row.countries) ? [...new Set(row.countries.filter((code): code is string => typeof code === "string" && world_country_codes.has(code)))] : [];
  const timezones = zones.length ? front_first(zones.includes(hq_timezone) ? zones : [hq_timezone, ...zones], fixed_timezones) : default_timezones;
  const event_list = parse_editable(row, { hidden: "hidden_event_types", deleted: "deleted_event_types", custom: "custom_event_types" }, event_type_keys);
  const note_list = parse_editable(row, { hidden: "hidden_note_categories", deleted: "deleted_note_categories", custom: "custom_note_categories" }, note_category_keys);
  return {
    // 현지 시각 개수 제한 없음 (2026-12-07 담당자 요청, 넘치는 곳은 [+N])
    timezones,
    currencies: picked.length ? front_first(picked, fixed_currencies) : default_currencies,
    // 기본 국가(싱가포르·프랑스)는 뺀 것만 빼고 늘 맨 앞에
    countries: front_first([...new Set([...default_countries.filter((code) => !removed_default_countries.includes(code)), ...countries.filter((code) => !removed_default_countries.includes(code))])], default_countries),
    removed_default_countries,
    hidden_event_types: event_list.hidden,
    deleted_event_types: event_list.deleted,
    custom_event_types: event_list.custom,
    hidden_note_categories: note_list.hidden,
    deleted_note_categories: note_list.deleted,
    custom_note_categories: note_list.custom,
    custom_cities: parse_custom_cities(row.custom_cities),
    hidden_currencies: codes_of(row.hidden_currencies).filter((code) => listed_currencies_default.includes(code)),
    extra_currencies: codes_of(row.extra_currencies).filter((code) => !listed_currencies_default.includes(code)),
    hide_foreign_holidays: row.hide_foreign_holidays === true,
    holiday_countries: Array.isArray(row.holiday_countries)
      ? [...new Set(row.holiday_countries.filter((code): code is string => typeof code === "string" && code !== "KR" && world_country_codes.has(code)))].slice(0, 3)
      : null,
    holiday_chip_extra: codes_list(row.holiday_chip_extra),
    holiday_chip_hidden: codes_list(row.holiday_chip_hidden),
    removed_custom_types: Array.isArray(row.removed_custom_types) ? [...new Set(row.removed_custom_types.filter((id): id is string => typeof id === "string" && is_custom_type(id)))] : [],
    hidden_event_countries: Array.isArray(row.hidden_event_countries) ? [...new Set(row.hidden_event_countries.filter((code): code is string => typeof code === "string" && world_country_codes.has(code)))] : [],
    hidden_note_countries: Array.isArray(row.hidden_note_countries) ? [...new Set(row.hidden_note_countries.filter((code): code is string => typeof code === "string" && world_country_codes.has(code)))] : [],
    event_type_colors: parse_type_colors(row.event_type_colors),
    event_type_order: Array.isArray(row.event_type_order) ? [...new Set(row.event_type_order.filter((type): type is string => is_event_type(type) && type !== "other"))] : [],
    hidden_cities: Array.isArray(row.hidden_cities) ? [...new Set(row.hidden_cities.filter((zone): zone is string => typeof zone === "string" && cities.some((city) => city.timezone === zone)))] : [],
  };
}

/** 나라 코드 목록 (한국 제외, 겹침 제거) */
function codes_list(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((code): code is string => typeof code === "string" && code !== "KR" && world_country_codes.has(code)))] : [];
}

/** 기본 유형과 이름이 같은 직접 만든 유형은 목록·편집 창에서 뺀다 (기본 유형 하나만 보이게, 2026-12-11) */
const without_aliases = (custom: CustomEventType[]) => {
  const aliases = builtin_aliases(custom);
  return aliases.size === 0 ? custom : custom.map((item) => (aliases.has(item.id) ? { ...item, hidden: true, deleted: true } : item));
};

/**
 * 화면 설정. 팀 DB 연결 시 일정 유형 목록은 팀 공용으로 바꿔 준다:
 * 직접 만든 일정 유형·메모 관련 업무는 home_custom_types, 기본 일정 유형 빼기는 home_event_type_colors.hidden (2026-12-11부터, 각자 브라우저에 뺀 값은 쓰지 않음)
 */
export function useHomePrefs(): StoreState<HomePrefs> {
  const stored = useStored(keys.prefs, parse_prefs);
  if (!team_mode) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useMemo(() => ({ ...stored, value: { ...stored.value, custom_event_types: without_aliases(stored.value.custom_event_types) } }), [stored]);
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const data = useTeamData();
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useMemo(() => {
    const hidden = data.hidden_types.filter((key): key is EventType => (event_type_keys as string[]).includes(key) && key !== "other");
    return {
      ...stored,
      value: { ...stored.value, hidden_event_types: hidden, deleted_event_types: hidden, custom_event_types: without_aliases(data.event_types), custom_note_categories: data.note_types, event_type_order: data.type_order },
    };
  }, [stored, data.hidden_types, data.event_types, data.note_types, data.type_order]);
}

export function save_prefs(patch: Partial<HomePrefs>) {
  const next = { ...patch };
  // 팀 DB 연결 시 직접 만든 유형은 팀 표에 저장한다 (add_custom_type·set_custom_type_deleted). 브라우저 설정에는 쓰지 않는다
  if (team_mode) {
    delete next.custom_event_types;
    delete next.custom_note_categories;
  }
  write(keys.prefs, { ...parse_prefs(parse_json(read_raw(keys.prefs))), ...next });
}

/** 직접 만든 유형 추가 (팀 DB). 고를 ID를 돌려준다: 같은 이름이 있으면 그 ID, 지운 이름이면 복구한 ID */
export const add_custom_type = (kind: CustomKind, label: string, wanted_id: CustomTypeId) => team.add_custom_type(kind, label, wanted_id);
/** 직접 만든 유형 지우기·복구 (팀 DB, 팀 전체 목록에 반영) */
export const set_custom_type_deleted = (id: string, deleted: boolean) => team.set_custom_type_deleted(id, deleted);
/** 뺀 직접 만든 유형을 팀 목록에서 완전히 지우기 (팀 DB, 마이그레이션 20261212000900) */
export const purge_custom_type = (id: string) => team.purge_custom_type(id);
/**
 * 마이그레이션 20261212000900(메모 관련 업무 '탭' 묶음·유형 완전히 지우기)을 쓸 수 있는지.
 * 브라우저 저장 모드는 늘 true, 팀 DB는 그 칸을 읽었을 때만
 */
export function usePurgeReady(): boolean {
  const data = useTeamData();
  return !team_mode || data.purge_ready;
}
/** 기본 일정 유형 빼기·되살리기 (팀 DB, 팀 전체 목록에 반영 — 직접 만든 유형과 같게, 2026-12-11) */
export const set_event_type_hidden = (id: string, hidden: boolean) => team.set_event_type_hidden(id, hidden);

// ---------------- 일정 유형 색 (2026-12-11) ----------------

/**
 * 고른 색 (유형 ID → 색 이름, 고르지 않은 유형은 없음 → home_constants의 event_type_color가 처음 색으로).
 * can_pick: 지금 색을 고를 수 있는지 (팀 DB에 색 표가 없으면 false, why에 안내)
 */
export function useEventTypeColors(): { colors: Record<string, TypeColor>; color_of: (type: string) => TypeColor; can_pick: boolean; why: string } {
  const stored = useStored(keys.prefs, parse_prefs);
  // 직접 만든 유형의 처음 색은 만든 순서로 정한다 (팀 DB 연결 시 팀 공용 목록 순서)
  // 기본 유형과 이름이 같아 합쳐진 유형은 그 기본 유형 색, 차례에서도 뺀다
  const resolver = (custom: CustomEventType[], colors: Record<string, TypeColor>) => {
    const aliases = builtin_aliases(custom);
    const ids = custom.filter((item) => !aliases.has(item.id)).map((item) => item.id);
    return (type: string) => event_type_color(aliases.get(type) ?? type, colors, ids);
  };
  if (!team_mode) {
    const colors = stored.value.event_type_colors;
    return { colors, color_of: resolver(stored.value.custom_event_types, colors), can_pick: stored.status === "ready", why: "" };
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const data = useTeamData();
  return {
    colors: data.type_colors,
    color_of: resolver(data.event_types, data.type_colors),
    can_pick: data.status === "ready" && data.type_colors_ready,
    why: data.status !== "ready" ? "로그인한 뒤 색을 고를 수 있습니다." : data.type_colors_ready ? "" : colors_missing_text,
  };
}

/** 일정 유형 목록 순서 저장 (앞부터 유형 ID, 기타 제외): 팀 DB 연결 시 팀 공용, 아니면 이 브라우저 */
export async function set_event_type_order(type_ids: string[]): Promise<void> {
  if (team_mode) return team.set_event_type_order(type_ids);
  save_prefs({ event_type_order: type_ids });
}

/** 색 고르기: 팀 DB 연결 시 팀 공용(팀원 모두 같은 색), 아니면 이 브라우저 */
export async function set_event_type_color(type: string, color: TypeColor): Promise<void> {
  if (team_mode) return team.set_event_type_color(type, color);
  const prefs = parse_prefs(parse_json(read_raw(keys.prefs)));
  save_prefs({ event_type_colors: { ...prefs.event_type_colors, [type]: color } });
}

// ---------------- 확인할 알림: HOME에서 [확인](읽음)·[지우기](숨김)한 알림 ----------------
// HOME에서만 적용한다. 각 탭의 읽음·처리 완료 상태는 바꾸지 않는다 (탭 알림 주소는 조회만).
// 같은 알림이 다시 감지되면(감지 시각이 바뀌면) 다시 안 읽음·보임이 되도록 '탭:알림 id:감지 시각'으로 기억한다.
const notice_keys_max = 300;
type NoticeListKey = typeof keys.notices_done | typeof keys.notices_read | typeof keys.notices_purged;

const parse_notice_keys = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string" && value.length > 0).slice(-notice_keys_max) : [];

function add_notice_keys(key: NoticeListKey, added: string[]) {
  const before = parse_notice_keys(parse_json(read_raw(key)));
  write(key, [...before.filter((value) => !added.includes(value)), ...added].slice(-notice_keys_max));
}

function remove_notice_keys(key: NoticeListKey, removed: string[]) {
  write(key, parse_notice_keys(parse_json(read_raw(key))).filter((value) => !removed.includes(value)));
}

/** [지우기]한 알림 (HOME 목록에서 숨김, 최근 300건) */
export const useNoticesDone = () => useStored(keys.notices_done, parse_notice_keys);
export const mark_notices_done = (notice_keys: string[]) => add_notice_keys(keys.notices_done, notice_keys);
export const unmark_notices_done = (notice_keys: string[]) => remove_notice_keys(keys.notices_done, notice_keys);

/** [확인]한 알림 (HOME에서 빨간 점만 끔, 최근 300건) */
export const useNoticesRead = () => useStored(keys.notices_read, parse_notice_keys);
export const mark_notices_read = (notice_keys: string[]) => add_notice_keys(keys.notices_read, notice_keys);

/** [완전 삭제]한 알림 (지운 알림 목록에서도 빼고 되돌릴 수 없음, 최근 300건). 다시 감지되면 새 알림으로 보인다 */
export const useNoticesPurged = () => useStored(keys.notices_purged, parse_notice_keys);
export function purge_notices(notice_keys: string[]) {
  add_notice_keys(keys.notices_purged, notice_keys);
  remove_notice_keys(keys.notices_done, notice_keys);
}
