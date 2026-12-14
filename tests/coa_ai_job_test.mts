// 끝난 AI 번역을 요청한 계정에게만 넘기는 순서(src/features/certificates/coa_ai_job.ts)를 확인한다 (실제 AI·DB에는 연결하지 않음).
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_ai_job_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { deliver_ai_result } from "../src/features/certificates/coa_ai_job.ts";

/** 계정을 도중에 바꿀 수 있는 가짜 화면: 화면에 넣은 것·초안에 쓴 것을 적어 둔다 */
function stage(on_screen: boolean) {
  const state = { user: "u1" as string | null, shown: [] as string[], written: [] as string[], prepared: 0 };
  const run = (hooks: { during_prepare?: () => void; before_write?: () => void } = {}) =>
    deliver_ai_result<string>({
      started_by: "u1",
      who: async () => state.user,
      prepare: async () => {
        state.prepared += 1;
        // 원본 파일·표 서식을 읽는 동안
        await Promise.resolve();
        hooks.during_prepare?.();
        return "u1이 요청한 번역";
      },
      on_screen: () => on_screen,
      show: (body) => state.shown.push(body),
      store: async (body, still_mine) => {
        // 원본·번역본 목록을 읽는 동안
        await Promise.resolve();
        hooks.before_write?.();
        if (!(await still_mine())) return "account_changed";
        state.written.push(body);
        return "stored";
      },
    });
  return { state, run };
}

test("3차 리뷰: 원본 파일·표 서식을 읽는 동안 계정이 바뀌면 화면에 번역을 넣지 않는다", async () => {
  const { state, run } = stage(true);
  const result = await run({ during_prepare: () => (state.user = "u2") });
  assert.equal(result, "account_changed");
  assert.deepEqual(state.shown, []);
  assert.deepEqual(state.written, []);
});

test("3차 리뷰: 다른 화면으로 옮겨 간 뒤, 초안에 쓰기 직전에 계정이 바뀌면 쓰지 않는다", async () => {
  const { state, run } = stage(false);
  const result = await run({ before_write: () => (state.user = "u2") });
  assert.equal(result, "account_changed");
  assert.deepEqual(state.written, []);
  assert.deepEqual(state.shown, []);
});

test("3차 리뷰: 읽는 동안 로그아웃해도 넣지 않고, 응답 때 이미 바뀌어 있으면 원본 파일도 읽지 않는다", async () => {
  const out = stage(true);
  assert.equal(await out.run({ during_prepare: () => (out.state.user = null) }), "account_changed");
  assert.deepEqual(out.state.shown, []);
  const early = stage(true);
  early.state.user = "u2";
  assert.equal(await early.run(), "account_changed");
  assert.equal(early.state.prepared, 0);
});

test("3차 리뷰: 계정이 그대로면 열려 있는 화면에는 넣고, 옮겨 갔으면 초안에 쓴다", async () => {
  const open = stage(true);
  assert.equal(await open.run(), "shown");
  assert.deepEqual(open.state.shown, ["u1이 요청한 번역"]);
  assert.deepEqual(open.state.written, []);
  const away = stage(false);
  assert.equal(await away.run(), "stored");
  assert.deepEqual(away.state.written, ["u1이 요청한 번역"]);
  assert.deepEqual(away.state.shown, []);
});

test("4차 리뷰: 계정을 확인할 수 없으면(null) 시작한 계정도 null이어도 넣지 않는다", async () => {
  const shown: string[] = [];
  const result = await deliver_ai_result<string>({ started_by: null, who: async () => null, prepare: async () => "번역", on_screen: () => true, show: (body) => shown.push(body), store: async () => "stored" });
  assert.equal(result, "account_changed");
  assert.deepEqual(shown, []);
});
