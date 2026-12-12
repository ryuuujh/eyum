// 혜윰 양식 그대로 CI 시트 + PL 시트 엑셀 (Claude, 11/30). HYEYUM_CI_PL.xlsx 기준 병합·테두리·Verdana·열 너비.
// 금액·합계는 엑셀 수식이라 파일에서 단가를 고쳐도 다시 계산된다. 브라우저에서 만든다 (exceljs는 필요할 때 불러옴).
import type { Border, CellRichTextValue, CellValue, Worksheet } from "exceljs";
import { currency_info, type DocData } from "./calc";
import { decl_lines } from "./fta_origin";
import { ci_widths, pl_widths } from "./col_widths";

const XV = { name: "Verdana", size: 10 };
const THIN: Partial<Border> = { style: "thin" };
/** 회계 서식: 통화 기호 왼쪽 · 숫자 오른쪽 (KRW·JPY는 소수 없음, 단가가 최소 단위로 안 떨어지면 소수 4자리) */
const fmt_money = (cur: string | undefined, dp?: number) => {
  const c = currency_info(cur);
  const d = dp ?? c.dp;
  const n = d ? `#,##0.${"0".repeat(d)}` : "#,##0";
  return `_("${c.symbol}"* ${n}_);_("${c.symbol}"* \\(${n}\\);_("${c.symbol}"* "-"??_);_(@_)`;
};
const whole = (v: number, dp: number) => Math.abs(v * 10 ** dp - Math.round(v * 10 ** dp)) < 1e-6;
const FMT_INT = "#,##0";
const FMT_2 = "#,##0.00";
const FMT_3 = "0.000";
// TOTAL 칸은 숫자와 단위를 한 칸에 한 줄로 (12/11 요청: "76 CTNS" · "1,700 EA" · "3.420 CBM" · "KGS"). 값은 숫자, 단위는 표시 형식이라 합계 수식 그대로
const FMT_CTNS = '#,##0" CTNS"', FMT_EA = '#,##0" EA"', FMT_CBM = '0.000" CBM"', FMT_KGS = '#,##0.00" KGS"';

type Opt = { font?: { bold?: boolean; size?: number }; wrap?: boolean; v?: "top" | "middle" | "bottom"; h?: "left" | "center" | "right"; fmt?: string };

function rich(pairs: [string, string][], bold_values = false): CellRichTextValue {
  return { richText: pairs.flatMap(([l, v], i) => [
    { text: (i ? "\n" : "") + l, font: { ...XV, bold: true } },
    { text: v || "", font: { ...XV, bold: bold_values } },
  ]) };
}
const label = (t: string, v: string): CellRichTextValue => ({ richText: [{ text: t, font: { ...XV, bold: true } }, { text: "\n" + (v || ""), font: XV }] });

function put(ws: Worksheet, ref: string, val: CellValue, o: Opt = {}) {
  const c = ws.getCell(ref);
  // 서식 있는 글자의 빈 조각(text "")은 빼고 쓴다. 빈 조각이 하나라도 있으면 Excel이 "내용에 문제가 있습니다… 복구하시겠습니까?"를 띄우고
  // sharedStrings의 문자열 속성을 복구한다 (12/11 Excel 16 실제 확인: 빈 조각 있는 파일만 열기 실패, 빼면 정상)
  if (val && typeof val === "object" && "richText" in val) {
    const runs = val.richText.filter((x) => x.text !== "");
    val = runs.length ? { richText: runs } : "";
  }
  c.value = val;
  c.font = { ...XV, ...(o.font ?? {}) };
  c.alignment = { wrapText: o.wrap !== false, vertical: o.v ?? "top", horizontal: o.h ?? "left" };
  if (o.fmt) c.numFmt = o.fmt;
  return c;
}
function box(ws: Worksheet, r1: number, c1: number, r2: number, c2: number, sides = "lrtb") {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
    const cell = ws.getCell(r, c);
    const b = { ...(cell.border ?? {}) };
    if (sides.includes("l") && c === c1) b.left = THIN;
    if (sides.includes("r") && c === c2) b.right = THIN;
    if (sides.includes("t") && r === r1) b.top = THIN;
    if (sides.includes("b") && r === r2) b.bottom = THIN;
    cell.border = b;
  }
}
function merge(ws: Worksheet, range: string, val: CellValue, o: Opt = {}, sides = "lrtb") {
  ws.mergeCells(range);
  const [a, b] = range.split(":");
  put(ws, a, val, o);
  const s = ws.getCell(a), e = ws.getCell(b);
  if (sides) box(ws, Number(s.row), Number(s.col), Number(e.row), Number(e.col), sides);
}
const joined = (pairs: [string, string][]) => pairs.map(([l, v]) => l + (v || "")).join("\n");
// 칸 높이 (pt): Verdana 10pt 한 줄 15pt(엑셀이 화면 배율에 따라 더 높게 그려도 잘리지 않게 여유), 위아래 여백 6pt.
// 열 너비 1 = 기본 글꼴 글자 1개 폭이고 Verdana는 그보다 넓어(굵은 글씨·대문자 포함) 글자당 1.2로 센다. 단어 중간에서 끊기지 않는 몫까지 한 줄 더
const LINE_PT = 15, PAD_PT = 6;
export function text_lines(text: string, width: number): number {
  const per = Math.max(1, Math.floor((width - 1) / 1.2));
  return String(text ?? "").split("\n").reduce((n, line) => {
    if (line.length <= per) return n + 1;
    let rows = 1, used = 0;
    for (const word of line.split(" ")) {
      const len = word.length + (used ? 1 : 0);
      if (used + len <= per) used += len;
      else { rows += Math.ceil(Math.max(1, word.length) / per); used = word.length > per ? word.length % per || per : word.length; }
    }
    return n + rows;
  }, 0);
}
export const text_height = (text: string, width: number) => Number((text_lines(text, width) * LINE_PT + PAD_PT).toFixed(2));

function build_ci(ws: Worksheet, d: DocData) {
  // 품명(B) 오른쪽에 HS Code(C). 품명 칸 폭을 나눠 전체 폭(149.8)은 그대로, 위쪽 칸은 왼쪽 A~C · 오른쪽 D~G
  // 열 너비: 머리글·값이 잘리지 않게 글자 폭으로 계산 (12/11 요청, col_widths.ts)
  ci_widths(d).forEach((w, i) => (ws.getColumn(i + 1).width = w));
  merge(ws, "A1:G1", "COMMERCIAL INVOICE", { font: { size: 24, bold: true }, h: "center", v: "middle" });
  ws.getRow(1).height = 30;
  merge(ws, "A2:C3", joined(d.shipper));
  merge(ws, "D2:G2", rich([["Invoice No: ", d.inv_no], ["Invoice Date: ", d.inv_date]]));
  merge(ws, "D3:G3", label("Method and term of payment", d.payment));
  merge(ws, "A4:C4", rich(d.consignee), { v: "middle" });
  merge(ws, "D4:G4", rich(d.bank, true), { v: "middle" });
  merge(ws, "A5:C5", label("Notify Party", d.notify));
  merge(ws, "D5:G5", label("Terms of delivery", d.terms));
  merge(ws, "A6:C6", label("Port of Loading", d.pol));
  merge(ws, "D6:G6", label("Final Destination", d.dest));
  merge(ws, "A7:C7", label("Vessel", d.vessel));
  merge(ws, "D7:G7", label("Sailing on or about", d.sailing));
  merge(ws, "A8:C8", "");
  merge(ws, "D8:G8", label("Remark", d.remark));
  merge(ws, "A9:G9", "");
  // 위쪽 칸 높이 (12/12 요청: 고정 높이라 긴 주소·여러 줄이 잘렸음): 칸 너비와 글자 수로 줄 수를 세어 내용이 다 보이게
  const w_left = [1, 2, 3].reduce((a, c) => a + (ws.getColumn(c).width ?? 10), 0);
  const w_right = [4, 5, 6, 7].reduce((a, c) => a + (ws.getColumn(c).width ?? 10), 0);
  const fit = (text: string, width: number) => text_height(text, width);
  const h2 = fit(joined([["Invoice No: ", d.inv_no], ["Invoice Date: ", d.inv_date]]), w_right);
  const h3 = Math.max(fit(`Method and term of payment\n${d.payment}`, w_right), fit(joined(d.shipper), w_left) - h2);
  ([
    [2, h2], [3, h3],
    [4, Math.max(fit(joined(d.consignee), w_left), fit(joined(d.bank), w_right))],
    [5, Math.max(fit(`Notify Party\n${d.notify}`, w_left), fit(`Terms of delivery\n${d.terms}`, w_right))],
    [6, Math.max(fit(`Port of Loading\n${d.pol}`, w_left), fit(`Final Destination\n${d.dest}`, w_right))],
    [7, Math.max(fit(`Vessel\n${d.vessel}`, w_left), fit(`Sailing on or about\n${d.sailing}`, w_right))],
    [8, fit(`Remark\n${d.remark}`, w_right)],
  ] as const).forEach(([r, h]) => (ws.getRow(r).height = h));
  const c = currency_info(d.currency), tag = c.code !== "USD" ? ` (${c.code})` : "";
  const FMT_MONEY = fmt_money(c.code);
  ["No.", "Description of Goods", "HS Code", "Unit", "Q'TY", `Unit Price${tag}`, `Amount${tag}`].forEach((t, i) => {
    put(ws, ws.getCell(10, i + 1).address, t, { font: { bold: true }, h: "center", v: "middle" });
    box(ws, 10, i + 1, 10, i + 1);
  });
  let r = 11;
  d.ci.forEach((x, i) => {
    put(ws, "A" + r, i + 1, { font: { bold: true }, h: "center", v: "middle" });
    put(ws, "B" + r, x.desc, { v: "middle" });
    put(ws, "C" + r, x.hs || "", { h: "center", v: "middle" });   // HS가 없으면 빈칸 (서류에 "(미확정)"을 찍지 않음)
    put(ws, "D" + r, x.unit, { h: "center", v: "middle" });
    put(ws, "E" + r, x.qty, { h: "center", v: "middle", fmt: FMT_INT });
    put(ws, "F" + r, x.price, { h: "center", v: "middle", fmt: whole(x.price, c.dp) ? FMT_MONEY : fmt_money(c.code, 4) });
    put(ws, "G" + r, { formula: `ROUND(F${r}*E${r},${c.dp})`, result: Number(x.amt.toFixed(c.dp)) }, { h: "right", v: "middle", fmt: FMT_MONEY });
    for (let c = 1; c <= 7; c++) box(ws, r, c, r, c);
    r++;
  });
  const total = d.ci.reduce((a, x) => a + x.amt, 0);
  merge(ws, `A${r}:F${r}`, "Total Amount", { font: { bold: true }, h: "center", v: "middle" });
  put(ws, "G" + r, { formula: d.ci.length ? `SUM(G11:G${r - 1})` : "0", result: Number(total.toFixed(c.dp)) }, { font: { bold: true }, h: "right", v: "middle", fmt: FMT_MONEY });
  box(ws, r, 7, r, 7);
  r++;
  merge(ws, `A${r}:G${r}`, "", {}, "lrt");
  r++;
  // FTA 원산지신고 문안 (12/08): 제목 없이 문안만 따옴표·굵게·가운데. 장소와 날짜는 서류에 이미 있어 적지 않는다. 서명은 아래 SIGNED BY 칸에 손으로, 서명자 성명은 그 칸 아래쪽
  const od = d.origin_decl;
  if (od) {
    merge(ws, `A${r}:G${r}`, decl_lines(od.text).filter(Boolean).join("\n"), { font: { bold: true }, h: "center", v: "middle" }, "lr");
    ws.getRow(r).height = 44;
    r++;
  }
  merge(ws, `A${r}:C${r}`, "SIGNED BY", { h: "right", v: "middle" }, "l");
  merge(ws, `D${r}:G${r}`, od ? { richText: [{ text: "Name: ", font: { ...XV, bold: true } }, { text: od.name, font: XV }] } : "", { h: "center", v: "bottom" }, "r");
  ws.getRow(r).height = 104.5;
  r++;
  merge(ws, `A${r}:G${r}`, d.footer, { h: "center", v: "middle" }, "lrb");
  ws.getRow(r).height = 36;
  ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function build_pl(ws: Worksheet, d: DocData) {
  // CI와 전체 너비(149.8)를 맞춘다. 오른쪽 7칸: CTN · Q'TY/CTN · Q'TY (EA) · Dimension · CBM · N.W. (KGS) · G.W. (KGS) (12/04: 박스 크기·부피 추가, 12/11 머리글 통일)
  // 열 너비 (12/11 요청): 수량 칸을 넓히고 Dimension · 중량 칸을 줄임. 팔레트별은 위쪽 왼쪽 · 오른쪽이 반반이 아니어도 됨
  // 팔레트별 PL(12/11 요청): 위쪽 왼쪽(SHIPPER·CONSIGNEE 등, A:F)과 오른쪽(Packing List No. 등, G:L)을 50:50,
  // 왼쪽 아래에 Pallet No.·No.·품명·HS Code·CTN/PLT·Pks/CTN, 오른쪽 아래에 Pack·Dimension(H:I)·CBM·N.W.·G.W. (12/11 후속 요청)
  // Port of Loading | Final Destination 등은 A:C | D:F
  const pal = !!d.pl_by_pallet;
  // 열 너비: 머리글("Dimension (CM)")·값·TOTAL이 절대 잘리지 않게 글자 폭으로 계산하고 남는 폭은 품명 칸 (12/11 요청, col_widths.ts)
  const widths = pl_widths(d);
  // 위쪽 왼쪽 칸 끝 · 오른쪽 칸 시작. 팔레트별은 A:F | G:L (12/11 후속 요청: Q'TY/CTN까지 왼쪽, Q'TY (EA)부터 오른쪽)
  // 지금 형식은 A:G | H:L (12/11 요청: 팔레트 적재를 안 할 때도 Q'TY/CTN까지 왼쪽 칸)
  const LE = pal ? "F" : "G", le = pal ? 6 : 7, RS = pal ? "G" : "H", rs = pal ? 7 : 8;
  const C = pal ? { box: 5, pks: 6, pack: 7, dim: 8, dim2: 9 } : { box: 6, pks: 7, pack: 8, dim: 9, dim2: 9 };
  const col = (c: number) => ws.getColumn(c).letter;
  const BX = col(C.box), PK = col(C.pks), PA = col(C.pack);
  // Port of Loading | Final Destination 나누는 곳: 팔레트별 A:C | D:F, 지금 형식 A:D | E:G (품명 칸 끝에서 나눠 거의 반반)
  const half = pal ? { l: "C", r: "D", l_end: 3 } : { l: "D", r: "E", l_end: 4 };
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const head: Opt = { font: { bold: true }, v: "middle" };
  merge(ws, "A1:L1", "PACKING LIST", { font: { size: 24, bold: true }, h: "center", v: "middle" });
  ws.getRow(1).height = 30;
  merge(ws, `A2:${LE}7`, rich(d.pl_shipper), { v: "middle" });
  // 칸 제목·값은 칸 너비 전체로 병합하고 줄바꿈 없이
  merge(ws, `${RS}2:L2`, "Packing List No. & Date ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, `${RS}3:L3`, d.pl_no, { wrap: false, h: "center", v: "middle" }, "");
  merge(ws, `${RS}4:L4`, d.pl_date, { wrap: false, h: "center", v: "middle" }, "");
  merge(ws, `${RS}5:L5`, "Terms of Payment ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, `${RS}6:L7`, d.payment, { v: "middle" }, "");
  box(ws, 2, rs, 4, 12);
  box(ws, 5, rs, 7, 12);
  merge(ws, `A8:${LE}13`, rich(d.consignee), { v: "middle" });
  // SHIPPER(2~7행)·CONSIGNEE(8~13행) 높이를 내용 줄 수에 맞춘다 (12/12: 칸 너비로 줄바꿈을 세어, CI 위쪽 칸과 같은 방식. 예전 68자 고정은 잘렸음)
  const w_pl_left = Array.from({ length: le }, (_, i) => ws.getColumn(i + 1).width ?? 10).reduce((a, b) => a + b, 0);
  ([[2, 7, d.pl_shipper], [8, 13, d.consignee]] as const).forEach(([r1, r2, p]) => {
    const h = Math.max(14, text_height(joined(p), w_pl_left) / (r2 - r1 + 1));
    for (let r = r1; r <= r2; r++) ws.getRow(r).height = Number(h.toFixed(2));
  });
  merge(ws, `${RS}8:L8`, "Remarks ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, `${RS}9:L21`, d.pl_remark, {}, "");
  box(ws, 8, rs, 21, 12);
  merge(ws, `A14:${LE}14`, "Notify Party ;", { ...head, wrap: false }, "");
  merge(ws, `A15:${LE}15`, d.notify, {}, "");
  box(ws, 14, 1, 15, le);
  merge(ws, `A16:${half.l}16`, "Port of Loading ;", { ...head, wrap: false }, "");
  merge(ws, `${half.r}16:${LE}16`, "Final Destination ;", { ...head, wrap: false }, "");
  merge(ws, `A17:${half.l}17`, d.pol, { v: "middle", wrap: false }, "");
  merge(ws, `${half.r}17:${LE}17`, d.dest, { v: "middle", wrap: false }, "");
  merge(ws, `A18:${half.l}18`, "Vessel/Flight ;", { ...head, wrap: false }, "");
  merge(ws, `${half.r}18:${LE}18`, "Sailing on or about ;", { ...head, wrap: false }, "");
  merge(ws, `A19:${half.l}19`, d.vessel, { v: "middle", wrap: false }, "");
  merge(ws, `${half.r}19:${LE}19`, d.sailing, { v: "middle", wrap: false }, "");
  merge(ws, `A20:${half.l}20`, "Port of Discharge ;", { ...head, wrap: false }, "");
  merge(ws, `A21:${half.l}21`, d.pod, { v: "middle", wrap: false }, "");
  merge(ws, `${half.r}20:${LE}20`, "Marks & Numbers ;", { ...head, wrap: false }, "");
  merge(ws, `${half.r}21:${LE}21`, d.marks, { v: "middle" }, "");
  [16, 18, 20].forEach((a) => { box(ws, a, 1, a + 1, half.l_end); box(ws, a, half.l_end + 1, a + 1, le); });
  put(ws, "A22", d.pl_by_pallet ? "Pallet No." : "No.", { ...head, h: "center" });
  // 팔레트별 PL(12/11): B 품목 No.(CI 번호), C 품명, D HS Code, E Box/PLT
  if (pal) {
    ([[2, "No."], [3, "Description of Goods"], [4, "HS Code"]] as const).forEach(([c, t]) => { put(ws, ws.getCell(22, c).address, t, { ...head, h: c === 3 ? "left" : "center" }); box(ws, 22, c, 22, c, "lt"); });
  } else {
    merge(ws, "B22:D22", "Description of Goods", head, "lt");
    put(ws, "E22", "HS Code", { ...head, h: "center" });
    box(ws, 22, 5, 22, 5, "lt");
  }
  ([[C.box, pal ? "CTN/PLT" : "CTN"], [C.pks, "Q'TY/CTN"], [C.pack, "Q'TY (EA)"], [C.dim, "Dimension (CM)"], [10, "CBM"], [11, "N.W. (KGS)"], [12, "G.W. (KGS)"]] as const).forEach(([c, t]) => {
    if (c === C.dim && C.dim2 > C.dim) merge(ws, `${col(c)}22:${col(C.dim2)}22`, t, { ...head, h: "center" }, "lrt");
    else { put(ws, ws.getCell(22, c).address, t, { ...head, h: "center", wrap: false }); box(ws, 22, c, 22, c, "lrt"); }
  });
  box(ws, 22, 1, 22, 5, "lt");

  let r = 23;
  const first = r;
  const product_rows: number[] = [];
  const box_extra: string[] = [];   // 묶은 팔레트 줄: TOTAL Box에 (팔레트 수 − 1) × Box/PLT를 더함
  // 덜 찬 박스가 있는 품목은 가득 찬 박스 줄 · 덜 찬 박스 줄로 나눠 적고 (12/04 요청),
  // 같은 품목의 No. · Description of Goods · HS Code는 세로로 병합한다 (12/07 요청)
  d.pl.forEach((x, i) => {
    const rows = x.parts ?? [x];
    const r0 = r, r1 = r + rows.length - 1;
    const span = (c1: number, c2: number, val: CellValue, o: Opt) => {
      if (r1 === r0 && c1 === c2) { put(ws, ws.getCell(r0, c1).address, val, o); box(ws, r0, c1, r0, c1); }
      else merge(ws, `${ws.getCell(r0, c1).address}:${ws.getCell(r1, c2).address}`, val, o);
    };
    // 팔레트별 PL(12/11): 맨 왼쪽 칸은 팔레트 번호, 그 팔레트의 줄 전체를 세로로 합침 (합쳐지는 아래 줄은 건너뜀). 아니면 품목 번호
    if (!d.pl_by_pallet) span(1, 1, i + 1, { h: "center", v: "middle" });
    else if (x.pallet_rows) {
      const p1 = r0 + x.pallet_rows - 1;
      if (p1 === r0) { put(ws, "A" + r0, x.pallet_no ?? "", { h: "center", v: "middle" }); box(ws, r0, 1, r0, 1); }
      else merge(ws, `A${r0}:A${p1}`, x.pallet_no ?? "", { h: "center", v: "middle" });
    }
    if (pal) { span(2, 2, x.item_no ?? "", { h: "center", v: "middle" }); span(3, 3, x.desc, { v: "middle" }); }   // 품목 No.(CI 번호) (12/11)
    else span(2, 4, x.desc, { v: "middle" });
    // HS가 아직 없으면 비워 둔다 (바이어·세관에 가는 서류에 한글 "(미확정)"이 찍히지 않게. 화면 미리보기에만 표시)
    span(pal ? 4 : 5, pal ? 4 : 5, x.hs || "", { h: "center", v: "middle" });
    // 부속물품 혼합 박스(12/08): 첫 부속물품 줄의 Box·Dimension·CBM을 아래 부속물품 줄까지 세로로 병합 (아래 줄은 비워 둠)
    const merged = !!x.box_merged, span_rows = x.box_span ?? 1;
    // 칸 c1~c2 · 줄 ra~rb에 값 (한 칸이면 그대로, 여러 칸이면 병합)
    const area = (c1: number, c2: number, ra: number, rb: number, val: CellValue, o: Opt) => {
      if (ra === rb && c1 === c2) { put(ws, ws.getCell(ra, c1).address, val, o); box(ws, ra, c1, ra, c1); }
      else merge(ws, `${ws.getCell(ra, c1).address}:${ws.getCell(rb, c2).address}`, val, o);
    };
    const tall = (c: number, val: CellValue, o: Opt, c2 = c) => area(c, c2, r, r + span_rows - 1, val, o);
    rows.forEach((p) => {
      // 팔레트별 PL(12/11): Box는 팔레트 1개당 박스 수, 묶은 줄은 Pack = 팔레트 수 × Box/PLT × Pks/box, TOTAL Box에 팔레트 수만큼 더함
      const n_pal = x.pallet_count ?? 1;
      if (n_pal > 1) box_extra.push(`${n_pal - 1}*${BX}${r}`);
      // 묶은 줄도 팔레트 1개당 박스 수만 ("28 × 3" 표기는 12/11 요청으로 뺌)
      if (!merged) tall(C.box, p.box === "" ? "-" : Number(p.box) / n_pal, { h: "center", v: "middle", fmt: FMT_INT, wrap: false });
      put(ws, PK + r, p.pks === "" ? "-" : p.pks, { h: "center", v: "middle" });
      if (!x.acc) product_rows.push(r);
      // 단위 EA는 TOTAL Pack에만 (12/11 요청, 부속물품 줄도 숫자만)
      put(ws, PA + r, x.acc ? p.pack : { formula: n_pal > 1 ? `${n_pal}*${BX}${r}*${PK}${r}` : `${BX}${r}*${PK}${r}`, result: p.pack }, { h: "center", v: "middle", fmt: FMT_INT });
      const dim = ("dim" in p ? p.dim : x.dim) ?? "", cbm = ("cbm" in p ? p.cbm : x.cbm) ?? 0;
      // 팔레트로 선적(12/11): 팔레트 묶음 첫 줄에 팔레트 크기·부피, 그 팔레트 줄 전체를 세로로 병합 (병합된 아래 줄은 건너뜀)
      const pal_dim = x.dim_span != null || !!x.dim_merged;
      if (pal_dim) {
        if (r === r0 && x.dim_span) {
          const r9 = r0 + x.dim_span - 1, o9: Opt = { h: "center", v: "middle" }, c3 = x.cbm ? Number(x.cbm.toFixed(3)) : "";
          area(C.dim, C.dim2, r0, r9, x.dim ?? "", o9);
          area(10, 10, r0, r9, c3, { ...o9, fmt: FMT_3 });
        }
      } else if (!merged) {
        tall(C.dim, dim, { h: "center", v: "middle" }, C.dim2);
        tall(10, cbm ? Number(cbm.toFixed(3)) : "", { h: "center", v: "middle", fmt: FMT_3 });
      }
      put(ws, "K" + r, Number(p.nw.toFixed(2)), { h: "center", v: "middle", fmt: FMT_2 });
      put(ws, "L" + r, Number(p.gw.toFixed(2)), { h: "center", v: "middle", fmt: FMT_2 });
      // Box · Dimension · CBM은 area()가 테두리까지 그린다 (병합된 아래 줄은 위 칸이 덮음). 나머지 칸에 테두리
      for (let c = C.box; c <= 12; c++) if (c !== C.box && !(c >= C.dim && c <= 10)) box(ws, r, c, r, c);
      ws.getRow(r).height = 20.5;
      r++;
    });
  });
  const last = r - 1;
  r++;
  const sum = (k: "box" | "nw" | "gw" | "cbm") => d.pl.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const pack_sum = d.pl.filter((x) => !x.acc).reduce((a, x) => a + x.pack, 0);
  put(ws, "B" + r, "TOTAL", { font: { bold: true }, v: "middle" });
  if (d.pl_by_pallet && d.pallet_total) put(ws, "A" + r, `${d.pallet_total} PLT`, { font: { bold: true }, h: "center", v: "middle", wrap: false });
  const has_rows = last >= first;
  // TOTAL G.W에는 빈 팔레트 무게 합을 더한다 (품목 줄에는 없음, 12/11)
  const pal_kg = d.pallet_kg ?? 0;
  const extra = (c: string) => (c === BX && box_extra.length ? `+${box_extra.join("+")}` : c === "L" && pal_kg ? `+${pal_kg}` : "");
  ([[BX, "box", FMT_CTNS, 2], ["J", "cbm", FMT_CBM, 3], ["K", "nw", FMT_KGS, 2], ["L", "gw", FMT_KGS, 2]] as const).forEach(([c, key, f, dp]) =>
    put(ws, c + r, { formula: has_rows ? `SUM(${c}${first}:${c}${last})${extra(c)}` : pal_kg && c === "L" ? String(pal_kg) : "0", result: Number((sum(key) + (c === "L" ? pal_kg : 0)).toFixed(dp)) }, { font: { bold: true }, h: "center", v: "middle", fmt: f, wrap: false }));
  put(ws, PA + r, { formula: product_rows.length ? `SUM(${product_rows.map((x) => PA + x).join(",")})` : "0", result: pack_sum },
    { font: { bold: true }, h: "center", v: "middle", fmt: FMT_EA, wrap: false });
  box(ws, r, C.box, r, 12, "t");
  // 단위 줄·팔레트 무게 내역 줄 없음 (12/11 요청: 단위는 TOTAL 숫자 옆, 팔레트 무게는 TOTAL G.W.에 팔레트 수만큼 더해 계산만)
  r += 2;
  // SIGNED BY는 D:E 두 칸에 오른쪽 정렬·줄바꿈 없이 (12/11 요청: 팔레트별 PL에서 E열(CTN/PLT)이 좁아 줄바꿈됨)
  merge(ws, `D${r + 2}:E${r + 2}`, "SIGNED BY", { h: "right", v: "middle", wrap: false }, "");
  merge(ws, `F${r}:L${r + 4}`, "", {}, "");
  r += 5;
  box(ws, 23, 1, r - 1, 12, "lr");
  merge(ws, `A${r}:L${r}`, d.footer, { h: "center", v: "middle" }, "lrb");
  ws.getRow(r).height = 36;
  // PL은 가로 A4 (12/11 요청: PDF와 같게)
  ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export async function load_exceljs() {
  return (await import("exceljs")).default;
}

/** 파일 이름에 쓸 수 없는 글자를 바꾼다 */
export const safe_name = (v: string) => v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
/** 내려받는 파일 이름(확장자 앞): 저장 이름과 같은 "날짜 - 국가 - 바이어 - 제품" (12/11 요청). 너무 길면 150자에서 자른다 */
export const file_base = (title: string) => safe_name(title).replace(/\s+/g, " ").slice(0, 150).replace(/[\s.]+$/, "");

/**
 * 엑셀 파일 내려받기. 링크를 문서에 붙였다가 떼고, 주소는 넉넉히 뒤에 해제한다
 * (바로 해제하면 큰 파일·사파리에서 내려받기가 끊길 수 있음)
 */
export function save_xlsx(buf: ArrayBuffer | Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([buf as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** {문서 이름}.xlsx 를 내려받는다. 이름이 없으면 {Invoice No.}_CI_PL.xlsx */
export async function download_cipl_xlsx(d: DocData, title = "") {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  // 열 때 수식을 다시 계산한다. exceljs는 결과 0(무상 줄 금액 등)을 파일에 적지 않아, 재계산하지 않는 뷰어에서 빈칸으로 보일 수 있음
  wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
  build_ci(wb.addWorksheet("CI"), d);
  build_pl(wb.addWorksheet("PL"), d);
  const buf = await wb.xlsx.writeBuffer();
  const name = `${file_base(title) || `${safe_name(d.inv_no) || "HYEYUM"}_CI_PL`}.xlsx`;
  save_xlsx(buf, name);
  return name;
}
