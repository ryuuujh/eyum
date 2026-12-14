// 업로드한 다른 양식(엑셀)을 화면 미리보기용 표로 바꾼다 — 시험 기능 (Claude, 12/02)
// 값 · 병합 · 열 너비 · 줄 높이 · 굵기 · 정렬 · 테두리 · 채우기 색만 옮긴다. 그림(로고) · 테마 색 · 조건부 서식은 그리지 않는다.
// 파일은 브라우저 안에서만 읽는다 (AI · 서버로 보내지 않음).
import type { Border, Cell, Workbook, Worksheet } from "exceljs";
import { cell_text } from "./template_fill";

export type ViewCell = {
  text: string; col_span: number; row_span: number; filled: boolean;
  style: Record<string, string | number>;
};
export type ViewRow = { height: number; cells: (ViewCell | null)[] };   // null = 병합으로 가려진 칸 (그리지 않음)
export type SheetView = { name: string; widths: number[]; rows: ViewRow[]; cut: boolean };

const MAX_ROWS = 300, MAX_COLS = 40;   // 너무 큰 시트는 앞부분만 (화면이 멈추지 않게)

const argb_css = (argb?: string) => (argb && /^[0-9a-f]{8}$/i.test(argb) ? `#${argb.slice(2)}` : undefined);
const BORDER_W: Record<string, string> = { thin: "1px solid", hair: "1px solid", dotted: "1px dotted", dashed: "1px dashed", medium: "2px solid", mediumDashed: "2px dashed", thick: "3px solid", double: "3px double" };
const border_css = (b?: Partial<Border>) => (b?.style ? `${BORDER_W[b.style] ?? "1px solid"} ${argb_css(b.color?.argb) ?? "#000"}` : undefined);

function display_text(c: Cell): string {
  const v = c.value as unknown;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 10000) / 10000);
  return cell_text(c);
}

/** 값 · 테두리 · 병합이 있는 칸까지를 양식 범위로 본다 (template_fill의 scan과 같은 기준) */
function bounds(ws: Worksheet, merges: { top: number; left: number; bottom: number; right: number }[]) {
  let width = 0, height = 0;
  ws.eachRow({ includeEmpty: false }, (row, r) => row.eachCell({ includeEmpty: false }, (c, col) => {
    if (cell_text(c).trim() || c.border) { width = Math.max(width, col); height = Math.max(height, r); }
  }));
  merges.forEach((m) => { width = Math.max(width, m.right); height = Math.max(height, m.bottom); });
  return { width, height };
}

/** filled = 이번에 CI/PL 값을 넣은 칸 주소 ("시트!A1") */
export function sheet_views(wb: Workbook, filled: Set<string>): SheetView[] {
  return wb.worksheets.filter((ws) => ws.state !== "hidden" && ws.state !== "veryHidden").map((ws) => {
    const merges = Object.values((ws as unknown as { _merges?: Record<string, { model?: { top: number; left: number; bottom: number; right: number } }> })._merges ?? {})
      .map((m) => m.model).filter((m): m is NonNullable<typeof m> => !!m);
    const { width, height } = bounds(ws, merges);
    const cols = Math.min(width, MAX_COLS), rows_n = Math.min(height, MAX_ROWS);
    const widths = Array.from({ length: cols }, (_, i) => {
      const col = ws.getColumn(i + 1);
      return col.hidden ? 0 : Math.round((col.width ?? 9) * 7 + 5);   // 엑셀 글자 폭 → px (대략)
    });
    const master_of = new Map<string, { rs: number; cs: number }>();
    const covered = new Set<string>();
    merges.forEach((m) => {
      master_of.set(`${m.top},${m.left}`, { rs: m.bottom - m.top + 1, cs: m.right - m.left + 1 });
      for (let r = m.top; r <= m.bottom; r++) for (let c = m.left; c <= m.right; c++) if (r !== m.top || c !== m.left) covered.add(`${r},${c}`);
    });

    const rows: ViewRow[] = [];
    for (let r = 1; r <= rows_n; r++) {
      const row = ws.getRow(r);
      const cells: (ViewCell | null)[] = [];
      for (let c = 1; c <= cols; c++) {
        if (covered.has(`${r},${c}`)) { cells.push(null); continue; }
        const cell = row.getCell(c);
        const span = master_of.get(`${r},${c}`);
        const f = cell.font ?? {}, a = cell.alignment ?? {}, b = cell.border ?? {};
        const fill = cell.fill?.type === "pattern" && cell.fill.pattern === "solid" ? argb_css(cell.fill.fgColor?.argb) : undefined;
        // 병합 칸의 오른쪽 · 아래 테두리는 병합 끝 칸에 적혀 있을 때가 많다
        const end = span ? row.worksheet.getCell(r + span.rs - 1, c + span.cs - 1).border ?? {} : b;
        const style: Record<string, string | number> = {};
        const put = (k: string, v: string | number | undefined) => { if (v !== undefined && v !== "") style[k] = v; };
        put("fontWeight", f.bold ? 700 : undefined);
        put("fontStyle", f.italic ? "italic" : undefined);
        put("textDecoration", f.underline ? "underline" : undefined);
        put("fontSize", f.size ? `${Math.round(f.size * 1.333)}px` : undefined);
        put("color", argb_css(f.color?.argb));
        put("background", fill);
        put("textAlign", a.horizontal === "center" || a.horizontal === "centerContinuous" ? "center" : a.horizontal === "right" ? "right" : a.horizontal === "left" ? "left" : typeof cell.value === "number" ? "right" : undefined);
        put("verticalAlign", a.vertical === "middle" ? "middle" : a.vertical === "top" ? "top" : "bottom");
        put("whiteSpace", a.wrapText ? "pre-wrap" : "pre");
        put("borderTop", border_css(b.top));
        put("borderLeft", border_css(b.left));
        put("borderBottom", border_css(end.bottom ?? b.bottom));
        put("borderRight", border_css(end.right ?? b.right));
        cells.push({ text: display_text(cell), col_span: span?.cs ?? 1, row_span: span?.rs ?? 1, filled: filled.has(`${ws.name}!${cell.address}`), style });
      }
      rows.push({ height: row.hidden ? 0 : Math.round((row.height ?? 15) * 1.333), cells });
    }
    return { name: ws.name, widths, rows, cut: width > MAX_COLS || height > MAX_ROWS };
  });
}
