import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { attach_customs_cases } from "../src/features/regulations/hs_customs_cases.ts";
import type { Comparison } from "../src/features/regulations/hs_comparison.ts";
import { ComparisonResult } from "../src/features/regulations/hs_comparison_panel.tsx";

const base: Comparison = { unavailable: false, rows: ["19019091", "19019099"].map(code => ({
  code, status: "추가 확인 필요", official: "Other", evidence: null, ingredient: null,
  reason: "함량 대조", first_reason: "완제품 유형 대조",
})) };
const cup = { item_name_en: "CUP-TOTTEOK", food_type: "즉석조리식품" };
const today = "2026-12-11";
test("프랑스 컵 떡볶이 결정은 해당 CN에만 붙고 함량 조건·순위를 유지한다", () => {
  const result = attach_customs_cases(base, "fr", "cup", cup, null, today);
  const [first, second] = result.rows;
  assert.deepEqual(first, base.rows[0]);
  assert.deepEqual({ ...second, customs_cases: undefined }, { ...base.rows[1], customs_cases: undefined });
  const html = renderToStaticMarkup(createElement(ComparisonResult, { result }));
  assert.match(html, /유사 제품의 EU 세관 결정 · DEBTI36418\/25-1/);
  assert.match(html, /독일 하노버 세관 결정 원문/);
  assert.match(html, /규격서로 확인/);
  assert.equal(attach_customs_cases(base, "sg", "cup", cup, null, today).rows[1].customs_cases, undefined);
  for (const identity of [{ food_type: cup.food_type }, { ...cup, item_name_en: "Rice flour" }, { ...cup, food_type: "소스" }]) {
    assert.deepEqual(attach_customs_cases(base, "fr", "cup", identity, null, today), base);
  }
  assert.deepEqual(attach_customs_cases(base, "fr", "cup", cup, null, "2028-11-24"), base);
});

test("실제 신고·통관은 같은 제품·도착국·8자리의 확인된 문서만 표시", () => {
  for (const country of ["fr", "sg"] as const) {
    const good = { product_id: "cup", country, code: "19019091", verified: true, kind: "customs_clearance",
      reference: "SAMPLE-1", document_on: "2026-12-01", checked_on: today };
    const rejected = [{ product_id: "other" }, { country: "other" }, { code: "190190" }, { verified: false },
      { kind: "invoice" }, { checked_on: "2026-12-20" }, { document_on: "2026-02-30" }, { reference: "" }];
    const records = [null, good, good, ...rejected.map(fields => ({ ...good, reference: "reject", ...fields }))];
    const result = attach_customs_cases(base, country, "cup", {}, records, today);
    assert.deepEqual(result.rows[0].customs_cases, [{ kind: good.kind, reference: good.reference,
      document_on: good.document_on, checked_on: good.checked_on }]);
    assert.deepEqual(result.rows[1], base.rows[1]);
    assert.match(renderToStaticMarkup(createElement(ComparisonResult, { result })), /이 제품의 과거 수입 통관/);
  }
});
