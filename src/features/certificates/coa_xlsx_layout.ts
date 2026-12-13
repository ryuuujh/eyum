// 엑셀(.xlsx) 원본 모양을 번역문에 옮긴다 (2026-12-10 담당자 요청 — Word에 이어 엑셀도). AI에 묻지 않고 파일에서 직접 읽는다 (AI 비용 없음).
// - 읽기(read_xlsx_layout): 시트의 행·칸(글자 읽기와 같은 값), 칸 서식(글자 크기·굵기·가로 정렬·테두리), 열 넓이, 합친 칸
// - 붙이기(apply_xlsx_layout): AI 번역 결과의 줄은 글 있는 칸이 같은 엑셀 행, 표는 행마다 글 있는 칸이 같은 엑셀 행들과 문서 순서대로 짝짓는다.
//   표는 모든 행이 짝지어지고 칸 자리가 한결같이 맞을 때만 합친 칸·열 넓이·칸 정렬을 넣고, 아니면 표 선·글자 크기·표 정렬만
// 엑셀 원문 글자는 행마다 A열부터 칸을 탭으로 잇고 빈 칸은 '-'로 적는다 (coa_xlsx_read.ts xlsx_line)
// 브라우저·Node 공용
import { scale_to_body, usual_pt, type DocBlock, type DocCell } from "./coa_document";
import { column_index, read_xlsx_rows, xlsx_line, type XlsxCell } from "./coa_xlsx_read";
import { xml_elements } from "./coa_xml";
import { read_zip, read_zip_text } from "./coa_zip";

type Align = "left" | "center" | "right";
type Look = "all" | "horizontal" | "outer" | "none";
type Edge = { left: boolean; right: boolean; top: boolean; bottom: boolean };
type CellLook = { pt: number; bold: boolean; align: Align | null; edge: Edge };
type Range = { r0: number; c0: number; r1: number; c1: number };

/** 엑셀 칸 하나 (모양 포함) */
export type XlsxLayoutCell = { col: number; value: string; pt: number; bold: boolean; align: Align; edge: Edge };
/** 글 있는 행 하나 (번역문과 짝지을 단위). sheet: 시트 순서, r: 행 번호(1부터) */
export type XlsxLayoutRow = { sheet: number; r: number; cells: XlsxLayoutCell[]; line: string };
export type XlsxLayout = { rows: XlsxLayoutRow[]; sheets: { widths: (col: number) => number; merges: Range[] }[]; body_pt: number | null };

const no_edge: Edge = { left: false, right: false, top: false, bottom: false };

/** styles.xml: 칸 서식 번호(s) → 글자 크기·굵기·가로 정렬·테두리 */
function read_cell_looks(xml: string | null): CellLook[] {
  if (!xml) return [];
  const block = (tag: string) => new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(xml)?.[1] ?? "";
  // 글꼴·테두리·칸 서식은 xml_elements로 (닫는 태그가 없는 파일에서 멈추지 않게, 2026-12-11 무작위 시험)
  const fonts = xml_elements(block("fonts"), "font").map(({ whole: font }) => ({
    pt: Number(/<sz\s[^>]*val="([\d.]+)"/.exec(font)?.[1] ?? 11),
    bold: /<b\s*\/>|<b\s+val="(?:1|true)"\s*\/>/.test(font),
  }));
  const borders = xml_elements(block("borders"), "border").map(({ whole: border }): Edge => {
    const side = (name: string) => {
      const style = new RegExp(`<${name}\\b([^>]*)`).exec(border)?.[1] ?? "";
      const value = /style="([^"]+)"/.exec(style)?.[1];
      return Boolean(value) && value !== "none";
    };
    return { left: side("left") || side("start"), right: side("right") || side("end"), top: side("top"), bottom: side("bottom") };
  });
  return xml_elements(block("cellXfs"), "xf").map(({ whole: xf }) => {
    const font = fonts[Number(/fontId="(\d+)"/.exec(xf)?.[1] ?? 0)] ?? { pt: 11, bold: false };
    const horizontal = /<alignment\b[^>]*horizontal="(\w+)"/.exec(xf)?.[1];
    const align: Align | null = horizontal === "center" || horizontal === "centerContinuous" ? "center" : horizontal === "right" ? "right" : horizontal === "left" || horizontal === "justify" || horizontal === "fill" ? "left" : null;
    return { ...font, align, edge: borders[Number(/borderId="(\d+)"/.exec(xf)?.[1] ?? 0)] ?? no_edge };
  });
}

/** 'A1:D1' → 행·열 범위 (행은 1부터, 열은 0부터) */
function range_of(ref: string): Range | null {
  const match = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(ref);
  if (!match) return null;
  const c0 = column_index(match[1]);
  const r0 = Number(match[2]);
  const c1 = match[3] ? column_index(match[3]) : c0;
  const r1 = match[4] ? Number(match[4]) : r0;
  return { r0: Math.min(r0, r1), c0: Math.min(c0, c1), r1: Math.max(r0, r1), c1: Math.max(c0, c1) };
}

/** 시트 열 넓이 (글자 수 단위, 없으면 기본 넓이) */
function width_reader(xml: string) {
  const fallback = Number(/<sheetFormatPr\b[^>]*defaultColWidth="([\d.]+)"/.exec(xml)?.[1] ?? 8.43);
  const cols = [...xml.matchAll(/<col\b([^<>]*)\/?>/g)].map((match) => ({
    min: Number(/min="(\d+)"/.exec(match[1])?.[1] ?? 0) - 1,
    max: Number(/max="(\d+)"/.exec(match[1])?.[1] ?? 0) - 1,
    width: /hidden="(?:1|true)"/.test(match[1]) ? 0 : Number(/width="([\d.]+)"/.exec(match[1])?.[1] ?? fallback),
  }));
  return (col: number) => cols.find((item) => col >= item.min && col <= item.max)?.width ?? fallback;
}

/** 엑셀 파일 → 행·칸 모양 (엑셀이 아니면 null) */
export async function read_xlsx_layout(bytes: Uint8Array): Promise<XlsxLayout | null> {
  const entries = read_zip(bytes, 64 * 1024 * 1024);
  if (!entries) return null;
  const sheets = await read_xlsx_rows(entries);
  if (!sheets) return null;
  const looks = read_cell_looks(await read_zip_text(entries, "xl/styles.xml"));
  const rows: XlsxLayoutRow[] = [];
  const weight = new Map<number, number>();
  const sheet_info = sheets.map((sheet, index) => {
    for (const row of sheet.rows) {
      const line = xlsx_line(row.cells);
      const cells = row.cells.map((cell: XlsxCell): XlsxLayoutCell => {
        const look = looks[cell.style] ?? looks[0] ?? { pt: 11, bold: false, align: null, edge: no_edge };
        // 엑셀 '일반' 정렬: 숫자 칸은 오른쪽, 글자 칸은 왼쪽 (화면에 보이는 대로)
        const numeric = cell.type === undefined || cell.type === "n";
        const align = look.align ?? (numeric && cell.value ? "right" : "left");
        if (cell.value) weight.set(look.pt, (weight.get(look.pt) ?? 0) + cell.value.length);
        return { col: cell.col, value: cell.value, pt: look.pt, bold: look.bold, align, edge: look.edge };
      });
      if (line !== null) rows.push({ sheet: index, r: row.r, cells, line });
    }
    const merges = [...sheet.xml.matchAll(/<mergeCell\b[^<>]*ref="([^"]+)"/g)].flatMap((match) => {
      const range = range_of(match[1]);
      return range ? [range] : [];
    });
    return { widths: width_reader(sheet.xml), merges };
  });
  const body = [...weight].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  return { rows, sheets: sheet_info, body_pt: body };
}

// ---------- 번역문에 붙이기 ----------

const norm = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const blank = (text: string) => !text.trim() || /^[-–—]$/.test(text.trim());
/** 글 있는 칸만 (빈 칸·'-' 뺌) */
const filled_texts = (texts: string[]) => texts.filter((text) => !blank(text)).map(norm);
const row_texts = (row: XlsxLayoutRow) => filled_texts(row.line.split("\t"));
const same_list = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);
const text_cells = (row: XlsxLayoutRow) => row.cells.filter((cell) => !blank(cell.value));

/** 가장 많이 쓰인 값 */
function most<T>(values: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function size_of(pt: number | undefined, body: number | null, usual: number) {
  if (!pt || !body) return undefined;
  const scaled = scale_to_body(pt, body);
  return Math.abs(scaled - usual) >= 0.75 ? scaled : undefined;
}

/** 표 선 모양: 안쪽 세로선이 있으면 모든 칸 선, 안쪽 가로선만 있으면 가로선만, 바깥만 있으면 바깥 테두리만 */
function look_of(rows: XlsxLayoutRow[], c0: number, c1: number): Look {
  const r0 = rows[0].r;
  const r1 = rows[rows.length - 1].r;
  let inner_v = false;
  let inner_h = false;
  let outer = false;
  for (const row of rows) {
    for (const cell of row.cells) {
      if (cell.col < c0 || cell.col > c1) continue;
      const { left, right, top, bottom } = cell.edge;
      if ((left && cell.col > c0) || (right && cell.col < c1)) inner_v = true;
      if ((top && row.r > r0) || (bottom && row.r < r1)) inner_h = true;
      if ((left && cell.col === c0) || (right && cell.col === c1) || (top && row.r === r0) || (bottom && row.r === r1)) outer = true;
    }
  }
  return inner_v ? "all" : inner_h ? "horizontal" : outer ? "outer" : "none";
}

function with_table(block: Extract<DocBlock, { kind: "table" }>, matched: XlsxLayoutRow[], layout: XlsxLayout): DocBlock {
  const next: Extract<DocBlock, { kind: "table" }> = { ...block };
  const sheet = layout.sheets[matched[0].sheet];
  // 칸 자리: 번역 행의 글 있는 칸 번호 + offset = 엑셀 열 (표가 B열부터면 offset 1). 모든 행에서 한결같아야 한다
  let offset: number | null = null;
  let steady = true;
  block.rows.forEach((row, i) => {
    const ai = row.cells.flatMap((cell, c) => (blank(cell.source) ? [] : [c]));
    const excel = text_cells(matched[i]).map((cell) => cell.col);
    ai.forEach((c, j) => {
      const shift = excel[j] - c;
      if (offset === null) offset = shift;
      else if (offset !== shift) steady = false;
    });
  });
  const shift = steady && offset !== null && offset >= 0 ? (offset as number) : null;
  const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
  const c0 = shift ?? Math.min(...matched.flatMap((row) => text_cells(row).map((cell) => cell.col)));
  const c1 = c0 + columns - 1;
  // 표 선·글자 크기·표 정렬 (글 있는 칸 기준)
  const look = look_of(matched, c0, c1);
  if (look !== "all") next.borders = look;
  else delete next.borders;
  const texts = matched.flatMap(text_cells);
  const pt = size_of(most(texts.map((cell) => cell.pt)), layout.body_pt, usual_pt("table", Boolean(block.plain)));
  if (pt) next.font_pt = pt;
  // 표 정렬은 머리 행을 뺀 칸으로 (머리 행은 보통 가운데라 본문 정렬을 가린다)
  const body_rows = matched.filter((_, i) => !block.rows[i].header);
  const main = most((body_rows.length ? body_rows : matched).flatMap(text_cells).map((cell) => cell.align)) ?? "left";
  // 파일에서 읽은 정렬로 바꿔 넣는다 (2026-12-11 담당자 요청 — AI가 가운데라고 잘못 알려 준 정렬이 남아 Word 원본과 달랐음. 파일에서 읽은 정렬이 AI 판단보다 먼저)
  if (main === "center" || main === "right") next.align = main;
  else delete next.align;
  const base = next.align ?? "left";
  if (shift === null) return next;
  // 합친 칸: 표 안에 다 들어가고, 걸친 행이 모두 이 표의 행일 때만. 가려질 칸에 글이 있으면 넣지 않는다
  const row_of = new Map(matched.map((row, i) => [row.r, i]));
  const merges = sheet.merges.filter((range) => range.c0 >= c0 && range.c0 <= c1 && Array.from({ length: range.r1 - range.r0 + 1 }, (_, k) => range.r0 + k).every((r) => row_of.has(r)) && range.r1 - range.r0 + range.c1 - range.c0 > 0);
  const width = Math.max(columns, ...merges.map((range) => range.c1 - c0 + 1));
  const rows = block.rows.map((row) => ({ ...row, cells: Array.from({ length: width }, (_, c): DocCell => row.cells[c] ?? { source: "", target: "" }) }));
  for (const range of merges) {
    const covered: [number, number][] = [];
    for (let r = range.r0; r <= range.r1; r += 1) for (let c = range.c0; c <= range.c1; c += 1) if (r !== range.r0 || c !== range.c0) covered.push([row_of.get(r)!, c - c0]);
    if (covered.some(([r, c]) => !blank(rows[r].cells[c].source) || !blank(rows[r].cells[c].target))) continue;
    for (const [r, c] of covered) rows[r].cells[c] = { ...rows[r].cells[c], source: "", target: "", merge: r === row_of.get(range.r0) || c !== range.c0 - c0 ? "left" : "up" };
  }
  // 칸 정렬: 머리 행이 아닌 칸에, 표 정렬과 다를 때만
  rows.forEach((row, i) => {
    for (const cell of text_cells(matched[i])) {
      const c = cell.col - c0;
      const here = row.cells[c];
      if (!here || here.merge) continue;
      const plain = { ...here };
      delete plain.align;
      // 머리 행은 표 정렬을 따른다 (AI가 넣은 칸 정렬은 지움)
      row.cells[c] = !row.header && cell.align !== base ? { ...plain, align: cell.align } : plain;
    }
  });
  next.rows = rows;
  // 열 넓이 (숨긴 열·0 넓이는 아주 좁게)
  const widths = Array.from({ length: width }, (_, c) => Math.max(0.5, sheet.widths(c0 + c)));
  const sum = widths.reduce((total, value) => total + value, 0);
  next.col_widths = widths.map((value) => Math.round((value / sum) * 1000) / 10);
  return next;
}

/**
 * AI 번역 결과에 엑셀 원본 모양을 넣는다. 줄은 글 있는 칸이 같은 엑셀 행(제목·이름<탭>값 줄), 표는 행마다 글 있는 칸이 같은
 * 엑셀 행들과 문서 순서대로 짝짓는다 (짝이 없는 줄·표는 그대로). 서명 칸은 굵기만
 */
export function apply_xlsx_layout(blocks: DocBlock[], layout: XlsxLayout): DocBlock[] {
  const body = layout.body_pt;
  let at = 0;
  return blocks.map((block) => {
    if (block.kind === "table") {
      const wanted = block.rows.map((row) => filled_texts(row.cells.map((cell) => cell.source)));
      if (wanted.some((row) => !row.length)) return block;
      // 표 첫 행과 같은 엑셀 행부터 이어지는 행들이 모두 같아야 한다 (글자 읽기에서 빈 행은 빠지므로 글 있는 행끼리)
      for (let i = at; i + wanted.length <= layout.rows.length; i += 1) {
        const run = layout.rows.slice(i, i + wanted.length);
        if (!run.every((row, k) => row.sheet === run[0].sheet && same_list(row_texts(row), wanted[k]))) continue;
        at = i + wanted.length;
        return with_table(block, run, layout);
      }
      return block;
    }
    const want = filled_texts(block.source.split("\n")[0].split("\t"));
    const want_all = filled_texts(block.source.split(/[\n\t]/));
    if (!want.length) return block;
    const found = layout.rows.findIndex((row, i) => i >= at && (same_list(row_texts(row), want) || same_list(row_texts(row), want_all) || norm(row_texts(row).join(" ")) === norm(want_all.join(" "))));
    if (found < 0) return block;
    at = found + 1;
    const row = layout.rows[found];
    const cells = text_cells(row);
    const next = { ...block };
    const bold = cells.length && cells.every((cell) => cell.bold) ? "all" : cells.length > 1 && cells[0].bold && cells.slice(1).every((cell) => !cell.bold) ? "label" : null;
    // 서명 줄: 굵기와, 여러 칸에 걸쳐 합친 칸 하나에 적힌 줄이면 그 칸 정렬만 (2026-12-13 담당자 지적 — 원본은 오른쪽 끝의 서명 줄이 번역문에서 왼쪽에 나옴)
    if (block.kind === "signature") {
      const wide = cells.length === 1 ? layout.sheets[row.sheet].merges.find((range) => range.r0 === row.r && range.c0 === cells[0].col && range.c1 > range.c0) : undefined;
      if (wide && (cells[0].align === "center" || cells[0].align === "right")) next.align = cells[0].align;
      return bold ? { ...next, bold, bold_exact: true } : next;
    }
    const pt = most(cells.map((cell) => cell.pt));
    const larger = pt !== undefined && body !== null && pt >= body * 1.15;
    const kind = block.kind === "heading" && !bold && !larger ? "paragraph" : block.kind;
    next.kind = kind;
    if ((kind === "paragraph" || kind === "bullet") && bold) {
      next.bold = bold;
      next.bold_exact = true;
    }
    // 줄 정렬: 글 칸이 하나이고 여러 칸에 걸쳐 합친 칸이면 그 칸 정렬 (합치지 않은 좁은 칸 안의 가운데는 쪽 가운데가 아님). 제목은 합치지 않은 왼쪽이면 왼쪽
    const merge = cells.length === 1 ? layout.sheets[row.sheet].merges.find((range) => range.r0 === row.r && range.c0 === cells[0].col && range.c1 > range.c0) : undefined;
    const align: "left" | "center" | "right" = merge ? cells[0].align : "left";
    if (align !== (kind === "title" ? "center" : "left") && !(kind === "title" && !merge && cells.length !== 1)) next.align = align;
    else if (kind !== "title" || merge || cells.length === 1) delete next.align;
    const size = size_of(pt, body, usual_pt(kind));
    if (size) next.font_pt = size;
    return next;
  });
}
