// 엑셀 원본 모양 옮기기 (coa_xlsx_layout.ts): 파일에서 칸 서식·열 넓이·합친 칸·테두리를 읽어 번역문에 넣는다
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_xlsx_layout_test.mts
// 사례는 직접 만든 가상 엑셀 파일이다 (기업 원본 아님, tests/coa_xlsx_fixture.mts).
import assert from "node:assert/strict";
import test from "node:test";
import { apply_xlsx_layout, read_xlsx_layout } from "../src/features/certificates/coa_xlsx_layout.ts";
import { check_against_source, table_spans, type DocBlock } from "../src/features/certificates/coa_document.ts";
import { xlsx_text } from "../src/features/certificates/coa_extract_server.ts";
import { read_zip } from "../src/features/certificates/coa_zip.ts";
import { make_xlsx, xlsx_source_lines } from "./coa_xlsx_fixture.mts";

const xlsx = await make_xlsx();
const cells = (texts: string[], targets = texts) => texts.map((source, i) => ({ source, target: targets[i] }));

/** AI 번역을 흉내 낸 결과: 원문 글자 줄을 그대로 옮긴 것 (빈 칸은 '-') */
const ai_blocks = (): DocBlock[] => [
  { id: "b1", kind: "title", source: "Certificate of Analysis", target: "시험 성적서" },
  { id: "b2", kind: "paragraph", source: "Product name\tSesame oil", target: "제품명\t참기름" },
  { id: "b3", kind: "paragraph", source: "LOT No.\tSO-2612-01", target: "LOT 번호\tSO-2612-01" },
  {
    id: "b4",
    kind: "table",
    rows: [
      { header: true, cells: cells(["Test item", "Result", "-", "Method"], ["시험 항목", "결과", "-", "시험 방법"]) },
      { header: true, cells: cells(["-", "Value", "Unit"], ["-", "값", "단위"]) },
      { header: false, cells: cells(["Lead", "0.01", "mg/kg", "ICP-MS"], ["납", "0.01", "mg/kg", "ICP-MS"]) },
      { header: false, cells: cells(["Moisture", "5.2%", "-", "AOAC"], ["수분", "5.2%", "-", "AOAC"]) },
    ],
  },
  { id: "b5", kind: "paragraph", source: "Date\t2026-12-02", target: "날짜\t2026-12-02" },
];

test("엑셀 모양 읽기: 글 있는 행·칸 서식·열 넓이·합친 칸", async () => {
  const layout = await read_xlsx_layout(xlsx);
  assert.ok(layout);
  assert.deepEqual(layout.rows.map((row) => row.line), xlsx_source_lines);
  assert.equal(layout.body_pt, 11);
  const sheet = layout.sheets[0];
  assert.deepEqual([0, 1, 2, 3, 4].map(sheet.widths), [30, 12, 10, 18, 8.43]);
  assert.deepEqual(sheet.merges, [{ r0: 1, c0: 0, r1: 1, c1: 3 }, { r0: 5, c0: 0, r1: 6, c1: 0 }, { r0: 5, c0: 1, r1: 5, c1: 2 }]);
  const title = layout.rows[0].cells[0];
  assert.deepEqual([title.pt, title.bold, title.align], [16, true, "center"]);
  // 일반 정렬 숫자 칸은 오른쪽, 글자 칸은 왼쪽
  const lead = layout.rows[5].cells;
  assert.deepEqual(lead.map((one) => one.align), ["left", "right", "left", "left"]);
  assert.equal(lead[0].edge.left && lead[0].edge.top, true);
});

test("엑셀 모양 붙이기: 제목 크기·이름 굵기·표 합친 칸·열 넓이·숫자 오른쪽", async () => {
  const out = apply_xlsx_layout(ai_blocks(), (await read_xlsx_layout(xlsx))!);
  const by = (id: string) => out.find((block) => block.id === id)!;
  // 제목: 합친 칸 가운데 (제목 기본과 같아 넣지 않음), 16pt는 본문 11pt 대비 → 14pt
  const title = by("b1");
  assert.deepEqual(title.kind !== "table" && [title.kind, title.align, title.font_pt], ["title", undefined, 14]);
  assert.equal(by("b2").kind === "paragraph" && by("b2").bold, "label");
  assert.equal(by("b5").kind === "paragraph" && by("b5").bold, undefined);
  const table = by("b4");
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  assert.equal(table.borders, undefined); // 모든 칸 선 (기본)
  assert.equal(table.font_pt, 8.5); // 10pt / 본문 11pt
  assert.equal(table.align, undefined);
  assert.deepEqual(table.col_widths, [42.9, 17.1, 14.3, 25.7]);
  assert.deepEqual(table.rows.map((row) => row.cells.length), [4, 4, 4, 4]);
  assert.deepEqual(table.rows.map((row) => row.cells.map((one) => one.merge ?? "")), [["", "", "left", ""], ["up", "", "", ""], ["", "", "", ""], ["", "", "", ""]]);
  const spans = table_spans(table);
  assert.deepEqual(spans.spans.get("0:0"), { cols: 1, rows: 2 });
  assert.deepEqual(spans.spans.get("0:1"), { cols: 2, rows: 1 });
  assert.equal(table.rows[2].cells[1].align, "right");
  assert.equal(table.rows[3].cells[1].align, "right");
  assert.equal(table.rows[2].cells[0].align, undefined);
});

test("엑셀 원문 대조: 합친 칸 때문에 칸 위치 경고가 생기지 않는다", async () => {
  const source_text = (await xlsx_text(read_zip(xlsx)!))!;
  assert.equal(source_text.trim(), xlsx_source_lines.join("\n"));
  const out = apply_xlsx_layout(ai_blocks(), (await read_xlsx_layout(xlsx))!);
  assert.deepEqual(check_against_source(source_text, out, false, true).column_mismatch, []);
  // 값을 옆 칸으로 옮기면 여전히 잡는다
  const moved = out.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row, r) => (r === 2 ? { ...row, cells: [row.cells[0], { ...row.cells[1], target: "" }, { ...row.cells[2], target: "0.01 mg/kg" }, row.cells[3]] } : row)) } : block));
  assert.ok(check_against_source(source_text, moved, false, true).column_mismatch.length > 0);
});

test("엑셀 표와 원문 칸이 어긋나면 합친 칸·열 넓이는 넣지 않는다", async () => {
  const layout = await read_xlsx_layout(xlsx);
  // 칸을 한 칸씩 당겨 적은 표 (빈 칸 '-'를 뺌): 칸 자리가 행마다 달라진다
  const blocks = ai_blocks().map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.filter((one) => one.source !== "-") })) } : block));
  const table = apply_xlsx_layout(blocks, layout!).find((block) => block.kind === "table");
  assert.ok(table && table.kind === "table");
  assert.equal(table.col_widths, undefined);
  assert.ok(table.rows.every((row) => row.cells.every((one) => !one.merge)));
  assert.equal(table.font_pt, 8.5);
});

test("엑셀이 아닌 파일은 null", async () => {
  assert.equal(await read_xlsx_layout(new Uint8Array([1, 2, 3])), null);
});
