import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { compare_candidates, comparison_facts, type CandidateProposal, type CompareModel } from "../src/features/regulations/hs_comparison.ts";
import { lookup_fr_cn } from "../src/features/regulations/fr_cn_candidates.ts";
import { attach_sg_ko, lookup_sg_hs, SG_HS_FILE } from "../src/features/regulations/sg_hs_lookup.ts";
import type { SharedProduct } from "../src/features/products/share.ts";

const malt = attach_sg_ko([{ code: "19019020", description: "MALT EXTRACT (KGM)", unit: "KGM" }])[0];
const malt_proposal: CandidateProposal = { code: malt.code, status: "match", conditions: [], field: "item_name_en",
  product_quote: "Malt extract", quote: "MALT EXTRACT" };
const optimistic: CompareModel = async () => [malt_proposal];
function product(name: string, confirmed = true) {
  return {
    fields: [
      { scope: "product", field: "name_en", value: name, status: confirmed ? "confirmed" : "needs_check", usable: confirmed },
      { scope: "component", component_id: "p1", field: "ingredients", status: "confirmed", usable: true },
      { scope: "component", component_id: "p1", field: "food_type_kr", value: "맥아 추출물", status: "confirmed", usable: true },
    ],
    components: [{ id: "p1", name: "소스", ingredients: [{ name: "소스", children: [
      { name: "맥아 추출물", name_en: "Malt extract", labeled_pct: 15, children: [] },
    ] }] }, { id: "p2", name: "소스", ingredients: [{ name: "미확인 원료", children: [] }] }],
  } as unknown as SharedProduct;
}

test("SG · 소스의 복합원료는 완제품의 근거가 될 수 없고 모델 입력에서도 빠진다", async () => {
  const facts = comparison_facts(product("Rice cakes"));
  assert.deepEqual(facts.identity, { item_name_en: "Rice cakes" });
  assert.ok(!facts.ingredients.includes("미확인 원료"));
  const result = await compare_candidates(facts, [malt], async (identity, rows) => {
    assert.deepEqual(identity, { item_name_en: "Rice cakes" });
    assert.deepEqual(Object.keys(rows[0]).filter(key => rows[0][key] !== undefined).sort(), ["code", "description"]);
    return [malt_proposal]; // 틀린 모델 추천도 거부한다.
  });
  assert.equal(result.rows[0].status, "추가 확인 필요");
  assert.ok(result.rows[0].ingredient);
  assert.equal(result.rows[0].evidence, null);
  const flavoured = await compare_candidates(comparison_facts(product("Malt extract rice cakes")), [malt], optimistic);
  assert.equal(flavoured.rows[0].status, "추가 확인 필요");
  const conflicting = product("Malt extract");
  conflicting.fields.push({ ...conflicting.fields[0], field: "food_type_kr", value: "떡류" });
  assert.equal((await compare_candidates(comparison_facts(conflicting), [malt], optimistic)).rows[0].status, "추가 확인 필요");
});

test("SG · 같은 원료가 있어도 완제품 자체가 확인된 맥아 추출물이면 근거를 붙인다", async () => {
  const result = await compare_candidates(comparison_facts(product("Malt extract")), [malt], optimistic);
  assert.equal(result.rows[0].status, "우선 검토");
  assert.equal(result.rows[0].evidence, "완제품 영문명 · Malt extract");
  assert.equal(result.rows[0].official, malt.description);
});

test("미확인·배합비·구성품 식품유형만 있는 경우 AI 호출 없이 전체 후보를 보류", async () => {
  for (const sample of [product("Malt extract", false), product("Malt extract 15%")]) {
    let calls = 0;
    const result = await compare_candidates(comparison_facts(sample), [malt], async () => { calls++; return []; });
    assert.equal(calls, 0);
    assert.equal(result.rows[0].status, "추가 확인 필요");
    assert.equal(result.unavailable, false);
  }
});

test("FR · 실제 CN 190190 다섯 후보 순서와 Other 두 행의 서로 다른 세부 설명 유지, 원료 이름·함량 추정으로 승격 금지", async () => {
  const catalog = JSON.parse(readFileSync(new URL("../src/features/regulations/data/fr_cn_2026_en.json", import.meta.url), "utf8"));
  const rows = await lookup_fr_cn("190190", async heading => catalog[heading]);
  assert.equal(rows.length, 5);
  const result = await compare_candidates(comparison_facts(product("Malt extract")), rows, async (_, batch) =>
    batch.map(r => ({ ...malt_proposal, code: r.code, quote: r.detail! })));
  assert.deepEqual(result.rows.map(r => r.code), rows.map(r => r.code));
  assert.ok(result.rows.every(r => r.status === "추가 확인 필요"));
  const others = rows.filter(r => r.description.trim() === "Other");
  assert.equal(others.length, 2);
  assert.notEqual(others[0].detail, others[1].detail);
  for (const row of others) assert.equal(result.rows.find(r => r.code === row.code)?.official, row.detail);
});

test("FR · 다른 HS에서도 완제품 품명과 구분 조건이 일치하면 우선 검토", async () => {
  const row = { code: "04061050", description: "Example cheese", detail: "Example cheese" };
  const result = await compare_candidates(comparison_facts(product("Example cheese")), [row], async () =>
    [{ ...malt_proposal, code: row.code, product_quote: "Example cheese", quote: row.detail }]);
  assert.equal(result.rows[0].status, "우선 검토");
});

const fr_catalog = JSON.parse(readFileSync(new URL("../src/features/regulations/data/fr_cn_2026_en.json", import.meta.url), "utf8"));
const fr_rows = () => lookup_fr_cn("190190", async heading => fr_catalog[heading]);
function meal_product(name = "Cup meal", type_confirmed = true) {
  const sample = product(name);
  sample.fields.push({ ...sample.fields[0], field: "food_type_kr", value: "즉석조리식품",
    status: type_confirmed ? "confirmed" : "needs_check", usable: type_confirmed });
  return sample;
}

const sg_preparation = { code: "19019099", unit: "KGM", description:
  "OTHER FOOD PREPARATIONS OF FLOUR GROATS MEAL STARCH OR MALT EXTRACT NOT CONTAINING COCOA OR CONTAINING LESS THAN 40% COCOA BY WEIGHT ON A TOTALLY DEFATTED BASIS NOT SUITABLE FOR INFANTS OR YOUNG CHILDREN (KGM)" };

test("양국 공식 목록과 AI 비교에서 같은 원문에 같은 짧은 품명을 사용하고 원문 변경 시에는 제외한다", async () => {
  const facts = comparison_facts(meal_product());
  const sg = attach_sg_ko([sg_preparation]);
  const fr = await fr_rows();
  for (const [country, rows] of [["sg", sg], ["fr", fr]] as const) {
    const compared = await compare_candidates(facts, rows, null, country);
    const names = rows.filter(row => row.short_name);
    assert.equal(names.length, country === "sg" ? 1 : 2);
    for (const row of names) assert.equal(row.short_name, compared.rows.find(r => r.code === row.code)?.short_name);
  }
  assert.equal(attach_sg_ko([{ ...sg[0], description: "Revised" }])[0].short_name, undefined);
  const revised = await lookup_fr_cn("190190", async heading => fr_catalog[heading].map((row: { detail: string }) => ({ ...row, detail: "Revised" })));
  assert.ok(revised.every(row => !row.short_name));
});

test("SG · 완제품 유형으로 기타 조제 식료품부터 대조하되 코코아·용도는 미확인으로 유지한다", async () => {
  const facts = comparison_facts(meal_product());
  assert.ok(facts.ingredients.includes("Malt extract"));
  for (const model of [optimistic, null]) {
    const result = await compare_candidates(facts, [malt, sg_preparation], model, "sg");
    const [first, ingredient] = result.rows;
    assert.deepEqual(result.rows.map(row => row.code), ["19019099", "19019020"]);
    assert.ok(result.rows.every(row => row.status === "추가 확인 필요"));
    assert.match(first.first_reason!, /즉석조리식품.*조제 식료품/);
    assert.match(first.composition_check!, /코코아.*완전 탈지.*40% 미만/);
    assert.match(first.composition_check!, /영유아/);
    assert.ok(ingredient.ingredient);
    assert.equal(ingredient.first_reason, undefined);
  }
});

test("SG · 원료만 확인되거나 완제품 정보가 충돌하거나 공식 원문이 개정되면 먼저 대조하지 않는다", async () => {
  for (const sample of [meal_product("Cup meal", false), meal_product("Malt extract"), meal_product("Medical food"), meal_product("Infant cereal")]) {
    const result = await compare_candidates(comparison_facts(sample), [malt, sg_preparation], optimistic, "sg");
    assert.deepEqual(result.rows.map(row => row.code), ["19019020", "19019099"]);
    assert.ok(result.rows.every(row => !row.first_reason && row.status === "추가 확인 필요"));
  }
  const changed = { ...sg_preparation, description: sg_preparation.description.replace("40%", "30%") };
  const result = await compare_candidates(comparison_facts(meal_product()), [malt, changed], optimistic, "sg");
  assert.ok(result.rows.every(row => !row.first_reason && !row.composition_check));
});

test("SG · 실제 190190 후보 10개 중 99만 먼저 나오고 나머지 9개는 공식 순서를 지킨다",
  { skip: !existsSync(SG_HS_FILE) && "로컬 공식 자료 없음" }, async () => {
    const catalog = await lookup_sg_hs("190190");
    assert.equal(catalog.status, "ok");
    if (catalog.status !== "ok") return;
    const facts = comparison_facts(meal_product());
    const ingredients = ["MALT EXTRACT", "SOYA", "MILK", "COCOA"];
    const result = await compare_candidates({ ...facts, ingredients }, catalog.candidates, optimistic, "sg");
    assert.equal(result.rows.length, 10);
    assert.deepEqual(result.rows.map(row => row.code), ["19019099", ...catalog.candidates.filter(row => row.code !== "19019099").map(row => row.code)]);
    assert.deepEqual(result.rows.filter(row => row.first_reason).map(row => row.code), ["19019099"]);
    assert.ok(result.rows.every(row => row.status === "추가 확인 필요"));
  });

test("프랑스 즉석조리식품은 91·99부터 대조하되 함량 미확정 5개를 모두 보류하고 각 행의 확인 근거를 표시", async () => {
  const rows = await fr_rows();
  const facts = comparison_facts(meal_product());
  assert.ok(facts.ingredients.includes("Malt extract"));
  const wrong: CompareModel = async () => [{ ...malt_proposal, code: "19019011", quote: "Malt extract" }];
  const result = await compare_candidates(facts, rows, wrong, "fr");
  assert.deepEqual(result.rows.map(r => r.code), ["19019091", "19019099", "19019011", "19019019", "19019095"]);
  assert.ok(result.rows.every(r => r.status === "추가 확인 필요"));
  const [specific, other, extract, other_extract, powder] = result.rows;
  for (const row of [specific, other]) assert.match(row.first_reason!, /확인된 완제품 식품유형은 ‘즉석조리식품’/);
  for (const word of ["유지방", "자당", "이소글루코스", "포도당", "전분", "코코아"]) assert.ok(specific.composition_check!.includes(word));
  assert.match(other.composition_check!, /40%.*5%.*1901\.90\.91·95/s);
  assert.match(extract.composition_check!, /건조 추출물.*90% 이상/);
  assert.match(other_extract.composition_check!, /건조 추출물.*90% 미만/);
  assert.match(powder.composition_check!, /분말 혼합물.*30% 이하/);
  for (const row of [extract, other_extract, powder]) assert.equal(row.first_reason, undefined);
  assert.ok(extract.ingredient);
});

test("상표·구성품·원료만 일치하거나 완제품 정보가 충돌하면 먼저 대조를 붙이지 않는다", async () => {
  const rows = await fr_rows();
  for (const sample of [meal_product("CUP-TOTTEOK", false), meal_product("Malt extract"), meal_product("Infant food")]) {
    const result = await compare_candidates(comparison_facts(sample), rows, optimistic, "fr");
    assert.deepEqual(result.rows.map(r => r.code), rows.map(r => r.code));
    assert.ok(result.rows.every(r => !r.first_reason && r.status === "추가 확인 필요"));
  }
});

test("원문이 바뀐 행과 싱가포르에는 프랑스 안내를 붙이지 않고, AI 장애에도 검토된 원문 조건만 표시", async () => {
  const rows = await fr_rows();
  const facts = comparison_facts(meal_product());
  const changed = rows.map(r => r.code === "19019091" ? { ...r, detail: r.detail + " (revised)" } : r);
  const fr = await compare_candidates(facts, changed, null, "fr");
  assert.equal(fr.unavailable, true);
  assert.deepEqual(fr.rows.filter(r => r.first_reason).map(r => r.code), ["19019099"]);
  assert.equal(fr.rows.find(r => r.code === "19019091")?.composition_check, undefined);
  const sg = await compare_candidates(facts, rows, optimistic, "sg");
  assert.deepEqual(sg.rows.map(r => r.code), rows.map(r => r.code));
  assert.ok(sg.rows.every(r => !r.composition_check && !r.first_reason));
});

test("품목표 밖 코드·누락·중복·허위 인용·없는 필드·모델 장애는 우선 검토가 되지 않는다", async () => {
  const facts = comparison_facts(product("Malt extract"));
  for (const proposals of [[], [{ ...malt_proposal, code: "00000000" }], [malt_proposal, malt_proposal],
    [{ ...malt_proposal, field: "food_type" }], [{ ...malt_proposal, quote: "not from this official row" }]] as CandidateProposal[][]) {
    const result = await compare_candidates(facts, [malt], async () => proposals);
    assert.deepEqual(result.rows.map(r => [r.code, r.status]), [[malt.code, "추가 확인 필요"]]);
  }
  for (const model of [null, async () => { throw new Error("timeout"); }]) {
    const result = await compare_candidates(facts, [malt], model);
    assert.equal(result.unavailable, true);
    assert.equal(result.rows[0].status, "추가 확인 필요");
  }
});
