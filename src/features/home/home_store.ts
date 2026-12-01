"use client";

// HOME 저장소.
// E:YUM DB에는 아직 HOME 일정·메모·사용자 설정 테이블이 없다(마이그레이션은 이번 작업 범위 밖).
// 그래서 제품 관리 탭의 임시 저장(use_form_draft)과 같은 브라우저 localStorage에 저장한다.
//  - 새로고침·재접속(같은 브라우저)에는 유지된다. 다른 기기·다른 팀원과는 공유되지 않는다.
//  - 팀 공유 DB 계약이 생기면 이 파일의 읽기·쓰기만 바꾸면 된다.
// 개발용 예시 데이터는 넣지 않는다. 비어 있으면 빈 상태를 보여 준다.
import { useMemo, useSyncExternalStore } from "react";
import {
  currencies,
  default_countries,
  default_currencies,
  default_timezones,
  fixed_currencies,
  fixed_timezones,
  event_type_keys,
  hq_timezone,
  max_cities,
  type EventType,
} from "./home_constants";
import { is_valid_time_zone, type EventInput } from "./home_time";
import { world_country_codes } from "./world_countries";

export const keys = {
  events: "eyum_home:events:v1",
  notes: "eyum_home:notes:v1",
  prefs: "eyum_home:prefs:v1",
} as const;
type StoreKey = (typeof keys)[keyof typeof keys];

const change_event = "eyum_home:change";
const unavailable = "\u0000unavailable";

export class HomeStoreError extends Error {}

export type StoredEvent = EventInput & {
  id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

/** countries: 국가 선택 목록에 보이는 국가 (기본 싱가포르·프랑스 + 사용자가 추가한 국가) */
export type HomePrefs = { timezones: string[]; currencies: string[]; countries: string[] };

export type StoreState<T> = { status: "loading" | "ready" | "unavailable"; value: T };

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
export const new_id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

// ---------------- 일정 ----------------

function parse_events(raw: unknown): StoredEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): StoredEvent[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (!text(row.id) || !text(row.title) || !is_date(row.start_date) || !is_date(row.end_date)) return [];
    const event_type = event_type_keys.includes(row.event_type as EventType) ? (row.event_type as EventType) : "other";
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
        country_code: nullable_text(row.country_code),
        memo: text(row.memo),
        created_by: author_text(row.created_by),
        created_at: text(row.created_at),
        updated_at: text(row.updated_at),
      },
    ];
  });
}

export function useHomeEvents() {
  return useStored(keys.events, parse_events);
}

function normalize_event(input: EventInput): EventInput {
  return {
    ...input,
    title: input.title.trim(),
    memo: input.memo.trim(),
    country_code: input.country_code || null,
    start_time: input.all_day ? null : input.start_time,
    end_time: input.all_day ? null : input.end_time,
    timezone: input.all_day ? hq_timezone : input.timezone,
  };
}

export function create_event(input: EventInput, author: string): StoredEvent {
  const now = new Date().toISOString();
  const saved: StoredEvent = { ...normalize_event(input), id: new_id(), created_by: author, created_at: now, updated_at: now };
  write(keys.events, [...parse_events(parse_json(read_raw(keys.events))), saved]);
  return saved;
}

export function update_event(id: string, input: EventInput): StoredEvent {
  const list = parse_events(parse_json(read_raw(keys.events)));
  const before = list.find((event) => event.id === id);
  if (!before) throw new HomeStoreError("이미 삭제된 일정입니다.");
  const saved: StoredEvent = { ...before, ...normalize_event(input), updated_at: new Date().toISOString() };
  write(keys.events, list.map((event) => (event.id === id ? saved : event)));
  return saved;
}

export function delete_event(id: string) {
  const list = parse_events(parse_json(read_raw(keys.events)));
  if (!list.some((event) => event.id === id)) throw new HomeStoreError("이미 삭제된 일정입니다.");
  write(keys.events, list.filter((event) => event.id !== id));
}

// 특이사항 메모는 notes_store.ts (탭 공용 메모로 바뀔 예정이라 따로 둔다)

// ---------------- 화면 설정 (도시·통화) ----------------

const currency_codes: string[] = currencies.map((currency) => currency.code);


function parse_prefs(raw: unknown): HomePrefs {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const zones = Array.isArray(row.timezones) ? [...new Set(row.timezones.filter((zone): zone is string => typeof zone === "string" && is_valid_time_zone(zone)))] : [];
  const picked = Array.isArray(row.currencies) ? [...new Set(row.currencies.filter((code): code is string => typeof code === "string" && currency_codes.includes(code)))] : [];
  // 고른 것 중 기본 항목은 정해진 순서로 맨 앞에, 그 뒤에 사용자가 추가한 항목. 처음(저장값 없음)에는 기본 항목 전부
  const front_first = (picked_list: string[], fixed: string[]) => [
    ...fixed.filter((item) => picked_list.includes(item)),
    ...picked_list.filter((item) => !fixed.includes(item)),
  ];
  const countries = Array.isArray(row.countries) ? [...new Set(row.countries.filter((code): code is string => typeof code === "string" && world_country_codes.has(code)))] : [];
  const timezones = zones.length ? front_first(zones.includes(hq_timezone) ? zones : [hq_timezone, ...zones], fixed_timezones) : default_timezones;
  return {
    timezones: timezones.slice(0, max_cities),
    currencies: picked.length ? front_first(picked, fixed_currencies) : default_currencies,
    countries: front_first([...new Set([...default_countries, ...countries])], default_countries),
  };
}

export function useHomePrefs() {
  return useStored(keys.prefs, parse_prefs);
}

export function save_prefs(patch: Partial<HomePrefs>) {
  write(keys.prefs, { ...parse_prefs(parse_json(read_raw(keys.prefs))), ...patch });
}
