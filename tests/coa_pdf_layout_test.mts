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

// ───── 한 줄짜리 칸의 정렬 (2026-12-13 담당자 화면 — 오른쪽 끝 서명 줄을 AI가 가운데로 알려 줌) ─────
import { apply_pdf_line_align, lines_of } from "../src/features/certificates/coa_pdf_layout.ts";
const para = (source: string, over: Partial<DocBlock> = {}): DocBlock => ({ id: source, kind: "paragraph", source, target: source, ...over } as DocBlock);
// 쪽 글 폭 100 ~ 500pt: 표 줄이 양끝을 채운다
const body_lines = [{ text: "No. 시험항목 결과 단위 기준 시험방법 판정", x0: 100, x1: 500 }, { text: "위와 같이 시험 결과를 증명합니다.", x0: 100, x1: 260 }];

test("줄 묶기: 같은 줄의 조각은 간격이 멀어도 한 줄로 (서명 줄의 이름·밑줄·'(서명)')", () => {
  const out = lines_of([
    { str: "시험책임자:", x: 340, y: 100, w: 50, h: 10 },
    { str: "(서명)", x: 470, y: 100.5, w: 30, h: 10 },
    { str: "다른 줄", x: 100, y: 80, w: 40, h: 10 },
  ]);
  assert.deepEqual(out, [{ text: "시험책임자: (서명)", x0: 340, x1: 500 }, { text: "다른 줄", x0: 100, x1: 140 }]);
});

test("서명 줄: 원본에서 오른쪽 끝에 붙어 있으면 AI가 가운데라고 해도 오른쪽으로 (밑줄이 글자가 아니어도 같은 줄로 찾는다)", () => {
  const lines = [...body_lines, { text: "시험책임자: (서명)", x0: 340, x1: 500 }];
  const [sign, cert] = apply_pdf_line_align([{ ...para("시험책임자: ________________ (서명)", { align: "center" }), kind: "signature" } as DocBlock, para("위와 같이 시험 결과를 증명합니다.", { align: "center" })], lines);
  assert.equal(sign.align, "right");
  assert.equal(cert.align, undefined, "왼쪽 끝에 붙은 줄은 기본(왼쪽) — 적어 두지 않는다");
});

test("가운데 줄·제목: 양쪽 여백이 같으면 가운데 (제목은 기본이라 적지 않고, 왼쪽에 붙은 제목은 왼쪽으로 적는다)", () => {
  const lines = [...body_lines, { text: "1 / 1", x0: 290, x1: 310 }, { text: "시험성적서", x0: 250, x1: 350 }, { text: "왼쪽 제목", x0: 100, x1: 160 }];
  const out = apply_pdf_line_align([para("1 / 1"), { ...para("시험성적서", { align: "left" }), kind: "title" } as DocBlock, { ...para("왼쪽 제목"), kind: "title" } as DocBlock], lines);
  assert.equal(out[0].align, "center");
  assert.equal(out[1].align, undefined);
  assert.equal(out[2].align, "left");
});

test("정하지 못하는 줄은 AI 정렬 그대로: 못 찾은 줄·여러 번 나와 자리가 다른 줄·폭을 다 채운 줄·들여쓴 줄·탭 양끝 줄·표·글머리표", () => {
  const lines = [...body_lines, { text: "같은 글", x0: 100, x1: 140 }, { text: "같은 글", x0: 460, x1: 500 }, { text: "아주 긴 줄", x0: 100, x1: 480 }, { text: "들여쓴 줄", x0: 180, x1: 260 }, { text: "발행일 2026-12-01", x0: 340, x1: 500 }];
  const blocks = [para("없는 줄", { align: "right" }), para("같은 글", { align: "center" }), para("아주 긴 줄", { align: "center" }), para("들여쓴 줄", { align: "right" }), para("발행일\t2026-12-01", { tab_right: true }), { ...para("같은 글"), kind: "bullet" } as DocBlock];
  assert.deepEqual(apply_pdf_line_align(blocks, lines), blocks);
  assert.deepEqual(apply_pdf_line_align(blocks, []), blocks, "글자가 없는 PDF(스캔)");
  const t = table([["a", "b"]]);
  assert.deepEqual(apply_pdf_line_align([t], lines), [t]);
});
