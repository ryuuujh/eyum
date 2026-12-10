// HOME 팀 DB 저장소(src/features/home/home_db.ts)의 읽기·저장 흐름을 가짜 Supabase 클라이언트로 확인한다 (실제 DB에는 연결하지 않음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_team_store_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { create_team_store, HomeStoreError } from "../src/features/home/home_db.ts";

type Row = Record<string, unknown>;
function fake(options: { member?: boolean; names?: boolean } = {}) {
  const member = options.member ?? true;
  const tables: Record<string, Row[]> = { home_events: [], home_notes: [], home_custom_types: [] };
  const log: string[] = [];
  let session: { user: { id: string; user_metadata: Row } } | null = null;
  let auth_listener: ((event: string, session: unknown) => void) | null = null;
  const stamp = () => new Date().toISOString();
  function query(table: string) {
    const state: { op: string; values?: Row; filters: ((row: Row) => boolean)[]; single?: "single" | "maybe"; range?: [number, number] } = { op: "select", filters: [] };
    const run = () => {
      log.push(`${state.op} ${table}`);
      if (!session) return { data: null, error: { code: "42501", message: "permission denied" } };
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
      order() { return builder; },
      range(from: number, to: number) { state.range = [from, to]; return builder; },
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
        if (same) { same.deleted_at = null; return Promise.resolve({ data: same.id, error: null }); }
        if (tables.home_custom_types.filter((row) => row.kind === args!.type_kind && !row.deleted_at).length >= 30) return Promise.resolve({ data: null, error: { code: "23514", message: "too many custom types" } });
        tables.home_custom_types.push({ id: args!.new_id, kind: args!.type_kind, label: args!.type_label, deleted_at: null });
        return Promise.resolve({ data: args!.new_id, error: null });
      }
      return Promise.resolve({ data: null, error: { message: "unknown rpc" } });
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
const event_input = { title: " 박람회 ", event_type: "fair", start_date: "2026-12-20", end_date: "2026-12-21", all_day: false, start_time: "09:30", end_time: "18:00", timezone: "Asia/Seoul", timezone_place: null, country_code: "SG", memo: " 부스 " };

test("로그인 전: 읽지 않고 저장도 막는다", async () => {
  const f = fake();
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  await settle();
  assert.equal(store.get().status, "signed_out");
  assert.deepEqual(f.log.filter((line) => line.startsWith("select")), []);
  await assert.rejects(store.create_event(event_input as never), (error: Error) => error instanceof HomeStoreError && /로그인 후/.test(error.message));
  store.stop();
});

test("로그인 → 읽기 → 일정 저장·수정·삭제", async () => {
  const f = fake();
  f.tables.home_events.push({ id: "e0", title: "기존", event_type: "trip", start_date: "2026-12-01", end_date: "2026-12-01", all_day: true, start_time: null, end_time: null, timezone: "Asia/Seoul", timezone_place: null, country_code: null, memo: "", created_by: "u2", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null });
  f.tables.home_events.push({ id: "gone", title: "지운 일정", event_type: "trip", start_date: "2026-12-02", end_date: "2026-12-02", all_day: true, timezone: "Asia/Seoul", memo: "", created_by: "u2", created_at: "x", updated_at: "x", deleted_at: "2026-12-03T00:00:00Z" });
  const store = create_team_store(() => f.client as never);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  f.sign_in("u1", "주상준");
  assert.equal(store.get().status, "loading");
  await settle();
  assert.equal(store.get().status, "ready");
  assert.deepEqual(store.get().events.map((event) => [event.id, event.created_by]), [["e0", "유정현"]]);
  const saved = await store.create_event(event_input as never);
  assert.equal(saved.title, "박람회");
  assert.equal(saved.memo, "부스");
  assert.equal(saved.start_time, "09:30");
  assert.equal(saved.created_by, "주상준");
  assert.match(saved.id, /^[0-9a-f-]{36}$/);
  assert.equal(store.get().events.length, 2);
  const sent = f.tables.home_events.at(-1)!;
  assert.deepEqual(Object.keys(sent).filter((key) => !["created_by", "updated_by", "created_at", "updated_at", "deleted_at", "resolved_by", "resolved_at"].includes(key)).sort(),
    ["all_day", "country_code", "end_date", "end_time", "event_type", "id", "memo", "start_date", "start_time", "timezone", "timezone_place", "title"]);
  const changed = await store.update_event(saved.id, { ...event_input, title: "박람회 2", all_day: true } as never);
  assert.equal(changed.title, "박람회 2");
  assert.equal(changed.start_time, null);
  await store.delete_event(saved.id);
  assert.equal(store.get().events.length, 1);
  assert.ok(f.tables.home_events.find((row) => row.id === saved.id)!.deleted_at, "삭제 표시만 한다");
  // 다른 팀원이 먼저 지운 일정을 고치면 안내하고 목록에서 뺀다
  f.tables.home_events[0].deleted_at = "2026-12-10T00:00:00Z";
  await assert.rejects(store.update_event("e0", event_input as never), /이미 삭제된 일정/);
  assert.equal(store.get().events.length, 0);
  // 내용이 같으면 다시 알리지 않는다
  const before = calls;
  await store.refresh();
  assert.equal(calls, before);
  store.stop();
});

test("메모: 저장·바꾼 칸만 수정·해결·삭제, 탭 메모", async () => {
  const f = fake();
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  await store.create_note({ content: " 할랄 번호 ", country_code: "SG", work_category: "issue" }, null, "sg");
  await store.create_note({ content: "탭 메모", country_code: null, work_category: "issue" }, "products", "fr");
  const [tab_note, home_note] = store.get().notes;
  assert.deepEqual([home_note.content, home_note.work_category, home_note.source_tab, home_note.source_country], ["할랄 번호", "issue", null, null]);
  assert.deepEqual([tab_note.work_category, tab_note.source_tab, tab_note.source_country, tab_note.created_by], ["other", "products", "fr", "주상준"]);
  f.log.length = 0;
  await store.update_note(home_note.id, {});
  assert.deepEqual(f.log, [], "바뀐 칸이 없으면 보내지 않는다");
  await store.update_note(home_note.id, { country_code: "" });
  const row = f.tables.home_notes.find((item) => item.id === home_note.id)!;
  assert.equal(row.country_code, null);
  assert.equal(row.content, "할랄 번호");
  await store.update_note(tab_note.id, { work_category: "payment" });
  assert.equal(f.tables.home_notes.find((item) => item.id === tab_note.id)!.work_category, "other", "탭 메모의 관련 업무는 바꾸지 않는다");
  await store.set_note_resolved(home_note.id, true);
  const resolved = store.get().notes.find((note) => note.id === home_note.id)!;
  assert.deepEqual([resolved.status, resolved.resolved_by], ["resolved", "주상준"]);
  await store.set_note_resolved(home_note.id, false);
  assert.equal(store.get().notes.find((note) => note.id === home_note.id)!.resolved_by, null);
  await store.delete_note(tab_note.id);
  assert.deepEqual(store.get().notes.map((note) => note.id), [home_note.id]);
  store.stop();
});

test("직접 만든 유형: 추가·같은 이름·삭제·복구", async () => {
  const f = fake();
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  const id = await store.add_custom_type("event", "샘플 발송", "custom:abc1");
  assert.equal(id, "custom:abc1");
  assert.equal(await store.add_custom_type("event", "샘플발송", "custom:zzz9"), "custom:abc1", "같은 이름이면 기존 ID");
  await store.add_custom_type("note", "샘플 요청", "custom:n1");
  assert.deepEqual(store.get().event_types, [{ id: "custom:abc1", label: "샘플 발송", hidden: false, deleted: false }]);
  assert.deepEqual(store.get().note_types.map((item) => item.id), ["custom:n1"]);
  await store.set_custom_type_deleted("custom:abc1", true);
  assert.deepEqual(store.get().event_types[0], { id: "custom:abc1", label: "샘플 발송", hidden: true, deleted: true });
  assert.equal(await store.add_custom_type("event", "샘플 발송", "custom:new2"), "custom:abc1", "지운 이름은 복구");
  assert.equal(store.get().event_types[0].deleted, false);
  store.stop();
});

test("팀원이 아니면 저장 거절 안내, 이름 함수가 없어도 내 이름은 보인다, 계정이 바뀌면 저장 안 함", async () => {
  const outsider = fake({ member: false });
  const a = create_team_store(() => outsider.client as never);
  a.subscribe(() => {});
  outsider.sign_in("u9", "외부");
  await settle();
  assert.equal(a.get().status, "ready");
  await assert.rejects(a.create_note({ content: "x", country_code: null, work_category: "other" }, null, null), /저장 권한이 없습니다/);
  assert.equal(a.get().notes.length, 0);
  a.stop();

  const f = fake({ names: false });
  const b = create_team_store(() => f.client as never);
  b.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  await b.create_note({ content: "내 메모", country_code: null, work_category: "other" }, null, null);
  assert.equal(b.get().notes[0].created_by, "주상준");
  f.swap_session("u2");
  await assert.rejects(b.create_note({ content: "y", country_code: null, work_category: "other" }, null, null), /계정이 바뀌었습니다/);
  f.sign_out();
  assert.equal(b.get().status, "signed_out");
  assert.equal(b.get().notes.length, 0, "로그아웃하면 목록을 비운다");
  b.stop();
});

test("저장 중에 끝난 옛 읽기는 목록을 덮어쓰지 않는다", async () => {
  const f = fake();
  const store = create_team_store(() => f.client as never);
  store.subscribe(() => {});
  f.sign_in("u1", "주상준");
  await settle();
  const reading = store.refresh();
  await store.create_note({ content: "새 메모", country_code: null, work_category: "other" }, null, null);
  await reading;
  await settle();
  assert.deepEqual(store.get().notes.map((note) => note.content), ["새 메모"]);
  store.stop();
});
