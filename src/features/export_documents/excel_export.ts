// 혜윰 양식 그대로 CI 시트 + PL 시트 엑셀 (Claude, 11/30). HYEYUM_CI_PL.xlsx 기준 병합·테두리·Verdana·열 너비.
// 금액·합계는 엑셀 수식이라 파일에서 단가를 고쳐도 다시 계산된다. 브라우저에서 만든다 (exceljs는 필요할 때 불러옴).
import type { Border, CellRichTextValue, CellValue, Worksheet } from "exceljs";
import { currency_info, type DocData } from "./calc";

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

type Opt = { font?: { bold?: boolean; size?: number }; wrap?: boolean; v?: "top" | "middle"; h?: "left" | "center" | "right"; fmt?: string };

function rich(pairs: [string, string][], bold_values = false): CellRichTextValue {
  return { richText: pairs.flatMap(([l, v], i) => [
    { text: (i ? "\n" : "") + l, font: { ...XV, bold: true } },
    { text: v || "", font: { ...XV, bold: bold_values } },
  ]) };
}
const label = (t: string, v: string): CellRichTextValue => ({ richText: [{ text: t, font: { ...XV, bold: true } }, { text: "\n" + (v || ""), font: XV }] });

function put(ws: Worksheet, ref: string, val: CellValue, o: Opt = {}) {
  const c = ws.getCell(ref);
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

function build_ci(ws: Worksheet, d: DocData) {
  [9.2, 81.2, 10.7, 11.8, 17.7, 19.2].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  merge(ws, "A1:F1", "COMMERCIAL INVOICE", { font: { size: 24, bold: true }, h: "center", v: "middle" });
  ws.getRow(1).height = 30;
  merge(ws, "A2:B3", joined(d.shipper));
  merge(ws, "C2:F2", rich([["Invoice No: ", d.inv_no], ["Invoice Date: ", d.inv_date]]));
  merge(ws, "C3:F3", label("Method and term of payment", d.payment));
  merge(ws, "A4:B4", rich(d.consignee), { v: "middle" });
  merge(ws, "C4:F4", rich(d.bank, true), { v: "middle" });
  merge(ws, "A5:B5", label("Notify Party", d.notify));
  merge(ws, "C5:F5", label("Terms of delivery", d.terms));
  merge(ws, "A6:B6", label("Port of Loading", d.pol));
  merge(ws, "C6:F6", label("Final Destination", d.dest));
  merge(ws, "A7:B7", label("Vessel", d.vessel));
  merge(ws, "C7:F7", label("Sailing on or about", d.sailing));
  merge(ws, "A8:B8", "");
  merge(ws, "C8:F8", label("Remark", d.remark));
  merge(ws, "A9:F9", "");
  ([[2, 28.75], [3, 63.5], [4, 97.25], [5, 29.5], [6, 27.5], [7, 41.5], [8, Math.max(55.25, 14 * (d.remark.split("\n").length + 1))]] as const)
    .forEach(([r, h]) => (ws.getRow(r).height = h));
  const c = currency_info(d.currency), tag = c.code !== "USD" ? ` (${c.code})` : "";
  const FMT_MONEY = fmt_money(c.code);
  ["No.", "Description of goods", "Unit", "Qty", `Unit Price${tag}`, `Line Total${tag}`].forEach((t, i) => {
    put(ws, ws.getCell(10, i + 1).address, t, { font: { bold: true }, h: "center", v: "middle" });
    box(ws, 10, i + 1, 10, i + 1);
  });
  let r = 11;
  d.ci.forEach((x, i) => {
    put(ws, "A" + r, i + 1, { font: { bold: true }, h: "center", v: "middle" });
    put(ws, "B" + r, x.desc, { v: "middle" });
    put(ws, "C" + r, x.unit, { h: "center", v: "middle" });
    put(ws, "D" + r, x.qty, { h: "center", v: "middle", fmt: FMT_INT });
    put(ws, "E" + r, x.price, { h: "center", v: "middle", fmt: whole(x.price, c.dp) ? FMT_MONEY : fmt_money(c.code, 4) });
    put(ws, "F" + r, { formula: `ROUND(E${r}*D${r},${c.dp})`, result: Number(x.amt.toFixed(c.dp)) }, { h: "right", v: "middle", fmt: FMT_MONEY });
    for (let c = 1; c <= 6; c++) box(ws, r, c, r, c);
    r++;
  });
  const total = d.ci.reduce((a, x) => a + x.amt, 0);
  merge(ws, `A${r}:E${r}`, "Total Amount", { font: { bold: true }, h: "center", v: "middle" });
  put(ws, "F" + r, { formula: d.ci.length ? `SUM(F11:F${r - 1})` : "0", result: Number(total.toFixed(c.dp)) }, { font: { bold: true }, h: "right", v: "middle", fmt: FMT_MONEY });
  box(ws, r, 6, r, 6);
  r++;
  merge(ws, `A${r}:F${r}`, "", {}, "lrt");
  r++;
  merge(ws, `A${r}:B${r}`, "SIGNED BY", { h: "right", v: "middle" }, "l");
  merge(ws, `C${r}:F${r}`, "", {}, "r");
  ws.getRow(r).height = 104.5;
  r++;
  merge(ws, `A${r}:F${r}`, d.footer, { h: "center", v: "middle" }, "lrb");
  ws.getRow(r).height = 36;
  ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function build_pl(ws: Worksheet, d: DocData) {
  // CI와 전체 너비(149.8)를 맞춘다
  const widths = [9, 16, 14, 13.7, 13, 19.2, 14.2, 15.8, 17.2, 14.3];
  const k = 149.8 / widths.reduce((a, b) => a + b);
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = Number((w * k).toFixed(2))));
  const head: Opt = { font: { bold: true }, v: "middle" };
  merge(ws, "A1:J1", "PACKING LIST", { font: { size: 24, bold: true }, h: "center", v: "middle" });
  ws.getRow(1).height = 30;
  merge(ws, "A2:E7", rich(d.pl_shipper), { v: "middle" });
  // 칸 제목·값은 칸 너비 전체로 병합하고 줄바꿈 없이
  merge(ws, "F2:J2", "Packing List No. & Date ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, "F3:J3", d.pl_no, { wrap: false, h: "center", v: "middle" }, "");
  merge(ws, "F4:J4", d.pl_date, { wrap: false, h: "center", v: "middle" }, "");
  merge(ws, "F5:J5", "Terms of Payment ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, "F6:J7", d.payment, { v: "middle" }, "");
  box(ws, 2, 6, 4, 10);
  box(ws, 5, 6, 7, 10);
  merge(ws, "A8:E13", rich(d.consignee), { v: "middle" });
  // SHIPPER(2~7행)·CONSIGNEE(8~13행) 높이를 내용 줄 수에 맞춘다 (10pt 한 줄 ≈ 13.5pt, A~E 폭 ≈ 60자)
  const lines = (pairs: [string, string][]) => pairs.reduce((n, [l, v]) => n + Math.max(1, Math.ceil((l + (v || "")).length / 60)), 0);
  ([[2, 7, d.pl_shipper], [8, 13, d.consignee]] as const).forEach(([r1, r2, p]) => {
    const h = Math.max(14, (lines(p) * 13.5 + 8) / (r2 - r1 + 1));
    for (let r = r1; r <= r2; r++) ws.getRow(r).height = Number(h.toFixed(2));
  });
  merge(ws, "F8:J8", "Remarks ;", { ...head, wrap: false, h: "center" }, "");
  merge(ws, "F9:J21", d.pl_remark, {}, "");
  box(ws, 8, 6, 21, 10);
  merge(ws, "A14:E14", "Notify Party ;", { ...head, wrap: false }, "");
  merge(ws, "A15:E15", d.notify, {}, "");
  box(ws, 14, 1, 15, 5);
  merge(ws, "A16:B16", "Port of Loading ;", { ...head, wrap: false }, "");
  merge(ws, "C16:E16", "Final Destination ;", { ...head, wrap: false }, "");
  merge(ws, "A17:B17", d.pol, { v: "middle", wrap: false }, "");
  merge(ws, "C17:E17", d.dest, { v: "middle", wrap: false }, "");
  merge(ws, "A18:B18", "Vessel/Flight ;", { ...head, wrap: false }, "");
  merge(ws, "C18:E18", "Sailing on or about ;", { ...head, wrap: false }, "");
  merge(ws, "A19:B19", d.vessel, { v: "middle", wrap: false }, "");
  merge(ws, "C19:E19", d.sailing, { v: "middle", wrap: false }, "");
  merge(ws, "A20:B20", "Port of Discharge ;", { ...head, wrap: false }, "");
  merge(ws, "A21:B21", d.pod, { v: "middle", wrap: false }, "");
  merge(ws, "C20:E20", "Marks & Numbers ;", { ...head, wrap: false }, "");
  merge(ws, "C21:E21", d.marks, { v: "middle" }, "");
  ([[16, 1, 17, 2], [16, 3, 17, 5], [18, 1, 19, 2], [18, 3, 19, 5], [20, 1, 21, 2], [20, 3, 21, 5]] as const).forEach(([a, b, c, e]) => box(ws, a, b, c, e));
  put(ws, "A22", "No.", { ...head, h: "center" });
  merge(ws, "B22:D22", "Description of Goods", head, "lt");
  put(ws, "E22", "HS Code", { ...head, h: "center" });
  box(ws, 22, 5, 22, 5, "lt");
  ["Pks/box", "Box", "Pack", "N/kgs", "G/Kgs"].forEach((t, i) => {
    put(ws, ws.getCell(22, 6 + i).address, t, { ...head, h: "center" });
    box(ws, 22, 6 + i, 22, 6 + i, "lrt");
  });
  box(ws, 22, 1, 22, 5, "lt");

  let r = 23;
  const first = r;
  const product_rows: number[] = [];
  d.pl.forEach((x, i) => {
    put(ws, "A" + r, i + 1, { h: "center", v: "middle" });
    merge(ws, `B${r}:D${r}`, x.desc, { v: "middle" }, "");
    // HS가 아직 없으면 비워 둔다 (바이어·세관에 가는 서류에 한글 "(미확정)"이 찍히지 않게. 화면 미리보기에만 표시)
    put(ws, "E" + r, x.hs || "", { h: "center", v: "middle" });
    put(ws, "F" + r, x.pks === "" ? "-" : x.pks, { h: "center", v: "middle" });
    put(ws, "G" + r, x.box === "" ? "-" : x.box, { h: "center", v: "middle", fmt: FMT_INT });
    if (!x.acc) product_rows.push(r);
    // 부속물품은 낱개 수(PCS)라 숫자 뒤에 단위를 붙여 제품 Pack 수와 구분한다 (미리보기와 같게, TOTAL Pack에는 넣지 않음)
    put(ws, "H" + r, x.acc ? x.pack : { formula: `F${r}*G${r}`, result: x.pack }, { h: "center", v: "middle", fmt: x.acc ? `${FMT_INT} "${x.unit || "PCS"}"` : FMT_INT });
    put(ws, "I" + r, Number(x.nw.toFixed(2)), { h: "center", v: "middle", fmt: FMT_2 });
    put(ws, "J" + r, Number(x.gw.toFixed(2)), { h: "center", v: "middle", fmt: FMT_2 });
    ([[1, 1], [2, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10]] as const).forEach(([c1, c2]) => box(ws, r, c1, r, c2));
    ws.getRow(r).height = 20.5;
    r++;
  });
  const last = r - 1;
  r++;
  const sum = (k: "box" | "nw" | "gw") => d.pl.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const pack_sum = d.pl.filter((x) => !x.acc).reduce((a, x) => a + x.pack, 0);
  put(ws, "B" + r, "TOTAL", { font: { bold: true }, v: "middle" });
  const has_rows = last >= first;
  ([["G", "box", FMT_INT], ["I", "nw", FMT_2], ["J", "gw", FMT_2]] as const).forEach(([c, k, f]) =>
    put(ws, c + r, { formula: has_rows ? `SUM(${c}${first}:${c}${last})` : "0", result: Number(sum(k).toFixed(2)) }, { font: { bold: true }, h: "center", v: "middle", fmt: f }));
  put(ws, "H" + r, { formula: product_rows.length ? `SUM(${product_rows.map((x) => "H" + x).join(",")})` : "0", result: pack_sum },
    { font: { bold: true }, h: "center", v: "middle", fmt: FMT_INT });
  box(ws, r, 7, r, 10, "t");
  r++;
  put(ws, "I" + r, "KGS", { h: "center" });
  put(ws, "J" + r, "KGS", { h: "center" });
  r += 2;
  put(ws, "E" + (r + 2), "SIGNED BY", { h: "center", v: "middle" });
  merge(ws, `F${r}:J${r + 4}`, "", {}, "");
  r += 5;
  box(ws, 23, 1, r - 1, 10, "lr");
  merge(ws, `A${r}:J${r}`, d.footer, { h: "center", v: "middle" }, "lrb");
  ws.getRow(r).height = 36;
  ws.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export async function load_exceljs() {
  return (await import("exceljs")).default;
}

/** 파일 이름에 쓸 수 없는 글자를 바꾼다 */
export const safe_name = (v: string) => v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();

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

/** {Invoice No.}_CI_PL.xlsx 를 내려받는다 */
export async function download_cipl_xlsx(d: DocData) {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  // 열 때 수식을 다시 계산한다. exceljs는 결과 0(무상 줄 금액 등)을 파일에 적지 않아, 재계산하지 않는 뷰어에서 빈칸으로 보일 수 있음
  wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
  build_ci(wb.addWorksheet("CI"), d);
  build_pl(wb.addWorksheet("PL"), d);
  const buf = await wb.xlsx.writeBuffer();
  const name = `${safe_name(d.inv_no) || "HYEYUM"}_CI_PL.xlsx`;
  save_xlsx(buf, name);
  return name;
}
