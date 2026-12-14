// PR #64 재검토(2026-12-13) 반영 확인: 부속물품 박스별 중량 반올림, 수출 선택을 해제한 물품의 박스 배정 유지, 수량 0인 박스의 빈 박스 무게.
// 가상 부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr64_review_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { acc_box_total, acc_carton_rows, acc_cartons_keep_hidden, acc_row_kg, accessory_lines, form_data, split_kg } from "../src/features/export_documents/calc.ts";
import { fill_values } from "../src/features/export_documents/template_fill.ts";
import { build_declaration } from "../src/features/export_declaration/rules.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { SourceAccessory } from "../src/features/export_documents/types.ts";

const acc = (id: string, g: number): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: "491110", hsk10: "4911100000", hs_pending: null, unit_net_g: g,
});
const sum2 = (xs: number[]) => Math.round(xs.reduce((a, x) => a + x, 0) * 100) / 100;

test("split_kg: 줄 값의 합은 항상 물품 합계, 각 줄은 실제 값과 0.01kg 안", () => {
  assert.deepEqual(split_kg(0.04, [1, 1, 1]), [0.01, 0.02, 0.01]);
  assert.equal(sum2(split_kg(0.7, Array(50).fill(1))), 0.7);
  assert.deepEqual(split_kg(1.32, [4]), [1.32]);
  assert.deepEqual(split_kg(0, [0, 0]), [0, 0]);
  for (const g of [1, 4, 14, 33, 117]) {
    for (const n of [2, 3, 7, 50]) {
      const total = Math.round(g * n / 10) / 100;
      const parts = split_kg(total, Array(n).fill(1));
      assert.equal(sum2(parts), total, `${g}g × ${n}`);
      for (const p of parts) assert.ok(Math.abs(p - g / 1000) <= 0.01 + 1e-9, `${g}g × ${n}: ${p}`);
    }
  }
});

for (const n of [3, 50]) {
  test(`개당 14g을 ${n}개 박스에 1개씩: 기본 PL·업로드 양식·수출신고서 총중량이 같음`, () => {
    const A = acc("A", 14);
    const doc = normalize_doc({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: Array.from({ length: n }, (_, i) => ({ ctn: String(i + 1), id: "A", qty: 1 })) });
    const la = accessory_lines([A], doc);
    const d = form_data(doc, "sg", [], la);
    const nw = Math.round(14 * n / 10) / 100;
    const gw = Math.round((nw + 1.2 * n) * 100) / 100;
    assert.equal(sum2(d.pl.map((x) => x.nw)), nw);
    assert.equal(sum2(d.pl.map((x) => x.gw)), gw);
    assert.equal(sum2(d.pl_plain!.map((x) => x.gw)), gw);
    // 업로드 양식 합계 (물품별 줄 pl_plain 기준)
    const fv = fill_values(d, "KOREA");
    assert.equal(parseFloat(String(fv.total_gw).replace(/,/g, "")), gw);
    assert.equal(parseFloat(String(fv.total_nw).replace(/,/g, "")), nw);
    // 수출신고서 총중량 칸 (PL G.W 합계)
    const decl = build_declaration({ doc, country: "sg", lines: [], acc: la, cipl_blocked: false });
    const cell = decl.common2.flatMap((sec) => sec.fields).find((f) => f.label === "총중량");
    assert.ok(cell && JSON.stringify(cell.cell).includes(gw.toFixed(2)), `신고서 총중량 ${gw.toFixed(2)}: ${JSON.stringify(cell)}`);
  });
}

test("부속물품 표(acc_row_kg)와 PL 줄이 같은 박스별 값", () => {
  const A = acc("A", 14), B = acc("B", 33);
  const doc = normalize_doc({ acc_cartons: [{ ctn: "3", id: "A", qty: 1 }, { ctn: "1", id: "A", qty: 1 }, { ctn: "1", id: "B", qty: 1 }, { ctn: "2", id: "A", qty: 1 }] });
  const la = accessory_lines([A, B], doc);
  const rows = acc_carton_rows([A, B], doc);
  const w = acc_row_kg(la, rows);
  const d = form_data(doc, "sg", [], la);
  const pl_nw = d.pl.filter((x) => x.acc).map((x) => [x.desc, x.nw]);
  // PL은 박스 번호 순서(1, 1, 2, 3), 값은 저장 순서로 나눈 것을 그대로
  const by_desc = (id: string, ctn: string) => w.get(rows.find((r) => r.id === id && r.ctn === ctn)!.key)!.nw;
  assert.deepEqual(pl_nw, [["ACC A (Case No. 1)", by_desc("A", "1")], ["ACC B (Case No. 1)", by_desc("B", "1")], ["ACC A (Case No. 2)", by_desc("A", "2")], ["ACC A (Case No. 3)", by_desc("A", "3")]]);
  assert.equal(sum2(rows.filter((r) => r.id === "A").map((r) => w.get(r.key)!.nw)), la[0].nw);
});

test("수출 선택을 해제한 물품의 박스 배정은 다른 물품을 고쳐도 남고, 다시 선택하면 돌아옴", () => {
  const A = acc("A", 10), B = acc("B", 20);
  const prev = [{ ctn: "1", id: "A", qty: 5 }, { ctn: "2-3", id: "B", qty: 7 }];
  let doc = normalize_doc({ accessories: { A: { qty: 5, price: 1 }, B: { qty: 14, price: 2 } }, acc_cartons: prev });
  // B 해제: 목록에는 A만. A 수량을 6으로 고침 (화면 edit와 같은 방식)
  const rows = acc_carton_rows([A], doc);
  const edited = rows.map((r) => ({ ctn: r.ctn, id: r.id, qty: r.id === "A" ? 6 : r.qty }));
  doc = normalize_doc({ ...doc, acc_cartons: acc_cartons_keep_hidden(edited, doc.acc_cartons, ["A"]) });
  assert.deepEqual(doc.acc_cartons, [{ ctn: "1", id: "A", qty: 6 }, { ctn: "2-3", id: "B", qty: 7 }]);
  // B를 다시 선택: 박스 번호·박스별 수량·단가 그대로
  const back = acc_carton_rows([A, B], doc).filter((r) => r.id === "B");
  assert.deepEqual(back.map((r) => [r.ctn, r.qty, r.virtual]), [["2-3", 7, false]]);
  assert.deepEqual(accessory_lines([A, B], doc).map((l) => [l.qty, l.price]), [[6, 1], [7, 2]]);
});

test("수량 0만 든 박스는 PL 박스 수·빈 박스 무게·부피에 넣지 않음", () => {
  const A = acc("A", 10), B = acc("B", 20);
  const doc = normalize_doc({ acc_cartons: [{ ctn: "1", id: "A", qty: 3 }, { ctn: "2", id: "B", qty: 0 }] });
  const la = accessory_lines([A, B], doc);
  assert.equal(acc_box_total(acc_carton_rows([A, B], doc)), 1);
  const pl = form_data(doc, "sg", [], la).pl.filter((x) => x.acc);
  assert.deepEqual(pl.map((x) => [x.box, x.gw, x.cbm]), [[1, 1.23, 0.041], ["", 0, 0]]);
});

// ---------- PR #64 재재검토 (e47cab7 이후) ----------
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { acc_box_groups, acc_hidden_case_nos, acc_next_case_no, split_round } from "../src/features/export_documents/calc.ts";

test("수출 선택을 해제한 물품이 쓰는 박스 번호는 새 박스 번호로 주지 않음 → 다시 선택해도 3박스 · 3.90kg", () => {
  const A = acc("A", 100), B = acc("B", 100), C = acc("C", 100);
  let doc = normalize_doc({ accessories: { A: { qty: 1, price: 1 }, B: { qty: 1, price: 1 }, C: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "2", id: "B", qty: 1 }] });
  // B 해제, C 선택: 화면에는 A(1번 박스)만. [박스 추가]가 줄 번호
  const shown = ["A", "C"];
  const groups = acc_box_groups(acc_carton_rows([A, C], doc));
  assert.deepEqual(acc_hidden_case_nos(doc, shown), [2]);
  const no = acc_next_case_no(groups, acc_hidden_case_nos(doc, shown));
  assert.equal(no, 3);
  // C를 그 박스에 1개 넣고 B를 다시 선택
  const edited = [...acc_carton_rows([A, C], doc).filter((r) => !r.virtual).map((r) => ({ ctn: r.ctn, id: r.id, qty: r.qty })), { ctn: String(no), id: "C", qty: 1 }];
  doc = normalize_doc({ ...doc, acc_cartons: acc_cartons_keep_hidden(edited, doc.acc_cartons, shown) });
  const la = accessory_lines([A, B, C], doc);
  assert.equal(acc_box_total(acc_carton_rows([A, B, C], doc)), 3);
  const d = form_data(doc, "sg", [], la);
  assert.equal(sum2(d.pl.map((x) => x.gw)), 3.9);
  assert.equal(sum2(d.pl_plain!.map((x) => x.gw)), 3.9);
  // 이번엔 C를 해제: A·B 박스(1, 2)와 C의 3번을 모두 피해 4. 해제한 물품이 없으면 예전처럼 가장 큰 번호 다음, 박스가 없으면 1
  assert.equal(acc_next_case_no(acc_box_groups(acc_carton_rows([A, B], doc)), acc_hidden_case_nos(doc, ["A", "B"])), 4);
  assert.equal(acc_next_case_no(acc_box_groups(acc_carton_rows([A, B, C], doc)), []), 4);
  assert.equal(acc_next_case_no([], []), 1);
});

test("화면 [박스 추가]가 해제한 물품의 번호를 피하는 함수를 씀", () => {
  const src = readFileSync("src/features/export_documents/components/item_tables.tsx", "utf8");
  assert.match(src, /const next_no = \(\) => acc_next_case_no\(groups, hidden_nos\)/);
  assert.match(src, /acc_hidden_case_nos\(doc, lines\.map/);
});

test("split_round: 부피(셋째 자리)도 합계를 먼저 정하고 나눔", () => {
  assert.equal(Math.round(split_round(2.025, Array(50).fill(1), 3).reduce((a, x) => a + x, 0) * 1000) / 1000, 2.025);
  assert.deepEqual(split_round(0.081, [1, 1], 3), [0.041, 0.04]);
});

for (const [name, cartons] of [
  ["1박스씩 50줄", Array.from({ length: 50 }, (_, i) => ({ ctn: String(i + 1), id: "A", qty: 1 }))],
  ["1-50 한 줄", [{ ctn: "1-50", id: "A", qty: 50 }]],
  ["1-25와 26-50 두 줄", [{ ctn: "1-25", id: "A", qty: 25 }, { ctn: "26-50", id: "A", qty: 25 }]],
] as const) {
  test(`45×30×30cm 50박스 (${name}): PL·업로드 양식·엑셀 CBM 2.025`, async () => {
    const A = acc("A", 14);
    const doc = normalize_doc({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: [...cartons] });
    const la = accessory_lines([A], doc);
    const d = form_data(doc, "sg", [], la);
    const cbm = (rows: { cbm: number }[]) => Math.round(rows.reduce((a, x) => a + x.cbm, 0) * 1000) / 1000;
    assert.equal(cbm(d.pl), 2.025);
    assert.equal(cbm(d.pl_plain!), 2.025);
    assert.equal(la[0].cbm, 2.025);
    // 엑셀 PL TOTAL 줄의 CBM (J열 SUM 수식의 값)
    let xlsx: Blob | undefined;
    const g = globalThis as unknown as Record<string, unknown>;
    (globalThis.URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b: Blob) => { xlsx = b; return "blob:simulated"; };
    g.document = { createElement: () => ({ style: {}, click() {}, remove() {} }), body: { appendChild() {} } };
    const timeout = globalThis.setTimeout;
    g.setTimeout = (fn: () => void, ms: number, ...rest: unknown[]) => { const t = timeout(fn, ms, ...rest); if (ms === 60000) t.unref(); return t; };
    const { download_cipl_xlsx } = await import("../src/features/export_documents/excel_export.ts");
    await download_cipl_xlsx(d);
    g.setTimeout = timeout;
    const Excel = createRequire(pathToFileURL(process.cwd() + "/package.json"))("exceljs");
    const book = new Excel.Workbook();
    await book.xlsx.load(await xlsx!.arrayBuffer());
    let total: unknown = null;
    book.getWorksheet("PL").eachRow((row: { getCell: (c: number | string) => { value: unknown } }) => {
      if (row.getCell("B").value === "TOTAL") total = row.getCell("J").value;
    });
    assert.equal((total as { result?: number })?.result, 2.025, JSON.stringify(total));
  });
}
