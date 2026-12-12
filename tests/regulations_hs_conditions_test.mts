import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lookup_fr_cn } from "../src/features/regulations/fr_cn_candidates.ts";
import { compare_candidates, type CandidateProposal, type OfficialCandidate } from "../src/features/regulations/hs_comparison.ts";
import { ComparisonResult } from "../src/features/regulations/hs_comparison_panel.tsx";

const catalog = JSON.parse(readFileSync(new URL("../src/features/regulations/data/fr_cn_2026_en.json", import.meta.url), "utf8"));
const fr = (hs6: string) => lookup_fr_cn(hs6, async heading => catalog[heading]);
const tea = { code: "09021010", description: "GREEN TEA LEAVES NOT FERMENTED IN PACKINGS CONTENT NOT MORE THAN 3KG (KGM)" };
const excluded = { code: "09021090", description: "GREEN TEA EXCL LEAVES NOT FERMENTED IN PACKINGS CONTENT NOT MORE THAN 3KG (KGM)" };
const facts = { identity: { item_name_en: "Organic Green tea leaves" }, ingredients: [] };
const proposal: CandidateProposal = {
  code: tea.code, status: "review", field: "item_name_en", quote: "GREEN TEA LEAVES", product_quote: "Green tea leaves",
  conditions: [
    { kind: "processing", quote: "NOT FERMENTED", check_ko: "발효하지 않은 제품인지" },
    { kind: "packing", quote: "IN PACKINGS CONTENT NOT MORE THAN 3KG", check_ko: "포장당 내용량이 3kg 이하인지" },
  ],
};

test("SG · 090210의 완제품 근거와 발효·포장 조건을 한 행에 표시하고 미확인 조건은 충족으로 보지 않는다", async () => {
  const result = await compare_candidates(facts, [excluded, tea], async () => [proposal, {
    ...proposal, code: excluded.code, status: "check", field: "none", product_quote: "", quote: "",
    conditions: [{ kind: "exclusion", quote: "EXCL LEAVES", check_ko: "잎이 제외되는지" }],
  }], "sg");
  const [first, other] = result.rows;
  assert.deepEqual(result.rows.map(row => row.code), [tea.code, excluded.code]);
  assert.match(first.first_reason!, /완제품 영문명.*Organic Green tea leaves.*GREEN TEA LEAVES/);
  assert.deepEqual(first.conditions, proposal.conditions);
  assert.ok(result.rows.every(row => row.status === "추가 확인 필요"));
  assert.equal(other.first_reason, undefined);
  const html = renderToStaticMarkup(createElement(ComparisonResult, { result,
    selection: { notes: [{ code: tea.code }], change() {} } }));
  const [visible, hidden] = html.split('<details class="hs_remaining"');
  assert.match(visible, /0902\.10\.10 검토 후보로 선택.*checked/);
  assert.match(visible, /발효하지 않은 제품인지.*NOT FERMENTED.*포장당 내용량이 3kg 이하인지.*NOT MORE THAN 3KG/);
  assert.doesNotMatch(visible, /EXCL LEAVES/);
  assert.match(hidden, /잎이 제외되는지.*EXCL LEAVES/);
});

test("FR · 040610의 지방 함량과 제외 문구를 구분하고 Other 세부 설명에 제외된 치즈를 추천하지 않는다", async () => {
  const rows = await fr("040610");
  const result = await compare_candidates({ identity: { item_name_en: "Fresh mozzarella" }, ingredients: [] }, rows,
    async () => rows.map(row => ({
      ...proposal, code: row.code, product_quote: "Fresh mozzarella", quote: row.code === "04061030" ? "Fresh Mozzarella" : "Mozzarella",
      conditions: row.code === "04061080"
        ? [{ kind: "composition", quote: "> 40%", check_ko: "지방이 40% 초과인지" }]
        : [{ kind: "composition", quote: "of a fat content, by weight, of <= 40%", check_ko: "지방이 중량 기준 <= 40%인지" }],
    })), "fr");
  assert.deepEqual(result.rows.filter(row => row.first_reason).map(row => row.code), ["04061030"]);
  assert.deepEqual(result.rows.map(row => row.conditions?.[0].check_ko),
    ["지방이 중량 기준 40% 이하인지", "지방이 중량 기준 40% 이하인지", "지방이 40% 초과인지"]);
  assert.ok(result.rows.every(row => row.status === "추가 확인 필요"));
  const html = renderToStaticMarkup(createElement(ComparisonResult, { result }));
  assert.match(html, /공식 세부 설명.*&lt;= 40%/);
  assert.match(html, /Other.*excl\. Mozzarella/);
});

test("FR · 한국어 완제품 유형만 확인된 190230도 가공 방식과 제외 조건을 함께 비교한다", async () => {
  const rows = await fr("190230");
  const result = await compare_candidates({ identity: { food_type: "건조 파스타" }, ingredients: [] }, rows,
    async () => [
      { ...proposal, code: "19023010", field: "food_type", product_quote: "건조 파스타", quote: "Dried, prepared pasta",
        conditions: [{ kind: "processing", quote: "Dried", check_ko: "건조 제품인지" },
          { kind: "exclusion", quote: "excl. stuffed", check_ko: "속을 채운 제품은 제외되는지" }] },
      { ...proposal, code: "19023090", field: "food_type", product_quote: "건조 파스타", quote: "dried pasta",
        conditions: [{ kind: "exclusion", quote: "excl. stuffed or dried pasta", check_ko: "속을 채웠거나 건조한 제품은 제외되는지" }] },
    ], "fr");
  assert.deepEqual(result.rows.filter(row => row.first_reason).map(row => row.code), ["19023010"]);
  assert.match(result.rows[0].first_reason!, /식품유형.*건조 파스타.*Dried, prepared pasta/);
  assert.equal(result.rows[0].conditions?.length, 2);
});

test("다른 행의 인용·잘라낸 부정어·없는 제품 필드·중복 코드는 선택 근거로 쓰지 않는다", async () => {
  for (const wrong of [
    { ...proposal, quote: "BLACK TEA" }, { ...proposal, product_quote: "Black tea" },
    { ...proposal, conditions: [{ ...proposal.conditions[0], quote: "FERMENTED" }] },
    { ...proposal, conditions: [{ ...proposal.conditions[1], quote: "MORE THAN 3KG" }] },
    { ...proposal, conditions: [{ ...proposal.conditions[1], quote: "EXCL LEAVES" }] },
    { ...proposal, conditions: [] },
  ]) {
    const result = await compare_candidates(facts, [tea], async () => [wrong], "sg");
    assert.equal(result.rows[0].first_reason, undefined);
    assert.equal(result.rows[0].status, "추가 확인 필요");
    assert.doesNotMatch(JSON.stringify(result), /BLACK TEA|Black tea|EXCL LEAVES/);
  }
  const duplicate = await compare_candidates(facts, [tea], async () => [proposal, proposal], "sg");
  assert.ok(duplicate.unavailable);
  assert.equal(duplicate.rows[0].first_reason, undefined);
});

test("AI가 수치·단위·방향·부정어를 틀리면 해당 한국어 문구를 버리고 정확한 원문을 남긴다", async () => {
  for (const check_ko of ["내용량이 30kg 이하인지", "내용량이 3g 이하인지", "내용량이 3kg 초과인지"]) {
    const result = await compare_candidates(facts, [tea], async () => [{ ...proposal, conditions: [
      { ...proposal.conditions[0], check_ko: "발효 제품인지" }, { ...proposal.conditions[1], check_ko },
    ] }], "sg");
    const conditions = result.rows[0].conditions!;
    assert.deepEqual(conditions.map(c => c.quote), proposal.conditions.map(c => c.quote));
    assert.deepEqual(conditions.map(c => c.check_ko), ["가공 방식과 형태", "포장 방식과 단위"]);
  }
});

test("포장 조건을 빠뜨리면 원문 전체를 보이고, 끝 단어만 같은 다른 종류의 소스도 보류한다", async () => {
  const incomplete = await compare_candidates(facts, [tea], async () => [
    { ...proposal, conditions: proposal.conditions.slice(0, 1) },
  ], "sg");
  assert.equal(incomplete.rows[0].first_reason, undefined);
  assert.equal(incomplete.rows[0].conditions?.at(-1)?.quote, tea.description);
  const sauces = [{ code: "21039011", description: "CHILLI SAUCE (KGM)", unit: "KGM" },
    { code: "21039012", description: "FISH SAUCE (KGM)", unit: "KGM" }];
  const result = await compare_candidates({ identity: { item_name_en: "Fish sauce" }, ingredients: [] }, sauces,
    async () => sauces.map(row => ({ ...proposal, product_quote: "Fish sauce", conditions: [],
      code: row.code, quote: row.description.split(" (")[0] })), "sg");
  assert.deepEqual(result.rows.filter(row => row.first_reason).map(row => row.code), ["21039012"]);
});

test("다른 완제품의 수식어·원료만 맞은 AI review 제안은 양국 모두 펼치지 않는다", async () => {
  for (const country of ["sg", "fr"] as const) {
    for (const ingredients of [[], ["Green tea leaves"]]) {
      const result = await compare_candidates({ identity: { item_name_en: "Green tea leaves biscuits" }, ingredients },
        [tea], async () => [proposal], country);
      assert.equal(result.rows[0].first_reason, undefined);
      assert.equal(result.rows[0].evidence, null);
    }
    const mismatch = await compare_candidates({ identity: { food_type: "과자" }, ingredients: ["Green tea leaves"] },
      [tea], async () => [{ ...proposal, product_quote: "과자", field: "food_type" }], country);
    assert.equal(mismatch.rows[0].first_reason, undefined);
  }
});

test("긴 품목표도 전 행을 한 번씩 비교하고, 일부 요청이 실패해도 순서와 다른 묶음의 근거를 보존한다", async () => {
  const rows: OfficialCandidate[] = Array.from({ length: 68 }, (_, index) => ({
    ...tea, code: String(90000000 + index), ko: "모델 전송 금지", unit: "KGM",
  }));
  const seen: string[] = [];
  const result = await compare_candidates(facts, rows, async (_, batch) => {
    seen.push(...batch.map(row => row.code));
    assert.ok(!JSON.stringify(batch).includes("모델 전송 금지"));
    if (batch.some(row => row.code === rows[15].code)) throw new Error("test timeout");
    return batch.map(row => ({ ...proposal, code: row.code, status: row.code === rows[67].code ? "review" : "check" }));
  }, "sg");
  assert.deepEqual(seen.sort(), rows.map(row => row.code));
  assert.equal(result.unavailable, true);
  assert.deepEqual(result.rows.map(row => row.code), [rows[67].code, ...rows.slice(0, -1).map(row => row.code)]);
  assert.ok(result.rows[0].first_reason);
  assert.ok(result.rows[1].conditions);
  assert.equal(result.rows.find(row => row.code === rows[15].code)?.conditions, undefined);
});
