// 부속물품 박스 묶음 입력 (2026-12-13 요청: 박스를 먼저 두고 그 안에 물품을 넣는 방식). 가상 부속물품만 쓰고 공용 DB·네트워크는 쓰지 않는다.
// 실행: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/acc_box_groups_1213_test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACC_BOX_KG, acc_box_groups, acc_box_tare, acc_carton_rows, accessory_lines, form_data } from "../src/features/export_documents/calc.ts";
import { normalize_doc } from "../src/features/export_documents/storage.ts";
import type { SourceAccessory } from "../src/features/export_documents/types.ts";

const acc = (id: string): SourceAccessory => ({
  option_id: id, name_ko: `부속 ${id}`, option_name: "", name_en: `ACC ${id}`, hs6: "491110", hsk10: "4911100000", hs_pending: null,
  unit_net_g: 110,   // 2026-12-13: 부속물품 중량은 개당 순중량만 (예전 CTN 11kg ÷ 100개와 같은 개당 110g)
});
const A = acc("A"), B = acc("B"), C = acc("C");
const shape = (gs: ReturnType<typeof acc_box_groups>) => gs.map((g) => [g.ctn, g.items.map((x) => x.r.id)]);

test("아무것도 넣지 않았으면 1번 박스 하나만 비어 있고, 물품은 어느 박스에도 없음", () => {
  const doc = normalize_doc({});
  const rows = acc_carton_rows([A, B], doc);
  assert.deepEqual(shape(acc_box_groups(rows)), [["1", []]]);
  assert.deepEqual(accessory_lines([A, B], doc).map((l) => l.qty), [0, 0]);
});

test("같은 박스 번호의 줄은 한 박스로 묶고 박스 번호 순서로 놓음", () => {
  const doc = normalize_doc({ acc_cartons: [{ ctn: "2", id: "A", qty: 5 }, { ctn: "1", id: "A", qty: 13 }, { ctn: "1", id: "B", qty: 13 }, { ctn: "1", id: "C", qty: 5 }] });
  const gs = acc_box_groups(acc_carton_rows([A, B, C], doc));
  assert.deepEqual(shape(gs), [["1", ["A", "B", "C"]], ["2", ["A"]]]);
  // 같은 물품이 두 박스에 있으면 CI 수량은 합 (단가는 물품마다 하나)
  assert.deepEqual(accessory_lines([A, B, C], doc).map((l) => l.qty), [18, 13, 5]);
});

test("예전 화면이 저장한 번호·수량 없는 줄은 박스에 넣지 않은 물품으로 봄", () => {
  const doc = normalize_doc({ acc_cartons: [{ ctn: "", id: "A", qty: 0 }, { ctn: "2", id: "B", qty: 0 }] });
  assert.deepEqual(shape(acc_box_groups(acc_carton_rows([A, B], doc))), [["2", ["B"]]]);
});

test("막 추가한 빈 박스는 번호 순서에 끼고, 이미 있는 번호면 겹쳐 만들지 않음", () => {
  const doc = normalize_doc({ acc_cartons: [{ ctn: "1", id: "A", qty: 3 }] });
  const rows = acc_carton_rows([A], doc);
  assert.deepEqual(shape(acc_box_groups(rows, ["3", "1", "x"])), [["1", ["A"]], ["3", []]]);
});

test("예전 저장본의 번호 없는 줄(수량 있음)은 번호 빈 박스로, 번호 형식이 틀린 줄은 그 글자 그대로 따로 묶음", () => {
  const doc = normalize_doc({ accessories: { A: { qty: 40, price: 0 } }, acc_cartons: [{ ctn: "A1", id: "B", qty: 2 }] });
  const gs = acc_box_groups(acc_carton_rows([A, B], doc));
  assert.deepEqual(gs.map((g) => [g.ctn, g.nos, g.items.map((x) => x.r.id)]), [["", [], ["A"]], ["A1", null, ["B"]]]);
});

test("빈 박스 무게 1.2kg: PL에서 박스 칸이 있는 줄의 G.W.에 박스 수만큼 더하고, 물품별 줄(업로드 양식)은 첫 줄에 모아 더함", () => {
  assert.equal(ACC_BOX_KG, 1.2);
  assert.equal(acc_box_tare(12), 14.4);
  const doc = normalize_doc({
    accessories: { A: { qty: 0, price: 0 }, B: { qty: 0, price: 0 } },
    acc_cartons: [{ ctn: "1", id: "A", qty: 50 }, { ctn: "1", id: "B", qty: 20 }, { ctn: "2-3", id: "A", qty: 100 }],
  });
  const la = accessory_lines([A, B], doc);
  // 물품 G.W.는 내용물만 (2026-12-13: 개당 순중량 110g × 수량 = N.W.)
  assert.deepEqual(la.map((l) => l.gw), [16.5, 2.2]);
  const d = form_data(doc, "sg", [], la);
  const pl = d.pl.filter((x) => x.acc);
  assert.deepEqual(pl.map((x) => [x.desc, x.box, x.gw]), [
    ["ACC A (Case No. 1)", 1, 5.5 + 1.2],
    ["ACC B (Case No. 1)", "", 2.2],
    ["ACC A (Case No. 2-3)", 2, 11 + 2.4],
  ]);
  assert.match(pl[0].how!.gw!, /빈 박스 1\.2kg × 1박스/);
  const plain = d.pl_plain!.filter((x) => x.acc);
  assert.deepEqual(plain.map((x) => x.gw), [round2(16.5 + 3.6), 2.2]);
  // 두 방식의 합계 G.W.가 같음 (PL TOTAL · 업로드 양식 합계 · 수출신고서 총중량)
  const sum = (xs: { gw: number }[]) => round2(xs.reduce((a, x) => a + x.gw, 0));
  assert.equal(sum(pl), sum(plain));
  assert.equal(sum(pl), round2(18.7 + 3.6));
});
const round2 = (v: number) => Math.round(v * 100) / 100;

test("화면: 박스 추가 단추, 박스 칸 안의 물품 추가 선택칸, 물품 빼기가 있고 박스 삭제·예전 '다른 박스에 나눠 담기' 단추는 없음", () => {
  const src = readFileSync(new URL("../src/features/export_documents/components/item_tables.tsx", import.meta.url), "utf8");
  const card = src.slice(src.indexOf("export function AccessoryCard("));
  assert.match(card, /\+ 박스 추가/);
  assert.match(card, /<option value="">\+ 물품<\/option>/);   // 박스 칸 안 [+ 물품] (물품 추가, 12/14 27차 글자 변경)
  assert.match(card, /span > 1 && box_info/);   // 물품 한 줄인 박스는 세로로 늘리지 않음
  assert.doesNotMatch(card, /이 박스에 물품 넣기/);
  assert.doesNotMatch(card, /acc_add_row/);   // 물품 추가는 박스 칸 안에서 (줄을 따로 쓰지 않음)
  // 박스 삭제 단추 없음: 마지막 물품을 빼면 박스도 없어지고, 빈 박스가 있으면 박스 추가를 막음
  assert.doesNotMatch(card, /박스 삭제/);
  assert.match(card, /if \(g\.items\.length === 1\) set_empty\(\(e\) => e\.filter/);
  assert.match(card, /disabled=\{has_empty\}/);
  assert.match(card, /이 박스에서 빼기/);
  assert.match(card, /아직 박스에 넣지 않은 물품/);
  assert.doesNotMatch(card, /다른 박스에 나눠 담기/);
  assert.doesNotMatch(card, /45×30×30/);
  // 박스는 맨 왼쪽 칸 하나로 합침 (박스마다 머리 줄을 따로 두지 않음)
  assert.match(card, /rowSpan=\{span\} className=\{s\.acc_ctn_cell\}/);
  assert.doesNotMatch(card, /acc_box_head/);
  assert.match(card, /acc_box_tare\(boxes\)/);
});
