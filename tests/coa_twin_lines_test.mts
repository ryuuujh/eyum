// 두 언어로 나란히 찍힌 같은 줄 합치기 (merge_twin_lines)
import assert from "node:assert/strict";
import test from "node:test";
import { merge_twin_lines, type DocBlock } from "../src/features/certificates/coa_document.ts";

const line = (id: string, kind: "title" | "heading" | "paragraph", source: string, target: string, more: Partial<DocBlock> = {}): DocBlock => ({ id, kind, source, target, ...more }) as DocBlock;

test("번역이 같은 이어진 두 줄(원문은 다름)은 앞 칸 하나로 합치고 원문은 두 줄로 남긴다", () => {
  const out = merge_twin_lines([line("b1", "title", "PHIẾU KẾT QUẢ KIỂM NGHIỆM", "TEST REPORT"), line("b2", "paragraph", "TEST REPORT", "Test  report"), line("b3", "paragraph", "Số: 1", "No: 1")]);
  assert.equal(out.length, 2);
  assert.equal(out[0].id, "b1");
  assert.equal(out[0].kind, "title");
  assert.equal(out[0].kind !== "table" && out[0].source, "PHIẾU KẾT QUẢ KIỂM NGHIỆM\nTEST REPORT");
  assert.equal(out[1].id, "b3");
});

test("합치지 않는 경우: 원문까지 같음, 번역이 다름, 글자 없는 값, 쪽이 갈림, 표", () => {
  const same_source = [line("b1", "paragraph", "N/A", "N/A"), line("b2", "paragraph", "N/A", "N/A")];
  assert.equal(merge_twin_lines(same_source), same_source);
  const other = [line("b1", "title", "시험성적서", "Certificate of Analysis"), line("b2", "paragraph", "Certificate of Analysis", "Analysis certificate")];
  assert.equal(merge_twin_lines(other), other);
  const digits = [line("b1", "paragraph", "1 234", "1234"), line("b2", "paragraph", "1234", "1234")];
  assert.equal(merge_twin_lines(digits), digits);
  const valued = [line("b1", "paragraph", "Số: 12", "No: 12"), line("b2", "paragraph", "No: 12", "No: 12")];
  assert.equal(merge_twin_lines(valued), valued);
  const pages = [line("b1", "title", "시험성적서", "Test Report", { page: 1 }), line("b2", "title", "Test Report", "Test Report", { page: 2 })];
  assert.equal(merge_twin_lines(pages), pages);
  const with_table: DocBlock[] = [line("b1", "title", "시험성적서", "Test Report"), { id: "b2", kind: "table", rows: [] }];
  assert.equal(merge_twin_lines(with_table), with_table);
});
