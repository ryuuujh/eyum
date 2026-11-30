// 바이어 PI·PO 읽기 (Claude, 11/30). 엑셀(.xlsx)·CSV를 브라우저 안에서만 읽고 규칙으로 분류한다 (AI·외부 서버로 보내지 않음).
// ① 칸 이름(Buyer·Payment·Port of Discharge…)을 찾아 옆·아래 값을 읽고 ② 이메일·전화·우편번호·인코텀즈는 모양으로 구분,
// ③ Description·Quantity·Price 머리글이 있는 줄 아래를 품목 표로 읽는다. 결과는 확인 창에서 사람이 체크한 것만 채운다.
import type { Cell } from "exceljs";
import { load_exceljs } from "./excel_export";
import type { Buyer, CountryCode, SourceProduct } from "./types";

// currency: 이 줄 단가의 통화 (모르면 null) · price_per_box: 단가 머리글이 박스당(Price/CTN 등) · amount: PI에 적힌 금액(없으면 null)
export type PiItem = { name: string; qty: number; unit: string; price: number; currency: string | null; price_per_box: boolean; amount: number | null };
export type PiResult = {
  doc: string; buyer: Partial<Buyer>; items: PiItem[]; addr_raw: string;
  currency: string | null;   // 문서 전체 통화 (Currency 칸, 금액 머리글 등에서 찾음. 모르면 null)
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

/** CSV 읽기. 유럽식 엑셀은 세미콜론(;)으로 저장하므로 첫 줄들에서 더 많이 쓰인 구분 기호를 고른다 */
export function grid_from_csv(t: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = "", q = false;
  t = t.replace(/^\uFEFF/, "");
  const head = t.split("\n").slice(0, 10).join("\n").replace(/"[^"]*"/g, "");
  const sep = (head.match(/;/g) ?? []).length > (head.match(/,/g) ?? []).length ? ";" : ",";
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(f.trim()); f = ""; }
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

/** 글자에서 통화 찾기. "$"만 있으면 USD로 본다 (S$·HK$ 등은 따로) */
export function detect_currency(text: string): string | null {
  const s = String(text || "");
  if (/\bKRW\b|₩|￦|\(\s*원\s*\)|\d\s*원|\bwon\b/i.test(s)) return "KRW";
  if (/\bSGD\b|S\$/i.test(s)) return "SGD";
  if (/\bEUR\b|€|\beuros?\b/i.test(s)) return "EUR";
  if (/\bJPY\b|¥|円|\byen\b/i.test(s)) return "JPY";
  if (/\bCNY\b|\bRMB\b|元/i.test(s)) return "CNY";
  if (/\bHKD\b|HK\$/i.test(s)) return "HKD";
  if (/\bUSD\b|US\$|U\.S\.\s*dollars?|\$/i.test(s)) return "USD";
  return null;
}

/** PI 금액 읽기. 1,234.56 / 1.234,56(유럽식) / 1 234,56 / 12,5 를 모두 같은 규칙으로 */
export const parse_num = (t: string) => {
  let x = String(t || "").replace(/[^0-9.,-]/g, "");
  const last_dot = x.lastIndexOf("."), last_comma = x.lastIndexOf(",");
  if (last_dot >= 0 && last_comma >= 0) {
    // 마지막에 나온 기호가 소수점
    x = last_comma > last_dot ? x.replace(/\./g, "").replace(",", ".") : x.replace(/,/g, "");
  } else if (last_comma >= 0) {
    x = /^-?\d+,\d{1,2}$/.test(x) ? x.replace(",", ".") : x.replace(/,/g, "");
  }
  const n = parseFloat(x);
  return Number.isNaN(n) ? null : n;
};
/** PI 수량 읽기. 수량은 정수라 1.000·1.500처럼 점 뒤 세 자리는 천 단위로 본다 */
export const parse_qty = (t: string) => {
  const x = String(t || "").replace(/[^0-9.,-]/g, "");
  return /^-?\d{1,3}(\.\d{3})+$/.test(x) ? Number(x.replace(/\./g, "")) : parse_num(x);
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
  const x: PiResult = { doc: "", buyer: {}, items: [], addr_raw: "", currency: null };
  let p: [number, number] | null;
  if ((p = find(/^(p\.?\s?[io]\.?|proforma invoice|purchase order|order|invoice)\s*(no\.?|number|#)/i))) x.doc = value_of(...p);
  if ((p = find(/^(incoterms?|terms? of (delivery|trade|price)|price terms?|delivery terms?|trade terms?)\b/i))) x.incoterms = (value_of(...p).match(INCOTERM) ?? [])[1] ?? "";
  if (!x.incoterms) outer: for (const l of g) for (const t of l) { const m = String(t).match(INCOTERM); if (m) { x.incoterms = m[1]; break outer; } }
  if ((p = find(/^(payment( terms?)?|terms? of payment)\b/i))) x.payment = value_of(...p);
  if ((p = find(/^(currency|curr\.?|통화)\b/i))) x.currency = detect_currency(value_of(...p));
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
    // 금액 칸 (박스 수·중량 합계 칸은 제외)
    const am = l.findIndex((t, i) => i !== pr && i !== qi && /amount|total|금액|value/.test(t) && !/ctn|carton|box|q'?ty|quantity|weight|kg|cbm|pcs|수량|중량/.test(t));
    const BOX_WORD = /(ctn|ctns|carton|cartons|box|boxes|case|cases|박스)/i;
    // 단가 머리글이 "Price/CTN", "Price per carton"이면 박스당 단가
    const price_per_box = pr >= 0 && /(\/|per|당)\s*(ctn|ctns|carton|box|case|박스)/i.test(l[pr]);
    // 단위 칸이 없으면 수량 머리글("Quantity (CTN)")에서 단위를 찾는다
    const qty_head_unit = BOX_WORD.test(l[qi]) ? "CTN" : (l[qi].match(/\b(pcs|ea|pk|pack|bag)\b/i)?.[1] ?? "");
    // 표 머리글(단가·금액 칸의 "(KRW)" 등)에서 통화를 찾고, 없으면 문서 전체 통화
    const head = g[r] ?? [];
    const head_currency = (pr >= 0 ? detect_currency(head[pr]) : null) ?? head.map(detect_currency).find(Boolean) ?? null;
    x.currency ??= head_currency;
    for (let k = r + 1; k < R; k++) {
      const d = at(k, di), row = (g[k] ?? []).join(" ");
      if (/^(sub\s?)?total|합계/i.test(d) || /^\s*(sub\s?)?total\b/i.test(row)) break;
      const q = parse_qty(at(k, qi));
      if (!d && q == null) { if (x.items.length) break; continue; }
      if (!d || q == null) continue;
      const unit = (ui >= 0 ? at(k, ui) : (at(k, qi).match(/[a-z]+/i) ?? [""])[0] || qty_head_unit) || "EA";
      const price_text = pr >= 0 ? at(k, pr) : "";
      x.items.push({ name: d, qty: q, unit: unit.toUpperCase(), price: pr >= 0 ? parse_num(price_text) ?? 0 : 0,
        currency: detect_currency(price_text) ?? head_currency, price_per_box, amount: am >= 0 ? parse_num(at(k, am)) : null });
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

/** PI 한 줄의 수량을 개(Ea) 수로. 박스 단위인데 입수를 모르면 null */
export function pi_units(item: PiItem, p: SourceProduct | undefined): number | null {
  if (!pi_is_box(item)) return item.qty;
  return p?.units_per_ctn ? item.qty * p.units_per_ctn : null;
}

/**
 * CI 단가는 개(Ea)당 USD다. 통화가 USD로 확인된 줄만 쓰고(PR #11 리뷰: 원화 PI 단가가 달러로 찍힘),
 * 박스 단위면 박스당 단가 ÷ 입수로 바꾼다. 하나라도 정할 수 없으면 null (= 채우지 않음)과 이유를 돌려준다.
 */
export function pi_unit_price(item: PiItem, p: SourceProduct | undefined, currency: string | null): { price: number | null; note: string } {
  if (!item.price) return { price: null, note: "PI에 단가 없음" };
  if (currency !== "USD") {
    return { price: null, note: currency ? `PI 단가가 ${currency}라 채우지 않아요 (USD 단가 입력 필요)` : "PI에서 통화를 찾지 못해 단가는 채우지 않아요" };
  }
  // PI 안에서 수량 × 단가 = 금액이 맞지 않으면 단가 단위를 잘못 읽었을 수 있으므로 채우지 않는다
  if (item.amount != null && Math.abs(item.qty * item.price - item.amount) > Math.max(0.01, item.amount * 0.005)) {
    return { price: null, note: `PI 수량 × 단가(${(item.qty * item.price).toLocaleString("en-US")})가 금액(${item.amount.toLocaleString("en-US")})과 달라 단가는 채우지 않아요` };
  }
  // 수량이 개 단위인데 단가 머리글이 박스당이면 단가 단위가 섞여 있으므로 채우지 않는다
  if (item.price_per_box && !pi_is_box(item)) return { price: null, note: "단가는 박스당, 수량은 개 단위라 단가는 채우지 않아요" };
  if (!pi_is_box(item)) return { price: item.price, note: "" };
  if (!p?.units_per_ctn) return { price: null, note: `PI 박스당 $${item.price.toFixed(2)} · 입수 미등록이라 단가는 채우지 않아요` };
  return { price: Math.round((item.price / p.units_per_ctn) * 10000) / 10000, note: `PI 박스당 $${item.price.toFixed(2)} ÷ 입수 ${p.units_per_ctn}` };
}

export type PiProductTotal = { code: string; units: number; ctn: number; price: number | null; notes: string[] };

/**
 * 고른 PI 줄을 제품별로 합친다 (PR #11 리뷰: 같은 제품 두 줄이면 마지막 줄만 남던 문제).
 * 수량은 개 수로 더한 뒤 박스 수 = 개 수 ÷ 입수. 나누어떨어지지 않으면 올리지 않고 채우지 않는다
 * (CI 수량 = 박스 × 입수라 올리면 PI보다 수량·금액이 늘어남). 단가는 모든 줄이 같은 USD 단가일 때만 쓴다.
 */
export function combine_pi_rows(rows: (PiItem & { code: string })[], products: SourceProduct[], doc_currency: string | null): PiProductTotal[] {
  const by = new Map<string, (PiItem & { code: string })[]>();
  rows.forEach((r) => by.set(r.code, [...(by.get(r.code) ?? []), r]));
  return [...by.entries()].map(([code, list]) => {
    const p = products.find((x) => x.code === code);
    const notes: string[] = [];
    const units_each = list.map((r) => pi_units(r, p));
    const prices = list.map((r) => pi_unit_price(r, p, r.currency ?? doc_currency));
    if (units_each.some((u) => u == null)) notes.push("박스 단위 줄이 있는데 입수가 없어 수량을 채우지 않아요");
    const units = units_each.reduce<number>((a, u) => a + (u ?? 0), 0);
    const upc = p?.units_per_ctn ?? 0;
    const whole = upc > 0 && units % upc === 0;
    const ctn = units_each.some((u) => u == null) || !whole ? 0 : units / upc;
    if (upc && !whole && !units_each.some((u) => u == null)) {
      notes.push(`PI ${units.toLocaleString("en-US")}개가 박스당 ${upc}개로 나누어떨어지지 않아 박스 수는 채우지 않아요 (CI 수량은 박스 × 입수)`);
    }
    if (!upc) notes.push("박스당 입수 미등록이라 박스 수를 계산하지 못해요 (제품 관리)");
    if (list.length > 1) notes.push(`PI ${list.length}줄을 합쳤어요 (${units.toLocaleString("en-US")}개)`);
    const known = prices.map((x) => x.price);
    let price: number | null = null;
    if (known.every((x) => x != null) && new Set(known).size === 1) price = known[0];
    else if (known.every((x) => x != null)) notes.push("줄마다 단가가 달라 단가는 채우지 않아요");
    prices.forEach((x) => { if (x.price == null && x.note && !notes.includes(x.note)) notes.push(x.note); });
    return { code, units, ctn, price, notes };
  });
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
