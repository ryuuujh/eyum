// 번역본 PDF 쪽 경계 (2026-12-10 담당자 요청 — 내보낸 PDF에서 쪽이 넘어가는 자리를 편집 화면에 표시).
// PDF와 같은 인쇄용 문서(print_html)를 화면 밖 A4 폭 틀에 그려 칸마다 높이를 재고, 브라우저 인쇄의 쪽 나누기 규칙을 흉내 내
// 쪽이 넘어가는 자리를 찾는다: 표 행·서명 그림·밑줄 위 이미지 줄은 쪽 사이에서 자르지 않고 통째로 다음 쪽, 글 단락은 줄 단위로,
// 쪽 나누기(page_break)는 그 자리에서. 실제 PDF와 한두 줄 어긋날 수 있다 (Word는 글꼴 계산이 달라 더 다를 수 있음)

import { breaks_before, fill_target, pick_fill_scale, type DocBlock } from "./coa_document";
import { fill_scale_max, print_html } from "./coa_export";

/** 쪽이 넘어가는 자리: 칸 id와 그 칸 안 위치 (at_start = 칸 앞, row = 표의 몇째 행 앞, 아니면 칸 높이의 비율 frac).
 *  in_space = 칸 위에 띄운 빈 줄 안(또는 그 앞)에서 넘어감 */
export type PageCut = { id: string; at_start: boolean; row: number | null; frac: number; forced: boolean; page: number; in_space: boolean };

const mm = 96 / 25.4;
/** A4 297mm − 위·아래 여백 15mm씩 (print_html의 page_space) */
const page_body_px = (297 - 30) * mm;

export type Atom = { top: number; bottom: number; kind: "avoid" | "text" | "forced"; line: number };

let frame: HTMLIFrameElement | null = null;
let queue: Promise<unknown> = Promise.resolve();

function measure_frame() {
  if (frame?.isConnected) return frame;
  frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;visibility:hidden;pointer-events:none;";
  document.body.append(frame);
  return frame;
}

/** 인쇄용 문서에서 쪽 나누기 단위(자르지 않는 덩어리·줄로 나뉘는 글·강제 쪽 나누기)를 읽는 순서대로 */
function atoms_of(root: Element, origin: number, view: Window) {
  const out: Atom[] = [];
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      const style = view.getComputedStyle(child);
      if (style.position === "absolute" || style.display === "none") continue;
      const box = child.getBoundingClientRect();
      const top = box.top - origin;
      const bottom = box.bottom - origin;
      if (child.classList.contains("page_break")) out.push({ top, bottom: top, kind: "forced", line: 0 });
      else if (child.tagName === "TABLE") {
        for (const row of Array.from((child as HTMLTableElement).rows)) {
          const rect = row.getBoundingClientRect();
          out.push({ top: rect.top - origin, bottom: rect.bottom - origin, kind: "avoid", line: 0 });
        }
      } else if (child.tagName === "IMG" || child.classList.contains("on_line") || style.breakInside === "avoid" || style.pageBreakInside === "avoid") out.push({ top, bottom, kind: "avoid", line: 0 });
      else if (/^(P|H1|H2)$/.test(child.tagName) || child.classList.contains("space_lines")) {
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5 || 20;
        out.push({ top, bottom, kind: "text", line });
      } else walk(child);
    }
  };
  walk(root);
  return out;
}

/** 쪽이 넘어가는 y (본문 맨 위 기준 px)와 강제 여부 */
export function cuts_of(atoms: Atom[]) {
  const cuts: { y: number; forced: boolean }[] = [];
  let start = 0;
  for (const atom of atoms) {
    if (atom.kind === "forced") {
      if (atom.top > start + 1) {
        cuts.push({ y: atom.top, forced: true });
        start = atom.top;
      }
      continue;
    }
    let guard = 0;
    while (atom.bottom - start > page_body_px + 0.5 && guard++ < 200) {
      let cut: number;
      if (atom.kind === "text") {
        // 들어가는 줄까지 이번 쪽, 나머지 줄은 다음 쪽.
        // 줄 높이는 칸의 실제 높이를 줄 수로 나눈 값으로 (2026-12-13 담당자 화면 — 서명 줄이 가로로 반 잘려 윗부분은 1쪽 끝, 아랫부분은 2쪽 맨 위에 보였음:
        // 밑줄·큰 글자 등으로 실제 줄이 계산한 줄 높이보다 크면 '한 줄은 들어간다'고 보고 줄 가운데를 잘랐다). 한 줄짜리 칸은 통째로 다음 쪽
        const height = atom.bottom - atom.top;
        const pitch = height / Math.max(1, Math.round(height / atom.line));
        cut = atom.top + Math.floor((start + page_body_px - atom.top + 0.5) / pitch) * pitch;
        if (cut <= start + 0.5) cut = start + page_body_px;
      } else cut = atom.top > start + 0.5 ? atom.top : start + page_body_px; // 통째로 다음 쪽 (한 쪽보다 크면 잘린다)
      cuts.push({ y: cut, forced: false });
      start = cut;
    }
  }
  return cuts;
}

async function measure(blocks: DocBlock[], lang: string): Promise<PageCut[]> {
  const box = measure_frame();
  await new Promise<void>((resolve) => {
    box.onload = () => resolve();
    box.srcdoc = print_html({ blocks, file_base: "쪽 계산", target_lang: lang }, true);
  });
  const doc = box.contentDocument;
  const view = box.contentWindow;
  if (!doc || !view) return [];
  await doc.fonts?.ready;
  await Promise.all(Array.from(doc.images).map((image) => image.decode().catch(() => undefined)));
  const body = doc.querySelector("table.page > tbody > tr > td");
  if (!body) return [];
  const origin = body.getBoundingClientRect().top;
  const cuts = cuts_of(atoms_of(body, origin, view));
  save_geometry(doc, view, origin);
  const wraps = Array.from(doc.querySelectorAll<HTMLElement>("[data-b]")).map((element) => {
    const rect = element.getBoundingClientRect();
    return { element, id: element.dataset.b ?? "", top: rect.top - origin, bottom: rect.bottom - origin };
  });
  return cuts.flatMap((cut, index): PageCut[] => {
    const wrap = wraps.find((item) => item.bottom > cut.y + 0.5);
    if (!wrap) return [];
    const space = wrap.element.querySelector(":scope > .space_lines");
    const in_space = !!space && cut.y < space.getBoundingClientRect().bottom - origin - 0.5;
    const base = { id: wrap.id, forced: cut.forced, page: index + 2, in_space };
    // 칸 글이 시작하는 자리: 칸 위 빈 줄(.space_lines)은 편집창에서 칸 밖(칸 사이)에 있으므로 뺀다.
    // 빈 줄 안에서 쪽이 넘어가면 그 칸은 통째로 다음 쪽 — 선은 칸 앞에 (2026-12-12 담당자 지적: 빈 줄 높이까지 칸 높이로 쳐서 선이 글 아래에 그려졌고,
    // 편집창에서는 서명 줄이 1쪽 끝에 있는 것처럼 보였는데 PDF에서는 2쪽이었다)
    const text_top = space ? Math.max(wrap.top, space.getBoundingClientRect().bottom - origin) : wrap.top;
    if (cut.forced || cut.y <= text_top + 1) return [{ ...base, at_start: true, row: null, frac: 0 }];
    const table = wrap.element.querySelector("table");
    if (table) {
      const rows = Array.from(table.rows);
      const row = rows.findIndex((item) => item.getBoundingClientRect().top - origin >= cut.y - 1);
      if (row === 0) return [{ ...base, at_start: true, row: null, frac: 0 }];
      if (row > 0) return [{ ...base, at_start: false, row, frac: 0 }];
    }
    const height = Math.max(1, wrap.bottom - text_top);
    return [{ ...base, at_start: false, row: null, frac: (cut.y - text_top) / height }];
  });
}

/**
 * PDF 칸 자리 (2026-12-11 담당자 지적 — 편집창과 PDF는 줄 간격·글자 크기가 조금 달라, 같은 mm에 그린 서명 그림이 PDF에서는 서명 줄에서 벗어났음).
 * 쪽 계산 때 그린 인쇄용 문서(쪽 채우기 배율 1)에서 칸마다 글이 시작하는 높이·끝 높이(px, 96dpi, 본문 맨 위 기준)와 글자 크기를 적어 두고
 * 'coa_pdf_geometry' 알림을 보낸다. 편집창은 이것으로 떠 있는 그림을 PDF와 같은 줄 위에 그린다 (coa_seal_picker)
 */
export type PdfGeometry = Map<string, { top: number; bottom: number; font: number; /** 표 행마다 위 높이 (표 칸 위 그림을 같은 행에) */ rows?: number[] }>;
let geometry: PdfGeometry | null = null;
export const pdf_geometry = () => geometry;
function save_geometry(doc: Document, view: Window, origin: number) {
  const next: PdfGeometry = new Map();
  for (const wrap of Array.from(doc.querySelectorAll<HTMLElement>("[data-b]"))) {
    // 칸 위 빈 줄·쪽 나누기·가로선은 칸 사이로 (글이 아님)
    const parts = Array.from(wrap.children).filter((child) => !child.matches(".space_lines, .page_break, hr.rule"));
    if (!parts.length) continue;
    const rects = parts.map((part) => part.getBoundingClientRect());
    const text = wrap.querySelector("p, h1, h2, td, th, li") ?? parts[0];
    const table = wrap.querySelector("table");
    next.set(wrap.dataset.b ?? "", {
      ...(table ? { rows: Array.from(table.rows).map((row) => row.getBoundingClientRect().top - origin) } : {}),
      top: Math.min(...rects.map((rect) => rect.top)) - origin,
      bottom: Math.max(...rects.map((rect) => rect.bottom)) - origin,
      font: parseFloat(view.getComputedStyle(text).fontSize) || 12.67,
    });
  }
  geometry = next;
  window.dispatchEvent(new Event("coa_pdf_geometry"));
}

/** 쪽 경계 계산 (한 번에 하나씩 — 빠르게 이어 부르면 차례로) */
export function page_cuts(blocks: DocBlock[], lang: string): Promise<PageCut[]> {
  const next = queue.then(() => measure(blocks, lang)).catch(() => [] as PageCut[]);
  queue = next;
  return next;
}

/**
 * 원본 쪽 채우기 배율 (2026-12-11 담당자 요청 — 문서 미리보기·저장, Word에만. 편집 화면은 그대로).
 * PDF와 같은 인쇄용 문서를 화면 밖에 그려, 원본 쪽(쪽 나누기 사이 묶음)마다 번역문 높이를 잰다.
 * 모든 묶음이 쪽 높이의 fill_target 안에 드는 가장 큰 배율(1~1.3)을 고른다 — 한 쪽이던 원본은 한 쪽 그대로 남고, 쪽이 더 생기지 않는다.
 * 원본 쪽을 모르는 번역(글만 붙여 넣은 원본)이나 이미 쪽을 넘치는 묶음이 있으면 1
 */
export function fill_scale(blocks: DocBlock[], lang: string): Promise<number> {
  const next = queue.then(() => measure_fill(blocks, lang)).catch(() => 1);
  queue = next;
  return next;
}

async function measure_fill(blocks: DocBlock[], lang: string): Promise<number> {
  if (!blocks.length || !blocks.some((block) => typeof block.page === "number")) return 1;
  const box = measure_frame();
  await new Promise<void>((resolve) => {
    box.onload = () => resolve();
    box.srcdoc = print_html({ blocks, file_base: "쪽 채우기 계산", target_lang: lang }, true);
  });
  const doc = box.contentDocument;
  if (!doc) return 1;
  await doc.fonts?.ready;
  await Promise.all(Array.from(doc.images).map((image) => image.decode().catch(() => undefined)));
  const body = doc.querySelector("table.page > tbody > tr > td");
  if (!body) return 1;
  // 원본 쪽 묶음: 쪽 나누기마다 새 묶음 (칸 index)
  const group_of: number[] = [];
  blocks.forEach((_, index) => group_of.push(index === 0 ? 0 : group_of[index - 1] + (breaks_before(blocks, index) ? 1 : 0)));
  const wraps = Array.from(doc.querySelectorAll<HTMLElement>("[data-b]"));
  if (wraps.length !== blocks.length) return 1;
  const fits = (scale: number) => {
    doc.documentElement.style.setProperty("--s", String(scale));
    const origin = body.getBoundingClientRect().top;
    const tops = new Map<number, number>();
    const bottoms = new Map<number, number>();
    wraps.forEach((element, index) => {
      const rect = element.getBoundingClientRect();
      const group = group_of[index];
      if (!tops.has(group)) tops.set(group, index === 0 ? origin : rect.top);
      bottoms.set(group, Math.max(bottoms.get(group) ?? -Infinity, rect.bottom));
    });
    return [...tops].every(([group, top]) => (bottoms.get(group) ?? top) - top <= page_body_px * fill_target);
  };
  const scale = pick_fill_scale(fits, fill_scale_max);
  doc.documentElement.style.removeProperty("--s");
  return scale;
}

/**
 * 문서 미리보기를 쪽마다 나눠 보이기 (2026-12-11 담당자 지적 — 편집창에는 쪽 나누기가 있는데 미리보기는 한 장으로 이어져 쪽이 바뀌는 것이 안 보였음).
 * 미리보기 틀에 그린 인쇄용 문서에서 쪽이 넘어가는 자리(쪽 나누기·쪽 끝)를 편집창 쪽 표시와 같은 규칙으로 찾아,
 * 쪽마다 문서의 어느 높이(px, 문서 맨 위 기준)부터 어디까지 보일지 돌려준다. top = 위 여백(15mm) 높이
 */
export async function preview_pages(doc: Document): Promise<{ top: number; pages: { from: number; to: number }[] } | null> {
  const view = doc.defaultView;
  const body = doc.querySelector("table.page > tbody > tr > td");
  if (!view || !body) return null;
  await doc.fonts?.ready;
  await Promise.all(Array.from(doc.images).map((image) => image.decode().catch(() => undefined)));
  const scroll = view.scrollY;
  const origin = body.getBoundingClientRect().top;
  const top = origin + scroll;
  const end = body.getBoundingClientRect().bottom - origin;
  const ys = cuts_of(atoms_of(body, origin, view)).map((cut) => cut.y);
  const marks = [0, ...ys, Math.max(end, ys[ys.length - 1] ?? 0)];
  const pages = marks.slice(0, -1).map((from, index) => ({ from: top + from, to: top + Math.min(marks[index + 1], from + page_body_px) }));
  return { top, pages };
}
