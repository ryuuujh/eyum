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

test("KPH가 없는 원문에 생긴 ND, KPH 수보다 많은 ND는 전처럼 경고", () => {
  assert.deepEqual(messages("Không phát hiện", "ND"), ["원문과 다름 — ND → (지우기)"]);
  assert.equal(messages("KPH", "ND ND").length, 1);
  assert.equal(messages("KPH (LOD: 10)", "ND (LOD: 1)").length, 1);
});
