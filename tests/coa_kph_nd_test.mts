// 베트남어 줄임말 KPH(불검출)를 ND로 옮긴 번역은 '원문과 다름'이 아니다
import assert from "node:assert/strict";
import test from "node:test";
import { verify_pair } from "../src/features/certificates/coa_document.ts";

const messages = (source: string, target: string) => verify_pair(source, target).map((issue) => issue.message);

test("KPH → ND·Not detected·KPH 그대로는 모두 경고 없음", () => {
  assert.deepEqual(messages("Ghi chú: KPH - Không phát hiện (nghĩa là dưới ngưỡng phát hiện của phương pháp thử-LOD)", "Note: ND - Not detected (meaning below the detection limit of the test method-LOD)"), []);
  assert.deepEqual(messages("KPH (LOD: 10)", "ND (LOD: 10)"), []);
  assert.deepEqual(messages("KPH (LOD: 10)", "Not detected (LOD: 10)"), []);
  assert.deepEqual(messages("KPH (LOD: 10)", "KPH (LOD: 10)"), []);
});

test("불검출 기호(ND)는 대조하지 않는다 (2026-12-12 담당자 결정) — 숫자는 전처럼 본다", () => {
  assert.deepEqual(messages("Không phát hiện", "ND"), []);
  assert.deepEqual(messages("KPH", "ND ND"), []);
  assert.deepEqual(messages("Salmonella: KPH", "E. coli: ND"), []);
  assert.equal(messages("KPH (LOD: 10)", "ND (LOD: 1)").length, 1);
  assert.equal(messages("Pb: 0.5 mg/kg", "Pb: ND").length, 2);
});
