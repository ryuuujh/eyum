// 바이어 PI 읽기 (Claude, 11/30). 엑셀(.xlsx)·CSV 파일은 브라우저 안에서만 읽고 규칙으로 분류한다 (파일은 서버로 보내지 않음).
// PI 읽기에서는 AI를 부르지 않는다 (12/07). 바이어 주소는 나누지 않고 한 줄(addr_raw, 회사명·담당자·전화·이메일·세금번호 제외)로만 가져오고,
// 서류에는 이 한 줄이 그대로 들어간다. 나누기는 선택으로, 담당자가 CI/PL 화면의 [주소 분리] 버튼(cipl_screen.tsx → address.ts split_address)을 누를 때만 (12/07).
// ① 칸 이름(Buyer·Payment·Port of Discharge…)을 찾아 옆·아래 값을 읽고 ② 이메일·전화·우편번호·인코텀즈는 모양으로 구분,
// ③ Description·Quantity·Price 머리글이 있는 줄 아래를 품목 표로 읽는다. 결과는 확인 창에서 사람이 체크한 것만 채운다.
import { currency_mark, detect_currency, fmt_currency, mark_fits, type CurrencyHit } from "./currency_detect";
import type { Cell } from "exceljs";
import { line_amount } from "./calc";
import { load_exceljs } from "./excel_export";
import { address_format, incoterm_code, place_name, pol_value, terms_place_of } from "./defaults";
import { country_info } from "./countries";
import type { Buyer, CountryCode, Shipper, SourceProduct } from "./types";

/**
 * PI 품목 한 줄.
 * price: 읽은 단가 (null = 숫자 표기가 모호해 읽지 않음) · currency: 근거가 확실한 통화 (모르거나 서로 다르면 null, 이유는 currency_note)
 * price_basis: 단가 기준 근거 (머리글 "Price/CTN" → box, "Price/EA" → unit, 근거 없으면 null) · amount: PI에 적힌 금액 (없거나 모호하면 null)
 */
export type PiItem = {
  name: string; qty: number; unit: string; price: number | null; price_text: string;
  currency: string | null; currency_note: string; price_basis: "unit" | "box" | null; amount: number | null;
  amount_text?: string;   // PI 금액 칸 원문 (숫자 표기가 모호해 amount를 못 읽었을 때 무상으로 넘기지 않으려고 남김)
  currency_conflict?: boolean;   // 통화 표시가 서로 다름 (머리글 USD + 칸 ¥120 등) → 담당자가 통화를 골라도 단가를 넣지 않음
  free: boolean;   // 단가 칸에 0 또는 FOC·Free·N.C.V·무상이 적힘 → 무상 샘플 (빈 칸은 무상이 아님. 줄 금액이 양수면 단가 보류)
};
export type PiResult = {
  doc: string; buyer: Partial<Buyer>; items: PiItem[]; addr_raw: string;
  currency: string | null;   // 문서 전체 통화 (Currency 칸, 금액 머리글 등에서 찾음. 모르면 null)
  total: { amount: number | null; text: string; currency: string | null } | null;   // 품목 표 Total 줄의 금액 (합계 확인용)
  incoterms?: string; payment?: string; dest?: string; pod?: string; pol?: string;
  manufacturer?: string;   // 제조사, 한 줄에 하나 (번호 "1. "는 뗌, 12/07)
  shipper?: Partial<Shipper>;   // 수출자 (Seller·Shipper·Exporter 묶음, 12/07)
};

// ---------- 파일 → 칸 문자열 표 ----------
function cell_text(c: Cell): string {
  if (c.isMerged && c.master !== c) return "";
  let v: unknown = c.value;
  if (v == null) return "";
  if (v instanceof Date) v = v.toISOString().slice(0, 10);
  else if (typeof v === "object") {
    const o = v as { richText?: { text: string }[]; result?: unknown; text?: unknown; formula?: string; sharedFormula?: string };
    if (o.richText) v = o.richText.map((x) => x.text).join("");
    // 수식: 저장된 계산값을 쓴다. 계산값이 없으면 수식을 그대로 글자로 남긴다 ("[object Object]"로 읽혀 금액이 없는 것처럼 보이던 문제, #25 리뷰)
    else if (o.formula != null || o.sharedFormula != null) v = o.result != null && typeof o.result !== "object" ? o.result : `=${o.formula ?? (c as unknown as { formula?: string }).formula ?? ""}`;
    else if ("result" in o) v = o.result;
    else if (o.text != null) v = o.text;
  }
  // 숫자 칸의 통화는 값이 아니라 셀 서식에 있다 ([$¥-804]120 → "CNY 120"). 글자 칸은 이미 기호가 들어 있음
  if (typeof v === "number") {
    const hit = fmt_currency(c.numFmt);
    if (hit.code) return `${hit.code} ${v}`;
    if (hit.dollar_only) return `$${v}`;
    if (hit.yen_only) return `¥${v}`;
  }
  return String(v ?? "").replace(/\r/g, "").trim();
}

/** 표 읽기 결과. 엑셀은 병합 칸(첫 칸이 아닌 칸 "행,열" → 첫 칸 [행, 열], 0부터)도 함께 준다 (CSV는 없음) */
export type PiGrid = string[][] & { merged?: Map<string, [number, number]> };

export async function grid_from_xlsx(buf: ArrayBuffer): Promise<PiGrid> {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  // 숨김 시트(hidden·veryHidden)는 읽지 않는다. 보이는 시트가 비어 있어도 숨김 시트로 돌아가지 않음 (#25 리뷰: 숨김 시트 금액 640을 읽음)
  const visible = wb.worksheets.filter((w) => w.state !== "hidden" && w.state !== "veryHidden");
  const ws = visible.find((w) => w.actualRowCount) ?? visible[0];
  if (!ws) return [];
  const grid: string[][] = [];
  const merged = new Map<string, [number, number]>();   // 병합 칸 중 첫 칸이 아닌 칸 → 그 병합의 첫 칸. 값은 빈 칸으로 읽힌다
  ws.eachRow({ includeEmpty: true }, (row, r) => {
    const line: string[] = [];
    row.eachCell({ includeEmpty: true }, (c, col) => { line[col - 1] = cell_text(c); if (c.isMerged && c.master !== c) merged.set(`${r - 1},${col - 1}`, [Number(c.master.row) - 1, Number(c.master.col) - 1]); });
    grid[r - 1] = Array.from(line, (x) => x || "");
  });
  return Object.assign(Array.from(grid, (l) => l ?? []), { merged });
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
/**
 * 값 칸에 적힌 글이 PI 칸 이름(라벨)인지: 칸 이름 전체가 알려진 라벨과 같거나 ":"로 끝나는 글.
 * 앞부분만 보면 "Port of Incheon"(적재항 값)·"Bank transfer before shipment"(결제조건 값)도 라벨로 읽혀 기본값(부산·수령 후 30일)이 남는다 (#36 3차 리뷰)
 */
const LABEL_WHOLE = new RegExp("^(" + [
  "seller", "shipper", "exporter", "beneficiary", "buyer", "consignee", "importer", "customer", "messrs\\.?", "bill to", "sold to", "ship to", "notify( party)?",
  "payment( terms?| methods?| conditions?)?", "terms? of (payment|delivery|trade|price|sale)", "price terms?", "delivery terms?", "trade terms?", "incoterms?( 20\\d\\d)?",
  "port of (loading|shipment|departure|export|discharge|destination|unloading|entry)", "(loading|discharge|destination) port", "place of (loading|shipment|delivery|receipt)", "pol", "pod",
  "(final )?destination", "description( of goods)?", "remarks?", "bank( details| information| info| name| account)?", "currency", "curr\\.?",
  "manufacturers?", "manufactured by", "makers?", "producers?", "fabricant", "제조사", "제조원", "제조업체",
  "vessel( name)?", "flight( no\\.?)?", "vessel ?/ ?flight", "sailing( on or about| date)?", "invoice( no\\.?| number| date)?", "date", "pi no\\.?", "marks?( (&|and) (nos?\\.?|numbers))?", "country of origin", "origin",
].join("|") + ")\\s*[:：]?$", "i");
const is_label = (t: string) => !!t && (LABEL_WHOLE.test(t) || /[:：]\s*$/.test(t));
/** 다른 항목의 칸인지: 칸 이름만 있거나, "Port of Discharge: Singapore"처럼 칸 이름 + ":" + 값 (#36 5차 리뷰: 결제조건 아래 칸의 양하항 문구를 결제조건으로 읽던 문제) */
const is_other_field = (t: string) => {
  if (is_label(t)) return true;
  const i = t.search(/[:：]/);
  return i > 0 && LABEL_WHOLE.test(t.slice(0, i).trim());
};
/** 제조사 라벨 줄: "* MANUFACTURER:", "Manufacturer(s): HYEYUM", "Manufactured by", "Maker", "제조사", "Fabricant". 뒤 글은 같은 줄의 값 */
// 뒤에 's가 붙은 말("Maker's mark printed on box")은 라벨이 아니다 (#39 리뷰: 제조사가 "'s mark printed on box"로 들어가던 문제)
const MAKER_LINE = /^[\s*•·\-]*(manufacturers?|manufactured\s+by|makers?|producers?|fabricant|제조사|제조원|제조업체)(?![’'‘`]s\b)\s*(\(s\))?\s*[:：]?\s*(.*)$/i;
/** 제조사 목록 한 줄의 앞 번호·기호를 뗀다 ("1. HYEYUM" → "HYEYUM", "- ABC" → "ABC") */
const maker_name = (s: string) => s.replace(/^[\s*•·\-]*(\(?\d{1,2}[.)])?\s*/, "").trim();
/**
 * 제조사 (12/07 요청: PI Remark의 "* MANUFACTURER:" 아래 "1. HYEYUM"을 읽지 않던 문제).
 * 라벨 줄의 같은 줄 값 → 같은 칸의 다음 줄들 → 오른쪽 칸 → 아래 칸들 순서로 찾는다.
 * 아래로 읽을 때는 빈 칸, 다른 항목 라벨, "*"로 시작하는 다른 안내 줄, "Tel: …" 같은 줄에서 멈춘다
 */
function maker_of(at: (r: number, c: number) => string, R: number, W: number): string {
  for (let r = 0; r < R; r++) for (let c = 0; c < W; c++) {
    const lines = at(r, c).split(/\r?\n/);
    const k = lines.findIndex((l) => MAKER_LINE.test(l.trim()));
    if (k < 0) continue;
    const out: string[] = [];
    const take = (s: string) => { const n = maker_name(s); if (n && !out.includes(n)) out.push(n); };
    // 멈춤: 빈 줄, "*"로 시작하는 다른 안내, 다른 항목 라벨, "Tel: …"처럼 "이름: 값" 모양의 줄
    const stop = (s: string) => !s.trim() || /^\s*[*•]/.test(s) || is_other_field(s.trim()) || /^[^:：\d][^:：]{0,30}[:：]/.test(s.trim());
    const same = lines[k].trim().match(MAKER_LINE)?.[3] ?? "";
    if (same.trim()) same.split(/\s*(?:;|\s(?=\d{1,2}[.)]\s))\s*/).forEach(take);   // "1. A 2. B"·"A; B"
    for (const l of lines.slice(k + 1)) { if (stop(l)) break; take(l); }
    if (!out.length) for (let j = c + 1; j < W; j++) if (at(r, j)) { if (!is_other_field(at(r, j))) at(r, j).split(/\r?\n/).forEach(take); break; }
    if (!out.length) for (let i = r + 1; i < Math.min(R, r + 11); i++) { const v = at(i, c); if (stop(v)) break; v.split(/\r?\n/).forEach(take); }
    if (out.length) return out.join("\n");
  }
  return "";
}
// 바이어·수출자 라벨. "Shipper's reference"·"Buyer's order no."처럼 's가 붙은 말은 라벨이 아니다 (#39 리뷰: 수출자 Company가 "REF-7788"로 들어가던 문제)
const BUYER_LABELS = [/^buyer(?![’'‘`]s\b)\b/i, /^(bill to|sold to|messrs\.?)\b/i, /^(consignee|importer|customer)(?![’'‘`]s\b)\b/i];
// 수출자 라벨. Beneficiary는 은행 정보(수취인)에 자주 쓰여 넣지 않는다
const SELLER_LABELS = [/^(seller|shipper|exporter)(?![’'‘`]s\b)\b/i, /^(수출자|판매자|공급자|매도인)/];
/** 세금·등록번호 줄 (바이어 Tax Code, 수출자 Registration No) */
const TAX_LINE = /^(tax( code| id| no\.?)?|vat( no\.?)?|tva|uen|gst( no\.?)?|siret|siren|business reg(istration)?\.?( no\.?| number)?|reg(istration)?\.?( no\.?| number)|brn|사업자\s*(등록)?\s*번호|등록번호)\s*[:.]?\s*(.+)$/i;
const INCOTERM = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/;
const COUNTRY_LINE = /^(singapore|republic of singapore|france|french republic|(south |republic of )?korea|korea, republic of|r\.?o\.?korea)$/i;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const KV = /(company(?: name)?|recipient|receiver|consignee name|contact(?: person)?|attn|attention|address|addr|phone(?: number| no\.?)?|tel(?:ephone)?|mobile|cell(?:phone)?|e-?mail|zip ?code|postal ?code|post ?code|city|state|province|country(?:\s*\/\s*region)?|tax ?(?:id|code|no\.?)|vat(?: no\.?)?|uen)\s*[:：]\s*/gi;
/**
 * 바이어·수출자 묶음 안의 칸 이름만 적힌 칸 ("Country", "Tel:"). 값이 오른쪽 칸에 있는 표 모양 PI에서 "이름: 값"으로 합쳐 읽는다
 * (#39 4차 리뷰: "Country | France"면 France가 빠지고 "Country"가 주소에 들어감, 라벨 | 값 두 칸 표면 주소가 통째로 빠짐)
 */
const PARTY_LABEL = /^(company(?: name)?|recipient|receiver|consignee name|contact(?: person)?|attn|attention|address|addr|phone(?: number| no\.?)?|tel(?:ephone)?|mobile|cell(?:phone)?|e-?mail|zip ?code|postal ?code|post ?code|city|state|province|country(?:\s*\/\s*region)?|tax ?(?:id|code|no\.?)|vat(?: no\.?)?|uen)\s*[:：]?$/i;
const label_text = (t: string) => t.replace(/\s*[:：]\s*$/, "");

/** 줄 칸·표 머리글·문서(Currency 칸)의 통화 근거를 합친다. 근거가 서로 다르거나 "$"뿐이면 정하지 않는다 */
export function resolve_currency(sources: CurrencyHit[]): { code: string | null; note: string; conflict: boolean } {
  const codes = [...new Set(sources.map((x) => x.code).filter((x): x is string => !!x))];
  // "$"·"¥" 기호만 있는 근거도 코드와 맞는지 본다 (#20 후속 리뷰: 머리글 USD + 칸 ¥120이 USD 240으로 들어감)
  const signs = [...new Set(sources.map(currency_mark).filter((m): m is string => m === "$" || m === "¥"))];
  if (codes.length === 1) {
    const bad = signs.filter((m) => !mark_fits(m, codes[0]));
    if (bad.length) return { code: null, note: `PI 통화 표시 불일치 (${codes[0]} · ${bad.join("·")}), 단가 보류 — PI 원본 확인`, conflict: true };
    return { code: codes[0], note: "", conflict: false };
  }
  if (codes.length > 1) return { code: null, note: `PI 통화 표시 불일치 (${codes.join("·")}), 단가 보류 — PI 원본 확인`, conflict: true };
  if (signs.length > 1) return { code: null, note: `PI 통화 표시 불일치 (${signs.join("·")}), 단가 보류 — PI 원본 확인`, conflict: true };
  if (sources.some((x) => x.dollar_only)) return { code: null, note: "PI 통화 불명확 (\"$\" 표기만 있음)", conflict: false };
  if (sources.some((x) => x.yen_only)) return { code: null, note: "PI 통화 불명확 (\"¥\" 표기만 있음, 엔·위안 구분 불가)", conflict: false };
  return { code: null, note: "PI 통화 확인 불가", conflict: false };
}

/**
 * PI 숫자 읽기 (PR #11 3차 리뷰: 프랑스식 "0,125"가 125로 읽힘).
 * 쉼표·점이 한 번만 있고 뒤가 세 자리(1,250 / 1.250)면 천 단위인지 소수점인지 표기만으로 알 수 없다.
 * 그런 숫자는 같은 표의 다른 숫자로 정한 표기(style)를 따르고, 그래도 모르면 null(읽지 않음)을 돌려준다.
 */
export type NumStyle = "dot" | "comma" | null;   // 소수점 기호
const num_clean = (t: string) => String(t || "").replace(/[^0-9.,-]/g, "");

/** 표 안 숫자들에서 소수점 기호를 정한다. 근거가 엇갈리면 null */
export function detect_number_style(texts: string[]): NumStyle {
  let dot = 0, comma = 0;
  for (const raw of texts) {
    const x = num_clean(raw);
    const ld = x.lastIndexOf("."), lc = x.lastIndexOf(",");
    if (ld >= 0 && lc >= 0) { if (ld > lc) dot++; else comma++; continue; }
    const sep = ld >= 0 ? "." : lc >= 0 ? "," : "";
    if (!sep) continue;
    const parts = x.split(sep);
    if (parts.length > 2) { if (sep === ".") comma++; else dot++; continue; }   // 1.234.567 → 점은 천 단위
    if (parts[1].length !== 3 || /^-?0?$/.test(parts[0])) { if (sep === ".") dot++; else comma++; }
  }
  return dot && !comma ? "dot" : comma && !dot ? "comma" : null;
}

export function parse_num(t: string, style: NumStyle = null): number | null {
  let x = num_clean(t);
  if (!/\d/.test(x)) return null;
  const ld = x.lastIndexOf("."), lc = x.lastIndexOf(",");
  if (ld >= 0 && lc >= 0) {
    x = lc > ld ? x.replace(/\./g, "").replace(",", ".") : x.replace(/,/g, "");   // 마지막에 나온 기호가 소수점
  } else if (ld >= 0 || lc >= 0) {
    const sep = ld >= 0 ? "." : ",";
    const parts = x.split(sep);
    let decimal: boolean;
    if (parts.length > 2) decimal = false;                                       // 1.234.567
    else if (parts[1].length !== 3 || /^-?0?$/.test(parts[0])) decimal = true;  // 12,5 · 0,125 · 1.25
    else if (style) decimal = (style === "dot") === (sep === ".");                // 1,250 / 1.250 → 표의 표기를 따름
    else return null;                                                             // 모호하면 읽지 않음
    x = decimal ? x.replace(sep, ".") : x.split(sep).join("");
  }
  const n = parseFloat(x);
  return Number.isNaN(n) ? null : n;
}

/** PI 수량 읽기. 수량은 개·박스 수(정수)라 1.000·1,500처럼 기호 뒤 세 자리는 천 단위로 본다 */
export function parse_qty(t: string, style: NumStyle = null): number | null {
  const x = num_clean(t);
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(x) && !/^-?0[.,]/.test(x)) return Number(x.replace(/[.,]/g, ""));
  return parse_num(x, style);
}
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

/**
 * 품목 표의 단가 칸 머리글 (12/07 요청: 가능한 머리글 모두). 앞 묶음(단가가 분명한 이름)을 먼저 찾고, 없으면 뒤 묶음(Price·Rate·Cost·가격 등)
 * 영어: Unit Price · Unit Cost · Unit Rate · Unit Value · U/P · U. Price · Price per unit/CTN · Price · Rate · Cost (FOB Price 등 포함)
 * 한국어: 단가 · 개당 가격 · 가격 · 판매가 · 공급가 / 프랑스어: Prix unitaire · P.U. · PU HT · Prix
 */
const UNIT_PRICE_HEAD = [
  /unit\s*(price|pr\b|pr\.|cost|rate|value)|\bu\s*[\/.]\s*p(rice|r)?\b|\bu\.?\s*price|price\s*(per|\/)|단가|개당\s*가격|prix\s*unit|\bp\.\s*u\b|^\s*pu\b/,
  /price|\bprix\b|\brate\b|\bcost\b|가격|판매가|공급가|\bpu\b/,
];
/** 단가가 아닌 머리글: 줄 금액(Total Price·Extended Price·Line Value·공급가액·Montant), 할인·환율·세율 */
const NOT_UNIT_PRICE = /total|amount|\bsum\b|subtotal|extended|\bext\.?\s|line\s*(price|value|total)|금액|합계|가액|총|montant|discount|할인|exchange|환율|(tax|vat|tva)\s*(rate|%)/;
/** 줄 금액 머리글 (Amount · Total · Total Price · Extended Price · Line Value · Value · 금액 · 합계 · 공급가액 · Montant · Prix total · Valeur) */
const AMOUNT_HEAD = /amount|total|\bsum\b|extended|\bext\.?\s*(price|amt)|line\s*(price|value)|value|valeur|montant|금액|합계|가액/;
function price_column(l: string[], skip: number[]) {
  for (const re of UNIT_PRICE_HEAD) {
    const i = l.findIndex((t, j) => !skip.includes(j) && re.test(t) && !NOT_UNIT_PRICE.test(t));
    if (i >= 0) return i;
  }
  return -1;
}

export function parse_pi(g: PiGrid, country: CountryCode): PiResult {
  const at = (r: number, c: number) => String((g[r] ?? [])[c] ?? "").trim();
  const R = g.length, W = Math.max(0, ...g.map((l) => l.length));
  // 라벨 오른쪽(없으면 아래) 칸의 값. 그 칸이 다른 라벨이면 값이 빈 것으로 본다 (#36 2차 리뷰: 빈 적재항 아래 "Port of Discharge"를 항구명으로 읽던 문제)
  // 오른쪽 칸이 다른 라벨이면 제목이 한 행에 나란히 있는 표("Payment Terms | Port of Loading" 아래에 값)로 보고 바로 아래 칸을 읽는다 (#36 4차 리뷰)
  const value_of = (r: number, c: number) => {
    const t = at(r, c), i = t.search(/[:：]/);
    if (i >= 0 && t.slice(i + 1).trim()) return t.slice(i + 1).trim();
    // 오른쪽·아래 칸이 다른 항목(칸 이름, 또는 "칸 이름: 값")이면 이 칸의 값으로 쓰지 않는다 → 둘 다 그렇면 빈 값(미확인) (#36 5차 리뷰)
    for (let k = c + 1; k < W; k++) if (at(r, k)) { if (!is_other_field(at(r, k))) return at(r, k); break; }
    return is_other_field(at(r + 1, c)) ? "" : at(r + 1, c);
  };
  const find = (re: RegExp): [number, number] | null => {
    for (let r = 0; r < R; r++) for (let c = 0; c < W; c++) { const t = at(r, c); if (t && re.test(t)) return [r, c]; }
    return null;
  };
  const x: PiResult = { doc: "", buyer: {}, items: [], addr_raw: "", currency: null, total: null };
  let p: [number, number] | null;
  if ((p = find(/^(p\.?\s?i\.?|proforma invoice|invoice)\s*(no\.?|number|#)/i))) x.doc = value_of(...p);
  // 인도조건은 인코텀즈 코드만 읽는다 ("FOB Busan" → "FOB", 12/07). 장소는 CI/PL에서 Port of Loading 등으로 붙인다 (calc.ts terms_text)
  let terms_raw = "";
  if ((p = find(/^(incoterms?|terms? of (delivery|trade|price)|price terms?|delivery terms?|trade terms?)\b/i))) { terms_raw = value_of(...p); x.incoterms = incoterm_code(terms_raw); }
  if (!x.incoterms) outer: for (const l of g) for (const t of l) { const m = String(t).match(INCOTERM); if (m) { x.incoterms = m[1]; break outer; } }
  if ((p = find(/^(payment( terms?)?|terms? of payment)\b/i))) x.payment = value_of(...p);
  let doc_currency: CurrencyHit = { code: null, dollar_only: false };
  if ((p = find(/^(currency|curr\.?|통화)\b/i))) doc_currency = detect_currency(value_of(...p));
  x.currency = doc_currency.code;
  if ((p = find(/^(port of (discharge|destination|unloading)|discharge port|destination port)\b/i))) x.pod = place_name(value_of(...p));
  if ((p = find(/^(final destination|place of delivery|destination)\b/i))) x.dest = place_name(value_of(...p));
  // 적재항 (#36 리뷰: 읽지 않아 FOB INCHEON PI도 서류에 FOB BUSAN으로 나가던 문제). 칸이 없으면 E·F조건 인도조건의 장소("FOB Incheon")로
  if ((p = find(/^(port of (loading|shipment|departure|export)|loading port|place of (loading|shipment)|pol)\b/i))) x.pol = pol_value(value_of(...p));
  x.manufacturer = maker_of(at, R, W) || undefined;
  // 칸이 없으면 인도조건의 지정 장소로 채운다 (#36 2차 리뷰: "CIF MARSEILLE-FOS"·"DAP LYON"만 적힌 PI가 CIF LE HAVRE·DAP PARIS로 나가던 문제)
  // E·F조건 → 적재항, CFR·CIF → 양하항, CPT·CIP·D조건 → 최종 도착지. 칸에 적힌 값이 있으면 그 값이 우선
  const named = x.incoterms ? terms_place_of(terms_raw, x.incoterms) : "";
  if (named) {
    if (["EXW", "FCA", "FAS", "FOB"].includes(x.incoterms!)) x.pol ||= pol_value(named);
    else if (["CFR", "CIF"].includes(x.incoterms!)) x.pod ||= named;
    else x.dest ||= named;
  }

  // 바이어·수출자 묶음: 라벨 칸 아래(또는 오른쪽) 줄들을 빈 칸·다른 구역 라벨까지 읽는다
  // keep_country: 국가만 적힌 줄을 주소 끝에 남긴다 (수출자 "…, Republic of Korea", 바이어 "…, France").
  // 바이어도 남긴다 (#39 리뷰: 빼면 주소 국가 검사가 국가를 못 찾아 싱가포르 수출에 프랑스 주소 + ", SINGAPORE"가 막히지 않고 나감). 국가가 있으면 서류에서 다시 붙이지 않는다
  const read_party = ([r0, c0]: [number, number], keep_country: boolean) => {
    const t0 = at(r0, c0), i0 = t0.search(/[:：]/), lines: string[] = [];
    if (i0 >= 0 && t0.slice(i0 + 1).trim()) lines.push(t0.slice(i0 + 1).trim());
    let col = c0, r = r0 + 1;
    // "Buyer | 회사명"처럼 오른쪽 칸에 값이 있으면 그 열을 읽는다. 오른쪽 칸이 다른 구역 제목(Seller 등)이면 아래로 읽는다 (#36 리뷰)
    if (!lines.length && at(r0, c0 + 1) && !SECTION.test(at(r0, c0 + 1))) { col = c0 + 1; r = r0; }
    for (; r < R && lines.length < 12; r++) {
      const t = at(r, col);
      // 같은 열 위쪽에서 이어진 세로 병합 칸의 아래 줄은 빈 칸으로 읽힌다 → 끝으로 보지 않고 건너뛴다 (12/07: 주소가 C7~C10 병합이면 그 아래 Attn·Tel·Email·VAT를 못 읽던 문제)
      // 가로 병합(다른 열에서 시작한 Seller 제목 등)은 건너뛰지 않고 바이어 묶음의 끝으로 본다 (#36 리뷰: 판매자 연락처·세금번호가 바이어로 들어가던 문제)
      // "Buyer | 회사명" 처럼 오른쪽 열을 읽을 때, 왼쪽 칸에 다른 라벨(Currency·Seller 등)이 나오면 그 줄부터는 바이어 정보가 아니다.
      // 병합 칸 건너뛰기보다 먼저 본다 (#36 2차 리뷰: 주소 B2:B3 병합 + A3 Seller면 아래 판매자 이메일·세금번호를 읽던 문제)
      // 단, 왼쪽 칸이 바이어 칸 이름(Address·Country·Tel 등)이면 "라벨 | 값" 표로 보고 "이름: 값"으로 읽는다 (#39 4차 리뷰)
      if (r > r0 && col !== c0 && at(r, c0)) {
        if (!PARTY_LABEL.test(at(r, c0))) break;
        if (t) lines.push(`${label_text(at(r, c0))}: ${t.replace(/\n+/g, ", ")}`);
        continue;
      }
      // 같은 열에 칸 이름만 있고 값이 오른쪽 칸이면 합친다 ("Country | France" → "Country: France", #39 4차 리뷰)
      if (t && PARTY_LABEL.test(t) && at(r, col + 1)) { lines.push(`${label_text(t)}: ${at(r, col + 1).replace(/\n+/g, ", ")}`); continue; }
      const master = g.merged?.get(`${r},${col}`);
      if (!t && master && master[1] === col && master[0] < r) continue;
      if (!t || (r > r0 && SECTION.test(t))) break;
      t.split("\n").forEach((s) => s.trim() && lines.push(s.trim()));
    }
    const b: Partial<Buyer> = {}, rest: string[] = [], kv: Record<string, string> = {}, plain: string[] = [];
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
    // "Country: France"처럼 이름을 붙여 따로 적은 국가도 국가 줄로 본다 (#39 3차 리뷰: 주소에서 빠져 국가 검사를 못 함)
    // 국가 코드만 적혀 있으면("Country: FR") 영문 국가 이름으로 바꾼다 (주소 국가 검사가 이름으로 찾음)
    let country_line = kv.country ?? "";
    if (/^[a-z]{2}$/i.test(country_line) && country_info(country_line.toLowerCase())) country_line = country_info(country_line.toLowerCase())!.en;
    plain.forEach((l) => {
      const em = l.match(EMAIL);
      if (em && !b.email) b.email = em[0];
      if (/^(e-?mail)\b/i.test(l) || (em && l.trim() === em[0])) return;
      let m: RegExpMatchArray | null;
      if ((m = l.match(/^(attn|attention|contact( person)?)\s*[:.]?\s*(.+)$/i))) { b.contact = m[3].trim(); return; }
      if ((m = l.match(/^(tel|phone|mobile|t)\s*[:.]\s*(.+)$/i)) || /^\+?[\d\s()-]{8,}$/.test(l)) { b.phone = b.phone || (m ? m[2] : l); return; }
      if ((m = l.match(TAX_LINE))) { b.tax_code = m[m.length - 1].trim(); return; }
      if (COUNTRY_LINE.test(l)) { country_line ||= l; return; }
      rest.push(l);
    });
    if (kv.company) b.company = kv.company; else if (rest.length) b.company = rest.shift();
    if (kv.contact) b.contact = kv.contact;
    if (kv.phone) b.phone = kv.phone;
    if (kv.tax) b.tax_code = kv.tax;
    if (kv.email) b.email = (kv.email.match(EMAIL) ?? [kv.email])[0];
    // 주소는 나누지 않고 한 줄로만 가져온다 (12/07). 회사명·담당자·전화·이메일·세금번호 줄은 이미 빠진 상태. PI 읽기에서는 AI로 보내지 않는다
    const parts = [kv.address, ...rest, kv.city, kv.state, kv.postal].filter(Boolean);
    // 국가 줄을 주소 끝에 붙인다. 국가만 있고 주소가 없으면 주소로 쓰지 않는다
    // 이미 주소 끝에 적혀 있을 때만 붙이지 않는다. 주소 중간의 도로 이름("12 Rue de France")은 국가로 보지 않는다 (#39 4차 리뷰)
    const ends_with_country = parts.join(", ").toLowerCase().replace(/[\s.,]+$/, "").endsWith(country_line.toLowerCase());
    if (keep_country && parts.length && country_line && !ends_with_country) parts.push(country_line);
    return { b, addr: parts.join(", ") };
  };

  let bp: [number, number] | null = null;
  for (const re of BUYER_LABELS) if ((bp = find(re))) break;
  if (bp) {
    const { b, addr } = read_party(bp, true);
    x.buyer = b;
    // 바이어 주소는 나누지 않고 한 줄로만 가져와 바이어 "Address"(한 줄) 칸에 넣는다 (12/07). 나누기는 선택 ([주소 분리]).
    x.addr_raw = addr;
    if (b.phone) {
      const raw = String(b.phone).trim();
      let d = raw.replace(/\D/g, "");
      const cd = address_format(country).calling_code.replace("+", "");
      if (raw.startsWith("+") && !d.startsWith(cd)) b.phone = raw;   // 다른 나라 번호는 국가번호째 그대로
      // 00으로 시작하는 다른 나라 국제전화(0044 …)도 그대로 "+44 …" (#39 3차 리뷰: 국내 번호로 보고 0을 떼던 문제)
      else if (d.startsWith("00") && !d.startsWith("00" + cd)) b.phone = raw.replace(/^00[\s.-]*/, "+");
      else {
        if (d.startsWith("00" + cd)) d = d.slice(2 + cd.length); else if (d.startsWith(cd) && d.length > 9) d = d.slice(cd.length);
        if (country !== "sg") d = d.replace(/^0/, "");   // 프랑스·그 밖의 나라: 국내 번호 앞 0은 국가번호와 함께 쓰지 않는다
        b.phone = d;
      }
    }
  }

  // 수출자(Seller·Shipper·Exporter) 묶음 (12/07 요청: 수출자 정보도 PI에서 채움). 바이어와 같은 방식으로 읽고, 전화는 적힌 그대로 쓴다
  let sp: [number, number] | null = null;
  for (const re of SELLER_LABELS) if ((sp = find(re))) break;
  if (sp) {
    const { b, addr } = read_party(sp, true);
    const sh: Partial<Shipper> = {};
    if (b.company) sh.name = b.company;
    if (b.tax_code) sh.reg = b.tax_code;
    if (addr) sh.addr = addr;
    if (b.contact) sh.attn = b.contact;
    if (b.phone) sh.tel = String(b.phone).trim();
    if (b.email) sh.email = b.email;
    x.shipper = sh;
  }

  // 품목 표 (머리글: 영어·한국어·프랑스어, 12/07 요청으로 단가 머리글을 넓힘)
  // 품명 칸: 번호·코드 칸(Product No.·Article Code·Réf·품목번호)은 빼고, 분명한 이름을 먼저 찾는다
  // 주문표 아래에 붙는 다른 표·구역의 제목 줄 (포장명세·송장·선적 표시·비고·은행 등). 그 줄의 첫 글 칸이 제목으로 시작하고 수량이 없으면 표가 끝난 것으로 본다.
  // 제목 뒤 번호·괄호·날짜("Packing List No. PL-001"·"PACKING LIST (포장명세)"·옆 칸 "Date: …")가 있어도 같다 (#48 11ad282 이후 점검)
  const OTHER_TABLE_TITLE = /^(packing\s*(list|details?|specifications?)|p\s*\/\s*l|weight\s*(list|details?|note)|shipping\s*marks?|(commercial|proforma|pro\s*-?\s*forma)?\s*invoice|certificate\s*of\s*origin|remarks?|notes?|bank\s*(details?|information|info)?|beneficiary|terms\s*(and|&)\s*conditions|포장\s*명세(서)?|포장\s*내역|패킹\s*리스트|상업\s*송장|원산지\s*증명(서)?|비\s*고|특기\s*사항|은행\s*(정보)?|liste\s*de\s*colisage|colisage|remarques?|observations?|banque|coordonn[ée]es\s*bancaires)(?=$|[\s(（:：#.,/\-]|\d)/i;
  const first_text = (row: unknown[] | undefined) => (row ?? []).map((c) => String(c ?? "").trim()).find(Boolean) ?? "";
  const is_other_table_title = (row: unknown[] | undefined) => OTHER_TABLE_TITLE.test(first_text(row).normalize("NFKC"));
  // 합계 줄 (Total·Sub-total·Grand Total·Sous-total·Total général·합계·총계·소계·Montant total). 품목으로 읽지 않고 표를 끝낸다 (Grand Total·총계가 품목으로 들어가던 문제)
  const TOTAL_WORD = /^((grand|sub|sous)[\s-]*)?total\b|^montant\s+total|^총\s*(계|합계|액|금액)|^합\s*계|^소\s*계/i;
  const is_total_row = (d: string, row: unknown[] | undefined) => TOTAL_WORD.test(d.normalize("NFKC")) || TOTAL_WORD.test(first_text(row).normalize("NFKC"));
  // 중량·부피·포장 수 요약 줄 (Net Weight·G.W.·CBM·Total Cartons·순중량·Poids net). 품목이 아니라 표 아래 요약이라 여기서 끝낸다. "Boxes of …" 같은 품명은 끊지 않게 포장 수는 Total이 붙을 때만
  const SUMMARY_ROW = /^(total\s*)?((net|gross)\s*(weight|wt\.?)|(cbm|measurement)\b)|^total\s*(cartons?|ctns?|packages?|boxes|pkgs?)\b|^[ng]\.\s*w\.?(?=$|[\s(:：])|^(순|총)\s*중량|^poids\s*(net|brut)/i;
  const NOT_NAME = /code|\bno\.?$|n°|#|\bref|r[ée]f[ée]rence|번호|코드/;
  const head_cols = (row: unknown[] | undefined) => {
    const l = (row ?? []).map((t) => String(t || "").toLowerCase());
    let di = l.findIndex((t) => /descr|product|goods|commodity|품명|품목명|상품명|제품명|d[ée]signation|libell[ée]/.test(t) && !NOT_NAME.test(t));
    if (di < 0) di = l.findIndex((t) => /article|품목/.test(t) && !NOT_NAME.test(t));
    if (di < 0) di = l.findIndex((t) => /item/.test(t) && !/no\.?$|code|#/.test(t) && t.trim() !== "item");
    if (di < 0) di = l.findIndex((t) => t.trim() === "item");
    const qi = l.findIndex((t) => /q'?ty|quantit|수량|qt[ée]/.test(t));
    return { l, di, qi };
  };
  /** 다른 표의 열 머리글 줄(품명·수량 머리글이 다시 나옴) */
  const is_head_row = (row: unknown[] | undefined) => { const h = head_cols(row); return h.di >= 0 && h.qi >= 0; };
  for (let r = 0; r < R; r++) {
    const { l, di, qi } = head_cols(g[r]);
    if (di < 0 || qi < 0) continue;
    const head_sig = l.map((t) => t.replace(/\s+/g, " ").trim()).join("|").replace(/\|+$/, "");
    /** 처음 머리글과 같은 열 제목 줄 (같은 표가 이어짐). 다른 열(Cartons 등)이면 다른 표 */
    const same_head = (row: unknown[] | undefined) => (row ?? []).map((t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim()).join("|").replace(/\|+$/, "") === head_sig;
    const ui = l.findIndex((t) => /^(units?|uom|u\/m|단위|unit[ée])$/.test(t.trim()));
    const pr = price_column(l, [di, qi, ui]);
    // 금액 칸 (박스 수·중량 합계 칸은 제외)
    const am = l.findIndex((t, i) => i !== pr && i !== qi && AMOUNT_HEAD.test(t) && !/ctn|carton|box|q'?ty|quantit|weight|kg|cbm|pcs|수량|중량/.test(t));
    const BOX_WORD = /(ctn|ctns|carton|cartons|box|boxes|case|cases|박스|상자|카톤|케이스)/i;
    // 단가 기준 근거: "Price/CTN"·"per carton" → 박스당, "Price/EA"·"per pc"·"개당" → 개당. 없으면 null
    const price_basis: PiItem["price_basis"] = pr < 0 ? null
      : /(\/|per|당)\s*(ctn|ctns|carton|box|case|박스|상자|카톤)|(박스|상자|카톤)당/i.test(l[pr]) ? "box"
      : /(\/|per|당)\s*(ea|pc|pcs|piece|unit|pack|pk|개)\b|개당/i.test(l[pr]) ? "unit" : null;
    // 단위 칸이 없으면 수량 머리글("Quantity (CTN)")에서 단위를 찾는다
    const qty_head_unit = BOX_WORD.test(l[qi]) ? "CTN" : (l[qi].match(/\b(pcs|ea|pk|pack|bag)\b|개/i)?.[0] ?? "");
    // 표 머리글의 통화 근거 (단가·금액 칸 "(KRW)" 등)
    const head = g[r] ?? [];
    const head_currencies = [pr, am].filter((i) => i >= 0).map((i) => detect_currency(head[i]));
    // 같은 표의 숫자들로 소수점 기호를 정한다 (단가·금액·수량 칸)
    const body_rows: string[][] = [];
    for (let k = r + 1; k < R; k++) {
      const d = at(k, di);
      if (is_total_row(d, g[k])) break;
      if (parse_qty(at(k, qi)) == null && is_other_table_title(g[k])) break;
      if (body_rows.length && SUMMARY_ROW.test(d.normalize("NFKC"))) break;
      if (is_head_row(g[k])) { if (same_head(g[k])) continue; break; }
      body_rows.push(g[k] ?? []);
    }
    const style = detect_number_style(body_rows.flatMap((row) => [pr, am].filter((i) => i >= 0).map((i) => String(row[i] ?? ""))));
    let blank_run = 0;   // 연달아 나온 완전히 빈 줄 수
    for (let k = r + 1; k < R; k++) {
      const d = at(k, di);
      if (is_total_row(d, g[k])) {
        // Total 줄의 금액 (금액 칸 → 없으면 품명·수량 칸을 뺀 줄의 마지막 숫자). 수량 합계를 금액 합계로 읽지 않는다
        const cells = (g[k] ?? []).map((c) => String(c ?? ""));
        const text = (am >= 0 && cells[am]?.trim()) || [...cells.entries()].reverse().find(([i, c]) => i !== qi && i !== di && /\d/.test(c) && !TOTAL_WORD.test(c.trim()))?.[1] || "";
        if (text) x.total = { amount: parse_num(text, style), text: text.trim(), currency: resolve_currency([detect_currency(text), ...head_currencies, doc_currency]).code };
        break;
      }
      // 계산값 없는 수식("=B2*600")은 숫자로 읽지 않는다 (수식 글자에서 숫자만 뽑으면 2600 같은 틀린 값이 됨)
      const is_formula_text = (s: string) => s.trim().startsWith("=");
      const q = is_formula_text(at(k, qi)) ? null : parse_qty(at(k, qi), style);
      // 품목 사이의 완전히 빈 줄(띄어 쓴 줄)은 건너뛴다 (2026-12-10 CI/PL 실행 점검: 빈 줄 1개 뒤 품목이 말없이 빠짐).
      // 품명·수량 없이 다른 글이 있는 줄(은행·비고 등 다음 구역)이나 빈 줄 3개가 이어지면 표가 끝난 것으로 본다
      // "Packing List"·"포장명세" 같은 다른 표 제목을 만나면 앞 빈 줄·뒤 머리글 모양과 관계없이 주문 집계를 끝낸다
      // (#48 11ad282 재확인 1: 바로 아래 같은 열 제목의 Packing List 수량이 더해져 10개가 20개)
      if (q == null && is_other_table_title(g[k])) break;
      if (!d && q == null) {
        if ((g[k] ?? []).every((c) => !String(c ?? "").trim())) { if (x.items.length && ++blank_run >= 3) break; continue; }
        if (x.items.length) break;
        continue;
      }
      // 아래에 이어지는 다른 표(포장명세 Packing List 등)는 품목으로 더하지 않는다 (#48 415ee43 검토 ①: 10개가 20개로 합산).
      // 열 머리글이 다시 나오거나, 빈 줄 뒤에 수량 없는 제목 줄이 나오면 표가 끝난 것으로 본다. 같은 표의 빈 줄 뒤 품목은 계속 읽는다
      // 같은 주문표의 열 제목이 되풀이된 줄(페이지 나눔 등)은 건너뛰고 다음 품목·합계를 계속 읽는다 (#48 75a6202 재검토 1)
      // 단, 되풀이된 머리글 바로 다음 품목이 이 표의 첫 품목과 품명·수량까지 같으면 같은 품목을 다시 적은 다른 표(제목 없는 포장명세 등)로 보고 끝낸다
      if (is_head_row(g[k])) {
        if (!same_head(g[k])) break;
        const next = g.findIndex((_, j) => j > k && !!at(j, di) && parse_qty(at(j, qi), style) != null);
        const first = x.items[0];
        if (first && next > 0 && at(next, di) === first.name && parse_qty(at(next, qi), style) === first.qty) break;
        blank_run = 0; continue;
      }
      if (x.items.length && blank_run > 0 && d && q == null) break;
      if (x.items.length && SUMMARY_ROW.test(d.normalize("NFKC"))) break;
      blank_run = 0;
      if (!d || q == null) continue;
      // 단위: 단위 칸 → 수량 칸의 글자("30 CTN", "30박스", "30개") → 수량 머리글. 한글 단위도 읽는다
      const unit = (ui >= 0 ? at(k, ui) : (at(k, qi).match(/[a-z가-힣]+/i) ?? [""])[0] || qty_head_unit) || "EA";
      const price_text = pr >= 0 ? at(k, pr) : "";
      const amount_text = am >= 0 ? at(k, am) : "";
      const cur = resolve_currency([detect_currency(price_text), detect_currency(amount_text), ...head_currencies, doc_currency]);
      x.items.push({
        name: d, qty: q, unit: unit.toUpperCase(), price: pr >= 0 && price_text ? (is_formula_text(price_text) ? null : parse_num(price_text, style)) : 0, price_text,
        currency: cur.code, currency_note: cur.note, currency_conflict: cur.conflict, price_basis,
        amount: am >= 0 && amount_text && !is_formula_text(amount_text) ? parse_num(amount_text, style) : null, amount_text,
        free: is_free_price(price_text, style),
      });
    }
    break;
  }
  return x;
}

// ---------- PI 품명 → 우리 제품 (제품 관리에서 고른 제품 중에서만) ----------
// 악센트만 떼고 한글은 그대로 둔다. (NFD만 하면 한글 음절이 자모로 풀려 지워지고 "12입" 같은 숫자만 남아 엉뚱한 제품과 맞음)
const norm = (t: string | null | undefined) =>
  String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").replace(/[^a-z0-9가-힣]/g, "");
/** PI 품명과 가장 잘 맞는 제품. 영문·한글 품명이 들어 있어야 하고(2점 이상), 같은 점수 제품이 둘 이상이면 고르지 않는다 */
/**
 * PI 확인 창에서 칸을 기본으로 체크할지. 값이 새로 있고 지금 값과 다를 때 체크한다.
 * 수출자(shipper.*) 칸은 PI Seller가 다른 회사일 수 있어 더 조심한다 (#39 리뷰):
 * - 이미 값이 있는 칸은 끈다 (PI에서 잘못 읽은 값이 HYEYUM 등을 덮어쓰지 않게)
 * - 지금 Company가 있는데 PI 회사명이 없거나 다른 회사면 빈 칸(주소·전화 등)도 끈다
 *   ("SHIPPER: HYEYUM + 다른 회사 주소"가 서류에 찍히지 않게). 같은 회사(HYEYUM ↔ HYEYUM CO., LTD.)면 빈 칸은 채운다.
 *   같은 회사는 Co.·Ltd.·주식회사 등을 뺀 이름이 똑같을 때만 (#39 3차 리뷰: HYEYUM ↔ HYEYUM TRADING처럼 비슷한 다른 회사는 아님)
 * 담당자가 확인 창에서 직접 체크하면 반영된다
 */
const company_key = (v: unknown) => String(v ?? "").toLowerCase().replace(/\b(co|ltd|inc|corp|corporation|company|llc|limited)\b|주식회사|\(주\)|㈜/g, "").replace(/[^a-z0-9가-힣]/g, "");
/**
 * PI 값이 지금 값과 같은지. 전화번호는 띄어쓰기·하이픈·국가번호 표기만 다른 같은 번호면 같다고 본다
 * (2026-12-10 CI/PL 실행 점검: 지금 "1 23 45 67 89"와 PI "+33 1 23 45 67 89"가 다른 값으로 보이고 숫자만 남긴 값으로 덮어쓰기가 기본 체크됨)
 */
/** country: 이 서류의 수출국. 주면 한쪽만 국가번호가 있는 전화를 그 나라 번호인지까지 본다 */
export function pi_same_value(path: string, old_value: unknown, new_value: unknown, country?: CountryCode): boolean {
  const a = String(old_value ?? ""), b = String(new_value ?? "");
  if (a === b) return true;
  if (!/(^|\.)(phone|tel)$/.test(path)) return false;
  // "+33 (0)1 …"의 (0)은 국제 표기에서 쓰지 않는 국내 0
  const digits = (t: string) => t.replace(/\(\s*0\s*\)/g, "").replace(/\D/g, "");
  const intl = (t: string) => /^\s*(\+|00)/.test(t);
  const da = intl(a) ? digits(a).replace(/^00/, "") : digits(a), db = intl(b) ? digits(b).replace(/^00/, "") : digits(b);
  if (!da || !db) return false;
  // 둘 다 국가번호(+ 또는 00)로 시작하면 전체 번호가 같아야 같다 (#48 415ee43 검토: +1 917 555 0100 ↔ +91 91755 50100)
  if (intl(a) && intl(b)) return da === db;
  // 한쪽만 국제 표기면 국가번호가 이 칸의 나라(바이어 = 수출국, 수출자 = 한국)와 같고 나머지가 국내 번호(앞 0 뺌)와 같을 때만 같다
  // (#48 75a6202 재검토 5: 스위스 +41 22 555 01 20 ↔ 프랑스 PI 2 25 55 01 20이 뒷자리만 맞아 '동일')
  if (country !== undefined && intl(a) !== intl(b)) {
    const code = path.startsWith("shipper.") ? "82" : address_format(country).calling_code.replace("+", "");
    const [i, n] = intl(a) ? [da, db] : [db, da];
    return i.startsWith(code) && i.slice(code.length).replace(/^0/, "") === n.replace(/^0/, "");
  }
  const [long, short] = da.length >= db.length ? [da, db] : [db, da];
  if (long === short) return true;
  // 국가번호가 붙은 쪽은 국내 번호 앞의 0이 빠진다 (+82-2-… ↔ 02-…, +33 1 … ↔ 01 …)
  return [short, short.replace(/^0/, "")].some((s) => s.length >= 6 && long.endsWith(s) && long.length - s.length <= 3);
}

export function pi_row_default_on(path: string, old_value: unknown, new_value: unknown, old_company: unknown, new_company: unknown, country?: CountryCode): boolean {
  if (!new_value || pi_same_value(path, old_value, new_value, country)) return false;
  if (!path.startsWith("shipper.")) return true;
  if (String(old_value ?? "").trim()) return false;
  const oc = company_key(old_company), nc = company_key(new_company);
  return !oc || (!!nc && oc === nc);
}

/**
 * PI 단가 통화가 CI 통화와 다를 때 CI 통화를 바꿀지 (12/07, 기본 켬). 반영하려고 고른 품목(제품과 맞춘 줄) 중 단가가 적힌 줄만 본다.
 * 품목을 고르지 않고 결제조건 등만 반영하면 통화를 바꾸지 않는다 (#39 3차 리뷰: EUR PI에서 결제조건만 골라도 USD 단가가 지워짐)
 */
type CurrencyRow = { on: boolean; code: string; price_text: string; currency: string | null; currency_conflict?: boolean };
export function pi_currency_switch(rows: CurrencyRow[], chosen_currency: string | null, now_currency: string, switch_on: boolean): string | null {
  const sel = rows.filter((r) => r.on && r.code && r.price_text.trim() && !is_tbd_price(r.price_text));
  if (!switch_on || !sel.length || sel.some((r) => r.currency_conflict)) return null;
  const curs = [...new Set(sel.map((r) => r.currency ?? chosen_currency))];
  return curs.length === 1 && curs[0] && curs[0] !== now_currency ? curs[0] : null;
}

export function match_product(name: string, products: SourceProduct[]) {
  const n = norm(name);
  const scored = products.map((p) => {
    let sc = 0;
    const en = norm(p.name_en), ko = norm(p.name_ko);
    if (ko.length >= 2 && n.includes(ko)) sc += 3;
    if (en.length >= 2 && n.includes(en)) sc += 2;
    if (sc && p.net_content && new RegExp(`(^|[^0-9])${p.net_content}(g|ml)`).test(n)) sc += 1;
    return { code: p.code, sc };
  });
  const best = Math.max(0, ...scored.map((x) => x.sc));
  const top = scored.filter((x) => x.sc === best);
  return best >= 2 && top.length === 1 ? top[0].code : "";
}

const BOX_UNIT = /^(ctn|ctns|carton|cartons|box|boxes|bx|cs|case|cases|박스|상자|카톤|케이스)$/i;

/** 단가 칸이 "미정" 표기인지: TBD·TBA·TBC·To be determined/confirmed/advised·미정·추후 협의 등 (#39 7차 리뷰 ①).
 *  이런 줄은 단가가 없는 것으로 본다 — 통화를 바꾸지 않고, 지금 단가·"PI 단가 확인 필요" 표시를 그대로 둔다 */
export function is_tbd_price(text: string): boolean {
  const s = text.trim().toLowerCase().replace(/[.\s]+/g, " ").trim();
  return /^(tbd|tba|tbc|t b d|t b a|t b c|to be (determined|decided|confirmed|advised|agreed|quoted)|미정|단가 ?미정|추후 ?(협의|결정|확정|안내)?|별도 ?협의|협의)$/.test(s);
}

/** 단가 칸이 무상 표기인지: 0(통화 기호 포함) 또는 FOC·Free·N.C.V·No Commercial Value·무상·무료. 빈 칸은 아님 */
export function is_free_price(text: string, style: NumStyle = null): boolean {
  const s = String(text ?? "").trim();
  if (!s) return false;
  if (/f\.?\s*o\.?\s*c\.?|free( of charge)?|n\.?\s*c\.?\s*v\.?|no commercial value|무상|무료/i.test(s)) return true;
  return /\d/.test(s) && parse_num(s, style) === 0;
}
export const pi_is_box = (item: PiItem) => BOX_UNIT.test(item.unit);

/** PI 한 줄의 수량을 개(Ea) 수로. 박스 단위인데 입수를 모르면 null */
export function pi_units(item: PiItem, p: SourceProduct | undefined): number | null {
  if (!pi_is_box(item)) return item.qty;
  return p?.units_per_ctn ? item.qty * p.units_per_ctn : null;
}

/**
 * CI 단가는 개(Ea)당 CI 통화(ci_currency, 기본 USD)다 (PR #11 1~3차 리뷰).
 * - 통화: 근거가 확실하고 CI 통화와 같을 때만 쓴다. 모르면 담당자가 확인 창에서 고른 통화(chosen_currency)를 쓴다.
 * - 단가 기준(박스당·개당): 머리글 근거 → PI 금액 칸으로 확인 → 수량이 개 단위면 개당 → 그래도 모르면 담당자가 고른 기준.
 *   어느 것도 없으면 추측하지 않고 채우지 않는다.
 * - 박스당 단가 ÷ 입수는 반올림하지 않는다 (반올림하면 합계가 바뀜: $10,000 → $9,999.60)
 */
export type PiPrice = { price: number | null; note: string; need_basis: boolean; need_currency: boolean };
export function pi_unit_price(item: PiItem, p: SourceProduct | undefined, chosen_currency: string | null, chosen_basis: "unit" | "box" | null, ci_currency = "USD"): PiPrice {
  const out = (price: number | null, note: string, need_basis = false, need_currency = false): PiPrice => ({ price, note, need_basis, need_currency });
  // 무상 샘플: 0은 통화와 관계없이 0 → F.O.C (기본 단가로 금액이 나가지 않게)
  // 단, 줄 금액이 양수면 무상이 아닐 수 있으므로 단가를 넣지 않고 확인 (#25 리뷰: 단가 ¥0·금액 240이 무상 처리돼 CI 합계 0)
  if (item.free && item.amount != null && item.amount > 0) {
    return out(null, `PI 단가 무상 표기("${item.price_text}")인데 줄 금액 ${item.amount.toLocaleString("en-US")}, 단가 보류 — PI 원본 확인`);
  }
  // 금액 칸이 계산값 없는 수식이면(예: =B2*600) 금액을 확인할 수 없으므로 무상으로 보지 않는다 (#25 리뷰)
  if (item.free && item.amount == null && (item.amount_text ?? "").trim().startsWith("=")) {
    return out(null, `PI 단가 무상 표기("${item.price_text}")인데 줄 금액이 계산값 없는 수식("${item.amount_text}")이라 확인 불가, 단가 보류 — PI 원본을 엑셀에서 열어 저장한 뒤 다시 불러오기`);
  }
  // 금액 칸에 0이 아닌 숫자가 있는데 표기가 모호해 읽지 못했으면(예: "1,200" — 1.2인지 1200인지) 무상으로 보지 않는다 (#25 리뷰)
  if (item.free && item.amount == null && /[1-9]/.test(item.amount_text ?? "")) {
    return out(null, `PI 단가 무상 표기("${item.price_text}")인데 줄 금액 "${item.amount_text}"을 읽지 못함, 단가 보류 — PI 원본 확인`);
  }
  if (item.free) return out(0, "무상 (F.O.C · 단가 0)");
  if (is_tbd_price(item.price_text)) return out(null, `PI 단가 미정("${item.price_text.trim()}"), 지금 단가 유지`);
  if (item.price == null) return out(null, item.price_text.trim().startsWith("=") ? `PI 단가가 계산값 없는 수식("${item.price_text}"), 미반영 — PI 원본을 엑셀에서 열어 저장한 뒤 다시 불러오기` : `PI 단가 "${item.price_text}" 소수점 표기 불명확, 미반영`);
  if (!item.price) return out(null, "PI 단가 칸 비어 있음");
  // 통화 표시가 서로 다르면 담당자가 고른 통화로도 넣지 않는다 (어느 쪽이 맞는지는 PI 원본을 봐야 앎)
  if (item.currency_conflict) return out(null, item.currency_note);
  const currency = item.currency ?? chosen_currency;
  if (currency !== ci_currency) {
    if (currency) return out(null, `PI 단가 통화 ${currency} ≠ CI 통화 ${ci_currency}, 미반영 ("CI 통화를 ${currency}로 바꿔 반영"을 켜거나 ${ci_currency} 단가 직접 입력)`);
    return out(null, `${item.currency_note}, 통화 선택 전 미반영`, false, true);
  }
  const upc = p?.units_per_ctn ?? 0;
  const units = pi_units(item, p);
  const per_box = upc ? item.price / upc : null;   // 단가가 박스당일 때 개당 단가 (반올림 안 함)
  const tol = (v: number) => Math.max(0.01, Math.abs(v) * 0.001);
  // PI 금액은 통화 최소 단위로 반올림돼 있다 (9.5원 × 3개 = 28.5 → 29원). 같은 규칙으로 반올림한 값도 맞는 것으로 본다 (#20 리뷰)
  const fits = (ppu: number | null) => ppu != null && units != null && item.amount != null
    && (Math.abs(units * ppu - item.amount) <= tol(item.amount) || Math.abs(line_amount(units, ppu, ci_currency) - item.amount) < 1e-6);
  let basis = item.price_basis;
  let how = basis ? "머리글" : "";
  if (item.amount != null) {
    if (units == null) return out(null, "박스당 입수 미등록, PI 금액 대조 불가");
    if (basis) {
      if (!fits(basis === "box" ? per_box : item.price)) return out(null, `PI 금액(${item.amount.toLocaleString("en-US")})과 수량 × 단가 불일치, 미반영`);
    } else {
      const unit_ok = fits(item.price), box_ok = fits(per_box);
      if (unit_ok === box_ok) {
        if (!unit_ok) return out(null, `PI 금액(${item.amount.toLocaleString("en-US")})과 수량 × 단가 불일치, 미반영`);
        basis = "unit";   // 입수 1개처럼 두 기준이 같으면 개당
      } else basis = unit_ok ? "unit" : "box";
      how = "PI 금액으로 확인";
    }
  }
  if (!basis && !pi_is_box(item)) { basis = "unit"; how = "수량이 개 단위"; }
  if (!basis && chosen_basis) { basis = chosen_basis; how = "담당자 선택"; }
  if (!basis) return out(null, "단가 기준(박스당/개당) 불명확, 기준 선택 전 미반영", true);
  if (basis === "unit") return out(item.price, `개당 ${currency} ${item.price} (${how})`);
  if (per_box == null) return out(null, "박스당 입수 미등록, 미반영 (제품 관리)");
  return out(per_box, `박스당 ${currency} ${item.price} ÷ 입수 ${upc} (${how})`);
}

export type PiProductTotal = {
  code: string; units: number; ctn: number; price: number | null; notes: string[]; need_basis: boolean; need_currency: boolean;
  pack: number | null;   // 반영할 개 수(EA). 박스 단위 줄인데 입수를 몰라 개 수로 바꿀 수 없으면 null (ctn = 올림한 박스 수, 입수가 없으면 0)
  price_unresolved: boolean;   // PI에 단가가 있었지만 반영하지 못함 (수량만 채우면 다른 단가로 금액이 나가지 않게 확인 필요)
};

/**
 * 고른 PI 줄을 제품별로 합친다 (PR #11 리뷰: 같은 제품 두 줄이면 마지막 줄만 남던 문제).
 * 수량은 개 수로 더한 뒤 박스 수 = 개 수 ÷ 입수. 나누어떨어지지 않으면 올리지 않고 채우지 않는다
 * (CI 수량 = 박스 × 입수라 올리면 PI보다 수량·금액이 늘어남). 단가는 모든 줄의 개당 단가(CI 통화)가 같을 때만 쓴다.
 */
/**
 * 담당자가 PI 단가를 가져오지 않기로 했는지: [수량만 반영]을 켰거나, PI 단가 통화가 CI 통화와 다른데 "CI 통화를 바꿔 반영"을 끔.
 * 이때는 지금 단가·통화를 그대로 두고 "PI 단가 미반영"(저장 막힘)도 붙이지 않는다 (#39 4차 리뷰)
 */
export const pi_keep_price = (qty_only: boolean, pi_price_cur: string | null, now_cur: string, cur_switch: boolean) =>
  qty_only || (!!pi_price_cur && pi_price_cur !== now_cur && !cur_switch);
/** 단가를 가져오지 않을 때 CI 반영 값: 단가 null(지금 값 유지)·미반영 표시 없음, 단가·통화 안내는 빼고 수량 안내는 남긴다 */
export const keep_existing_price = (totals: PiProductTotal[]): PiProductTotal[] =>
  totals.map((x) => ({ ...x, price: null, price_unresolved: false, notes: [...x.notes.filter((n) => !/단가|통화/.test(n)), "단가는 지금 값 유지"] }));

/** PI 반영 후 "PI 단가 확인 필요"(저장 막힘) 표시: 단가를 넣었으면 끔, 넣지 못했으면 켬, 단가를 가져오지 않는 경우(수량만·통화 유지·단가 미정)는 기존 표시 유지 (#39 7차 리뷰 ①) */
export const pi_price_check_after = (price: number | null, price_unresolved: boolean, before: boolean | undefined) =>
  price != null ? false : price_unresolved || !!before;

export function combine_pi_rows(
  rows: (PiItem & { code: string })[], products: SourceProduct[],
  chosen_currency: string | null, chosen_basis: "unit" | "box" | null, ci_currency = "USD",
): PiProductTotal[] {
  const by = new Map<string, (PiItem & { code: string })[]>();
  rows.forEach((r) => by.set(r.code, [...(by.get(r.code) ?? []), r]));
  return [...by.entries()].map(([code, list]) => {
    const p = products.find((x) => x.code === code);
    const notes: string[] = [];
    const units_each = list.map((r) => pi_units(r, p));
    const prices = list.map((r) => pi_unit_price(r, p, chosen_currency, chosen_basis, ci_currency));
    const missing_upc = units_each.some((u) => u == null);
    if (missing_upc) notes.push("박스당 입수 미등록, 수량 미반영");
    const units = units_each.reduce<number>((a, u) => a + (u ?? 0), 0);
    const upc = p?.units_per_ctn ?? 0;
    const whole = upc > 0 && units % upc === 0;
    // 개 수 기준으로 반영: 나누어떨어지지 않으면 가득 찬 박스 + 덜 찬 박스 1개 (12/04 요청: 예전에는 박스 수 미반영)
    const ctn = missing_upc || !upc ? 0 : Math.ceil(units / upc);
    const pack = missing_upc ? null : units;
    if (pack != null && upc && !whole) {
      const full = Math.floor(units / upc);
      notes.push(`PI 수량 ${units.toLocaleString("en-US")}개 → ${full ? `${upc}개 든 박스 ${full}개 + ` : ""}${units - full * upc}개 든 박스 1개`);
    }
    if (!upc) notes.push("박스당 입수 미등록, 박스 수 계산 불가 (제품 관리)");
    if (list.length > 1) notes.push(`PI ${list.length}개 행 합산 (${units.toLocaleString("en-US")}개)`);
    const known = prices.map((x) => x.price);
    let price: number | null = null;
    // 줄마다 개당 단가가 같은지는 소수 10자리까지 비교 (나눗셈 오차 무시)
    if (known.every((x) => x != null) && new Set(known.map((x) => (x as number).toFixed(10))).size === 1) price = known[0];
    else if (known.every((x) => x != null)) notes.push("행별 개당 단가 상이, 단가 미반영");
    prices.forEach((x) => { if (x.note && !notes.includes(x.note)) notes.push(x.note); });
    // 수량을 채우지 못하면 단가도 채우지 않는다 (새 단가 × 예전 수량이 섞여 PI와 다른 금액이 되지 않게)
    if (pack == null && price != null) {
      price = null;
      notes.push("수량 미반영으로 단가 미반영 (박스 수 확인 후 단가 직접 입력)");
    }
    // 단가 칸이 비지 않았는데(무상 포함) 반영하지 못했으면 확인 필요. 모든 줄이 "미정"(TBD)이면 단가가 없는 PI라 확인 필요를 새로 붙이지 않는다
    // (지금 단가·기존 표시 유지, #39 7차 리뷰 ①). 일부 줄만 미정이면 단가를 정할 수 없어 확인 필요
    const tbd = list.filter((r) => is_tbd_price(r.price_text));
    // 단가가 적힌 줄: 미정(TBD)·빈 칸이 아닌 줄 (무상 표기 포함). 미정과 빈 칸만 있으면 새 단가 정보가 없는 PI다 (#39 7차 재확인 1)
    const priced = list.filter((r) => !is_tbd_price(r.price_text) && (r.free || r.price !== 0 || !!r.price_text.trim()));
    if (tbd.length && priced.length && price == null) {
      // 미정 줄의 "지금 단가 유지" 안내는 맞지 않으므로 빼고 한 줄로 알린다
      const keep = notes.filter((n) => !/^PI 단가 미정\(/.test(n));
      notes.splice(0, notes.length, ...keep, "일부 행만 단가 미정, 단가 미반영");
    }
    const price_unresolved = price == null && priced.length > 0;
    return { code, units, ctn, pack, price, notes, need_basis: prices.some((x) => x.need_basis), need_currency: prices.some((x) => x.need_currency), price_unresolved };
  });
}

/**
 * PI 반영 계획: CI 통화를 바꿀지와 CI에 들어갈 제품별 값 (pi_import_panel 확인 창이 그대로 쓴다).
 * 통화를 바꿀 후보가 있어도 그 통화로 실제 반영할 수 있는 새 단가가 하나도 없으면(수식 계산값 없음·기준 불명확·금액 불일치·일부 미정 등)
 * 통화를 바꾸지 않는다 — 수량만 반영하고 지금 통화·단가를 그대로 두며, 단가를 읽지 못한 품목에만 "PI 단가 확인 필요"를 남긴다 (#39 7차 재확인 1).
 * 바꾸면 지금 단가가 모두 비워지는데 새 단가도 없어 금액이 빈 송장이 되던 문제
 */
export type PiPricePlan = {
  pi_price_cur: string | null;   // PI 단가 통화 (단가가 적힌 고른 줄 기준, 하나로 정해질 때만)
  switch_to: string | null;      // 반영하면서 바꿀 CI 통화 (안 바꾸면 null)
  ci_cur: string;                // 반영 후 CI 통화
  keep_price: boolean;           // 담당자가 단가를 가져오지 않기로 함 (수량만·통화 바꾸기 끔)
  no_new_price: boolean;         // 통화를 바꿀 후보는 있었지만 새 단가가 없어 바꾸지 않음
  try_cur: string;               // 단가를 읽어 본 통화 (바꿀 후보, 없으면 지금 통화). 단가 기준·통화 고르기 칸은 이 통화로 판단
  totals: PiProductTotal[];
};
export function pi_price_plan(
  rows: (PiItem & { code: string; on: boolean })[], products: SourceProduct[], chosen_currency: string | null, chosen_basis: "unit" | "box" | null,
  now_cur: string, cur_switch: boolean, qty_only: boolean,
): PiPricePlan {
  const pi_price_cur = pi_currency_switch(rows, chosen_currency, "", true);
  const candidate = qty_only ? null : pi_currency_switch(rows, chosen_currency, now_cur, cur_switch);
  const sel = rows.filter((r) => r.on && r.code);
  const keep_price = pi_keep_price(qty_only, pi_price_cur, now_cur, cur_switch);
  const combined = combine_pi_rows(sel, products, chosen_currency, chosen_basis, candidate ?? now_cur);
  const no_new_price = !!candidate && combined.every((x) => x.price == null);
  if (keep_price) return { pi_price_cur, switch_to: null, ci_cur: now_cur, keep_price, no_new_price: false, totals: keep_existing_price(combined), try_cur: candidate ?? now_cur };
  if (no_new_price) {
    // 단가를 읽지 못한 이유(수식·기준·금액 등)는 PI 통화 기준으로 본 안내를 그대로 남기고, 통화를 유지한다고 덧붙인다
    const totals = combined.map((x) => ({ ...x, notes: [...x.notes, `반영할 새 단가가 없어 CI 통화 ${now_cur}·지금 단가 유지`] }));
    return { pi_price_cur, switch_to: null, ci_cur: now_cur, keep_price, no_new_price, totals, try_cur: candidate };
  }
  // 통화를 바꾸면 새 단가가 없는 품목(미정 등)의 지금 단가도 비워진다 — "지금 단가 유지" 안내를 맞게 고친다 (#39 61b0e0a 재확인 문구)
  const totals = candidate ? combined.map((x) => (x.price != null ? x : { ...x, notes: x.notes.map((n) => n.replace(/지금 단가 유지$/, `CI 통화를 ${candidate}로 바꾸며 지금 단가 비워짐 (무상 0은 유지)`)) })) : combined;
  return { pi_price_cur, switch_to: candidate, ci_cur: candidate ?? now_cur, keep_price, no_new_price, totals, try_cur: candidate ?? now_cur };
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
  put("A3", "PI No.:", true); put("B3", sg ? "PI-DEMO-SG-01" : "PI-DEMO-FR-01");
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
