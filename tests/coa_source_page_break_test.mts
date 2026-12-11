// CoA: 원본 쪽이 바뀌는 칸에 자동 쪽 나누기 (2026-12-11 담당자 요청)
import assert from "node:assert/strict";
import { test } from "node:test";
import { break_at_source_pages, type DocBlock } from "../src/features/certificates/coa_document.ts";

const line = (id: string, page?: number, extra: Partial<DocBlock> = {}): DocBlock => ({ id, kind: "paragraph", source: id, target: id, ...(page ? { page } : {}), ...extra }) as DocBlock;
const breaks = (blocks: DocBlock[]) => break_at_source_pages(blocks).flatMap((block) => (block.page_break_before ? [block.id] : []));

test("원본 쪽이 바뀌는 첫 칸에만 쪽 나누기", () => {
  assert.deepEqual(breaks([line("a", 1), line("b", 1), line("c", 2), line("d", 2), line("e", 3)]), ["c", "e"]);
});

test("쪽 번호가 없으면(읽어 낸 글자·사진 번역) 그대로, 한 쪽뿐이어도 없음", () => {
  assert.deepEqual(breaks([line("a"), line("b"), line("c")]), []);
  assert.deepEqual(breaks([line("a", 1), line("b", 1)]), []);
});

test("AI가 쪽 번호를 오락가락 줘도 더 큰 쪽이 처음 나올 때만", () => {
  assert.deepEqual(breaks([line("a", 1), line("b", 2), line("c", 1), line("d", 2), line("e", 3)]), ["b", "e"]);
});

test("첫 칸은 2쪽부터 시작해도 넣지 않고, 이미 있는 쪽 나누기는 그대로", () => {
  assert.deepEqual(breaks([line("a", 2), line("b", 2), line("c", 3)]), ["c"]);
  const kept = break_at_source_pages([line("a", 1), line("b", 1, { page_break_before: true }), line("c", 1)]);
  assert.deepEqual(kept.flatMap((block) => (block.page_break_before ? [block.id] : [])), ["b"]);
});
