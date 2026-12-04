// 다른 양식(물류사 등 엑셀)에 CI/PL 값 채우기 — 시험 기능 (Claude, 12/01)
// 방식: 양식 안의 라벨("Invoice No.", "Consignee", "Port of Loading" …)을 찾아 오른쪽 또는 아래 빈칸에 값을 넣는다.
// 품목은 "Description / Quantity / Unit Price / Amount …" 머리글 줄을 찾아 아래 빈 줄에 채운다 (줄을 늘리지 않음).
// 파일은 브라우저 안에서만 읽고 쓴다 (AI·외부 서버로 보내지 않음). 넣을 칸은 담당자가 확인 창에서 고른다.
import type { Cell, Worksheet } from "exceljs";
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

const pairs_value = (pairs: [string, string][], label: string) => pairs.find(([l]) => l.toLowerCase().startsWith(label.toLowerCase()))?.[1] ?? "";
const kg = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG`;
const money_text = (n: number, cur: string) => {
  const dp = currency_info(cur).dp;
  return `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
};

export function fill_values(d: DocData, origin: string): FillValues {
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
    total_nw: kg(sum((x) => x.nw)), total_gw: kg(sum((x) => x.gw)), currency: cur,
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
export type Scan = { placements: Placement[]; tables: ItemTable[]; missing: string[]; empty_values: string[]; sheets: string[] };

type ColKey = "no" | "desc" | "hs" | "qty" | "unit" | "price" | "amount" | "ctn" | "nw" | "gw";
const COLS: [ColKey, RegExp][] = [
  ["no", /^(no|item no|s\/n|seq)$/],
  ["desc", /^(description( of goods)?|goods description|commodity|item|items|product|product name|description of goods\s*\/\s*hs code)$/],
  ["hs", /^(hs\s*code|h\.?s\.?\s*(code|no)?|hs)$/],
  ["qty", /^(q'?ty|quantity|qty\s*\(.*\)|quantity\s*\(.*\)|pcs|ea)$/],
  ["unit", /^(unit|uom|u\/m)$/],
  ["price", /^(unit price|price|u\/price|unit price\s*\(.*\))$/],
  ["amount", /^(amount|line total|total amount|value|amount\s*\(.*\)|total)$/],
  ["ctn", /^(ctns?|cartons?|packages?|no\.? of (ctns|cartons|packages)|box(es)?|pkgs?)$/],
  ["nw", /^(n\.?\s*w\.?|net weight|net wt|n\.?w\.?\s*\(kg\))$/],
  ["gw", /^(g\.?\s*w\.?|gross weight|gross wt|g\.?w\.?\s*\(kg\))$/],
];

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

export async function scan_template(buf: ArrayBuffer, v: FillValues, d: DocData, doc_kind: TemplateKind = "CIPL"): Promise<Scan> {
  const ExcelJS = await load_exceljs();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const placements: Placement[] = [];
  const tables: ItemTable[] = [];
  const found = new Set<FieldKey>();
  const empty_values = new Set<string>();
  const ci_cur = currency_info(d.currency).code;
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
        const row_text = col_list.filter((cc) => !numbered(r, cc) && !is_formula(ws.getCell(r, cc))).map((cc) => norm(text_of(ws.getCell(r, cc)))).join(" ");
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
        if (table && Number(c.row) >= table.row) return;   // 품목 표 아래는 표에서 처리 (합계 줄 포함)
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
        const free = (r: number, col: number): Cell | null => {
          if (col > width || r > height) return null;
          const cell = ws.getCell(r, col), m = cell.master ?? cell;
          return empty(m) && !used.has(m.address) ? m : null;
        };
        const right_t = free(top, right + 1), below_t = free(bottom + 1, left);
        const order: [Cell | null, Placement["mode"]][] = right > left ? [[below_t, "below"], [right_t, "right"]] : [[right_t, "right"], [below_t, "below"]];
        const hit = order.find(([cell]) => cell);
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
    tables.push({ sheet: ws.name, header_row: table.row, columns: (Object.keys(cols) as ColKey[]), capacity, items: n, kind, notes });
    const put = (r: number, k: ColKey, val: string | number, name: string) => {
      const cc = cols[k];
      if (!cc || val === "" || val == null) return;
      const cell = ws.getCell(r, cc);
      const target = cell.master ?? cell;
      const formula = is_formula(target);
      if (!empty(target) && !formula) return;
      placements.push({ id: `p${seq++}`, sheet: ws.name, key: "item", name, label: `${r}행`, target: target.address, value: val, mode: "below", on: true, ...(formula ? { formula: true } : {}) });
    };
    for (let i = 0; i < Math.min(n, capacity); i++) {
      const r = table.row + 1 + i, ci = d.ci[i], pl = d.pl[i];
      put(r, "no", i + 1, `품목 ${i + 1} No.`);
      put(r, "desc", ci?.desc ?? pl?.desc ?? "", `품목 ${i + 1} 품명`);
      put(r, "hs", pl?.hs ?? "", `품목 ${i + 1} HS`);
      put(r, "qty", ci?.qty ?? pl?.pack ?? "", `품목 ${i + 1} 수량`);
      put(r, "unit", ci?.unit ?? pl?.unit ?? "", `품목 ${i + 1} 단위`);
      if (kind !== "PL" && money_ok) {
        // 수량 칸이 박스 단위("Quantity (CTN)")면 단가도 박스당 (개당 단가 × 입수). 박스당을 정할 수 없는 부속물품은 단가를 비운다
        const price = !table.box_qty ? ci?.price : pl && !pl.acc && typeof pl.pks === "number" && ci ? Math.round(ci.price * pl.pks * 10000) / 10000 : ci?.price === 0 ? 0 : undefined;
        put(r, "price", price ?? "", `품목 ${i + 1} 단가${table.box_qty ? " (박스당)" : ""}`);
        put(r, "amount", ci?.amt ?? "", `품목 ${i + 1} 금액`);
      }
      // "Quantity (CTN)"처럼 박스 수가 수량인 표는 CI 양식에서도 박스 수를 넣는다 (#20 리뷰: 수량이 비고 단가·금액만 들어감)
      if (kind !== "CI" || table.box_qty) { if (pl && !pl.acc) put(r, "ctn", pl.box, `품목 ${i + 1} 박스 수`); }
      if (kind !== "CI") {
        put(r, "nw", pl?.nw ?? "", `품목 ${i + 1} N.W`);
        put(r, "gw", pl?.gw ?? "", `품목 ${i + 1} G.W`);
      }
    }
    if (total_row && complete) {
      const tot = (f: (i: number) => number) => Math.round(Array.from({ length: n }, (_, i) => f(i)).reduce((a, x) => a + x, 0) * 100) / 100;
      if (kind !== "PL" && money_ok) put(total_row, "amount", tot((i) => d.ci[i]?.amt ?? 0), "합계 금액");
      put(total_row, "qty", tot((i) => d.ci[i]?.qty ?? d.pl[i]?.pack ?? 0), "합계 수량");
      if (kind !== "CI" || table.box_qty) put(total_row, "ctn", tot((i) => (d.pl[i] && !d.pl[i].acc ? Number(d.pl[i].box) || 0 : 0)), "합계 박스");
      if (kind !== "CI") {
        put(total_row, "nw", tot((i) => d.pl[i]?.nw ?? 0), "합계 N.W");
        put(total_row, "gw", tot((i) => d.pl[i]?.gw ?? 0), "합계 G.W");
      }
    }
  });

  const missing = FIELDS.filter((f) => !found.has(f.key) && f.key !== "inv_no_date" && f.key !== "currency" && !skip_field(doc_kind, f.key)).map((f) => f.name);
  return { placements, tables, missing, empty_values: [...empty_values], sheets: wb.worksheets.filter((w) => w.state !== "hidden" && w.state !== "veryHidden").map((w) => w.name) };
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
