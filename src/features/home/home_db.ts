// HOME 팀 공용 저장소: 일정(home_events)·특이사항 메모(home_notes)·직접 만든 유형(home_custom_types)·일정 유형 색(home_event_type_colors, 2026-12-11)을 팀 DB(Supabase)에서 읽고 쓴다.
// 표·권한은 supabase/migrations/20261208000200_home_shared_events_notes.sql, 작성자 이름은 20261210000100_eyum_member_names.sql.
//   - 로그인 세션은 내 계정 화면과 같은 클라이언트(account_session.tsx account_client)를 쓴다. 팀원 판별·사람·시각은 DB가 정한다.
//   - 로그인하지 않았으면 읽지도 쓰지도 않는다(status signed_out, 화면은 로그인 안내). 2026-12-10 담당자 결정.
//   - 읽기: 지우지 않은 일정·메모 전부 + 유형 전부(지운 유형의 이름도 예전 일정·메모에 보여야 함) + 팀원 이름.
//     화면을 다시 볼 때(탭 전환·창 포커스)와 2분마다 다시 읽는다. 실시간 알림(Realtime)은 쓰지 않는다 — 미정.
//   - 쓰기: 저장이 끝난 뒤(DB가 돌려준 행으로) 화면 목록을 바꾼다. 실패하면 목록은 그대로 두고 오류를 던진다(HomeStoreError).
//   - 삭제는 deleted_at만 채운다(DB가 지금 시각·사람으로 바꿈). 실제로 지우지 않는다.
// 이 파일은 React·브라우저 전용 코드를 쓰지 않는다(시험에서 가짜 클라이언트로 돌릴 수 있게). 화면용 훅은 home_store.ts·notes_store.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { event_types, hq_timezone, is_custom_type, is_event_type, label_key, is_note_category, is_type_color, type CustomListItem, type CustomTypeId, type NoteCategoryId, type TypeColor } from "./home_constants";
import { is_valid_time_zone, type EventInput } from "./home_time";
import { is_note_tab } from "./note_tabs";

export class HomeStoreError extends Error {}

/** 수정 창을 연 뒤 다른 팀원(또는 다른 창)이 같은 일정을 먼저 저장했을 때 */
export const edited_elsewhere = "다른 팀원이 이 일정을 먼저 고쳐 저장했습니다. 덮어쓰지 않았습니다. 창을 닫고 바뀐 내용을 확인한 뒤 다시 수정해 주세요.";

/** 색 표가 아직 팀 DB에 없을 때 (supabase/migrations/20261211000700_home_event_type_colors.sql 적용 전) */
export const colors_missing_text = "팀 DB에 일정 유형 설정 표가 아직 없습니다. 담당자가 DB 변경(일정 유형 색·목록)을 적용한 뒤 바꿀 수 있습니다.";

/** 로그인은 했지만 혜윰 팀원 표시(app_metadata.eyum_member)가 없는 계정 */
export const not_member_text = "혜윰 팀원으로 지정되지 않은 계정입니다. 관리자에게 팀원 지정(eyum_member)을 요청해 주세요.";

export type StoredEvent = EventInput & {
  id: string;
  /** 작성자 이름 (팀 DB: 계정 ID를 이름으로 바꾼 값. 이름을 모르면 빈 글자) */
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type NoteInput = { content: string; country_code: string | null; work_category: NoteCategoryId };

export type StoredNote = NoteInput & {
  id: string;
  /** 메모를 쓴 탭 (note_tabs.ts의 키). HOME에서 쓴 메모는 null */
  source_tab: string | null;
  /** 메모를 쓸 때 그 탭 화면 위에서 고른 수출국(?country=, 예: fr). HOME에서 탭 칩을 누르면 이 국가로 연다. 없으면 null */
  source_country: string | null;
  status: "open" | "resolved";
  resolved_by: string | null;
  resolved_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type CustomKind = "event" | "note";

/** loading: 로그인 확인·첫 읽기 중 / ready / signed_out: 로그인 안 함 / error: 첫 읽기 실패 */
export type TeamStatus = "loading" | "ready" | "signed_out" | "error";
export type TeamData = {
  status: TeamStatus;
  /** 오류 안내 (status error일 때) */
  message: string;
  events: StoredEvent[];
  notes: StoredNote[];
  /** 직접 만든 일정 유형·메모 관련 업무 (지운 것 포함: hidden·deleted가 true) */
  event_types: CustomListItem[];
  note_types: CustomListItem[];
  /** 팀이 고른 일정 유형 색 (유형 ID → 색 이름). 고르지 않은 유형은 없음 → 처음 색 */
  type_colors: Record<string, TypeColor>;
  /** 색 표(home_event_type_colors)를 읽었는지. false면 마이그레이션 적용 전이라 색 고르기·기본 유형 빼기를 막는다 */
  type_colors_ready: boolean;
  /** 팀 목록에서 뺀 기본 일정 유형 (2026-12-11부터 팀 공용, 직접 만든 유형은 event_types의 deleted) */
  hidden_types: string[];
  /** 팀이 정한 목록 순서 (유형 ID, 앞부터). 없는 유형은 정한 유형 뒤에 기본 순서로 (2026-12-11) */
  type_order: string[];
  /**
   * 마이그레이션 20261212000900(메모 관련 업무 '탭' 묶음·직접 만든 유형 완전히 지우기)을 읽었는지.
   * false면 적용 전이라 '탭' 묶음을 감추고, 유형 지우기는 전처럼 이 브라우저에서만 숨긴다
   */
  purge_ready: boolean;
};

type Row = Record<string, unknown>;
type DbError = { message?: string; code?: string; details?: string | null; hint?: string | null };
type Result = { data: unknown; error: DbError | null };

const event_columns = "id, title, event_type, start_date, end_date, all_day, start_time, end_time, timezone, timezone_place, country_code, memo, created_by, created_at, updated_at";
const note_columns = "id, content, country_code, work_category, source_tab, source_country, status, resolved_by, resolved_at, created_by, created_at, updated_at";
const type_columns = "id, kind, label, deleted_at";
const page_size = 1000;
/** 다시 볼 때(탭 전환·포커스) 이 시간(ms) 안에 읽었으면 다시 읽지 않는다 */
const fresh_ms = 15_000;
/** 화면을 보고 있는 동안 다시 읽는 간격(ms) */
export const refresh_ms = 120_000;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const nullable_text = (value: unknown) => (typeof value === "string" && value ? value : null);
const is_date = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
/** DB의 time(09:30:00) → 화면의 시:분(09:30) */
const clock = (value: unknown) => (typeof value === "string" && /^\d{2}:\d{2}/.test(value) ? value.slice(0, 5) : null);

export const new_id = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** 저장 전 정리 (앞뒤 공백, 종일이면 시간 비움, 한국 시간이면 지역 이름 비움) */
export function normalize_event(input: EventInput): EventInput {
  return {
    ...input,
    title: input.title.trim(),
    memo: input.memo.trim(),
    country_code: input.country_code || null,
    start_time: input.all_day ? null : input.start_time,
    end_time: input.all_day ? null : input.end_time,
    // 종일 일정도 현지 날짜로 넣을 수 있게 시간대를 그대로 둔다 (현지 0시 ~ 종료일 다음 날 0시)
    timezone: input.timezone,
    timezone_place: input.timezone === hq_timezone ? null : input.timezone_place?.trim().slice(0, 40) || null,
  };
}

/** DB 오류 → 화면 안내 */
function error_text(error: unknown, fallback: string) {
  const db = (error && typeof error === "object" ? error : {}) as DbError;
  const message = text(db.message);
  if (db.code === "42501" || /row-level security|permission denied/i.test(message)) return "저장 권한이 없습니다. 혜윰 팀원 계정인지 관리자에게 확인해 주세요.";
  if (/too many custom types/i.test(message)) return "직접 만든 항목은 30개까지 저장할 수 있습니다. 안 쓰는 항목을 지운 뒤 다시 추가해 주세요.";
  // 새 기본 유형(선적·물류 logistics)을 DB가 아직 모를 때 (20261211000700 마이그레이션 적용 전)
  if (/home_events_event_type_check/i.test(message)) return "팀 DB에 새 일정 유형(선적·물류)이 아직 적용되지 않았습니다. 담당자가 DB 변경을 적용한 뒤 저장할 수 있습니다.";
  if (/unknown custom type/i.test(message)) return "지워진 유형입니다. 다른 유형을 골라 주세요.";
  if (/unknown time zone/i.test(message)) return "시간대를 확인할 수 없습니다. 지역을 다시 골라 주세요.";
  if (error instanceof TypeError || /failed to fetch|network|load failed/i.test(message)) return "팀 DB에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.";
  return fallback;
}

export function create_team_store(get_client: () => SupabaseClient | null) {
  let client: SupabaseClient | null = null;
  let started = false;
  /** 지금 로그인한 사람 (name: 이름 조회 함수가 없거나 실패해도 내 이름은 보이게) */
  let user: { id: string; name: string } | null = null;
  /** 로그인했지만 팀원 표시가 없는 계정: 읽지 않고 안내만 보인다 */
  let not_member = false;
  let status: TeamStatus = "loading";
  let message = "";
  let events: Row[] = [];
  let notes: Row[] = [];
  let types: Row[] = [];
  let colors: Row[] = [];
  let colors_ready = false;
  // 완전히 지운 직접 만든 유형 ID (20261212000900). null = 칸이 없음(적용 전)
  let purged: Set<string> | null = null;
  let names: Record<string, string> = {};
  /** 저장이 끝날 때마다 올린다: 그 전에 시작한 읽기 결과는 버리고 다시 읽는다 (옛 목록으로 덮어쓰지 않게) */
  let version = 0;
  let load_token = 0;
  let loaded_at = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<() => void>();

  const empty = (next_status: TeamStatus, next_message = ""): TeamData => ({ status: next_status, message: next_message, events: [], notes: [], event_types: [], note_types: [], type_colors: {}, type_colors_ready: false, hidden_types: [], type_order: [], purge_ready: false });
  const server_data = empty("loading");
  let data: TeamData = server_data;
  let data_key = "";

  const name_of = (id: unknown) => {
    const key = text(id);
    return key ? names[key] || (key === user?.id ? user.name : "") : "";
  };

  function to_event(row: Row): StoredEvent[] {
    if (!text(row.id) || !text(row.title) || !is_date(row.start_date) || !is_date(row.end_date)) return [];
    const all_day = row.all_day !== false;
    return [{
      id: text(row.id),
      title: text(row.title),
      // 기본 유형이거나 직접 만든 유형(custom:…)이면 그대로, 모르는 값이면 '기타'
      event_type: is_event_type(row.event_type) ? row.event_type : "other",
      start_date: text(row.start_date),
      end_date: text(row.end_date) < text(row.start_date) ? text(row.start_date) : text(row.end_date),
      all_day,
      start_time: all_day ? null : clock(row.start_time),
      end_time: all_day ? null : clock(row.end_time),
      timezone: is_valid_time_zone(text(row.timezone)) ? text(row.timezone) : hq_timezone,
      timezone_place: nullable_text(row.timezone_place)?.slice(0, 40) ?? null,
      country_code: nullable_text(row.country_code),
      memo: text(row.memo),
      created_by: name_of(row.created_by),
      created_at: text(row.created_at),
      updated_at: text(row.updated_at),
    }];
  }

  function to_note(row: Row): StoredNote[] {
    if (!text(row.id) || !text(row.content)) return [];
    const resolved = row.status === "resolved";
    return [{
      id: text(row.id),
      content: text(row.content),
      country_code: nullable_text(row.country_code),
      // 기본 업무이거나 직접 만든 업무(custom:…)면 그대로, 모르는 값이면 '기타'
      work_category: is_note_category(row.work_category) ? row.work_category : "other",
      source_tab: is_note_tab(row.source_tab) ? row.source_tab : null,
      source_country: nullable_text(row.source_country),
      status: resolved ? "resolved" : "open",
      resolved_by: resolved ? name_of(row.resolved_by) || null : null,
      resolved_at: resolved ? nullable_text(row.resolved_at) : null,
      created_by: name_of(row.created_by),
      created_at: text(row.created_at),
      updated_at: text(row.updated_at),
    }];
  }

  /** 직접 만든 유형: 지운 것은 목록에서 빠지고(hidden) 편집 창에도 안 보인다(deleted). 이름은 예전 일정·메모 표시에 계속 쓴다 */
  const to_types = (kind: CustomKind): CustomListItem[] =>
    types.flatMap((row): CustomListItem[] => {
      const label = text(row.label).trim();
      if (row.kind !== kind || !is_custom_type(row.id) || !label) return [];
      const deleted = Boolean(row.deleted_at);
      return [{ id: row.id, label, hidden: deleted, deleted, ...(purged?.has(row.id) ? { purged: true } : {}) }];
    });

  const to_order = () =>
    colors
      .filter((row) => typeof row.sort_order === "number" && is_event_type(row.type_id))
      .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
      .map((row) => String(row.type_id));

  const to_colors = () => {
    const found: Record<string, TypeColor> = {};
    for (const row of colors) if (is_event_type(row.type_id) && is_type_color(row.color)) found[row.type_id] = row.color;
    return found;
  };

  /** 화면에 알린다. 내용이 그대로면 같은 객체를 유지해 다시 그리지 않는다 */
  function publish() {
    const next: TeamData =
      status === "ready"
        ? { status, message, events: events.flatMap(to_event), notes: notes.flatMap(to_note), event_types: to_types("event"), note_types: to_types("note"), type_colors: to_colors(), type_colors_ready: colors_ready, hidden_types: colors.filter((row) => row.hidden === true && is_event_type(row.type_id)).map((row) => String(row.type_id)), type_order: to_order(), purge_ready: purged !== null }
        : empty(status, message);
    const key = JSON.stringify(next);
    if (key === data_key) return;
    data = next;
    data_key = key;
    for (const listener of listeners) listener();
  }

  /** 한 표를 끝까지 읽는다 (서버가 한 번에 주는 건수보다 많아도) */
  async function read_all(page: (from: number, to: number) => PromiseLike<Result>): Promise<Row[]> {
    const rows: Row[] = [];
    for (let from = 0; ; from += page_size) {
      const { data: chunk, error } = await page(from, from + page_size - 1);
      if (error) throw error;
      const list = Array.isArray(chunk) ? (chunk as Row[]) : [];
      rows.push(...list);
      if (list.length < page_size) return rows;
    }
  }

  /** 팀원 이름 (계정 ID → 표시 이름). 함수가 아직 DB에 없거나 실패하면 null(전에 읽은 이름 유지, 내 이름만 보임) */
  async function read_names(db: SupabaseClient): Promise<Record<string, string> | null> {
    try {
      const { data: rows, error } = await db.rpc("eyum_member_names");
      if (error || !Array.isArray(rows)) return null;
      const found: Record<string, string> = {};
      for (const row of rows as Row[]) {
        if (text(row.user_id) && text(row.display_name).trim()) found[text(row.user_id)] = text(row.display_name).trim();
      }
      return found;
    } catch {
      return null;
    }
  }

  /** 일정 유형 색. 표가 아직 없거나(마이그레이션 적용 전) 읽지 못하면 null → 처음 색으로 보이고 일정·메모 읽기는 그대로 */
  async function read_colors(db: SupabaseClient): Promise<Row[] | null> {
    try {
      const { data: rows, error } = await db.from("home_event_type_colors").select("type_id, color, hidden, sort_order").limit(page_size);
      return error || !Array.isArray(rows) ? null : (rows as Row[]);
    } catch {
      return null;
    }
  }

  /** 완전히 지운 직접 만든 유형 (purged_at, 20261212000900). 칸이 아직 없거나 읽지 못하면 null → 전처럼 */
  async function read_purged(db: SupabaseClient): Promise<Set<string> | null> {
    try {
      const { data: rows, error } = await db.from("home_custom_types").select("id").not("purged_at", "is", null).limit(page_size);
      return error || !Array.isArray(rows) ? null : new Set((rows as Row[]).map((row) => text(row.id)));
    } catch {
      return null;
    }
  }

  async function load() {
    const db = client;
    const who = user?.id;
    if (!db || !who || not_member) return;
    const token = ++load_token;
    const from_version = version;
    try {
      const [next_events, next_notes, next_types, next_names, next_colors, next_purged] = await Promise.all([
        read_all((from, to) => db.from("home_events").select(event_columns).is("deleted_at", null).order("start_date").order("id").range(from, to)),
        read_all((from, to) => db.from("home_notes").select(note_columns).is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to)),
        read_all((from, to) => db.from("home_custom_types").select(type_columns).order("created_at").order("id").range(from, to)),
        read_names(db),
        read_colors(db),
        read_purged(db),
      ]);
      // 그 사이 계정이 바뀌었거나 더 새 읽기가 시작됐으면 버린다
      if (token !== load_token || who !== user?.id) return;
      // 그 사이 저장이 있었으면 이 결과는 옛 목록일 수 있다 → 다시 읽는다
      if (from_version !== version) return void load();
      events = next_events;
      notes = next_notes;
      types = next_types;
      if (next_names) names = next_names;
      if (next_colors) colors = next_colors;
      colors_ready = next_colors !== null || colors_ready;
      if (next_purged) purged = next_purged;
      status = "ready";
      message = "";
      loaded_at = Date.now();
      publish();
    } catch (error) {
      if (token !== load_token || who !== user?.id) return;
      // 이미 보이는 목록이 있으면 그대로 둔다 (다음에 다시 읽음). 처음 읽기 실패만 오류로 보인다
      if (status === "ready") return;
      status = "error";
      message = error_text(error, "팀 일정·메모를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
      publish();
    }
  }

  function set_session(session: { user: { id: string; email?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } } | null) {
    const next_id = session?.user.id ?? null;
    // 토큰만 새로 받은 경우(같은 사람)는 그대로
    if (next_id === (user?.id ?? null) && (next_id !== null || status === "signed_out")) return;
    load_token += 1;
    events = [];
    notes = [];
    types = [];
    colors = [];
    colors_ready = false;
    purged = null;
    names = {};
    not_member = false;
    if (!session) {
      user = null;
      status = "signed_out";
      message = "";
      publish();
      return;
    }
    const meta = session.user.user_metadata ?? {};
    const name = [meta.display_name, meta.full_name, meta.name].map((value) => text(value).trim()).find(Boolean) ?? "";
    user = { id: session.user.id, name };
    // 팀원 표시가 없는 계정은 DB(RLS)가 빈 목록만 돌려준다. '일정 없음'으로 보이지 않게 먼저 알린다 (PR #51 검토)
    // DB와 같은 기준(로그인 토큰의 app_metadata.eyum_member). app_metadata가 없는 세션(시험용 가짜)은 DB 판단에 맡긴다
    const app = session.user.app_metadata;
    not_member = Boolean(app && app.eyum_member !== true);
    if (not_member) {
      status = "error";
      message = not_member_text;
      publish();
      return;
    }
    status = "loading";
    message = "";
    publish();
    // 로그인 알림은 잠금 안에서 불린다. 읽기는 알림이 끝난 뒤에 시작한다
    setTimeout(() => void load(), 0);
  }

  function refresh_if_stale() {
    if (!user || (status !== "ready" && status !== "error")) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (Date.now() - loaded_at < fresh_ms) return;
    void load();
  }

  function start() {
    started = true;
    client = get_client();
    if (!client) {
      // 연결 설정이 없으면 화면 쪽(home_store.ts)이 이 저장소를 쓰지 않는다. 혹시 불려도 저장을 막는다
      status = "signed_out";
      publish();
      return;
    }
    try {
      // 구독하면 지금 세션(INITIAL_SESSION)부터 알려 준다
      client.auth.onAuthStateChange((event, session) => set_session(event === "SIGNED_OUT" ? null : session));
    } catch {
      status = "error";
      message = "로그인 연결 설정을 확인해 주세요.";
      publish();
      return;
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", refresh_if_stale);
      document.addEventListener("visibilitychange", refresh_if_stale);
      timer = setInterval(refresh_if_stale, refresh_ms);
    }
  }

  /** 저장 전: 로그인돼 있고, 지금 세션이 목록을 읽은 그 사람인지 확인한다 */
  async function writer(): Promise<SupabaseClient> {
    if (!started) start();
    if (!client || !user) throw new HomeStoreError("로그인 후 저장할 수 있습니다.");
    const { data: current } = await client.auth.getSession();
    if (current.session?.user.id !== user.id) throw new HomeStoreError("로그인 계정이 바뀌었습니다. 새로고침한 뒤 다시 시도해 주세요.");
    return client;
  }

  /** 요청을 보내고, 실패하면 화면 안내로 바꿔 던진다 */
  async function send(request: PromiseLike<Result>, fallback: string): Promise<unknown> {
    let result: Result;
    try {
      result = await request;
    } catch (error) {
      throw new HomeStoreError(error_text(error, fallback));
    }
    if (result.error) throw new HomeStoreError(error_text(result.error, fallback));
    return result.data;
  }

  /** 저장이 끝난 뒤 화면 목록을 바꾼다 */
  function apply(change: () => void) {
    version += 1;
    change();
    publish();
  }

  /**
   * 저장할 유형 값. 선적·물류(logistics)는 2026-12-11에 생긴 값이라 DB 변경(20261211000700) 적용 전에는 DB가 거절한다:
   * 그때는 같은 이름의 직접 만든 유형(담당자가 전에 만든 선적·물류)이 있으면 그 값으로 저장한다 (화면에서는 같은 유형으로 보임)
   */
  const stored_type = (type: string) => {
    if (type !== "logistics" || colors_ready) return type;
    const same = types.find((row) => row.kind === "event" && is_custom_type(row.id) && label_key(text(row.label)) === label_key(event_types.logistics));
    return same ? String(same.id) : type;
  };
  const event_fields = (input: EventInput) => {
    const clean = normalize_event(input);
    return {
      title: clean.title, event_type: stored_type(clean.event_type), start_date: clean.start_date, end_date: clean.end_date, all_day: clean.all_day,
      start_time: clean.start_time, end_time: clean.end_time, timezone: clean.timezone, timezone_place: clean.timezone_place,
      country_code: clean.country_code, memo: clean.memo,
    };
  };
  const without = (list: Row[], id: string) => list.filter((row) => row.id !== id);
  const replaced = (list: Row[], row: Row) => (list.some((item) => item.id === row.id) ? list.map((item) => (item.id === row.id ? row : item)) : [...list, row]);
  const deleted_stamp = () => ({ deleted_at: new Date().toISOString() });

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!started) start();
      return () => {
        listeners.delete(listener);
      };
    },
    get: () => data,
    get_server: () => server_data,
    /** 지금 바로 다시 읽기 */
    refresh: () => load(),
    /** 시험·정리용: 다시 읽기 타이머를 멈춘다 */
    stop() {
      if (timer) clearInterval(timer);
    },

    async create_event(input: EventInput): Promise<StoredEvent> {
      const db = await writer();
      const row = (await send(db.from("home_events").insert({ id: new_id(), ...event_fields(input) }).select(event_columns).single(), "일정을 저장하지 못했습니다. 다시 시도해 주세요.")) as Row;
      apply(() => { events = replaced(events, row); });
      const saved = to_event(row)[0];
      if (!saved) throw new HomeStoreError("일정을 저장했지만 다시 읽지 못했습니다. 새로고침해 주세요.");
      return saved;
    },

    /**
     * opened_updated_at: 수정 창을 열 때 본 일정의 updated_at. 그 사이 다른 팀원이 저장했으면(값이 다르면) 덮어쓰지 않고 멈춘다
     * (PR #51 검토: 일정은 칸 전부를 보내므로, 그대로 두면 먼저 저장한 팀원의 수정이 말없이 사라짐)
     */
    async update_event(id: string, input: EventInput, opened_updated_at?: string): Promise<StoredEvent> {
      const db = await writer();
      const fallback = "일정을 저장하지 못했습니다. 다시 시도해 주세요.";
      let request = db.from("home_events").update(event_fields(input)).eq("id", id).is("deleted_at", null);
      if (opened_updated_at) request = request.eq("updated_at", opened_updated_at);
      const row = (await send(request.select(event_columns).maybeSingle(), fallback)) as Row | null;
      if (!row) {
        // 다른 팀원이 먼저 지웠거나(목록에서 뺌) 먼저 고쳤다(새 내용으로 바꿔 보이고, 이 창의 입력은 저장하지 않음)
        const latest = opened_updated_at
          ? ((await send(db.from("home_events").select(`${event_columns}, deleted_at`).eq("id", id).maybeSingle(), fallback)) as Row | null)
          : null;
        if (!latest || latest.deleted_at) {
          apply(() => { events = without(events, id); });
          throw new HomeStoreError("이미 삭제된 일정입니다.");
        }
        apply(() => { events = replaced(events, latest); });
        throw new HomeStoreError(edited_elsewhere);
      }
      apply(() => { events = replaced(events, row); });
      const saved = to_event(row)[0];
      if (!saved) throw new HomeStoreError("일정을 저장했지만 다시 읽지 못했습니다. 새로고침해 주세요.");
      return saved;
    },

    /** 다른 팀원이 먼저 지웠어도 성공으로 본다 (목록에서 빠지는 결과가 같음) */
    async delete_event(id: string) {
      const db = await writer();
      await send(db.from("home_events").update(deleted_stamp()).eq("id", id).is("deleted_at", null).select("id").maybeSingle(), "일정을 삭제하지 못했습니다. 다시 시도해 주세요.");
      apply(() => { events = without(events, id); });
    },

    /** source_tab: 각 탭의 메모 아이콘으로 쓸 때 그 탭, source_country: 그때 화면의 수출국 (HOME에서 쓰면 null) */
    async create_note(input: NoteInput, source_tab: string | null, source_country: string | null) {
      const db = await writer();
      const row = (await send(
        db.from("home_notes").insert({
          id: new_id(),
          content: input.content.trim(),
          country_code: input.country_code || null,
          work_category: source_tab ? "other" : input.work_category,
          source_tab,
          source_country: source_tab ? source_country : null,
          status: "open",
        }).select(note_columns).single(),
        "메모를 저장하지 못했습니다. 다시 시도해 주세요.",
      )) as Row;
      apply(() => { notes = [row, ...without(notes, text(row.id))]; });
    },

    /** 바꾼 칸만 보낸다 (다른 팀원이 같은 메모의 다른 칸을 고쳤어도 되돌리지 않음). 탭에서 쓴 메모의 관련 업무는 바꾸지 않는다 */
    async update_note(id: string, patch: Partial<NoteInput>) {
      const current = notes.find((row) => row.id === id);
      const fields: Row = {};
      if (patch.content !== undefined) fields.content = patch.content.trim();
      if (patch.country_code !== undefined) fields.country_code = patch.country_code || null;
      if (patch.work_category !== undefined && !current?.source_tab) fields.work_category = patch.work_category;
      if (Object.keys(fields).length === 0) return;
      const db = await writer();
      const row = (await send(db.from("home_notes").update(fields).eq("id", id).is("deleted_at", null).select(note_columns).maybeSingle(), "메모를 저장하지 못했습니다. 다시 시도해 주세요.")) as Row | null;
      if (!row) {
        apply(() => { notes = without(notes, id); });
        throw new HomeStoreError("이미 삭제된 메모입니다.");
      }
      apply(() => { notes = replaced(notes, row); });
    },

    /** 해결한 사람·시각은 DB가 지금 로그인한 사람·시각으로 정한다 */
    async set_note_resolved(id: string, resolved: boolean) {
      const db = await writer();
      const row = (await send(db.from("home_notes").update({ status: resolved ? "resolved" : "open" }).eq("id", id).is("deleted_at", null).select(note_columns).maybeSingle(), "메모를 바꾸지 못했습니다. 다시 시도해 주세요.")) as Row | null;
      if (!row) {
        apply(() => { notes = without(notes, id); });
        throw new HomeStoreError("이미 삭제된 메모입니다.");
      }
      apply(() => { notes = replaced(notes, row); });
    },

    async delete_note(id: string) {
      const db = await writer();
      await send(db.from("home_notes").update(deleted_stamp()).eq("id", id).is("deleted_at", null).select("id").maybeSingle(), "메모를 삭제하지 못했습니다. 다시 시도해 주세요.");
      apply(() => { notes = without(notes, id); });
    },

    /**
     * 직접 만든 유형 추가. 돌려주는 ID를 고르면 된다:
     * 같은 이름(공백·대소문자 무시)이 있으면 그 ID, 지운 이름이면 복구한 ID, 없으면 new_id (DB 함수 home_add_custom_type)
     */
    async add_custom_type(kind: CustomKind, label: string, wanted_id: CustomTypeId): Promise<CustomTypeId> {
      const db = await writer();
      const fallback = "목록을 저장하지 못했습니다. 다시 시도해 주세요.";
      const id = await send(db.rpc("home_add_custom_type", { type_kind: kind, type_label: label.trim(), new_id: wanted_id }), fallback);
      if (!is_custom_type(id)) throw new HomeStoreError(fallback);
      // 새로 만들었는지·복구했는지에 따라 이름·삭제 표시가 다르므로 그 행을 다시 읽는다
      const row = (await send(db.from("home_custom_types").select(type_columns).eq("id", id).maybeSingle(), fallback)) as Row | null;
      // 같은 이름의 지운 유형이면 DB가 되살리며 완전 삭제 표시도 지운다
      apply(() => { types = replaced(types, row ?? { id, kind, label: label.trim(), deleted_at: null }); purged?.delete(id); });
      return id;
    },

    /** 일정 유형 색 고르기 (팀 전체에 같은 색). 색 표가 없으면(마이그레이션 적용 전) 안내를 던진다 */
    async set_event_type_color(type_id: string, color: TypeColor) {
      const db = await writer();
      if (!colors_ready) throw new HomeStoreError(colors_missing_text);
      await send(db.rpc("home_set_event_type_color", { p_type_id: type_id, p_color: color }), "색을 저장하지 못했습니다. 다시 시도해 주세요.");
      apply(() => { colors = [...colors.filter((row) => row.type_id !== type_id), { ...colors.find((row) => row.type_id === type_id), type_id, color }]; });
    },

    /** 목록 순서 저장 (팀 공용, 앞부터 유형 ID. 기타는 넣지 않는다). 받은 목록에 없는 유형은 순서를 비운다 */
    async set_event_type_order(type_ids: string[]) {
      const db = await writer();
      if (!colors_ready) throw new HomeStoreError(colors_missing_text);
      await send(db.rpc("home_set_event_type_order", { p_type_ids: type_ids }), "순서를 저장하지 못했습니다. 다시 시도해 주세요.");
      apply(() => {
        const rest = colors.filter((row) => !type_ids.includes(String(row.type_id))).map((row) => ({ ...row, sort_order: null }));
        const placed = type_ids.map((type_id, index) => ({ ...colors.find((row) => row.type_id === type_id), type_id, sort_order: index }));
        colors = [...rest, ...placed];
      });
    },

    /** 기본 유형을 팀 목록에서 빼기·되살리기 (직접 만든 유형은 set_custom_type_deleted). 표가 없으면 안내를 던진다 */
    async set_event_type_hidden(type_id: string, hidden: boolean) {
      const db = await writer();
      if (!colors_ready) throw new HomeStoreError(colors_missing_text);
      await send(db.rpc("home_set_event_type_hidden", { p_type_id: type_id, p_hidden: hidden }), "목록을 저장하지 못했습니다. 다시 시도해 주세요.");
      apply(() => { colors = [...colors.filter((row) => row.type_id !== type_id), { ...colors.find((row) => row.type_id === type_id), type_id, hidden }]; });
    },

    /**
     * 뺀 직접 만든 유형을 팀 목록에서 완전히 지운다 (편집 목록의 뺀 유형에서도 빠짐, 2026-12-12 채채).
     * 이미 그 유형을 쓴 일정·메모 이름은 그대로. 같은 이름으로 다시 추가하면 되살아난다. DB 함수 home_purge_custom_type
     */
    async purge_custom_type(id: string) {
      const db = await writer();
      if (purged === null) throw new HomeStoreError("팀 DB에 유형 지우기 기능이 아직 없습니다 (마이그레이션 20261212000900 적용 전).");
      await send(db.rpc("home_purge_custom_type", { p_type_id: id }), "유형을 지우지 못했습니다. 다시 시도해 주세요.");
      apply(() => { purged = new Set([...(purged ?? []), id]); });
    },

    /** 직접 만든 유형 지우기(팀 전체 목록에서 빠짐)·복구. 이미 그 유형을 쓴 일정·메모의 이름은 그대로 보인다 */
    async set_custom_type_deleted(id: string, deleted: boolean) {
      const db = await writer();
      const row = (await send(db.from("home_custom_types").update(deleted ? deleted_stamp() : { deleted_at: null }).eq("id", id).select(type_columns).maybeSingle(), "목록을 저장하지 못했습니다. 다시 시도해 주세요.")) as Row | null;
      if (row) apply(() => { types = replaced(types, row); if (!deleted) purged?.delete(id); });
    },
  };
}

export type TeamStore = ReturnType<typeof create_team_store>;
