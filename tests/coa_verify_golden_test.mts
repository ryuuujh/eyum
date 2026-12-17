// CoA 번역 대조 규칙 정답 세트 (coa_document.ts의 verify_pair · verify_blocks · check_against_source)
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_verify_golden_test.mts
//
// 모든 사례는 가상 성적서 문구다 (기업 원본 아님).
// 기준: AI 번역 지시(coa_ai_server.ts)대로 숫자(소수점·자릿수 구분 포함)·단위·비교 기호·N.D.·LOT·날짜·시험법 코드는
// 한 글자도 바꾸지 않고 옮겨야 한다. 그래서 '12.5 → 12,5', 'cfu/g → ufc/g'도 고칠 곳이다.
// 판정(적합·부적합, 검출·불검출)과 비교 말(이하, not more than, 以下)은 다른 말·기호로 옮겨도 뜻이 같으면 통과.
//
// 정답 세트는 두 묶음이다.
//   correct: 올바른 번역 → 고칠 곳이 하나도 없어야 한다 (오경보 0)
//   wrong:   틀린 번역 → 적어 둔 종류(kind)가 모두, 그것만 잡혀야 한다 (놓침 0)
// 규칙을 바꿔 결과가 달라지면 이 파일에서 바로 드러난다. 새 실제 사례가 생기면 가상 문구로 바꿔 아래에 추가한다.
import assert from "node:assert/strict";
import test from "node:test";
import { absent_pages, check_against_source, file_fix_key, insert_lost_line, insert_row, remove_row, verify_blocks, verify_pair, without_judgement_words, word_checks_enabled, type DocBlock, type VerifyIssue } from "../src/features/certificates/coa_document.ts";

type Kind = VerifyIssue["kind"];
type Case = { name: string; source: string; target: string; kinds?: Kind[]; fix?: string };

/** 올바른 번역: 고칠 곳 없음 */
const correct: Case[] = [
  { name: "숫자·단위 그대로 (프랑스어)", source: "Moisture 12.5 %", target: "Humidité 12.5 %" },
  { name: "부등호·미생물 단위 그대로", source: "E. coli < 10 cfu/g", target: "E. coli < 10 cfu/g" },
  { name: "± 그대로", source: "pH 4.2 ± 0.1", target: "pH 4.2 ± 0.1" },
  // 2026-12-09 전체 점검(실제 AI 번역 13건)에서 나온 오경보
  { name: "프랑스어 ou moins (이하)", source: "0.05 mg/kg 이하", target: "0.05 mg/kg ou moins" },
  { name: "프랑스어 ou plus (이상)", source: "35 Brix 이상", target: "35 Brix ou plus" },
  { name: "단위 낱말 뒤의 이상 (35 Brix 이상 → Au moins 35 Brix)", source: "35 Brix 이상", target: "Au moins 35 Brix" },
  { name: "검출되어서는 아니 된다", source: "검출되어서는 아니 된다", target: "Ne doit pas être détecté" },
  { name: "베트남어 Không được có", source: "Không được có", target: "Must be absent" },
  { name: "한국어 부합 (符合)", source: "检验结论：所检项目符合标准要求。", target: "검사 결론: 검사 항목은 기준 요구사항에 부합합니다." },
  { name: "Absent → 없음 (칸 전체)", source: "Absent", target: "없음" },
  { name: "plus ou moins (±)", source: "Plus ou moins 5 %", target: "±5 % 내외" },
  { name: "음수 온도 그대로", source: "Storage -18 °C", target: "Conservation -18 °C" },
  { name: "'not more than' → ≤", source: "Not more than 0.1 mg/kg", target: "≤ 0.1 mg/kg" },
  { name: "'Max.' → 'maximum'", source: "Max. 5 %", target: "5 % maximum" },
  { name: "한국어 '이하' → ≤", source: "납 0.1 mg/kg 이하", target: "Lead ≤ 0.1 mg/kg" },
  { name: "일본어 '以下' → ≤", source: "鉛 0.1 mg/kg 以下", target: "Lead ≤ 0.1 mg/kg" },
  { name: "N.D. 그대로", source: "Salmonella N.D.", target: "Salmonella N.D." },
  { name: "한국어 '불검출' → 'not detected'", source: "살모넬라 불검출", target: "Salmonella not detected" },
  { name: "중국어 '未检出' → 'not detected'", source: "沙门氏菌 未检出", target: "Salmonella not detected" },
  { name: "한국어 '적합' → 'Pass'", source: "판정 적합", target: "Result Pass" },
  { name: "'Conforms' → 'Conforme'", source: "Result: Conforms", target: "Résultat : Conforme" },
  { name: "LOT 번호 그대로", source: "LOT No. AB-2412-07", target: "N° de lot AB-2412-07" },
  { name: "날짜 그대로", source: "Date of analysis 2026-11-03", target: "Date d'analyse 2026-11-03" },
  { name: "시험법 코드 그대로", source: "Method (AOAC 990.12)", target: "Méthode (AOAC 990.12)" },
  { name: "영어 → 한국어 영양성분", source: "Sodium 350 mg/100g", target: "나트륨 350 mg/100g" },
  // 베트남어 성적서 (2026-12-09 실제 사례를 가상 문구로): 줄임말 KPH(Không phát hiện = 불검출), '~당'으로 쓴 trên
  { name: "베트남어 KPH = 불검출", source: "KPH (LOD: 10)", target: "Not detected (LOD: 10)" },
  { name: "베트남어 trên = ~당 (앞에 값이 있음)", source: "Khẩu phần: 32 kcal trên 10g", target: "Serving: 32 kcal per 10g" },
  { name: "베트남어 trên = 초과 (앞에 값이 없음)", source: "Độ ẩm: trên 10 %", target: "Moisture: more than 10 %" },
  { name: "숫자 없는 문장", source: "This product complies with the specification.", target: "Ce produit est conforme à la spécification." },
];

/** 틀린 번역: 적어 둔 종류가 잡혀야 함 (fix는 고칠 곳 안내에 들어 있어야 하는 글) */
const wrong: Case[] = [
  { name: "숫자 바뀜", source: "Moisture 12.5 %", target: "Humidité 12.8 %", kinds: ["number"], fix: "12.8 → 12.5" },
  { name: "소수점 표기 바꿈 (12.5 → 12,5)", source: "Moisture 12.5 %", target: "Humidité 12,5 %", kinds: ["number"], fix: "12,5 → 12.5" },
  { name: "숫자 빠짐", source: "Lead 0.05 mg/kg", target: "Plomb mg/kg", kinds: ["number"], fix: "(빠짐) → 0.05" },
  { name: "음수 부호 빠짐", source: "Storage -18 °C", target: "Conservation 18 °C", kinds: ["number"], fix: "18 → -18" },
  { name: "자릿수 구분 바꿈 (1,000 → 1 000)", source: "Total plate count 1,000 cfu/g", target: "Dénombrement total 1 000 cfu/g", kinds: ["number"] },
  { name: "부등호 뒤집힘", source: "E. coli < 10 cfu/g", target: "E. coli > 10 cfu/g", kinds: ["comparator"], fix: "> → <" },
  { name: "부등호 빠짐", source: "E. coli < 10 cfu/g", target: "E. coli 10 cfu/g", kinds: ["comparator"], fix: "(빠짐) → <" },
  { name: "± 빠짐", source: "pH 4.2 ± 0.1", target: "pH 4.2 0.1", kinds: ["comparator"], fix: "(빠짐) → ±" },
  { name: "단위 바뀜 (mg/kg → g/kg)", source: "Lead 0.05 mg/kg", target: "Plomb 0.05 g/kg", kinds: ["unit"], fix: "g/kg → mg/kg" },
  { name: "단위 번역함 (cfu/g → ufc/g)", source: "E. coli < 10 cfu/g", target: "E. coli < 10 ufc/g", kinds: ["unit"], fix: "(빠짐) → cfu/g" },
  { name: "단위 빠짐", source: "Lead 0.05 mg/kg", target: "Plomb 0.05", kinds: ["unit"], fix: "(빠짐) → mg/kg" },
  { name: "LOT 번호 바뀜", source: "LOT No. AB-2412-07", target: "N° de lot AB-2412-01", kinds: ["code"], fix: "AB-2412-01 → AB-2412-07" },
  { name: "날짜 바뀜", source: "Date of analysis 2026-11-03", target: "Date d'analyse 2026-11-08", kinds: ["date"], fix: "2026-11-08 → 2026-11-03" },
  { name: "시험법 코드 숫자 바뀜", source: "Method (AOAC 990.12)", target: "Méthode (AOAC 990.21)", kinds: ["number"], fix: "990.21 → 990.12" },
  { name: "빈 번역", source: "Moisture 12.5 %", target: "", kinds: ["empty"] },
  { name: "원문 확인 필요 표시 남음", source: "Moisture 12.5 %", target: "Humidité [원문 확인 필요] %", kinds: ["unclear", "number"] },
];

const kinds_of = (issues: VerifyIssue[]) => [...new Set(issues.map((issue) => issue.kind))].sort();
const describe = (issues: VerifyIssue[]) => issues.map((issue) => `${issue.kind}: ${issue.message}`).join(" / ") || "(없음)";

test("올바른 번역은 고칠 곳이 없다 (오경보 0)", () => {
  const false_alarms = correct.flatMap((item) => {
    const issues = verify_pair(item.source, item.target);
    return issues.length ? [`${item.name} → ${describe(issues)}`] : [];
  });
  assert.deepEqual(false_alarms, [], `오경보 ${false_alarms.length}/${correct.length}건`);
});

for (const item of wrong) {
  test(`틀린 번역을 잡는다: ${item.name}`, () => {
    const issues = verify_pair(item.source, item.target);
    assert.deepEqual(kinds_of(issues), [...(item.kinds ?? [])].sort(), describe(issues));
    if (item.fix) assert.ok(issues.some((issue) => issue.message.includes(item.fix!)), `안내에 '${item.fix}' 없음: ${describe(issues)}`);
  });
}

test("[무시]한 고칠 곳은 다시 보이지 않는다", () => {
  const [issue] = verify_pair("Moisture 12.5 %", "Humidité 12,5 %");
  assert.ok(issue);
  assert.deepEqual(verify_pair("Moisture 12.5 %", "Humidité 12,5 %", [issue.key]), []);
});

// 번역 언어가 아닌 글자 (verify_blocks, 번역 언어를 줄 때)
const paragraph = (source: string, target: string): DocBlock[] => [{ id: "b1", kind: "paragraph", source, target }];
const script_cases: { name: string; source: string; target: string; lang: string; kinds: Kind[] }[] = [
  { name: "영어 번역에 한자 '判定'", source: "판정: 적합", target: "判定: Conforms", lang: "en", kinds: ["script"] },
  { name: "프랑스어 번역에 한글 '적합'", source: "Result: Pass", target: "Résultat : 적합", lang: "fr", kinds: ["script"] },
  { name: "원문에 있는 회사 이름(한자·가나)은 그대로 둬도 됨", source: "株式会社テスト Report", target: "株式会社テスト Report", lang: "en", kinds: [] },
];
for (const item of script_cases) {
  test(`번역 언어가 아닌 글자: ${item.name}`, () => {
    const issues = [...verify_blocks(paragraph(item.source, item.target), item.lang).values()].flat();
    assert.deepEqual(kinds_of(issues), item.kinds, describe(issues));
  });
}

test("번역이 빈 칸은 직접 확인(empty)이고 [무시]하면 숨는다", () => {
  assert.deepEqual(kinds_of(verify_pair("0.02 mg/kg", "")), ["empty"]);
  assert.deepEqual(kinds_of(verify_pair("[원문 확인 필요]", "  ")), ["empty"]);
  assert.deepEqual(verify_pair("0.02 mg/kg", "", ["empty"]), []);
});

test("검수 완료 때와 같은 글이면 고칠 곳을 숨긴다", () => {
  const blocks: DocBlock[] = [{ id: "b1", kind: "paragraph", source: "Moisture 12.5 %", target: "Humidité 12,5 %", approved_target: "Humidité 12,5 %" }];
  assert.deepEqual([...verify_blocks(blocks, "fr").values()].flat(), []);
});

// 원본 전체와 비교 (check_against_source): 빠진 줄, 칸 밀림, AI가 원문 칸을 잘못 읽음
const source_text = [
  "CERTIFICATE OF ANALYSIS",
  "Product: Test Sauce",
  "LOT No. AB-2412-07",
  "Item\tSpecification\tResult",
  "Moisture\t≤ 15 %\t12.5 %",
  "Lead\t≤ 0.1 mg/kg\t0.02 mg/kg",
  "E. coli\t< 10 cfu/g\t< 10 cfu/g",
  "Salmonella\tN.D./25g\tN.D./25g",
  "Conclusion: Conforms",
].join("\n");
type Cell = { source: string; target: string };
const same = (text: string): Cell => ({ source: text, target: text });
const rows: Cell[][] = [
  [{ source: "Item", target: "Paramètre" }, { source: "Specification", target: "Spécification" }, { source: "Result", target: "Résultat" }],
  [{ source: "Moisture", target: "Humidité" }, same("≤ 15 %"), same("12.5 %")],
  [{ source: "Lead", target: "Plomb" }, same("≤ 0.1 mg/kg"), same("0.02 mg/kg")],
  [same("E. coli"), same("< 10 cfu/g"), same("< 10 cfu/g")],
  [same("Salmonella"), same("N.D./25g"), same("N.D./25g")],
];
function document(table_rows: Cell[][], { conclusion = true } = {}): DocBlock[] {
  return [
    { id: "h", kind: "heading", source: "CERTIFICATE OF ANALYSIS", target: "CERTIFICAT D'ANALYSE" },
    { id: "p1", kind: "paragraph", source: "Product: Test Sauce", target: "Produit : Test Sauce" },
    { id: "p2", kind: "paragraph", source: "LOT No. AB-2412-07", target: "N° de lot AB-2412-07" },
    { id: "t", kind: "table", rows: table_rows.map((cells, index) => ({ header: index === 0, cells })) },
    ...(conclusion ? [{ id: "p3", kind: "paragraph" as const, source: "Conclusion: Conforms", target: "Conclusion : Conforme" }] : []),
  ];
}

test("원본 전체: 올바른 번역본은 고칠 곳 0", () => {
  const check = check_against_source(source_text, document(rows));
  assert.equal(check.count, 0);
  assert.deepEqual(check.missing_lines, []);
});

test("원본 전체: 표 행이 통째로 빠지면 그 줄과 값을 알린다", () => {
  const check = check_against_source(source_text, document(rows.filter((_, index) => index !== 2)));
  // 값이 있는 줄이 통째로 빠지면 빨강 '번역본에 빠진 줄' 한 곳으로만 (주황 줄·고칠 곳·AI 원문 값에 되풀이하지 않음, 2026-12-09)
  assert.deepEqual(check.lost_rows, ["Lead | ≤ 0.1 mg/kg | 0.02 mg/kg"]);
  assert.deepEqual(check.missing_lines, []);
  assert.deepEqual(check.fixes, []);
  assert.deepEqual(check.ai_source, []);
  assert.equal(check.count, 1);
});

test("원본 전체: 결론 문단이 빠지면 판정이 빠졌다고 알린다", () => {
  const check = check_against_source(source_text, document(rows, { conclusion: false }));
  // 판정(적합)이 있는 줄도 값이 있는 줄: 빨강 '번역본에 빠진 줄' 한 곳으로만 (2026-12-09)
  assert.deepEqual(check.lost_rows, ["Conclusion: Conforms"]);
  assert.deepEqual(check.missing_lines, []);
  assert.deepEqual(check.fixes, []);
  assert.equal(check.count, 1);
});

test("원본 전체: 규격·결과 칸이 서로 바뀌면 칸 밀림으로 알린다", () => {
  const swapped = rows.map((cells, index) => (index === 2 ? [cells[0], cells[2], cells[1]] : cells));
  const check = check_against_source(source_text, document(swapped));
  assert.equal(check.column_mismatch.length, 1);
  assert.ok(check.count > 0);
});

test("원본 전체: AI가 원문 칸을 잘못 읽으면(0.02 → 0.2) 원본과 다르다고 알린다", () => {
  const misread = rows.map((cells, index) => (index === 2 ? [cells[0], cells[1], same("0.2 mg/kg")] : cells));
  const check = check_against_source(source_text, document(misread));
  assert.deepEqual(check.missing.map((item) => item.value), ["0.02"]);
  assert.deepEqual(check.extra.map((item) => item.value), ["0.2"]);
});

test("원본 전체: 한 칸에 판정이 여럿인 줄은 순서가 바뀌어도 직접 확인을 띄우지 않는다 (낱말 기준 표시 끔)", () => {
  const source = "Test\tSpecification\tResult\nColiforms / E. coli\tNegative / Negative\tNegative / Positive\n";
  const table = (name: string, result: string): DocBlock[] => [
    {
      id: "b1",
      kind: "table",
      rows: [
        { header: true, cells: [{ source: "Test", target: "Essai" }, { source: "Specification", target: "Spécification" }, { source: "Result", target: "Résultat" }] },
        { header: false, cells: [{ source: "Coliforms / E. coli", target: name }, { source: "Negative / Negative", target: "Négatif / Négatif" }, { source: "Negative / Positive", target: result }] },
      ],
    } as DocBlock,
  ];
  const same = check_against_source(source, table("Coliformes / E. coli", "Négatif / Positif"), false, true);
  assert.equal(same.count, 0);
  assert.equal(same.result_unverified.length, 0);
  // 낱말 기준 표시를 끈 뒤(word_checks_enabled = false): 판정 순서가 바뀌어도 '판정 직접 확인'을 띄우지 않는다
  assert.equal(check_against_source(source, table("Coliformes / E. coli", "Positif / Négatif"), false, true).result_unverified.length, 0);
  assert.equal(check_against_source(source, table("E. coli / Coliformes", "Négatif / Positif"), false, true).result_unverified.length, 0);
  // 번역이 빈 칸의 빠진 값은 빨강 고칠 곳으로 또 세지 않는다 (그 칸은 주황 '번역이 빈 칸')
  const blank = check_against_source(source, table("Coliformes / E. coli", ""), false, true);
  assert.equal(blank.count, 0);
  assert.deepEqual(blank.fixes, []);
});

test("판정 낱말이 목록에 없는 언어(폴란드어): 판정 낱말은 대조하지 않고, 숫자·기호는 그대로 대조", () => {
  const source = "Test\tSpecification\tResult\nColiforms\tNegative\tNegative\nYeast and mould\t≤ 100 cfu/g\t< 10 cfu/g\nConclusion: The sample conforms to the specification above.\n";
  const doc = (count: string): DocBlock[] => [
    {
      id: "b1",
      kind: "table",
      rows: [
        { header: true, cells: [{ source: "Test", target: "Badanie" }, { source: "Specification", target: "Specyfikacja" }, { source: "Result", target: "Wynik" }] },
        { header: false, cells: [{ source: "Coliforms", target: "Bakterie z grupy coli" }, { source: "Negative", target: "Ujemny" }, { source: "Negative", target: "Ujemny" }] },
        { header: false, cells: [{ source: "Yeast and mould", target: "Drożdże i pleśnie" }, { source: "≤ 100 cfu/g", target: "≤ 100 cfu/g" }, { source: "< 10 cfu/g", target: count }] },
      ],
    } as DocBlock,
    { id: "b2", kind: "paragraph", source: "Conclusion: The sample conforms to the specification above.", target: "Wniosek: Próbka jest zgodna z powyższą specyfikacją." },
  ];
  const red = (blocks: DocBlock[]) => [...verify_blocks(blocks, "pl").values()].flat().filter((issue) => issue.kind !== "pair_check");
  // 낱말 기준 표시를 끈 뒤로는 판정 낱말을 읽는 채로 대조해도 고칠 곳이 뜨지 않는다
  assert.deepEqual(red(doc("< 10 cfu/g")), []);
  without_judgement_words(true, () => {
    assert.deepEqual(red(doc("< 10 cfu/g")), []);
    assert.equal(check_against_source(source, doc("< 10 cfu/g"), false, true).count, 0);
    // 숫자가 바뀐 것은 그대로 잡는다
    assert.equal(red(doc("< 100 cfu/g")).length, 1);
    assert.equal(check_against_source(source, doc("< 100 cfu/g"), false, true).count, 1);
  });
  // 끝나면 원래대로 판정 낱말을 읽는다 (읽기는 하지만 표시는 끔: 뜻이 같은 번역은 그대로 통과)
  assert.deepEqual(verify_pair("Negative", "Négatif"), []);
});

// 줄 넣기 (2026-12-09): 빠진 줄을 원본과 같은 자리에 넣기, 직접 넣은 줄은 비교하지 않음, 표 행을 넣고 빼면 펜 획도 같이
test("줄 넣기: 빠진 표 행은 그 표의 같은 자리에 들어가고, 넣은 뒤에는 빠진 줄이 아니다", () => {
  const out = insert_lost_line(source_text, document(rows.filter((_, index) => index !== 2)), "Lead | ≤ 0.1 mg/kg | 0.02 mg/kg");
  assert.ok(out);
  assert.equal(out.at, "t:2:0");
  const table = out.blocks.find((block) => block.id === "t");
  assert.deepEqual(table?.kind === "table" && table.rows[2].cells.map((cell) => [cell.source, cell.target]), [["Lead", ""], ["≤ 0.1 mg/kg", ""], ["0.02 mg/kg", ""]]);
  const check = check_against_source(source_text, out.blocks);
  assert.deepEqual([check.lost_rows, check.missing_lines, check.count], [[], [], 0]);
  // 번역이 빈 칸으로 알린다
  assert.deepEqual(verify_blocks(out.blocks, "fr").get("t:2:0")?.map((issue) => issue.kind), ["empty"]);
});

test("줄 넣기: 빠진 문단은 앞 줄 다음에 문단으로 들어간다", () => {
  const out = insert_lost_line(source_text, document(rows, { conclusion: false }), "Conclusion: Conforms");
  assert.ok(out);
  assert.equal(out.blocks.at(-1)?.id, out.at);
  assert.deepEqual(check_against_source(source_text, out.blocks).lost_rows, []);
});

test("줄 넣기: 직접 넣은 줄(added)은 원본과 비교하지 않는다", () => {
  const blocks: DocBlock[] = [...insert_row(document(rows), "t", 2, [{ source: "", target: "Cendres" }, { source: "", target: "≤ 9 %" }, { source: "", target: "3.3 %" }], true), { id: "x", kind: "paragraph", source: "", target: "Poids net : 999 kg", added: true }];
  const check = check_against_source(source_text, blocks);
  assert.deepEqual([check.count, check.lost_rows, check.missing_lines, check.ai_source], [0, [], [], []]);
  const cells = verify_blocks(blocks, "fr");
  assert.deepEqual([...cells.entries()].filter(([, issues]) => issues.length), []);
});

test("줄 넣기: 표 행을 넣고 빼면 아래 행의 펜 획이 같이 옮겨진다", () => {
  const stroke = (r: number) => ({ color: "#000000", width: 1, points: [0, 0, 1, 1], cell: [r, 0] as [number, number] });
  const blocks = document(rows).map((block) => (block.kind === "table" ? { ...block, ink: [stroke(1), stroke(3)] } : block));
  const ink_rows = (list: DocBlock[]) => list.flatMap((block) => (block.kind === "table" ? (block.ink ?? []).map((one) => one.cell?.[0]) : []));
  const added = insert_row(blocks, "t", 2, [{ source: "", target: "" }], true);
  assert.deepEqual(ink_rows(added), [1, 4]);
  assert.deepEqual(ink_rows(remove_row(added, "t", 2)), [1, 3]);
  assert.deepEqual(ink_rows(remove_row(blocks, "t", 1)), [2]);
});

// 번역본에 없는 쪽 (2026-12-09): AI가 원본 PDF의 쪽을 건너뛰었는지
test("번역본에 없는 쪽: 쪽 번호가 있는 번역본에서 원본 쪽수 가운데 빠진 쪽을 알린다", () => {
  const paged = (pages: number[]): DocBlock[] => pages.map((page, index) => ({ id: `b${index}`, kind: "paragraph", source: "Text", target: "Texte", page }));
  assert.deepEqual(absent_pages(paged([2, 2, 3, 5]), 5), [1, 4]);
  assert.deepEqual(absent_pages(paged([1, 2, 3]), 3), []);
  // 한 쪽만 번역한 경우도 잡는다
  assert.deepEqual(absent_pages(paged([1, 1]), 3), [2, 3]);
  // 쪽 번호가 없는 번역본(읽어 낸 글자로 번역)·한 쪽짜리 원본·쪽수를 모르는 원본은 보지 않는다
  assert.deepEqual(absent_pages(document(rows), 5), []);
  assert.deepEqual(absent_pages(paged([1]), 1), []);
  assert.deepEqual(absent_pages(paged([2]), null), []);
  // 모든 칸이 검수 완료 때 그대로면 숨긴다
  assert.deepEqual(absent_pages(paged([2]).map((block) => (block.kind === "table" ? block : { ...block, approved_target: block.target })), 3), []);
});

// 2026-12-09 전체 점검: 같은 칸 안에서 낱말 순서만 바뀐 값은 원본 대조에서 알리지 않는다 (900 kcal per 100 g → 100 g당 900 kcal)
test("원본 전체: 한 칸 안에서 값의 순서만 바뀐 번역은 고칠 곳이 아니다", () => {
  const text = ["Item\tResult", "Energy\t900 kcal per 100 g", "Fat\t100 g"].join("\n");
  const blocks: DocBlock[] = [{ id: "t", kind: "table", rows: [
    { header: true, cells: [{ source: "Item", target: "항목" }, { source: "Result", target: "결과" }] },
    { header: false, cells: [{ source: "Energy", target: "열량" }, { source: "900 kcal per 100 g", target: "100 g당 900 kcal" }] },
    { header: false, cells: [{ source: "Fat", target: "지방" }, { source: "100 g", target: "100 g" }] },
  ] }];
  const check = check_against_source(text, blocks);
  assert.deepEqual([check.count, check.fixes, check.soft_fixes], [0, [], []]);
  // 숫자가 실제로 다르면 그대로 잡는다
  const wrong_blocks = blocks.map((block) => (block.kind === "table" ? { ...block, rows: block.rows.map((row, r) => (r === 1 ? { ...row, cells: [row.cells[0], { ...row.cells[1], target: "100 g당 950 kcal" }] } : row)) } : block));
  assert.ok(check_against_source(text, wrong_blocks).count > 0);
});

// 낱말 기준 표시 끔 (2026-12-09 담당자 결정, coa_document.ts의 word_checks_enabled = false):
// 낱말 목록으로 읽어 판단하던 표시(판정 낱말, 낱말로 쓴 비교 표현, 시험별 판정 짝, 판정 직접 확인)는 띄우지 않는다.
// 그래서 아래 번역은 틀렸지만 표시가 없다 — 알고 둔 한계이고, 판정은 [한국어 뜻 표시]로 사람이 확인한다.
// 기호·숫자·단위·LOT·날짜 같은 글자 대조(빨강)는 그대로다
const word_only: Case[] = [
  { name: "불검출 → 검출 (뜻 뒤집힘)", source: "살모넬라 불검출", target: "Salmonella detected", kinds: ["result"], fix: "검출 → 불검출" },
  { name: "적합 → 부적합", source: "판정 적합", target: "Result Fail", kinds: ["result"], fix: "부적합 → 적합" },
  { name: "Conforms → Non conforme", source: "Result: Conforms", target: "Résultat : Non conforme", kinds: ["result"], fix: "부적합 → 적합" },
  { name: "베트남어 KPH를 검출로 옮김", source: "KPH (LOD: 10)", target: "Detected (LOD: 10)", kinds: ["result"], fix: "검출 → 불검출" },
  { name: "시험별 판정이 서로 바뀜", source: "Salmonella negative, Listeria positive", target: "Salmonella positif, Listeria négatif" },
  { name: "판정 낱말이 번역에서 빠짐", source: "Result: Conforms", target: "Résultat :" },
  { name: "낱말 비교 표현의 방향이 반대", source: "not more than 2.0 mg KOH/g", target: "au moins 2.0 mg KOH/g" },
  { name: "기호를 반대 뜻의 낱말로 옮김", source: "≤ 5 mg/kg", target: "5 mg/kg 이상" },
  { name: "낱말 '이하'가 번역에서 빠짐", source: "납 0.1 mg/kg 이하", target: "Lead 0.1 mg/kg" },
  { name: "베트남어 trên(초과)이 번역에서 빠짐", source: "Độ ẩm: trên 10 %", target: "Moisture: 10 %" },
];

test("낱말 기준 표시는 끔: 판정·낱말 비교 표현만 다른 번역에는 표시가 없다 (알고 둔 한계)", () => {
  assert.equal(word_checks_enabled, false);
  for (const item of word_only) assert.deepEqual(verify_pair(item.source, item.target), [], `${item.name}: ${describe(verify_pair(item.source, item.target))}`);
});

test("낱말 기준 표시를 꺼도 글자가 다른 것은 그대로 빨강이다", () => {
  const kinds = (source: string, target: string) => verify_pair(source, target).map((issue) => `${issue.kind}:${issue.soft ? "soft" : "hard"}`);
  assert.deepEqual(kinds("≤ 5 mg/kg", "≥ 5 mg/kg"), ["comparator:hard"]);
  assert.deepEqual(kinds("≤ 5 mg/kg", "5 mg/kg"), ["comparator:hard"]);
  assert.deepEqual(kinds("E. coli < 10 cfu/g", "E. coli 10 cfu/g"), ["comparator:hard"]);
  assert.deepEqual(kinds("Moisture 0.02 %", "Humidité 0.2 %"), ["number:hard"]);
  assert.deepEqual(kinds("Lead 5 mg/kg", "Plomb 5 g/kg"), ["unit:hard"]);
  assert.deepEqual(kinds("LOT CT2611-03", "LOT CT2611-08"), ["code:hard"]);
  // 뜻이 같은 낱말 번역은 전과 같이 통과 (낱말은 계속 읽는다)
  assert.deepEqual(kinds("≤ 5 mg/kg", "5 mg/kg 이하"), []);
  assert.deepEqual(kinds("not more than 5 mg/kg", "≤ 5 mg/kg"), []);
});

test("원본 전체: 판정이 바뀐 번역본도 낱말 기준 표시가 꺼져 있어 고칠 곳·직접 확인이 없고, 숫자가 바뀐 것은 고칠 곳", () => {
  const flipped = document(rows).map((block) => (block.id === "p3" && block.kind === "paragraph" ? { ...block, target: "Conclusion : Non conforme" } : block));
  const check = check_against_source(source_text, flipped);
  assert.equal(check.count, 0, JSON.stringify(check.fixes));
  assert.deepEqual([check.soft_fixes, check.pair_mismatch, check.result_unverified], [[], [], []]);
  assert.deepEqual(verify_blocks(flipped, "fr").get("p3") ?? [], []);
  const number = document(rows.map((row) => row.map((cell_of) => ({ ...cell_of, target: cell_of.target.replace("0.02", "0.2") }))));
  assert.ok(check_against_source(source_text, number).count > 0);
});

// 칸에서 무시한 원본 파일 대조 경고 (2026-12-10): 현지 표기(0,2)처럼 일부러 다르게 적은 값은 무시하면 원본 대조에서도 빠지고, 값이 또 바뀌면 다시 걸린다
test("원본 전체: 칸에서 무시한 고칠 곳은 원본 대조에서도 빠지고, 값이 또 바뀌면 다시 걸림", () => {
  const source = "Lead (Pb) ≤ 0.2 mg/kg";
  const block = (target: string, ignored?: string[]): DocBlock[] => [{ id: "b1", kind: "paragraph", source, target, ignored }];
  const before = check_against_source(source, block("Plomb (Pb) ≤ 0,2 mg/kg"));
  assert.equal(before.count, 1);
  const keys = before.fixes.map((fix) => file_fix_key(fix.text));
  assert.equal(check_against_source(source, block("Plomb (Pb) ≤ 0,2 mg/kg", keys)).count, 0);
  assert.equal(check_against_source(source, block("Plomb (Pb) ≤ 0,3 mg/kg", keys)).count, 1);
});

// 2026-12-12 담당자 결정: 불검출 기호(ND·N.D.)는 원문·번역 대조에서 뺐다 (나라마다 줄임말이 달라 규칙으로 가릴 수 없음 — 검수자가 원본과 대조)
test("불검출 기호(N.D.)는 대조하지 않는다: 빠지거나 낱말로 바뀌어도 검출 표기 경고가 없다", () => {
  const kinds = (source: string, target: string) => verify_pair(source, target).map((issue) => issue.kind);
  assert.ok(!kinds("Salmonella N.D./25g", "Salmonella /25g").includes("detection"));
  assert.ok(!kinds("Salmonella N.D.", "살모넬라 불검출").includes("detection"));
  // 검출한계 표기(LOD·낱말)도 대조하지 않는다 — 언어마다 줄임말·표현이 다르다. 숫자는 전처럼 본다
  assert.deepEqual(kinds("LOD 0.01 mg/kg", "0.01 mg/kg"), []);
  assert.deepEqual(kinds("ขีดจำกัดการตรวจวัด 0.01 mg/kg", "Limit of detection 0.01 mg/kg"), []);
  assert.deepEqual(kinds("LOD 0.01 mg/kg", "LD 0.01 mg/kg"), []);
  assert.ok(kinds("LOD 0.01 mg/kg", "LOD 0.1 mg/kg").includes("number"));
  assert.ok(kinds("Lead 0.5 mg/kg", "Lead ND").includes("number"));
});

// 2026-12-15 바탕화면 성적서 74개 가상 시험에서 놓친 것
test("비교 낱말이 같은 줄에 있어도 원문 기호가 바뀌거나 빠지면 빨강, 띄어 쓰는 산가 단위도 단위로 읽는다", () => {
  const kinds = (source: string, target: string) => verify_pair(source, target).map((issue) => `${issue.kind}:${issue.soft ? "soft" : "hard"}`);
  assert.deepEqual(kinds('"< 10 CFU/g"은 결과가 정량한계 미만임을 의미합니다.', '"> 10 CFU/g"은 결과가 정량한계 미만임을 의미합니다.'), ["comparator:hard"]);
  assert.deepEqual(kinds("납 기준 '≤ 0.3 mg/kg' 이하", "납 기준 '0.3 mg/kg' 이하"), ["comparator:hard"]);
  // 같은 줄 그대로면 통과, 기호를 낱말로 옮긴 것은 전처럼 낱말 대조에 맡김
  assert.deepEqual(kinds('"< 10 CFU/g"은 정량한계 미만임을 의미합니다.', '"< 10 CFU/g" means below the limit of quantification.'), []);
  assert.deepEqual(kinds("≤ 5 mg/kg", "5 mg/kg 이하"), []);
  // 산가·과산화물가 단위
  assert.deepEqual(kinds("mg KOH/g", "g KOH/g"), ["unit:hard"]);
  assert.deepEqual(kinds("Acid value 1.2 mg KOH/g", "Indice d'acide 1.2 mg KOH/g"), []);
  assert.deepEqual(kinds("Acid value 1.2 mg KOH/g", "Indice d'acide 1.2 mgKOH/g"), []);
  assert.deepEqual(kinds("Peroxide value 3 meq/kg", "Indice de peroxyde 3 mmol/kg"), ["unit:hard"]);
});
