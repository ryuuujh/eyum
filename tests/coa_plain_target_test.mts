// 문서 화면의 위치 조정(띄어쓰기·줄 나눔)과 번역문 검수 화면의 글을 따로 두는 규칙 (2026-12-13 담당자 결정)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plain_view, with_layout, with_position, relayout, verify_blocks, with_approved_baseline, first_version, type DocBlock } from "../src/features/certificates/coa_document.ts";
import { apply_preview_edit } from "../src/features/certificates/coa_preview_edit.ts";

const para = (id: string, target: string, more: Record<string, unknown> = {}): DocBlock => ({ id, kind: "paragraph", source: "보관 -18°C 이하", target, ai_target: target, ...more }) as DocBlock;
const table = (cells: string[]): DocBlock => ({ id: "t1", kind: "table", rows: [{ cells: cells.map((target) => ({ source: target, target, ai_target: target })) }] }) as unknown as DocBlock;
const text_of = (block: DocBlock) => (block.kind === "table" ? "" : block.target);

test("위치를 바꾼 칸은 글자만 있는 글을 따로 적고, 되돌리면 지운다", () => {
  const moved = with_position({ target: "Store at -18°C" }, "Store\nat -18°C");
  assert.deepEqual(moved, { target: "Store\nat -18°C", plain_target: "Store at -18°C" });
  const again = with_position(moved, "Store\n\nat -18°C");
  assert.equal(again.plain_target, "Store at -18°C");
  assert.equal("plain_target" in with_position(again, "Store at -18°C"), false);
});

test("검수 화면이 보는 문서에는 위치 조정이 없다 (문단·표 칸)", () => {
  const stored = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C" }), para("p2", "Keep dry")];
  const view = plain_view(stored);
  assert.equal(text_of(view[0]), "Store at -18°C");
  assert.equal("plain_target" in view[0], false);
  assert.equal(view[1], stored[1]);
  assert.equal(plain_view([stored[1]])[0], stored[1]);
  const t = table(["Limit", "0.5 mg/kg"]);
  if (t.kind !== "table") throw new Error("표");
  t.rows[0].cells[0] = { ...t.rows[0].cells[0], target: "Li\nmit", plain_target: "Limit" };
  const tv = plain_view([t])[0];
  assert.equal(tv.kind === "table" && tv.rows[0].cells[0].target, "Limit");
});

test("검수 화면에서 손대지 않은 칸은 위치 조정이 그대로 남는다", () => {
  const stored = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C" }), para("p2", "Keep dry")];
  const view = plain_view(stored);
  const edited = [view[0], { ...view[1], target: "Keep very dry" } as DocBlock];
  const out = with_layout(stored, edited);
  assert.equal(out[0], stored[0]);
  assert.equal(text_of(out[1]), "Keep very dry");
});

test("검수 화면에서 글자를 고친 칸은 예전 위치 조정을 다시 입는다", () => {
  const stored = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C" })];
  const view = plain_view(stored);
  const out = with_layout(stored, [{ ...view[0], target: "Store at -20°C" } as DocBlock]);
  assert.equal(text_of(out[0]), "Store\nat -20°C");
  assert.equal((out[0] as { plain_target?: string }).plain_target, "Store at -20°C");
  assert.equal(relayout("Store at -18°C", "Store\nat -18°C", "Keep at -18°C"), "Keep\nat -18°C");
  assert.equal(relayout("a b c", "a\nb c", "a b c d"), "a\nb c d");
  // 글자가 맞지 않는 기록은 새 글 그대로
  assert.equal(relayout("abc", "xyz", "abd"), "abd");
});

test("줄을 더해 자리가 밀려도 id로 찾아 위치 조정을 지킨다", () => {
  const stored = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C" })];
  const view = plain_view(stored);
  const out = with_layout(stored, [para("n1", ""), view[0]]);
  assert.equal(out[1], stored[0]);
});

test("문서 화면의 위치 조정은 검사 결과를 바꾸지 않는다", () => {
  const plain = [para("p1", "Store at -18°C")];
  const moved = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C", ai_target: "Store at -18°C" })];
  assert.deepEqual([...verify_blocks(moved, "en")], [...verify_blocks(plain, "en")]);
});

test("검수 완료 기준 글은 글자만 있는 글이다 (완료 뒤 위치만 바꿔도 경고가 다시 뜨지 않는다)", () => {
  const stored = [para("p1", "Store\nat -18°C", { plain_target: "Store at -18°C", ai_target: "Store at -15°C" })];
  const approved = with_approved_baseline(stored);
  assert.equal((approved[0] as { approved_target?: string }).approved_target, "Store at -18°C");
  assert.equal([...verify_blocks(approved, "en")].flatMap(([, issues]) => issues).length, 0);
  const moved_again = [{ ...approved[0], target: "Store at\n-18°C" } as DocBlock];
  assert.equal([...verify_blocks(moved_again, "en")].flatMap(([, issues]) => issues).length, 0);
});

test("처음 번역으로 되돌린 문서에는 위치 기록이 없다", () => {
  const first = first_version([para("p1", "Store\nat -20°C", { plain_target: "Store at -20°C", ai_target: "Store at -18°C" })]);
  assert.equal(text_of(first[0]), "Store at -18°C");
  assert.equal("plain_target" in first[0], false);
});

test("문서 화면의 고침은 글자만 있는 글을 남긴다 (keep_plain)", () => {
  const blocks = [para("p1", "Store at -18°C"), table(["Limit", "0.5 mg/kg"])];
  const edit = (text: string) => ({ kind: "text", text }) as never;
  const moved = apply_preview_edit(blocks, { id: "p1" } as never, edit("Store\nat -18°C"), true);
  assert.deepEqual([text_of(moved!.blocks[0]), (moved!.blocks[0] as { plain_target?: string }).plain_target], ["Store\nat -18°C", "Store at -18°C"]);
  assert.equal(text_of(plain_view(moved!.blocks)[0]), "Store at -18°C");
  const cell = apply_preview_edit(blocks, { id: "t1", cell: { r: 0, c: 0 } } as never, edit("Li\nmit"), true);
  const t = cell!.blocks[1];
  assert.deepEqual(t.kind === "table" && [t.rows[0].cells[0].target, t.rows[0].cells[0].plain_target], ["Li\nmit", "Limit"]);
  // 검수 화면 쪽(keep_plain 없이)은 글 자체를 바꾼다
  const plain = apply_preview_edit(blocks, { id: "p1" } as never, edit("Store at -20°C"));
  assert.equal("plain_target" in plain!.blocks[0], false);
});

test("화면 연결: 검수 화면은 글자만 있는 글, 문서 화면은 저장된 글", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.match(panes, /const blocks = useMemo\(\(\) => plain_view\(stored_blocks\), \[stored_blocks\]\)/);
  assert.match(panes, /on_stored_change\(with_layout\(stored_now\.current, next\), merge\)/);
  assert.match(panes, /<PrintPreview\s+blocks=\{stored_blocks\}/);
  assert.match(panes, /apply_preview_edit\(blocks_live\.current, now\.place, edit, move_only\)/);
  // 검수 화면의 글 칸에서는 Enter로 줄을 나누지 않는다
  assert.match(panes, /onKeyDownCapture=\{\(event\) => \{\s+if \(event\.key !== "Enter" \|\| event\.nativeEvent\.isComposing \|\| !\(event\.target instanceof HTMLTextAreaElement\)\) return;\s+event\.preventDefault\(\);\s+set_tool_note\(enter_in_preview_note\);/);
  const workspace = readFileSync(new URL("../src/features/certificates/coa_workspace.tsx", import.meta.url), "utf8");
  assert.match(workspace, /mark_my_edits\(checks, plain_blocks, first_blocks/);
});
