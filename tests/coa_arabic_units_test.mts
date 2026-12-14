// 아랍어 원문의 숫자·단위 대조 (2026-12-11 — '131.3 غ'를 단위로 읽지 못해 'g → (지우기)'가 떴음)
import { test } from "node:test";
import assert from "node:assert/strict";
import { arabic_as_latin, verify_blocks, type DocBlock } from "../src/features/certificates/coa_document.ts";

const cell = (source: string, target: string) => ({ source, target });
const table = (rows: [string, string][]): DocBlock[] => [{ id: "t", kind: "table", rows: rows.map(([s, t]) => ({ header: false, cells: [cell(s, t)] })) }];

test("아랍어 단위·숫자를 같은 길이의 라틴 표기로", () => {
  assert.equal(arabic_as_latin("131.3 غ"), "131.3 g");
  assert.equal(arabic_as_latin("١٣١٫٣ جم"), "131.3 g ");
  assert.equal(arabic_as_latin("0.2 مغ/كغ"), "0.2 mg/kg");
  assert.equal(arabic_as_latin("25 °م"), "25 °C");
  // 숫자 뒤가 아닌 낱말은 그대로 (غير = '아님')
  assert.equal(arabic_as_latin("غير مكتشف"), "غير مكتشف");
  assert.equal(arabic_as_latin("Net weight 131.3 g"), "Net weight 131.3 g");
});

test("아랍어 원문 단위를 바르게 옮긴 번역에는 고칠 곳이 없다", () => {
  const issues = [...verify_blocks(table([["131.3 غ", "131.3 g"], ["١٣٠ غ كحد أدنى", "130 g minimum"]]), "en").values()].flat();
  assert.deepEqual(issues.filter((issue) => issue.kind !== "pair_check"), []);
});

test("단위를 바꿔 옮기면 여전히 잡는다", () => {
  const issues = [...verify_blocks(table([["131.3 غ", "131.3 mg"]]), "en").values()].flat();
  assert.ok(issues.length > 0);
});
