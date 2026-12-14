// CoA: 번역문 제목·소제목 글자 크기 상한 (2026-12-11 담당자 요청 — 원본 제목이 아주 크면 번역문 제목이 30pt 가까이 커졌음)
import assert from "node:assert/strict";
import { test } from "node:test";
import { font_pt_of, heading_pt_max, title_pt_max, type DocBlock } from "../src/features/certificates/coa_document.ts";

const block = (kind: "title" | "heading" | "paragraph", font_pt?: number): DocBlock => ({ id: "b1", kind, source: "", target: "", ...(font_pt ? { font_pt } : {}) }) as DocBlock;

test("제목은 20pt, 소제목은 14pt까지만", () => {
  assert.equal(title_pt_max, 20);
  assert.equal(heading_pt_max, 14);
  assert.equal(font_pt_of(block("title", 29.5)), 20);
  assert.equal(font_pt_of(block("heading", 18)), 14);
});

test("상한보다 작으면 원본 비율 그대로, 문단 줄도 소제목 상한(14pt)까지 (2026-12-12: 머리글이 문단으로 읽혀 제목보다 커졌음)", () => {
  assert.equal(font_pt_of(block("title", 17)), 17);
  assert.equal(font_pt_of(block("heading", 12)), 12);
  assert.equal(font_pt_of(block("paragraph", 24)), 14);
  assert.equal(font_pt_of(block("paragraph", 12.5)), 12.5);
});

test("크기가 없거나 이상하면 그대로 없음 (기본 크기로 그림)", () => {
  assert.equal(font_pt_of(block("title")), null);
  assert.equal(font_pt_of(block("title", 40)), null);
});
