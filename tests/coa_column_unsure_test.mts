// PDF 원본에서 한 행만 칸 수가 달라 값이 다른 열로 밀린 것 (coa_document.ts check_columns → column_unsure, 2026-12-15)
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_column_unsure_test.mts
// 사례는 가상 성적서 문구다 (기업 원본 아님).
import assert from "node:assert/strict";
import test from "node:test";
import { check_against_source, file_column_key, type DocBlock } from "../src/features/certificates/coa_document.ts";

const source = [
  "CERTIFICATE OF ANALYSIS",
  "Test item\tMethod\tResult\tLimit\tJudgement",
  "Moisture\tAOAC 925.10\t8.42 %\t≤ 10.0 %\tPass",
  "Lead (Pb)\tICP-MS\t0.031 mg/kg\t≤ 0.2 mg/kg\tPass",
  "Cadmium (Cd)\tICP-MS\tND (<0.005)\t≤ 0.1 mg/kg\tPass",
  "Aflatoxin B1\tHPLC-FLD\t0.42 µg/kg\t≤ 2.0 µg/kg\tPass",
].join("\n");

const row = (cells: string[], header = false) => ({ header, cells: cells.map((text) => ({ source: text, target: text })) });
const table = (rows: string[][]): DocBlock[] => [
  { id: "b1", kind: "title", source: "CERTIFICATE OF ANALYSIS", target: "CERTIFICAT D'ANALYSE" },
  { id: "b2", kind: "table", rows: [row(["Test item", "Method", "Result", "Limit", "Judgement"], true), ...rows.map((cells) => row(cells))] },
];
const good = [
  ["Moisture", "AOAC 925.10", "8.42 %", "≤ 10.0 %", "Pass"],
  ["Lead (Pb)", "ICP-MS", "0.031 mg/kg", "≤ 0.2 mg/kg", "Pass"],
  ["Cadmium (Cd)", "ICP-MS", "ND (<0.005)", "≤ 0.1 mg/kg", "Pass"],
  ["Aflatoxin B1", "HPLC-FLD", "0.42 µg/kg", "≤ 2.0 µg/kg", "Pass"],
];

test("칸 수가 맞는 표는 아무 표시 없음", () => {
  const check = check_against_source(source, table(good));
  assert.deepEqual(check.column_unsure, []);
  assert.equal(check.count, 0);
});

test("한 행에 빈 칸이 하나 더 생겨 결과가 기준 열로 밀리면 주황 직접 확인 (빨강 수에는 안 셈)", () => {
  const rows = good.map((cells) => [...cells]);
  rows[1] = ["Lead (Pb)", "ICP-MS", "", "0.031 mg/kg", "≤ 0.2 mg/kg", "Pass"];
  const check = check_against_source(source, table(rows));
  assert.equal(check.column_unsure.length, 1);
  assert.equal(check.column_unsure[0].at, "b2:2:2");
  assert.equal(check.column_unsure[0].target, "0.031 mg/kg: 'Result' 칸 → 'Limit' 칸 (번역 칸이 1개 많음)");
  assert.deepEqual(check.column_mismatch, []);
  assert.equal(check.count, 0);
});

test("Word·엑셀 원본(칸 구분이 확실)은 전처럼 빨강 '다른 칸에 들어간 값'", () => {
  const rows = good.map((cells) => [...cells]);
  rows[1] = ["Lead (Pb)", "ICP-MS", "", "0.031 mg/kg", "≤ 0.2 mg/kg", "Pass"];
  const check = check_against_source(source, table(rows), false, true);
  assert.equal(check.column_mismatch.length, 1);
  assert.deepEqual(check.column_unsure, []);
});

test("표 전체가 원문과 칸 수가 다르면(PDF 칸 구분이 어긋남) 알리지 않음", () => {
  const rows = good.map((cells) => [cells[0], "", ...cells.slice(1)]);
  const check = check_against_source(source, table(rows));
  assert.deepEqual(check.column_unsure, []);
});

test("칸이 끝에 하나 더 붙었을 뿐 값 자리가 같으면 알리지 않음", () => {
  const rows = good.map((cells) => [...cells]);
  rows[0] = [...rows[0], ""];
  const check = check_against_source(source, table(rows));
  assert.deepEqual(check.column_unsure, []);
});

test("[이 경고 무시]한 칸은 다시 뜨지 않음", () => {
  const blocks = table(good.map((cells) => [...cells]));
  const t = blocks[1] as Extract<DocBlock, { kind: "table" }>;
  t.rows[2] = row(["Lead (Pb)", "ICP-MS", "", "0.031 mg/kg", "≤ 0.2 mg/kg", "Pass"]);
  t.rows[2].cells[2] = { ...t.rows[2].cells[2], ignored: [file_column_key] };
  const check = check_against_source(source, blocks);
  assert.deepEqual(check.column_unsure, []);
});
