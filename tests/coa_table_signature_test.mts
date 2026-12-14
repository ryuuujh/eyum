// 표 안 서명 칸 되돌리기 (coa_document.ts restore_table_cells)
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_table_signature_test.mts
// 사례는 가상 성적서 문구다 (기업 원본 아님).
import assert from "node:assert/strict";
import test from "node:test";
import { align_tables_to_source, restore_table_cells, type DocBlock } from "../src/features/certificates/coa_document.ts";

const source = [
  "03 AUTHORIZATION",
  "Prepared by\t________________\tReviewed by\t________________",
  "Approved by\t________________\tSignature / date\t________________",
  "Important: All product details are fictional examples.",
].join("\n");

const cell = (s: string, t: string) => ({ source: s, target: t });

/** AI가 'Signature / date ___'를 표 밖 서명 줄로 빼고 표 칸을 비워 둔 응답 */
const ai_blocks = (): DocBlock[] => [
  { id: "b1", kind: "heading", source: "03 AUTHORIZATION", target: "03 AUTORISATION" },
  {
    id: "b2",
    kind: "table",
    rows: [
      { header: false, cells: [cell("Prepared by", "Préparé par"), cell("________________", "________________"), cell("Reviewed by", "Vérifié par"), cell("________________", "________________")] },
      { header: false, cells: [cell("Approved by", "Approuvé par"), cell("________________", "________________"), cell("", ""), cell("", "")] },
    ],
  },
  { id: "b3", kind: "signature", source: "Signature / date ______________", target: "Signature / date ______________" },
  { id: "b4", kind: "paragraph", source: "Important: All product details are fictional examples.", target: "Important : tous les détails sont fictifs." },
];

test("표 밖으로 빠진 서명 칸을 원문 줄대로 표 안에 되돌린다", () => {
  const blocks = align_tables_to_source(restore_table_cells(ai_blocks(), source), source);
  assert.deepEqual(blocks.map((block) => block.id), ["b1", "b2", "b4"]);
  const table = blocks[1];
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  assert.deepEqual(table.rows[1].cells.map((item) => item.source), ["Approved by", "________________", "Signature / date", "________________"]);
  assert.equal(table.rows[1].cells[2].target, "Signature / date");
  assert.equal(table.rows[1].cells[3].target, "________________");
  assert.equal(table.rows[0].cells.length, table.rows[1].cells.length);
});

test("칸이 다 맞는 표와 원문에 없는 서명 줄은 건드리지 않는다", () => {
  const ok = ai_blocks();
  const table = ok[1];
  if (table.kind !== "table") throw new Error("표 아님");
  table.rows[1].cells = [cell("Approved by", "Approuvé par"), cell("________________", "________________"), cell("Signature / date", "Signature / date"), cell("________________", "________________")];
  const without_stray = ok.filter((block) => block.id !== "b3");
  assert.deepEqual(restore_table_cells(without_stray, source), without_stray);
  // 원문에서 표 밖에 있던 서명 줄은 그대로
  const outside = "Approved by\t________________\nSignature & Seal: ________";
  const blocks: DocBlock[] = [
    { id: "t", kind: "table", rows: [{ header: false, cells: [cell("Approved by", "Approuvé par"), cell("________________", "________________")] }] },
    { id: "s", kind: "signature", source: "Signature & Seal: ________", target: "Signature et sceau : ________" },
  ];
  assert.deepEqual(restore_table_cells(blocks, outside), blocks);
  // 원문 글자가 없으면(AI가 파일을 직접 읽음) 그대로
  assert.deepEqual(restore_table_cells(ai_blocks(), null), ai_blocks());
});
