// 환율·현지 시각 순서 저장 (PR #63 검토 1, 2026-12-13): 저장한 순서를 읽을 때 기본 항목 순으로 되돌리지 않는다. 서울만 맨 앞 고정.
// node --no-warnings --import ./tests/ts_resolve_hook.mjs --test tests/home_strip_order_1213_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse_prefs } from "../src/features/home/home_store.ts";

test("통화: 저장한 순서 그대로 (기본 통화도 재배열 안 함)", () => {
  assert.deepEqual(parse_prefs({ currencies: ["EUR", "USD", "SGD"] }).currencies, ["EUR", "USD", "SGD"]);
  assert.deepEqual(parse_prefs({ currencies: ["JPY", "SGD", "USD"] }).currencies, ["JPY", "SGD", "USD"]);
});

test("현지 시각: 서울만 맨 앞, 나머지는 저장한 순서", () => {
  assert.deepEqual(parse_prefs({ timezones: ["Asia/Seoul", "Europe/Paris", "Asia/Singapore"] }).timezones, ["Asia/Seoul", "Europe/Paris", "Asia/Singapore"]);
  assert.deepEqual(parse_prefs({ timezones: ["Europe/Paris", "Asia/Seoul", "Asia/Tokyo"] }).timezones, ["Asia/Seoul", "Europe/Paris", "Asia/Tokyo"]);
  // 서울이 빠진 저장값에도 서울을 맨 앞에 넣는다
  assert.deepEqual(parse_prefs({ timezones: ["Europe/Paris"] }).timezones, ["Asia/Seoul", "Europe/Paris"]);
});

test("저장값 없음·빈 목록·모르는 값: 기본 항목", () => {
  assert.deepEqual(parse_prefs(null).currencies, ["USD", "EUR", "SGD"]);
  assert.deepEqual(parse_prefs({ currencies: [], timezones: [] }).timezones, ["Asia/Seoul", "Asia/Singapore", "Europe/Paris"]);
  assert.deepEqual(parse_prefs({ currencies: ["EUR", "???", "EUR", "USD"] }).currencies, ["EUR", "USD"]);
});

test("기본 국가(싱가포르·프랑스)는 전처럼 맨 앞", () => {
  const countries = parse_prefs({ countries: ["JP", "FR", "SG"] }).countries;
  assert.deepEqual(countries.slice(0, 2), parse_prefs(null).countries.slice(0, 2));
});
