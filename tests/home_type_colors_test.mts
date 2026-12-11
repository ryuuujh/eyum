// 일정 유형 색 (2026-12-11): 화면 코드의 8가지 색·기본 유형이 팀 DB 마이그레이션의 허용 값과 같은지,
// 처음 색과 고른 색이 맞게 정해지는지 확인한다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/home_type_colors_test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { all_event_type_keys, builtin_aliases, dedupe_type_colors, default_type_colors, event_type_color, free_type_color, event_type_keys, event_types, type_color_keys, type_color_vars, types_with_remaining_events } from "../src/features/home/home_constants.ts";

const sql = readFileSync(new URL("../supabase/migrations/20261211000100_home_event_type_colors.sql", import.meta.url), "utf8");
const list_in = (pattern: RegExp) => [...(sql.match(pattern)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);

test("색 이름·기본 유형이 마이그레이션 허용 값과 같다", () => {
  assert.deepEqual(list_in(/color in \(([^)]*)\)/), type_color_keys);
  assert.deepEqual([...list_in(/type_id in \(([^)]*)\)/)].sort(), [...all_event_type_keys].sort());
  assert.deepEqual([...list_in(/event_type in \(([^)]*)\)/)].sort(), [...all_event_type_keys].sort(), "일정 표도 새 값(logistics)을 받는다");
  assert.deepEqual([...Object.keys(default_type_colors)].sort(), [...all_event_type_keys].sort());
});

test("고른 색 → 처음 색 → 회색", () => {
  assert.equal(event_type_color("fair", {}), "green");
  assert.equal(event_type_color("doc_deadline", {}), "orange");
  assert.equal(event_type_color("custom:ship1", {}), "gray", "순서를 모르면 회색");
  assert.deepEqual(["custom:a", "custom:b", "custom:c"].map((id) => event_type_color(id, {}, ["custom:a", "custom:b", "custom:c"])), ["pink", "yellow", "blue"], "직접 만든 유형은 만든 순서대로");
  assert.equal(event_type_color("fair", { fair: "pink" }), "pink");
  assert.equal(event_type_color("custom:ship1", { "custom:ship1": "blue" }), "blue");
  assert.deepEqual(Object.keys(type_color_vars("blue")), ["--type_bg", "--type_hover", "--type_fg", "--type_dot"]);
});

test("새 유형 색은 안 쓰는 색, 겹치는 색은 뒤쪽 유형만 바꾼다", () => {
  assert.equal(free_type_color(["green", "purple", "teal", "blue", "orange", "gray"]), "pink", "기본 유형이 안 쓰는 분홍부터");
  assert.equal(free_type_color(["green", "purple", "teal", "blue", "orange", "gray", "pink"]), "yellow");
  assert.equal(free_type_color([...type_color_keys]), "pink", "다 쓰였으면 가장 적게 쓰인 색(같으면 차례 앞)");
  assert.equal(free_type_color([...type_color_keys, "pink", "yellow"]), "blue");
  const colors: Record<string, (typeof type_color_keys)[number]> = { fair: "green", payment: "teal", doc_deadline: "orange", "custom:ship": "teal", "custom:x": "green", other: "gray" };
  assert.deepEqual(
    dedupe_type_colors(["fair", "payment", "doc_deadline", "custom:ship", "custom:x", "other"], (key) => colors[key]),
    [["custom:ship", "pink"], ["custom:x", "yellow"]],
    "위쪽 결제·대금(청록)은 그대로, 뒤쪽 물류·선적만 바뀜",
  );
  assert.deepEqual(dedupe_type_colors(["fair", "payment", "other"], (key) => colors[key]), [], "겹치지 않으면 그대로");
});

test("기본 유형 목록(2026-12-11 담당자 목록)과 이름이 같은 직접 만든 유형 합치기", () => {
  assert.deepEqual(event_type_keys.map((key) => event_types[key]), ["전시회·상담회", "바이어 미팅", "결제·대금", "선적·물류", "서류·인증", "기타"]);
  assert.ok(all_event_type_keys.includes("trip"), "해외 출장은 예전 일정 이름으로 남는다");
  const aliases = builtin_aliases([{ id: "custom:s1", label: "선적 · 물류" }, { id: "custom:d1", label: "서류·인증" }, { id: "custom:x1", label: "샘플 발송" }]);
  assert.deepEqual([...aliases], [["custom:s1", "logistics"], ["custom:d1", "doc_deadline"]]);
});

test("안 끝난 일정이 남은 유형의 색은 새 유형에 주지 않는다", () => {
  const events = [
    { event_type: "payment", end_date: "2026-12-15" }, // 목록에서 뺐지만 남은 일정
    { event_type: "payment", end_date: "2026-12-20" },
    { event_type: "trip", end_date: "2026-12-10" }, // 어제 끝난 일정 → 세지 않음
    { event_type: "fair", end_date: "2026-12-11" }, // 오늘 끝나는 일정 → 셈
  ];
  assert.deepEqual(types_with_remaining_events(events, "2026-12-11").sort(), ["fair", "payment"]);
  // 보이는 유형 색 + 남은 일정 유형(결제·대금 = 청록) 색을 빼고 고른다
  const used = ["green", "purple", "orange", "blue", "gray"] as const;
  const free_with = free_type_color([...used, "teal"]);
  assert.notEqual(free_with, "teal");
  assert.ok(!used.includes(free_with as (typeof used)[number]));
});
