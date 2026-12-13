// 수출신고서 화면 문구 (2026-12-13 요청): 유니패스 처리 칸은 할 일만 파란 글씨로, "유니패스에서 처리"는 맨 위 범례에만. 단추 이름은 [UNI-PASS 띄우기].
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/declaration_unipass_text_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../src/features/export_declaration/components/${p}`, import.meta.url), "utf8");

test("유니패스 처리 칸은 칸마다 '유니패스에서 처리'를 붙이지 않고, 범례에는 한 번 있음", () => {
  const src = read("declaration_screen.tsx");
  const cell = src.slice(src.indexOf('case "unipass"'), src.indexOf('case "blank"'));
  assert.doesNotMatch(cell, /유니패스에서 처리/);
  assert.match(cell, /\{c\.text\}/);
  assert.equal(src.match(/>유니패스에서 처리</g)?.length, 1);   // 범례
});

test("UNI-PASS 나눠 보기 단추는 [UNI-PASS 띄우기] / [UNI-PASS 접기]", () => {
  const src = read("unipass_split.tsx");
  assert.match(src, /"UNI-PASS 접기" : "UNI-PASS 띄우기"/);
  assert.doesNotMatch(src, /옆에 열기/);
});
