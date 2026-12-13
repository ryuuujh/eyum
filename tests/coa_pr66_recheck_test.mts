// PR #66 재검토 (2026-12-13): ① 항목 번호가 다른 항목에도 붙거나 번역문에서 빠짐 ② 문서 화면에서 부호·단위를 나누어도 '모두 일치'.
// 01~06과 대조 A~E는 검토자가 보낸 재현 시험 그대로이고, 그 아래는 같은 종류의 다른 경우. 지어낸 글만 쓴다 (실제 AI·DB 없음)
import assert from "node:assert/strict";
import test from "node:test";

import { align_tables_to_source, check_against_source, verify_blocks, with_ai_baseline, with_label_tabs, with_list_numbers, with_signature_lines, without_signature_kind, type DocBlock } from "../src/features/certificates/coa_document.ts";
import { blocks_html, blocks_xml } from "../src/features/certificates/coa_export.ts";
import { apply_preview_edit, key_edit, only_moved } from "../src/features/certificates/coa_preview_edit.ts";

const line = (id: string, source: string, target: string, kind = "paragraph") => ({ id, kind, source, target }) as DocBlock;
type Line = Extract<DocBlock, { target: string }>;

function prepare(original: string, rows: DocBlock[], lang = "en") {
  const numbered = with_list_numbers(align_tables_to_source(rows, original), original);
  return with_ai_baseline(with_label_tabs(with_signature_lines(without_signature_kind(numbered, lang), original))) as Line[];
}
const pairs = (blocks: DocBlock[]) => (blocks as Line[]).map((block) => [block.source, block.target]);

test("01. 번호가 앞줄에 이미 있으면 같은 문장이 반복되어도 뒷줄에는 붙이지 않는다", () => {
  const rows = [line("b1", "1. 해당 없음", "1. Not applicable"), line("b2", "해당 없음", "Not applicable")];
  assert.deepEqual(pairs(prepare("1. 해당 없음\n해당 없음", rows)), pairs(rows));
});

test("02. 줄바꿈된 첫 항목의 앞부분이 다음 줄과 같아도 다음 항목에 번호를 복사하지 않는다", () => {
  const rows = [line("b1", "3. Test results for sodium", "3. 나트륨 시험 결과"), line("b2", "Test results for iron", "철 시험 결과")];
  const result = prepare("3. Test results for\nsodium\nTest results for iron", rows, "ko");
  assert.deepEqual(pairs(result), pairs(rows));
  assert.equal((blocks_html(result, "ko").match(/3\. /g) ?? []).length, 1);
  assert.equal((blocks_xml(result, "ko", []).match(/3\. /g) ?? []).length, 1);
});

test("03. 항목 번호 1. 과 수치 1.5를 구별한다", () => {
  const [result] = prepare("1. 1.5 mg/kg 이하", [line("b1", "1.5 mg/kg 이하", "1.5 mg/kg or less", "bullet")]);
  assert.deepEqual([result.source, result.target], ["1. 1.5 mg/kg 이하", "1. 1.5 mg/kg or less"]);
});

test("04. 원문 쪽에만 번호가 남은 경우 번역문에도 같은 번호를 한 번 넣는다", () => {
  const [result] = prepare("2) 시료를 보관합니다.", [line("b1", "2) 시료를 보관합니다.", "Store the sample.", "bullet")]);
  assert.deepEqual([result.kind, result.source, result.target], ["paragraph", "2) 시료를 보관합니다.", "2) Store the sample."]);
});

test("대조 A. 실제로 번호가 빠진 한 줄은 문단으로 정상 복원", () => {
  const [result] = prepare("1. 시료를 보관합니다.", [line("b1", "시료를 보관합니다.", "Store the sample.", "bullet")]);
  assert.deepEqual([result.kind, result.source, result.target], ["paragraph", "1. 시료를 보관합니다.", "1. Store the sample."]);
});

test("대조 B. 줄바꿈된 한 항목에서만 번호가 빠졌을 때는 복원", () => {
  const [result] = prepare("3. Test results for\nsodium", [line("b1", "Test results for sodium", "나트륨 시험 결과", "bullet")], "ko");
  assert.deepEqual([result.kind, result.target], ["paragraph", "3. 나트륨 시험 결과"]);
});

test("대조 C. 원본에 서로 다른 번호로 같은 글이 있으면 임의로 고르지 않는다", () => {
  const rows = [line("b1", "해당 없음", "Not applicable", "bullet"), line("b2", "해당 없음", "Not applicable", "bullet")];
  assert.deepEqual(with_list_numbers(rows, "1. 해당 없음\n2. 해당 없음"), rows);
});

// ---- 번호: 같은 종류의 다른 경우 ----
test("번호: 둘 다 번호가 빠졌어도 줄바꿈된 항목은 이어진 줄까지 똑같은 칸에만 되돌린다", () => {
  const rows = [line("b1", "Test results for sodium", "나트륨 시험 결과", "bullet"), line("b2", "Test results for iron", "철 시험 결과", "bullet")];
  const out = with_list_numbers(rows, "3. Test results for\nsodium\nTest results for iron") as Line[];
  assert.deepEqual(out.map((block) => block.target), ["3. 나트륨 시험 결과", "철 시험 결과"]);
});

test("번호: 번호 줄 하나는 한 칸에만 — 번호가 차례로 있는 같은 글 세 줄은 저마다 제 번호", () => {
  const rows = [line("b1", "1. 해당 없음", "1. N/A"), line("b2", "2. 해당 없음", "N/A", "bullet"), line("b3", "해당 없음", "N/A", "bullet")];
  const out = with_list_numbers(rows, "1. 해당 없음\n2. 해당 없음\n해당 없음") as Line[];
  assert.deepEqual(out.map((block) => block.target), ["1. N/A", "2. N/A", "N/A"]);
  assert.equal(out[2].source, "해당 없음");
});

test("번호: AI가 원문의 번호 모양을 바꿔 적어도(1. → 1)) 그 칸의 줄로 보고 다음 칸에 복사하지 않는다", () => {
  const rows = [line("b1", "1) 해당 없음", "1) N/A"), line("b2", "해당 없음", "N/A")];
  assert.deepEqual(with_list_numbers(rows, "1. 해당 없음\n해당 없음"), rows);
});

test("번호: 번역문이 이미 번호로 시작하면 겹쳐 붙이지 않고, 빈 번역문에는 붙이지 않는다", () => {
  const out = with_list_numbers([line("b1", "2) 시료를 보관합니다.", "2. Store the sample.", "bullet"), line("b2", "3) 시료를 버립니다.", "", "bullet")], "2) 시료를 보관합니다.\n3) 시료를 버립니다.") as Line[];
  assert.deepEqual(out.map((block) => block.target), ["2. Store the sample.", ""]);
});

test("번호: 수치로 시작하는 줄(1.5 mg/kg)은 번호 줄이 아니다 — 원본에 번호가 없으면 그대로", () => {
  const rows = [line("b1", "1.5 mg/kg 이하", "1.5 mg/kg or less", "bullet")];
  assert.deepEqual(with_list_numbers(rows, "1.5 mg/kg 이하"), rows);
});

// ---- 문서 화면의 Enter·Spacebar ----
// 2026-12-13 담당자 결정으로 기준이 바뀌었다: 문서 화면은 글자를 못 바꾸고 담당자가 의도해 위치를 잡는 곳이라 Enter(줄 나눔)는 값 가운데서도 받는다
// (검사는 글자만 있는 글을 본다). 그래서 검토자가 보낸 05·06·대조 D는 '막는다'가 아니라 '받되 글자·검사 결과는 그대로'를 확인한다. 빈칸은 지금처럼 값 안에 넣지 못한다
function typed(original: string, offset: number, key: "Enter" | " " = "Enter") {
  const blocks = with_ai_baseline([line("n", original, original)]);
  const pressed = key_edit(key, { text: original, start: offset, end: offset, lines: 0, next_lines: 0, in_cell: false, pad: null });
  // 줄 가운데 Spacebar는 브라우저가 넣는다(native) — 넣은 뒤의 글을 화면이 commit에 넘기는 것과 같게 만든다
  const edit = pressed.kind === "native" && key === " " ? { kind: "text" as const, text: `${original.slice(0, offset)} ${original.slice(offset)}`, caret: offset + 1 } : pressed;
  if (edit.kind !== "text" || !only_moved(original, edit.text)) return { blocked: true as const };
  const next = apply_preview_edit(blocks, { id: "n", cell: null }, edit, true)?.blocks as Line[] | undefined;
  if (!next || next[0].target === original) return { blocked: true as const };
  return { blocked: false as const, after: next[0].target, counts: check_against_source(original, next).count, problems: [...verify_blocks(next, "en").values()].flat().map((issue) => issue.kind) };
}

for (const [label, before, offset] of [
  ["05. 온도 부호와 숫자 사이 Enter", "Store at -18°C", 10],
  ["06. 단위 mg/kg 안에서 Enter", "Limit 0.5 mg/kg", 11],
] as const) {
  test(`${label}: 줄은 나뉘고 글자·검사 결과는 그대로 (담당자 결정으로 막지 않음)`, () => {
    const out = typed(before, offset);
    assert.ok(!out.blocked);
    assert.equal(out.after.replace(/\n/g, ""), before);
    assert.equal(out.counts, 0);
    assert.deepEqual(out.problems, []);
  });
}

test("대조 D. 12의 두 숫자 사이 Enter도 받는다 (담당자 결정), 빈칸은 막힌다", () => {
  const out = typed("Check 12 mg/kg", 7);
  assert.ok(!out.blocked);
  assert.equal(out.after, "Check 1\n2 mg/kg");
  assert.deepEqual([out.counts, out.problems], [0, []]);
  assert.equal(typed("Check 12 mg/kg", 7, " ").blocked, true);
});

test("대조 E. 일반적인 단어 사이의 줄바꿈은 허용한다", () => {
  const out = typed("Store at -18°C", 6);
  assert.ok(!out.blocked);
  assert.equal(out.counts, 0);
  assert.deepEqual(out.problems, []);
});

test("문서 화면: 값 토막 안과 값 짝 사이에서도 줄은 나눌 수 있다 (담당자 결정), 빈칸은 넣을 수 없다", () => {
  const at = (text: string, mark: string) => text.indexOf(mark) + mark.length;
  const blocked = (text: string, after: string, key: "Enter" | " " = "Enter") => typed(text, at(text, after), key).blocked;
  for (const [text, after] of [["Store at -18°C", "-18"], ["Limit 0.5 mg/kg", "mg"], ["Limit 0.5 mg/kg", "0.5 "], ["Limit ≤ 0.2 mg/kg", "≤ "], ["Result 480 mg ± 24", "± "], ["Moisture 12 %", "12 "], ["Sodium 480 mg", "480 "], ["Sodium 480 mg", "480 m"], ["Lot 5JN09JSEZ01", "5JN"], ["Date [2025-06-09]", "2025-"]] as const) {
    const out = typed(text, at(text, after));
    assert.ok(!out.blocked, `${text} / ${after} 뒤 Enter`);
    assert.deepEqual([out.after.replace(/\n/g, ""), out.counts, out.problems], [text, 0, []], `${text} / ${after} 뒤 Enter`);
  }
  assert.equal(blocked("Limit 0.5 mg/kg", "0.5 m", " "), true, "단위 안 빈칸");
  assert.equal(blocked("Store at -18°C", "-", " "), true, "부호 뒤 빈칸");
  assert.equal(blocked("Lot 5JN09JSEZ01", "5JN", " "), true, "로트 번호 안 빈칸");
});

test("문서 화면: 값 사이·보통 글의 줄 나눔과 빈칸은 그대로 된다", () => {
  const at = (text: string, mark: string) => text.indexOf(mark) + mark.length;
  const free = (text: string, after: string, key: "Enter" | " " = "Enter") => {
    const out = typed(text, at(text, after), key);
    return !out.blocked && out.counts === 0 && out.problems.length === 0;
  };
  assert.equal(free("Limit 0.5 mg/kg max", "mg/kg "), true, "값 뒤");
  assert.equal(free("Limit 0.5 mg/kg", "Limit "), true, "값 앞");
  assert.equal(free("Result 480 mg ± 24", "mg "), true, "값과 ± 사이");
  assert.equal(free("Lot 12 is conform to the standard", "12 "), true, "숫자 뒤 보통 낱말");
  assert.equal(free("Fabricant : Hyeyum, 160, Hyanggyo-ro", "Hyeyum, "), true);
  assert.equal(free("Fabricant : Hyeyum, 160, Hyanggyo-ro", "Fabri"), true, "보통 낱말 안");
  assert.equal(free("Limit ≤ 0.2 mg/kg", "≤", " "), true, "값 짝 사이에 빈칸 더하기");
  assert.equal(free("Limit 0.5 mg/kg", "0.5", " "), true, "숫자와 단위 사이에 빈칸 더하기");
});

test("번역문 수정 화면에서 값을 나눈 것은 띄어쓰기 고침으로 넘기지 않고 '처음 번역과 다름'으로 알린다", () => {
  const edited = (first: string, now: string) => [...verify_blocks(with_ai_baseline([line("n", first, first)]).map((block) => ({ ...block, target: now }) as DocBlock), "en").values()].flat().filter((issue) => issue.kind === "edited").length;
  assert.equal(edited("Store at -18°C", "Store at -\n18°C"), 1);
  assert.equal(edited("Limit 0.5 mg/kg", "Limit 0.5 m\ng/kg"), 1);
  assert.equal(edited("Limit ≤ 0.2 mg/kg", "Limit ≤\n0.2 mg/kg"), 1);
  assert.equal(edited("Store at -18°C", "Store\nat -18°C"), 0, "보통 줄 나눔");
});

// ---- 두 번째 재검토 ②: 소제목과 본문이 같은 문구로 시작하면 소제목 번호가 본문에도 붙음 ----
test("소제목과 같은 문구로 시작하는 본문에는 소제목 번호를 붙이지 않는다 (소제목에 번호가 있을 때)", () => {
  const rows = [line("h1", "1. Storage conditions", "1. 보관 조건", "heading"), line("b1", "Storage conditions must be kept below -18°C at all times.", "보관 조건은 항상 -18°C 이하로 유지해야 합니다.")];
  const result = prepare("1. Storage conditions\nStorage conditions must be kept below -18°C at all times.", rows, "ko");
  assert.deepEqual(pairs(result), pairs(rows));
  assert.equal((blocks_html(result, "ko").match(/1\. /g) ?? []).length, 1);
});

test("소제목 칸에 번호가 빠져 있어도 본문에 그 번호를 붙이지 않는다", () => {
  const rows = [line("h1", "Storage conditions", "보관 조건", "heading"), line("b1", "Storage conditions must be kept below -18°C at all times.", "보관 조건은 항상 -18°C 이하로 유지해야 합니다.")];
  const result = prepare("1. Storage conditions\nStorage conditions must be kept below -18°C at all times.", rows, "ko");
  assert.deepEqual(pairs(result).slice(1), pairs(rows).slice(1));
});

test("소제목 칸이 없어도(표 칸·빠진 줄) 원본에 본문 줄이 따로 있으면 번호를 붙이지 않는다 (쪽 너비에서 바뀐 본문 줄 포함)", () => {
  const rows = [line("b1", "Storage conditions must be kept below -18°C at all times.", "보관 조건은 항상 -18°C 이하로 유지해야 합니다.")];
  for (const original of ["1. Storage conditions\nStorage conditions must be kept below -18°C at all times.", "1. Storage conditions\nStorage conditions must be kept\nbelow -18°C at all times."]) assert.deepEqual(pairs(prepare(original, rows, "ko")), pairs(rows));
});

test("번호 줄이 쪽 너비에서 바뀐 항목은 지금처럼 번호를 되돌린다 (본문 줄이 따로 없을 때)", () => {
  const [result] = prepare("2. Keep the product frozen and\ndo not refreeze after thawing.", [line("b1", "Keep the product frozen and do not refreeze after thawing.", "제품을 냉동 보관하고 해동 후 다시 얼리지 마십시오.", "bullet")], "ko");
  assert.deepEqual([result.source, result.target], ["2. Keep the product frozen and do not refreeze after thawing.", "2. 제품을 냉동 보관하고 해동 후 다시 얼리지 마십시오."]);
});

// ---- 세 번째 재검토 ②: Enter → Spacebar → 줄 지우기로 값 안에 빈칸이 남음 ----
// 문서 화면은 글자만 있는 글(plain)과 견준다 — 여러 번에 나눠 눌러도 닿을 수 없어야 하는 글들
test("값 안에 빈칸·탭이 남는 글은 어떤 순서로 눌러도 받지 않는다", () => {
  for (const [plain, steps] of [
    ["12", ["1\n 2", "1 \n2", "1 2", "1\n\t2", "1\t2"]],
    ["-18°C", ["-\n 18°C", "- 18°C"]],
    ["mg/kg", ["mg\n /kg", "mg /kg"]],
    ["480 mg", ["480 m\n g", "480 m g"]],
    ["0.05 %", ["0.\n 05 %", "0. 05 %"]],
    ["Lot 5JN09JSEZ01", ["Lot 5JN\n 09JSEZ01", "Lot 5JN 09JSEZ01"]],
    ["1 000 mg", ["1000 mg", "1\n000 mg".replace("\n", "")]],
  ] as const) for (const after of steps) assert.equal(only_moved(plain, after), false, `${JSON.stringify(plain)} → ${JSON.stringify(after)}`);
});

test("담당자가 넣은 줄 나눔은 값 가운데서도 넣고 되돌릴 수 있다", () => {
  for (const [plain, after] of [["12", "1\n2"], ["12", "1\n\n2"], ["12", "12"], ["-18°C", "-\n18°C"], ["0.5 mg/kg", "0.5\nmg/kg"], ["0.5 mg/kg", "0.5 \nmg/kg"], ["0.5 mg/kg", "0.5\n mg/kg"], ["Test Manager", "Test\n  Manager"], ["a\nb", "a\n    b"]] as const) assert.equal(only_moved(plain, after), true, `${JSON.stringify(plain)} → ${JSON.stringify(after)}`);
});

test("원래 줄 나눔으로 떨어져 있던 값을 붙이는 것은 받지 않는다 (PR #69 검토 — 출력에 1234로 나가는데 모두 일치였음)", () => {
  for (const [plain, after] of [["12\n34", "1234"], ["0.5\n0.2 mg/kg", "0.50.2 mg/kg"], ["Lot\n5JN09", "Lot5JN09"], ["2025-06-09\n2026-10-08", "2025-06-092026-10-08"], ["Limit\n0.5 mg/kg", "Limit0.5 mg/kg"], ["-18°C\n12", "-18°C12"]] as const)
    assert.equal(only_moved(plain, after), false, `${JSON.stringify(plain)} → ${JSON.stringify(after)}`);
  // 빈칸으로 떨어져 있던 숫자를 붙이는 것도 지금처럼 받지 않는다
  assert.equal(only_moved("12 34", "1234"), false);
});

test("원래 줄 나눔을 빈칸으로 바꾸거나 숫자 없는 낱말끼리 붙이는 것, 담당자가 넣은 줄 나눔을 되돌리는 것은 받는다", () => {
  for (const [plain, after] of [["12\n34", "12 34"], ["12\n34", "12\n\n34"], ["Store\nat", "Storeat"], ["Store\nat", "Store at"], ["12", "12"], ["1234", "1234"]] as const)
    assert.equal(only_moved(plain, after), true, `${JSON.stringify(plain)} → ${JSON.stringify(after)}`);
  // 담당자가 넣은 줄 나눔: 글자만 있는 글(plain)과 견주므로 넣었다가 되돌리면 처음 글 그대로
  assert.equal(only_moved("1234", "12\n34"), true, "숫자 가운데 줄 나눔 넣기");
  assert.equal(only_moved("1234", "1234"), true, "넣은 줄 나눔 되돌리기");
  assert.equal(only_moved("12\n34", "12\n3\n4"), true, "원래 두 줄인 값 가운데에 줄 나눔 더 넣기");
});

test("문서 화면에서 값 가운데를 나눈 칸은 검수 화면에서 글자를 고쳐도 줄 나눔이 남는다", async () => {
  const { plain_view, with_layout } = await import("../src/features/certificates/coa_document.ts");
  const stored = [{ ...line("b1", "보관 -18°C", "Store at -\n18°C"), plain_target: "Store at -18°C" } as DocBlock];
  const view = plain_view(stored);
  const out = with_layout(stored, [{ ...view[0], target: "Keep at -18°C" } as DocBlock]) as Line[];
  assert.equal(out[0].target, "Keep at -\n18°C");
});
