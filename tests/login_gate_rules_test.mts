// 12/11 PR #58 리뷰: 계정이 바뀌면 서버 화면을 다시 불러오는 규칙
import test from "node:test";
import assert from "node:assert/strict";
import { server_refresh_needed } from "../src/features/login_management/login_gate_rules.ts";

test("쿠키 없이 그려진 화면은 로그인 확인 뒤 다시 불러온다", () => {
  assert.equal(server_refresh_needed(true, null, "a"), true);
});

test("쿠키가 있던 첫 확인은 다시 불러오지 않는다", () => {
  assert.equal(server_refresh_needed(false, null, "a"), false);
});

test("같은 계정으로 다시 확인되면 다시 불러오지 않는다", () => {
  assert.equal(server_refresh_needed(false, "a", "a"), false);
});

test("로그아웃 화면 없이 계정이 바뀌면 다시 불러온다", () => {
  assert.equal(server_refresh_needed(false, "a", "b"), true);
});
