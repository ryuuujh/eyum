// 원본 쪽 채우기 배율 고르기 (PDF·Word에만, 2026-12-11)
import { test } from "node:test";
import assert from "node:assert/strict";
import { pick_fill_scale } from "../src/features/certificates/coa_document.ts";
import { clean_fill_scale, print_html } from "../src/features/certificates/coa_export.ts";

test("PDF 인쇄 문서에 배율이 들어가고, 이상한 값은 1·상한으로", () => {
  const blocks = [{ id: "p", kind: "paragraph" as const, source: "a", target: "가" }];
  assert.match(print_html({ blocks, file_base: "x", target_lang: "ko", size_scale: 1.2 }), /:root \{ --s: 1\.2; \}/);
  assert.match(print_html({ blocks, file_base: "x", target_lang: "ko" }), /:root \{ --s: 1; \}/);
  assert.equal(clean_fill_scale(Number.NaN), 1);
  assert.equal(clean_fill_scale(0.5), 1);
  assert.equal(clean_fill_scale(5), 1.3);
});

test("1배에서도 목표 높이를 넘으면 키우지 않는다", () => {
  assert.equal(pick_fill_scale(() => false, 1.3), 1);
});

test("아주 짧으면 상한까지", () => {
  assert.equal(pick_fill_scale(() => true, 1.3), 1.3);
});

test("들어가는 가장 큰 배율을 0.01 단위 내림으로", () => {
  const scale = pick_fill_scale((s) => s <= 1.17, 1.3);
  assert.ok(scale <= 1.17 && scale >= 1.16, String(scale));
});

test("상한이 1 이하이면 1", () => {
  assert.equal(pick_fill_scale(() => true, 1), 1);
});
