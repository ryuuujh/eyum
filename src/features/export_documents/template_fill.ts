// 다른 양식(물류사 등 엑셀)에 CI/PL 값 채우기 — 시험 기능 (Claude, 12/01)
// 방식: 양식 안의 라벨("Invoice No.", "Consignee", "Port of Loading" …)을 찾아 오른쪽 또는 아래 빈칸에 값을 넣는다.
// 품목은 "Description / Quantity / Unit Price / Amount …" 머리글 줄을 찾아 아래 빈 줄에 채운다 (줄을 늘리지 않음).
// 파일은 브라우저 안에서만 읽고 쓴다 (AI·외부 서버로 보내지 않음). 넣을 칸은 담당자가 확인 창에서 고른다.
import type { Cell, Workbook, Worksheet } from "exceljs";
import { currency_info, round_money, type DocData } from "./calc";
import { currency_mark, detect_currency, fmt_currency, mark_fits } from "./currency_detect";
import { load_exceljs } from "./excel_export";

export type FillValues = Record<FieldKey, string>;
/** 올린 양식 종류: 담당자가 업로드할 때 고른다. CI만 → 중량·박스·PL 번호는 넣지 않음, PL만 → 금액·은행·결제조건은 넣지 않음, 통합 → 모두 (시트마다 자동 판단) */
export type TemplateKind = "CI" | "PL" | "CIPL";
export const TEMPLATE_KIND_LABEL: Record<TemplateKind, string> = { CI: "CI 양식", PL: "PL 양식", CIPL: "CI·PL 통합 양식" };
const PL_ONLY = new Set<string>(["pl_no", "pl_date", "total_nw", "total_gw"]);
const CI_ONLY = new Set<string>(["payment", "bank", "account_name", "account_no", "swift", "total_amount", "currency"]);
const skip_field = (kind: TemplateKind, key: string) => (kind === "CI" && PL_ONLY.has(key)) || (kind === "PL" && CI_ONLY.has(key));
type FieldKey =
  | "shipper" | "consignee" | "notify" | "inv_no" | "inv_date" | "inv_no_date" | "pl_no" | "pl_date"
  | "pol" | "dest" | "pod" | "vessel" | "sailing" | "terms" | "payment" | "origin" | "marks"
  | "bank" | "account_name" | "account_no" | "swift" | "total_amount" | "total_nw" | "total_gw" | "currency";

/** 화면에 보일 이름과 양식에서 찾을 라벨 (소문자·끝의 ":" "." 뺀 글자 전체가 맞아야 함) */
const FIELDS: { key: FieldKey; name: string; re: RegExp }[] = [
  { key: "shipper", name: "수출자 (Shipper)", re: /^(shipper|exporter|seller|shipper\s*\/\s*exporter|exporter\s*\/\s*shipper|shipper\s*\/\s*seller|consignor)$/ },
  { key: "consignee", name: "수입자 (Consignee)", re: /^(consignee|buyer|sold to|importer|messrs|consignee\s*\/\s*buyer|buyer\s*\/\s*consignee|for account (and|&) risk of messrs)$/ },
  { key: "notify", name: "Notify Party", re: /^notify( party)?$/ },
  { key: "inv_no_date", name: "Invoice No. & Date", re: /^(no\.?\s*(&|and)\s*date of invoice|invoice no\.?\s*(&|and|\/)\s*date)$/ },
  { key: "inv_no", name: "Invoice No.", re: /^((commercial )?invoice\s*(no|number|#)|inv\.?\s*no|invoice ref(erence)?)$/ },
  { key: "pl_no", name: "Packing List No.", re: /^((packing list|p\/l)\s*(no|number|#))$/ },
  { key: "inv_date", name: "Invoice Date", re: /^(invoice date|date of invoice)$/ },
  { key: "pl_date", name: "Packing List Date", re: /^(packing list date|p\/l date)$/ },
  { key: "pol", name: "Port of Loading", re: /^(port of loading|loading port|pol|port of shipment|place of loading)$/ },
  { key: "dest", name: "Final Destination", re: /^(final destination|destination|place of delivery)$/ },
  { key: "pod", name: "Port of Discharge", re: /^(port of discharge|discharge port|pod|port of destination|place of discharge)$/ },
  { key: "vessel", name: "Vessel / Flight", re: /^(vessel|vessel\s*\/\s*flight|carrier|vessel name|flight|ocean vessel|vessel\s*\/\s*voyage|carrier\s*\/\s*vessel)$/ },
  { key: "sailing", name: "Sailing on or about", re: /^(sailing on or about|sailing date|etd|on or about|departure date|date of shipment|shipment date)$/ },
  { key: "terms", name: "Terms of delivery", re: /^(terms of delivery|incoterms?|price terms?|delivery terms?|trade terms?|terms of price)$/ },
  { key: "payment", name: "결제조건", re: /^(terms of payment|payment terms?|method and term of payment|payment)$/ },
  { key: "origin", name: "원산지", re: /^(country of origin|origin|made in)$/ },
  { key: "marks", name: "Marks & Numbers", re: /^(shipping marks?|marks?\s*(&|and)\s*(numbers|nos?)|marks)$/ },
  { key: "bank", name: "Bank", re: /^(bank|bank name|beneficiary bank|bank info(rmation)?)$/ },
  { key: "account_name", name: "Account Name", re: /^(account name|beneficiary|beneficiary name)$/ },
  { key: "account_no", name: "Account No", re: /^(account\s*(no|number)|a\/c\s*no)$/ },
  { key: "swift", name: "SWIFT", re: /^(swift( code)?|bic|swift\s*\/\s*bic)$/ },
  { key: "total_amount", name: "총 금액", re: /^(total amount|grand total|total value|total invoice value)$/ },
  { key: "total_nw", name: "총 순중량", re: /^(total )?(net weight|n\.?\s*w\.?)$/ },
  { key: "total_gw", name: "총 총중량", re: /^(total )?(gross weight|g\.?\s*w\.?)$/ },
  { key: "currency", name: "통화", re: /^(currency|curr)$/ },
];

/** 박스 수를 넣을 수 있는 PL 줄: 제품, 12/07부터의 부속물품(입수 칸이 숫자). 예전 저장본의 부속물품 줄(박스 번호 배정, 입수 "")은 아님 */
// 부속물품 혼합 박스(12/08)는 첫 부속물품 줄(box_span)에만 박스 수가 있다
const boxed = (pl: DocData["pl"][number] | undefined): pl is DocData["pl"][number] => !!pl && (!pl.acc || typeof pl.pks === "number" || !!pl.box_span || Number(pl.box) > 0);
const pairs_value = (pairs: [string, string][], label: string) => pairs.find(([l]) => l.toLowerCase().startsWith(label.toLowerCase()))?.[1] ?? "";
const kg = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG`;
const money_text = (n: number, cur: string) => {
  const dp = currency_info(cur).dp;
  return `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
};

// 팔레트별 PL(12/11)은 줄 순서가 CI와 달라, 업로드 양식은 CI 줄과 같은 순서인 지금 형식 줄(pl_plain)로 채운다
const plain_pl = (d: DocData): DocData => (d.pl_plain ? { ...d, pl: d.pl_plain } : d);

export function fill_values(d0: DocData, origin: string): FillValues {
  const d = plain_pl(d0);
  const block = (pairs: [string, string][]) => {
    const [name, , addr, attn, tel, email] = pairs.map(([, v]) => v);
    return [name, addr, attn && `Attn: ${attn}`, tel && `Tel: ${tel}`, email && `E-mail: ${email}`].filter(Boolean).join("\n");
  };
  const cur = currency_info(d.currency).code;
  const sum = (f: (x: DocData["pl"][number]) => number) => Math.round(d.pl.reduce((a, x) => a + f(x), 0) * 100) / 100;
  return {
    shipper: block(d.shipper), consignee: block(d.consignee), notify: d.notify,
    inv_no: d.inv_no, inv_date: d.inv_date, inv_no_date: [d.inv_no, d.inv_date].filter(Boolean).join(" / "),
    pl_no: d.pl_no, pl_date: d.pl_date, pol: d.pol, dest: d.dest, pod: d.pod, vessel: d.vessel, sailing: d.sailing,
    terms: d.terms, payment: d.payment, origin, marks: d.marks,
    bank: [pairs_value(d.bank, "Bank: "), pairs_value(d.bank, "Branch")].filter(Boolean).join(", "),
    account_name: pairs_value(d.bank, "Account Name"), account_no: pairs_value(d.bank, "Account No"), swift: pairs_value(d.bank, "SWIFT"),
    total_amount: money_text(round_money(d.ci.reduce((a, x) => a + x.amt, 0), cur), cur),
    total_nw: kg(sum((x) => x.nw)), total_gw: kg(sum((x) => x.gw) + (d.pallet_kg ?? 0)), currency: cur,
  };
}

// ---------- 양식 읽기 ----------
const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase().replace(/[\s:：.]+$/, "").replace(/^[\s*·•-]+/, "");
function text_of(c: Cell): string {
  const v = c.value as unknown;
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  const o = v as { richText?: { text: string }[]; result?: unknown; formula?: string; sharedFormula?: string; text?: unknown; error?: unknown };
  if (o.richText) return o.richText.map((r) => r.text).join("");
  // 수식 칸: 저장된 계산 결과만 본다 (결과가 없으면 빈 칸. 예전에는 "[object Object]"로 읽어 품목 빈 줄이 0개가 됨)
  if (o.formula != null || o.sharedFormula != null) return o.result == null || typeof o.result === "object" ? "" : String(o.result);
  if (o.text != null) return String(o.text);   // 하이퍼링크
  if (o.error != null) return "";
  return "";
}
const empty = (c: Cell) => text_of(c.master ?? c).trim() === "";
/** 수식이 들어 있는 칸 (=C10*D10, =SUM(...) 등) */
const is_formula = (c: Cell) => { const v = (c.master ?? c).value as { formula?: unknown; sharedFormula?: unknown } | null; return !!v && typeof v === "object" && (v.formula != null || v.sharedFormula != null); };

// ---------- 양식 수식 확인 (#25 리뷰: 수량이 다른 시트를 참조하면 화면은 2개·$20인데 엑셀에서는 10개·$100) ----------
// 양식에 있던 수식은 지우지 않는다. 대신 엑셀이 열 때 계산할 값을 여기서 직접 계산해 CI 값과 같은지 본다.
// 같은 파일의 칸(다른 시트 포함) · 사칙연산 · 비교 · & · SUM · PRODUCT · ROUND · IF · IFERROR만 계산한다. 외부 파일·그 밖의 함수는 "확인할 수 없음"
const col_num = (s: string) => s.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const formula_of = (c: Cell): string | null => {
  const v = c.value as { formula?: string; sharedFormula?: string } | null;
  if (!v || typeof v !== "object") return null;
  if (typeof v.formula === "string") return v.formula;
  const f = (c as unknown as { formula?: unknown }).formula;   // 공유 수식은 exceljs가 칸 위치에 맞게 옮긴 식을 준다
  return typeof f === "string" ? f : null;
};
/** 넣을 값: 시트 이름 → (칸 주소 → 값) */
type Planned = Map<string, Map<string, string | number>>;
// 계산 값: 숫자 · 글자 · 참거짓 · 빈 칸(undefined). null = 계산할 수 없음
type EV = number | string | boolean | undefined;
type Ctx = { wb: Workbook; planned: Planned };

function cell_value(ctx: Ctx, ws: Worksheet, addr: string, depth: number): EV | null {
  const mine = ctx.planned.get(ws.name);
  if (mine?.has(addr)) return mine.get(addr);
  const cell = ws.getCell(addr), m = cell.master ?? cell;
  if (is_formula(m)) { const f = formula_of(m); return f && depth < 30 ? eval_expr(ctx, ws, f, depth + 1) : null; }
  const v = m.value as unknown;
  if (v == null || v === "") return undefined;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return null;
  return text_of(m);
}

/** 수식이 엑셀에서 낼 값. 계산할 수 없으면 null */
function eval_expr(ctx: Ctx, ws: Worksheet, formula: string, depth = 0): EV | null {
  if (/\[/.test(formula)) return null;   // 외부 파일 참조
  const src = formula.replace(/^=/, "");
  const REF = String.raw`(?:(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?`;
  const re = new RegExp(String.raw`\s*("(?:[^"]|"")*"|${REF}(?!\s*\()|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z][A-Za-z0-9.]*(?=\s*\()|<>|<=|>=|[-+*/(),=<>&])\s*`, "y");
  const toks: string[] = [];
  for (let i = 0; i < src.length;) { re.lastIndex = i; const m = re.exec(src); if (!m) return null; toks.push(m[1]); i = re.lastIndex; }
  let p = 0, bad = false;
  // 칸 하나를 가리킨 값은 { ref }로 감싼다: SUM·PRODUCT는 참조한 칸의 글자를 건너뛰고(엑셀: F3에 글자 "20"이면 =SUM(F3)은 0), 사칙연산은 숫자 글자를 숫자로 본다
  type R = { ref: EV };
  type V = EV | EV[] | R;
  const is_ref = (v: V | null): v is R => typeof v === "object" && v !== null && !Array.isArray(v) && "ref" in v;
  const fail = (): EV => { bad = true; return 0; };
  const un = (v: V | null): EV | EV[] | null => (is_ref(v) ? v.ref : v);
  const num = (v0: V | null): number => {
    const v = un(v0);
    if (v === undefined) return 0;
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "string") { const s = v.trim().replace(/,/g, ""); return s && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : (fail() as number); }
    return fail() as number;
  };
  const scalar = (v0: V | null): EV => { const v = un(v0); return v === null || Array.isArray(v) ? fail() : v; };
  const ref = (t: string): V | null => {
    const bang = t.lastIndexOf("!");
    let sheet = ws;
    if (bang >= 0) {
      const name = t.slice(0, bang).replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
      const found = ctx.wb.getWorksheet(name);
      if (!found) return null;
      sheet = found;
    }
    const parts = t.slice(bang + 1).toUpperCase().replace(/\$/g, "").split(":").map((x) => x.match(/^([A-Z]+)(\d+)$/)!);
    if (parts.length === 1) { const x = cell_value(ctx, sheet, `${parts[0][1]}${parts[0][2]}`, depth); return x === null ? null : { ref: x }; }
    const [c1, r1, c2, r2] = [col_num(parts[0][1]), Number(parts[0][2]), col_num(parts[1][1]), Number(parts[1][2])];
    if ((Math.abs(r2 - r1) + 1) * (Math.abs(c2 - c1) + 1) > 2000) return null;
    const out: EV[] = [];
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
      const x = cell_value(ctx, sheet, sheet.getCell(r, c).address, depth); if (x === null) return null; out.push(x);
    }
    return out;
  };
  // SUM·PRODUCT: 범위·칸 참조의 글자·빈 칸·참거짓은 건너뛰고, 직접 적은 값("20", TRUE)은 숫자로 본다 (엑셀과 같음)
  const numbers = (vs: (V | null)[]) => vs.flatMap((v) => (v === null ? [fail() as number]
    : Array.isArray(v) ? v.filter((x): x is number => typeof x === "number")
    : is_ref(v) ? (typeof v.ref === "number" ? [v.ref] : [])
    : [num(v)]));
  const same = (a: EV, b: EV) => {
    const blank = (x: EV) => x === undefined || x === "";
    if (blank(a) || blank(b)) return (blank(a) && blank(b)) || (blank(a) ? typeof b === "number" && b === 0 : typeof a === "number" && a === 0);
    if (typeof a === "string" && typeof b === "string") return a.toLowerCase() === b.toLowerCase();
    return num(a) === num(b);
  };
  function primary(): V | null {
    const t = toks[p++];
    if (t == null) return fail();
    if (t === "(") { const v = compare(); if (toks[p++] !== ")") fail(); return v; }
    if (t === "-") return -num(primary());
    if (t === "+") return num(primary());
    if (t.startsWith('"')) return t.slice(1, -1).replace(/""/g, '"');
    if (/^\d/.test(t)) return Number(t);
    if (toks[p] !== "(" && (t.includes("!") || /^\$?[A-Za-z]{1,3}\$?\d/.test(t))) return ref(t);
    const fn = t.toUpperCase();
    if (toks[p] === "(") {
      p++;
      const args: (V | null)[] = [];
      if (toks[p] !== ")") { do { args.push(compare()); } while (toks[p] === "," && ++p); }
      if (toks[p++] !== ")") return fail();
      if (fn === "SUM") return numbers(args).reduce((a, x) => a + x, 0);
      if (fn === "PRODUCT") return numbers(args).reduce((a, x) => a * x, 1);
      if (fn === "ROUND" && args.length === 2) { const f = 10 ** num(args[1]); return Math.round((num(args[0]) + Number.EPSILON) * f) / f; }
      if (fn === "IF" && args.length >= 2) { const c = scalar(args[0]); const yes = typeof c === "boolean" ? c : num(c) !== 0; return yes ? args[1] ?? null : args.length > 2 ? args[2] ?? null : false; }
      if (fn === "IFERROR" && args.length === 2) return args[0];
    }
    return fail();
  }
  function term(): V | null {
    let v = primary();
    while (toks[p] === "*" || toks[p] === "/") { const op = toks[p++], r = num(primary()); v = op === "*" ? num(v) * r : num(v) / r; }
    return v;
  }
  function sum(): V | null {
    let v = term();
    while (toks[p] === "+" || toks[p] === "-") { const op = toks[p++], r = num(term()); v = op === "+" ? num(v) + r : num(v) - r; }
    return v;
  }
  function concat(): V | null {
    let v = sum();
    while (toks[p] === "&") { p++; const r = scalar(sum()); v = `${scalar(v) ?? ""}${r ?? ""}`; }
    return v;
  }
  function compare(): V | null {
    const v = concat();
    const op = toks[p];
    if (!["=", "<>", "<", ">", "<=", ">="].includes(op)) return v;
    p++;
    const a = scalar(v), b = scalar(concat());
    if (op === "=") return same(a, b);
    if (op === "<>") return !same(a, b);
    const x = num(a), y = num(b);
    return op === "<" ? x < y : op === ">" ? x > y : op === "<=" ? x <= y : x >= y;
  }
  const v = un(compare());
  if (bad || p !== toks.length || v === null || Array.isArray(v)) return null;
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v as EV;
}
/** 수식이 엑셀에서 낼 숫자 (빈 결과·글자·계산 불가면 null) */
function eval_formula(ctx: Ctx, ws: Worksheet, formula: string): number | null {
  const v = eval_expr(ctx, ws, formula);
  return typeof v === "number" ? Number(v.toFixed(10)) : null;
}
/** 총액 칸에 적힌 값 ("USD 100.00", "$100", 100) → 숫자. 못 읽으면 null */
const money_number = (v: EV | null): number | null => {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return null;
  const s = v.replace(/[A-Za-z$€₩¥£\s]/g, "").replace(/,/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
/** 병합 칸이면 병합 범위 [위, 왼, 아래, 오른] (1부터) */
function span(ws: Worksheet, c: Cell): [number, number, number, number] {
  const m = c.master ?? c;
  let bottom = Number(m.row), right = Number(m.col);
  // exceljs는 병합 범위를 _merges에 둔다 (공개 API가 없음)
  const merges = (ws as unknown as { _merges?: Record<string, { model?: { top: number; left: number; bottom: number; right: number } }> })._merges ?? {};
  const r = merges[m.address]?.model;
  if (r) { bottom = r.bottom; right = r.right; }
  return [Number(m.row), Number(m.col), bottom, right];
}

export type Placement = {
  id: string; sheet: string; key: FieldKey | "item"; name: string; label: string;
  target: string; value: string | number; mode: "right" | "below" | "inline"; on: boolean;
  formula?: boolean;   // 양식 칸에 수식이 있음 → 수식은 두고 계산 결과만 이 값으로 (엑셀에서 열면 다시 계산)
};
export type ItemTable = { sheet: string; header_row: number; columns: string[]; capacity: number; items: number; kind: "CI" | "PL" | "CI+PL"; notes: string[] };
/**
 * formula_issues: 양식 수식이 엑셀에서 CI와 다른 값을 내거나 계산할 수 없는 칸 → 내려받기를 막는다
 * formula_kept: 값 칸이 양식 수식이라 넣지 않고 그대로 둔 항목 (예: 송장번호가 다른 시트 참조)
 */
export type Scan = { placements: Placement[]; tables: ItemTable[]; missing: string[]; empty_values: string[]; sheets: string[]; formula_issues: string[]; formula_kept: string[] };

type ColKey = "no" | "desc" | "hs" | "qty" | "unit" | "price" | "amount" | "ctn" | "nw" | "gw" | "cbm" | "case_no";
const COLS: [ColKey, RegExp][] = [
  ["no", /^(no|item no|s\/n|seq)$/],
  ["desc", /^(description( of goods)?|goods description|commodity|item|items|product|product name|description of goods\s*\/\s*hs code)$/],
  ["hs", /^(hs\s*code|h\.?s\.?\s*(code|no)?|hs)$/],
  // "Q'ty (CTN)"처럼 아포스트로피 + 괄호 단위도 수량 칸 (#39 4차 리뷰 시험에서 발견: 박스 칸으로 못 봐 단가가 들어감)
  ["qty", /^(q'?ty|quantity|q'?ty\s*\(.*\)|quantity\s*\(.*\)|pcs|ea)$/],
  ["unit", /^(unit|uom|u\/m)$/],
  ["price", /^(unit price|price|u\/price|unit price\s*\(.*\))$/],
  ["amount", /^(amount|line total|total amount|value|amount\s*\(.*\)|total)$/],
  ["ctn", /^(ctns?|cartons?|packages?|no\.? of (ctns|cartons|packages)|box(es)?|pkgs?)$/],
  ["nw", /^(n\.?\s*w\.?|net weight|net wt|n\.?w\.?\s*\(kg\))$/],
  ["gw", /^(g\.?\s*w\.?|gross weight|gross wt|g\.?w\.?\s*\(kg\))$/],
  // PR #64 3차 ⑤: 부피·박스 번호 칸도 찾아 새 값으로 채운다 (예전에는 찾지 않아 양식에 있던 CBM 15·Case No. 88이 그대로 남음)
  ["cbm", /^(cbm|m3|m³|measurement|meas|volume|cbm\s*\(.*\)|measurement\s*\(.*\)|volume\s*\(.*\))$/],
  ["case_no", /^(case\s*(no|number|#)|c\s*\/\s*no|ctn\s*(no|number|#)|carton\s*(no|number|#)|package\s*(no|number))$/],
];
/** 품목 줄에 예전 값이 있어도 새 값으로 바꾸는 칸 (빈 줄 세기에서 빼고, 남는 줄의 예전 값은 지움) */
const OVERWRITE: ColKey[] = ["cbm", "case_no"];

const BOX_HEAD = /\b(ctns?|cartons?|box(es)?|cases?|pkgs?|packages?)\b|박스|상자|카톤/;

/**
 * 양식의 금액 통화 표지: 단가·금액 머리글, "Currency" 칸 옆·아래 값, 품목·합계 줄 단가·금액 칸의 셀 서식에서 찾는다.
 * 코드("USD") 또는 "$"·"¥"(기호만이라 구분 불가). 여러 개면 모두 (#20 리뷰: USD 서식 칸에 EUR 금액이 USD로 보임)
 */
function sheet_currencies(ws: Worksheet, cols: number[], header_row: number, money_rows: number[]): string[] {
  const texts: string[] = header_row ? cols.map((c) => text_of(ws.getCell(header_row, c))) : [];
  const labels: [number, number][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => row.eachCell({ includeEmpty: false }, (c, col) => {
    if (/^(currency|curr)$/.test(norm(text_of(c)))) labels.push([Number(c.row), col]);
  }));
  labels.forEach(([r, col]) => { texts.push(text_of(ws.findCell(r, col + 1) ?? ({ value: null } as Cell))); texts.push(text_of(ws.findCell(r + 1, col) ?? ({ value: null } as Cell))); });
  const out = new Set<string>();
  texts.forEach((t) => { const m = currency_mark(detect_currency(t)); if (m) out.add(m); });
  // 값을 넣을 칸의 숫자 서식 (값은 숫자로 넣으므로 서식의 통화 기호가 그대로 보인다)
  money_rows.forEach((r) => cols.forEach((c) => {
    const cell = ws.findCell(r, c);
    const m = currency_mark(fmt_currency((cell?.master ?? cell)?.numFmt));
    if (m) out.add(m);
  }));
  return [...out];
}

type Table = { row: number; cols: Partial<Record<ColKey, number>>; box_qty: boolean };
function find_table(ws: Worksheet): Table | null {
  let best: Table | null = null;
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    const cols: Partial<Record<ColKey, number>> = {};
    let box_qty = false;
    row.eachCell({ includeEmpty: false }, (c, col) => {
      if (c.master && c.master.address !== c.address) return;
      const t = norm(text_of(c));
      for (const [k, re] of COLS) {
        if (cols[k] || !re.test(t)) continue;
        // "Quantity (CTN)"·"Q'ty (Box)"처럼 단위가 박스인 수량 칸은 박스 수 칸 (낱개 수를 넣으면 2박스가 24로 들어감, PR #14 리뷰)
        const key: ColKey = k === "qty" && BOX_HEAD.test(t) ? "ctn" : k;
        if (!cols[key]) { cols[key] = col; if (k === "qty" && key === "ctn" && !cols.qty) box_qty = true; }
        break;
      }
    });
    const n = Object.keys(cols).length;
    if (cols.desc && n >= 3 && (!best || n > Object.keys(best.cols).length)) best = { row: r, cols, box_qty: box_qty && !cols.qty };
  });
  return best;
}

export async function scan_template(buf: ArrayBuffer, v: FillValues, d0: DocData, doc_kind: TemplateKind = "CIPL"): Promise<Scan> {
  const d = plain_pl(d0);
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const placements: Placement[] = [];
  const tables: ItemTable[] = [];
  const found = new Set<FieldKey>();
  const empty_values = new Set<string>();
  const ci_cur = currency_info(d.currency).code;
  const formula_issues: string[] = [];
  const formula_kept = new Set<string>();
  // 양식 수식 확인은 모든 시트의 넣을 값이 정해진 뒤 한 번에 한다 (표지 총액이 품목 시트를 참조할 수 있어서)
  const deferred: { sheet: string; addr: string; k: ColKey; want: string | number; name: string }[] = [];
  // 품목이 없는 줄의 Case No.·CBM 칸에 양식 수식이 있으면 그 수식이 값을 내는지 나중에 확인한다 (PR #64 5차 ②)
  const blank_formulas: { sheet: string; addr: string; name: string }[] = [];
  const ci_total = round_money(d.ci.reduce((a, x) => a + x.amt, 0), ci_cur);
  let seq = 0;

  wb.eachSheet((ws) => {
    // 숨김 시트는 미리보기에 보이지 않으므로 자동 입력하지 않는다 (#20 후속 리뷰: 숨김 시트에 계좌번호·금액이 들어감)
    if (ws.state === "hidden" || ws.state === "veryHidden") return;
    const has_text = (re: RegExp) => { let t = false; ws.eachRow((row) => row.eachCell((c) => { if (re.test(text_of(c))) t = true; })); return t; };
    const pl_text = /packing|\bp\/?l\b/i.test(ws.name) || has_text(/packing\s*list/i);
    // "Commercial Invoice No."처럼 번호 칸 라벨이 아닌 제목·시트 이름만 CI 근거로 본다 (PL에도 송장 번호 칸은 흔함)
    const ci_text = /invoice|\bci\b/i.test(ws.name) || has_text(/commercial\s*invoice(?!\s*(no|number|date|#|ref))/i);
    // 통합 양식에서도 PL만 있는 시트는 PL로 다룬다 → 은행·계좌·금액을 넣지 않음 (#20 리뷰: PL 시트에 계좌번호가 들어감)
    const sheet_kind: TemplateKind = doc_kind === "CIPL" && pl_text && !ci_text ? "PL" : doc_kind;
    const is_pl = sheet_kind === "PL" ? true : sheet_kind === "CI" ? false : pl_text;
    const table = find_table(ws);
    const used = new Set<string>();   // 한 칸에 두 값을 넣지 않게
    // 양식 폭·높이: 값이나 테두리가 있는 칸 기준 (칸을 살펴보기 전에 잰다. getCell은 없는 칸을 새로 만들기 때문)
    let width = 0, height = 0;
    ws.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (c, col) => {
      if (text_of(c).trim() || c.border) { width = Math.max(width, col); height = Math.max(height, r); }
    }));
    for (const m of Object.values((ws as unknown as { _merges?: Record<string, { model?: { bottom: number; right: number } }> })._merges ?? {})) {
      if (m.model) { width = Math.max(width, m.model.right); height = Math.max(height, m.model.bottom); }
    }
    const per_sheet = new Set<FieldKey>();
    // 품목 표 머리글 아래 빈 줄 수 (합계 줄이나 내용 있는 줄을 만나면 멈춤)
    let capacity = 0, total_row = 0;
    if (table) {
      const col_list = Object.values(table.cols) as number[];
      // No. 칸에 줄 번호(1, 2, 3.)만 미리 적어 둔 양식이 많다 → 번호만 있는 줄은 빈 줄로 센다 (번호는 그대로 두고 나머지 칸을 채움)
      const numbered = (r: number, cc: number) => cc === table.cols.no && /^\d{1,3}$/.test(norm(text_of(ws.getCell(r, cc))));
      for (let r = table.row + 1; r <= ws.rowCount; r++) {
        // 금액 칸의 =C10*D10 같은 수식도 빈 줄로 센다 (값이 아니라 양식에 미리 넣은 계산식)
        const over = OVERWRITE.map((k) => table.cols[k]).filter((x): x is number => !!x);
        const row_text = col_list.filter((cc) => !numbered(r, cc) && !over.includes(cc) && !is_formula(ws.getCell(r, cc))).map((cc) => norm(text_of(ws.getCell(r, cc)))).join(" ");
        const any_total = (() => { let tt = false; ws.getRow(r).eachCell((c) => { if (/^(sub\s*)?total|합계/.test(norm(text_of(c)))) tt = true; }); return tt; })();
        if (any_total) { total_row = r; break; }
        if (row_text.trim()) break;
        capacity++;
      }
    }
    // 양식 통화가 CI 통화와 다르면(CI는 USD인데 양식은 EUR, 칸 서식이 $인데 CI는 KRW 등) 금액을 넣지 않는다.
    // 숫자만 옮기면 틀린 금액이 됨 (PR #14 · #20 리뷰). "$"만 → USD·SGD, "¥"만 → JPY·CNY일 때만 넣는다
    const money_rows = table ? [...Array.from({ length: capacity }, (_, i) => table.row + 1 + i), ...(total_row ? [total_row] : [])] : [];
    const curs = sheet_currencies(ws, table ? [table.cols.price, table.cols.amount].filter((x): x is number => !!x) : [], table?.row ?? 0, money_rows);
    const money_ok = curs.every((c) => mark_fits(c, ci_cur));

    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (c) => {
        if (c.master && c.master.address !== c.address) return;
        // 품목 표(머리글 ~ 빈 줄 ~ 합계 줄)는 표에서 처리. 그 아래의 라벨(Country of Origin·Shipping Marks 등)은 채운다
        // (2026-12-10 CI/PL 실행 점검: 표 아래 줄을 모두 건너뛰어 하단 "Country of Origin" 칸이 비어 나감)
        if (table && Number(c.row) >= table.row && Number(c.row) <= (total_row || table.row + capacity)) return;
        const raw = text_of(c), t = norm(raw);
        if (!t || t.length > 60) return;
        let f = FIELDS.find((x) => x.re.test(t));
        // "Date" 하나만 있으면 시트가 PL이면 PL 날짜, 아니면 Invoice 날짜
        if (!f && /^(date|dated)$/.test(t)) f = FIELDS.find((x) => x.key === (is_pl ? "pl_date" : "inv_date"));
        if (!f || per_sheet.has(f.key) || skip_field(sheet_kind, f.key)) return;
        per_sheet.add(f.key);
        found.add(f.key);
        const value = v[f.key];
        if (f.key === "currency") return;   // 통화 칸은 양식 값을 그대로 둔다
        if (f.key === "total_amount" && !money_ok) return;
        if (!value) { empty_values.add(f.name); return; }
        const [top, left, bottom, right] = span(ws, c);
        // 후보: 오른쪽 칸(양식 안), 아래 칸(양식 안). 여러 칸에 걸친 제목형 라벨(예: Consignee 블록)은 아래를 먼저 본다
        const at_cell = (r: number, col: number): Cell | null => {
          if (col > width || r > height) return null;
          const cell = ws.getCell(r, col);
          return cell.master ?? cell;
        };
        const order: [number, number, Placement["mode"]][] = right > left ? [[bottom + 1, left, "below"], [top, right + 1, "right"]] : [[top, right + 1, "right"], [bottom + 1, left, "below"]];
        let hit: [Cell, Placement["mode"]] | null = null;
        for (const [r, col, mode] of order) {
          const m = at_cell(r, col);
          if (!m) continue;
          // 값 칸이 양식 수식이면(송장번호 = 다른 시트 참조 등) 덮어쓰지 않고 그대로 둔다 (#25 리뷰: 송장번호 수식이 덮임)
          if (is_formula(m)) {
            formula_kept.add(f.name);
            if (f.key === "total_amount") deferred.push({ sheet: ws.name, addr: m.address, k: "amount", want: ci_total, name: "총 금액" });
            return;
          }
          if (empty(m) && !used.has(m.address)) { hit = [m, mode]; break; }
          // 총액 라벨 옆에 이미 금액이 적혀 있으면(표지 $100 등) 덮어쓰거나 라벨 뒤에 덧붙이지 않고 CI 합계와 대조한다 (#25 리뷰)
          if (f.key === "total_amount") {
            const got = money_number(cell_value({ wb, planned: new Map() }, ws, m.address, 0));
            if (got == null || Math.abs(got - ci_total) > 0.5 / 10 ** currency_info(ci_cur).dp) {
              formula_issues.push(`${ws.name}!${m.address} 총 금액: 양식에 적힌 값 "${text_of(m).trim()}" ≠ CI ${money_text(ci_total, ci_cur)} — 양식에서 고친 뒤 다시 올리기`);
            }
            return;
          }
        }
        if (!hit && is_formula(c)) { formula_kept.add(f.name); return; }   // 라벨 칸 자체가 수식이면 뒤에 붙이지 않음
        const target: Cell = hit?.[0] ?? c;
        const mode: Placement["mode"] = hit ? hit[1] : "inline";
        used.add(target.address);
        placements.push({ id: `p${seq++}`, sheet: ws.name, key: f.key, name: f.name, label: raw.trim(), target: target.address, value, mode, on: true });
      });
    });

    if (!table) return;
    const cols = table.cols;
    const kind: ItemTable["kind"] = sheet_kind === "CI" ? "CI" : sheet_kind === "PL" ? "PL"
      : cols.price || cols.amount ? (cols.nw || cols.gw || cols.ctn ? "CI+PL" : "CI") : "PL";
    const n = Math.max(d.ci.length, d.pl.length);
    const notes: string[] = [];
    if (kind !== "PL" && money_ok && !curs.length && ci_cur !== "USD") notes.push(`양식에 통화 표시가 없습니다. CI 금액(${ci_cur})을 그대로 넣으니 양식 통화를 확인하세요.`);
    if (kind !== "PL" && !money_ok) notes.push(`양식 금액 통화(머리글·칸 서식) ${curs.filter((c) => !mark_fits(c, ci_cur)).join("·")} ≠ CI 통화 ${ci_cur}: 단가·금액·합계 금액을 넣지 않습니다. 양식 통화를 바꾸거나 직접 입력하세요.`);
    // 칸이 모자라 못 넣은 품목이 있으면 합계 줄을 채우지 않는다 (표에 없는 품목이 합계에 들어가지 않게, PR #14 리뷰)
    const complete = n <= capacity;
    if (!complete && total_row) notes.push("빈 줄이 부족해 합계 줄은 채우지 않습니다.");
    // 부속물품은 혼합 박스에 섞어 담아 품목별 박스 수가 없다. 박스 단위 수량 표("Quantity (CTN)")에서는 그 칸에 박스 수만 넣는다:
    // 첫 부속물품 줄에 혼합 박스 수(단위 CTN), 나머지 부속물품 줄은 비우고, 개 수는 품명 뒤 "(100 EA, mixed carton)", 단가는 비우고 금액만
    // (#39 4차 리뷰: 같은 칸에 박스 수와 개 수(PCS)가 섞이고 칸 합계가 총 박스 수와 안 맞음. 12/08 담당자 선택)
    const loose = (pl: DocData["pl"][number] | undefined) => !!pl && pl.acc && typeof pl.pks !== "number";
    const mixed_boxes = d.pl.reduce((a, x) => a + (x.acc ? Number(x.box) || 0 : 0), 0);
    const mixed = table.box_qty && kind !== "PL";
    if (mixed && d.pl.some(loose)) notes.push(`부속물품은 혼합 박스${mixed_boxes ? ` ${mixed_boxes}개` : ""}에 섞어 담아 품목별 박스 수가 없습니다. 수량(CTN) 칸에는 부속물품마다 그 물품이 맡은 박스 수(섞어 담은 박스는 그 박스에서 순중량이 큰 물품)만 넣고, 개 수는 품명 뒤 "(N EA, mixed carton)"으로 적었습니다. 부속물품 단가 칸은 비우고 금액만 넣었습니다.`);
    tables.push({ sheet: ws.name, header_row: table.row, columns: (Object.keys(cols) as ColKey[]), capacity, items: n, kind, notes });
    // 양식 수식 칸은 값을 넣지 않고, 아래에서 그 수식이 낼 값이 CI 값과 같은지 확인한다
    const expects: { addr: string; k: ColKey; want: string | number; name: string }[] = [];
    // 병합 칸(여러 줄에 걸친 Case No.·CBM 등)은 맨 위 칸 하나에 값이 들어간다. 한 칸에는 한 번만 넣고, 아래 줄이 앞 줄 값을 덮거나 지우지 않게 한다.
    // 두 품목의 서로 다른 값이 같은 병합 칸에 들어가야 하면 한 값만 맞게 나가므로 내려받기를 막는다 (PR #64 4차 ②)
    // 숫자 칸(수량·중량·CBM·금액 등)은 다른 줄의 값이 한 병합 칸에 들어가면 값이 같아도 한 줄 값만 보여 합계가 틀려진다.
    // 글자 칸(Case No.·단위 등)은 같은 값이면 병합해도 맞다(같은 박스에 섞어 담은 물품의 Case No.)
    const TEXT_KEYS: ColKey[] = ["case_no", "unit", "hs"];
    const taken = new Map<string, { pm: Placement; r: number }>();
    const place = (r: number, k: ColKey, target: Cell, val: string | number, name: string): void => {
      const prev = taken.get(target.address);
      if (prev) {
        if (prev.pm.value === "" && val !== "") { prev.pm.value = val; prev.pm.name = name; prev.r = r; return; }
        if (val === "" || prev.r === r) return;
        if (TEXT_KEYS.includes(k) && String(prev.pm.value) === String(val)) return;
        formula_issues.push(`${ws.name}!${target.address} 병합 칸: ${prev.pm.name} "${prev.pm.value}"와 ${name} "${val}"가 한 칸에 들어가야 함 — 양식에서 이 칸의 병합을 풀고 다시 올리기`);
        return;
      }
      const pm: Placement = { id: `p${seq++}`, sheet: ws.name, key: "item", name, label: `${r}행`, target: target.address, value: val, mode: "below", on: true };
      taken.set(target.address, { pm, r });
      placements.push(pm);
    };
    const put = (r: number, k: ColKey, val: string | number, name: string) => {
      const cc = cols[k];
      if (!cc || val === "" || val == null) return;
      const cell = ws.getCell(r, cc);
      const target = cell.master ?? cell;
      if (is_formula(target)) { if (k !== "no") expects.push({ addr: target.address, k, want: val, name }); return; }
      if (!empty(target) && !taken.has(target.address)) return;
      place(r, k, target, val, name);
    };
    // 부피·Case No. 칸은 예전 값이 있어도 새 값으로 바꾸고, 넣을 값이 없으면 예전 값을 지운다 (PR #64 3차 ⑤)
    const put_over = (r: number, k: ColKey, val: string | number, name: string) => {
      const cc = cols[k];
      if (!cc) return;
      const cell = ws.getCell(r, cc);
      const target = cell.master ?? cell;
      if (is_formula(target)) {
        if (val !== "") expects.push({ addr: target.address, k, want: val, name });
        // 품목이 없는 줄: 수식은 지우지 않고 그대로 두되, 값(예전 번호·부피)을 내면 아래에서 막는다. 앞 줄이 채운 병합 칸이면 확인하지 않음
        else if (!taken.has(target.address) && Number(target.row) === r) blank_formulas.push({ sheet: ws.name, addr: target.address, name });
        return;
      }
      if (val === "" && empty(target) && !taken.has(target.address)) return;
      place(r, k, target, val, val === "" ? `${name} (예전 값 "${text_of(target).trim()}" 지움)` : name);
    };
    for (let i = 0; i < (kind === "CI" ? 0 : capacity); i++) {   // 부피·박스 번호는 PL 정보
      const r = table.row + 1 + i, pl = d.pl[i];
      if (i < n) {
        put_over(r, "cbm", pl?.cbm ? Number(pl.cbm.toFixed(3)) : "", `품목 ${i + 1} CBM`);
        put_over(r, "case_no", pl?.case_no ?? "", `품목 ${i + 1} Case No.`);
      } else {
        put_over(r, "cbm", "", `${r}행 CBM`);
        put_over(r, "case_no", "", `${r}행 Case No.`);
      }
    }
    // 자동으로 채우지 않는 칸(Remark 등)에 예전 값이 남아 있으면 알린다 (새 송장에 예전 값이 섞여 나가지 않게, PR #64 3차 ⑤)
    const known = new Set(Object.values(cols) as number[]);
    const left: string[] = [];
    for (let i = 0; i < capacity; i++) {
      const r = table.row + 1 + i;
      ws.getRow(r).eachCell({ includeEmpty: false }, (c, col) => {
        if (known.has(col) || (c.master && c.master.address !== c.address) || is_formula(c)) return;
        const t = text_of(c).trim();
        if (t) left.push(`${c.address} "${t.length > 20 ? `${t.slice(0, 20)}…` : t}"`);
      });
    }
    if (left.length) notes.push(`품목 표에서 자동으로 채우지 않는 칸에 예전 값이 남아 있습니다: ${left.slice(0, 8).join(", ")}${left.length > 8 ? ` 외 ${left.length - 8}칸` : ""}. 이번 송장과 맞는지 확인하고, 아니면 양식에서 지운 뒤 다시 올리세요.`);
    for (let i = 0; i < Math.min(n, capacity); i++) {
      const r = table.row + 1 + i, ci = d.ci[i], pl = d.pl[i];
      put(r, "no", i + 1, `품목 ${i + 1} No.`);
      const pcs = mixed && loose(pl) ? ` (${(ci?.qty ?? pl!.pack).toLocaleString("en-US")} EA, mixed carton)` : "";
      put(r, "desc", (ci?.desc ?? pl?.desc ?? "") + pcs, `품목 ${i + 1} 품명`);
      put(r, "hs", pl?.hs ?? "", `품목 ${i + 1} HS`);
      put(r, "qty", ci?.qty ?? pl?.pack ?? "", `품목 ${i + 1} 수량`);
      // 박스 단위 표의 부속물품: 혼합 박스 수가 있는 첫 줄만 CTN, 나머지는 수량이 비어 단위도 비운다
      if (mixed && loose(pl)) { if (Number(pl!.box) > 0) put(r, "unit", "CTN", `품목 ${i + 1} 단위`); }
      else put(r, "unit", ci?.unit ?? pl?.unit ?? "", `품목 ${i + 1} 단위`);
      if (kind !== "PL" && money_ok) {
        // 수량 칸이 박스 단위("Quantity (CTN)")면 단가도 박스당 (개당 단가 × 입수). 입수가 없는 줄(12/07 전 저장한 부속물품, 12/08부터 혼합 박스에 담는 부속물품)은 단가를 비운다
        const price = !table.box_qty ? ci?.price : loose(pl) ? undefined : pl && typeof pl.pks === "number" && ci ? Math.round(ci.price * pl.pks * 10000) / 10000 : ci?.price === 0 ? 0 : undefined;
        put(r, "price", price ?? "", `품목 ${i + 1} 단가${table.box_qty ? " (박스당)" : ""}`);
        put(r, "amount", ci?.amt ?? "", `품목 ${i + 1} 금액`);
      }
      // "Quantity (CTN)"처럼 박스 수가 수량인 표는 CI 양식에서도 박스 수를 넣는다 (#20 리뷰: 수량이 비고 단가·금액만 들어감)
      // 부속물품은 12/08부터 혼합 박스 수를 첫 부속물품 줄에만 넣는다 (12/07 저장본은 품목별 박스 수). 예전 저장본의 부속물품 줄(박스 번호 배정)은 넣지 않는다
      if (mixed && loose(pl)) { if (Number(pl!.box) > 0) put(r, "ctn", pl!.box, `품목 ${i + 1} 부속물품 박스 수`); }
      else if (kind !== "CI" || table.box_qty) { if (boxed(pl)) put(r, "ctn", pl.box, `품목 ${i + 1} 박스 수`); }
      if (kind !== "CI") {
        put(r, "nw", pl?.nw ?? "", `품목 ${i + 1} N.W`);
        put(r, "gw", pl?.gw ?? "", `품목 ${i + 1} G.W`);
      }
    }
    // PR #48 검토(12/11): 팔레트 적재를 켜면 빈 팔레트 무게가 합계 G.W에만 더해져, 합계 줄이 =SUM(품목 줄) 수식인 양식은
    // "양식 수식 결과 235.2 ≠ CI 295.2"로 막혔다. 합계 G.W 칸이 수식이면 품목 다음 빈 줄에 빈 팔레트 줄(품명·G.W)을 넣어
    // 양식 수식이 팔레트 무게까지 더하게 한다. 빈 줄이 없거나 수식이 그 줄을 더하지 않으면 아래 수식 비교에서 그대로 막고 이유를 알린다.
    const gw_cell = total_row && cols.gw ? ws.getCell(total_row, cols.gw) : null;
    if (kind !== "CI" && d.pallet_kg && complete && gw_cell && is_formula(gw_cell.master ?? gw_cell)) {
      if (n < capacity) {
        const r = table.row + 1 + n;
        put(r, "desc", `EMPTY PALLET${d.pallet_total ? ` (${d.pallet_total} PLT)` : ""}`, "빈 팔레트 줄 품명");
        put(r, "gw", d.pallet_kg, "빈 팔레트 줄 G.W");
        notes.push(`합계 G.W가 양식 수식이라 품목 다음 줄에 빈 팔레트 무게 ${d.pallet_kg}kg 줄을 넣었습니다.`);
      } else notes.push(`빈 팔레트 무게 ${d.pallet_kg}kg을 넣을 빈 줄이 없어 합계 G.W 수식이 CI와 다릅니다. 양식에 줄을 하나 더 만든 뒤 다시 올리세요.`);
    }
    if (total_row && complete) {
      const tot = (f: (i: number) => number) => Math.round(Array.from({ length: n }, (_, i) => f(i)).reduce((a, x) => a + x, 0) * 100) / 100;
      if (kind !== "PL" && money_ok) put(total_row, "amount", tot((i) => d.ci[i]?.amt ?? 0), "합계 금액");
      put(total_row, "qty", tot((i) => d.ci[i]?.qty ?? d.pl[i]?.pack ?? 0), "합계 수량");
      if (kind !== "CI" || table.box_qty) put(total_row, "ctn", tot((i) => (boxed(d.pl[i]) ? Number(d.pl[i].box) || 0 : 0)), "합계 박스");
      if (kind !== "CI") {
        put_over(total_row, "cbm", Number(d.pl.reduce((a, x) => a + (x.cbm ?? 0), 0).toFixed(3)), "합계 CBM");
        put(total_row, "nw", tot((i) => d.pl[i]?.nw ?? 0), "합계 N.W");
        put(total_row, "gw", Math.round((tot((i) => d.pl[i]?.gw ?? 0) + (d.pallet_kg ?? 0)) * 100) / 100, "합계 G.W");   // 빈 팔레트 무게는 합계에만 (12/11)
      }
    }

    expects.forEach((e) => deferred.push({ sheet: ws.name, ...e }));
  });

  // 넣을 값을 모두 반영한 상태에서 양식 수식을 계산해 CI 값과 비교한다 (다른 시트 참조 포함).
  // 같으면 수식은 두고 결과만 그 값으로(미리보기·재계산 안 하는 뷰어용), 다르거나 계산할 수 없으면 내려받기를 막는다
  const planned: Planned = new Map();
  placements.filter((x) => !x.formula && x.mode !== "inline").forEach((x) => {
    if (!planned.has(x.sheet)) planned.set(x.sheet, new Map());
    planned.get(x.sheet)!.set(x.target, x.value);
  });
  const ctx: Ctx = { wb, planned };
  const dp = currency_info(ci_cur).dp;
  const tol = (k: ColKey) => (k === "amount" ? 0.5 / 10 ** dp : k === "price" ? 0.00005 : k === "nw" || k === "gw" ? 0.005 : k === "cbm" ? 0.0005 : 1e-9);
  for (const e of deferred) {
    const ws = wb.getWorksheet(e.sheet)!;
    const f = formula_of(ws.getCell(e.addr)) ?? "?";
    const where = `${e.sheet}!${e.addr} ${e.name}`;
    if (typeof e.want !== "number") { formula_issues.push(`${where}: 양식 수식(=${f})이 있어 넣을 수 없음 — 양식에서 확인`); continue; }
    const got = eval_formula(ctx, ws, f);
    if (got == null) { formula_issues.push(`${where}: 양식 수식(=${f}) 결과를 확인할 수 없음 (외부 파일·지원하지 않는 함수·글자 결과) — CI ${e.want}`); continue; }
    if (Math.abs(got - e.want) > tol(e.k)) { formula_issues.push(`${where}: 양식 수식(=${f}) 결과 ${Number(got.toFixed(4))} ≠ CI ${e.want}`); continue; }
    placements.push({ id: `p${seq++}`, sheet: e.sheet, key: "item", name: e.name, label: `${e.addr} 수식 유지`, target: e.addr, value: got, mode: "below", on: true, formula: true });
  }

  // 품목이 없는 줄의 Case No.·CBM 수식이 값을 내면 그 값(예전 번호·부피)이 서류에 남는다 → 내려받기를 막고 그 칸을 알린다 (PR #64 5차 ②)
  for (const e of blank_formulas) {
    const ws = wb.getWorksheet(e.sheet)!;
    const f = formula_of(ws.getCell(e.addr)) ?? "?";
    const got = eval_expr(ctx, ws, f);
    if (got == null) { formula_issues.push(`${e.sheet}!${e.addr} ${e.name}: 품목이 없는 줄에 양식 수식(=${f})이 있고 결과를 확인할 수 없음 — 양식에서 수식을 지우거나 확인`); continue; }
    if (got !== "" && got !== 0 && got !== false && got !== undefined) formula_issues.push(`${e.sheet}!${e.addr} ${e.name}: 품목이 없는 줄인데 양식 수식(=${f})이 "${got}"를 냄 — 양식에서 수식을 지운 뒤 다시 올리기`);
  }

  const missing = FIELDS.filter((f) => !found.has(f.key) && f.key !== "inv_no_date" && f.key !== "currency" && !skip_field(doc_kind, f.key)).map((f) => f.name);
  return { placements, tables, missing, empty_values: [...empty_values], sheets: wb.worksheets.filter((w) => w.state !== "hidden" && w.state !== "veryHidden").map((w) => w.name),
    formula_issues, formula_kept: [...formula_kept] };
}

/** 원본 양식을 새로 읽어 고른 칸만 채운 통합문서 (내려받기 · 미리보기가 같이 쓴다). 원본을 매번 다시 읽어 두 번 채워지지 않게 */
export async function filled_workbook(buf: ArrayBuffer, placements: Placement[]) {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  // 양식에 있던 수식(=C10*D10, =SUM 등)을 엑셀이 열 때 다시 계산하게 한다 (저장된 예전 결과 0이 그대로 보이지 않게)
  wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
  for (const p of placements) {
    if (!p.on) continue;
    const ws = wb.getWorksheet(p.sheet);
    if (!ws) continue;
    const cell = ws.getCell(p.target);
    const cur = cell.value as Record<string, unknown> | null;
    if (p.formula && cur && typeof cur === "object" && (cur.formula != null || cur.sharedFormula != null)) {
      // 수식은 그대로 두고 계산 결과만 CI/PL 값으로 (미리보기·재계산하지 않는 뷰어에서도 맞는 값이 보임)
      cell.value = { ...cur, result: p.value } as typeof cell.value;
      continue;
    }
    if (p.mode === "inline") cell.value = `${text_of(cell).replace(/\s+$/, "")} ${p.value}`;
    else cell.value = p.value;
    if (typeof p.value === "string" && p.value.includes("\n")) cell.alignment = { ...(cell.alignment ?? {}), wrapText: true, vertical: cell.alignment?.vertical ?? "top" };
  }
  return wb;
}

/** 고른 칸만 채워 파일로 만든다 (양식의 서식·병합은 그대로) */
export async function fill_template(buf: ArrayBuffer, placements: Placement[]): Promise<ArrayBuffer> {
  const wb = await filled_workbook(buf, placements);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** 칸 켜기·끄기를 다시 읽어도 유지하는 열쇠 (시트 + 칸 주소) */
export const placement_key = (p: Pick<Placement, "sheet" | "target">) => `${p.sheet}!${p.target}`;
export { text_of as cell_text };
