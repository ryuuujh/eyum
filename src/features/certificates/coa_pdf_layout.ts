// 글자 PDF 원본의 표 칸 정렬을 PDF 안의 글자 자리로 정한다 (2026-12-11 담당자 요청 — "표 정렬은 AI로 못 인식해?":
// AI가 쪽 그림을 보고 정한 정렬은 왼쪽 정렬 표를 가운데로 잘못 알려 줄 때가 있었음. AI 비용 없음).
// - 읽기(read_pdf_segments): 쪽마다 같은 줄의 글자 조각을 가까운 것끼리 이어 '글 토막'(글, 왼쪽 끝, 오른쪽 끝)으로 만든다.
// - 붙이기(apply_pdf_table_align): 표 열마다 본문 칸 글과 같은 토막을 찾아, 왼쪽 끝·가운데·오른쪽 끝 중 가장 가지런한 것으로 정렬을 정한다.
//   글 길이가 모두 같아 가릴 수 없는 열은 머리 칸까지 보고, 그래도 모르면 정해진 열 가운데 가장 많은 정렬을 따른다.
//   한 열도 정하지 못하면(스캔 PDF·여러 줄 칸뿐인 표) AI가 알려 준 정렬 그대로.

import type { DocBlock } from "./coa_document";
import { open_pdf } from "./coa_pdf_render";

type Align = "left" | "center" | "right";
/** 글 토막: 한 줄에서 붙어 있는 글 (자리는 pt) */
export type PdfSegment = { text: string; x0: number; x1: number };

const key_of = (text: string) => text.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

/** 한 줄 전체: 그 줄의 글을 모두 이은 것과 줄의 왼쪽·오른쪽 끝 (자리는 pt) */
export type PdfLine = PdfSegment;

/** PDF 글자 조각을 줄·토막으로 묶는다. 글자가 없는 PDF(스캔)는 빈 목록 */
export async function read_pdf_segments(file: Blob): Promise<PdfSegment[]> {
  return (await read_pdf_layout(file)).segments;
}

/** 토막(표 칸 정렬용)과 줄(줄 정렬용)을 한 번에 읽는다 */
export async function read_pdf_layout(file: Blob): Promise<{ segments: PdfSegment[]; lines: PdfLine[] }> {
  const doc = await open_pdf(file);
  const segments: PdfSegment[] = [];
  const lines: PdfLine[] = [];
  for (let number = 1; number <= doc.sizes.length; number++) {
    const page = await doc.proxy.getPage(number);
    const content = await page.getTextContent();
    const items: { str: string; x: number; y: number; w: number; h: number }[] = [];
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      // 돌아간 글(세로 글 등)은 보지 않는다
      if (Math.abs(item.transform[1]) > 0.01 || Math.abs(item.transform[2]) > 0.01) continue;
      items.push({ str: item.str, x: item.transform[4], y: item.transform[5], w: item.width, h: item.height || Math.abs(item.transform[3]) || 10 });
    }
    segments.push(...segments_of(items));
    lines.push(...lines_of(items));
  }
  return { segments, lines };
}

/** 같은 줄(글자 밑선 차이 2pt 이내)의 조각을 모두 이어 줄 하나로 (간격과 상관없이) */
export function lines_of(items: { str: string; x: number; y: number; w: number; h: number }[]): PdfLine[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: (typeof items)[] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - item.y) <= 2) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    return { text: row.map((item) => item.str).join(" "), x0: Math.min(...row.map((item) => item.x)), x1: Math.max(...row.map((item) => item.x + item.w)) };
  });
}

/** 같은 줄(글자 밑선 차이 2pt 이내)에서 간격이 글자 높이보다 좁은 조각끼리 잇는다 */
export function segments_of(items: { str: string; x: number; y: number; w: number; h: number }[]): PdfSegment[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: (typeof items)[] = [];
  for (const item of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - item.y) <= 2) line.push(item);
    else lines.push([item]);
  }
  const out: PdfSegment[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let open: PdfSegment | null = null;
    for (const item of line) {
      if (open && item.x - open.x1 < item.h) {
        open.text += (item.x - open.x1 > item.h * 0.15 ? " " : "") + item.str;
        open.x1 = Math.max(open.x1, item.x + item.w);
      } else {
        open = { text: item.str, x0: item.x, x1: item.x + item.w };
        out.push(open);
      }
    }
  }
  return out;
}

/** 가지런하다고 보는 차이 (pt) */
const even_pt = 2;

/** 칸마다 후보 토막들 → 정렬 (가릴 수 없으면 null) */
function column_align(cells: PdfSegment[][]): Align | null {
  if (cells.length < 2) return null;
  const spread = (value: (segment: PdfSegment) => number) => {
    // 같은 글이 여러 곳에 있으면(다른 표의 같은 머리 칸 등) 첫 칸 후보마다, 나머지 칸은 그 자리에 가장 가까운 후보로 재어 가장 작은 값
    let best = Infinity;
    for (const anchor of cells[0]) {
      const base = value(anchor);
      let worst = 0;
      for (const candidates of cells.slice(1)) worst = Math.max(worst, Math.min(...candidates.map((one) => Math.abs(value(one) - base))));
      best = Math.min(best, worst);
    }
    return best;
  };
  const left = spread((one) => one.x0);
  const center = spread((one) => (one.x0 + one.x1) / 2);
  const right = spread((one) => one.x1);
  const ranked = ([["left", left], ["center", center], ["right", right]] as [Align, number][]).sort((a, b) => a[1] - b[1]);
  // 가장 가지런한 쪽이 충분히 가지런하고, 다음 것과 뚜렷이 달라야 한다 (글 길이가 모두 같으면 셋 다 같아 가릴 수 없음)
  return ranked[0][1] <= even_pt && ranked[1][1] > ranked[0][1] + even_pt ? ranked[0][0] : null;
}

/** 표 블록의 정렬을 PDF 글자 자리로 정해 넣는다. 정하지 못한 표는 그대로 */
export function apply_pdf_table_align(blocks: DocBlock[], segments: PdfSegment[]): DocBlock[] {
  if (!segments.length) return blocks;
  const by_key = new Map<string, PdfSegment[]>();
  for (const segment of segments) {
    const key = key_of(segment.text);
    if (key) by_key.set(key, [...(by_key.get(key) ?? []), segment]);
  }
  return blocks.map((block) => {
    if (block.kind !== "table") return block;
    const columns = Math.max(0, ...block.rows.map((row) => row.cells.length));
    const found = (header: boolean, c: number) =>
      block.rows
        .filter((row) => row.header === header)
        .map((row) => row.cells[c])
        .filter((cell) => cell && !cell.merge && key_of(cell.source))
        .map((cell) => by_key.get(key_of(cell.source)) ?? [])
        .filter((list) => list.length);
    const decided: (Align | null)[] = [];
    for (let c = 0; c < columns; c += 1) {
      const body = found(false, c);
      decided.push(column_align(body) ?? column_align([...body, ...found(true, c)]));
    }
    const known = decided.filter((one): one is Align => one !== null);
    if (!known.length) return block;
    const count = (align: Align) => known.filter((one) => one === align).length;
    const main = (["left", "center", "right"] as Align[]).sort((a, b) => count(b) - count(a))[0];
    const next = { ...block };
    if (main === "left") delete next.align;
    else next.align = main;
    next.rows = block.rows.map((row) => ({
      ...row,
      cells: row.cells.map((cell, c) => {
        if (cell.merge) return cell;
        const plain = { ...cell };
        delete plain.align;
        const align = decided[c] ?? main;
        // 머리 행은 표 정렬을 따른다
        return !row.header && align !== main ? { ...plain, align } : plain;
      }),
    }));
    return next;
  });
}

/** 줄을 견주는 글: 빈칸·밑줄(서명 칸의 밑줄은 PDF에서 글자가 아니라 선일 수 있다)을 뺀다 */
const line_key = (text: string) => key_of(text).replace(/_+/g, "");

/**
 * 표가 아닌 한 줄짜리 칸(문단·서명 칸·제목·소제목)의 정렬을 PDF 안 글자 자리로 정해 넣는다
 * (2026-12-13 담당자 화면 — 원본에서 오른쪽 끝에 있는 서명 줄을 AI가 가운데로 알려 줘 번역본에서 가운데에 나왔음).
 * - 쪽의 글 폭 = 모든 줄의 가장 왼쪽 끝 ~ 가장 오른쪽 끝. 칸 원문과 같은 줄을 찾아 그 줄이 어디에 붙어 있는지 본다:
 *   왼쪽 끝에 붙음 = 왼쪽, 오른쪽 끝에 붙음 = 오른쪽, 양쪽 여백이 같음 = 가운데.
 * - 정하지 못하는 줄은 AI가 알려 준 정렬 그대로: 같은 줄을 못 찾음(여러 줄 문단·스캔 PDF), 같은 글이 다른 자리에 여러 번, 글 폭을 거의 다 채운 줄,
 *   어느 쪽에도 붙지 않은 줄(들여쓴 줄). 탭으로 양끝에 나눈 줄(tab_right)과 글머리표는 보지 않는다.
 */
export function apply_pdf_line_align(blocks: DocBlock[], lines: PdfLine[]): DocBlock[] {
  if (lines.length < 2) return blocks;
  const left = Math.min(...lines.map((line) => line.x0));
  const right = Math.max(...lines.map((line) => line.x1));
  const room = right - left;
  if (!(room > 0)) return blocks;
  const near = Math.max(4, room * 0.02);
  const by_key = new Map<string, PdfLine[]>();
  for (const line of lines) {
    const key = line_key(line.text);
    if (key) by_key.set(key, [...(by_key.get(key) ?? []), line]);
  }
  const align_of = (line: PdfLine): Align | null => {
    if (line.x1 - line.x0 > room * 0.85) return null;
    const gap_left = line.x0 - left;
    const gap_right = right - line.x1;
    if (gap_left <= near) return "left";
    if (gap_right <= near) return "right";
    return Math.abs(gap_left - gap_right) <= near * 2 ? "center" : null;
  };
  return blocks.map((block) => {
    if (block.kind === "table" || block.kind === "bullet" || block.tab_right || block.source.includes("\n")) return block;
    const found = by_key.get(line_key(block.source));
    if (!found) return block;
    const decided = [...new Set(found.map(align_of))];
    const align = decided.length === 1 ? decided[0] : null;
    if (!align) return block;
    const next = { ...block };
    // 그 줄 종류의 기본 정렬(제목 가운데, 나머지 왼쪽)이면 적어 두지 않는다
    if (align === (block.kind === "title" ? "center" : "left")) delete next.align;
    else next.align = align;
    return next;
  });
}
