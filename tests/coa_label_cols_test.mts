// 이름표 열 (2026-12-13 담당자 요청): 원본 시료 정보 표의 회색 이름표 칸('성적서 번호 | 값 | 발행일 | 값')을 번역문도 머리 행과 같은 바탕·굵기로
// node --import ./tests/ts_resolve_hook.mjs --test tests/coa_label_cols_test.mts
// 사례는 가상 성적서 문구다 (기업 원본 아님).
import assert from "node:assert/strict";
import test from "node:test";
import { label_cols_of, with_table_layout, type DocBlock, type TableLayout } from "../src/features/certificates/coa_document.ts";
import { blocks_html, blocks_xml } from "../src/features/certificates/coa_export.ts";

const cell = (text: string) => ({ source: text, target: text });
const info = (extra: Record<string, unknown> = {}): DocBlock =>
  ({
    id: "b1",
    kind: "table",
    rows: [
      { header: false, cells: [cell("Report No."), cell("GA-2026-0412"), cell("Date of issue"), cell("2026-11-20")] },
      { header: false, cells: [cell("Client"), cell("EXAMPLE FOODS Co., Ltd."), cell("Sample name"), cell("Brown rice crackers")] },
    ],
    ...extra,
  }) as DocBlock;
const layout = (label_cols: boolean[] | undefined, columns = 4): TableLayout => ({ columns, row_count: 2, widths: [], col_align: [], merges: [0, 1].map(() => Array.from({ length: columns }, () => "none" as const)), ...(label_cols ? { label_cols } : {}) });

test("이름표 열: AI가 알려 준 열을 표에 넣는다 (1·3번째 열)", () => {
  const [out] = with_table_layout([info()], new Map([["b1", layout([true, false, true, false])]]));
  assert.deepEqual(label_cols_of(out), [true, false, true, false]);
});

test("이름표 열: 없거나, 열 수가 다르거나, 마지막 열이 이름표거나, 모든 열이면 넣지 않는다", () => {
  const put = (cols: boolean[] | undefined, columns = 4) => label_cols_of(with_table_layout([info()], new Map([["b1", layout(cols, columns)]]))[0]);
  assert.equal(put(undefined), null);
  assert.equal(put([false, false, false, false]), null);
  assert.equal(put([true, false, true]), null);
  assert.equal(put([true, false, false, true]), null);
  assert.equal(put([true, true, true, true]), null);
});

test("이름표 열: 열 수가 바뀐 표·선 없는 표·모든 열 표시는 쓰지 않는다", () => {
  assert.deepEqual(label_cols_of(info({ label_cols: [true, false, true, false] })), [true, false, true, false]);
  assert.equal(label_cols_of(info({ label_cols: [true, false, true] })), null);
  assert.equal(label_cols_of(info({ label_cols: [true, false, true, false], plain: true })), null);
  assert.equal(label_cols_of(info({ label_cols: [true, false, true, false], borders: "none" })), null);
  assert.equal(label_cols_of(info({ label_cols: [true, true, true, true] })), null);
  assert.equal(label_cols_of(info()), null);
});

test("이름표 열: PDF(인쇄용 HTML)는 이름표 칸에만 label 표시, 머리 행은 그대로 th", () => {
  const block = info({ label_cols: [true, false, true, false] });
  const html = blocks_html([block], "en");
  assert.equal((html.match(/<td class="label"/g) ?? []).length, 4);
  assert.match(html, /<td class="label">Report No\.<\/td><td>GA-2026-0412<\/td><td class="label">Date of issue<\/td><td>2026-11-20<\/td>/);
  assert.doesNotMatch(blocks_html([info()], "en"), /class="label"/);
  // 머리 행은 이름표 열이어도 th 그대로
  const with_head = { ...block, rows: [{ header: true, cells: [cell("A"), cell("B"), cell("C"), cell("D")] }, ...(block as Extract<DocBlock, { kind: "table" }>).rows] } as DocBlock;
  assert.match(blocks_html([with_head], "en"), /<th>A<\/th><th>B<\/th><th>C<\/th><th>D<\/th>/);
});

test("이름표 열: Word는 이름표 칸에 머리 행과 같은 바탕, 값 칸에는 없음", () => {
  const shaded = (xml: string) => (xml.match(/w:fill="EEF2F7"/g) ?? []).length;
  assert.equal(shaded(blocks_xml([info({ label_cols: [true, false, true, false] })], "en", [])), 4);
  assert.equal(shaded(blocks_xml([info()], "en", [])), 0);
  assert.equal(shaded(blocks_xml([info({ label_cols: [true, false, true, false], borders: "none" })], "en", [])), 0);
});
