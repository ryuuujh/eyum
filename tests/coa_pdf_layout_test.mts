// 글자 PDF 원본 표 정렬을 글자 자리로 정하기 (2026-12-11)
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply_pdf_table_align, segments_of, type PdfSegment } from "../src/features/certificates/coa_pdf_layout.ts";
import type { DocBlock } from "../src/features/certificates/coa_document.ts";

const cell = (source: string, align?: "left" | "center" | "right") => ({ source, target: source, ...(align ? { align } : {}) });
const table = (rows: string[][], align?: "center" | "right"): DocBlock => ({ id: "t", kind: "table", ...(align ? { align } : {}), rows: rows.map((row, i) => ({ header: i === 0, cells: row.map((text) => cell(text, align)) })) }) as DocBlock;
// 글 폭은 글자 수 × 5pt
const at = (text: string, x: number, how: "left" | "center" | "right" = "left"): PdfSegment => {
  const w = text.length * 5;
  const x0 = how === "left" ? x : how === "center" ? x - w / 2 : x - w;
  return { text, x0, x1: x0 + w };
};

test("글자 조각을 줄·토막으로: 가까운 조각은 잇고 먼 조각(다른 칸)은 나눈다", () => {
  const out = segments_of([
    { str: "Matières", x: 50, y: 700, w: 40, h: 10 },
    { str: "grasses", x: 93, y: 700, w: 35, h: 10 },
    { str: "1g ± 0.3", x: 250, y: 700.5, w: 40, h: 10 },
    { str: "Glucides", x: 50, y: 680, w: 40, h: 10 },
  ]);
  assert.deepEqual(out.map((one) => [one.text, one.x0, one.x1]), [["Matières grasses", 50, 128], ["1g ± 0.3", 250, 290], ["Glucides", 50, 90]]);
});

test("왼쪽 정렬 표: AI가 가운데라고 알려 줘도 글자 자리대로 왼쪽", () => {
  const rows = [["Paramètre", "Limite", "Résultat"], ["Plomb (Pb)", "≤ 0.2 mg/kg", "Non détecté"], ["Cadmium (Cd)", "≤ 0.05 mg/kg", "Non détecté"], ["Arsenic (As)", "≤ 0.2 mg/kg", "Non détecté"]];
  const segments = rows.flatMap((row) => row.map((text, c) => at(text, [50, 250, 420][c])));
  const [out] = apply_pdf_table_align([table(rows, "center")], segments);
  assert.equal(out.kind, "table");
  if (out.kind !== "table") return;
  // 표 정렬 없음(왼쪽), 칸 정렬도 없음. 값이 모두 같은 3열은 머리 칸까지 보고 왼쪽
  assert.equal(out.align, undefined);
  assert.deepEqual(out.rows.flatMap((row) => row.cells.map((one) => one.align)).filter(Boolean), []);
});

test("열마다 다른 정렬: 이름 왼쪽, 숫자 오른쪽, 판정 가운데", () => {
  const rows = [["Item", "Value", "Result"], ["Moisture", "5.9", "Pass"], ["Lead", "0.05", "Not detected"], ["Total plate count", "1200", "OK"]];
  const how = ["left", "right", "center"] as const;
  const segments = rows.slice(1).flatMap((row) => row.map((text, c) => at(text, [50, 300, 450][c], how[c])));
  const [out] = apply_pdf_table_align([table(rows)], segments);
  if (out.kind !== "table") return assert.fail();
  // 셋이 하나씩이라 표 정렬은 첫째(왼쪽), 다른 열은 본문 칸에만 칸 정렬
  assert.equal(out.align, undefined);
  assert.deepEqual(out.rows[1].cells.map((one) => one.align), [undefined, "right", "center"]);
  assert.deepEqual(out.rows[0].cells.map((one) => one.align), [undefined, undefined, undefined]);
});

test("글자를 찾지 못한 표(스캔 PDF 등)는 AI 정렬 그대로", () => {
  const rows = [["A", "B"], ["x", "y"]];
  const before = table(rows, "center");
  assert.deepEqual(apply_pdf_table_align([before], []), [before]);
  assert.deepEqual(apply_pdf_table_align([before], [at("something else", 10)]), [before]);
});
