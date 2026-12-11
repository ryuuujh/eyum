// PR #51 검토에서 고친 것: 두 사람이 같은 일정을 고칠 때 덮어쓰기, 팀원 표시 없는 계정 안내.
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_pr51_review_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { create_team_store, edited_elsewhere, HomeStoreError, not_member_text } from "../src/features/home/home_db.ts";

type Row = Record<string, unknown>;

/** 한 표(home_events)를 두 계정이 같이 쓰는 가짜 DB. updated_at은 저장할 때마다 바뀐다 */
function shared_db() {
  const rows: Row[] = [];
  let tick = 0;
  const stamp = () => `2026-12-10T00:00:${String(++tick).padStart(2, "0")}.000001+00:00`;
  function client(user_id: string, app_metadata?: Row) {
    const session = { user: { id: user_id, user_metadata: { display_name: user_id }, ...(app_metadata ? { app_metadata } : {}) } };
    const query = (table: string) => {
      const state: { op: string; values?: Row; filters: ((row: Row) => boolean)[]; single?: boolean } = { op: "select", filters: [] };
      const run = () => {
        if (table !== "home_events") return { data: [], error: null };
        if (state.op === "insert") {
          const row = { ...state.values, created_by: user_id, created_at: stamp(), updated_at: stamp(), deleted_at: null };
          rows.push(row);
          return { data: row, error: null };
        }
        const hit = rows.filter((row) => state.filters.every((f) => f(row)));
        if (state.op === "update") for (const row of hit) Object.assign(row, state.values, { updated_at: stamp(), ...(state.values?.deleted_at ? { deleted_at: stamp() } : {}) });
        const out = hit.map((row) => ({ ...row }));
        return state.single ? { data: out[0] ?? null, error: null } : { data: out, error: null };
      };
      const builder: Record<string, unknown> = {
        select() { return builder; },
        insert(values: Row) { state.op = "insert"; state.values = values; return builder; },
        update(values: Row) { state.op = "update"; state.values = values; return builder; },
        eq(column: string, value: unknown) { state.filters.push((row) => row[column] === value); return builder; },
        is(column: string, value: unknown) { state.filters.push((row) => (row[column] ?? null) === value); return builder; },
        order() { return builder; },
        range() { return builder; },
        single() { state.single = true; return builder; },
        maybeSingle() { state.single = true; return builder; },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) { return Promise.resolve().then(run).then(resolve, reject); },
      };
      return builder;
    };
    return {
      from: query,
      rpc: async () => ({ data: [], error: null }),
      auth: {
        onAuthStateChange(listener: (event: string, s: unknown) => void) { queueMicrotask(() => listener("INITIAL_SESSION", session)); return { data: { subscription: { unsubscribe() {} } } }; },
        getSession: async () => ({ data: { session }, error: null }),
      },
    };
  }
  return { rows, client };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
const base = { title: "싱가포르 바이어 미팅", event_type: "buyer_meeting", start_date: "2026-12-14", end_date: "2026-12-15", all_day: true, start_time: null, end_time: null, timezone: "Asia/Seoul", timezone_place: null, country_code: null, memo: "" };

async function two_members() {
  const db = shared_db();
  const a = create_team_store(() => db.client("a", { eyum_member: true }) as never);
  const b = create_team_store(() => db.client("b", { eyum_member: true }) as never);
  a.subscribe(() => {});
  b.subscribe(() => {});
  await settle();
  return { db, a, b };
}

test("같은 일정을 두 사람이 열어 각자 다른 칸을 고치면, 나중 저장은 덮어쓰지 않고 멈춘다", async () => {
  const { db, a, b } = await two_members();
  const saved = await a.create_event(base as never);
  // 두 사람 모두 같은 일정(같은 updated_at)으로 수정 창을 연다
  const opened = saved.updated_at;
  await a.update_event(saved.id, { ...base, title: "싱가포르 바이어 미팅 (장소: 마리나베이)" } as never, opened);
  await assert.rejects(b.update_event(saved.id, { ...base, memo: "샘플 3박스 준비" } as never, opened), (error: Error) => error instanceof HomeStoreError && error.message === edited_elsewhere);
  // 먼저 저장한 사람의 제목이 남는다
  assert.equal(db.rows[0].title, "싱가포르 바이어 미팅 (장소: 마리나베이)");
  assert.equal(db.rows[0].memo, "");
  // 멈춘 쪽 화면에는 새 내용이 들어온다 → 다시 열어 고치면 저장된다
  const fresh = b.get().events.find((event) => event.id === saved.id)!;
  assert.equal(fresh.title, "싱가포르 바이어 미팅 (장소: 마리나베이)");
  await b.update_event(saved.id, { ...base, title: fresh.title, memo: "샘플 3박스 준비" } as never, fresh.updated_at);
  assert.equal(db.rows[0].title, "싱가포르 바이어 미팅 (장소: 마리나베이)");
  assert.equal(db.rows[0].memo, "샘플 3박스 준비");
  a.stop();
  b.stop();
});

test("수정 창을 연 사이 다른 사람이 지웠으면 '이미 삭제된 일정'", async () => {
  const { a, b } = await two_members();
  const saved = await a.create_event(base as never);
  await b.refresh();
  await b.delete_event(saved.id);
  await assert.rejects(a.update_event(saved.id, { ...base, memo: "원본 2부" } as never, saved.updated_at), /이미 삭제된 일정/);
  assert.equal(a.get().events.length, 0);
  a.stop();
  b.stop();
});

test("같은 사람이 연달아 고치면(창을 다시 열 때마다 새 updated_at) 막지 않는다", async () => {
  const { a } = await two_members();
  let saved = await a.create_event(base as never);
  for (const title of ["1차", "2차", "3차"]) saved = await a.update_event(saved.id, { ...base, title } as never, saved.updated_at);
  assert.equal(saved.title, "3차");
  a.stop();
});

test("팀원 표시가 없는 계정: '일정 없음' 대신 팀원 지정 안내, DB를 읽지 않는다", async () => {
  const db = shared_db();
  let reads = 0;
  const store = create_team_store(() => {
    const c = db.client("c", { provider: "email" });
    const from = c.from;
    c.from = (table: string) => { reads += 1; return from(table); };
    return c as never;
  });
  store.subscribe(() => {});
  await settle();
  assert.equal(store.get().status, "error");
  assert.equal(store.get().message, not_member_text);
  await store.refresh();
  assert.equal(reads, 0);
  store.stop();
});

test("product_writer만 있고 eyum_member가 없는 계정도 같은 안내 (HOME 표의 RLS는 eyum_member만 본다)", async () => {
  const db = shared_db();
  const store = create_team_store(() => db.client("d", { product_writer: true }) as never);
  store.subscribe(() => {});
  await settle();
  assert.equal(store.get().message, not_member_text);
  store.stop();
});
