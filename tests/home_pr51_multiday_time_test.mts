// PR #51 3차 검토: 끝 시간이 시작보다 이른 여러 날 일정('12/11 14:00 출발 ~ 12/13 11:00 도착')이
// 날마다 '14:00~11:00'으로 보이던 것. 끝 시간이 시작보다 늦을 때만 날마다 같은 시간, 아니면 이어지는 일정으로 본다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_pr51_multiday_time_test.mts
import assert from "node:assert/strict";
import { test } from "node:test";
import { is_daily_time, multiday_day_time, time_range_text } from "../src/features/home/home_time.ts";

const event = (start_date: string, end_date: string, start_time: string | null, end_time: string | null, all_day = false) => ({ start_date, end_date, start_time, end_time, all_day });

const fair = event("2026-12-10", "2026-12-12", "12:00", "13:00");
const trip = event("2026-12-11", "2026-12-13", "14:00", "11:00");
const same = event("2026-12-11", "2026-12-12", "09:00", "09:00");
const all_day = event("2026-12-10", "2026-12-13", null, null, true);
const one_day = event("2026-12-10", "2026-12-10", "18:00", "19:00");

test("날마다 같은 시간은 끝 시간이 시작보다 늦은 여러 날 시간 일정만", () => {
  assert.equal(is_daily_time(fair), true);
  assert.equal(is_daily_time(trip), false);
  assert.equal(is_daily_time(same), false);
  assert.equal(is_daily_time(all_day), false);
  assert.equal(is_daily_time(one_day), false);
});

test("다가오는 일정 카드: 날마다 같은 시간 / 이어지는 일정은 첫날 시작~ · 마지막 날 ~끝 · 가운데 빈칸", () => {
  for (const part of ["first", "middle", "last"] as const) assert.equal(multiday_day_time(fair, part), "12:00~13:00");
  assert.equal(multiday_day_time(trip, "first"), "14:00~");
  assert.equal(multiday_day_time(trip, "middle"), "");
  assert.equal(multiday_day_time(trip, "last"), "~11:00");
  assert.equal(multiday_day_time(same, "first"), "09:00~");
  assert.equal(multiday_day_time(same, "last"), "~09:00");
  for (const part of ["first", "middle", "last"] as const) assert.equal(multiday_day_time(all_day, part), "");
});

test("일정 상세 시간 줄: 날마다 같은 시간은 끝 날짜 없이, 이어지는 일정은 끝 앞에 날짜", () => {
  assert.equal(time_range_text(fair.start_date, "12:00", fair.end_date, "13:00", fair.start_date, is_daily_time(fair)), "12:00 ~ 13:00");
  assert.equal(time_range_text(trip.start_date, "14:00", trip.end_date, "11:00", trip.start_date, is_daily_time(trip)), "14:00 ~ 12월 13일 (일) 11:00");
  // 하루 일정이 시차로 자정을 넘긴 경우(베트남 23:00 → 한국 다음 날 01:00)는 전처럼 날짜를 붙인다
  assert.equal(time_range_text("2026-12-10", "23:00", "2026-12-10", "23:30", "2026-12-11", false), "12월 10일 (목) 23:00 ~ 23:30");
  assert.equal(time_range_text("2026-12-11", "01:00", "2026-12-11", "01:30", "2026-12-11", false), "01:00 ~ 01:30");
});
