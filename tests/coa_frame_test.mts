// 원본 테두리 상자 (2026-12-11)
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply_frames, column_source_align, frame_runs, without_frame, type DocBlock } from "../src/features/certificates/coa_document.ts";

test("표 원문 줄 정렬: 열 본문 칸이 모두 같은 정렬이면 그 정렬, 칸 하나만 바꾼 것·머리 행은 표 정렬", () => {
  const cell = (source: string, align?: "left" | "center" | "right") => ({ source, target: source, ...(align ? { align } : {}) });
  const block: DocBlock = {
    id: "t",
    kind: "table",
    align: "center",
    rows: [
      { header: true, cells: [cell("항목"), cell("결과")] },
      { header: false, cells: [cell("수분", "left"), cell("5", "left")] },
      { header: false, cells: [cell("pH", "left"), cell("6")] },
    ],
  };
  assert.equal(column_source_align(block, 1, 0), "left");
  assert.equal(column_source_align(block, 1, 1), null);
  assert.equal(column_source_align(block, 0, 0), null);
});
import { blocks_html, blocks_xml, auto_col_pct } from "../src/features/certificates/coa_export.ts";

const p = (id: string, extra: Partial<DocBlock> = {}): DocBlock => ({ id, kind: "paragraph", source: id, target: id, ...extra }) as DocBlock;
const table = (id: string): DocBlock => ({ id, kind: "table", rows: [{ header: false, cells: [{ source: "a", target: "a" }] }] });

test("AI 상자 범위를 칸에 붙이고 이어진 칸을 한 상자로", () => {
  const blocks = apply_frames([p("a"), p("b"), p("c"), p("d")], [{ first: 1, last: 2, shaded: false }, { first: 4, last: 4, shaded: true }]);
  assert.deepEqual(blocks.map((block) => block.frame ?? null), [1, 1, null, 2]);
  assert.equal(blocks[3].frame_fill, true);
  assert.deepEqual(frame_runs(blocks), [{ start: 0, end: 1, fill: false }, { start: 3, end: 3, fill: true }]);
});

test("잘못된 범위·겹치는 범위·표 하나뿐인 상자는 버린다", () => {
  const blocks = apply_frames([p("a"), table("t"), p("c")], [
    { first: 0, last: 1, shaded: false },
    { first: 3, last: 9, shaded: false },
    { first: 2, last: 2, shaded: false },
    { first: 1, last: 3, shaded: false },
    { first: 3, last: 3, shaded: false },
  ]);
  assert.deepEqual(blocks.map((block) => block.frame ?? null), [1, 1, 1]);
});

test("쪽 나누기에서 상자를 나누고, 상자 빼기는 그 상자만", () => {
  const blocks = [p("a", { frame: 1 }), p("b", { frame: 1, page_break_before: true }), p("c", { frame: 2 })];
  assert.deepEqual(frame_runs(blocks), [{ start: 0, end: 0, fill: false }, { start: 1, end: 1, fill: false }, { start: 2, end: 2, fill: false }]);
  const removed = without_frame([p("a", { frame: 1 }), p("b", { frame: 1 }), p("c", { frame: 2 })], 1);
  assert.deepEqual(removed.map((block) => block.frame ?? null), [null, null, 2]);
});

test("PDF: 상자 칸을 frame으로 감싸고 첫 칸 위 빈 줄은 상자 밖", () => {
  const html = blocks_html([p("a"), p("b", { frame: 1, frame_fill: true, space_before: 1 }), p("c", { frame: 1 }), p("d")], "ko");
  assert.match(html, /<div class="space_lines"><div><\/div><\/div><div class="frame frame_fill"><p>b<\/p><p>c<\/p><\/div><p>d<\/p>/);
});

test("쪽 나누기 뒤 빈 줄은 새 쪽 맨 위에 (PDF·Word, 2026-12-11)", () => {
  const html = blocks_html([p("a"), p("b", { page_break_before: true, space_before: 2 })], "ko");
  assert.match(html, /<div class="page_break"><\/div><div class="space_lines"><div><\/div><div><\/div><\/div>/);
  const xml = blocks_xml([p("a"), p("b", { page_break_before: true, space_before: 2 })], "ko", []);
  const page = xml.indexOf('<w:br w:type="page"/>');
  assert.ok(page > 0 && page < xml.indexOf(">b<"));
  // 쪽 나누기 글자는 앞 칸(a) 단락의 끝에, 그 뒤 빈 단락 둘, 그다음 b (2026-12-12 — 앞쪽이 꽉 찼을 때 빈 쪽이 생기지 않게)
  assert.ok(xml.indexOf(">a<") < page);
  assert.match(xml, /<w:br w:type="page"\/><\/w:r><\/w:p>/);
  const after = xml.slice(page);
  assert.equal((after.slice(0, after.indexOf(">b<")).match(/<w:p>/g) ?? []).length, 3);
  // 빈 줄이 없어도 앞 칸 단락의 끝에
  const plain = blocks_xml([p("a"), p("b", { page_break_before: true })], "ko", []);
  assert.match(plain, />a<\/w:t><\/w:r><w:r><w:br w:type="page"\/><\/w:r><\/w:p><w:p>.*>b</);
});

test("Word 표 열 넓이: 정하지 않았으면 PDF처럼 글 양에 따라 (2026-12-11)", () => {
  const look = { body_pt: 9.5, head_pt: 9.5, pad_pt: 10.6, avail_pt: 510 };
  // 다 들어가면 가장 긴 줄 비율로: 긴 칸이 있는 열이 넓다, 합은 100%
  const roomy = auto_col_pct([{ header: true, cells: ["Item", "Limit", "Result"] }, { cells: ["Moisture (loss on drying, 105 C)", "16 % max", "5.9 %"] }], 3, look);
  assert.ok(roomy[0] > roomy[1] && roomy[1] > roomy[2]);
  assert.ok(Math.abs(roomy.reduce((total, value) => total + value, 0) - 100) < 0.01);
  // 모자라면 가장 긴 낱말은 지키고 남는 폭을 나눈다: 어느 열도 가장 긴 낱말 폭보다 좁지 않다
  const long = "word ".repeat(80).trim();
  const tight = auto_col_pct([{ cells: [long, "unbreakablelongword", long] }], 3, look);
  assert.ok((tight[1] / 100) * look.avail_pt >= "unbreakablelongword".length * 0.55 * 9.5 + 10.6 - 0.01);
  assert.ok(Math.abs(tight.reduce((total, value) => total + value, 0) - 100) < 0.01);
  assert.ok(Math.abs(tight[0] - tight[2]) < 0.01);
  // 합친 칸은 재지 않는다
  const spans = { spans: new Map([["0:0", { rows: 1, cols: 2 }]]), hidden: new Set(["0:1"]), origin: new Map([["0:1", [0, 0] as [number, number]]]) };
  const merged = auto_col_pct([{ cells: ["a very very very long merged heading", "", "x"] }, { cells: ["a", "b", "c"] }], 3, { ...look, spans });
  assert.ok(Math.abs(merged[0] - merged[1]) < 0.01);
});

test("Word 표: 열 넓이 고정, 표·상자 아래 간격은 PDF와 같은 10pt·8pt, 본문 9.5pt (2026-12-11)", () => {
  const table: DocBlock = { id: "t", kind: "table", source: "", target: "", rows: [{ header: true, cells: [{ source: "", target: "Item" }, { source: "", target: "Result of the long test" }] }] } as DocBlock;
  const xml = blocks_xml([table, p("a", { frame: 1 }), p("b")], "ko", []);
  assert.match(xml, /<w:tblLayout w:type="fixed"\/>/);
  const grid = [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((found) => Number(found[1]));
  assert.ok(grid[1] > grid[0]);
  assert.equal(grid[0] + grid[1] > 10200 && grid[0] + grid[1] < 10212, true);
  // 표 아래 10pt(200), 상자 아래 8pt(160): 높이 1pt 단락 + 나머지는 아래 간격 (2026-12-12 — 쪽 끝에서는 PDF처럼 버려지게)
  assert.match(xml, /<\/w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="180" w:line="20" w:lineRule="exact"\/><\/w:pPr><\/w:p>/);
  assert.match(xml, /<\/w:tbl><w:p><w:pPr><w:spacing w:before="0" w:after="140" w:line="20" w:lineRule="exact"\/><\/w:pPr><\/w:p>/);
  // 표 칸 글자 9.5pt(sz 19), 줄 높이 고정
  assert.match(xml, /<w:sz w:val="19"\/>/);
});

test("본문 줄 굵기: AI가 판단한 것도 원본 파일에서 읽은 것도 번역문에 옮기지 않는다 (2026-12-11)", () => {
  const blocks = [p("a", { bold: "all" }), { ...p("b", { bold: "label" }), target: "Name: value" }, p("c", { bold: "all", bold_exact: true }), { ...p("d", { bold: "label", bold_exact: true }), target: "Name: value" }];
  assert.doesNotMatch(blocks_html(blocks, "ko"), /font-weight:700|<b>|<strong>/);
  assert.doesNotMatch(blocks_xml(blocks, "ko", []), /<w:b\/>/);
  // 소제목은 그대로 굵게
  assert.match(blocks_xml([{ ...p("h"), kind: "heading" } as DocBlock], "ko", []), /<w:b\/>/);
});

test("Word 칸 사이 간격은 PDF와 같게: 큰 쪽 여백 하나만, 글 없는 단락은 높이 1pt, 표 머리 행은 되풀이하지 않는다 (2026-12-12)", () => {
  const h = (id: string, more: Partial<DocBlock> = {}) => ({ ...p(id), kind: "heading", ...more }) as DocBlock;
  // 문단(아래 4pt) 뒤 소제목(위 8pt): 문단 아래 간격이 8pt(160)로. 소제목(아래 4pt) 뒤 문단: 그대로 4pt(80)
  const xml = blocks_xml([p("a"), h("b"), p("c")], "ko", []);
  assert.match(xml, /<w:spacing w:after="160"[^>]*\/><\/w:pPr><w:r><w:t xml:space="preserve">a</);
  assert.match(xml, /<w:spacing w:after="80"[^>]*\/><\/w:pPr><w:r><w:rPr><w:b\/>[^>]*>[^>]*>[^>]*>b</);
  // 문서 첫 칸이 제목이면 위 6pt(120)를 단락 위 간격으로
  assert.match(blocks_xml([{ ...p("t"), kind: "title" } as DocBlock, p("a")], "ko", []), /^<w:p><w:pPr><w:jc w:val="center"\/><w:spacing w:before="120" /);
  // 쪽 나누기 뒤 소제목: 위 8pt는 그 높이의 빈 단락으로 (Word는 쪽 나누기 바로 뒤 단락의 위 간격을 무시한다)
  assert.match(blocks_xml([p("a"), h("b", { page_break_before: true })], "ko", []), /<w:br w:type="page"\/><\/w:r><\/w:p><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"\/><\/w:pPr><\/w:p><w:p>/);
  // 글 없는 단락(그림만 붙은 빈 칸 등): 높이 1pt, 아래 간격 0
  const thin = blocks_xml([p("a"), { ...p("e"), source: "", target: "" }, p("c")], "ko", []);
  assert.match(thin, />a<\/w:t><\/w:r><\/w:p><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"\/><\/w:pPr><\/w:p><w:p>/);
  // 표 머리 행 되풀이 없음, 선 굵기 0.75pt(PDF에 찍히는 굵기)
  const table: DocBlock = { id: "t", kind: "table", source: "", target: "", rows: [{ header: true, cells: [{ source: "", target: "Item" }] }, { header: false, cells: [{ source: "", target: "1" }] }] } as DocBlock;
  const table_xml = blocks_xml([table], "ko", []);
  assert.doesNotMatch(table_xml, /tblHeader/);
  assert.match(table_xml, /<w:insideH w:val="single" w:sz="6"/);
});

test("PDF 쪽 넘김을 미리보기 쪽 계산과 같게: 빈 줄은 한 줄씩, 여러 줄 칸의 떠 있는 그림은 걸친 줄에 (2026-12-12)", () => {
  const image = { data_url: "data:image/png;base64,AAAA", width: 200, height: 100, name: "s", width_mm: 20, position: "free" as const, offset_x_mm: 30, offset_y_mm: 12 };
  // 본문 한 줄 5.03mm: 12mm 아래 = 셋째 줄(둘째 줄바꿈 뒤)에 붙고, 그 줄에서 남은 1.946mm만 내린다
  const html = blocks_html([p("a"), { ...p("x"), target: "\n\n\nSignature: ____", image } as DocBlock], "en");
  assert.match(html, /<div class="ink_host"><p><br><br><span class="free_anchor"><img class="free_image"[^>]*top:calc\(1\.94[0-9]mm \* var\(--s\)\)"><\/span><br>Signature: ____<\/p><\/div>/);
  // 한 줄 칸은 전처럼 칸 왼쪽 위에서
  const single = blocks_html([{ ...p("y"), image } as DocBlock], "en");
  assert.match(single, /<div class="ink_host"><p>y<\/p><img class="free_image"[^>]*top:calc\(12mm \* var\(--s\)\)"><\/div>/);
  // 글 없는 문단은 그림이 없어도 같은 상자로 (미리보기는 그림을 떼고 그린다)
  assert.match(blocks_html([{ ...p("e"), target: "" } as DocBlock], "en"), /<div class="ink_host"><p><\/p><\/div>/);
});
