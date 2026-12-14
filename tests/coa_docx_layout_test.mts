// Word 원본 모양 옮기기 (coa_docx_layout.ts): 파일에서 정렬·크기·굵기·열 넓이·합친 칸·표 선을 읽어 번역문에 넣는다
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_docx_layout_test.mts
// 사례는 직접 만든 가상 Word 파일이다 (기업 원본 아님).
import assert from "node:assert/strict";
import test from "node:test";
import { apply_docx_layout, read_docx_layout } from "../src/features/certificates/coa_docx_layout.ts";
import { check_against_source, table_spans, type DocBlock } from "../src/features/certificates/coa_document.ts";
import { docx_text } from "../src/features/certificates/coa_extract_server.ts";
import { read_zip, write_zip } from "../src/features/certificates/coa_zip.ts";

const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const run = (text: string, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${text.split("\t").map((part, i) => `${i ? "<w:tab/>" : ""}<w:t xml:space="preserve">${part}</w:t>`).join("")}</w:r>`;
const para = (runs: string, ppr = "") => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${runs}</w:p>`;
const cell = (text: string, tcpr = "", ppr = "") => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${tcpr}</w:tcPr>${para(text ? run(text, '<w:sz w:val="18"/>') : "", ppr)}</w:tc>`;

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}>
<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`;

const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>
${para(run("Certificate of Analysis"), '<w:pStyle w:val="Title"/><w:jc w:val="left"/>')}
${para(run("EXAMPLE LAB A\tDOC-001"), '<w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs>')}
${para(run("Product name", "<w:b/>") + run("\tSeasoned Laver"))}
${para(run("Plain subtitle line"), '<w:pStyle w:val="Normal"/>')}
${para("", '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>')}
${para(run("Address line", '<w:sz w:val="16"/>'), '<w:jc w:val="center"/>')}
<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="nil"/><w:left w:val="nil"/><w:right w:val="nil"/></w:tblBorders></w:tblPr>
<w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>
<w:tr>${cell("Test item", '<w:vMerge w:val="restart"/>')}${cell("Result", '<w:gridSpan w:val="2"/>', '<w:jc w:val="center"/>')}</w:tr>
<w:tr>${cell("", "<w:vMerge/>")}${cell("Value")}${cell("Unit")}</w:tr>
<w:tr>${cell("Lead")}${cell("0.01", "", '<w:jc w:val="right"/>')}${cell("mg/kg")}</w:tr>
</w:tbl>
${para(run("Approved by: ________"))}
</w:body></w:document>`;

const docx = new Uint8Array(await write_zip([
  { name: "word/document.xml", text: document },
  { name: "word/styles.xml", text: styles },
]).arrayBuffer());

/** AI 번역을 흉내 낸 결과: 원문 글자 줄을 그대로 옮긴 것 (AI는 Word 칸 수대로 칸을 준다) */
const ai_blocks = (): DocBlock[] => [
  { id: "b1", kind: "title", source: "Certificate of Analysis", target: "시험 성적서" },
  { id: "b2", kind: "paragraph", source: "EXAMPLE LAB A\tDOC-001", target: "EXAMPLE LAB A\tDOC-001" },
  { id: "b3", kind: "paragraph", source: "Product name\tSeasoned Laver", target: "제품명\t조미김" },
  { id: "b4", kind: "heading", source: "Plain subtitle line", target: "보통 부제 줄" },
  { id: "b5", kind: "paragraph", source: "Address line", target: "주소 줄" },
  {
    id: "b6",
    kind: "table",
    rows: [
      { header: true, cells: [{ source: "Test item", target: "시험 항목" }, { source: "Result", target: "결과" }] },
      { header: true, cells: [{ source: "-", target: "-" }, { source: "Value", target: "값" }, { source: "Unit", target: "단위" }] },
      { header: false, cells: [{ source: "Lead", target: "납" }, { source: "0.01", target: "0.01" }, { source: "mg/kg", target: "mg/kg" }] },
    ],
  },
  { id: "b7", kind: "signature", source: "Approved by: ________", target: "승인자: ________" },
];

test("Word 모양 읽기: 문단 정렬·크기·굵기·오른쪽 탭·가로선, 표 선·열 넓이·합친 칸", async () => {
  const layout = await read_docx_layout(docx);
  assert.ok(layout);
  assert.equal(layout.body_pt, 10);
  const [title, right, label, subtitle, address, table] = layout.items;
  assert.deepEqual(title.kind === "p" && [title.align, title.pt, title.bold], ["left", 16, "all"]);
  assert.equal(right.kind === "p" && right.right_tab, true);
  assert.equal(label.kind === "p" && label.bold, "label");
  assert.equal(subtitle.kind === "p" && subtitle.bold, null);
  assert.deepEqual(address.kind === "p" && [address.align, address.pt, address.rule_before], ["center", 8, true]);
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  assert.equal(table.look, "horizontal");
  assert.deepEqual(table.widths, [4000, 2000, 2000]);
  assert.deepEqual(table.rows[0].map((one) => [one.col, one.span, one.cont]), [[0, 1, false], [1, 2, false]]);
  assert.deepEqual(table.rows[1].map((one) => [one.col, one.span, one.cont]), [[0, 1, true], [1, 1, false], [2, 1, false]]);
  assert.equal(table.pt, 9);
});

test("Word 모양 붙이기: 줄·표에 모양이 들어간다", async () => {
  const layout = await read_docx_layout(docx);
  const out = apply_docx_layout(ai_blocks(), layout!);
  const by = (id: string) => out.find((block) => block.id === id)!;
  // 제목: 원본 왼쪽 정렬, 16pt는 본문 10pt의 1.6배 → 15.2 → 15pt(제목 기본과 같아 넣지 않음)
  assert.deepEqual([by("b1").kind, by("b1").kind !== "table" && by("b1").align, by("b1").font_pt], ["title", "left", undefined]);
  assert.equal(by("b2").kind === "paragraph" && by("b2").tab_right, true);
  assert.equal(by("b3").kind === "paragraph" && by("b3").bold, "label");
  // 굵지도 크지도 않은 소제목은 보통 문단으로
  assert.equal(by("b4").kind, "paragraph");
  const address = by("b5");
  assert.deepEqual(address.kind !== "table" && [address.align, address.font_pt, address.rule_above], ["center", 7.5, true]);
  const table = by("b6");
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  assert.equal(table.borders, "horizontal");
  assert.deepEqual(table.col_widths, [50, 25, 25]);
  assert.equal(table.font_pt, 8.5);
  assert.deepEqual(table.rows.map((row) => row.cells.length), [3, 3, 3]);
  assert.deepEqual(table.rows.map((row) => row.cells.map((one) => one.merge ?? "")), [["", "", "left"], ["up", "", ""], ["", "", ""]]);
  assert.equal(table.rows[2].cells[1].align, "right");
  const spans = table_spans(table);
  assert.deepEqual(spans.spans.get("0:0"), { cols: 1, rows: 2 });
  assert.deepEqual(spans.spans.get("0:1"), { cols: 2, rows: 1 });
  // 서명 칸은 그대로 (정렬·크기 없음)
  assert.equal(by("b7").font_pt, undefined);
});

test("Word 원문 대조: 합친 칸 때문에 칸 위치 경고가 생기지 않는다", async () => {
  const entries = read_zip(docx)!;
  const source_text = (await docx_text(entries))!;
  assert.match(source_text, /Test item\tResult\n-\tValue\tUnit\nLead\t0\.01\tmg\/kg/);
  const out = apply_docx_layout(ai_blocks(), (await read_docx_layout(docx))!);
  const check = check_against_source(source_text, out, false, true);
  assert.deepEqual(check.column_mismatch, []);
  // 값을 옆 칸으로 옮기면 여전히 잡는다
  const moved = out.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row, r) => (r === 2 ? { ...row, cells: [row.cells[0], { ...row.cells[1], target: "" }, { ...row.cells[2], target: "0.01 mg/kg" }] } : row)) } : block));
  assert.ok(check_against_source(source_text, moved, false, true).column_mismatch.length > 0);
});

test("Word 표와 원문 칸이 어긋나면 합친 칸·열 넓이는 넣지 않고 표 선만", async () => {
  const layout = await read_docx_layout(docx);
  const blocks = ai_blocks().map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row, r) => (r === 0 ? { ...row, cells: [...row.cells, { source: "Extra", target: "추가" }, { source: "More", target: "더" }] } : row)) } : block));
  const table = apply_docx_layout(blocks, layout!).find((block) => block.kind === "table");
  assert.ok(table && table.kind === "table");
  assert.equal(table.col_widths, undefined);
  assert.ok(table.rows.every((row) => row.cells.every((one) => !one.merge)));
});

test("Word 모양 붙이기: AI가 잘못 알려 준 표·칸·줄 정렬은 파일 정렬로 바뀐다 (2026-12-11)", async () => {
  const layout = await read_docx_layout(docx);
  const wrong = ai_blocks().map((block) => (block.kind === "table" ? { ...block, align: "center" as const, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, align: "center" as const })) })) } : block.id === "b3" ? { ...block, align: "center" as const } : block));
  const out = apply_docx_layout(wrong, layout!);
  const table = out.find((block) => block.id === "b6")!;
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  // 원본 표는 왼쪽 정렬(오른쪽 정렬 칸 하나): 표 정렬 없음, 그 칸만 오른쪽, 나머지 칸 정렬 없음
  assert.equal(table.align, undefined);
  assert.equal(table.rows[2].cells[1].align, "right");
  assert.deepEqual(table.rows.flatMap((row, r) => row.cells.filter((cell, c) => !cell.merge && !(r === 2 && c === 1)).map((cell) => cell.align)).filter(Boolean), []);
  const line = out.find((block) => block.id === "b3")!;
  assert.equal(line.kind !== "table" && line.align, undefined);
});

test("Word 모양 붙이기: 서명 줄의 오른쪽 정렬도 옮긴다 (2026-12-13)", async () => {
  const layout = (await read_docx_layout(docx))!;
  const sign = (out: ReturnType<typeof apply_docx_layout>) => out.find((block) => block.id === "b7")!;
  // 원본 서명 줄이 왼쪽이면 정렬 없음
  const left = sign(apply_docx_layout(ai_blocks(), layout));
  assert.equal(left.kind !== "table" && left.align, undefined);
  // 원본 서명 줄이 오른쪽이면 오른쪽
  const right_layout = { ...layout, items: layout.items.map((item) => (item.kind === "p" && item.text.startsWith("Approved by") ? { ...item, align: "right" as const } : item)) };
  const right = sign(apply_docx_layout(ai_blocks(), right_layout));
  assert.equal(right.kind !== "table" && right.align, "right");
});
