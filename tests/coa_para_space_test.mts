// 2026-12-13: 편집 칸에서 문단 앞에 넣은 빈칸(문장을 가운데·오른쪽으로 민 것)이 미리보기·PDF에서도 유지되는지 — 인쇄용 스타일 확인(소스 문자열).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("미리보기·PDF 문단: 빈칸을 합치지 않는다 (편집 칸 .doc_para와 같게)", () => {
  const css = readFileSync(new URL("../src/features/certificates/coa_export.ts", import.meta.url), "utf8");
  assert.match(css, /\np \{ margin: 0 0 calc\(4pt \* var\(--s\)\); white-space: pre-wrap; \}/);
  assert.doesNotMatch(css, /\np \{[^}]*white-space: normal/);
  const edit = readFileSync(new URL("../src/features/certificates/coa.module.css", import.meta.url), "utf8");
  assert.match(edit, /\.doc_para \{[^}]*white-space: pre-wrap;/);
});

test("정렬된 문단 맨 앞 Backspace: 문단 글 칸에도 정렬 풀기가 연결돼 있다 (표 칸과 같게)", () => {
  const panes = readFileSync(new URL("../src/features/certificates/coa_panes.tsx", import.meta.url), "utf8");
  assert.match(panes, /const unalign_text = \(id: string, value: string\) =>/);
  assert.match(panes, /on_unalign=\{\(value\) => unalign_text\(block\.id, value\)\}/);
  assert.match(panes, /if \(block\.kind === "title"\) next\.align = "left";\s+else delete next\.align;/);
  const css = readFileSync(new URL("../src/features/certificates/coa_export.ts", import.meta.url), "utf8");
  assert.match(css, /\nh1, h2 \{ white-space: pre-wrap; \}/, "제목·소제목도 정렬을 푼 뒤의 앞 빈칸 유지");
});
