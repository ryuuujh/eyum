// Word(.docx) 원본 모양을 번역문에 옮긴다 (2026-12-10 담당자 요청 — 원문과 거의 같은 양식, 1·2단계 항목을 Word 원본에도).
// Word 파일 안에는 열 넓이·합친 칸·정렬·글자 크기·굵기·표 선이 숫자로 적혀 있으므로 AI에 묻지 않고 파일에서 직접 읽는다 (AI 비용 없음).
// - 읽기(read_docx_layout): document.xml의 문단·표를 순서대로, 서식(styles.xml)에서 물려받은 값까지 따라가 읽는다
// - 붙이기(apply_docx_layout): AI 번역 결과의 줄·표를 원문 글자로 Word 문단·표와 짝지어, 짝이 확실할 때만 모양을 넣는다.
//   표의 합친 칸·열 넓이는 모든 행의 원문 칸이 Word 행과 같을 때만 (어긋나면 표 선·글자 크기만)
// 브라우저·Node 공용 (DOM을 쓰지 않음)
import { scale_to_body, usual_pt, type DocBlock, type DocCell } from "./coa_document";
import { inner_of, top_elements, without_elements, word_paragraph, xml_elements } from "./coa_xml";
import { read_zip, read_zip_text } from "./coa_zip";

type Align = "left" | "center" | "right";
type Look = "all" | "horizontal" | "outer" | "none";
type Sides = Partial<Record<"top" | "left" | "bottom" | "right" | "insideH" | "insideV", boolean>>;

export type DocxParagraph = { kind: "p"; text: string; align: Align; pt: number | null; bold: "all" | "label" | null; right_tab: boolean; rule_before: boolean };
export type DocxCell = { text: string; col: number; span: number; /** 세로로 합친 칸의 아래쪽(위 칸에 이어짐) */ cont: boolean; align: Align };
export type DocxTable = { kind: "table"; columns: number; widths: number[]; look: Look; rows: DocxCell[][]; pt: number | null; rule_before: boolean };
export type DocxLayout = { items: (DocxParagraph | DocxTable)[]; body_pt: number | null };

// ---------- XML 조각 읽기 ----------

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
/** <w:태그 …> 첫 여는(또는 스스로 닫는) 태그 */
const first_tag = (xml: string, tag: string) => new RegExp(`<${tag}(?=[\\s/>])[^>]*>`).exec(xml)?.[0];
/** 켜고 끄는 값(<w:b/>, <w:b w:val="0"/>): 없으면 undefined */
const on_off = (xml: string, tag: string) => {
  const found = first_tag(xml, tag);
  if (!found) return undefined;
  const value = attr(found, "w:val");
  return !(value === "0" || value === "false" || value === "off");
};
const half_points = (xml: string) => {
  const value = Number(attr(first_tag(xml, "w:sz") ?? "", "w:val"));
  return Number.isFinite(value) && value > 0 ? value : undefined;
};
const jc_of = (xml: string): Align | undefined => {
  const value = attr(first_tag(xml, "w:jc") ?? "", "w:val");
  if (!value) return undefined;
  return value === "center" ? "center" : value === "right" || value === "end" ? "right" : "left";
};
/** 바깥쪽 첫 요소 (안쪽 표의 같은 이름 요소는 건너뜀) */
const own = (xml: string, tag: string, skip: string[] = []) => top_elements(xml, [tag, ...skip]).find((item) => item.startsWith(`<${tag}`));
const line_on = (value: string | undefined) => Boolean(value) && value !== "nil" && value !== "none";
function sides_of(borders: string | undefined): Sides {
  if (!borders) return {};
  const out: Sides = {};
  const map: [string, keyof Sides][] = [["top", "top"], ["bottom", "bottom"], ["left", "left"], ["start", "left"], ["right", "right"], ["end", "right"], ["insideH", "insideH"], ["insideV", "insideV"]];
  for (const [tag, side] of map) {
    const found = first_tag(borders, `w:${tag}`);
    if (found) out[side] = line_on(attr(found, "w:val"));
  }
  return out;
}

// ---------- 서식(styles.xml) ----------

type Style = { type: string; based?: string; jc?: Align; sz?: number; b?: boolean; borders?: Sides };
type Styles = { map: Map<string, Style>; default_paragraph?: string; default_table?: string; sz?: number; b?: boolean };

function read_styles(xml: string | null): Styles {
  const out: Styles = { map: new Map() };
  if (!xml) return out;
  const defaults = /<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/.exec(xml)?.[1] ?? "";
  out.sz = half_points(defaults);
  out.b = on_off(defaults, "w:b");
  // xml_elements: 닫는 태그가 없는 파일에서 멈추지 않게 (2026-12-11 무작위 시험)
  for (const { whole: style } of xml_elements(xml, "w:style")) {
    const open = style.slice(0, style.indexOf(">") + 1);
    const id = attr(open, "w:styleId");
    const type = attr(open, "w:type") ?? "";
    if (!id) continue;
    const ppr = own(style, "w:pPr") ?? "";
    const rpr = own(style, "w:rPr") ?? "";
    const tblpr = own(style, "w:tblPr") ?? "";
    out.map.set(id, {
      type,
      based: attr(first_tag(style, "w:basedOn") ?? "", "w:val"),
      jc: jc_of(ppr),
      sz: half_points(rpr),
      b: on_off(rpr, "w:b"),
      borders: tblpr.includes("<w:tblBorders") ? sides_of(/<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/.exec(tblpr)?.[1]) : undefined,
    });
    const is_default = attr(open, "w:default");
    if (is_default === "1" || is_default === "true") {
      if (type === "paragraph") out.default_paragraph = id;
      if (type === "table") out.default_table = id;
    }
  }
  return out;
}

/** 서식에서 값 하나를 물려받는다 (basedOn을 따라 올라감) */
function inherited<K extends keyof Style>(styles: Styles, id: string | undefined, key: K): Style[K] | undefined {
  for (let depth = 0, at = id; at && depth < 20; depth += 1) {
    const style = styles.map.get(at);
    if (!style) return undefined;
    if (style[key] !== undefined) return style[key];
    at = style.based;
  }
  return undefined;
}

// ---------- 문단 ----------

type Run = { text: string; sz: number; b: boolean };

function runs_of(paragraph: string, styles: Styles, para_style: string | undefined): Run[] {
  return top_elements(paragraph, ["w:r"]).flatMap((run) => {
    let text = "";
    for (const match of run.matchAll(/<w:t(?:\s[^<>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)) text += match[1] ?? "\t";
    if (!text.trim()) return [];
    const rpr = own(run, "w:rPr") ?? "";
    const char_style = attr(first_tag(rpr, "w:rStyle") ?? "", "w:val");
    const sz = half_points(rpr) ?? inherited(styles, char_style, "sz") ?? inherited(styles, para_style, "sz") ?? styles.sz ?? 20;
    const b = on_off(rpr, "w:b") ?? inherited(styles, char_style, "b") ?? inherited(styles, para_style, "b") ?? styles.b ?? false;
    return [{ text, sz, b }];
  });
}

/** 글자 수가 가장 많은 크기 (pt) */
function main_pt(runs: Run[]) {
  const weight = new Map<number, number>();
  for (const run of runs) weight.set(run.sz, (weight.get(run.sz) ?? 0) + run.text.trim().length);
  const best = [...weight].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return best ? best[0] / 2 : null;
}

function read_paragraph(xml: string, styles: Styles) {
  const ppr = own(xml, "w:pPr") ?? "";
  const para_style = attr(first_tag(ppr, "w:pStyle") ?? "", "w:val") ?? styles.default_paragraph;
  const runs = runs_of(xml, styles, para_style);
  const align = jc_of(ppr) ?? inherited(styles, para_style, "jc") ?? "left";
  // 굵기: 글 전체가 굵으면 all, 앞부분(이름)만 굵고 뒤는 보통이면 label
  let bold: "all" | "label" | null = null;
  if (runs.length && runs.every((run) => run.b)) bold = "all";
  else {
    const first_plain = runs.findIndex((run) => !run.b);
    const head = runs.slice(0, first_plain).map((run) => run.text).join("").trim();
    if (first_plain > 0 && head && runs.slice(first_plain).every((run) => !run.b)) bold = "label";
  }
  const tabs = /<w:tabs>([\s\S]*?)<\/w:tabs>/.exec(ppr)?.[1] ?? "";
  const right_tab = /<w:tab\s[^>]*w:val="(?:right|end)"/.test(tabs) && runs.some((run) => run.text.includes("\t"));
  const borders = /<w:pBdr>([\s\S]*?)<\/w:pBdr>/.exec(ppr)?.[1];
  const sides = sides_of(borders);
  return { text: word_paragraph(xml), align, pt: main_pt(runs), bold, right_tab, rule_top: Boolean(sides.top), rule_bottom: Boolean(sides.bottom), runs };
}

// ---------- 표 ----------

function read_table(xml: string, styles: Styles, rule_before: boolean, all_runs: Run[]): DocxTable {
  const inner = inner_of(xml);
  const tblpr = own(inner, "w:tblPr", ["w:tbl"]) ?? "";
  const table_style = attr(first_tag(tblpr, "w:tblStyle") ?? "", "w:val") ?? styles.default_table;
  const grid = own(inner, "w:tblGrid", ["w:tbl"]) ?? "";
  const widths = [...grid.matchAll(/<w:gridCol\s[^<>]*w:w="(\d+)"/g)].map((match) => Number(match[1]));
  // 표 선: 표에 적힌 선, 없으면 표 서식에서 물려받은 선. 둘 다 없으면 칸마다 적힌 선(tcBorders)으로 짐작
  const own_borders = /<w:tblBorders>([\s\S]*?)<\/w:tblBorders>/.exec(tblpr)?.[1];
  const sides: Sides = { ...(inherited(styles, table_style, "borders") ?? {}), ...sides_of(own_borders) };
  const rows: DocxCell[][] = [];
  const runs: Run[] = [];
  let cell_sides: Sides = {};
  for (const row of top_elements(inner, ["w:tbl", "w:tr"]).filter((item) => item.startsWith("<w:tr"))) {
    const row_inner = inner_of(row);
    const trpr = own(row_inner, "w:trPr", ["w:tc"]) ?? "";
    let col = Number(attr(first_tag(trpr, "w:gridBefore") ?? "", "w:val")) || 0;
    const cells: DocxCell[] = [];
    for (const tc of top_elements(row_inner, ["w:tc"])) {
      const tc_inner = inner_of(tc);
      const tcpr = own(tc_inner, "w:tcPr", ["w:tbl", "w:p"]) ?? "";
      const span = Math.max(1, Number(attr(first_tag(tcpr, "w:gridSpan") ?? "", "w:val")) || 1);
      const merge = first_tag(tcpr, "w:vMerge");
      const cont = Boolean(merge) && attr(merge!, "w:val") !== "restart";
      const paragraphs = top_elements(tc, ["w:p"]);
      const first = paragraphs[0] ? read_paragraph(paragraphs[0], styles) : null;
      for (const paragraph of paragraphs) runs.push(...read_paragraph(paragraph, styles).runs);
      cell_sides = { ...cell_sides, ...Object.fromEntries(Object.entries(sides_of(/<w:tcBorders>([\s\S]*?)<\/w:tcBorders>/.exec(tcpr)?.[1])).filter(([, on]) => on)) };
      // 글자 읽기(docx_text)와 같게: 칸 안 문단을 띄어쓰기로 잇는다
      cells.push({ text: paragraphs.map(word_paragraph).filter(Boolean).join(" "), col, span, cont, align: first?.align ?? "left" });
      col += span;
    }
    rows.push(cells);
  }
  all_runs.push(...runs);
  const any_table_line = Object.values(sides).some(Boolean);
  const use = any_table_line ? sides : { top: cell_sides.top || cell_sides.bottom, bottom: cell_sides.bottom || cell_sides.top, insideH: cell_sides.top || cell_sides.bottom, left: cell_sides.left || cell_sides.right, right: cell_sides.right || cell_sides.left, insideV: cell_sides.left || cell_sides.right };
  const look: Look = use.insideV ? "all" : use.insideH ? "horizontal" : use.left || use.right ? "outer" : use.top || use.bottom ? "horizontal" : "none";
  const columns = Math.max(widths.length, ...rows.map((cells) => (cells.length ? cells[cells.length - 1].col + cells[cells.length - 1].span : 0)));
  return { kind: "table", columns, widths: widths.length === columns && widths.every((value) => value > 0) ? widths : [], look, rows, pt: main_pt(runs), rule_before };
}

/** Word 파일 → 문단·표 모양 (Word가 아니거나 읽지 못하면 null) */
export async function read_docx_layout(bytes: Uint8Array): Promise<DocxLayout | null> {
  const entries = read_zip(bytes, 64 * 1024 * 1024);
  if (!entries) return null;
  const xml = await read_zip_text(entries, "word/document.xml");
  if (!xml) return null;
  const styles = read_styles(await read_zip_text(entries, "word/styles.xml"));
  // 글상자·도형의 옛 형식(mc:Fallback)은 같은 글이 두 번 들어 있으므로 뺀다 (글자 읽기와 같게)
  // without_elements: 닫는 태그가 없는 파일에서 멈추지 않게 (2026-12-11 무작위 시험)
  const body = without_elements(xml.slice(xml.indexOf("<w:body"), xml.lastIndexOf("</w:body>")), "mc:Fallback");
  const items: (DocxParagraph | DocxTable)[] = [];
  const body_runs: Run[] = [];
  const table_runs: Run[] = [];
  // 가로선: 문단 위 선이면 그 문단 앞, 문단 아래 선이면 다음 문단·표 앞 (빈 문단에 그은 선도)
  let rule_next = false;
  for (const element of top_elements(body, ["w:tbl", "w:p"])) {
    if (element.startsWith("<w:tbl")) {
      items.push(read_table(element, styles, rule_next, table_runs));
      rule_next = false;
      continue;
    }
    const paragraph = read_paragraph(element, styles);
    const rule_before: boolean = rule_next || paragraph.rule_top;
    rule_next = paragraph.rule_bottom;
    if (!paragraph.text) {
      // 빈 문단은 번역문에 없다: 그 위 선만 다음 칸으로 넘긴다
      rule_next ||= rule_before;
      continue;
    }
    body_runs.push(...paragraph.runs);
    items.push({ kind: "p", text: paragraph.text, align: paragraph.align, pt: paragraph.pt, bold: paragraph.bold, right_tab: paragraph.right_tab, rule_before });
  }
  // 본문 크기: 표 안까지 모든 글에서 가장 많이 쓰인 크기 (성적서는 글 대부분이 표 안이라, 표 밖 문단만 보면 제목이 본문으로 잡힐 수 있음)
  return { items, body_pt: main_pt([...body_runs, ...table_runs]) };
}

// ---------- 번역문에 붙이기 ----------

const norm = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
/** 비어 있거나 빈칸 표시(-)뿐인 칸 (글자 읽기는 Word의 빈 칸을 '-'로 적는다) */
const blank = (text: string) => !text.trim() || /^[-–—]$/.test(text.trim());
const filled = (texts: string[]) => texts.filter((text) => !blank(text)).map(norm);
const same_list = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** 표 행을 Word 칸 격자에 맞춰 늘린다: 가로로 합친 칸은 'left', 세로로 이어지는 칸은 'up' 표시. 맞출 수 없으면 null */
function grid_row(cells: DocCell[], word: DocxCell[], columns: number): DocCell[] | null {
  const empty = (): DocCell => ({ source: "", target: "" });
  let pick: (index: number, cell: DocxCell) => DocCell | undefined;
  // 칸 수가 Word 칸 수와 같아도 짝마다 빈칸 자리가 맞을 때만 순서대로 짝짓는다:
  // 합친 칸 자리를 빈칸으로 두고 끝 빈칸을 뺀 'A | (빈칸) | B'가 Word 'A(2칸) | B | (빈칸)'과 짝지어 B가 옆 열로 가던 것 (2026-12-11 무작위 시험)
  // (글 내용은 보지 않는다: 원문 글자가 조금 달라도 표 모양을 잃지 않게 — 내용은 table_score가 본다)
  const same_cell = (cell: DocCell, word_cell: DocxCell) => blank(cell.source) === blank(word_cell.text);
  if (cells.length === word.length && cells.every((cell, i) => same_cell(cell, word[i]))) pick = (index) => cells[index];
  else if (cells.length === columns) {
    // AI가 이미 격자대로 칸을 준 경우: 합친 칸에 가려질 자리에 글이 있으면 맞추지 않는다
    const covered = new Set(word.flatMap((cell) => Array.from({ length: cell.span - 1 }, (_, k) => cell.col + 1 + k)));
    if ([...covered].some((col) => !blank(cells[col]?.source ?? "") || !blank(cells[col]?.target ?? ""))) return null;
    pick = (_, cell) => cells[cell.col];
  } else return null;
  const out: DocCell[] = Array.from({ length: columns }, empty);
  for (const [index, cell] of word.entries()) {
    const found = pick(index, cell);
    if (!found || cell.col + cell.span > columns) return null;
    out[cell.col] = cell.cont && blank(found.source) && blank(found.target) ? { ...found, source: "", target: "", merge: "up" } : found;
    for (let k = 1; k < cell.span; k += 1) out[cell.col + k] = { source: "", target: "", merge: "left" };
  }
  return out;
}

function table_score(block: Extract<DocBlock, { kind: "table" }>, table: DocxTable) {
  const ai_rows = block.rows.map((row) => filled(row.cells.map((cell) => cell.source))).filter((row) => row.length);
  const word_rows = table.rows.map((row) => filled(row.map((cell) => cell.text))).filter((row) => row.length);
  if (!ai_rows.length || !word_rows.length) return 0;
  const same = ai_rows.filter((row, i) => word_rows[i] && same_list(row, word_rows[i])).length;
  return same / Math.max(ai_rows.length, word_rows.length);
}

/** 번역 표에 Word 표 모양을 넣는다 */
function with_table(block: Extract<DocBlock, { kind: "table" }>, table: DocxTable, body: number | null, first: boolean, exact: boolean): DocBlock {
  const next: Extract<DocBlock, { kind: "table" }> = { ...block };
  if (table.look !== "all") next.borders = table.look;
  if (table.pt && body) {
    const scaled = scale_to_body(table.pt, body);
    if (Math.abs(scaled - usual_pt("table", Boolean(block.plain))) >= 0.75) next.font_pt = scaled;
  }
  if (table.rule_before && !first) next.rule_above = true;
  // 표 글 정렬: 글이 있는 칸에서 가장 많은 정렬
  const counts = new Map<Align, number>();
  for (const row of table.rows) for (const cell of row) if (cell.text) counts.set(cell.align, (counts.get(cell.align) ?? 0) + 1);
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "left";
  // 파일에서 읽은 정렬로 바꿔 넣는다 (2026-12-11 담당자 요청 — AI가 가운데라고 잘못 알려 준 정렬이 남아 Word 원본과 달랐음. 파일에서 읽은 정렬이 AI 판단보다 먼저)
  if (main === "center" || main === "right") next.align = main;
  else delete next.align;
  if (!exact) return next;
  // 합친 칸·열 넓이·칸 정렬: 원문 칸이 Word 행과 행마다 같을 때만 (빈 행은 글자 읽기에서 빠지므로 글 있는 행끼리 짝짓는다)
  if (block.rows.some((row) => row.cells.every((cell) => blank(cell.source)))) return next;
  const word_rows = table.rows.filter((row) => row.some((cell) => !blank(cell.text)));
  if (word_rows.length !== block.rows.length) return next;
  const rows: typeof block.rows = [];
  for (const [r, row] of block.rows.entries()) {
    const cells = grid_row(row.cells, word_rows[r], table.columns);
    if (!cells) return next;
    // 칸 정렬: 머리 행이 아닌 칸에, 표 정렬과 다를 때만 (Word 칸 첫 문단 정렬)
    const base = next.align ?? "left";
    for (const cell of word_rows[r]) {
      const here = cells[cell.col];
      if (here.merge) continue;
      const plain = { ...here };
      delete plain.align;
      // 머리 행은 표 정렬을 따른다 (AI가 넣은 칸 정렬은 지움)
      cells[cell.col] = !row.header && cell.align !== base ? { ...plain, align: cell.align } : plain;
    }
    rows.push({ ...row, cells });
  }
  next.rows = rows;
  if (table.widths.length === table.columns) {
    const sum = table.widths.reduce((total, value) => total + value, 0);
    next.col_widths = table.widths.map((value) => Math.round((value / sum) * 1000) / 10);
  }
  return next;
}

/**
 * AI 번역 결과에 Word 원본 모양을 넣는다. 줄은 원문 글자가 같은 Word 문단, 표는 글 있는 행의 칸 글자가 절반 넘게 같은 Word 표와
 * 문서 순서대로 짝짓는다 (짝이 없는 줄·표는 그대로). 서명 칸은 굵기만 (정렬·크기는 밑줄 자리 계산 때문에 그대로)
 */
export function apply_docx_layout(blocks: DocBlock[], layout: DocxLayout): DocBlock[] {
  const body = layout.body_pt;
  let at = 0;
  return blocks.map((block, index) => {
    if (block.kind === "table") {
      for (let i = at; i < layout.items.length; i += 1) {
        const item = layout.items[i];
        if (item.kind !== "table") continue;
        const score = table_score(block, item);
        if (score < 0.5) continue;
        at = i + 1;
        return with_table(block, item, body, index === 0, score === 1);
      }
      return block;
    }
    const want = norm(block.source.split("\n")[0] ?? "");
    if (!want) return block;
    const found = layout.items.findIndex((item, i) => i >= at && item.kind === "p" && (norm(item.text) === want || norm(item.text) === norm(block.source)));
    if (found < 0) return block;
    at = found + 1;
    const item = layout.items[found] as DocxParagraph;
    const next = { ...block };
    if (item.rule_before && index > 0) next.rule_above = true;
    // 서명 줄: 굵기와 줄 정렬만 (2026-12-13 담당자 지적 — 원본은 오른쪽 끝의 서명 줄이 번역문에서 왼쪽에 나옴. 서명 칸은 화면에서 보통 문단이 되어 다른 줄처럼 정렬된다)
    if (block.kind === "signature") {
      if (item.align === "center" || item.align === "right") next.align = item.align;
      else delete next.align;
      return item.bold ? { ...next, bold: item.bold, bold_exact: true } : next;
    }
    // 원본에서 굵지도 크지도 않은 소제목은 보통 문단으로 (AI가 글만 보고 소제목으로 정한 줄)
    const larger = item.pt !== null && body !== null && item.pt >= body * 1.15;
    const kind = block.kind === "heading" && !item.bold && !larger ? "paragraph" : block.kind;
    next.kind = kind;
    if ((kind === "paragraph" || kind === "bullet") && item.bold) {
      next.bold = item.bold;
      next.bold_exact = true;
    }
    const to_right = kind === "paragraph" && item.right_tab && block.target.includes("\t");
    if (to_right) next.tab_right = true;
    else if (item.align !== (kind === "title" ? "center" : "left")) next.align = item.align;
    else delete next.align;
    if (item.pt && body) {
      const scaled = scale_to_body(item.pt, body);
      if (Math.abs(scaled - usual_pt(kind)) >= 0.75) next.font_pt = scaled;
    }
    return next;
  });
}
