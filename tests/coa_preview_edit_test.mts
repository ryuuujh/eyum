// 2026-12-13: 문서 미리보기에서 글·자리 고치기 — 키 규칙과 문서 바꾸기 (화면 없이 규칙만).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apply_preview_edit, caret_offset, caret_point, key_edit, linear_text, only_moved, pad_spaces, place_lines, place_text, shown_cell, shown_index, shown_prefix, space_hidden, tone_place, type CharBox, type EditNode, type KeyState } from "../src/features/certificates/coa_preview_edit.ts";
import { space_lines_max, type DocBlock } from "../src/features/certificates/coa_document.ts";

const text = (value: string): EditNode => ({ nodeType: 3, nodeName: "#text", nodeValue: value, childNodes: [] });
const el = (name: string, ...kids: EditNode[]): EditNode => ({ nodeType: 1, nodeName: name, nodeValue: null, childNodes: kids });

const para = (id: string, target: string, more: Record<string, unknown> = {}) => ({ id, kind: "paragraph", source: "", target, ...more }) as DocBlock;
const state = (more: Partial<KeyState>): KeyState => ({ text: "abc", start: 0, end: 0, lines: 0, next_lines: 0, in_cell: false, pad: null, ...more });

test("틀 안 글 읽기: <br>은 줄바꿈, 굵은 이름도 이어서, 그림·펜 획은 글이 아니다", () => {
  const p = el("P", el("B", text("Name: ")), text("Kim"), el("BR"), text("  Seoul"), el("IMG"), el("svg", text("x")));
  assert.equal(linear_text(p), "Name: Kim\n  Seoul");
});

test("왼쪽·오른쪽 끝으로 나뉜 줄: 두 토막 사이를 탭 한 글자로 읽고, 커서 자리도 탭을 센다 (2026-12-14)", () => {
  // print_html: <p class="right_line"><span>왼쪽</span><span>오른쪽</span></p> — 저장된 글은 '왼쪽\t오른쪽'
  const left = text("Lab");
  const right = text("No 1");
  const p = { ...el("P", el("SPAN", left), el("SPAN", right), el("svg", text("x"))), className: "right_line" } as EditNode;
  assert.equal(linear_text(p), "Lab\tNo 1");
  assert.equal(caret_offset(p, left, 3), 3, "왼쪽 토막 끝 = 탭 앞");
  assert.equal(caret_offset(p, right, 0), 4, "오른쪽 토막 앞 = 탭 뒤");
  assert.equal(caret_offset(p, right, 4), 8);
  assert.equal(caret_offset(p, p, 1), 3, "첫 토막 뒤 (탭 앞)");
  assert.equal(caret_offset(p, p, 2), 8, "둘째 토막 뒤 (탭 포함)");
  assert.deepEqual(caret_point(p, 3), { node: left, offset: 3 }, "탭 앞은 왼쪽 끝에");
  assert.deepEqual(caret_point(p, 4), { node: right, offset: 0 });
  assert.deepEqual(caret_point(p, 6), { node: right, offset: 2 });
  // 왼쪽 가운데서 Enter로 나눈 뒤(<br>)도 같다
  const a = text("La");
  const b = text("b");
  const r = text("No");
  const broken = { ...el("P", el("SPAN", a, el("BR"), b), el("SPAN", r)), className: "right_line" } as EditNode;
  assert.equal(linear_text(broken), "La\nb\tNo");
  assert.equal(caret_offset(broken, r, 1), 6);
  assert.deepEqual(caret_point(broken, 6), { node: r, offset: 1 });
  // 왼쪽이 빈 줄: 탭 앞 커서는 빈 왼쪽 토막에
  const empty = el("SPAN");
  const solo = { ...el("P", empty, el("SPAN", text("No"))), className: "right_line" } as EditNode;
  assert.equal(linear_text(solo), "\tNo");
  assert.deepEqual(caret_point(solo, 0), { node: empty, offset: 0 });
  // 이름이 같아도 나뉜 줄이 아닌 단락은 탭을 넣지 않는다
  assert.equal(linear_text({ ...el("P", el("SPAN", text("a")), el("SPAN", text("b"))), className: "label_line" } as EditNode), "ab");
});

test("커서 자리 세기와 놓기는 서로 반대다 (글 노드 안·줄바꿈 앞뒤·끝)", () => {
  const bold = text("ab");
  const tail = text("cd");
  const last = text("ef");
  const p = el("P", el("B", bold), tail, el("BR"), last);
  assert.equal(caret_offset(p, bold, 1), 1);
  assert.equal(caret_offset(p, tail, 2), 4);
  assert.equal(caret_offset(p, p, 3), 5, "줄바꿈 바로 뒤 (요소 안 셋째 자식 뒤)");
  assert.equal(caret_offset(p, last, 2), 7);
  assert.equal(caret_offset(p, text("밖"), 0), null);
  assert.deepEqual(caret_point(p, 1), { node: bold, offset: 1 });
  assert.deepEqual(caret_point(p, 4), { node: tail, offset: 2 });
  assert.deepEqual(caret_point(p, 5), { node: last, offset: 0 });
  assert.deepEqual(caret_point(p, 99), { node: p, offset: 4 }, "글보다 크면 맨 끝");
  for (let at = 0; at <= 7; at += 1) {
    const point = caret_point(p, at);
    assert.equal(caret_offset(p, point.node, point.offset), at);
  }
});

test("줄바꿈으로 끝나는 글·빈 줄에서도 커서 자리가 맞는다", () => {
  const first = text("a");
  const p = el("P", first, el("BR"), el("BR"));
  assert.equal(linear_text(p), "a\n\n");
  assert.deepEqual(caret_point(p, 2), { node: p, offset: 2 });
  assert.equal(caret_offset(p, p, 2), 2);
  const empty = el("P");
  assert.deepEqual(caret_point(empty, 0), { node: empty, offset: 0 });
});

test("Enter: 줄 맨 앞이면 위에 빈 줄, 맨 끝이면 아래 줄을 밀고, 가운데면 줄을 나눈다", () => {
  assert.deepEqual(key_edit("Enter", state({ lines: 2 })), { kind: "space", lines: 3 });
  assert.deepEqual(key_edit("Enter", state({ start: 3, end: 3, next_lines: 1 })), { kind: "next_space", lines: 2 });
  assert.deepEqual(key_edit("Enter", state({ start: 1, end: 1 })), { kind: "text", text: "a\nbc", caret: 2 });
  assert.deepEqual(key_edit("Enter", state({ start: 1, end: 2 })), { kind: "text", text: "a\nc", caret: 2 }, "고른 글은 줄바꿈으로 바뀐다");
});

test("Enter: 빈 줄 최대 줄 수·아래 칸이 없을 때는 아무것도 하지 않는다", () => {
  assert.deepEqual(key_edit("Enter", state({ lines: space_lines_max })), { kind: "stop" });
  assert.deepEqual(key_edit("Enter", state({ start: 3, end: 3, next_lines: null })), { kind: "stop" });
  assert.deepEqual(key_edit("Enter", state({ start: 3, end: 3, next_lines: space_lines_max })), { kind: "stop" });
});

test("표 칸 안 Enter는 늘 칸 안 줄바꿈 (칸 사이 빈 줄을 건드리지 않는다)", () => {
  assert.deepEqual(key_edit("Enter", state({ in_cell: true, lines: 2 })), { kind: "text", text: "\nabc", caret: 1 });
  assert.deepEqual(key_edit("Backspace", state({ in_cell: true, lines: 2 })), { kind: "stop" });
  assert.deepEqual(key_edit("Delete", state({ in_cell: true, start: 3, end: 3, next_lines: 2 })), { kind: "stop" });
});

test("Backspace: 줄 맨 앞에서 위 빈 줄을 하나 지우고, 지울 것이 없으면 멈춘다. 그 밖에는 글자 지우기", () => {
  assert.deepEqual(key_edit("Backspace", state({ lines: 2 })), { kind: "space", lines: 1 });
  assert.deepEqual(key_edit("Backspace", state({})), { kind: "stop" });
  assert.deepEqual(key_edit("Backspace", state({ start: 2, end: 2, lines: 2 })), { kind: "native" });
  assert.deepEqual(key_edit("Backspace", state({ start: 0, end: 2, lines: 2 })), { kind: "native" }, "고른 글은 브라우저가 지운다");
});

test("정렬된 줄 맨 앞: Backspace는 정렬을 풀고 한 칸 당기고, Spacebar는 정렬을 풀고 한 칸 민다", () => {
  assert.deepEqual(key_edit("Backspace", state({ pad: 10, lines: 2 })), { kind: "text", text: `${" ".repeat(9)}abc`, caret: 9, unalign: true }, "위 빈 줄보다 정렬 풀기가 먼저");
  assert.deepEqual(key_edit("Backspace", state({ pad: 1 })), { kind: "text", text: "abc", caret: 0, unalign: true });
  assert.deepEqual(key_edit(" ", state({ pad: 10 })), { kind: "text", text: `${" ".repeat(11)}abc`, caret: 11, unalign: true });
  assert.deepEqual(key_edit(" ", state({})), { kind: "native" }, "왼쪽 정렬 줄은 빈칸이 그대로 민다");
  assert.deepEqual(key_edit(" ", state({ pad: 10, start: 2, end: 2 })), { kind: "native" });
});

test("Delete: 줄 맨 끝에서 아래 줄 위 빈 줄을 하나 지운다", () => {
  assert.deepEqual(key_edit("Delete", state({ start: 3, end: 3, next_lines: 2 })), { kind: "next_space", lines: 1 });
  assert.deepEqual(key_edit("Delete", state({ start: 3, end: 3, next_lines: 0 })), { kind: "stop" });
  assert.deepEqual(key_edit("Delete", state({ start: 1, end: 1, next_lines: 2 })), { kind: "native" });
});

test("Tab은 탭 글자를 넣는다", () => {
  assert.deepEqual(key_edit("Tab", state({ start: 1, end: 2 })), { kind: "text", text: "a\tc", caret: 2 });
});

test("앞 여백 빈칸 수: 가운데는 여백의 절반, 오른쪽은 전부. 칸을 채운 글·한 칸보다 작은 여백은 없음", () => {
  assert.equal(pad_spaces(100, 500, 4, "right"), 100);
  assert.equal(pad_spaces(100, 500, 4, "center"), 50);
  assert.equal(pad_spaces(500, 500, 4, "right"), null);
  assert.equal(pad_spaces(499, 500, 4, "right"), null);
  assert.equal(pad_spaces(100, 500, 0, "right"), null);
});

test("글 바꾸기: 문단 글만 바뀌고 되돌리기 묶음 이름은 편집 화면과 같다", () => {
  const blocks = [para("a", "one"), para("b", "two", { align: "right" })];
  const out = apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "text", text: "  one", caret: 2 });
  assert.deepEqual(out, { blocks: [para("a", "  one"), blocks[1]], merge: "text:a" });
  assert.equal(apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "text", text: "one", caret: 0 }), null, "같은 글이면 바꾸지 않는다");
  assert.equal(apply_preview_edit(blocks, { id: "없음", cell: null }, { kind: "text", text: "x", caret: 0 }), null);
});

test("정렬 풀기: 문단은 정렬을 지우고, 제목은 왼쪽으로 적어 둔다. 정렬된 줄을 다 지워도 정렬이 풀린다", () => {
  const blocks = [para("a", "sign", { align: "right" }), { id: "t", kind: "title", source: "", target: "Title" } as DocBlock, para("c", "x", { align: "center", tab_right: true })];
  const one = apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "text", text: "   sign", caret: 3, unalign: true });
  assert.deepEqual(one?.blocks[0], para("a", "   sign"));
  const two = apply_preview_edit(blocks, { id: "t", cell: null }, { kind: "text", text: "  Title", caret: 2, unalign: true });
  assert.deepEqual(two?.blocks[1], { id: "t", kind: "title", source: "", target: "  Title", align: "left" });
  const three = apply_preview_edit([para("d", "x", { align: "center" })], { id: "d", cell: null }, { kind: "text", text: "", caret: 0 });
  assert.deepEqual(three?.blocks[0], para("d", ""));
});

test("빈 줄 바꾸기: 이 칸 위·아래 칸 위, 0줄이면 기록을 지운다. 글은 그대로", () => {
  const blocks = [para("a", "one", { space_before: 1 }), para("b", "two", { space_before: 1 })];
  assert.deepEqual(apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "space", lines: 2 })?.blocks, [para("a", "one", { space_before: 2 }), blocks[1]]);
  assert.deepEqual(apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "space", lines: 0 })?.blocks, [para("a", "one"), blocks[1]]);
  const next = apply_preview_edit(blocks, { id: "a", cell: null }, { kind: "next_space", lines: 0 });
  assert.deepEqual(next?.blocks, [blocks[0], para("b", "two")]);
  assert.equal(next?.merge, undefined, "빈 줄은 한 번에 한 단계씩 되돌린다");
  assert.equal(apply_preview_edit(blocks, { id: "b", cell: null }, { kind: "next_space", lines: 1 }), null, "아래 칸이 없으면 바꾸지 않는다");
  assert.deepEqual(place_lines(blocks, "a"), { lines: 1, next_lines: 1 });
  assert.deepEqual(place_lines(blocks, "b"), { lines: 1, next_lines: null });
});

const table = (): DocBlock =>
  ({
    id: "t",
    kind: "table",
    align: "center",
    rows: [
      { header: true, cells: [{ source: "", target: "Item" }, { source: "", target: "", merge: "left" }, { source: "", target: "Result" }] },
      { header: false, cells: [{ source: "", target: "pH" }, { source: "", target: "6.5" }, { source: "", target: "Pass" }] },
    ],
  }) as DocBlock;

test("표 칸: 합쳐져 가려진 칸은 건너뛰고 화면의 칸과 저장된 열을 맞춘다", () => {
  const block = table();
  assert.equal(shown_cell(block, 0, 0), 0);
  assert.equal(shown_cell(block, 0, 1), 2, "첫 행은 둘째 칸이 가려져 화면의 둘째 칸 = 저장된 셋째 열");
  assert.equal(shown_cell(block, 0, 2), null);
  assert.equal(shown_cell(block, 1, 1), 1);
  assert.equal(shown_index(block, 0, 2), 1);
  assert.equal(shown_index(block, 0, 1), -1);
  assert.equal(shown_index(block, 1, 2), 2);
  assert.equal(shown_cell(para("a", "x"), 0, 0), null);
});

test("표 칸 글 바꾸기와 정렬 풀기 (그 칸만 왼쪽)", () => {
  const blocks = [table()];
  assert.equal(place_text(blocks, { id: "t", cell: { r: 1, c: 1 } }), "6.5");
  assert.equal(place_text(blocks, { id: "t", cell: null }), null);
  const out = apply_preview_edit(blocks, { id: "t", cell: { r: 1, c: 1 } }, { kind: "text", text: "  6.5", caret: 2, unalign: true });
  assert.equal(out?.merge, "cell:t:1:1");
  const next = out?.blocks[0];
  assert.ok(next?.kind === "table");
  assert.deepEqual(next.rows[1].cells[1], { source: "", target: "  6.5", align: "left" });
  assert.deepEqual(next.rows[1].cells[0], { source: "", target: "pH" });
});

test("글머리 기호 줄만 미리보기에 '• '가 붙는다", () => {
  assert.equal(shown_prefix({ id: "b", kind: "bullet", source: "", target: "x" } as DocBlock), "• ");
  assert.equal(shown_prefix(para("a", "x")), "");
});

test("화면 연결: 틀은 문서를 한 번만 읽고(srcDoc 속성 없음), 고칠 수 있을 때만 마우스를 받는다", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(panes, /srcDoc=\{html\}/, "srcDoc 속성으로 두면 글을 고칠 때마다 틀을 다시 읽어 커서를 잃는다");
  assert.match(panes, /function SheetFrame\(/);
  assert.match(panes, /data-edit=\{on_change \? "" : undefined\}/);
  assert.match(panes, /key_edit\(key, \{/);
  assert.match(panes, /on_change\?\.\(out\.blocks, out\.merge\)/);
  const css = readFileSync(new URL("../src/features/certificates/coa.module.css", import.meta.url), "utf8");
  assert.match(css, /\.print_sheet iframe\[data-edit\] \{\s+pointer-events: auto;/);
  assert.match(css, /\.print_preview\[data-dragging\] iframe \{\s+pointer-events: none;/);
});

// ---- 2026-12-13: 문서 미리보기가 첫 화면 — 미리보기에서는 자리만, 대조 색은 미리보기에도 ----
test("자리만 옮기기: 줄 앞 빈칸·탭과 글 앞뒤 빈 줄만 바뀐 글은 받는다", () => {
  assert.equal(only_moved("Test Manager", "   Test Manager"), true);
  assert.equal(only_moved("   Test Manager", "  Test Manager"), true);
  assert.equal(only_moved("Test Manager", "\tTest Manager"), true);
  assert.equal(only_moved("a\nb", "  a\n    b"), true, "여러 줄 글은 줄마다 앞 빈칸");
  assert.equal(only_moved("6.5", "\n6.5"), true, "표 칸 맨 앞 Enter");
  assert.equal(only_moved("6.5", "6.5\n"), true, "표 칸 맨 끝 Enter");
  assert.equal(only_moved("abc", "abc"), true);
});

// 2026-12-13 담당자 요청: 미리보기에서도 줄 가운데 Spacebar·Enter·Backspace (빈칸·줄 나눔만 — 글자는 그대로)
test("자리만 옮기기: 줄 가운데·끝의 빈칸과 줄 나눔도 받는다 (넣기·지우기)", () => {
  assert.equal(only_moved("Test Manager", "Test  Manager"), true, "줄 가운데 빈칸");
  assert.equal(only_moved("Test Manager", "Test\nManager"), true, "줄 가운데 줄 나눔");
  assert.equal(only_moved("Test\nManager", "Test Manager"), true, "줄 나눔을 Backspace로 지우고 빈칸으로");
  assert.equal(only_moved("Test\nManager", "TestManager"), true, "줄 나눔 지우기");
  assert.equal(only_moved("a\nb", "a\n\nb"), true, "줄 사이 빈 줄");
  assert.equal(only_moved("abc", "abc "), true, "줄 끝 빈칸");
  assert.equal(only_moved("480mg ± 24", "480mg\n± 24"), true, "숫자 뒤에서 줄 나눔");
  assert.equal(only_moved("Lot 12 / 2026-10-08", "Lot 12 /\n2026-10-08"), true);
});

test("자리만 옮기기: 글자가 바뀌는 것, 숫자를 쪼개거나 붙이는 빈칸은 받지 않는다", () => {
  assert.equal(only_moved("0.05 %", "0.08 %"), false, "값 바꾸기");
  assert.equal(only_moved("0.05 %", "0.05 %x"), false, "글자 넣기");
  assert.equal(only_moved("0.05 %", "0.05 "), false, "글자 지우기");
  assert.equal(only_moved("12 mg", "1 2 mg"), false, "숫자 사이 빈칸 — 값이 달라진다");
  assert.equal(only_moved("12 mg", "1\n2 mg"), true, "숫자 사이 줄 나눔은 받는다 (2026-12-13 담당자 결정 — 줄 나눔은 어디서든)");
  // 견주는 글은 글자만 있는 글이다: 담당자가 넣은 줄 나눔은 그 글에 없으므로 되돌리면 처음 글과 같다 (아래 첫 줄).
  // 원래 줄 나눔으로 떨어져 있던 숫자를 붙이는 것은 값이 합쳐지므로 받지 않는다 (2026-12-14 PR #69 검토)
  assert.equal(only_moved("12 mg", "12 mg"), true, "담당자가 넣은 줄 나눔 되돌리기");
  assert.equal(only_moved("1\n2 mg", "12 mg"), false, "원래 두 줄이던 숫자 붙이기");
  assert.equal(only_moved("12 mg", "1\n 2 mg"), false, "줄 나눔에 빈칸까지 넣은 것은 아니다");
  assert.equal(only_moved("1 000 mg", "1000 mg"), false, "숫자 붙이기");
  assert.equal(only_moved("0.05 %", "0. 05 %"), false);
  assert.equal(only_moved("abc", ""), false);
});

test("자리만 옮기기: 키 규칙이 내는 자리 바꿈(정렬 풀기·앞 빈칸·줄 가운데 Enter·Tab)은 받는다", () => {
  const unalign = key_edit(" ", state({ text: "Signature", pad: 40 }));
  assert.ok(unalign.kind === "text" && only_moved("Signature", unalign.text), "정렬된 줄 맨 앞 Spacebar");
  const back = key_edit("Backspace", state({ text: "Signature", pad: 40 }));
  assert.ok(back.kind === "text" && only_moved("Signature", back.text), "정렬된 줄 맨 앞 Backspace");
  const split = key_edit("Enter", state({ text: "abc", start: 1, end: 1 }));
  assert.ok(split.kind === "text" && only_moved("abc", split.text), "줄 가운데 Enter");
  const tab = key_edit("Tab", state({ text: "abc", start: 1, end: 1 }));
  assert.ok(tab.kind === "text" && only_moved("abc", tab.text));
  const split_number = key_edit("Enter", state({ text: "12 mg", start: 1, end: 1 }));
  assert.ok(split_number.kind === "text" && only_moved("12 mg", split_number.text), "숫자 가운데 Enter도 받는다 (2026-12-13 담당자 결정)");
  // 위아래 옮기기는 글이 아니라 칸 위 빈 줄이라 늘 된다
  assert.equal(key_edit("Enter", state({ text: "abc" })).kind, "space");
});

test("대조 색 자리: 칸 id와 '표 id:행:열'만 미리보기 자리로 바꾼다", () => {
  assert.deepEqual(tone_place("a1"), { id: "a1", cell: null });
  assert.deepEqual(tone_place("b1:2:0"), { id: "b1", cell: { r: 2, c: 0 } });
  assert.equal(tone_place("page:2"), null, "쪽 표시");
  assert.equal(tone_place("page:2:1"), null);
  assert.equal(tone_place("b1:x:0"), null);
  assert.equal(tone_place("b1:-1:0"), null);
  assert.equal(tone_place(""), null);
});

test("화면 연결: 미리보기가 첫 화면이고, 자리만 옮기며, 대조 줄·색은 두지 않는다 (2026-12-13 담당자 결정 — 처음에는 두었다가 뺌)", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.match(panes, /const \[preview, set_preview\] = useState\(true\);/, "미리보기가 먼저");
  assert.match(panes, /if \(blocks\.length > 0\) set_preview\(true\);/, "번역본이 새로 생기면 다시 미리보기부터");
  assert.match(panes, /on_output_fix=\{on_output_fix\}\s+move_only\s+\/>/);
  assert.doesNotMatch(panes, /on_open=\{/, "두 번 눌러 수정 화면으로 가는 것은 뺐다 (2026-12-13 담당자 요청)");
  assert.doesNotMatch(panes, /tones=\{/, "문서 화면에 대조 색을 넘기지 않는다");
  assert.match(panes, /if \(move_only && edit\.kind === "text"\) \{\s+\/\/[^\n]*\n\s+const plain = place_text\(plain_view\(blocks_live\.current\), now\.place\);\s+if \(plain === null \|\| !only_moved\(plain, edit\.text\)\) return refuse\(\);/, "글자가 바뀌는 고침은 저장 전에 막는다");
  assert.match(panes, /if \(move_only\) return on_note\?\.\(move_only_note\);/, "붙여넣기");
  assert.match(panes, /addEventListener\("beforeinput"/);
  assert.doesNotMatch(panes, /<span className=\{styles\.check_bar\}>\{check_line\}<\/span>/, "문서 화면에는 대조 줄이 없다");
  assert.match(panes, /document\.dispatchEvent\(new CustomEvent\(jump_missed, \{ detail: key \}\)\)/, "[바로 가기]: 편집 화면이 아니면 바꾼 뒤 그 칸으로");
  // 색은 미리보기 틀 안에 넣는 모양일 뿐, 내보내는 문서(print_html)에는 없다
  const exported = readFileSync(new URL("../src/features/certificates/coa_export.ts", import.meta.url), "utf8");
  assert.doesNotMatch(exported, /data-tone/);
});

// ---- 2026-12-13 담당자 요청: 문서 미리보기에서 한 고침(띄어쓰기·줄 나눔)은 '내가 고친 곳 — 실수인지 확인'으로 뜨지 않는다 ----
test("띄어쓰기·줄 나눔만 바꾼 칸은 '처음 번역과 다름'으로 세지 않고, 글자를 바꾼 칸은 그대로 센다", async () => {
  const { verify_blocks } = await import("../src/features/certificates/coa_document.ts");
  const edited = (target: string, ai_target: string) => {
    const blocks = [{ id: "a", kind: "paragraph", source: "Manufacturer: Hyeyum, 160, Hyanggyo-ro", target, ai_target }] as DocBlock[];
    return [...verify_blocks(blocks, "fr").values()].flat().filter((issue) => issue.kind === "edited").length;
  };
  const first = "Fabricant : Hyeyum, 160, Hyanggyo-ro";
  assert.equal(edited("Fabricant : Hyeyu m, 160, Hyanggyo-ro", first), 0, "낱말 가운데 빈칸 (담당자 화면)");
  assert.equal(edited("Fabricant :\nHyeyum, 160, Hyanggyo-ro", first), 0, "줄 나눔");
  assert.equal(edited("  Fabricant : Hyeyum,  160, Hyanggyo-ro", first), 0, "앞 빈칸·가운데 빈칸");
  assert.equal(edited("Fabricant : Hyeyun, 160, Hyanggyo-ro", first), 1, "글자 바꿈은 그대로 알린다");
  assert.equal(edited("Fabricant : Hyeyu n, 160, Hyanggyo-ro", first), 1, "빈칸과 글자를 함께 바꿈");
  assert.equal(edited("Fabricant : Hyeyum, 1 60, Hyanggyo-ro", first), 1, "숫자를 쪼갠 빈칸은 알린다");
});

// ---- 2026-12-13 담당자 결정: [번역문 수정]에서는 글자만 — 칸 사이 빈 줄 늘리기·줄이기와 쪽 나누기 넣기는 문서 화면에서 ----
test("화면 연결: 편집 화면의 칸 사이에서는 빈 줄을 바꾸지 않고 안내만 띄운다 (있는 쪽 나누기·가로선 빼기는 그대로)", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.match(panes, /on_blocked=\{\(\) => set_tool_note\(gap_in_preview_note\)\}/);
  assert.match(panes, /if \(on_blocked\) on_blocked\(\);\s+else if \(!page_break \|\| lines < space_lines_max\) on_lines\(lines \+ 1\);/, "Enter");
  assert.match(panes, /&& on_blocked\) \{\s+event\.preventDefault\(\);\s+if \(page_break\) on_break\(false\);\s+else if \(rule\) on_rule\(false\);\s+else on_blocked\(\);/, "Backspace");
});

// ---- 2026-12-13 담당자 제안: 문서 화면에서는 [번역문 수정] 단추의 점으로 고칠 곳이 있음을 알린다 ----
test("화면 연결: [번역문 수정] 단추의 점은 문서 화면에서만, 수정 화면의 칸 색과 같은 판정으로", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.match(panes, /if \(issue_tone\(issues\) !== "amber"\) return "red" as const;\s+tone = "amber";/);
  assert.match(panes, /\{preview && edit_alert && <span className=\{styles\.edit_alert\} data-tone=\{edit_alert\}/);
});

// ---- 2026-12-13 담당자 요청: 문서 화면에서 한 띄어쓰기·줄 나눔 고침으로는 어떤 표시도 새로 뜨지 않는다 ----
test("띄어쓰기·줄 나눔만 바꾼 칸은 처음 번역의 글로 검사한다 (새 경고 없음, 있던 경고는 그대로)", async () => {
  const { verify_blocks, check_against_source } = await import("../src/features/certificates/coa_document.ts");
  const doc = (target: string, ai_target: string, source = "Product Code / Batch No.: 5JN09JSEZ01") => [{ id: "a", kind: "paragraph", source, target, ai_target }] as DocBlock[];
  const issues = (blocks: DocBlock[]) => JSON.stringify([...verify_blocks(blocks, "fr").entries()]);
  const first = "Code produit / N° de lot : 5JN09JSEZ01";
  const clean = issues(doc(first, first));
  assert.equal(issues(doc("Code produit / N° de  lot : 5JN09JSEZ01", first)), clean, "낱말 사이 빈칸");
  assert.notEqual(issues(doc("Code produit / N° de lot : 5 JN09JSEZ01", first)), clean, "번호 가운데 빈칸은 띄어쓰기 고침이 아니다 (PR #66 재검토 — 값 토막은 쪼갤 수 없다)");
  assert.equal(issues(doc("Code produit /\nN° de lot : 5JN09JSEZ01", first)), clean, "줄 나눔");
  assert.notEqual(issues(doc("Code produit / N° de lot : 5JN09JSEZ02", first)), clean, "글자를 바꾸면 알린다");
  // 처음 번역부터 틀린 값은 띄어쓰기를 바꿔도 그대로 알린다
  const wrong = "Code produit / N° de lot : 5JN09JSEZ99";
  assert.equal(issues(doc("Code produit /\nN° de lot : 5JN09JSEZ99", wrong)), issues(doc(wrong, wrong)));
  assert.notEqual(issues(doc(wrong, wrong)), clean);
  // 원본 파일 대조도 같다
  const source_text = "Product Code / Batch No.: 5JN09JSEZ01";
  const count = (blocks: DocBlock[]) => check_against_source(source_text, blocks).count;
  assert.equal(count(doc("Code  produit / N° de lot : 5JN09JSEZ01", first)), count(doc(first, first)));
  assert.equal(count(doc("Code produit / N° de lot :\n5JN09JSEZ01", first)), count(doc(first, first)));
});

test("줄 끝에 숨는 빈칸은 받지 않는다: 앞 빈칸과 뒤 첫 글자가 다른 줄이거나, 뒤에 글이 없고 앞 빈칸이 글 폭을 넘었을 때 (2026-12-14)", () => {
  // 'abo    ve': 0~2 글자, 3~6 빈칸, 7~8 've'. 줄 1 top 0, 줄 2 top 20. 글 폭 끝 100
  const text = "abo    ve";
  const wrapped = (i: number): CharBox => (i >= 7 ? { top: 20, right: 10 + (i - 7) * 5 } : { top: 0, right: 80 + i * 5 });
  assert.equal(space_hidden(text, 7, wrapped, 100), true, "'ve' 앞(아랫줄 맨 앞)");
  assert.equal(space_hidden(text, 5, wrapped, 100), true, "빈칸 사이 — 뒤 첫 글자 've'가 아랫줄");
  assert.equal(space_hidden(text, 3, wrapped, 100), false, "앞이 글자 'o' — 이 빈칸이 줄을 넘기는 것이라 받는다");
  const same = (i: number): CharBox => ({ top: 0, right: 10 + i * 5 });
  assert.equal(space_hidden(text, 7, same, 100), false, "같은 줄이면 보이는 빈칸");
  assert.equal(space_hidden("ab  ", 4, (i) => ({ top: 0, right: 98 + i }), 100), true, "글 끝, 앞 빈칸이 폭을 넘음");
  assert.equal(space_hidden("ab  ", 4, (i) => ({ top: 0, right: 10 + i }), 100), false, "글 끝, 폭 안");
  assert.equal(space_hidden("ab \ncd", 3, (i) => ({ top: 0, right: 101 + i }), 100), true, "줄 나눔 앞도 글 끝처럼");
  assert.equal(space_hidden(text, 7, () => null, 100), false, "재지 못하면 막지 않는다");
  assert.equal(space_hidden(text, 0, wrapped, 100), false);
});
