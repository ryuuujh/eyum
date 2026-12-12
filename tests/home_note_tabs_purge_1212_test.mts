// HOME 메모 관련 업무 '탭' 묶음 · 직접 만든 유형 완전히 지우기 (2026-12-12, 마이그레이션 20261212000900)를
// 가짜 Supabase 클라이언트로 확인한다 (home_team_store_test.mts의 가짜를 옮겨 purged_at·home_purge_custom_type을 더함, 실제 DB 연결 없음).
// node --no-warnings --import ./tests/ts_resolve_hook.mjs --test tests/home_note_tabs_purge_1212_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { create_team_store } from "../src/features/home/home_db.ts";
import { is_note_category, note_category_label, note_tab_categories } from "../src/features/home/home_constants.ts";
import { note_tab_of_note } from "../src/features/home/note_tabs.ts";
import { note_in_scope } from "../src/features/home/note_scope_filter.tsx";

type Row = Record<string, unknown>;
function fake(options: { member?: boolean; names?: boolean; colors?: boolean; purge?: boolean } = {}) {
  const member = options.member ?? true;
  const tables: Record<string, Row[]> = { home_events: [], home_notes: [], home_custom_types: [] };
  // 일정 유형 색 표 (20261211000100 마이그레이션). colors: false면 적용 전처럼 표가 없다
  if (options.colors !== false) tables.home_event_type_colors = [];
  const log: string[] = [];
  let session: { user: { id: string; user_metadata: Row } } | null = null;
  let auth_listener: ((event: string, session: unknown) => void) | null = null;
  const stamp = () => new Date().toISOString();
  function query(table: string) {
    const state: { op: string; values?: Row; filters: ((row: Row) => boolean)[]; single?: "single" | "maybe"; range?: [number, number] } = { op: "select", filters: [] };
    const run = () => {
      log.push(`${state.op} ${table}`);
      if (state.op === "missing_column") return { data: null, error: { code: "42703", message: "column home_custom_types.purged_at does not exist" } };
      if (!session) return { data: null, error: { code: "42501", message: "permission denied" } };
      if (!tables[table]) return { data: null, error: { code: "42P01", message: `relation "public.${table}" does not exist` } };
      if (state.op === "insert") {
        if (!member) return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
        const row = { ...state.values, created_by: session.user.id, updated_by: session.user.id, created_at: stamp(), updated_at: stamp(), deleted_at: null, resolved_by: null, resolved_at: null };
        tables[table].push(row);
        return { data: state.single ? row : [row], error: null };
      }
      let rows = member ? tables[table].filter((row) => state.filters.every((f) => f(row))) : [];
      if (state.op === "update") {
        for (const row of rows) {
          Object.assign(row, state.values, { updated_at: stamp() });
          if ("status" in (state.values ?? {})) Object.assign(row, row.status === "resolved" ? { resolved_by: session.user.id, resolved_at: stamp() } : { resolved_by: null, resolved_at: null });
        }
      }
      if (state.range) rows = rows.slice(state.range[0], state.range[1] + 1);
      if (state.single) return { data: rows[0] ?? null, error: !rows[0] && state.single === "single" ? { code: "PGRST116", message: "no rows" } : null };
      return { data: rows, error: null };
    };
    const builder: Record<string, unknown> = {
      select() { if (state.op === "select") state.op = "select"; return builder; },
      insert(values: Row) { state.op = "insert"; state.values = values; return builder; },
      update(values: Row) { state.op = "update"; state.values = values; return builder; },
      eq(column: string, value: unknown) { state.filters.push((row) => row[column] === value); return builder; },
      is(column: string, value: unknown) { state.filters.push((row) => (row[column] ?? null) === value); return builder; },
      // purged_at 칸 (20261212000900). purge: false면 적용 전처럼 칸이 없다
      not(column: string, op: string, value: unknown) {
        if (column === "purged_at" && options.purge === false) state.op = "missing_column";
        state.filters.push((row) => (row[column] ?? null) !== value);
        return builder;
      },
      order() { return builder; },
      range(from: number, to: number) { state.range = [from, to]; return builder; },
      limit() { return builder; },
      single() { state.single = "single"; return builder; },
      maybeSingle() { state.single = "maybe"; return builder; },
      then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve().then(run).then(resolve, reject); },
    };
    return builder;
  }
  const client = {
    from: (table: string) => query(table),
    rpc(name: string, args?: Row) {
      log.push(`rpc ${name}`);
      if (name === "eyum_member_names") {
        return Promise.resolve(options.names === false ? { data: null, error: { code: "PGRST202", message: "function not found" } } : { data: [{ user_id: "u1", display_name: "주상준" }, { user_id: "u2", display_name: "유정현" }], error: null });
      }
      if (name === "home_add_custom_type") {
        const key = (value: unknown) => String(value).replace(/\s+/g, "").toLowerCase();
        const same = tables.home_custom_types.find((row) => row.kind === args!.type_kind && key(row.label) === key(args!.type_label));
        if (same) { same.deleted_at = null; same.purged_at = null; return Promise.resolve({ data: same.id, error: null }); }
        if (tables.home_custom_types.filter((row) => row.kind === args!.type_kind && !row.deleted_at).length >= 30) return Promise.resolve({ data: null, error: { code: "23514", message: "too many custom types" } });
        tables.home_custom_types.push({ id: args!.new_id, kind: args!.type_kind, label: args!.type_label, deleted_at: null });
        return Promise.resolve({ data: args!.new_id, error: null });
      }
      if (name === "home_set_event_type_color" && tables.home_event_type_colors) {
        const list = tables.home_event_type_colors;
        const before = list.find((row) => row.type_id === args!.p_type_id);
        if (before) before.color = args!.p_color;
        else list.push({ type_id: args!.p_type_id, color: args!.p_color });
        return Promise.resolve({ data: null, error: null });
      }
      if (name === "home_set_event_type_order" && tables.home_event_type_colors) {
        const list = tables.home_event_type_colors;
        const ids = args!.p_type_ids as string[];
        for (const row of list) if (!ids.includes(String(row.type_id))) row.sort_order = null;
        ids.forEach((id, index) => { const row = list.find((item) => item.type_id === id); if (row) row.sort_order = index; else list.push({ type_id: id, color: null, hidden: false, sort_order: index }); });
        return Promise.resolve({ data: null, error: null });
      }
      if (name === "home_set_event_type_hidden" && tables.home_event_type_colors) {
        const list = tables.home_event_type_colors;
        const before = list.find((row) => row.type_id === args!.p_type_id);
        if (before) before.hidden = args!.p_hidden;
        else list.push({ type_id: args!.p_type_id, color: null, hidden: args!.p_hidden });
        return Promise.resolve({ data: null, error: null });
      }
      if (name === "home_purge_custom_type" && options.purge !== false) {
        const row = tables.home_custom_types.find((item) => item.id === args!.p_type_id);
        if (!row) return Promise.resolve({ data: null, error: { code: "22023", message: "unknown custom type" } });
        if (!row.deleted_at) return Promise.resolve({ data: null, error: { code: "22023", message: "custom type in use" } });
        row.purged_at ??= new Date().toISOString();
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: null, error: { code: "PGRST202", message: "unknown rpc" } });
    },
    auth: {
      onAuthStateChange(listener: (event: string, session: unknown) => void) { auth_listener = listener; queueMicrotask(() => listener("INITIAL_SESSION", session)); return { data: { subscription: { unsubscribe() {} } } }; },
      getSession: async () => ({ data: { session }, error: null }),
    },
  };
  return {
    client, tables, log,
    sign_in(id: string, name: string) { session = { user: { id, user_metadata: { display_name: name } } }; auth_listener?.("SIGNED_IN", session); },
    sign_out() { session = null; auth_listener?.("SIGNED_OUT", null); },
    swap_session(id: string) { session = { user: { id, user_metadata: {} } }; },
  };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test("관련 업무 '탭' 값: 아는 탭만, 이름·탭 찾기·거르기", () => {
  assert.deepEqual(note_tab_categories.map((item) => item.key), ["tab:products", "tab:regulations", "tab:labels", "tab:export_documents", "tab:export_declaration", "tab:certificates"]);
  for (const ok of ["tab:labels", "tab:certificates", "issue", "custom:abc"]) assert.equal(is_note_category(ok), true, ok);
  for (const bad of ["tab:", "tab:login_management", "tab:Labels", "tab:nope", "tab:toString", "tab:__proto__", "tabs:labels", "labels"]) assert.equal(is_note_category(bad), false, bad);
  assert.equal(note_category_label("tab:labels", []), "라벨링");
  const home_tab = { source_tab: null, work_category: "tab:labels" };
  const tab_written = { source_tab: "products", work_category: "issue" };
  const home_plain = { source_tab: null, work_category: "issue" };
  assert.equal(note_tab_of_note(home_tab), "labels");
  assert.equal(note_tab_of_note(tab_written), "products");
  assert.equal(note_tab_of_note(home_plain), null);
  assert.equal(note_tab_of_note({ source_tab: null, work_category: "tab:nope" }), null);
  const as_note = (note: object) => note as never;
  assert.equal(note_in_scope(as_note(home_tab), "tab:labels"), true);
  assert.equal(note_in_scope(as_note(home_tab), "tabs"), true);
  assert.equal(note_in_scope(as_note(home_tab), "cat:issue"), false);
  assert.equal(note_in_scope(as_note(home_plain), "cat:issue"), true);
  assert.equal(note_in_scope(as_note(home_plain), "tabs"), false);
  assert.equal(note_in_scope(as_note(tab_written), "tab:products"), true);
});

test("팀 DB: 탭 관련 업무 메모 저장·읽기", async () => {
  const f = fake();
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  assert.equal(store.get().purge_ready, true);
  await store.create_note({ content: "라벨 문구 확인", country_code: "FR", work_category: "tab:labels" } as never, null, null);
  assert.equal(f.tables.home_notes.at(-1)!.work_category, "tab:labels");
  assert.equal(f.tables.home_notes.at(-1)!.source_tab, null);
  assert.equal(store.get().notes.at(-1)?.work_category ?? store.get().notes[0].work_category, "tab:labels");
  store.stop();
});

test("팀 DB: 뺀 유형 완전히 지우기 → 편집 목록에서 빠지고, 같은 이름으로 다시 추가하면 되살아남", async () => {
  const f = fake();
  f.tables.home_custom_types.push({ id: "custom:sample", kind: "event", label: "샘플 발송", deleted_at: "2026-12-10T00:00:00Z", purged_at: null });
  f.tables.home_custom_types.push({ id: "custom:live", kind: "event", label: "통관", deleted_at: null, purged_at: null });
  f.tables.home_custom_types.push({ id: "custom:old", kind: "event", label: "예전 유형", deleted_at: "2026-12-01T00:00:00Z", purged_at: "2026-12-02T00:00:00Z" });
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  const types = () => Object.fromEntries(store.get().event_types.map((item) => [item.id, [item.deleted, Boolean(item.purged)]]));
  assert.deepEqual(types(), { "custom:sample": [true, false], "custom:live": [false, false], "custom:old": [true, true] });
  await assert.rejects(store.purge_custom_type("custom:live"), /custom type in use|지우지 못했습니다/);
  await store.purge_custom_type("custom:sample");
  assert.deepEqual(types()["custom:sample"], [true, true]);
  // 이름은 남아 예전 일정 표시에 쓴다
  assert.equal(store.get().event_types.find((item) => item.id === "custom:sample")?.label, "샘플 발송");
  const id = await store.add_custom_type("event", " 샘플발송 ", "custom:new" as never);
  assert.equal(id, "custom:sample");
  assert.deepEqual(types()["custom:sample"], [false, false]);
  store.stop();
});

test("팀 DB에 20261212000900 적용 전: purge_ready false, 지우기는 안내로 막힘, 다른 읽기는 그대로", async () => {
  const f = fake({ purge: false });
  f.tables.home_custom_types.push({ id: "custom:sample", kind: "event", label: "샘플 발송", deleted_at: "2026-12-10T00:00:00Z" });
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  assert.equal(store.get().status, "ready");
  assert.equal(store.get().purge_ready, false);
  assert.equal(Boolean(store.get().event_types[0].purged), false);
  await assert.rejects(store.purge_custom_type("custom:sample"), /20261212000900/);
  store.stop();
});
