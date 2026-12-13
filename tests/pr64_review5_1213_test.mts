// PR #64 5차 재검토(62f2942 이후, 2026-12-13) 회귀 시험: 물품 순서와 무관한 총중량(정수 mg 합), 외부 양식 빈 줄의 Case No.·CBM 수식,
// 신고서 란 순중량 0.01kg 미만 안내 기준(원래 값 기준). 기본 PL 엑셀·외부 양식 엑셀·수출신고서 실제 출력을 비교한다.
// 가상 부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr64_review5_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { accessory_lines, alloc_cents, form_data } from "../src/features/export_documents/calc.ts";
import { fill_template, fill_values, scan_template } from "../src/features/export_documents/template_fill.ts";
import { build_declaration, build_lanes, lane_fields } from "../src/features/export_declaration/rules.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { CiplDoc, SourceAccessory } from "../src/features/export_documents/types.ts";

const Excel = createRequire(pathToFileURL(process.cwd() + "/package.json"))("exceljs");
const acc = (id: string, g: number, hsk10 = "4911100000"): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: hsk10.slice(0, 6), hsk10, hs_pending: null, unit_net_g: g,
});
const doc_of = (o: Partial<CiplDoc> & Record<string, unknown>) => normalize_doc(o);
const r2 = (v: number) => Math.round(v * 100) / 100;
type Row = { getCell: (c: number | string) => { value: unknown } };
const val = (v: unknown) => (v && typeof v === "object" && "result" in v ? (v as { result: unknown }).result : v);

async function basic_pl_totals(d: ReturnType<typeof form_data>) {
  let xlsx: Blob | undefined;
  const g = globalThis as unknown as Record<string, unknown>;
  (globalThis.URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => { xlsx = b; return "blob:simulated"; };
  g.document = { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} } };
  const timeout = globalThis.setTimeout;
  g.setTimeout = (fn: () => void, ms: number, ...rest: unknown[]) => { const t = timeout(fn, ms, ...rest); if (ms === 60000) t.unref(); return t; };
  const { download_cipl_xlsx } = await import("../src/features/export_documents/excel_export.ts");
  await download_cipl_xlsx(d);
  g.setTimeout = timeout;
  const book = new Excel.Workbook();
  await book.xlsx.load(await xlsx!.arrayBuffer());
  let out = { nw: NaN, gw: NaN };
  book.getWorksheet("PL").eachRow((row: Row) => {
    if (row.getCell("B").value === "TOTAL") out = { nw: val(row.getCell("K").value) as number, gw: val(row.getCell("L").value) as number };
  });
  return out;
}

// ---------- ① 물품 순서와 무관한 총중량 ----------
test("① 11g·12g·82g 물품을 한 박스에: 목록 순서를 바꿔도 N.W 0.11 · G.W 1.31 (기본 PL 엑셀·외부 양식·신고서 총중량)", async () => {
  const A = acc("A", 11), B = acc("B", 12), C = acc("C", 82);
  const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "1", id: "B", qty: 1 }, { ctn: "1", id: "C", qty: 1 }] });
  const seen = new Set<string>();
  for (const list of [[A, B, C], [C, B, A], [B, C, A]]) {
    const la = accessory_lines(list, doc);
    const d = form_data(doc, "sg", [], la);
    const basic = await basic_pl_totals(d);
    const fv = fill_values(d, "KOREA");
    const decl = build_declaration({ doc, country: "sg", lines: [], acc: la, cipl_blocked: false });
    const gw = JSON.stringify(decl.common2.flatMap((s) => s.fields).find((f) => f.label === "총중량")!.cell);
    const nw_by_id = Object.fromEntries(la.map((l) => [l.a.option_id, l.nw] as const).sort(([x], [y]) => (x < y ? -1 : 1)));
    seen.add(JSON.stringify([r2(la.reduce((a, l) => a + l.nw, 0)), basic, fv.total_nw, fv.total_gw, gw, nw_by_id]));
    assert.deepEqual(basic, { nw: 0.11, gw: 1.31 });
    assert.match(gw, /"value":"1\.31"/);
  }
  assert.equal(seen.size, 1, [...seen].join("\n"));
});

test("① alloc_cents: 소수 kg 합의 순서 오차 없이 정수로 더한 뒤 한 번 반올림", () => {
  assert.equal(1.1 + 1.2 + 8.2 === 8.2 + 1.2 + 1.1, false);   // 소수 합은 순서에 따라 다름 (10.5 / 10.4999…)
  const a = alloc_cents([1.1, 1.2, 8.2], ["A", "B", "C"]), b = alloc_cents([8.2, 1.2, 1.1], ["C", "B", "A"]);
  assert.equal(r2(a.reduce((x, y) => x + y, 0)), 0.11);
  assert.deepEqual(a, [b[2], b[1], b[0]]);
});

// ---------- ② 외부 양식 빈 줄의 수식 ----------
async function formula_template(f: Record<string, string>) {
  const wb = new Excel.Workbook();
  const ws = wb.addWorksheet("PL");
  ws.getCell("A1").value = "PACKING LIST";
  ["No.", "Description of Goods", "Case No.", "Q'ty", "N.W", "G.W", "CBM"].forEach((h, i) => { ws.getCell(10, i + 1).value = h; });
  ws.getCell("B15").value = "TOTAL";
  for (const [a, formula] of Object.entries(f)) ws.getCell(a).value = { formula };
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

test("② 품목이 없는 줄의 Case No.·CBM 수식이 예전 번호·부피를 내면 내려받기를 막고 칸을 알림 (수식은 지우지 않음)", async () => {
  const A = acc("A", 100);
  const doc = doc_of({ acc_cartons: [{ ctn: "1-2", id: "A", qty: 2 }] });
  const d = form_data(doc, "sg", [], accessory_lines([A], doc));
  const buf = await formula_template({ C12: "88+0", G12: "15*1" });
  const scan = await scan_template(buf, fill_values(d, "KOREA"), d, "PL");
  assert.ok(scan.formula_issues.some((m) => m.startsWith("PL!C12") && m.includes("품목이 없는 줄") && m.includes("\"88\"")), JSON.stringify(scan.formula_issues));
  assert.ok(scan.formula_issues.some((m) => m.startsWith("PL!G12") && m.includes("\"15\"")));
  // 채운 파일에도 수식은 그대로 (지우지 않음)
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await fill_template(buf, scan.placements));
  assert.equal((wb.getWorksheet("PL").getCell("C12").value as { formula?: string }).formula, "88+0");
});

test("② 품목이 없는 줄의 수식이 빈 값·0이면 막지 않음", async () => {
  const A = acc("A", 100);
  const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }] });
  const d = form_data(doc, "sg", [], accessory_lines([A], doc));
  const scan = await scan_template(await formula_template({ C12: "\"\"", G12: "0*5" }), fill_values(d, "KOREA"), d, "PL");
  assert.deepEqual(scan.formula_issues.filter((m) => m.includes("품목이 없는 줄")), []);
});

// ---------- ③ 0.01kg 미만 란 안내 기준 ----------
for (const g of [4, 5, 7, 9]) {
  test(`③ 원래 순중량 ${g}g인 란: 반올림 값(0 또는 0.01)이 아니라 실제 값 확인 안내 (명세 기준)`, () => {
    const A = acc("A", g, "4911100000");
    const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }] });
    const lanes = build_lanes([], accessory_lines([A], doc));
    const cells = JSON.stringify(lane_fields(lanes[0], 1, 1, doc, false));
    assert.match(cells, new RegExp(`실제 0\\.00${g}kg \\(0\\.01kg 미만\\)`));
  });
}

test("③ 10g 이상 란은 반올림 값 그대로 (안내 없음)", () => {
  const A = acc("A", 10, "4911100000"), B = acc("B", 14, "3924900000");
  const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "2", id: "B", qty: 1 }] });
  const lanes = build_lanes([], accessory_lines([A, B], doc));
  assert.deepEqual(lanes.map((l) => [l.nw, l.nw_mg]), [[0.01, 10000], [0.01, 14000]]);
  const cells = JSON.stringify(lanes.map((l, i) => lane_fields(l, i + 1, lanes.length, doc, false)));
  assert.doesNotMatch(cells, /0\.01kg 미만/);
});
