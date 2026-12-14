// 비밀번호 바꾸기 입력 규칙 (2026-12-11): 서버로 보내기 전에 화면이 거르는 네 가지와 통과하는 경우.
// 값은 모두 이 시험에서만 쓰는 가짜 글자다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/login_password_rules_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { password_input_error, password_min_length } from "../src/features/login_management/password_rules.ts";

test("지금 비밀번호가 비면 먼저 알린다", () => {
  assert.equal(password_input_error("", "new-value-1", "new-value-1"), "지금 비밀번호 입력 필요");
});

test("새 비밀번호는 8자 이상", () => {
  assert.equal(password_min_length, 8);
  assert.equal(password_input_error("old-value", "1234567", "1234567"), "새 비밀번호는 8자 이상");
  assert.equal(password_input_error("old-value", "12345678", "12345678"), "");
});

test("새 비밀번호 두 칸이 다르면 막는다", () => {
  assert.equal(password_input_error("old-value", "new-value-1", "new-value-2"), "새 비밀번호 두 칸이 서로 다름");
});

test("지금 비밀번호와 같으면 막는다", () => {
  assert.equal(password_input_error("same-value-1", "same-value-1", "same-value-1"), "지금 비밀번호와 다른 비밀번호 필요");
});

test("문제가 없으면 빈 글자", () => {
  assert.equal(password_input_error("old-value", "new-value-1", "new-value-1"), "");
});
