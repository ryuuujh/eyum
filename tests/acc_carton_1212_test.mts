// 부속물품 박스 번호(CTN No.)별 줄 (2026-12-12 요청). 가상 부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --import ./tests/ts_resolve_hook.mjs --test tests/acc_carton_1212_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessory_lines, acc_box_total, acc_carton_rows, acc_ctn_overlaps, ctn_no_text, form_data, parse_ctn_no } from "../src/features/export_documents/calc.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { SourceAccessory } from "../src/features/export_documents/types.ts";

const acc = (id: string): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: "491110", hsk10: "4911100000", hs_pending: null,
  units_per_ctn: 100, ctn_net_kg: 10, ctn_gross_kg: 11, ctn_size_cm: null,
});
const A = acc("A"), B = acc("B"), C = acc("C");

test("CTN No. 읽기와 표기", () => {
  assert.deepEqual(parse_ctn_no("13"), [13]);
  assert.deepEqual(parse_ctn_no("1-3"), [1, 2, 3]);
  assert.deepEqual(parse_ctn_no(" 5 , 1~2 "), [1, 2, 5]);
  assert.deepEqual(parse_ctn_no(""), []);
  assert.equal(parse_ctn_no("3-1"), null);
  assert.equal(parse_ctn_no("A1"), null);
  assert.equal(ctn_no_text([1, 2, 3, 5, 7, 8]), "1-3, 5, 7-8");
});

test("같은 번호 여러 줄 = 혼합 박스, 물품 수량은 줄 합, 총 박스는 서로 다른 번호 수", () => {
  const doc = normalize_doc({
    accessories: { A: { qty: 0, price: 1 }, B: { qty: 0, price: 0 } },
    acc_cartons: [{ ctn: "1-12", id: "A", qty: 192 }, { ctn: "13", id: "A", qty: 8 }, { ctn: "13", id: "B", qty: 50 }],
  });
  const rows = acc_carton_rows([A, B, C], doc);
  assert.equal(rows.length, 4);   // C는 저장된 줄이 없어 빈 줄
  assert.equal(rows[3].virtual, true);
  assert.equal(acc_box_total(rows), 13);
  const la = accessory_lines([A, B, C], doc);
  assert.deepEqual(la.map((l) => l.qty), [200, 50, 0]);
  assert.equal(la[0].ctn, 13);
  const d = form_data(doc, "sg", [], la);
  const acc_pl = d.pl.filter((x) => x.acc);
  assert.deepEqual(acc_pl.map((x) => [x.desc, x.box, x.pack, x.box_span ?? (x.box_merged ? "m" : "")]), [
    ["ACC A (Case No. 1-12)", 12, 192, 1],
    ["ACC A (Case No. 13)", 1, 8, 2],
    ["ACC B (Case No. 13)", "", 50, "m"],
    ["ACC C", "", 0, ""],
  ]);
  assert.equal(acc_pl.reduce((a, x) => a + (Number(x.box) || 0), 0), 13);
  // 업로드 양식용은 물품별 (CI 순서)
  assert.deepEqual(d.pl_plain!.filter((x) => x.acc).map((x) => [x.desc, x.pack]), [["ACC A", 200], ["ACC B", 50], ["ACC C", 0]]);
});

test("다른 번호 묶음에 겹친 박스 번호를 찾음", () => {
  const doc = normalize_doc({ acc_cartons: [{ ctn: "1-12", id: "A", qty: 10 }, { ctn: "12", id: "B", qty: 5 }, { ctn: "1-12", id: "B", qty: 1 }] });
  assert.deepEqual(acc_ctn_overlaps(acc_carton_rows([A, B], doc)), [12]);
});

test("예전 저장값(acc_boxes)은 버리고, 저장된 줄이 없으면 물품 수량 그대로 빈 CTN No. 줄", () => {
  const doc = normalize_doc({ acc_boxes: 3, accessories: { A: { qty: 40, price: 0 } } });
  assert.equal("acc_boxes" in doc, false);
  const rows = acc_carton_rows([A], doc);
  assert.deepEqual(rows.map((r) => [r.ctn, r.qty, r.virtual]), [["", 40, true]]);
  assert.equal(accessory_lines([A], doc)[0].qty, 40);
  assert.equal(accessory_lines([A], doc)[0].ctn, 0);
});
