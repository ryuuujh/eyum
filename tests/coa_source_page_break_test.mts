// CoA: 원본 쪽에 맞춘 자동 쪽 나누기를 뺀다 (2026-12-11 자동으로 넣음 → 2026-12-12 담당자 요청으로 뺌 — 번역문은 이어지게)
import assert from "node:assert/strict";
import { test } from "node:test";
import { drop_source_page_breaks, type DocBlock } from "../src/features/certificates/coa_document.ts";

const line = (id: string, page?: number, extra: Partial<DocBlock> = {}): DocBlock => ({ id, kind: "paragraph", source: id, target: id, ...(page ? { page } : {}), ...extra }) as DocBlock;
const cut = { page_break_before: true } as Partial<DocBlock>;
const breaks = (blocks: DocBlock[]) => drop_source_page_breaks(blocks).flatMap((block) => (block.page_break_before ? [block.id] : []));

test("원본 쪽이 바뀌는 첫 칸의 자동 쪽 나누기는 뺀다", () => {
  assert.deepEqual(breaks([line("a", 1), line("b", 1), line("c", 2, cut), line("d", 2), line("e", 3, cut)]), []);
});

test("담당자가 넣은 쪽 나누기(표시가 있거나 선 위에 빈 줄을 남긴 것)는 그대로", () => {
  assert.deepEqual(breaks([line("a", 1), line("c", 2, { ...cut, break_by_hand: true }), line("e", 3, { ...cut, space_above_break: 3 })]), ["c", "e"]);
});

test("원본 쪽이 바뀌는 자리가 아닌 쪽 나누기, 쪽 번호가 없는 번역의 쪽 나누기는 그대로", () => {
  assert.deepEqual(breaks([line("a", 1), line("b", 1, cut), line("c", 1)]), ["b"]);
  assert.deepEqual(breaks([line("a"), line("b", undefined, cut)]), ["b"]);
  assert.deepEqual(breaks([line("a", 1), line("b", 2), line("c", 1), line("d", 2, cut)]), ["d"]);
});

test("뺄 것이 없으면 받은 배열 그대로, 빼도 다른 값은 남는다", () => {
  const same = [line("a", 1), line("b", 1)];
  assert.equal(drop_source_page_breaks(same), same);
  const [, b] = drop_source_page_breaks([line("a", 1), line("b", 2, { ...cut, space_before: 2 })]);
  assert.equal(b.page_break_before, undefined);
  assert.equal(b.space_before, 2);
  assert.equal(b.page, 2);
});
