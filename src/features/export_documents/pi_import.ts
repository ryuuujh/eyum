// 바이어 PI·PO 읽기 (Claude, 11/30). 엑셀(.xlsx)·CSV를 브라우저 안에서만 읽고 규칙으로 분류한다 (AI·외부 서버로 보내지 않음).
// ① 칸 이름(Buyer·Payment·Port of Discharge…)을 찾아 옆·아래 값을 읽고 ② 이메일·전화·우편번호·인코텀즈는 모양으로 구분,
// ③ Description·Quantity·Price 머리글이 있는 줄 아래를 품목 표로 읽는다. 결과는 확인 창에서 사람이 체크한 것만 채운다.
import type { Cell } from "exceljs";
import { load_exceljs } from "./excel_export";
import type { Buyer, CountryCode, SourceProduct } from "./types";

export type PiItem = { name: string; qty: number; unit: string; price: number };
export type PiResult = {
  doc: string; buyer: Partial<Buyer>; items: PiItem[]; addr_raw: string;
  incoterms?: string; payment?: string; dest?: string; pod?: string;
};

// ---------- 파일 → 칸 문자열 표 ----------
function cell_text(c: Cell): string {
  if (c.isMerged && c.master !== c) return "";
  let v: unknown = c.value;
  if (v == null) return "";
  if (v instanceof Date) v = v.toISOString().slice(0, 10);
  else if (typeof v === "object") {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: unknown };
    if (o.richText) v = o.richText.map((x) => x.text).join("");
    else if ("result" in o) v = o.result;
    else if (o.text != null) v = o.text;
  }
  return String(v ?? "").replace(/\r/g, "").trim();
}

export async function grid_from_xlsx(buf: ArrayBuffer): Promise<string[][]> {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets.find((w) => w.state !== "hidden" && w.actualRowCount) ?? wb.worksheets[0];
  if (!ws) return [];
  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, r) => {
    const line: string[] = [];
    row.eachCell({ includeEmpty: true }, (c, col) => { line[col - 1] = cell_text(c); });
    grid[r - 1] = Array.from(line, (x) => x || "");
  });
  return Array.from(grid, (l) => l ?? []);
}

export function grid_from_csv(t: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = "", q = false;
  t = t.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f.trim()); f = ""; }
    else if (ch === "\n") { row.push(f.trim()); rows.push(row); row = []; f = ""; }
    else if (ch !== "\r") f += ch;
  }
  if (f || row.length) { row.push(f.trim()); rows.push(row); }
  return rows;
}

// ---------- 표 → 항목 ----------
const SECTION = /^(seller|shipper|exporter|beneficiary|buyer|consignee|importer|bill to|sold to|ship to|notify|payment|terms? of|price terms?|incoterms?|delivery terms?|port of|final destination|destination|description|remarks?|bank)\b/i;
const BUYER_LABELS = [/^buyer\b/i, /^(bill to|sold to|messrs\.?)\b/i, /^(consignee|importer|customer)\b/i];
const INCOTERM = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/;
const ROAD = /(-ro|-gil|-daero|\broad|\bstreet|\bst\.?|\bavenue|\bave\.?|\brue|\bloop|\blane|\bboulevard|\bblvd|\bdrive|\bway|\bcrescent|\bplace)\b/i;
const COUNTRY_LINE = /^(singapore|republic of singapore|france|french republic|(south |republic of )?korea|korea, republic of|r\.?o\.?korea)$/i;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const KV = /(company(?: name)?|recipient|receiver|consignee name|contact(?: person)?|attn|attention|address|addr|phone(?: number| no\.?)?|tel(?:ephone)?|mobile|cell(?:phone)?|e-?mail|zip ?code|postal ?code|post ?code|city|state|province|country|tax ?(?:id|code|no\.?)|vat(?: no\.?)?|uen)\s*[:：]\s*/gi;

const parse_num = (t: string) => {
  let x = String(t || "").replace(/[^0-9.,-]/g, "");
  if (/^\d+,\d{1,2}$/.test(x)) x = x.replace(",", "."); else x = x.replace(/,/g, "");
  const n = parseFloat(x);
  return Number.isNaN(n) ? null : n;
};
const kv_key = (k: string) => {
  k = k.toLowerCase();
  if (/company/.test(k)) return "company";
  if (/recipient|receiver|consignee name|contact|attn|attention/.test(k)) return "contact";
  if (/addr/.test(k)) return "address";
  if (/phone|tel|mobile|cell/.test(k)) return "phone";
  if (/mail/.test(k)) return "email";
  if (/zip|postal|post ?code/.test(k)) return "postal";
  if (/city/.test(k)) return "city";
  if (/state|province/.test(k)) return "state";
  if (/country/.test(k)) return "country";
  return "tax";
};

export function parse_pi(g: string[][], country: CountryCode): PiResult {
  const at = (r: number, c: number) => String((g[r] ?? [])[c] ?? "").trim();
  const R = g.length, W = Math.max(0, ...g.map((l) => l.length));
  const value_of = (r: number, c: number) => {
    const t = at(r, c), i = t.search(/[:：]/);
    if (i >= 0 && t.slice(i + 1).trim()) return t.slice(i + 1).trim();
    for (let k = c + 1; k < W; k++) if (at(r, k)) return at(r, k);
    return at(r + 1, c);
  };
  const find = (re: RegExp): [number, number] | null => {
    for (let r = 0; r < R; r++) for (let c = 0; c < W; c++) { const t = at(r, c); if (t && re.test(t)) return [r, c]; }
    return null;
  };
  const x: PiResult = { doc: "", buyer: {}, items: [], addr_raw: "" };
  let p: [number, number] | null;
  if ((p = find(/^(p\.?\s?[io]\.?|proforma invoice|purchase order|order|invoice)\s*(no\.?|number|#)/i))) x.doc = value_of(...p);
  if ((p = find(/^(incoterms?|terms? of (delivery|trade|price)|price terms?|delivery terms?|trade terms?)\b/i))) x.incoterms = (value_of(...p).match(INCOTERM) ?? [])[1] ?? "";
  if (!x.incoterms) outer: for (const l of g) for (const t of l) { const m = String(t).match(INCOTERM); if (m) { x.incoterms = m[1]; break outer; } }
  if ((p = find(/^(payment( terms?)?|terms? of payment)\b/i))) x.payment = value_of(...p);
  const place = (v: string) => String(v || "").split(",")[0].replace(/\b(port|seaport)\b/gi, "").trim().toUpperCase();
  if ((p = find(/^(port of (discharge|destination|unloading)|discharge port|destination port)\b/i))) x.pod = place(value_of(...p));
  if ((p = find(/^(final destination|place of delivery|destination)\b/i))) x.dest = place(value_of(...p));

  // 바이어 묶음: 라벨 칸 아래(또는 오른쪽) 줄들을 빈 칸·다른 구역 라벨까지 읽는다
  let bp: [number, number] | null = null;
  for (const re of BUYER_LABELS) if ((bp = find(re))) break;
  if (bp) {
    const [r0, c0] = bp, t0 = at(r0, c0), i0 = t0.search(/[:：]/), lines: string[] = [];
    if (i0 >= 0 && t0.slice(i0 + 1).trim()) lines.push(t0.slice(i0 + 1).trim());
    let col = c0, r = r0 + 1;
    if (!lines.length && at(r0, c0 + 1)) { col = c0 + 1; r = r0; }
    for (; r < R && lines.length < 12; r++) {
      const t = at(r, col);
      if (!t || (r > r0 && SECTION.test(t))) break;
      t.split("\n").forEach((s) => s.trim() && lines.push(s.trim()));
    }
    const b = x.buyer, rest: string[] = [], kv: Record<string, string> = {}, plain: string[] = [];
    // "Address : … , Recipient : … , Phone number : …"처럼 한 칸에 이어진 '이름 : 값'을 먼저 나눈다
    lines.forEach((l) => {
      const ms = [...l.matchAll(KV)];
      if (!ms.length) { plain.push(l); return; }
      const pre = l.slice(0, ms[0].index).replace(/[,;\s]+$/, "").trim();
      if (pre) plain.push(pre);
      ms.forEach((m, i) => {
        const v = l.slice((m.index ?? 0) + m[0].length, i + 1 < ms.length ? ms[i + 1].index : l.length).replace(/^[,;\s]+|[,;\s]+$/g, "").trim();
        const k = kv_key(m[1]);
        if (v && !kv[k]) kv[k] = v;
      });
    });
    plain.forEach((l) => {
      const em = l.match(EMAIL);
      if (em && !b.email) b.email = em[0];
      if (/^(e-?mail)\b/i.test(l) || (em && l.trim() === em[0])) return;
      let m: RegExpMatchArray | null;
      if ((m = l.match(/^(attn|attention|contact( person)?)\s*[:.]?\s*(.+)$/i))) { b.contact = m[3].trim(); return; }
      if ((m = l.match(/^(tel|phone|mobile|t)\s*[:.]\s*(.+)$/i)) || /^\+?[\d\s()-]{8,}$/.test(l)) { b.phone = b.phone || (m ? m[2] : l); return; }
      if ((m = l.match(/^(tax( code| id| no\.?)?|vat( no\.?)?|tva|uen|gst( no\.?)?|siret|siren|reg(istration)? no\.?)\s*[:.]?\s*(.+)$/i))) { b.tax_code = m[m.length - 1].trim(); return; }
      if (COUNTRY_LINE.test(l)) return;
      rest.push(l);
    });
    if (kv.company) b.company = kv.company; else if (rest.length) b.company = rest.shift();
    if (kv.contact) b.contact = kv.contact;
    if (kv.phone) b.phone = kv.phone;
    if (kv.tax) b.tax_code = kv.tax;
    if (kv.email) b.email = (kv.email.match(EMAIL) ?? [kv.email])[0];
    // AI로 보낼 주소 한 줄 (회사명·담당자·전화·이메일·세금번호는 이미 빠진 상태)
    x.addr_raw = [kv.address, ...rest, kv.city, kv.state, kv.postal].filter(Boolean).join(", ");
    let parts: string[] = [];
    (kv.address ? [kv.address, ...rest] : rest).forEach((l) => l.split(/,\s*/).forEach((s) => s.trim() && parts.push(s.trim())));
    parts = parts.filter((s) => !COUNTRY_LINE.test(s));
    if (kv.postal) {
      b.postal = kv.postal.replace(/[^\dA-Za-z -]/g, "").trim();
      parts = parts.filter((s) => s !== b.postal);
    } else {
      const pc = country === "fr" ? /\b(\d{5})\b/ : /\b(\d{6})\b/;
      const pi = parts.findIndex((s) => pc.test(s) && !/^#/.test(s));
      if (pi >= 0) {
        const s0 = parts[pi];
        b.postal = s0.match(pc)![1];
        const city = s0.replace(pc, "").replace(/\b(singapore|france)\b/gi, (m) => (country === "sg" ? m : "")).replace(/\s+/g, " ").trim();
        if (city || country === "sg") b.city = city || "Singapore";
        parts.splice(pi, 1);
      }
    }
    if (kv.city) b.city = kv.city;
    if (!b.city) { const ci = parts.findIndex((s) => /(-si|-gun|\bcity)$/i.test(s)); if (ci >= 0) { b.city = parts[ci]; parts.splice(ci, 1); } }
    const si = parts.findIndex((s) => /-do$|\bprovince$/i.test(s));
    if (si >= 0) { b.state = kv.state || parts[si]; parts.splice(si, 1); } else if (kv.state) b.state = kv.state;
    // 도로명 조각을 주소 1로, 바로 앞 번지 숫자는 붙이고 나머지(호수 등)는 주소 2로
    const ri = parts.findIndex((s) => ROAD.test(s));
    if (ri >= 0) {
      let a = ri;
      if (a > 0 && /^\d+[A-Za-z-]*$/.test(parts[a - 1])) a--;
      b.line1 = parts.slice(a, ri + 1).join(", ");
      b.line2 = [...parts.slice(0, a), ...parts.slice(ri + 1)].join(", ");
    } else if (parts.length) { b.line1 = parts.shift(); b.line2 = parts.join(", "); }
    if (b.phone) {
      const raw = String(b.phone).trim();
      let d = raw.replace(/\D/g, "");
      const cd = country === "fr" ? "33" : "65";
      if (raw.startsWith("+") && !d.startsWith(cd)) b.phone = raw;   // 다른 나라 번호는 국가번호째 그대로
      else {
        if (d.startsWith("00" + cd)) d = d.slice(4); else if (d.startsWith(cd) && d.length > 9) d = d.slice(2);
        if (country === "fr") d = d.replace(/^0/, "");
        b.phone = d;
      }
    }
  }

  // 품목 표
  for (let r = 0; r < R; r++) {
    const l = (g[r] ?? []).map((t) => String(t || "").toLowerCase());
    let di = l.findIndex((t) => /descr|product|goods|commodity|품명/.test(t) && !/code/.test(t));
    if (di < 0) di = l.findIndex((t) => /item/.test(t) && !/no\.?$|code|#/.test(t) && t.trim() !== "item");
    if (di < 0) di = l.findIndex((t) => t.trim() === "item");
    const qi = l.findIndex((t) => /q'?ty|quantity|수량/.test(t));
    if (di < 0 || qi < 0) continue;
    const ui = l.findIndex((t) => /^(unit|uom|u\/m|단위)$/.test(t.trim()));
    const pr = l.findIndex((t) => /price|단가/.test(t) && !/amount|total/.test(t));
    for (let k = r + 1; k < R; k++) {
      const d = at(k, di), row = (g[k] ?? []).join(" ");
      if (/^(sub\s?)?total|합계/i.test(d) || /^\s*(sub\s?)?total\b/i.test(row)) break;
      const q = parse_num(at(k, qi));
      if (!d && q == null) { if (x.items.length) break; continue; }
      if (!d || q == null) continue;
      const unit = (ui >= 0 ? at(k, ui) : (at(k, qi).match(/[a-z]+/i) ?? [""])[0]) || "EA";
      x.items.push({ name: d, qty: q, unit: unit.toUpperCase(), price: pr >= 0 ? parse_num(at(k, pr)) ?? 0 : 0 });
    }
    break;
  }
  return x;
}

// ---------- PI 품명 → 우리 제품 (제품 관리에서 고른 제품 중에서만) ----------
const norm = (t: string | null | undefined) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9가-힣]/g, "");
export function match_product(name: string, products: SourceProduct[]) {
  const n = norm(name);
  let best = "", score = 0;
  products.forEach((p) => {
    let sc = 0;
    const en = norm(p.name_en), ko = norm(p.name_ko);
    if (ko && n.includes(ko)) sc += 3;
    if (en && n.includes(en)) sc += 2;
    if (p.net_content && new RegExp(`(^|[^0-9])${p.net_content}(g|ml)`).test(n)) sc += 1;
    if (sc > score) { score = sc; best = p.code; }
  });
  return score >= 2 ? best : "";
}

const BOX_UNIT = /^(ctn|ctns|carton|cartons|box|boxes|bx|cs|case|cases)$/i;
export const pi_is_box = (item: PiItem) => BOX_UNIT.test(item.unit);
export function pi_ctn(item: PiItem, p: SourceProduct | undefined) {
  if (pi_is_box(item)) return item.qty;
  return p?.units_per_ctn ? Math.ceil(item.qty / p.units_per_ctn) : 0;
}
/** CI 단가는 개(Ea)당이다. PI가 박스 단위면 박스당 단가 ÷ 입수로 바꾸고, 입수를 모르면 단가를 채우지 않는다 (PR #11 리뷰) */
export function pi_unit_price(item: PiItem, p: SourceProduct | undefined): number | null {
  if (!item.price) return null;
  if (!pi_is_box(item)) return item.price;
  return p?.units_per_ctn ? Math.round((item.price / p.units_per_ctn) * 10000) / 10000 : null;
}

/** 예시 PI 엑셀 (가상의 바이어). 실제 파일과 같은 방식으로 읽히는지 보여 주는 용도. 품목은 지금 고른 제품 이름으로 만든다 */
export async function sample_pi_xlsx(country: CountryCode, products: SourceProduct[]): Promise<ArrayBuffer> {
  const ExcelJS = await load_exceljs();
  const sg = country === "sg";
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("PI");
  [6, 34, 14, 8, 16, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const put = (a: string, v: string | number, bold = false) => { const c = ws.getCell(a); c.value = v; if (bold) c.font = { bold: true }; return c; };
  ws.mergeCells("A1:F1");
  put("A1", "PROFORMA INVOICE").font = { bold: true, size: 16 };
  put("A3", "PI No.:", true); put("B3", sg ? "PI-DEMO-SG-01" : "PO-DEMO-FR-01");
  put("D3", "Date:", true); put("E3", "2026-11-20");
  put("A5", "SELLER", true);
  ["HYEYUM", "(Seller address)", "Republic of Korea"].forEach((t, i) => put("A" + (6 + i), t));
  const buyer = sg
    ? ["Example Foods Pte. Ltd. (예시)", "21 Senoko Loop", "#03-08", "Singapore 758171", "Attn: Example Buyer", "Tel: +65 6789 1234", "Email: buyer@example.com", "UEN: 000000000X"]
    : ["Exemple Épicerie SARL (예시)", "12 Rue des Juifs", "67000 Strasbourg", "France", "Attn: Example Buyer", "Tel: +33 3 88 12 34 56", "Email: buyer@example.com", "VAT: FR00000000000"];
  put("C5", sg ? "BUYER" : "SOLD TO", true);
  buyer.forEach((t, i) => put("C" + (6 + i), t));
  const terms: [string, string][] = [
    ["Price Term:", sg ? "FOB Busan" : "FOB Busan, Korea"],
    ["Payment Terms:", sg ? "T/T 30% in advance, balance before shipment." : "T/T 100% before shipment."],
    ["Port of Discharge:", sg ? "Singapore" : "Le Havre, France"],
    ["Final Destination:", sg ? "Singapore" : "Strasbourg, France"],
  ];
  terms.forEach(([a, b], i) => { put("A" + (15 + i), a, true); ws.mergeCells(`A${15 + i}:B${15 + i}`); put("C" + (15 + i), b); });
  ["No.", "Description", "Quantity", "Unit", "Unit Price (USD)", "Amount (USD)"].forEach((t, i) => {
    const c = ws.getCell(20, i + 1); c.value = t; c.font = { bold: true }; c.border = { bottom: { style: "thin" } };
  });
  const items = (products.length ? products : [{ name_en: "SAMPLE PRODUCT", name_ko: "", net_content: 100, net_unit: "g", units_per_ctn: 10 }] as SourceProduct[])
    .map((p, i) => [`${p.name_en || p.name_ko}${p.net_content ? ` ${p.net_content}${p.net_unit ?? "g"}` : ""}`, (p.units_per_ctn || 10) * (5 + i * 3), 2 + i * 0.5] as const);
  items.forEach(([d, q, pr], i) => {
    const r = 21 + i;
    put("A" + r, i + 1); put("B" + r, d); put("C" + r, q); put("D" + r, "EA");
    put("E" + r, pr).numFmt = "0.00";
    const c = ws.getCell("F" + r); c.value = { formula: `C${r}*E${r}`, result: q * pr }; c.numFmt = "#,##0.00";
  });
  const tr = 21 + items.length;
  put("B" + tr, "TOTAL", true);
  const t = ws.getCell("F" + tr);
  t.value = { formula: `SUM(F21:F${tr - 1})`, result: items.reduce((a, [, q, pr]) => a + q * pr, 0) };
  t.font = { bold: true }; t.numFmt = "#,##0.00";
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
