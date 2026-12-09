"use client";

// CoA 번역본 내보내기 (브라우저). 새 패키지 없이 같은 데이터로 두 형식을 만든다.
// - Word(.docx): 문서 XML을 직접 만들어 ZIP으로 묶는다 (수정 가능한 Word 문서, 표 유지)
// - PDF: 같은 내용을 인쇄용 화면으로 열고 브라우저 인쇄의 'PDF로 저장'을 쓴다
// 번역본 화면에 나온 내용만 같은 순서·양식으로 넣는다. 제목·정보 표·주의 문구·쪽 아래 한 줄(번역본 표시·검수 전·남은 곳)과
// 브라우저 인쇄 머리글·바닥글(날짜·파일 이름·주소·쪽 번호)도 넣지 않는다 (2026-12-03 담당자 요청)
import { block_image_of, block_ink_of, cell_align_of, image_offset, ink_at, table_align_of, image_place, ink_bounds, ink_path, ink_unit_mm, signature_image_mm, signature_line_drop_mm, signature_text, split_signature_blank, type DocBlock, type InkStroke, type SignatureImage } from "./coa_document";
import type { CoaOriginal, CoaTranslation } from "./coa_storage";
import { write_zip } from "./coa_zip";

export const format_time = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "-");

export type ExportData = { blocks: DocBlock[]; file_base: string; target_lang: string };

/** 파일 이름에 쓸 수 없는 글자를 '_'로 바꾼다. 내보내기 창에서 담당자가 고친 이름에도 같은 규칙을 쓴다 */
export function clean_file_base(name: string) {
  return name
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, "_")
    // Windows는 이름 끝의 점·빈칸을 허용하지 않고, 너무 긴 이름은 저장되지 않는다
    .slice(0, 150)
    .replace(/[. ]+$/, "");
}

export function export_data(original: CoaOriginal, translation: CoaTranslation): ExportData {
  return {
    blocks: translation.blocks,
    // 기본 이름: 보관함에서 바꾼 성적서 이름·번역본 이름이 들어간다. 내보내기 창에서 그때그때 바꿀 수 있다
    file_base: clean_file_base(`${original.title}_${translation.target_lang}_번역본${translation.label ? `_${translation.label}` : ""}`),
    target_lang: translation.target_lang,
  };
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function download_original(original: CoaOriginal) {
  download(original.file, original.file_name);
}

// ---------------- Word (.docx) ----------------

// Word가 열지 못하는 글자(제어문자·짝 없는 서로게이트)는 뺀다. 담당자가 칸에 붙여 넣은 글에 섞여 있으면 문서가 깨진다
const xml_escape = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function run_xml(text: string, options: { bold?: boolean; size?: number; color?: string } = {}) {
  const props = `${options.bold ? "<w:b/>" : ""}${options.color ? `<w:color w:val="${options.color}"/>` : ""}${options.size ? `<w:sz w:val="${options.size}"/>` : ""}`;
  return text
    .split("\n")
    .map((line, index) => `${index ? "<w:r><w:br/></w:r>" : ""}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${xml_escape(line)}</w:t></w:r>`)
    .join("");
}

/** tail: 글 뒤에 붙일 run(문장 끝 그림 등) */
function paragraph_xml(text: string, options: { bold?: boolean; size?: number; color?: string; align?: "center" | "right"; bullet?: boolean; space?: number } = {}, tail = "") {
  const props = `${options.align ? `<w:jc w:val="${options.align}"/>` : ""}<w:spacing w:after="${options.space ?? 80}"/>${options.bullet ? '<w:ind w:left="360" w:hanging="240"/>' : ""}`;
  return `<w:p><w:pPr>${props}</w:pPr>${run_xml(options.bullet ? `• ${text}` : text, options)}${tail}</w:p>`;
}

/** cell_tail(행, 열): 그 표 칸 단락 끝에 붙일 run (그 칸에 그린 펜 그림 등). cell_align(행, 열): 그 칸 정렬(없으면 표 정렬 align) */
function table_xml(rows: { header?: boolean; cells: string[] }[], widths?: number[], align?: "center" | "right", cell_tail?: (row: number, column: number) => string, cell_align?: (row: number, column: number) => "center" | "right" | undefined) {
  const columns = Math.max(1, ...rows.map((row) => row.cells.length));
  const width = Math.floor(9600 / columns);
  const border = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="A3AFC0"/><w:left w:val="single" w:sz="4" w:color="A3AFC0"/><w:bottom w:val="single" w:sz="4" w:color="A3AFC0"/><w:right w:val="single" w:sz="4" w:color="A3AFC0"/><w:insideH w:val="single" w:sz="4" w:color="A3AFC0"/><w:insideV w:val="single" w:sz="4" w:color="A3AFC0"/></w:tblBorders>';
  const grid = `<w:tblGrid>${Array.from({ length: columns }, (_, i) => `<w:gridCol w:w="${widths?.[i] ?? width}"/>`).join("")}</w:tblGrid>`;
  const body = rows
    .map((row, r) => {
      const cells = Array.from({ length: columns }, (_, i) => row.cells[i] ?? "");
      return `<w:tr>${row.header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells
        .map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths?.[i] ?? width}" w:type="dxa"/>${row.header ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>' : ""}</w:tcPr>${paragraph_xml(cell, { bold: row.header, size: 18, space: 0, align: cell_align ? cell_align(r, i) : align }, cell_tail?.(r, i) ?? "")}</w:tc>`)
        .join("")}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${border}<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${body}</w:tbl>${paragraph_xml("", { space: 80 })}`;
}

/** data URL(base64) → 바이트 */
function data_url_bytes(data_url: string) {
  const binary = atob(data_url.slice(data_url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Word 안에 넣을 서명 칸 이미지 (word/media/…, 문서 관계 id) */
type WordMedia = { file: string; rel: string; bytes: Uint8Array };

/** 서명 칸 이미지를 문서 안 그림으로 등록하고 크기(EMU)·그림 XML을 돌려준다 */
function register_image(image: SignatureImage, media: WordMedia[], size?: { width: number; height: number }) {
  const n = media.length + 1;
  const extension = image.data_url.startsWith("data:image/png") ? "png" : "jpeg";
  const rel = `rIdImage${n}`;
  media.push({ file: `media/signature_${n}.${extension}`, rel, bytes: data_url_bytes(image.data_url) });
  const mm = size ?? signature_image_mm(image);
  const cx = Math.round(mm.width * 36000);
  const cy = Math.round(mm.height * 36000);
  const name = `Signature ${n}`;
  const graphic = `<wp:docPr id="${n}" name="${name}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
  return { n, mm, cx, cy, graphic };
}

/** Word 글 단 폭(mm): A4 210 − 좌우 여백 20mm×2 */
const word_column_mm = 170;

/** 떠 있는 그림(글 앞, 글 밀어내지 않음) */
function anchor_run(n: number, cx: number, cy: number, graphic: string, h: { from: string; mm: number }, v: { from: string; mm: number }) {
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251659264 + n}" behindDoc="0" locked="0" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${h.from}"><wp:posOffset>${Math.round(h.mm * 36000)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${v.from}"><wp:posOffset>${Math.round(v.mm * 36000)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${graphic}</wp:anchor></w:drawing></w:r>`;
}

/** 칸 위·아래에 따로 두는 그림 단락 (정렬 반영). 칸 위에 둘 때는 다음 단락(그 칸 글)과 같은 쪽에 붙인다.
 *  끌어 옮긴 그림은 그림 높이만큼 빈 단락을 두고(자리는 그대로) 그 안에서 옮긴 만큼 떠 있는 그림으로 */
function image_xml(image: SignatureImage, media: WordMedia[], above: boolean) {
  const shift = image_offset(image);
  if (shift.x || shift.y) {
    const { n, mm, cx, cy, graphic } = register_image(image, media);
    const base = image.align === "center" ? (word_column_mm - mm.width) / 2 : image.align === "right" ? word_column_mm - mm.width : 0;
    const height = Math.max(1, Math.round(mm.height * 56.7));
    const spacing = above ? `<w:keepNext/><w:spacing w:before="120" w:after="20" w:line="${height}" w:lineRule="exact"/>` : `<w:spacing w:after="240" w:line="${height}" w:lineRule="exact"/>`;
    return `<w:p><w:pPr>${spacing}</w:pPr>${anchor_run(n, cx, cy, graphic, { from: "column", mm: base + shift.x }, { from: "paragraph", mm: shift.y })}</w:p>`;
  }
  const { cx, cy, graphic } = register_image(image, media);
  const jc = image.align ? `<w:jc w:val="${image.align}"/>` : "";
  return `<w:p><w:pPr>${above ? `<w:keepNext/><w:spacing w:before="120" w:after="20"/>` : `<w:spacing w:after="240"/>`}${jc}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>${graphic}</wp:inline></w:drawing></w:r></w:p>`;
}

/** 문장 끝 그림: 글 바로 뒤 같은 단락의 글자처럼 붙은 그림(아래 끝이 글 줄 기준선) — Word에서 문장 끝에 그림을 붙여 넣은 모양 */
function inline_image_run(image: SignatureImage, media: WordMedia[]) {
  const shift = image_offset(image);
  if (shift.x || shift.y) {
    // 옮긴 문장 끝 그림: 글 바로 뒤 글자 자리에서 옮긴 만큼 떠 있는 그림 (아래 끝 = 글 줄 기준선 + 옮긴 세로)
    const { n, mm, cx, cy, graphic } = register_image(image, media);
    return `<w:r><w:t xml:space="preserve"> </w:t></w:r>${anchor_run(n, cx, cy, graphic, { from: "character", mm: shift.x }, { from: "line", mm: word_baseline_mm - mm.height + shift.y })}`;
  }
  const { cx, cy, graphic } = register_image(image, media);
  return `<w:r><w:t xml:space="preserve"> </w:t></w:r><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>${graphic}</wp:inline></w:drawing></w:r>`;
}

/** Word 글 한 줄(11pt) 위 끝에서 기준선까지 대략(mm) — 밑줄 위 그림의 세로 자리 계산용 */
const word_baseline_mm = 3.9;

/**
 * 서명 글의 밑줄(____) 위에 그림을 겹친 단락. 그림은 밑줄 첫 글자에 붙은 떠 있는 그림(글 앞, 글 밀어내지 않음)이고,
 * 아래 끝이 기준선보다 조금 아래로 내려와 밑줄에 걸친다. 그림이 앞 단락을 덮지 않게 단락 위 간격을 그림 높이만큼 둔다
 */
function signature_on_line_xml(text: string, image: SignatureImage, media: WordMedia[], style: { bold?: boolean; size?: number; color?: string } = { color: "53647A" }, align?: "center") {
  const { n, mm, cx, cy, graphic } = register_image(image, media);
  const { before, blank, after } = split_signature_blank(text);
  const shift = image_offset(image);
  const top_mm = word_baseline_mm + signature_line_drop_mm - mm.height + shift.y;
  const room_twips = Math.max(0, Math.round((mm.height - word_baseline_mm) * 56.7));
  const anchor = `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251659264 + n}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="character"><wp:posOffset>${Math.round(shift.x * 36000)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>${Math.round(top_mm * 36000)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${graphic}</wp:anchor></w:drawing></w:r>`;
  return `<w:p><w:pPr>${align ? `<w:jc w:val="${align}"/>` : ""}<w:spacing w:before="${room_twips}" w:after="240"/></w:pPr>${before ? run_xml(before, style) : ""}${anchor}${blank ? run_xml(blank, style) : ""}${after ? run_xml(after, style) : ""}</w:p>`;
}

/** 펜 획을 투명 PNG로 (Word용, mm당 10px, 긴 변 3000px 이하). 그릴 수 없으면 null */
function ink_png(strokes: InkStroke[], unit_mm: number) {
  const box = ink_bounds(strokes);
  if (!box || typeof document === "undefined") return null;
  const width_mm = Math.max(0.5, (box.x1 - box.x0) * unit_mm);
  const height_mm = Math.max(0.5, (box.y1 - box.y0) * unit_mm);
  const px_per_mm = Math.min(10, 3000 / Math.max(width_mm, height_mm));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width_mm * px_per_mm));
  canvas.height = Math.max(1, Math.round(height_mm * px_per_mm));
  const context = canvas.getContext("2d");
  if (!context) return null;
  const scale = unit_mm * px_per_mm;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.translate(-box.x0 * scale, -box.y0 * scale);
  for (const stroke of strokes) {
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width * scale;
    context.stroke(new Path2D(ink_path(stroke.points, scale)));
  }
  return { data_url: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height, width_mm, height_mm, left_mm: box.x0 * unit_mm, top_mm: box.y0 * unit_mm };
}

/**
 * 칸에 펜으로 그린 획 → 그 칸 첫 단락에 붙은 떠 있는 그림(글 앞, 글 밀어내지 않음).
 * 가로는 글 단 왼쪽, 세로는 그 단락 위에서 잰 자리 — 화면에서 그 칸 왼쪽 위에서 잰 자리와 같게 (2026-12-08)
 * in_cell: 표 칸 단락에 붙일 때 — 가로 기준(column)이 그 표 칸이 되고 그림이 표 칸을 따라간다 (PR #44 리뷰)
 */
function ink_anchor_xml(strokes: InkStroke[], media: WordMedia[], in_cell = false) {
  const png = ink_png(strokes, ink_unit_mm.word);
  if (!png) return "";
  const { n, cx, cy, graphic } = register_image({ data_url: png.data_url, width: png.width, height: png.height, name: "ink" }, media, { width: png.width_mm, height: png.height_mm });
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251659264 + n}" behindDoc="0" locked="0" layoutInCell="${in_cell ? 1 : 0}" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${Math.round(png.left_mm * 36000)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${Math.round(png.top_mm * 36000)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${graphic}</wp:anchor></w:drawing></w:r>`;
}

/** 칸 Word XML의 첫 단락에 펜 그림을 붙인다 (표 칸에 붙은 획은 표를 만들 때 그 칸에 따로 넣는다) */
function with_ink_xml(block: DocBlock, xml: string, media: WordMedia[]) {
  const strokes = ink_at(block_ink_of(block), "");
  if (!strokes.length) return xml;
  const at = xml.indexOf("</w:pPr>");
  if (at < 0) return xml;
  const anchor = ink_anchor_xml(strokes, media);
  return xml.slice(0, at + 8) + anchor + xml.slice(at + 8);
}

/** 펜 획 SVG (PDF, 감싼 상자 왼쪽 위 기준) */
function ink_svg(strokes: InkStroke[]) {
  const u = ink_unit_mm.pdf;
  const paths = strokes.map((stroke) => `<path d="${ink_path(stroke.points)}" stroke="${stroke.color}" stroke-width="${stroke.width}"/>`).join("");
  return `<svg class="ink" viewBox="0 0 1 1" style="width:${u}mm;height:${u}mm" aria-hidden="true">${paths}</svg>`;
}

/** 칸 HTML 위에 펜 획을 SVG로 겹친다 (PDF, 칸 왼쪽 위 기준. 표 칸에 붙은 획은 표를 만들 때 그 칸에 따로 넣는다) */
function with_ink_html(block: DocBlock, html: string) {
  const strokes = ink_at(block_ink_of(block), "");
  if (!strokes.length) return html;
  return `<div class="ink_host">${html}${ink_svg(strokes)}</div>`;
}

function blocks_xml(blocks: DocBlock[], lang: string, media: WordMedia[]) {
  const body = (block: DocBlock, tail = "") => {
    if (block.kind === "table") {
      // 표 칸에 그린 펜 획은 그 칸 단락에 (행 높이가 화면과 달라도 같은 칸에 남게, PR #44 리뷰)
      const strokes = block_ink_of(block);
      const cell_tail = (r: number, c: number) => {
        const here = ink_at(strokes, `${r}:${c}`);
        return here.length ? ink_anchor_xml(here, media, true) : "";
      };
      // 칸마다 정렬 (앞 여백을 Backspace로 지워 왼쪽 정렬이 된 칸 등)
      const cell_align = (r: number, c: number) => {
        const cell = block.rows[r]?.cells[c];
        return (cell ? cell_align_of(block, cell) : table_align_of(block)) ?? undefined;
      };
      return table_xml(block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => cell.target) })), undefined, table_align_of(block) ?? undefined, cell_tail, cell_align);
    }
    if (block.kind === "title") return paragraph_xml(block.target, { bold: true, size: 32, align: "center", space: 160 }, tail);
    if (block.kind === "heading") return paragraph_xml(block.target, { bold: true, size: 24, space: 100 }, tail);
    if (block.kind === "bullet") return paragraph_xml(block.target, { bullet: true }, tail);
    return paragraph_xml(block.target, {}, tail);
  };
  const one = (block: DocBlock): string => {
      const image = block_image_of(block);
      // 서명 칸: 담당자가 고친 글, 아니면 번역 언어의 빈 자리 '서명·직인: ____'. 원문 이름표(원본 언어)는 넣지 않는다
      // 서명 칸 이미지(직인·서명)는 고른 자리(밑줄 위 기본·글 위·글 아래)에
      if (block.kind === "signature") {
        const text = signature_text(block.target, lang);
        if (!image) return paragraph_xml(text, { color: "53647A", space: 240 });
        const place = image_place(block, image);
        if (place === "below") return `${paragraph_xml(text, { color: "53647A", space: 60 })}${image_xml(image, media, false)}`;
        if (place === "above") return `${image_xml(image, media, true)}${paragraph_xml(text, { color: "53647A", space: 240 })}`;
        // 문장 끝에: 서명 글 바로 뒤 같은 단락 (2026-12-08)
        if (place === "inline") return paragraph_xml(text, { color: "53647A", space: 240 }, inline_image_run(image, media));
        return signature_on_line_xml(text, image, media);
      }
      // 다른 칸 이미지(로고·인증 마크 등)는 칸 위·아래에 따로 단락으로 (2026-12-08)
      if (!image) return body(block);
      const place = image_place(block, image);
      if (place === "inline") return body(block, inline_image_run(image, media));
      // 다른 글 칸도 밑줄(___) 위에 겹치기 (2026-12-08)
      if (place === "line" && block.kind !== "table") {
        if (block.kind === "title") return signature_on_line_xml(block.target, image, media, { bold: true, size: 32 }, "center");
        if (block.kind === "heading") return signature_on_line_xml(block.target, image, media, { bold: true, size: 24 });
        return signature_on_line_xml(block.kind === "bullet" ? `• ${block.target}` : block.target, image, media, {});
      }
      return place === "above" ? `${image_xml(image, media, true)}${body(block)}` : `${body(block)}${image_xml(image, media, false)}`;
    };
  return blocks.map((block) => with_ink_xml(block, one(block), media)).join("");
}

// 번역 언어별 글꼴·언어 표시: 중국어·일본어 글자를 한국어 글꼴(맑은 고딕)로 찍으면 한자 모양이 그 나라 글자와 달라진다
const east_asia: Record<string, { font: string; lang: string; css: string }> = {
  zh: { font: "Microsoft YaHei", lang: "zh-CN", css: `"Microsoft YaHei", "PingFang SC", "Noto Sans SC", ` },
  ja: { font: "Yu Gothic", lang: "ja-JP", css: `"Yu Gothic", "Meiryo", "Hiragino Sans", "Noto Sans JP", ` },
};
const east_of = (lang: string) => east_asia[lang] ?? { font: "Malgun Gothic", lang: "ko-KR", css: "" };

export function download_docx(data: ExportData) {
  const east = east_of(data.target_lang);
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const font = `<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="${east.font}" w:cs="Arial"/>`;
  // 본문 = 번역본 블록만 (번역본 화면과 같은 순서·양식)
  const media: WordMedia[] = [];
  const body = blocks_xml(data.blocks, data.target_lang, media);
  const media_rels = media.map((item) => `<Relationship Id="${item.rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${item.file}"/>`).join("");
  const files: ({ name: string; text: string } | { name: string; data: Uint8Array })[] = [
    {
      name: "[Content_Types].xml",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: "word/_rels/document.xml.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' + media_rels + "</Relationships>",
    },
    {
      name: "word/styles.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="20"/><w:lang w:val="${data.target_lang}" w:eastAsia="${east.lang}"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    },
    {
      name: "word/document.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    },
    ...media.map((item) => ({ name: `word/${item.file}`, data: item.bytes })),
  ];
  download(new Blob([write_zip(files)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), `${data.file_base}.docx`);
}

// ---------------- PDF (인쇄 화면) ----------------

const html_escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

/** 이미지 정렬(인쇄용 img는 block이라 좌우 여백으로) */
const align_css = (image: SignatureImage) => (image.align === "center" ? ";margin-left:auto;margin-right:auto" : image.align === "right" ? ";margin-left:auto;margin-right:0" : "");
/** 끌어 옮긴 거리 (자리는 그대로 차지하고 그림만 옮겨 그림 — 화면과 같게, 2026-12-08) */
const offset_css = (image: SignatureImage) => {
  const { x, y } = image_offset(image);
  return x || y ? `;transform:translate(${x}mm,${y}mm)` : "";
};

/** 칸 위·아래 이미지 (data URL은 block_image_of에서 png·jpeg base64 모양만 통과 — 따옴표 등이 들어갈 수 없음) */
function image_html(image: SignatureImage, above: boolean) {
  const mm = signature_image_mm(image);
  return `<img class="signature_image${above ? " above" : ""}" src="${image.data_url}" alt="" style="width:${mm.width}mm;height:${mm.height}mm${align_css(image)}${offset_css(image)}">`;
}

/** 글의 첫 밑줄(___) 위에 그림을 겹친 단락 (서명 칸·다른 글 칸 같이) */
function on_line_html(tag: string, class_name: string, text: string, image: SignatureImage) {
  const mm = signature_image_mm(image);
  const { before, blank, after } = split_signature_blank(text);
  return `<${tag} class="${class_name}" style="padding-top:${Math.max(0, mm.height - 3.5)}mm">${html_escape(before)}<span class="signature_blank">${html_escape(blank)}<img class="signature_overlay" src="${image.data_url}" alt="" style="width:${mm.width}mm;height:${mm.height}mm;bottom:-${signature_line_drop_mm - 0.9}mm${offset_css(image)}"></span>${html_escape(after)}</${tag}>`;
}

/** 번역 문서 블록 → HTML (인쇄용, 화면 미리보기와 같은 순서·구조) */
export function blocks_html(blocks: DocBlock[], lang: string) {
  const body = (block: DocBlock, tail = "") => {
    if (block.kind === "table") {
      const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
      const align = table_align_of(block);
      // 표 칸에 그린 펜 획은 그 칸 글 위에 (행 높이가 화면과 달라도 같은 칸에 남게, PR #44 리뷰)
      const strokes = block_ink_of(block);
      const cell_html = (r: number, i: number) => {
        const text = html_escape(block.rows[r].cells[i]?.target ?? "");
        const here = ink_at(strokes, `${r}:${i}`);
        return here.length ? `<div class="ink_host">${text}${ink_svg(here)}</div>` : text;
      };
      return `<table${align ? ` class="align_${align}"` : ""}>${block.rows
        .map((row, r) => `<tr>${Array.from({ length: columns }, (_, i) => {
          const tag = row.header ? "th" : "td";
          // 이 칸만 정렬을 바꾼 경우 (앞 여백을 Backspace로 지워 왼쪽 정렬이 된 칸 등)
          const cell = row.cells[i];
          const own = cell?.align ? ` style="text-align:${cell_align_of(block, cell) ?? "left"}"` : "";
          return `<${tag}${own}>${cell_html(r, i)}</${tag}>`;
        }).join("")}</tr>`)
        .join("")}</table>`;
    }
    if (block.kind === "title") return `<h1>${html_escape(block.target)}${tail}</h1>`;
    if (block.kind === "heading") return `<h2>${html_escape(block.target)}${tail}</h2>`;
    if (block.kind === "bullet") return `<p class="bullet">• ${html_escape(block.target)}${tail}</p>`;
    return `<p>${html_escape(block.target)}${tail}</p>`;
  };
  const one = (block: DocBlock): string => {
      const image = block_image_of(block);
      if (block.kind === "signature") {
        const text = signature_text(block.target, lang);
        if (!image) return `<p class="signature">${html_escape(text)}</p>`;
        const place = image_place(block, image);
        if (place === "below") return `<p class="signature">${html_escape(text)}</p>${image_html(image, false)}`;
        if (place === "above") return `${image_html(image, true)}<p class="signature">${html_escape(text)}</p>`;
        if (place === "inline") {
          const mm = signature_image_mm(image);
          return `<p class="signature">${html_escape(text)} <img class="inline_image" src="${image.data_url}" alt="" style="width:${mm.width}mm;height:${mm.height}mm${offset_css(image)}"></p>`;
        }
        // 밑줄 위에 겹쳐(기본): 밑줄 첫 글자 자리에서 아래 끝이 줄에 걸치게, 위로 올라간 만큼 단락 위를 비운다
        return on_line_html("p", "signature on_line", text, image);
      }
      if (!image) return body(block);
      const place = image_place(block, image);
      if (place === "line" && block.kind !== "table") {
        if (block.kind === "title") return on_line_html("h1", "on_line", block.target, image);
        if (block.kind === "heading") return on_line_html("h2", "on_line", block.target, image);
        return on_line_html("p", block.kind === "bullet" ? "bullet on_line" : "on_line", block.kind === "bullet" ? `• ${block.target}` : block.target, image);
      }
      if (place === "inline") {
        // 문장 끝: 글 바로 뒤 같은 단락, 아래 끝을 글 줄 기준선에
        const mm = signature_image_mm(image);
        return body(block, ` <img class="inline_image" src="${image.data_url}" alt="" style="width:${mm.width}mm;height:${mm.height}mm${offset_css(image)}">`);
      }
      return place === "above" ? `${image_html(image, true)}${body(block)}` : `${body(block)}${image_html(image, false)}`;
    };
  return blocks.map((block) => with_ink_html(block, one(block))).join("");
}

/** PDF로 저장할 인쇄용 문서 (번역본 블록만) */
export function print_html(data: ExportData) {
  // 본문 = 번역본 블록만. 쪽 여백을 0으로 두면 브라우저가 날짜·파일 이름·주소·쪽 번호(머리글·바닥글)를 찍을 자리가 없어 빠진다.
  // 대신 위·아래 여백은 바깥 표의 thead·tfoot(쪽마다 반복되는 빈 칸)으로, 좌우 여백은 본문 안쪽 여백으로 만든다
  const html = `<!doctype html><html lang="${data.target_lang}"><head><meta charset="utf-8"><title>${html_escape(data.file_base)}</title><style>
@page { size: A4; margin: 0; }
body { margin: 0; padding: 0 15mm; font-family: ${east_of(data.target_lang).css}"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans", Arial, sans-serif; color: #182a45; font-size: 10.5pt; line-height: 1.5; }
table.page { width: 100%; margin: 0; border-collapse: collapse; }
table.page > thead > tr > td, table.page > tbody > tr > td, table.page > tfoot > tr > td { padding: 0; border: 0; }
.page_space { height: 15mm; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 10pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 0.6pt solid #a3afc0; padding: 3pt 5pt; text-align: left; vertical-align: top; font-size: 9.5pt; }
table:not(.page) :is(th, td) { white-space: pre-wrap; }
table.align_center th, table.align_center td { text-align: center; }
table.align_right th, table.align_right td { text-align: right; }
th { background: #eef2f7; }
h1 { text-align: center; font-size: 15pt; margin: 6pt 0 8pt; }
h2 { font-size: 11.5pt; margin: 8pt 0 4pt; }
p { margin: 0 0 4pt; white-space: normal; }
.bullet { padding-left: 10pt; }
.signature { color: #53647a; }
.signature_image { display: block; margin: 2pt 0 10pt; page-break-inside: avoid; }
.signature_image.above { margin: 6pt 0 1pt; page-break-after: avoid; break-after: avoid; }
.on_line { page-break-inside: avoid; break-inside: avoid; }
.signature_blank { position: relative; white-space: pre; }
.signature_overlay { position: absolute; left: 0; max-width: none; }
.ink_host { position: relative; }
.ink { position: absolute; left: 0; top: 0; z-index: 1; overflow: visible; fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.inline_image { display: inline-block; vertical-align: baseline; max-width: 100%; }
</style></head><body>
<table class="page"><thead><tr><td><div class="page_space"></div></td></tr></thead><tfoot><tr><td><div class="page_space"></div></td></tr></tfoot><tbody><tr><td>
${blocks_html(data.blocks, data.target_lang)}
</td></tr></tbody></table>
</body></html>`;
  return html;
}

/**
 * PDF 내보내기: 지금 화면 안의 보이지 않는 틀(iframe)에 인쇄용 문서를 넣고 그 틀만 인쇄한다.
 * - 새 탭을 열지 않으므로 인쇄 창이 뜨기 전 빈 탭·문서가 잠깐 보였다 사라지지 않는다.
 * - 인쇄 창은 지금 탭 위에 뜨고, [저장]·[취소]로 닫으면 대시보드는 바로 다시 움직인다
 *   (전에는 새 탭의 인쇄 창이 떠 있는 동안 이어진 대시보드 탭이 멈췄다).
 * - 'PDF로 저장' 파일 이름이 번역본 이름이 되도록 인쇄하는 동안만 탭 제목을 바꿨다가 되돌린다.
 */
export function open_print(data: ExportData) {
  document.getElementById("coa_print_frame")?.remove();
  const frame = document.createElement("iframe");
  frame.id = "coa_print_frame";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // display:none이면 인쇄되지 않는 브라우저가 있어 크기 0으로 화면 밖에 둔다
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
  frame.srcdoc = print_html(data);
  const old_title = document.title;
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    document.title = old_title;
    window.setTimeout(() => frame.remove(), 1000);
  };
  frame.addEventListener("load", () => {
    const view = frame.contentWindow;
    if (!view) return cleanup();
    view.addEventListener("afterprint", cleanup, { once: true });
    document.title = data.file_base;
    view.focus();
    view.print();
    // Chrome·Edge는 인쇄 창을 닫을 때까지 print()가 돌아오지 않는다. 인쇄 창이 없는 환경에서도 제목을 되돌리도록 한 번 더
    cleanup();
  }, { once: true });
  document.body.appendChild(frame);
}
