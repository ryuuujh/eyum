// 원본 표 모양 옮기기: 합친 칸·열 넓이·열 정렬·줄 정렬·글자 크기 (coa_document.ts table_spans·with_table_layout 등, coa_export.ts blocks_html)
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_table_layout_test.mts
// 사례는 가상 성적서 문구다 (기업 원본 아님).
import assert from "node:assert/strict";
import test from "node:test";
import { col_widths_of, font_pt_of, original_font_scale, table_spans, text_align_of, with_table_layout, type DocBlock, type TableLayout } from "../src/features/certificates/coa_document.ts";
import { blocks_html } from "../src/features/certificates/coa_export.ts";

const cell = (text: string, merge?: "left" | "up") => ({ source: text, target: text, ...(merge ? { merge } : {}) });

// 머리줄: '시험 항목'(두 행에 걸침) | '결과'(두 열에 걸침), 둘째 머리줄: 값 | 단위
const merged_table: DocBlock = {
  id: "b1",
  kind: "table",
  rows: [
    { header: true, cells: [cell("Test item"), cell("Result"), cell("", "left")] },
    { header: true, cells: [cell("", "up"), cell("Value"), cell("Unit")] },
    { header: false, cells: [cell("Lead"), cell("0.01"), cell("mg/kg")] },
  ],
};

test("합친 칸: 두 행에 걸친 칸과 두 열에 걸친 칸", () => {
  const spans = table_spans(merged_table);
  assert.deepEqual(spans.spans.get("0:0"), { cols: 1, rows: 2 });
  assert.deepEqual(spans.spans.get("0:1"), { cols: 2, rows: 1 });
  assert.deepEqual([...spans.hidden].sort(), ["0:2", "1:0"]);
  assert.deepEqual(spans.origin.get("1:0"), [0, 0]);
});

test("합친 칸: 2×2 묶음", () => {
  const block: DocBlock = {
    id: "b1",
    kind: "table",
    rows: [
      { header: false, cells: [cell("A"), cell("", "left"), cell("x")] },
      { header: false, cells: [cell("", "up"), cell("", "up"), cell("y")] },
    ],
  };
  const spans = table_spans(block);
  assert.deepEqual(spans.spans.get("0:0"), { cols: 2, rows: 2 });
  assert.equal(spans.hidden.size, 3);
});

test("합친 칸: 가려진 칸에 글이 있거나 직사각형이 아니면 합치지 않는다", () => {
  const with_text: DocBlock = { id: "b1", kind: "table", rows: [{ header: false, cells: [cell("A"), { source: "B", target: "B", merge: "left" }] }] };
  assert.equal(table_spans(with_text).hidden.size, 0);
  // 1행은 두 칸 합침, 2행은 한 칸만 위로 합침 → ㄱ자 모양은 합치지 않음
  const l_shape: DocBlock = {
    id: "b1",
    kind: "table",
    rows: [
      { header: false, cells: [cell("A"), cell("", "left")] },
      { header: false, cells: [cell("", "up"), cell("z")] },
    ],
  };
  const spans = table_spans(l_shape);
  assert.equal(spans.hidden.size, 0);
  // 맨 윗줄의 '위로 합침'은 붙을 칸이 없으니 보통 칸
  const top_up: DocBlock = { id: "b1", kind: "table", rows: [{ header: false, cells: [cell("", "up"), cell("q")] }] };
  assert.equal(table_spans(top_up).hidden.size, 0);
});

test("표 모양 넣기: 열 넓이 비율·열 정렬·합침 표시", () => {
  const plain_table: DocBlock = {
    id: "b2",
    kind: "table",
    align: "center",
    rows: [
      { header: true, cells: [cell("Item"), cell("Result"), cell("Unit")] },
      { header: false, cells: [cell("Lead"), cell("0.01"), cell("")] },
    ],
  };
  const layout: TableLayout = { columns: 3, row_count: 2, widths: [50, 30, 20], col_align: ["left", "right", "center"], merges: [["none", "none", "none"], ["none", "none", "left"]] };
  const [out] = with_table_layout([plain_table], new Map([["b2", layout]]));
  assert.equal(out.kind, "table");
  if (out.kind !== "table") return;
  assert.deepEqual(out.col_widths, [50, 30, 20]);
  // 머리 행은 그대로, 본문 칸은 표 정렬(가운데)과 다른 열만
  assert.deepEqual(out.rows[0].cells.map((one) => one.align), [undefined, undefined, undefined]);
  assert.deepEqual(out.rows[1].cells.map((one) => one.align), ["left", "right", undefined]);
  assert.equal(out.rows[1].cells[2].merge, "left");
  assert.deepEqual(col_widths_of(out), [50, 30, 20]);
});

test("표 모양 넣기: 칸 되돌리기로 칸 수가 바뀐 표는 넣지 않는다", () => {
  const changed: DocBlock = { id: "b3", kind: "table", rows: [{ header: false, cells: [cell("A"), cell("B"), cell(""), cell("C")] }] };
  const layout: TableLayout = { columns: 3, row_count: 1, widths: [40, 30, 30], col_align: ["left", "right", "right"], merges: [["none", "none", "left"]] };
  const [out] = with_table_layout([changed], new Map([["b3", layout]]));
  assert.equal(out, changed);
});

test("열 넓이: 열 수와 다르면 쓰지 않고, 합이 100이 아니면 비율로 맞춘다", () => {
  const base = { id: "b4", kind: "table" as const, rows: [{ header: false, cells: [cell("A"), cell("B")] }] };
  assert.equal(col_widths_of({ ...base, col_widths: [30, 30, 40] }), null);
  assert.deepEqual(col_widths_of({ ...base, col_widths: [1, 3] }), [25, 75]);
});

test("줄 정렬·글자 크기: 기본과 같거나 이상한 값은 없는 것으로", () => {
  assert.equal(text_align_of({ id: "t", kind: "title", source: "", target: "", align: "center" }), null);
  assert.equal(text_align_of({ id: "t", kind: "title", source: "", target: "", align: "left" }), "left");
  assert.equal(text_align_of({ id: "p", kind: "paragraph", source: "", target: "", align: "right" }), "right");
  assert.equal(text_align_of({ id: "s", kind: "signature", source: "", target: "", align: "center" }), null);
  assert.equal(text_align_of({ id: "p", kind: "paragraph", source: "", target: "a\tb", align: "center", tab_right: true }), null);
  assert.equal(font_pt_of({ id: "p", kind: "paragraph", source: "", target: "", font_pt: 14 }), 14);
  assert.equal(font_pt_of({ id: "p", kind: "paragraph", source: "", target: "", font_pt: 80 }), null);
});

test("글자 크기: 원본 본문과의 비율로 옮긴다", () => {
  const scale = original_font_scale([
    { kind: "title", font_pt: 16 },
    { kind: "paragraph", font_pt: 10 },
    { kind: "paragraph", font_pt: 10 },
    { kind: "bullet", font_pt: 10.2 },
    { kind: "paragraph", font_pt: 8 },
    { kind: "table", font_pt: 9 },
  ]);
  assert.equal(scale.body, 10);
  assert.equal(scale.scaled(16), 15); // 16/10 × 9.5 = 15.2 → 15
  assert.equal(scale.scaled(8), 7.5); // 7.6 → 7.5
  assert.equal(scale.scaled(0), null);
  assert.equal(scale.larger(12), true);
  assert.equal(scale.larger(11), false);
  // 크기를 하나도 못 받으면(글자만 보낸 원본) 옮기지 않는다
  assert.equal(original_font_scale([{ kind: "paragraph", font_pt: 0 }]).scaled(14), null);
});

test("PDF: 합친 칸·열 넓이·선 모양·글자 크기·줄 정렬", () => {
  const blocks: DocBlock[] = [
    { id: "t", kind: "title", source: "Certificate", target: "성적서", align: "left", font_pt: 13 },
    { ...merged_table, col_widths: [40, 35, 25], borders: "horizontal", font_pt: 8.5 } as DocBlock,
    { id: "o", kind: "table", borders: "outer", rows: [{ header: false, cells: [cell("A"), cell("B")] }] },
  ];
  const html = blocks_html(blocks, "ko");
  // 원본 쪽 채우기 배율(--s)을 곱한 크기 (PDF에만, 2026-12-11)
  assert.match(html, /<h1 style="text-align:left;font-size:calc\(13pt \* var\(--s\)\);">/);
  assert.match(html, /<table class="lines_horizontal fixed sized" style="--cell_pt:calc\(8.5pt \* var\(--s\)\)">/);
  assert.match(html, /<col style="width:40.00%"><col style="width:35.00%"><col style="width:25.00%">/);
  assert.match(html, /<th rowspan="2">Test item<\/th><th colspan="2">Result<\/th><\/tr><tr><th>Value<\/th><th>Unit<\/th>/);
  assert.match(html, /<table class="lines_outer">/);
});

test("글자 크기: 쪽마다 되풀이되는 작은 각주는 본문 기준을 빼앗지 않는다", () => {
  const notes = ["note 1", "note 2", "note 3", "note 4", "note 5"];
  const scale = original_font_scale([
    ...["a", "b", "c", "d", "e", "f", "g"].map((source) => ({ kind: "paragraph", font_pt: 11, source })),
    // 두 쪽에 같은 각주 5줄씩: 10줄이지만 서로 다른 줄은 5줄
    ...notes.map((source) => ({ kind: "paragraph", font_pt: 4.5, source })),
    ...notes.map((source) => ({ kind: "paragraph", font_pt: 4.5, source: ` ${source.toUpperCase()} ` })),
  ]);
  assert.equal(scale.body, 11);
  assert.equal(scale.scaled(11), 9.5);
});
