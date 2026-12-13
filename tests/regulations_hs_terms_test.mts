import assert from "node:assert/strict";
import test from "node:test";
import { compare_candidates, type CandidateProposal, type OfficialCandidate } from "../src/features/regulations/hs_comparison.ts";

const tomato = { code: "20021090", description: "Other",
  detail: "Unpeeled tomatoes, whole or in pieces, prepared or preserved otherwise than by vinegar or acetic acid" };
const peeled = { code: "20021011", description: "Peeled tomatoes, whole or in pieces" };
const example = { type: "토마토 가공품", name: "Oven dried unpeeled tomato wedges with garlic", product: "unpeeled tomato wedges",
  quote: "Unpeeled tomatoes", row: tomato as OfficialCandidate };
type Sample = typeof example;

function propose(sample: Sample): CandidateProposal {
  const text = sample.row.detail || sample.row.description;
  return { code: sample.row.code, field: "item_name_en", status: "review", product_quote: sample.product,
    quote: sample.quote, conditions: [{ kind: "identity", quote: text,
      check_ko: text.includes("excl.") ? "제외 조건을 확인했는지" : "완제품 형태가 일치하는지" }] };
}

const skip = (code: string): CandidateProposal => ({ code, status: "check", field: "none", quote: "", product_quote: "", conditions: [] });
const pair = (sample: Sample) => [sample.row.code === tomato.code ? peeled :
  { code: sample.row.code.slice(0, 6) + "01", description: "Different preparation" }, sample.row];

async function compare(sample: Sample, country: "sg" | "fr", changes: Partial<CandidateProposal> = {}, ingredients: string[] = []) {
  const rows = pair(sample);
  const facts = { identity: { food_type: sample.type, item_name_en: sample.name }, ingredients };
  const result = await compare_candidates(facts, rows, async () =>
    [skip(rows[0].code), { ...propose(sample), ...changes }], country);
  return result.rows;
}

const noodles = { type: "조리면", name: "Cooked wheat noodles with vegetables", product: "Cooked wheat noodles with vegetables",
  quote: "Pasta, cooked or otherwise prepared", row: { code: "19023090", description: "Pasta, cooked or otherwise prepared (excl. stuffed or dried pasta)" } };
const gratin = { type: "감자 그라탱", name: "Frozen potato gratin", product: "Frozen potato gratin",
  quote: "Potatoes, prepared or preserved", row: { code: "20041099", description: "Potatoes, prepared or preserved, frozen (excl. cooked only)" } };
const citrus = { type: "과일 펄프", name: "Sweetened orange pulp", product: "orange pulp",
  quote: "Citrus fruits", row: { code: "20083079", description: "Citrus fruits, prepared or preserved, containing added sugar" } };
const infusion = { type: "마테차", name: "Mate leaf infusion", product: "Mate leaf infusion", quote: "Preparations with a basis of tea or maté",
  row: { code: "21012098", description: "Preparations with a basis of tea or maté" } };

test("FR · 식품유형과 완제품 영문명이 함께 뒷받침하는 표현은 순서만 앞당기고 인용·조건을 보존한다", async () => {
  for (const sample of [noodles, example, gratin, citrus, infusion]) {
    const rows = await compare(sample, "fr");
    assert.equal(rows[0].code, sample.row.code, sample.name);
    assert.equal(rows[1].first_reason, undefined);
    assert.equal(rows[0].status, "추가 확인 필요");
    assert.equal(rows[0].evidence, null);
    for (const text of [sample.type, sample.product, sample.quote]) assert.ok(rows[0].first_reason?.includes(text), text);
    assert.deepEqual(rows[0].conditions, propose(sample).conditions);
  }
});

test("SG · 200830의 영문 대문자와 가당 조건을 대조하고 감미료를 제외한 후보에는 잘못된 제안을 거부한다", async () => {
  const tail = "CONTAINING ADDED SUGAR OR OTHER SWEETENING MATTER OR SPIRIT PREPARED OR PRESERVED NOT ELSEWHERE SPECIFIED (KGM)";
  const plain = { code: "20083090", description: "CITRUS FRUIT NOT " + tail };
  const sweet = { code: "20083010", description: "CITRUS FRUIT " + tail };
  const sg = { ...citrus, quote: "CITRUS FRUIT" };
  const facts = { identity: { food_type: sg.type, item_name_en: sg.name }, ingredients: [] };
  for (const [target, other] of [[sweet, plain], [plain, sweet]]) {
    const result = await compare_candidates(facts, [other, target], async () =>
      [skip(other.code), propose({ ...sg, row: target })], "sg");
    assert.equal(result.rows.filter(r => r.first_reason).length, target === sweet ? 1 : 0);
    if (target === sweet) assert.ok(result.rows[0].first_reason?.includes(sg.quote));
    assert.ok(result.rows.every(r => r.status === "추가 확인 필요"));
  }
});

test("양국 · 원료, 향미, 제외 문구, 다른 완제품, 식품유형 누락·불일치로는 대조 순서를 올리지 않는다", async () => {
  for (const country of ["sg", "fr"] as const) {
    for (const sample of [
      { ...example, type: "" }, { ...example, type: "소스" }, { ...example, type: "기타가공품" },
      { ...example, name: "Soup with unpeeled tomato wedges" },
      { ...example, name: "unpeeled tomato wedges sauce" },
      { ...example, name: "unpeeled tomato wedges flavoured crisps" },
      { ...example, name: "unpeeled tomato wedges and rice cakes" },
      { ...example, name: "unpeeled tomato wedges seasoning powder" },
      { ...example, row: { ...tomato, detail: "Food preparations (excl. Unpeeled tomatoes)" } },
      { ...example, row: { ...tomato, detail: "Unpeeled tomatoes sauce" } },
      { ...example, product: "tomato" },
      { ...example, name: "Peeled tomato slices", product: "Peeled tomato slices" },
      { ...gratin, name: "Frozen potato gratin sauce" },
      { ...gratin, name: "Frozen sweet potato gratin", product: "potato gratin" },
      { ...gratin, name: "Potato gratin", product: "Potato gratin" },
      { ...noodles, name: "Dried noodles", product: "Dried noodles", type: "건면" },
      { ...noodles, type: "생면" },
      { ...noodles, name: "Noodle soup with cooked noodles", product: "cooked noodles" },
      { ...citrus, name: "Apple pulp", product: "Apple pulp" },
      { ...infusion, name: "Mate leaf infusion extract" },
    ]) {
      const rows = await compare(sample, country);
      assert.ok(rows.every(r => !r.first_reason && r.status === "추가 확인 필요"), sample.name);
    }
    for (const changes of [{ status: "check" }, { quote: "Tomato pieces" }, { product_quote: "Diced tomatoes" },
      { conditions: [{ kind: "identity", quote: "Unverified pieces", check_ko: "과육인지" }] }] as Partial<CandidateProposal>[]) {
      assert.ok((await compare(example, country, changes)).every(r => !r.first_reason));
    }
    assert.ok((await compare(example, country, {}, ["Unpeeled tomatoes"])).every(r => !r.first_reason));
    assert.ok((await compare(noodles, country, {conditions: []})).every(r => !r.first_reason));
  }
});

test("다른 제과류라는 공통 표현만으로 당 함량이 다른 두 후보 중 하나를 고르지 않는다", async () => {
  const sample = { type: "과일 페이스트리", name: "Mini fruit pastries", product: "Mini fruit pastries", quote: "other bakers wares",
    row: { code: "19059070", description: "Croissants and other bakers wares containing >=5% of sucrose" } };
  const other = { code: "19059080", description: "Quiches and other bakers wares containing <5% of sucrose" };
  const facts = { identity: { food_type: sample.type, item_name_en: sample.name }, ingredients: [] };
  const result = await compare_candidates(facts, [other, sample.row], async () => [skip(other.code), propose(sample)], "fr");
  assert.ok(result.rows.every(r => !r.first_reason && r.status === "추가 확인 필요"));
});

test("기존에 직접 대조한 후보가 있으면 더 넓은 식품군을 추가하거나 순서를 바꾸지 않는다", async () => {
  const direct = { code: "19023040", description: "WHEAT NOODLES" };
  const facts = { identity: { food_type: noodles.type, item_name_en: noodles.name }, ingredients: [] };
  const other = { code: "19023010", description: "DRIED PASTA" };
  const result = await compare_candidates(facts, [other, noodles.row, direct], async () => [
    skip(other.code), propose(noodles), { ...propose(noodles), code: direct.code, quote: direct.description, product_quote: "wheat noodles", conditions: [] },
  ], "sg");
  assert.deepEqual(result.rows.filter(r => r.first_reason).map(r => r.code), [direct.code]);
});

test("표현 보완만으로 전부 펼쳐지거나 응답 일부가 없을 때는 기존 목록 순서를 유지한다", async () => {
  const facts = { identity: { food_type: example.type, item_name_en: example.name }, ingredients: [] };
  const rows = [tomato, { ...tomato, code: "20021091" }];
  const all = rows.map(row => propose({ ...example, row }));
  for (const answer of [all, all.slice(0, 1), [...all, all[0]]]) {
    const result = await compare_candidates(facts, rows, async () => answer, "fr");
    assert.deepEqual(result.rows.map(r => r.code), rows.map(r => r.code));
    assert.ok(result.rows.every(r => !r.first_reason));
    assert.equal(result.unavailable, answer.length !== 2);
  }
});

test("단일 감귤 주스 · 가격을 모를 때 세부 품명과 상위 품명을 함께 보되 제외된 과일은 앞에 두지 않는다", async () => {
  const facts = { identity: { food_type: "과일주스", item_name_en: "Sweetened lemon juice" }, ingredients: [] };
  const rows = [
    { code: "20093111", description: "Single citrus fruit juice, value of > 30 € per 100 kg (excl. orange and grapefruit juice)" },
    { code: "20093151", description: "Lemon juice, value of <= 30 € per 100 kg" },
    { code: "20093191", description: "Single citrus fruit juice, value of <= 30 € per 100 kg (excl. lemon, orange and grapefruit juice)" },
    { code: "20093199", description: "Other juice" },
  ];
  const answers = rows.map((row, i) => i === 3 ? skip(row.code) : propose({ type: facts.identity.food_type, name: facts.identity.item_name_en,
    product: facts.identity.item_name_en, quote: row.description.split(",")[0], row }));
  const result = await compare_candidates(facts, rows, async () => answers, "fr");
  assert.deepEqual(result.rows.filter(r => r.first_reason).map(r => r.code), ["20093111", "20093151"]);
  assert.ok(result.rows.every(r => r.status === "추가 확인 필요" && r.evidence === null));
  assert.ok(result.rows[0].conditions?.[0].quote.includes("> 30 €"));
  assert.ok(result.rows[1].conditions?.[0].quote.includes("<= 30 €"));
  for (const replacement of ["> 31 € per 100 kg", "> 30 € per 10 kg", "<= 30 € per 100 kg", "> 30 kg"]) {
    const other = { ...rows[0], description: rows[0].description.replace("> 30 € per 100 kg", replacement) };
    const proposal = propose({ type: "과일주스", name: facts.identity.item_name_en,
      product: facts.identity.item_name_en, quote: "Single citrus fruit juice", row: other });
    const mixed = await compare_candidates(facts, [other, ...rows.slice(1)], async () => [proposal, ...answers.slice(1)], "fr");
    assert.deepEqual(mixed.rows.filter(r => r.first_reason).map(r => r.code), ["20093151"]);
  }
  for (const wrong of ["Sweetened lemon juice powder", "Cakes with sweetened lemon juice", "Apple and lemon juice", "Lemon juice concentrate"]) {
    const sample = { type: "과일주스", name: wrong, product: wrong, quote: "Single citrus fruit juice", row: rows[0] };
    assert.ok((await compare(sample, "fr")).every(r => !r.first_reason));
  }
});

test("건조 조리면과 냉동 감자 제품 · 긴 공식 인용도 제품 형태가 일치할 때만 대조한다", async () => {
  const dried = { type: "즉석면", name: "Precooked dried noodles with pepper", product: "Precooked dried noodles",
    quote: "Dried, prepared pasta", row: { code: "19023010", description: "Dried, prepared pasta (excl. stuffed)" } };
  const potato_quote = "Potatoes, prepared or preserved otherwise than by vinegar or acetic acid, frozen";
  const potatoes = { type: "감자 가공품", name: "Frozen potato bites", product: "Frozen potato bites", quote: potato_quote,
    row: { code: "20041099", description: potato_quote + " (excl. cooked only)" } };
  for (const sample of [dried, potatoes]) {
    assert.equal((await compare(sample, "fr"))[0].code, sample.row.code);
    const wrong = sample === dried ? "Dry mix for noodles" : "Frozen sweet potato bites";
    assert.ok((await compare({ ...sample, name: wrong, product: wrong }, "fr")).every(r => !r.first_reason));
  }
});
