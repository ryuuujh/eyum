// 무작위 시험(2026-12-11)에서 찾아 고친 오류가 다시 생기지 않는지
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_fuzz_regression_test.mts
// 사례는 가상 성적서 문구다 (기업 원본 아님). AI·DB는 부르지 않는다.
import assert from "node:assert/strict";
import test from "node:test";
import {
  signature_label_line,
  align_tables_to_source,
  first_version,
  mark_my_edits,
  apply_frames,
  restore_table_cells,
  with_signature_lines,
  without_lone_table_frames,
  block_image_of,
  check_against_source,
  insert_row,
  only_missing_fixes,
  remove_row,
  split_unread,
  summarize_checks,
  table_spans,
  verify_blocks,
  verify_pair,
  label_groups,
  type DocBlock,
} from "../src/features/certificates/coa_document.ts";
import { apply_docx_layout } from "../src/features/certificates/coa_docx_layout.ts";
import { blocks_html } from "../src/features/certificates/coa_export.ts";
import { custom_language_code } from "../src/features/certificates/coa_languages.ts";
import { decode_xml, without_elements, xml_elements } from "../src/features/certificates/coa_xml.ts";
import { read_zip, write_zip } from "../src/features/certificates/coa_zip.ts";

const messages = (source: string, target: string) => verify_pair(source, target).map((issue) => issue.message);

test("범위 하이픈(962-1489)을 음수로 읽지 않는다", () => {
  assert.deepEqual(messages("Sodium 962-1489 mg/100g", "Sodium 962 - 1489 mg/100g"), []);
  assert.deepEqual(messages("pH 3.5-4.5", "pH 3.5–4.5"), []);
});

test("지수 표기는 띄어쓰기만 달라도 같은 값 (2.3x10^2 = 2.3 x 10^2), 지수가 다르면 잡는다", () => {
  assert.deepEqual(messages("TPC 2.3x10^2 CFU/g", "TPC 2.3 x 10^2 CFU/g"), []);
  assert.deepEqual(messages("TPC 2.3 x 10^2 CFU/g", "TPC 2.3x10^2 CFU/g"), []);
  assert.notDeepEqual(messages("TPC 2.3x10^2 CFU/g", "TPC 2.3 x 10^3 CFU/g"), []);
  // LOT 같은 코드(2X10A)는 그대로 코드로 대조한다
  assert.notDeepEqual(messages("LOT 2X10A", "LOT 2X10B"), []);
});

test("띄어쓰기 없는 중국어·일본어 글 줄이 통째로 빠지면 빠진 줄로 잡는다", () => {
  for (const [title, note] of [
    ["检验报告", "本报告仅对所检样品负责。"],
    ["試験成績書", "本成績書は試験した試料にのみ適用されます。"],
  ]) {
    const check = check_against_source(`${title}\n${note}`, [{ id: "h", kind: "title", source: title, target: "Report" }]);
    assert.deepEqual(check.missing_lines, [note]);
  }
});

test("이름이 짧은 표 행(钠·pH·수분)이 빠지면 '빠진 줄' 하나로 알리고 맞는 칸을 빨갛게 하지 않는다", () => {
  const source = "항목\t기준\t결과\n보관 온도\t≤ -18 °C\t-23 °C\n수분\t≤ 15 %\t7.2 %";
  const blocks: DocBlock[] = [
    {
      id: "t",
      kind: "table",
      rows: [
        { header: true, cells: [{ source: "항목", target: "Item" }, { source: "기준", target: "Specification" }, { source: "결과", target: "Result" }] },
        { cells: [{ source: "보관 온도", target: "Storage temperature" }, { source: "≤ -18 °C", target: "≤ -18 °C" }, { source: "-23 °C", target: "-23 °C" }] },
      ],
    },
  ];
  const check = check_against_source(source, blocks);
  assert.deepEqual(check.lost_rows, ["수분 | ≤ 15 % | 7.2 %"]);
  assert.deepEqual(check.fixes, []);
  assert.equal(check.count, 1);
});

test("[원문 확인 필요]가 있는 칸이라도 적힌 값이 틀리면 빨강으로 센다", () => {
  const source = "Lead (Pb) 0.05 mg/kg, Cadmium (Cd) 0.01 mg/kg";
  const blocks: DocBlock[] = [{ id: "b", kind: "paragraph", source, target: "Plomb (Pb) 0.08 mg/kg, Cadmium (Cd) [원문 확인 필요]" }];
  const checks = verify_blocks(blocks, "fr");
  const issues = checks.get("b") ?? [];
  assert.ok(issues.some((issue) => issue.kind === "unclear"));
  assert.ok(issues.some((issue) => !only_missing_fixes(issue) && issue.fixes?.includes("0.08 → 0.05")));
  assert.equal(summarize_checks(checks).mismatch, 1);
  const split = split_unread(check_against_source(source, blocks), blocks);
  assert.ok(split.fixes.some((fix) => fix.text.startsWith("0.08")));
  assert.ok(split.unread_fixes.every((fix) => fix.text.startsWith("(빠짐)")));
});

test("[원문 확인 필요]로 값만 빠진 칸은 예전처럼 'AI가 못 읽은 곳'(주황)으로만 센다", () => {
  const source = "Cadmium (Cd) 0.01 mg/kg";
  const blocks: DocBlock[] = [{ id: "b", kind: "paragraph", source, target: "Cadmium (Cd) [원문 확인 필요]" }];
  const checks = verify_blocks(blocks, "fr");
  assert.equal(summarize_checks(checks).mismatch, 0);
  assert.equal(summarize_checks(checks).unclear, 1);
});

const spans_of = (block: DocBlock) => [...table_spans(block).spans].map(([key, span]) => `${key}=${span.cols}x${span.rows}`).sort();

test("세로 합친 칸 사이에 행을 넣으면 새 칸도 합친 칸에 들어간다", () => {
  const table: DocBlock = {
    id: "t",
    kind: "table",
    rows: [
      { header: true, cells: [{ source: "Test item", target: "시험 항목" }, { source: "Result", target: "결과" }, { source: "", target: "", merge: "left" }] },
      { header: true, cells: [{ source: "", target: "", merge: "up" }, { source: "Value", target: "값" }, { source: "Unit", target: "단위" }] },
      { cells: [{ source: "Lead", target: "납" }, { source: "0.01", target: "0.01" }, { source: "mg/kg", target: "mg/kg" }] },
    ],
  };
  const [after] = insert_row([table], "t", 1, Array.from({ length: 3 }, () => ({ source: "", target: "" })), true);
  assert.ok(spans_of(after).includes("0:0=1x3"));
  // 합친 칸 아래(본문 위)에 넣은 행은 합친 칸에 들지 않는다
  const [below] = insert_row([table], "t", 2, Array.from({ length: 3 }, () => ({ source: "", target: "" })), true);
  assert.ok(spans_of(below).includes("0:0=1x2"));
});

test("합친 칸의 맨 위 행을 지우면 다음 행이 그 칸을 이어받는다 (위 머리 칸에 붙지 않는다)", () => {
  const table: DocBlock = {
    id: "t",
    kind: "table",
    rows: [
      { header: true, cells: [{ source: "Item", target: "항목" }, { source: "Result", target: "결과" }] },
      { cells: [{ source: "Lead", target: "" }, { source: "0.01", target: "" }] },
      { cells: [{ source: "", target: "", merge: "up" }, { source: "ND", target: "ND" }] },
    ],
  };
  const [after] = remove_row([table], "t", 1);
  assert.equal(after.kind, "table");
  if (after.kind !== "table") return;
  assert.equal(after.rows[1].cells[0].merge, undefined);
  assert.deepEqual(spans_of(after), []);
});

test("행이 없는 표는 내보내기에서 빠지고 오류를 내지 않는다", () => {
  const html = blocks_html([{ id: "t", kind: "table", rows: [] }, { id: "p", kind: "paragraph", source: "a", target: "본문" }], "ko");
  assert.ok(!html.includes("<table"));
  assert.ok(html.includes("본문"));
});

test("깨진 base64 이미지는 읽지 않는다 (Word 내보내기에서 atob 오류가 나던 것)", () => {
  const image = (data_url: string): DocBlock => ({ id: "s", kind: "paragraph", source: "", target: "", image: { data_url, width: 10, height: 10 } } as DocBlock);
  assert.equal(block_image_of(image("data:image/png;base64,AAAAA")), null);
  assert.equal(block_image_of(image("data:image/png;base64,AAA=A")), null);
  assert.notEqual(block_image_of(image("data:image/png;base64,iVBORw0KGgo=")), null);
});

test("XML: 범위 밖 문자 번호는 대체 글자, 닫지 않은 요소는 바로 멈춘다", () => {
  assert.equal(decode_xml("a&#1114112;b&#x110000;c"), "a�b�c");
  assert.equal(decode_xml("&#x1F600;"), "😀");
  const broken = "<row r=\"1\">".repeat(80_000);
  const start = performance.now();
  assert.deepEqual(xml_elements(broken, "row"), []);
  assert.equal(without_elements(`<mc:Fallback>${broken}`, "mc:Fallback"), `<mc:Fallback>${broken}`);
  assert.ok(performance.now() - start < 1000);
  assert.deepEqual(
    xml_elements('<rows><row r="1"><c/></row><rowx/><row r="2"/></rows>', "row").map((item) => item.attrs),
    ['r="1"', 'r="2"'],
  );
});

test("zip: 한 파일·전체 풀린 크기 상한을 넘는 항목은 읽지 않는다", async () => {
  const zip = new Uint8Array(
    await write_zip([
      { name: "a.xml", text: "x".repeat(4000) },
      { name: "b.xml", text: "y".repeat(4000) },
    ]).arrayBuffer(),
  );
  // 한 파일 상한 3000: a부터 못 읽는다
  await assert.rejects(read_zip(zip, 3000)!.get("a.xml")!(), /너무 큽니다/);
  // 한 파일 5000·전체 6000: a는 읽고, 합이 8000이 되는 b는 못 읽는다
  const entries = read_zip(zip, 5000, 6000);
  assert.ok(entries);
  assert.equal((await entries.get("a.xml")!()).length, 4000);
  await assert.rejects(entries.get("b.xml")!(), /너무 큽니다/);
});

test("직접 적은 언어 이름은 글자(코드 포인트) 단위로 자른다 (이모지 반쪽이 남지 않게)", () => {
  const code = custom_language_code("😀".repeat(40));
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(code));
});

const sources = (block: DocBlock) => (block.kind === "table" ? block.rows.map((row) => row.cells.map((cell) => cell.source)) : []);
const c = (source: string, target = source) => ({ source, target });

test("AI 표 행: 칸 수가 같아도 빈칸이 끝으로 밀렸으면 원문 자리로 되돌린다", () => {
  const source = "Item\tSpec\tResult\nLead\t\t0.01";
  const [table] = align_tables_to_source([{ id: "t", kind: "table", rows: [{ header: true, cells: [c("Item"), c("Spec"), c("Result")] }, { cells: [c("Lead"), c("0.01"), c("")] }] }], source);
  assert.deepEqual(sources(table)[1], ["Lead", "", "0.01"]);
});

test("AI 표 행: 원문 줄 끝 빈칸이 잘려도 행이 짧아지지 않는다", () => {
  const source = "A\tB\tC\tD\nx\t\t1\t\t";
  const [table] = align_tables_to_source([{ id: "t", kind: "table", rows: [{ cells: [c("A"), c("B"), c("C"), c("D")] }, { cells: [c("x"), c("1"), c(""), c("")] }] }], source);
  assert.deepEqual(sources(table)[1], ["x", "", "1", ""]);
});

test("AI 표 행: 같은 이름의 구분 행이 다른 표에 있어도 그 표의 원문 줄과 짝짓는다", () => {
  const source = "Test\tMethod\tSpec\tResult\nMicrobiology\t-\t-\t-\nE. coli\tISO\t<10\tND\n\nItem\tValue\nMicrobiology\t-\nNote\tok";
  const first: DocBlock = { id: "a", kind: "table", rows: [{ cells: [c("Test"), c("Method"), c("Spec"), c("Result")] }, { cells: [c("Microbiology"), c("-"), c("-"), c("-")] }, { cells: [c("E. coli"), c("ISO"), c("<10"), c("ND")] }] };
  const second: DocBlock = { id: "b", kind: "table", rows: [{ cells: [c("Item"), c("Value")] }, { cells: [c("Microbiology"), c("-")] }, { cells: [c("Note"), c("ok")] }] };
  const [, after] = align_tables_to_source([first, second], source);
  assert.deepEqual(sources(after)[1], ["Microbiology", "-"]);
  // 앞 표가 없어도(두 번째 표만) 2칸 그대로
  const [alone] = align_tables_to_source([second], source);
  assert.deepEqual(sources(alone)[1], ["Microbiology", "-"]);
});

test("AI 표 행: 빈 원문 칸에 적힌 번역문은 칸을 맞출 때 지워지지 않는다", () => {
  const [table] = align_tables_to_source([{ id: "t", kind: "table", rows: [{ cells: [c("A"), c("", "N/A"), c("B")] }] }], "A\t\t\tB");
  assert.equal(table.kind, "table");
  if (table.kind !== "table") return;
  assert.ok(table.rows[0].cells.some((cell) => cell.target === "N/A"));
  assert.deepEqual(sources(table)[0], ["A", "", "", "B"]);
});

test("Word 표: 칸 수가 Word 칸 수와 같아도 빈칸 자리가 다르면 순서대로 짝짓지 않는다", () => {
  const cell = (text: string, col: number, span = 1) => ({ text, col, span, cont: false, align: "left" as const });
  const layout = {
    body_pt: 10,
    items: [{ kind: "table", columns: 4, widths: [10, 10, 10, 10], look: "all", pt: null, rule_before: false, rows: [
      [cell("Sample", 0, 2), cell("Result", 2), cell("Unit", 3)],
      [cell("A", 0, 2), cell("B", 2), cell("", 3)],
    ] }],
  };
  const ai: DocBlock = { id: "t", kind: "table", rows: [{ header: true, cells: [c("Sample"), c(""), c("Result"), c("Unit")] }, { cells: [c("A"), c(""), c("B")] }] };
  const [after] = apply_docx_layout([ai], layout as unknown as Parameters<typeof apply_docx_layout>[1]);
  // B는 'Result' 열(3번째 칸)에 남는다 (예전: 4번째 칸으로 밀림)
  assert.equal(sources(after)[1].indexOf("B"), 2);
});

test("서명 줄이 표 안으로 돌아가 표 하나만 남은 상자는 뺀다", () => {
  const blocks: DocBlock[] = [
    { id: "t", kind: "table", rows: [{ cells: [c("Approved by"), c("QM"), c(""), c("")] }] },
    { id: "s", kind: "signature", source: "Signature / date ____", target: "Signature / date ____" },
  ];
  const restored = restore_table_cells(apply_frames(blocks, [{ first: 1, last: 2, shaded: false }]), "Approved by\tQM\tSignature / date\t____");
  assert.equal(restored.length, 1);
  assert.equal(restored[0].frame, 1);
  assert.equal(without_lone_table_frames(restored)[0].frame, undefined);
});

test("원문에서 저마다 한 줄인 짧은 문단 둘은 합치지 않는다", () => {
  const blocks: DocBlock[] = [
    { id: "a", kind: "paragraph", source: "Sample", target: "Échantillon" },
    { id: "b", kind: "paragraph", source: "Received", target: "Reçu" },
  ];
  assert.deepEqual(with_signature_lines(blocks, "Sample\nReceived\nSample Received Date: 2025-06-09").map((block) => block.target), ["Échantillon", "Reçu"]);
  // 원문 한 줄에 함께 있는 서명 칸 둘은 예전처럼 합친다
  const sign: DocBlock[] = [
    { id: "a", kind: "paragraph", source: "Prepared by: QA", target: "Préparé par : QA" },
    { id: "b", kind: "paragraph", source: "Approved by: QM", target: "Approuvé par : QM" },
  ];
  assert.equal(with_signature_lines(sign, "Prepared by: QA\tApproved by: QM").length, 1);
});

test("큰 표 대조가 빠르게 끝난다 (2,500행)", () => {
  const rows = Array.from({ length: 2500 }, (_, i) => `Item ${i}\t≤ ${i % 50} mg/kg\t${(i % 7) / 10} mg/kg`);
  const source = rows.join("\n");
  const blocks: DocBlock[] = [
    {
      id: "t",
      kind: "table",
      rows: rows.map((line, i) => ({ cells: line.split("\t").map((text) => ({ source: text, target: i === 1200 ? text.replace("0.", "9.") : text })) })),
    },
  ];
  const start = performance.now();
  const check = check_against_source(source, blocks);
  assert.ok(performance.now() - start < 3000, `${Math.round(performance.now() - start)}ms`);
  assert.ok(check.count >= 1);
});

test("검수 완료 창: 처음 번역은 맞았는데 내가 고쳐 틀린 값은 빨강이 아니라 '내가 고친 곳'으로 센다 (화면과 같게)", () => {
  const mine: DocBlock[] = [{ id: "b", kind: "paragraph", source: "Lead 0.05 mg/kg", target: "Plomb 0.08 mg/kg", ai_target: "Plomb 0.05 mg/kg" }];
  const marked = mark_my_edits(verify_blocks(mine, "fr"), mine, first_version(mine), verify_blocks(first_version(mine), "fr"), null);
  assert.equal(summarize_checks(marked).mismatch, 0);
  assert.equal(summarize_checks(marked).mine, 1);
  // AI가 처음부터 틀린 값은 그대로 빨강
  const ai_wrong: DocBlock[] = [{ id: "b", kind: "paragraph", source: "Lead 0.05 mg/kg", target: "Plomb 0.08 mg/kg", ai_target: "Plomb 0.08 mg/kg" }];
  const marked_ai = mark_my_edits(verify_blocks(ai_wrong, "fr"), ai_wrong, first_version(ai_wrong), verify_blocks(first_version(ai_wrong), "fr"), null);
  assert.equal(summarize_checks(marked_ai).mismatch, 1);
});

test("다른 열에 들어간 값: 같은 칸이 고칠 곳에 이미 나오면 고칠 곳 수에 한 번 더 세지 않는다", () => {
  const source = ["Test item\tSpecification\tResult", "Lead (Pb)\t≤ 0.2 mg/kg\t0.05 mg/kg"].join("\n");
  const blocks: DocBlock[] = [{ id: "tb", kind: "table", rows: [
    { header: true, cells: [c("Test item", "Paramètre"), c("Specification", "Spécification"), c("Result", "Résultat")] },
    { cells: [c("Lead (Pb)", "Plomb (Pb)"), c("0.05 mg/kg"), c("≤ 0.2 mg/kg")] },
  ] }];
  const check = check_against_source(source, blocks, false, true);
  assert.equal(check.count, check.fixes.length);
});

test("값 열 맞추기: 번역에서 한 줄의 값을 지워도 원문이 '이름<탭>값'이면 묶음이 갈리지 않는다", () => {
  const line = (id: string, source: string, target: string): DocBlock => ({ id, kind: "paragraph", source, target });
  const blocks: DocBlock[] = [
    line("a", "Product\tRamen 120 g", "Produit\tRamen 120 g"),
    line("b", "Batch No.\tSF-RM-260709-13", "N° de lot"),
    line("c", "Production Date\t2026-07-09", "Date de production\t2026-07-09"),
    line("d", "Expiry Date\t2027-01-08", "Date de péremption\t2027-01-08"),
  ];
  assert.deepEqual(label_groups(blocks), [["a", "b", "c", "d"]]);
});

test("값 없는 서명·직인 이름표 줄만 서명 이름표로 본다 (소제목·굵게 안 함)", () => {
  for (const yes of ["Signature et cachet :", "Signature and stamp:", "Signature / Stamp", "서명:", "签名/印章：", "Firma y sello: ______", "Chữ ký và con dấu:"]) assert.equal(signature_label_line(yes), true, yes);
  for (const no of ["Conclusion : conforme.", "Approuvé par : L. Aubel", "Signature : L. Aubel", "Storage: at room temperature", "Results", ""]) assert.equal(signature_label_line(no), false, no);
});
