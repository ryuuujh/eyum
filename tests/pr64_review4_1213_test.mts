// PR #64 4차 재검토(d252c30 이후, 2026-12-13) 회귀 시험: 팔레트 적재 시 외부 양식 CBM, 외부 양식 병합 칸, 신고서 HS별 순중량,
// 박스 수보다 적은 물품, 외부 양식 부속물품 박스 수를 물품별로. 기본 PL 엑셀·외부 양식 엑셀·수출신고서 실제 출력을 비교한다.
// 가상 제품·부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr64_review4_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { acc_box_problems, accessory_lines, alloc_cents, form_data, output_blockers, product_lines } from "../src/features/export_documents/calc.ts";
import { fill_template, fill_values, scan_template } from "../src/features/export_documents/template_fill.ts";
import { build_lanes, lane_fields } from "../src/features/export_declaration/rules.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { CiplDoc, SourceAccessory } from "../src/features/export_documents/types.ts";

const Excel = createRequire(pathToFileURL(process.cwd() + "/package.json"))("exceljs");
const acc = (id: string, g: number, hsk10 = "4911100000"): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: hsk10.slice(0, 6), hsk10, hs_pending: null, unit_net_g: g,
});
const doc_of = (o: Partial<CiplDoc> & Record<string, unknown>) => normalize_doc(o);
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Row = { getCell: (c: number | string) => { value: unknown } };
const val = (v: unknown) => (v && typeof v === "object" && "result" in v ? (v as { result: unknown }).result : v);

/** 기본 CI/PL 엑셀(내보내기) PL 시트 TOTAL 줄의 CBM */
async function basic_pl_cbm(d: ReturnType<typeof form_data>) {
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
  let out = NaN;
  book.getWorksheet("PL").eachRow((row: Row) => { if (row.getCell("B").value === "TOTAL") out = val(row.getCell("J").value) as number; });
  return out;
}

/** 외부 PL 양식: 머리글 10행, 품목 11~14행, TOTAL 15행. merge: 병합할 범위 (예: "C11:C12") */
async function template(merge: string[] = [], old: Record<string, string | number> = {}): Promise<ArrayBuffer> {
  const wb = new Excel.Workbook();
  const ws = wb.addWorksheet("PL");
  ws.getCell("A1").value = "PACKING LIST";
  ["No.", "Description of Goods", "Case No.", "Q'ty", "N.W", "G.W", "CBM"].forEach((h, i) => { ws.getCell(10, i + 1).value = h; });
  ws.getCell("B15").value = "TOTAL";
  for (const [a, v] of Object.entries(old)) ws.getCell(a).value = v;
  for (const m of merge) ws.mergeCells(m);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
async function fill(buf: ArrayBuffer, d: ReturnType<typeof form_data>) {
  const scan = await scan_template(buf, fill_values(d, "KOREA"), d, "PL");
  const wb = new Excel.Workbook();
  await wb.xlsx.load(await fill_template(buf, scan.placements));
  const ws = wb.getWorksheet("PL");
  return { scan, cell: (a: string) => val(ws.getCell(a).value) };
}

// ---------- ① 팔레트 적재 시 외부 양식 CBM ----------
const base = { code: "X", name_ko: "제품X", name_en: "Product X", net_content: 180, net_unit: "g", hs6: "190230", hsk10: null, hs_pending: null,
  units_per_ctn: 16, ctn_net_kg: 2.88, ctn_gross_kg: 3.58, ctn_size_cm: { l: 40, w: 30, h: 20 }, pallet_ctn: 40, pallet_size_cm: { l: 120, w: 100 }, pallet_h_cm: 15, pallet_kg: 20 };

test("① 제품 40박스를 팔레트 1개에: 기본 PL 엑셀·외부 양식 모두 팔레트 부피 (박스 부피 0.960이 아님)", async () => {
  const doc = doc_of({ items: { X: { ctn: 0, price: 1, pack: 16 * 40 } }, pallet: { on: true, l: null, w: null, h: null, kg: null } });
  const ls = product_lines([base] as never, doc);
  const d = form_data(doc, "fr", ls, []);
  const pallet = r3(d.pl.reduce((a, x) => a + (x.cbm ?? 0), 0));
  assert.notEqual(pallet, 0.96);
  assert.equal(r3(d.pl_plain!.reduce((a, x) => a + (x.cbm ?? 0), 0)), pallet);
  assert.equal(await basic_pl_cbm(d), pallet);
  const { cell } = await fill(await template(), d);
  assert.deepEqual([cell("G11"), cell("G15")], [pallet, pallet]);
});

test("① 팔레트 두 묶음에 제품 둘 + 팔레트 밖 제품: 외부 양식 CBM 합 = 팔레트별 PL 합", () => {
  const Y = { ...base, code: "Y", name_ko: "제품Y", pallet_ctn: 20 }, Z = { ...base, code: "Z", name_ko: "제품Z", pallet_ctn: null };
  const doc = doc_of({ items: { X: { ctn: 0, price: 1, pack: 16 * 50 }, Y: { ctn: 0, price: 1, pack: 16 * 10 }, Z: { ctn: 0, price: 1, pack: 16 * 3 } }, pallet: { on: true, l: null, w: null, h: null, kg: null } });
  const ls = product_lines([base, Y, Z] as never, doc);
  const d = form_data(doc, "fr", ls, []);
  assert.equal(r3(d.pl_plain!.reduce((a, x) => a + (x.cbm ?? 0), 0)), r3(d.pl.reduce((a, x) => a + (x.cbm ?? 0), 0)));
  // 팔레트 밖 제품 Z는 박스 부피 그대로 (3박스 × 0.024)
  assert.equal(d.pl_plain![2].cbm, 0.072);
});

// ---------- ② 외부 양식 병합 칸 ----------
test("② Case No.·CBM 칸이 두 줄 병합이고 품목이 하나: 아래 줄 지우기가 위 값을 지우지 않음 (실제 엑셀)", async () => {
  const A = acc("A", 100);
  const doc = doc_of({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1-2", id: "A", qty: 2 }] });
  const d = form_data(doc, "sg", [], accessory_lines([A], doc));
  const { scan, cell } = await fill(await template(["C11:C12", "G11:G12"], { C11: 88, G11: 15 }), d);
  assert.deepEqual(scan.formula_issues, []);
  assert.deepEqual([cell("B11"), cell("C11"), cell("G11"), cell("G15")], ["ACC A", "1-2", 0.081, 0.081]);
});

test("② 서로 다른 박스의 두 물품이 병합된 Case No. 칸에 걸리면 뒤 번호로 덮지 않고 내려받기를 막음", async () => {
  const A = acc("A", 100), B = acc("B", 50);
  const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "2", id: "B", qty: 1 }] });
  const d = form_data(doc, "sg", [], accessory_lines([A, B], doc));
  const { scan, cell } = await fill(await template(["C11:C12"]), d);
  assert.equal(cell("C11"), "1");
  assert.ok(scan.formula_issues.some((m) => m.includes("PL!C11 병합 칸")), JSON.stringify(scan.formula_issues));
});

test("② 같은 박스에 섞어 담은 두 물품은 병합된 Case No. 칸이 맞음(같은 번호), CBM 병합 칸은 숫자라 막음", async () => {
  const A = acc("A", 100), B = acc("B", 50);
  const doc = doc_of({ acc_cartons: [{ ctn: "3", id: "A", qty: 1 }, { ctn: "3", id: "B", qty: 1 }] });
  const d = form_data(doc, "sg", [], accessory_lines([A, B], doc));
  const ok = await fill(await template(["C11:C12"]), d);
  assert.deepEqual(ok.scan.formula_issues, []);
  assert.equal(ok.cell("C11"), "3");
  // 그 박스는 순중량이 큰 A가 맡아 CBM은 A 줄에만 → B 줄은 0이라 병합 CBM 칸도 맞음
  const cbm = await fill(await template(["G11:G12"]), d);
  assert.deepEqual(cbm.scan.formula_issues, []);
  assert.equal(cbm.cell("G11"), 0.041);
  // 중량은 두 물품 모두 값이 있어 병합 N.W 칸에는 넣을 수 없음
  const nw = await fill(await template(["E11:E12"]), d);
  assert.ok(nw.scan.formula_issues.some((m) => m.includes("PL!E11 병합 칸")));
});

// ---------- ③ HS별 순중량 ----------
test("③ HS가 다른 4g·12g 물품: 물품 순중량은 목록 순서와 무관, 신고서 란 순중량은 원래 중량 기준", () => {
  const A = acc("A", 4, "4911100000"), B = acc("B", 12, "3924900000");
  const doc = doc_of({ acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "1", id: "B", qty: 1 }] });
  const per = [[A, B], [B, A]].map((list) => Object.fromEntries(accessory_lines(list, doc).map((l) => [l.a.option_id, l.nw])));
  assert.deepEqual(per[0], per[1]);
  assert.deepEqual(per[0], { A: 0.01, B: 0.01 });
  for (const list of [[A, B], [B, A]]) {
    const la = accessory_lines(list, doc);
    const lanes = Object.fromEntries(build_lanes([], la).map((l) => [l.hs, [l.nw, l.nw_exact]]));
    assert.deepEqual(lanes, { "4911100000": [0, 0.004], "3924900000": [0.01, 0.012] });
    // 0.01kg 미만 란은 "미입력"이 아니라 실제 값을 보여 확인하게 함
    const lanes_now = build_lanes([], la);
    const cells = JSON.stringify(lanes_now.map((l, i) => lane_fields(l, i + 1, lanes_now.length, doc, false)));
    assert.match(cells, /실제 0\.004kg \(0\.01kg 미만\)/);
    assert.doesNotMatch(cells, /CI\/PL에 순중량 입력 필요/);
  }
});

test("③ 최대 나머지 방식: 합 = 실제 합의 반올림, 같은 나머지는 ID 순", () => {
  assert.deepEqual(alloc_cents([0.4, 1.2], ["A", "B"]), [0.01, 0.01]);
  assert.deepEqual(alloc_cents([1.2, 0.4], ["B", "A"]), [0.01, 0.01]);
  assert.deepEqual(alloc_cents([0.4, 0.4, 0.4], ["c", "a", "b"]), [0, 0.01, 0]);
  assert.deepEqual(alloc_cents(Array(10).fill(0.4), Array.from({ length: 10 }, (_, i) => `S${i}`)).reduce((a, x) => a + x, 0), 0.04);
});

// ---------- ④ 박스 수보다 적은 물품 ----------
test("④ 1-3번(3박스)에 3개 → 1개로 줄이면 저장 막힘 (빈 박스), 혼합 박스는 물품 합으로 판단", () => {
  const A = acc("A", 100), B = acc("B", 50);
  const three = doc_of({ acc_cartons: [{ ctn: "1-3", id: "A", qty: 3 }] });
  assert.deepEqual(acc_box_problems([A], three), []);
  const one = doc_of({ acc_cartons: [{ ctn: "1-3", id: "A", qty: 1 }] });
  assert.ok(output_blockers(one, [], accessory_lines([A], one)).some((m) => m.includes("Case No. 1-3: 3박스인데 든 물품이 모두 1개")));
  // 혼합: 1-2번에 A 1개 + B 1개 = 2개 → 2박스 OK
  const mixed = doc_of({ acc_cartons: [{ ctn: "1-2", id: "A", qty: 1 }, { ctn: "1-2", id: "B", qty: 1 }] });
  assert.deepEqual(acc_box_problems([A, B], mixed), []);
});

// ---------- 추가: 외부 양식 부속물품 박스 수를 물품별로 ----------
test("추가: 외부 양식의 별도 박스 부속물품은 물품마다 자기 박스 수·빈 박스 무게·CBM (Case No.와 맞음)", async () => {
  const A = acc("A", 100), B = acc("B", 50);
  const doc = doc_of({ acc_cartons: [{ ctn: "1-2", id: "A", qty: 2 }, { ctn: "3", id: "B", qty: 1 }] });
  const la = accessory_lines([A, B], doc);
  const d = form_data(doc, "sg", [], la);
  assert.deepEqual(d.pl_plain!.map((x) => [x.case_no, x.box, x.nw, x.gw, x.cbm]), [["1-2", 2, 0.2, 2.6, 0.081], ["3", 1, 0.05, 1.25, 0.041]]);
  // 기본 PL과 합계가 같음
  const sum = (rows: { gw: number; cbm?: number }[]) => [Math.round(rows.reduce((a, x) => a + x.gw, 0) * 100) / 100, r3(rows.reduce((a, x) => a + (x.cbm ?? 0), 0))];
  assert.deepEqual(sum(d.pl_plain!), sum(d.pl));
  const { cell } = await fill(await template(), d);
  assert.deepEqual([cell("C11"), cell("F11"), cell("G11"), cell("C12"), cell("F12"), cell("G12"), cell("G15")], ["1-2", 2.6, 0.081, "3", 1.25, 0.041, 0.122]);
  // 신고서 란별 포장개수도 같은 기준 (A 2 · B 1)
  assert.deepEqual(la.map((l) => l.ctn), [2, 1]);
});
