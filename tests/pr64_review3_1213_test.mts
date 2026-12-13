// PR #64 3차 재검토(9d7511d 이후, 2026-12-13) 회귀 시험: 박스 번호 검사, 기본 박스 번호, 신고서 란별 포장개수, 팔레트 값 차이,
// 외부 엑셀 양식의 CBM·Case No., 예전 저장본, 여러 창 자동 저장, 가벼운 물품 중량·줄 금액, 같은 박스 중복 줄·Case No. 한도.
// 기본 PL 엑셀·외부 양식 엑셀·수출신고서의 실제 출력값을 함께 비교한다. 가상 제품·부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr64_review3_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import {
  CASE_NO_MAX, acc_box_groups, acc_box_problems, acc_box_total, acc_carton_rows, acc_merge_same_box, acc_next_case_no, acc_row_kg,
  accessory_lines, cipl_issues, form_data, output_blockers, product_lines,
} from "../src/features/export_documents/calc.ts";
import { fill_template, fill_values, scan_template } from "../src/features/export_documents/template_fill.ts";
import { build_declaration, build_lanes } from "../src/features/export_declaration/rules.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { CiplDoc, SourceAccessory } from "../src/features/export_documents/types.ts";

const Excel = createRequire(pathToFileURL(process.cwd() + "/package.json"))("exceljs");
const acc = (id: string, g: number, hsk10 = "4911100000"): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: hsk10.slice(0, 6), hsk10, hs_pending: null, unit_net_g: g,
});
const doc_of = (o: Partial<CiplDoc> & Record<string, unknown>) => normalize_doc(o);
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
type Cell = { value: unknown };
type Row = { getCell: (c: number | string) => Cell };

/** 기본 CI/PL 엑셀(내보내기)을 만들어 PL 시트 TOTAL 줄의 CBM·N.W·G.W 값을 읽는다 */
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
  const val = (v: unknown) => (v && typeof v === "object" && "result" in v ? (v as { result: number }).result : v) as number;
  let out: { cbm: number; nw: number; gw: number } | null = null;
  book.getWorksheet("PL").eachRow((row: Row) => {
    if (row.getCell("B").value === "TOTAL") out = { cbm: val(row.getCell("J").value), nw: val(row.getCell("K").value), gw: val(row.getCell("L").value) };
  });
  return out!;
}

/** 예전 값이 남은 외부 PL 양식 (머리글 10행, 품목 11~14행, TOTAL 15행) */
async function old_template(): Promise<ArrayBuffer> {
  const wb = new Excel.Workbook();
  const ws = wb.addWorksheet("PL");
  ws.getCell("A1").value = "PACKING LIST";
  ["No.", "Description of Goods", "Case No.", "Q'ty", "N.W", "G.W", "CBM", "Remark"].forEach((h, i) => { ws.getCell(10, i + 1).value = h; });
  ws.getCell("C11").value = 88; ws.getCell("G11").value = 15;
  ws.getCell("C12").value = 99; ws.getCell("G12").value = 3.5; ws.getCell("H12").value = "old note";
  ws.getCell("B15").value = "TOTAL"; ws.getCell("G15").value = 18.5;
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

// ---------- ① 박스 번호 검사 ----------
test("① A 1-2 · B 2-3처럼 박스 번호가 겹치면 출력을 막음 (PL 4박스 · 업로드 양식 3박스로 갈리던 것)", () => {
  const A = acc("A", 100), B = acc("B", 100);
  const doc = doc_of({ accessories: { A: { qty: 0, price: 1 }, B: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1-2", id: "A", qty: 2 }, { ctn: "2-3", id: "B", qty: 2 }] });
  const la = accessory_lines([A, B], doc);
  assert.ok(output_blockers(doc, [], la).some((m) => m.includes("Case No. 2이(가) 서로 다른 박스 묶음에 겹침")));
});

for (const [ctn, want] of [
  ["", "Case No. 미입력"], ["abc", "형식 오류"], ["3-1", "형식 오류"], ["0", "형식 오류"], [String(CASE_NO_MAX + 1), "형식 오류"], ["1-", "형식 오류"],
] as const) {
  test(`① 수량 있는 줄의 Case No. "${ctn}" → 출력 막힘 (${want})`, () => {
    const A = acc("A", 100);
    const doc = doc_of({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: [{ ctn, id: "A", qty: 5 }] });
    const msgs = output_blockers(doc, [], accessory_lines([A], doc));
    assert.ok(msgs.some((m) => m.includes(want)), JSON.stringify(msgs));
  });
}

test("① 맞는 번호(13, 1-12, 1, 3, 9999)와 수량 0 줄은 막지 않음", () => {
  const A = acc("A", 100), B = acc("B", 50);
  const doc = doc_of({ acc_cartons: [{ ctn: "13", id: "A", qty: 1 }, { ctn: "1-12", id: "A", qty: 12 }, { ctn: "14, 16", id: "B", qty: 2 }, { ctn: "9999", id: "B", qty: 1 }, { ctn: "x", id: "B", qty: 0 }] });
  assert.deepEqual(acc_box_problems([A, B], doc), []);
});

// ---------- ② 기본 빈 박스 ----------
test("② 해제한 물품이 1번 박스를 쓰면 기본 박스도 2번 (새 박스와 같은 규칙)", () => {
  const B = acc("B", 100), C = acc("C", 100);
  const doc = doc_of({ accessories: { B: { qty: 1, price: 1 } }, acc_cartons: [{ ctn: "1", id: "B", qty: 1 }] });
  const hidden = [1];   // B 해제 (acc_hidden_case_nos)
  const groups = acc_box_groups(acc_carton_rows([C], doc), [], acc_next_case_no([], hidden));
  assert.deepEqual(groups.map((g) => [g.ctn, g.items.length]), [["2", 0]]);
  void B;
});

test("② 물품을 넣기 전 기본 박스 번호를 바꾸면 그 번호를 기억 (화면 코드)", () => {
  const src = readFileSync("src/features/export_documents/components/item_tables.tsx", "utf8");
  assert.match(src, /acc_box_groups\(rows, empty, acc_next_case_no\(\[\], hidden_nos\)\)/);
  assert.match(src, /e\.includes\(g\.key\) \? e\.map\(\(k\) => \(k === g\.key \? v : k\)\) : g\.items\.length \? e : \[\.\.\.e, v\]/);
  // 기억한 번호로 묶음이 바뀜: 빈 박스 "2"가 있으면 기본 1번 박스는 생기지 않음
  assert.deepEqual(acc_box_groups([], ["2"]).map((g) => g.ctn), ["2"]);
});

// ---------- ③ 수출신고서 란별 포장개수 ----------
test("③ HS가 다른 A·B를 1번·2번 박스에 담으면 란마다 1박스 (목록 순서와 무관)", () => {
  const A = acc("A", 100, "4911100000"), B = acc("B", 100, "3924900000");
  const doc = doc_of({ accessories: { A: { qty: 0, price: 1 }, B: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 3 }, { ctn: "2", id: "B", qty: 4 }] });
  for (const list of [[A, B], [B, A]]) {
    const la = accessory_lines(list, doc);
    const lanes = build_lanes([], la);
    assert.deepEqual(Object.fromEntries(lanes.map((l) => [l.hs, l.boxes])), { "4911100000": 1, "3924900000": 1 });
  }
});

test("③ 섞어 담은 박스는 그 박스 안 순중량이 가장 큰 물품의 란에 (합 = 전체포장개수)", () => {
  const A = acc("A", 100, "4911100000"), B = acc("B", 20, "3924900000");
  // 3-4번(2박스): A 10개(1kg)·B 5개(0.1kg) → A. 5번: B만 → B
  const doc = doc_of({ acc_cartons: [{ ctn: "3-4", id: "B", qty: 5 }, { ctn: "3-4", id: "A", qty: 10 }, { ctn: "5", id: "B", qty: 2 }] });
  for (const list of [[A, B], [B, A]]) {
    const la = accessory_lines(list, doc);
    assert.deepEqual(Object.fromEntries(build_lanes([], la).map((l) => [l.hs, l.boxes])), { "4911100000": 2, "3924900000": 1 });
    const decl = build_declaration({ doc, country: "sg", lines: [], acc: la, cipl_blocked: false });
    const total = decl.common2.flatMap((s) => s.fields).find((f) => f.label === "전체포장개수")!;
    assert.match(JSON.stringify(total.cell), /"value":"3"/);
  }
});

// ---------- ④ 팔레트 값 ----------
const base = { code: "X", name_ko: "제품X", name_en: "Product X", net_content: 180, net_unit: "g", hs6: "190230", hsk10: null, hs_pending: null,
  units_per_ctn: 16, ctn_net_kg: 2.88, ctn_gross_kg: 3.58, ctn_size_cm: { l: 40, w: 30, h: 20 }, pallet_ctn: 40, pallet_size_cm: { l: 120, w: 100 }, pallet_h_cm: 15, pallet_kg: 20 };
const items = { X: { ctn: 0, price: 1, pack: 16 * 40 }, Y: { ctn: 0, price: 1, pack: 16 * 40 } };
const pallet_doc = () => doc_of({ items, pallet: { on: true, l: null, w: null, h: null, kg: null } });

test("④ 팔레트 1개 무게가 제품마다 다르면(20kg · 30kg) 제품 순서와 관계없이 출력을 막음", () => {
  const X = base, Y = { ...base, code: "Y", name_ko: "제품Y", pallet_kg: 30 };
  for (const ps of [[X, Y], [Y, X]]) {
    const ls = product_lines(ps as never, pallet_doc());
    const msgs = output_blockers(pallet_doc(), ls, []);
    assert.ok(msgs.some((m) => m.startsWith("팔레트 1개 무게가 제품마다 다름") && m.includes("제품X 20kg") && m.includes("제품Y 30kg")), JSON.stringify(msgs));
  }
});

test("④ 일부 제품만 팔레트 무게가 있으면 그 값을 쓰고(순서와 무관) 누락 목록에 알림", () => {
  const X = base, Y = { ...base, code: "Y", name_ko: "제품Y", pallet_kg: null };
  const kgs = [[X, Y], [Y, X]].map((ps) => {
    const ls = product_lines(ps as never, pallet_doc());
    assert.ok(!output_blockers(pallet_doc(), ls, []).some((m) => m.includes("제품마다 다름")));
    assert.ok(cipl_issues(pallet_doc(), "fr", ls, []).some((m) => m.includes("팔레트 1개 무게: 제품Y에 제품 관리 값이 없어")));
    return (form_data(pallet_doc(), "fr", ls, []) as { pallet_kg?: number }).pallet_kg;
  });
  assert.equal(kgs[0], kgs[1]);
});

// ---------- ⑤ 외부 엑셀 양식 ----------
test("⑤ 외부 PL 양식에 남은 CBM 15 · Case No. 88 · 99를 새 값으로 바꾸고, 채우지 않는 칸의 예전 값은 안내 (실제 엑셀 셀 확인)", async () => {
  const A = acc("A", 100);
  const doc = doc_of({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1-2", id: "A", qty: 2 }] });
  const la = accessory_lines([A], doc);
  const d = form_data(doc, "sg", [], la);
  const buf = await old_template();
  const scan = await scan_template(buf, fill_values(d, "KOREA"), d, "PL");
  assert.ok(scan.tables[0].notes.some((n) => n.includes('H12 "old note"')), JSON.stringify(scan.tables[0].notes));
  const out = await fill_template(buf, scan.placements);
  const wb = new Excel.Workbook();
  await wb.xlsx.load(out);
  const ws = wb.getWorksheet("PL");
  const v = (a: string) => { const x = ws.getCell(a).value; return x && typeof x === "object" && "result" in x ? x.result : x; };
  assert.deepEqual([v("B11"), v("C11"), v("E11"), v("F11"), v("G11")], ["ACC A", "1-2", 0.2, 2.6, 0.081]);
  // 품목이 없는 12행의 예전 Case No.·CBM은 지움, 합계 CBM은 새 값
  assert.ok(!v("C12") && !v("G12"), JSON.stringify([v("C12"), v("G12")]));
  assert.equal(v("G15"), 0.081);
  // 기본 PL 엑셀과 같은 합계
  const basic = await basic_pl_totals(d);
  assert.deepEqual([basic.cbm, basic.nw, basic.gw], [0.081, 0.2, 2.6]);
});

// ---------- ⑥ 예전 저장본 ----------
test("⑥ 예전 acc_boxes 3 · 박스 번호 없음 → 0박스로 나가지 않게 막고 예전 박스 수를 알림", () => {
  const A = acc("A", 100);
  const doc = doc_of({ accessories: { A: { qty: 30, price: 1 } }, acc_boxes: 3 });
  assert.equal(doc.acc_boxes_legacy, 3);
  const msgs = output_blockers(doc, [], accessory_lines([A], doc));
  assert.ok(msgs.some((m) => m.includes("Case No. 미입력") && m.includes("예전 저장본 박스 수 3개")), JSON.stringify(msgs));
  // 박스 번호를 배정하면 예전 박스 수는 버리고 막힘이 풀림
  const fixed = doc_of({ ...doc, acc_cartons: [{ ctn: "1-3", id: "A", qty: 30 }] });
  assert.equal(fixed.acc_boxes_legacy, null);
  assert.deepEqual(acc_box_problems([A], fixed), []);
});

test("⑥ 저장본 단가 빈 문자열은 미입력(무상 0 아님), 음수 단가·소수 수량은 그대로 두고 막음", () => {
  const A = acc("A", 100);
  const blank = doc_of({ accessories: { A: { qty: 1, price: "" } }, items: { P: { ctn: 0, price: "", pack: 1 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 1 }] });
  assert.equal(blank.accessories.A.price, null);
  assert.equal(blank.items.P.price, null);
  assert.ok(output_blockers(blank, [], accessory_lines([A], blank)).some((m) => m.includes("단가 미입력")));
  const neg = doc_of({ accessories: { A: { qty: 1, price: -2 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 1 }] });
  assert.ok(output_blockers(neg, [], accessory_lines([A], neg)).some((m) => m.includes("단가 -2은(는) 음수")));
  const dec = doc_of({ accessories: { A: { qty: 0, price: 1 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 1.5 }] });
  assert.equal(dec.acc_cartons[0].qty, 1.5);
  assert.ok(output_blockers(dec, [], accessory_lines([A], dec)).some((m) => m.includes("수량 1.5은(는) 0 이상 정수만")));
});

// ---------- ⑦ 여러 창 ----------
test("⑦ 새 탭은 빈 송장으로 시작하되 다른 창의 자동 저장값을 덮지 않음 (첫 창 새로고침 후에도 작업 유지)", async () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k) }; };
  const local = mem(), tab1 = mem(), tab2 = mem();
  const g = globalThis as unknown as { window?: unknown };
  const prev = g.window;
  const switch_tab = (session: ReturnType<typeof mem>) => { g.window = { localStorage: local, sessionStorage: session }; };
  try {
    const { load_store, save_store } = await import("../src/features/export_documents/storage.ts");
    // 첫 창: 바이어를 적어 자동 저장
    switch_tab(tab1);
    const s1 = load_store("u1");
    save_store({ ...s1, doc: { ...s1.doc, buyer: { ...s1.doc.buyer, company: "OLD BUYER" } } }, "u1");
    // 새 탭: 빈 송장, 저장값은 그대로
    switch_tab(tab2);
    assert.equal(load_store("u1").doc.buyer.company, "");
    // 같은 새 탭에서 수출신고서로 가도(다시 읽어도) 빈 송장
    assert.equal(load_store("u1").doc.buyer.company, "");
    // 첫 창 새로고침: 작업 유지
    switch_tab(tab1);
    assert.equal(load_store("u1").doc.buyer.company, "OLD BUYER");
    // 새 탭에서 [최신 내용 불러오기]를 누르면 저장값을 읽음
    switch_tab(tab2);
    assert.equal(load_store("u1", { latest: true }).doc.buyer.company, "OLD BUYER");
  } finally {
    g.window = prev;
  }
});

// ---------- ⑧ 가벼운 물품 · 줄 금액 ----------
test("⑧ 서로 다른 4g 물품 10개: 물품 N.W 합 0.04kg, 기본 PL 엑셀 TOTAL N.W 0.04 (0이 아님)", async () => {
  const list = Array.from({ length: 10 }, (_, i) => acc(`S${i}`, 4));
  const doc = doc_of({ accessories: Object.fromEntries(list.map((a) => [a.option_id, { qty: 0, price: 0 }])), acc_cartons: list.map((a) => ({ ctn: "1", id: a.option_id, qty: 1 })) });
  const la = accessory_lines(list, doc);
  assert.equal(r2(la.reduce((a, l) => a + l.nw, 0)), 0.04);
  assert.ok(la.every((l) => Math.abs(l.nw - 0.004) <= 0.01));
  const d = form_data(doc, "sg", [], la);
  assert.equal(r2(d.pl.reduce((a, x) => a + x.nw, 0)), 0.04);
  assert.equal(r2(d.pl_plain!.reduce((a, x) => a + x.nw, 0)), 0.04);
  const basic = await basic_pl_totals(d);
  assert.equal(basic.nw, 0.04);
  assert.equal(basic.gw, 1.24);
});

test("⑧ USD 0.005 물품을 3박스에 1개씩: 줄 금액 합 = CI 금액 = TOTAL", () => {
  const A = acc("A", 10);
  const doc = doc_of({ currency: "USD", accessories: { A: { qty: 0, price: 0.005 } }, acc_cartons: [{ ctn: "1", id: "A", qty: 1 }, { ctn: "2", id: "A", qty: 1 }, { ctn: "3", id: "A", qty: 1 }] });
  const la = accessory_lines([A], doc);
  const rows = acc_carton_rows([A], doc);
  const w = acc_row_kg(la, rows, "USD");
  const amts = rows.map((r) => w.get(r.key)!.amt);
  assert.equal(la[0].amt, 0.02);
  assert.equal(r2(amts.reduce((a, x) => a + x, 0)), 0.02);
  assert.equal(form_data(doc, "sg", [], la).ci[0].amt, 0.02);
  assert.match(readFileSync("src/features/export_documents/components/item_tables.tsx", "utf8"), /const amt = kg_of\.get\(r\.key\)\?\.amt \?\? 0;/);
});

// ---------- 후속 2건 ----------
test("후속: 같은 물품을 같은 박스 번호로 바꾸면 한 줄로 합침 (1-2와 1, 2도 같은 박스)", () => {
  assert.deepEqual(acc_merge_same_box([{ ctn: "1", id: "A", qty: 2 }, { ctn: "2", id: "A", qty: 1 }, { ctn: "1", id: "A", qty: 3 }, { ctn: "1", id: "B", qty: 4 }]),
    [{ ctn: "1", id: "A", qty: 5 }, { ctn: "2", id: "A", qty: 1 }, { ctn: "1", id: "B", qty: 4 }]);
  assert.deepEqual(acc_merge_same_box([{ ctn: "1-2", id: "A", qty: 2 }, { ctn: "1, 2", id: "A", qty: 2 }]), [{ ctn: "1-2", id: "A", qty: 4 }]);
  assert.match(readFileSync("src/features/export_documents/components/item_tables.tsx", "utf8"), /acc_merge_same_box\(fn\(/);
});

test("후속: 9999번 박스 다음에는 새 박스를 만들지 않고 알림", () => {
  assert.equal(acc_next_case_no([{ key: "9999", ctn: "9999", nos: [9999], items: [] }], []), CASE_NO_MAX + 1);
  assert.match(readFileSync("src/features/export_documents/components/item_tables.tsx", "utf8"), /if \(n > CASE_NO_MAX\) \{ set_box_msg\(/);
});

// ---------- 통합 대조: 기본 PL 엑셀 · 외부 양식 · 수출신고서 ----------
test("통합: 제품 1 + 부속물품 3(혼합 박스·여러 박스) → 기본 PL 엑셀·외부 양식 합계·신고서 총중량·포장개수가 같음", async () => {
  const P = { ...base, pallet_ctn: null };
  const A = acc("A", 14, "4911100000"), B = acc("B", 330, "3924900000"), C = acc("C", 4, "4821100000");
  const doc = doc_of({
    items: { X: { ctn: 0, price: 1.5, pack: 16 * 3 } },
    accessories: { A: { qty: 0, price: 0.3 }, B: { qty: 0, price: 2 }, C: { qty: 0, price: 0 } },
    acc_cartons: [{ ctn: "1-3", id: "A", qty: 30 }, { ctn: "1-3", id: "C", qty: 7 }, { ctn: "4", id: "B", qty: 2 }, { ctn: "5", id: "A", qty: 1 }],
  });
  const ls = product_lines([P] as never, doc);
  const la = accessory_lines([A, B, C], doc);
  assert.deepEqual(output_blockers(doc, ls, la).filter((m) => !m.includes("수출자 정보") && !m.includes("Country of Origin")), []);
  const d = form_data(doc, "sg", ls, la);
  const basic = await basic_pl_totals(d);
  const sum = (rows: { nw: number; gw: number; cbm?: number }[]) => ({ cbm: r3(rows.reduce((a, x) => a + (x.cbm ?? 0), 0)), nw: r2(rows.reduce((a, x) => a + x.nw, 0)), gw: r2(rows.reduce((a, x) => a + x.gw, 0)) });
  assert.deepEqual(sum(d.pl), basic);
  assert.deepEqual(sum(d.pl_plain!), basic);
  const fv = fill_values(d, "KOREA");
  assert.equal(parseFloat(String(fv.total_gw).replace(/,/g, "")), basic.gw);
  const decl = build_declaration({ doc, country: "sg", lines: ls, acc: la, cipl_blocked: false });
  const field = (label: string) => JSON.stringify(decl.common2.flatMap((s) => s.fields).find((f) => f.label === label)!.cell);
  assert.match(field("총중량"), new RegExp(`"value":"${basic.gw.toFixed(2)}"`));
  // 박스: 제품 3 + 부속물품 1-3·4·5 = 5 → 8. 란별 합도 8
  const boxes = 3 + acc_box_total(acc_carton_rows([A, B, C], doc));
  assert.equal(boxes, 8);
  assert.match(field("전체포장개수"), /"value":"8"/);
  assert.equal(build_lanes(ls, la).reduce((a, l) => a + l.boxes, 0), 8);
  // 섞어 담은 1-3번은 순중량이 큰 A(14g × 30 = 420g > 4g × 7)의 란
  assert.deepEqual(la.map((l) => [l.a.option_id, l.ctn]), [["A", 4], ["B", 1], ["C", 0]]);
});
