"use client";

// CoA 번역본 내보내기 (브라우저). 새 패키지 없이 같은 데이터로 두 형식을 만든다.
// - Word(.docx): 문서 XML을 직접 만들어 ZIP으로 묶는다 (수정 가능한 Word 문서, 표 유지)
// - PDF: 같은 내용을 인쇄용 화면으로 열고 브라우저 인쇄의 'PDF로 저장'을 쓴다
// 번역본 화면에 나온 내용만 같은 순서·양식으로 넣는다. 제목·정보 표·주의 문구·쪽 아래 한 줄(번역본 표시·검수 전·남은 곳)과
// 브라우저 인쇄 머리글·바닥글(날짜·파일 이름·주소·쪽 번호)도 넣지 않는다 (2026-12-03 담당자 요청)
import { opened_blocks, with_break_image_room, block_image_of, block_ink_of, body_pt, frame_runs, text_scale_of, bold_label_split, shown_bold, breaks_before, col_widths_of, label_cols_of, font_pt_of, table_spans, text_align_of, text_size_scale, cell_align_of, image_offset, ink_at, table_align_of, image_place, ink_bounds, ink_path, ink_unit_mm, signature_image_mm, signature_line_drop_mm, signature_room_mm, signature_text, space_lines, split_signature_blank, type DocBlock, type InkStroke, type SignatureImage, type TableSpans } from "./coa_document";
import { original_file, type CoaOriginal, type CoaTranslation } from "./coa_storage";
import { write_zip } from "./coa_zip";
import { label_tab_stops, text_em } from "./coa_label_tabs";

export const format_time = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "-");

/** size_scale: 원본 쪽 채우기 배율 (PDF·Word에만, 1 = 그대로). coa_page_lines의 fill_scale로 구한다 */
export type ExportData = { blocks: DocBlock[]; file_base: string; target_lang: string; size_scale?: number };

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
    // 편집 화면에 올릴 때와 같은 정리를 거친다 — 열지 않고 바로 내보내도 화면·미리보기와 같게 (2026-12-12 리뷰 7·재검토 C).
    // 승인 전 문서는 옛 자동 쪽 나누기(원본 쪽 시작)를 빼고, 승인본과 담당자가 넣은 쪽 나누기는 그대로
    blocks: opened_blocks(translation.blocks, translation.status === "approved", translation.target_lang, original.source_text),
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

/** 원본 파일 내려받기 (팀 보관함은 파일을 먼저 받아 온다. 못 받으면 오류) */
export async function download_original(original: CoaOriginal) {
  download(await original_file(original), original.file_name);
}

// ---------------- Word (.docx) ----------------

// Word가 열지 못하는 글자(제어문자·짝 없는 서로게이트)는 뺀다. 담당자가 칸에 붙여 넣은 글에 섞여 있으면 문서가 깨진다
const xml_escape = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * 원본 쪽 채우기 배율 (2026-12-11 담당자 요청 — 원본은 한 쪽을 채우는데 내보낸 번역문은 한 쪽에 한참 못 미침).
 * 편집 화면은 그대로 두고 PDF(미리보기·저장)·Word에서만 글자 크기·단락 간격을 같은 비율로 키운다. 1~fill_scale_max, 이상한 값은 1
 */
export const fill_scale_max = 1.3;
export const clean_fill_scale = (value: number | undefined) => (typeof value === "number" && Number.isFinite(value) ? Math.min(fill_scale_max, Math.max(1, value)) : 1);
const fill_scale_css = (value: number | undefined) => String(Math.round(clean_fill_scale(value) * 1000) / 1000);
/** Word를 만드는 동안만 쓰는 배율 (download_docx가 정하고 끝나면 1로) */
let word_scale = 1;
const word_scaled = (value: number) => Math.round(value * word_scale);
/**
 * 글자 크기(반 pt, 배율 전)의 줄 높이(twips) = 크기 × 배율 × 1.5. Word 글자 크기는 0.5pt 단위로만 적을 수 있어, 반올림한 크기로 줄 높이를 내면
 * 배율이 있을 때 줄마다 PDF보다 0.05mm쯤 높아져 한 쪽에서 2mm가 벌어졌다 (2026-12-12 실제 Word로 잰 값) → 줄 높이는 반올림 전 크기로
 */
const word_line = (half_pt: number) => Math.round(half_pt * word_scale * 15);
/** Word 본문 글자 크기(반 pt): PDF 본문과 같은 9.5pt (2026-12-11 담당자 요청 — 10pt라 줄바꿈 자리가 PDF와 달라 서명·직인 그림이 다른 줄·행에 걸렸음) */
const word_body_half_pt = Math.round(body_pt * 2);

function run_xml(text: string, options: { bold?: boolean; size?: number; color?: string } = {}) {
  const props = `${options.bold ? "<w:b/>" : ""}${options.color ? `<w:color w:val="${options.color}"/>` : ""}${options.size ? `<w:sz w:val="${word_scaled(options.size)}"/>` : ""}`;
  return text
    .split("\n")
    // 탭(이름과 값 사이)은 Word 탭으로 — 글 안의 탭 글자는 Word가 탭으로 보지 않는다
    .map((line, index) => `${index ? "<w:r><w:br/></w:r>" : ""}${line.split("\t").map((part, at) => `${at ? `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:tab/></w:r>` : ""}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${xml_escape(part)}</w:t></w:r>`).join("")}`)
    .join("");
}

/** tail: 글 뒤에 붙일 run(문장 끝 그림 등) */
function paragraph_xml(text: string, options: { bold?: boolean; size?: number; color?: string; align?: "center" | "right"; bullet?: boolean; space?: number; /** 값이 시작할 탭 위치 (twips) */ tab?: number; /** 이름만 굵게 (원본 모양) */ label_bold?: boolean; /** 탭 뒤 글을 오른쪽 끝에 */ tab_right?: boolean } = {}, tail = "") {
  // 줄 높이는 PDF처럼 글자 크기의 1.5배로 고정 (2026-12-11 담당자 요청 — Word는 맑은 고딕 기본 줄 간격이 넓어 서명 그림이 PDF와 다른 줄 자리에 왔음).
  // 글 뒤에 그림을 붙인 단락(tail)은 그림이 잘리지 않게 그대로
  const line = tail ? "" : ` w:line="${word_line(options.size ?? word_body_half_pt)}" w:lineRule="exact"`;
  const props = `${options.tab_right ? `<w:tabs><w:tab w:val="right" w:pos="${word_column_twips}"/></w:tabs>` : options.tab ? `<w:tabs><w:tab w:val="left" w:pos="${word_scaled(options.tab)}"/></w:tabs>` : ""}${options.align ? `<w:jc w:val="${options.align}"/>` : ""}<w:spacing w:after="${word_scaled(options.space ?? 80)}"${line}/>${options.bullet ? '<w:ind w:left="200"/>' : ""}`;
  const shown = options.bullet ? `• ${text}` : text;
  const split = options.label_bold && !options.bold ? bold_label_split(shown) : null;
  const runs = split ? run_xml(split[0], { ...options, bold: true }) + run_xml(split[1], options) : run_xml(shown, options);
  return `<w:p><w:pPr>${props}</w:pPr>${runs}${tail}</w:p>`;
}

/** cell_tail(행, 열): 그 표 칸 단락 끝에 붙일 run (그 칸에 그린 펜 그림 등). cell_align(행, 열): 그 칸 정렬(없으면 표 정렬 align) */
/** 원본 글자 크기(pt, 번역문 본문 9.5pt 기준) → Word 크기(반 pt). Word 본문도 9.5pt라 그대로 (2026-12-11) */
const word_size = (pt: number) => Math.round(pt * 2);

/** 표 선 모양: all 모든 칸 선, horizontal 가로선만, outer 바깥 테두리만, none 선·머리 칸 바탕 없음(Word 원본의 선 없는 표), plain 선·바탕 없음(값 행 아래 옅은 선, 이름 칸 작게) */
type TableLook = "all" | "horizontal" | "outer" | "none" | "plain";
const table_look_of = (block: DocBlock): TableLook => (block.kind !== "table" ? "all" : block.plain ? "plain" : block.borders === "horizontal" || block.borders === "outer" || block.borders === "none" ? block.borders : "all");

/**
 * 표·테두리 상자 아래 간격(PDF와 같은 pt): 높이 1pt 단락 + 나머지는 단락 아래 간격.
 * 간격 전체를 단락 높이로 두면, 표가 쪽 끝에서 끝날 때 그 빈 단락이 다음 쪽 맨 위로 넘어가 글이 4mm 내려갔다 (2026-12-12 실제 Word로 확인).
 * 단락 아래 간격은 쪽 끝에서 Word가 버리므로 PDF(쪽 끝의 여백을 버림)와 같아진다
 */
const gap_xml = (twips: number) => `<w:p><w:pPr><w:spacing w:before="0" w:after="${Math.max(0, word_scaled(twips) - 20)}" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;

/** 낱말 안에서도 줄이 바뀌는 글자 (한글·한자·가나·전각) */
const breaks_anywhere = /(?<=[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef])|(?=[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef])/;

/**
 * 열 넓이를 정하지 않은 표의 열 넓이(%). PDF는 브라우저가 글 양에 따라 열을 나누는데(자동 표 배치) Word는 똑같이 나눠서,
 * 긴 칸이 Word에서만 두 줄이 되어 행 높이가 달라지고 표 위 서명·직인 그림이 다른 행에 걸렸다 (2026-12-11 담당자 요청).
 * 브라우저와 같은 방식으로 계산: 열마다 가장 좁게(가장 긴 낱말)·가장 넓게(가장 긴 줄) 필요한 폭을 재고,
 * 다 들어가면 넓게 필요한 폭 비율로, 모자라면 좁게 필요한 폭에 남는 폭을 (넓게 − 좁게) 비율로 나눈다. 합친 칸은 재지 않는다.
 */
export function auto_col_pct(rows: { header?: boolean; cells: string[] }[], columns: number, look: { body_pt: number; head_pt: number; pad_pt: number; avail_pt: number; spans?: TableSpans }, family = '"Malgun Gothic", sans-serif') {
  const narrow = Array.from({ length: columns }, () => 0);
  const wide = Array.from({ length: columns }, () => 0);
  rows.forEach((row, r) =>
    row.cells.forEach((text, c) => {
      const key = `${r}:${c}`;
      if (c >= columns || look.spans?.hidden.has(key) || (look.spans?.spans.get(key)?.cols ?? 1) > 1) return;
      const pt = row.header ? look.head_pt : look.body_pt;
      for (const line of (text ?? "").split("\n")) {
        wide[c] = Math.max(wide[c], text_em(line, family, !!row.header) * pt);
        for (const word of line.split(/[ \t]+/)) for (const piece of word.split(breaks_anywhere)) if (piece) narrow[c] = Math.max(narrow[c], text_em(piece, family, !!row.header) * pt);
      }
    }),
  );
  const sum = (list: number[]) => list.reduce((total, value) => total + value, 0);
  const low = narrow.map((value) => value + look.pad_pt);
  const high = wide.map((value, i) => Math.max(value, narrow[i]) + look.pad_pt);
  const room = look.avail_pt;
  let widths: number[];
  if (sum(high) <= room) widths = high.map((value) => (value / sum(high)) * room);
  else if (sum(low) <= room) {
    const stretch = sum(high) - sum(low);
    widths = low.map((value, i) => value + ((room - sum(low)) * (high[i] - value)) / (stretch || 1));
  } else widths = low.map((value) => (value / sum(low)) * room);
  return widths.map((value) => (value / room) * 100);
}

/**
 * Word 표. widths_pct: 열 넓이(%), spans: 합친 칸(가로는 gridSpan, 세로는 vMerge — 2026-12-10 담당자 요청), size: 본문 칸 글자 크기(반 pt)
 */
function table_xml(rows: { header?: boolean; cells: string[] }[], options: { widths_pct?: number[] | null; align?: "center" | "right"; cell_tail?: (row: number, column: number) => string; cell_align?: (row: number, column: number) => "center" | "right" | undefined; look?: TableLook; spans?: TableSpans; size?: number; label_cols?: boolean[] | null } = {}) {
  // 행이 없는 표는 넣지 않는다 (w:tr 없는 w:tbl은 Word가 손상 파일로 볼 수 있음, 2026-12-11 무작위 시험)
  if (!rows.length) return "";
  const { align, cell_tail, cell_align, spans } = options;
  const look = options.look ?? "all";
  const plain = look === "plain";
  const columns = Math.max(1, ...rows.map((row) => row.cells.length));
  // 글자 크기: PDF 표 글자와 같게(9.5pt, 선 없는 표 값 10.5pt·이름 8.5pt) — 행 높이·줄바꿈이 PDF와 같아 표 위 그림이 같은 행에 오게
  // (2026-12-11 담당자 요청 — 전에는 9pt·칸 위아래 여백 0이라 Word 행이 PDF보다 낮았음). 원본 크기를 받았으면 그 크기, 선 없는 표 이름은 그 0.85배
  const body_size = options.size ?? (plain ? 21 : 19);
  const head_size = plain ? Math.round((body_size * 17) / 21) : body_size;
  // 열 넓이: 받은 값, 없으면 PDF(브라우저)가 글 양에 따라 나누는 것과 같게 계산. 칸 좌우 여백은 PDF와 같은 5pt씩(+선), 선 없는 표는 오른쪽 8pt
  const pct = options.widths_pct ?? auto_col_pct(rows, columns, { body_pt: (body_size / 2) * word_scale, head_pt: (head_size / 2) * word_scale, pad_pt: plain ? 8 : 10.6, avail_pt: word_table_width / 20, spans });
  const widths = Array.from({ length: columns }, (_, i) => Math.round(((pct[i] ?? 100 / columns) / 100) * word_table_width));
  const span_width = (from: number, count: number) => widths.slice(from, from + count).reduce((total, value) => total + value, 0);
  const sides = plain || look === "none" ? [] : look === "horizontal" ? ["top", "bottom", "insideH"] : look === "outer" ? ["top", "left", "bottom", "right"] : ["top", "left", "bottom", "right", "insideH", "insideV"];
  const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => (sides.includes(side) ? `<w:${side} w:val="single" w:sz="6" w:color="A3AFC0"/>` : `<w:${side} w:val="nil"/>`)).join("")}</w:tblBorders>`;
  const grid = `<w:tblGrid>${widths.map((value) => `<w:gridCol w:w="${value}"/>`).join("")}</w:tblGrid>`;
  // 선 없는 표: 머리 칸 바탕 없이 값 행 아래에만 옅은 선 (원본의 '이름 위·값 아래' 항목 칸). 이름 칸은 PDF처럼 아래 여백 없이
  const cell_props = (width: number, cols: number) =>
    `<w:tcW w:w="${width}" w:type="dxa"/>${cols > 1 ? `<w:gridSpan w:val="${cols}"/>` : ""}`;
  // 이름표 열의 칸(label)은 머리 행과 같은 바탕·굵기 (2026-12-13 담당자 요청)
  const labels = plain || look === "none" ? null : options.label_cols;
  const cell_look = (header: boolean | undefined, label = false) => (plain ? (header ? '<w:tcMar><w:bottom w:w="0" w:type="dxa"/></w:tcMar>' : `<w:tcBorders><w:bottom w:val="single" w:sz="6" w:color="E3E7ED"/></w:tcBorders><w:tcMar><w:bottom w:w="${word_scaled(60) + 15}" w:type="dxa"/></w:tcMar>`) : (header || label) && look !== "none" ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>' : "");
  const body = rows
    .map((row, r) => {
      let cells = "";
      for (let c = 0; c < columns; c += 1) {
        const key = `${r}:${c}`;
        const label = !row.header && Boolean(labels?.[c]);
        if (spans?.hidden.has(key)) {
          // 세로로 합친 칸의 아래쪽 행: 합친 칸 맨 왼쪽 열에만 '이어짐' 칸 (가로 폭은 합친 칸과 같게)
          const [r0, c0] = spans.origin.get(key) ?? [r, c];
          const span = spans.spans.get(`${r0}:${c0}`);
          if (r0 < r && c0 === c && span) cells += `<w:tc><w:tcPr>${cell_props(span_width(c, span.cols), span.cols)}<w:vMerge/>${cell_look(row.header, label)}</w:tcPr><w:p/></w:tc>`;
          continue;
        }
        const span = spans?.spans.get(key);
        const cols = span?.cols ?? 1;
        const merge_down = span && span.rows > 1 ? '<w:vMerge w:val="restart"/>' : "";
        cells += `<w:tc><w:tcPr>${cell_props(span_width(c, cols), cols)}${merge_down}${cell_look(row.header, label)}</w:tcPr>${paragraph_xml(row.cells[c] ?? "", { bold: row.header || label, size: row.header ? head_size : body_size, space: 0, align: cell_align ? cell_align(r, c) : align }, cell_tail?.(r, c) ?? "")}</w:tc>`;
      }
      // 머리 행을 다음 쪽에 되풀이하지 않는다 (2026-12-12 — PDF·미리보기는 되풀이하지 않아, 표가 쪽을 넘으면 Word만 한 행씩 밀렸음)
      return `<w:tr>${cells}</w:tr>`;
    })
    .join("");
  // 칸 위아래 여백: PDF 칸 여백 3pt와 같게
  const pad = `<w:top w:w="${word_scaled(60)}" w:type="dxa"/><w:bottom w:w="${word_scaled(60)}" w:type="dxa"/>`;
  const margins = plain ? `<w:tblCellMar>${pad}<w:left w:w="0" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar>` : `<w:tblCellMar>${pad}<w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar>`;
  // 정한 열 넓이를 Word가 글 양에 따라 바꾸지 않게 고정. 표 아래 간격은 PDF와 같은 10pt
  const fixed = '<w:tblLayout w:type="fixed"/>';
  return `<w:tbl><w:tblPr><w:tblW w:w="${word_table_width}" w:type="dxa"/>${border}${fixed}${margins}</w:tblPr>${grid}${body}</w:tbl>${gap_xml(200)}`;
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

/** Word 글 단 폭(mm): A4 210 − 좌우 여백 15mm×2 */
// PDF와 같은 쪽 여백 15mm (2026-12-11 담당자 지적 — Word만 20mm라 글 자리가 가로·세로 1cm 좁아, PDF에서 한 쪽인 번역본이 Word에서 2쪽이 됐음)
const word_margin_twips = 850;
const word_column_mm = 180;
/** 같은 폭(twips, A4 11906 − 좌우 여백 850×2) — 오른쪽 끝 탭 자리 */
const word_column_twips = 11906 - word_margin_twips * 2;

/** 떠 있는 그림(글 앞, 글 밀어내지 않음) */
function anchor_run(n: number, cx: number, cy: number, graphic: string, h: { from: string; mm: number }, v: { from: string; mm: number }, wrap: "none" | "topAndBottom" = "none", in_cell = false) {
  return `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251659264 + n}" behindDoc="0" locked="0" layoutInCell="${in_cell ? 1 : 0}" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="${h.from}"><wp:posOffset>${Math.round(h.mm * 36000)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${v.from}"><wp:posOffset>${Math.round(v.mm * 36000)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/>${wrap === "topAndBottom" ? "<wp:wrapTopAndBottom/>" : "<wp:wrapNone/>"}${graphic}</wp:anchor></w:drawing></w:r>`;
}

/** 칸 위·아래에 따로 두는 그림 단락 (정렬 반영). 칸 위에 둘 때는 다음 단락(그 칸 글)과 같은 쪽에 붙인다.
 *  끌어 옮긴 그림은 그림 높이만큼 빈 단락을 두고(자리는 그대로) 그 안에서 옮긴 만큼 떠 있는 그림으로 */
function image_xml(image: SignatureImage, media: WordMedia[], above: boolean) {
  // 글자처럼 넣은 그림은 Word가 줄 높이에 글꼴의 아래 여백을 더해 PDF보다 단락이 높아진다 (2026-12-12 — 실제 Word로 재 보니 그림마다 1mm쯤).
  // 그림 높이만큼의 단락(줄 높이 고정)에 떠 있는 그림을 두면 높이가 PDF와 같다. 위 간격은 blocks_xml이 앞 칸과의 간격으로 넣는다
  const shift = image_offset(image);
  const { n, mm, cx, cy, graphic } = register_image(image, media);
  const base = image.align === "center" ? (word_column_mm - mm.width) / 2 : image.align === "right" ? word_column_mm - mm.width : 0;
  const height = Math.max(1, Math.round(mm.height * 56.7));
  const spacing = above ? `<w:keepNext/><w:spacing w:after="20" w:line="${height}" w:lineRule="exact"/>` : `<w:spacing w:after="200" w:line="${height}" w:lineRule="exact"/>`;
  return `<w:p><w:pPr>${spacing}</w:pPr>${anchor_run(n, cx, cy, graphic, { from: "column", mm: base + shift.x }, { from: "paragraph", mm: shift.y })}</w:p>`;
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

/** Word 글 한 줄(11pt) 위 끝에서 기준선까지 대략(mm) — 문장 끝 그림의 세로 자리 계산용 */
const word_baseline_mm = 3.9;
/** 줄 높이를 1.5배로 고정한 본문(9.5pt) 줄의 위 끝에서 기준선까지(mm) — 밑줄 위 그림의 세로 자리 계산용. 실제 Word로 재서 맞춘 값 (2026-12-12) */
const word_line_base_mm = 3.9;

/**
 * 서명 글의 밑줄(____) 위에 그림을 겹친 단락. 그림은 밑줄 첫 글자에 붙은 떠 있는 그림(글 앞, 글 밀어내지 않음)이고,
 * 아래 끝이 기준선보다 조금 아래로 내려와 밑줄에 걸친다. 그림이 앞 단락을 덮지 않게 단락 위 간격을 그림 높이만큼 둔다
 */
function signature_on_line_xml(text: string, image: SignatureImage, media: WordMedia[], style: { bold?: boolean; size?: number; color?: string } = { color: "53647A" }, align?: "center") {
  const { n, mm, cx, cy, graphic } = register_image(image, media);
  const { before, blank, after } = split_signature_blank(text);
  const shift = image_offset(image);
  // 줄 높이는 다른 단락처럼 글자 크기의 1.5배로 고정하고, 그림이 올라갈 자리는 앞에 따로 둔 빈 단락으로 만든다 (2026-12-12 — 단락 위 간격으로 두면
  // Word가 그림 세로 기준(줄)을 간격 위에서부터 재서 그림이 PDF보다 5mm쯤 위로 갔고, 줄 높이·아래 간격도 PDF와 달랐음)
  const half_pt = word_scaled(style.size ?? word_body_half_pt);
  const top_mm = (word_line_base_mm * half_pt) / word_body_half_pt + signature_line_drop_mm - mm.height + shift.y;
  const room = Math.round(signature_room_mm(image) * 56.7);
  const anchor = `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${251659264 + n}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="character"><wp:posOffset>${Math.round(shift.x * 36000)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>${Math.round(top_mm * 36000)}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${graphic}</wp:anchor></w:drawing></w:r>`;
  const room_xml = room > 0 ? `<w:p><w:pPr><w:keepNext/><w:spacing w:before="0" w:after="0" w:line="${room}" w:lineRule="exact"/></w:pPr></w:p>` : "";
  return `${room_xml}<w:p><w:pPr>${align ? `<w:jc w:val="${align}"/>` : ""}<w:spacing w:after="${word_scaled(80)}" w:line="${word_line(style.size ?? word_body_half_pt)}" w:lineRule="exact"/></w:pPr>${before ? run_xml(before, style) : ""}${anchor}${blank ? run_xml(blank, style) : ""}${after ? run_xml(after, style) : ""}</w:p>`;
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

/** 떠 있는 이미지(free): 붙은 칸 첫 단락에 붙은 떠 있는 그림 — 펜 획과 같은 기준(가로 글 단 왼쪽, 세로 그 단락 위) */
// 원본 쪽 채우기 배율(word_scale)로 글이 커지면 그림 크기·자리도 같이 (2026-12-11 담당자 지적 — 글만 커져 서명이 서명 줄에서 벗어났음)
// down_mm: 그림을 단락 맨 위가 아니라 그 단락의 아래쪽 줄에 붙일 때, 그 줄이 단락 위에서 내려온 거리(배율 적용 뒤 mm) — 세로 기준이 그 줄이 된다
function free_image_xml(image: SignatureImage, media: WordMedia[], down_mm?: number) {
  const mm = signature_image_mm(image);
  const unit = word_scale;
  const { n, cx, cy, graphic } = register_image(image, media, { width: mm.width * unit, height: mm.height * unit });
  const { x, y } = image_offset(image);
  return anchor_run(n, cx, cy, graphic, { from: "column", mm: x * unit }, down_mm === undefined ? { from: "paragraph", mm: y * unit } : { from: "line", mm: y * unit - down_mm });
}

/**
 * 여러 줄(Enter로 줄을 띄운 글)인 단락에 떠 있는 그림을 붙일 줄: 그림 위 끝이 걸친 줄 (0 = 첫 줄).
 * 단락 맨 위에만 붙이면, 단락이 다음 쪽까지 이어질 때 Word가 앞쪽 종이에서 자리를 재서 그림이 종이 밖으로 나가 보이지 않았다
 * (2026-12-12 담당자 화면 — Enter로 길게 띄운 칸의 2쪽 부분에 놓은 이미지가 Word에서 사라짐). 줄 높이는 고정(글자 크기 × 1.5)이라 줄 번호로 자리를 안다
 */
function free_image_line(target: string, y_mm: number, line_twips: number) {
  const lines = target.split("\n").length;
  if (lines < 2 || y_mm <= 0) return 0;
  return Math.min(lines - 1, Math.floor((y_mm * word_scale * 56.7) / line_twips));
}

/**
 * 표 행마다 위 끝 높이(pt) = grow × 배율 + fixed. PDF 인쇄용 문서와 같은 계산: 줄 수 × 글자 크기 × 1.5 + 칸 위아래 여백(배율을 따름) + 선(화면 1점 = 0.75pt, 고정 — 실제 PDF에서 잰 행 간격 21pt).
 * 칸 글이 저절로 줄바꿈된 행은 한 줄로 세어 실제보다 낮게 본다
 */
function table_row_tops(block: Extract<DocBlock, { kind: "table" }>) {
  const plain = table_look_of(block) === "plain";
  const pt = font_pt_of(block);
  const tops: { grow: number; fixed: number }[] = [];
  let grow = 0;
  let fixed = 0;
  for (const row of block.rows) {
    tops.push({ grow, fixed });
    const lines = Math.max(1, ...row.cells.map((cell) => (cell.target ?? "").split("\n").length));
    const font = pt ? (plain && row.header ? pt * 0.85 : pt) : plain ? (row.header ? 8.5 : 10.5) : 9.5;
    grow += lines * font * 1.5 + (plain && row.header ? 3 : 6);
    fixed += plain && row.header ? 0 : 0.75;
  }
  return { plain, tops };
}
/** 그림 위 끝(칸 위에서 y mm, 배율 1 기준)이 걸친 행 */
const table_row_at = (tops: { grow: number; fixed: number }[], y_mm: number) => Math.max(0, tops.findLastIndex((top) => ((top.grow + top.fixed) * 25.4) / 72 <= y_mm));

/**
 * 표에 붙은 떠 있는 그림: 그림 위 끝이 걸친 행의 첫 칸 단락에 붙인다 (PR 리뷰 2026-12-12 — 표 앞 단락에만 붙여, 표가 다음 쪽으로 이어지면
 * Word가 앞쪽 종이에서 자리를 재 그림이 사라졌음). 행 높이는 PDF와 같은 계산(줄 수 × 글자 크기 × 1.5 + 칸 위아래 여백 + 선)으로 어림한다 —
 * 칸 글이 저절로 줄바꿈된 행은 실제보다 낮게 보아 그림이 한두 행 아래에 붙을 수 있다(그래도 같은 쪽 근처에 보인다). 붙일 단락을 못 찾으면 ""
 */
function table_free_image_xml(block: Extract<DocBlock, { kind: "table" }>, xml: string, image: SignatureImage, media: WordMedia[]) {
  const { plain, tops } = table_row_tops(block);
  const { x, y } = image_offset(image);
  const at = table_row_at(tops, y);
  if (!at) return "";
  const rows = [...xml.matchAll(/<w:tr>/g)];
  const from = rows[at]?.index;
  if (from === undefined) return "";
  const spot = xml.indexOf("</w:pPr>", from);
  const end = xml.indexOf("</w:tr>", from);
  if (spot < 0 || spot > end) return "";
  const mm = signature_image_mm(image);
  const { n, cx, cy, graphic } = register_image(image, media, { width: mm.width * word_scale, height: mm.height * word_scale });
  const pt_mm = 25.4 / 72;
  // 칸 안 기준: 가로는 칸 글 왼쪽 끝(표 왼쪽 + 칸 왼쪽 여백 5pt·선)에서, 세로는 그 행 첫 칸 단락(칸 위 여백 3pt 아래)에서
  const anchor = anchor_run(n, cx, cy, graphic, { from: "column", mm: x * word_scale - (plain ? 0 : 5.3 * pt_mm) }, { from: "paragraph", mm: y * word_scale - (tops[at].grow * word_scale + tops[at].fixed + 3 * word_scale) * pt_mm }, "none", true);
  return xml.slice(0, spot + 8) + anchor + xml.slice(spot + 8);
}

/** 칸 Word XML의 첫 단락 머리에 떠 있는 그림을 붙인다 */
function with_anchor_xml(xml: string, anchor: string) {
  // 표로 시작하는 칸: 표 바로 앞 높이 1pt 단락에 붙인다 (2026-12-11 — 표 첫 칸 단락에 붙이면 Word가 세로 자리를 따르지 않아 그림이 표 맨 위로 갔음)
  if (xml.startsWith("<w:tbl>") && anchor) return `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${anchor}</w:p>${xml}`;
  const at = xml.indexOf("</w:pPr>");
  if (at < 0 || !anchor) return xml;
  return xml.slice(0, at + 8) + anchor + xml.slice(at + 8);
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

export function blocks_xml(stored: DocBlock[], lang: string, media: WordMedia[]) {
  const blocks = with_break_image_room(stored);
  const word_stops = label_tab_stops(blocks, '"Malgun Gothic", sans-serif');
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
      const pt = font_pt_of(block);
      return table_xml(block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => cell.target) })), { widths_pct: col_widths_of(block), label_cols: label_cols_of(block), align: table_align_of(block) ?? undefined, cell_tail, cell_align, look: table_look_of(block), spans: table_spans(block), ...(pt ? { size: word_size(pt) } : {}) });
    }
    // 원본 줄 정렬·글자 크기 (2026-12-10 담당자 요청)
    const align = text_align_of(block);
    const pt = font_pt_of(block);
    const jc = align === "center" || align === "right" ? align : undefined;
    if (block.kind === "title") return paragraph_xml(block.target, { bold: true, size: pt ? word_size(pt) : 30, align: align === "left" ? undefined : (jc ?? "center"), space: 160 }, tail);
    if (block.kind === "heading") return paragraph_xml(block.target, { bold: true, size: pt ? word_size(pt) : 23, align: jc, space: 80 }, tail);
    // 원본 글 굵기·크기 (AI가 원본을 보고 알려 준 것): 본문 9.5pt = sz 19
    const look = { ...(shown_bold(block) === "all" ? { bold: true } : shown_bold(block) === "label" ? { label_bold: true } : {}), ...(pt ? { size: word_size(pt) } : block.size ? { size: Math.round(word_body_half_pt * text_size_scale[block.size]) } : {}), ...(jc ? { align: jc } : {}) };
    if (block.kind === "bullet") return paragraph_xml(block.target, { bullet: true, ...look }, tail);
    // 글 없는 단락은 PDF에서 높이가 0이다 (그림만 붙은 빈 칸 등) → 높이 1pt 단락 (2026-12-12 — Word만 한 줄을 차지해 아래 글이 6mm 밀렸음)
    if (block.kind === "paragraph" && !block.target && !tail) return word_thin_xml;
    // '이름<탭>값' 줄 묶음은 값을 같은 탭 위치에 (본문 9.5pt: 1em = 190 twips)
    const stop = word_stops.get(block.id);
    return paragraph_xml(block.target, { ...(block.tab_right ? { tab_right: true } : stop ? { tab: stop * word_body_half_pt * 10 } : {}), ...look }, tail);
  };
  // 글자처럼 넣은 그림이 있는 줄은 Word가 PDF보다 1mm쯤 높게 잡는다(글꼴의 줄 아래 여백) → 그만큼 단락 아래 간격을 줄인다 (2026-12-12, 실제 Word로 잰 값)
  const inline_tight = (xml: string, image: SignatureImage) => {
    const shift = image_offset(image);
    const at = xml.lastIndexOf('w:after="');
    if (shift.x || shift.y || at < 0) return xml;
    const end = xml.indexOf('"', at + 9);
    return `${xml.slice(0, at + 9)}${Math.max(0, Number(xml.slice(at + 9, end)) - inline_extra_twips)}${xml.slice(end)}`;
  };
  const one = (block: DocBlock): string => {
      const image = block_image_of(block);
      // 떠 있는 이미지: 칸은 이미지 없이, 그림은 그 칸 첫 단락에 붙여 띄운다
      if (image && image_place(block, image) === "free") {
        const xml = one({ ...block, image: undefined });
        if (block.kind === "table") return table_free_image_xml(block, xml, image, media) || with_anchor_xml(xml, free_image_xml(image, media));
        // 여러 줄 단락(제목·문단·글머리표·서명 줄): 그림이 놓인 줄에 붙인다. 줄 높이는 그 단락에 적힌 고정 줄 높이 —
        // 글자 크기를 따로 정한 단락도 같은 방식 (PR 리뷰 2026-12-12 — 크기를 정한 단락은 맨 위에 붙여, 다음 쪽으로 이어지면 Word에서 그림이 사라졌음)
        const own_line = /^<w:p><w:pPr>(?:(?!<\/w:pPr>).)*w:line="(\d+)" w:lineRule="exact"/.exec(xml);
        const line_twips = own_line ? Number(own_line[1]) : word_line(word_body_half_pt);
        const at = own_line ? free_image_line(block.kind === "signature" ? signature_text(block.target, lang) : block.target, image_offset(image).y, line_twips) : 0;
        const breaks = at ? [...xml.matchAll(/<w:r><w:br\/><\/w:r>/g)] : [];
        const spot = breaks[at - 1];
        if (!spot || spot.index === undefined || !xml.startsWith("<w:p>") || xml.indexOf("</w:p>") !== xml.length - 6) return with_anchor_xml(xml, free_image_xml(image, media));
        const cut = spot.index + spot[0].length;
        return xml.slice(0, cut) + free_image_xml(image, media, (at * line_twips) / 56.7) + xml.slice(cut);
      }
      // 서명 칸: 담당자가 고친 글, 아니면 번역 언어의 빈 자리 '서명·직인: ____'. 원문 이름표(원본 언어)는 넣지 않는다
      // 서명 칸 이미지(직인·서명)는 고른 자리(밑줄 위 기본·글 위·글 아래)에
      if (block.kind === "signature") {
        const text = signature_text(block.target, lang);
        // 줄 아래 간격은 PDF(4pt)와 같게 (2026-12-11 — 12pt라 Word에서만 아래 줄이 내려가 그림이 다른 줄에 걸렸음)
        if (!image) return paragraph_xml(text, { color: "53647A" });
        const place = image_place(block, image);
        if (place === "below") return `${paragraph_xml(text, { color: "53647A" })}${image_xml(image, media, false)}`;
        if (place === "above") return `${image_xml(image, media, true)}${paragraph_xml(text, { color: "53647A" })}`;
        // 문장 끝에: 서명 글 바로 뒤 같은 단락 (2026-12-08)
        if (place === "inline") return inline_tight(paragraph_xml(text, { color: "53647A" }, inline_image_run(image, media)), image);
        return signature_on_line_xml(text, image, media);
      }
      // 다른 칸 이미지(로고·인증 마크 등)는 칸 위·아래에 따로 단락으로 (2026-12-08)
      if (!image) return body(block);
      const place = image_place(block, image);
      if (place === "inline") return inline_tight(body(block, inline_image_run(image, media)), image);
      // 다른 글 칸도 밑줄(___) 위에 겹치기 (2026-12-08)
      if (place === "line" && block.kind !== "table") {
        if (block.kind === "title") return signature_on_line_xml(block.target, image, media, { bold: true, size: 30 }, "center");
        if (block.kind === "heading") return signature_on_line_xml(block.target, image, media, { bold: true, size: 23 });
        return signature_on_line_xml(block.kind === "bullet" ? `• ${block.target}` : block.target, image, media, {});
      }
      return place === "above" ? `${image_xml(image, media, true)}${body(block)}` : `${body(block)}${image_xml(image, media, false)}`;
    };
  // 칸 위 빈 줄(space_before)은 빈 단락으로 (Enter로 띄운 것과 같게)
  // 칸 사이 간격은 PDF(CSS)와 같게: 맞닿은 두 칸의 간격은 앞 칸 아래 여백과 뒤 칸 위 여백 가운데 큰 쪽 하나다(겹침).
  // Word는 둘을 더하므로, 뒤 칸 위 여백이 더 클 때 모자란 만큼만 앞 칸 마지막 단락의 아래 간격에 더한다 (2026-12-12 담당자 요청 — Word도 미리보기와 같게.
  // 실제 Word로 재 보니 소제목 앞이 1.3mm씩 좁았음). 앞 칸 쪽에 두므로 쪽 끝에서 저절로 넘어간 칸은 PDF처럼 새 쪽 맨 위에 붙는다.
  /** 칸 위 여백(twips): 제목 6pt·소제목 8pt·표 4pt(배율 따라), 칸 위 그림 6pt, 가로선 위 5pt(선 단락 1pt를 뺀 값) */
  const kind_top = (block: DocBlock) => {
    const image = block_image_of(block);
    if (image && image_place(block, image) === "above") return 120;
    if (image && image_place(block, image) === "free") return kind_top({ ...block, image: undefined });
    if (block.kind === "table") return block.rows.length ? word_scaled(80) : 0;
    if (block.kind === "paragraph" && !block.target) return 0;
    return block.kind === "title" ? word_scaled(120) : block.kind === "heading" ? word_scaled(160) : 0;
  };
  const top_of = (block: DocBlock) => (block.rule_above ? 100 : kind_top(block));
  /** 칸 아래 여백(twips) — 그 칸의 마지막 단락에 이미 들어 있는 값 */
  const bottom_of = (block: DocBlock) => {
    const image = block_image_of(block);
    if (image && image_place(block, image) === "below") return 200;
    if (block.kind === "table") return block.rows.length ? word_scaled(200) : 0;
    return block.kind === "title" ? word_scaled(160) : word_scaled(80);
  };
  /** xml 마지막 단락의 아래 간격에 더한다 */
  const bump = (xml: string, extra: number) => {
    const at = xml.lastIndexOf('w:after="');
    if (extra <= 0 || at < 0) return xml;
    const end = xml.indexOf('"', at + 9);
    return `${xml.slice(0, at + 9)}${Number(xml.slice(at + 9, end)) + extra}${xml.slice(end)}`;
  };
  const break_run = '<w:r><w:br w:type="page"/></w:r>';
  const gap_raw = (twips: number) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${twips}" w:lineRule="exact"/></w:pPr></w:p>`;
  /** 쪽 맨 위에 오는 칸의 위 여백: 첫 단락의 위 간격으로, 첫 단락에 줄 수 없으면(표·이미 위 간격이 있는 단락) 그 높이의 빈 단락을 앞에 */
  const with_top = (xml: string, top: number) => {
    if (top <= 0) return xml;
    const spacing = xml.startsWith("<w:p><w:pPr>") ? xml.indexOf("<w:spacing ") : -1;
    if (spacing >= 0 && spacing < xml.indexOf("</w:pPr>") && !xml.slice(spacing, xml.indexOf("/>", spacing)).includes("w:before=")) return xml.replace("<w:spacing ", `<w:spacing w:before="${top}" `);
    return gap_raw(top) + xml;
  };
  const piece = (block: DocBlock) => {
      // 원본의 가로 구분선: 높이 1pt 단락의 아래 테두리 (2026-12-10 담당자 요청). 선 아래 간격은 PDF처럼 6pt와 칸 위 여백 가운데 큰 쪽
      const rule = block.rule_above ? `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="0" w:color="C5CCD6"/></w:pBdr><w:spacing w:before="0" w:after="${Math.max(120, kind_top(block))}" w:line="20" w:lineRule="exact"/></w:pPr></w:p>` : "";
      return rule + with_ink_xml(block, one(block), media);
  };
  /**
   * 칸(또는 테두리 상자) 하나를 앞 내용 뒤에 붙인다. top = 그 위 여백, lead = 칸 위 빈 줄, breaks = 쪽 나누기.
   * 쪽 나누기 글자는 앞 칸 마지막 단락의 끝에 넣는다 (2026-12-12 — 전에는 다음 칸 첫 단락 맨 앞이나 따로 둔 1pt 단락에 넣어, 앞쪽이 끝까지 찼을 때
   * 그 단락이 한 쪽 밀려 빈 쪽이 생겼음. 실제 Word로 확인). 단락 설정(pageBreakBefore)은 쓰지 않는다 (2026-12-10 담당자 요청 — 편집 기호를 켜면 검은 점이 뜸).
   * 쪽 나누기 바로 뒤 단락의 위 간격은 Word가 무시하므로 새 쪽 맨 위 여백은 그 높이의 빈 단락으로 둔다. 빈 줄은 새 쪽 맨 위에
   */
  const join = (out: string, xml: string, top: number, lead: string, breaks: boolean, prev_bottom: number | null) => {
    if (breaks) {
      const broken = out.endsWith("</w:p>") ? `${out.slice(0, -6)}${break_run}</w:p>` : `${out}<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>${break_run}</w:p>`;
      return broken + (lead ? bump(lead, top) : top > 0 ? gap_raw(top) : "") + xml;
    }
    if (lead) return out + bump(lead, top) + xml;
    // 문서 첫 칸: 위 여백을 그대로
    if (prev_bottom === null) return with_top(xml, top);
    return bump(out, top - prev_bottom) + xml;
  };
  // 원본 테두리 상자 (2026-12-11 담당자 요청): 이어진 칸을 테두리 있는 한 칸짜리 표 안에. 첫 칸 위 빈 줄·쪽 나누기는 상자 밖에
  const runs = new Map(frame_runs(blocks).map((run) => [run.start, run]));
  let out = "";
  let prev_bottom: number | null = null;
  for (let index = 0; index < blocks.length; index += 1) {
    const run = runs.get(index);
    const first = blocks[index];
    if (!run) {
      out = join(out, piece(first), top_of(first), lead_xml(first), breaks_before(blocks, index), prev_bottom);
      // 글 없는 단락(높이 1pt, 아래 간격 0)은 앞 칸의 아래 여백을 그대로 잇는다
      if (!(first.kind === "paragraph" && !first.target)) prev_bottom = bottom_of(first);
      continue;
    }
    // 상자 안 표는 상자 안쪽 폭에 맞게 줄인다
    word_table_width = word_frame_inner;
    let inner = "";
    try {
      // 상자 안 둘째 칸부터는 칸 위 빈 줄을 넣는다 (PDF와 같게 — 2026-12-11 무작위 시험에서 Word만 빠졌음). 상자는 쪽 나누기에서 나뉘므로 여기엔 쪽 나누기가 없다
      let inner_bottom: number | null = null;
      for (let at = run.start; at <= run.end; at += 1) {
        inner = join(inner, piece(blocks[at]), top_of(blocks[at]), at > run.start ? lead_xml(blocks[at]) : "", false, inner_bottom);
        inner_bottom = bottom_of(blocks[at]);
      }
    } finally {
      word_table_width = word_full_width;
    }
    out = join(out, frame_xml(inner, run.fill), word_scaled(40), lead_xml(first), breaks_before(blocks, index), prev_bottom);
    prev_bottom = word_scaled(160);
    index = run.end;
  }
  return out;
}

/** 글자처럼 넣은 그림이 있는 줄이 Word에서 PDF보다 높아지는 만큼(twips) */
const inline_extra_twips = 28;
/** 글 없이 높이 1pt만 차지하는 단락 (떠 있는 그림을 붙일 자리) */
const word_thin_xml = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>';

/** 칸 위 빈 줄(space_before) → 빈 단락 */
const lead_xml = (block: DocBlock) => `<w:p><w:pPr><w:spacing w:after="0" w:line="${word_line(word_body_half_pt)}" w:lineRule="exact"/></w:pPr></w:p>`.repeat(space_lines(block));

/** Word 표 폭(twips): 글 단 전체, 상자 안(상자 칸 좌우 여백 120씩 + 테두리 뺌) */
const word_full_width = word_column_twips;
const word_frame_inner = word_column_twips - 350;
let word_table_width = word_full_width;

/** 테두리 상자: 한 칸짜리 표 (바탕 회색이면 칸 음영). 칸 안 마지막은 단락이어야 해서 표로 끝나면 빈 단락이 이미 붙어 있다 */
function frame_xml(inner: string, fill: boolean) {
  const border = `<w:tblBorders>${["top", "left", "bottom", "right"].map((side) => `<w:${side} w:val="single" w:sz="6" w:color="4A5A70"/>`).join("")}<w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>`;
  const shade = fill ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF1F5"/>' : "";
  const body = inner.endsWith("</w:p>") ? inner : `${inner}<w:p/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="${word_full_width}" w:type="dxa"/>${border}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${word_scaled(80)}" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="${word_scaled(40)}" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${word_full_width}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${word_full_width}" w:type="dxa"/>${shade}</w:tcPr>${body}</w:tc></w:tr></w:tbl>${gap_xml(160)}`;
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
  word_scale = clean_fill_scale(data.size_scale);
  let body = "";
  try {
    body = blocks_xml(data.blocks, data.target_lang, media);
  } finally {
    word_scale = 1;
  }
  // 크기를 적지 않은 글(본문·빈 줄)은 문서 기본 크기(9.5pt)를 따르므로 기본 크기에도 배율
  const default_size = Math.round(word_body_half_pt * clean_fill_scale(data.size_scale));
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
      // 기본 정렬은 왼쪽으로 적는다 (2026-12-12 담당자 지적 — 적지 않으면 한국어 Word가 양쪽 맞춤으로 열어, 줄바꿈으로 끝나는 줄의 낱말 사이가 벌어졌음. PDF는 왼쪽 맞춤)
      name: "word/styles.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="${default_size}"/><w:lang w:val="${data.target_lang}" w:eastAsia="${east.lang}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:jc w:val="left"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`,
    },
    {
      name: "word/document.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${word_margin_twips}" w:right="${word_margin_twips}" w:bottom="${word_margin_twips}" w:left="${word_margin_twips}" w:header="425" w:footer="425" w:gutter="0"/></w:sectPr></w:body></w:document>`,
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
  return `<${tag} class="${class_name}" style="padding-top:${signature_room_mm(image)}mm">${html_escape(before)}<span class="signature_blank">${html_escape(blank)}<img class="signature_overlay" src="${image.data_url}" alt="" style="width:${mm.width}mm;height:${mm.height}mm;bottom:-${signature_line_drop_mm - 0.9}mm${offset_css(image)}"></span>${html_escape(after)}</${tag}>`;
}

/** 인쇄용 문서 본문 한 줄 높이 (본문은 쪽 틀 표 칸 안이라 9.5pt × 1.5, mm — 배율 --s는 CSS에서 곱한다) */
const print_body_line_mm = (9.5 * 1.5 * 25.4) / 72;

/** 번역 문서 블록 → HTML (인쇄용, 화면 미리보기와 같은 순서·구조) */
export function blocks_html(stored: DocBlock[], lang: string, measure = false) {
  const blocks = with_break_image_room(stored);
  const print_stops = label_tab_stops(blocks, `${east_of(lang).css}"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans", Arial, sans-serif`);
  const body = (block: DocBlock, tail = "") => {
    if (block.kind === "table") {
      // 행이 없는 표는 Word와 같이 넣지 않는다
      if (!block.rows.length) return "";
      const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
      const align = table_align_of(block);
      // 표 칸에 그린 펜 획은 그 칸 글 위에 (행 높이가 화면과 달라도 같은 칸에 남게, PR #44 리뷰)
      const strokes = block_ink_of(block);
      const cell_html = (r: number, i: number) => {
        const text = html_escape(block.rows[r].cells[i]?.target ?? "");
        const here = ink_at(strokes, `${r}:${i}`);
        return here.length ? `<div class="ink_host">${text}${ink_svg(here)}</div>` : text;
      };
      // 선 모양·열 넓이·합친 칸·글자 크기 (원본 모양, 2026-12-10 담당자 요청)
      const look = table_look_of(block);
      const widths = col_widths_of(block);
      const labels = label_cols_of(block);
      const spans = table_spans(block);
      const pt = font_pt_of(block);
      const classes = [...(align ? [`align_${align}`] : []), ...(look === "plain" ? ["plain"] : look === "all" ? [] : [`lines_${look}`]), ...(widths ? ["fixed"] : []), ...(pt ? ["sized"] : [])].join(" ");
      const cols = widths ? `<colgroup>${widths.map((width) => `<col style="width:${width.toFixed(2)}%">`).join("")}</colgroup>` : "";
      return `<table${classes ? ` class="${classes}"` : ""}${pt ? ` style="--cell_pt:calc(${pt}pt * var(--s))"` : ""}>${cols}${block.rows
        .map((row, r) => `<tr>${Array.from({ length: columns }, (_, i) => {
          if (spans.hidden.has(`${r}:${i}`)) return "";
          const tag = row.header ? "th" : "td";
          const label = !row.header && labels?.[i] ? ' class="label"' : "";
          // 이 칸만 정렬을 바꾼 경우 (앞 여백을 Backspace로 지워 왼쪽 정렬이 된 칸, 원본에서 열마다 정렬이 다른 칸 등)
          const cell = row.cells[i];
          const own = cell?.align ? ` style="text-align:${cell_align_of(block, cell) ?? "left"}"` : "";
          const span = spans.spans.get(`${r}:${i}`);
          const merged = span ? `${span.cols > 1 ? ` colspan="${span.cols}"` : ""}${span.rows > 1 ? ` rowspan="${span.rows}"` : ""}` : "";
          return `<${tag}${label}${merged}${own}>${cell_html(r, i)}</${tag}>`;
        }).join("")}</tr>`)
        .join("")}</table>`;
    }
    // 원본 줄 정렬·글자 크기 (2026-12-10 담당자 요청)
    const align = text_align_of(block);
    const pt = font_pt_of(block);
    const place = `${align ? `text-align:${align};` : ""}${pt ? `font-size:calc(${pt}pt * var(--s));` : ""}`;
    if (block.kind === "title") return `<h1${place ? ` style="${place}"` : ""}>${html_escape(block.target)}${tail}</h1>`;
    if (block.kind === "heading") return `<h2${place ? ` style="${place}"` : ""}>${html_escape(block.target)}${tail}</h2>`;
    // 원본 글 굵기·크기 (AI가 원본을 보고 알려 준 것): 줄 전체 굵게·크기는 단락에, 이름만 굵게는 이름을 <b>로
    const look = `${shown_bold(block) === "all" ? "font-weight:700;" : ""}${pt ? "" : block.size ? `font-size:${text_size_scale[block.size]}em;` : ""}${place}`;
    const words = (text: string) => {
      const split = shown_bold(block) === "label" ? bold_label_split(text) : null;
      return split ? `<b>${html_escape(split[0])}</b>${html_escape(split[1])}` : html_escape(text);
    };
    if (block.kind === "bullet") return `<p class="bullet"${look ? ` style="${look}"` : ""}>${words(`• ${block.target}`)}${tail}</p>`;
    // '이름<탭>값' 줄 묶음은 값을 같은 자리에 (탭 폭 = 묶음에서 가장 긴 이름 + 간격)
    // 왼쪽·오른쪽 끝으로 나뉜 줄: 마지막 탭 뒤 글을 오른쪽 끝에 (2026-12-10 담당자 요청)
    if (block.tab_right && block.target.includes("\t")) {
      const at = block.target.lastIndexOf("\t");
      return `<p class="right_line"${look ? ` style="${look}"` : ""}><span>${words(block.target.slice(0, at))}</span><span>${html_escape(block.target.slice(at + 1))}</span>${tail}</p>`;
    }
    const stop = print_stops.get(block.id);
    if (stop) return `<p class="label_line" style="tab-size:${Math.round((stop / text_scale_of(block)) * 1000) / 1000}em;${look}">${words(block.target)}${tail}</p>`;
    return `<p${look ? ` style="${look}"` : ""}>${words(block.target)}${tail}</p>`;
  };
  const one = (block: DocBlock): string => {
      const image = block_image_of(block);
      // 떠 있는 이미지: 칸은 이미지 없이, 그림은 칸 왼쪽 위에서 잰 자리에 (펜 획과 같은 기준)
      if (image && image_place(block, image) === "free") {
        const mm = signature_image_mm(image);
        const { x, y } = image_offset(image);
        // 원본 쪽 채우기 배율(--s)로 글이 커지면 그림 크기·자리도 같이 (2026-12-11 담당자 지적 — 글만 커져 서명이 서명 줄에서 벗어났음)
        // line_y: 글 칸 — 인쇄 직전에 문서 보기와 같은 쪽·자리를 정하고 그 쪽의 줄에 다시 붙인다 (place_free_images)
        const img = (top: number, line_y?: number) => `<img class="free_image"${line_y === undefined ? "" : ` data-y="${Math.round(line_y * 1000) / 1000}" data-x="${Math.round(x * 1000) / 1000}"`} src="${image.data_url}" alt="" style="width:calc(${mm.width}mm * var(--s));height:calc(${mm.height}mm * var(--s));left:calc(${x}mm * var(--s));top:calc(${Math.round(top * 1000) / 1000}mm * var(--s))">`;
        const inner = one({ ...block, image: undefined });
        // 표: 그림 위 끝이 걸친 행의 첫 칸에 붙인다 (PR 리뷰 2026-12-12 — 표가 다음 쪽으로 이어질 때 미리보기·Word와 같은 행에 오게)
        if (block.kind === "table") {
          const { plain, tops } = table_row_tops(block);
          const at = table_row_at(tops, y);
          const rows = at ? [...inner.matchAll(/<tr>/g)] : [];
          const open = rows[at]?.index === undefined ? -1 : inner.indexOf(">", rows[at].index + 4);
          if (open > 0) {
            const pin = `<div class="free_host"><img class="free_image" data-y="${Math.round(y * 1000) / 1000}" data-x="${Math.round(x * 1000) / 1000}" src="${image.data_url}" alt="" style="width:calc(${mm.width}mm * var(--s));height:calc(${mm.height}mm * var(--s));left:calc(${x}mm * var(--s) - ${plain ? 0 : 6.1}pt);top:calc(${y}mm * var(--s) - ${Math.round((tops[at].grow + 3) * 1000) / 1000}pt * var(--s) - ${Math.round(tops[at].fixed * 1000) / 1000}pt)"></div>`;
            return `<div class="ink_host">${inner.slice(0, open + 1)}${pin}${inner.slice(open + 1)}</div>`;
          }
        }
        // 여러 줄 문단: 그림 위 끝이 걸친 줄에 붙인다 (2026-12-12 담당자 지적 — 칸이 다음 쪽으로 이어지면 인쇄는 앞쪽 끝에 남는 자투리 높이만큼
        // 그림을 위에 그려, 미리보기와 서명 줄 대비 그림 자리가 달랐음). 미리보기·Word와 같은 기준 (Word는 free_image_line)
        // 글자 크기를 따로 정한 문단은 그 크기의 줄 높이로 (PR 리뷰 2026-12-12)
        const plain = block.kind === "paragraph" && !text_align_of(block) && !block.tab_right && !print_stops.get(block.id);
        const line_mm = font_pt_of(block) ? (font_pt_of(block)! * 1.5 * 25.4) / 72 : print_body_line_mm * (block.kind !== "table" && block.size ? text_size_scale[block.size] : 1);
        const at = plain && y > 0 ? Math.min(block.target.split("\n").length - 1, Math.floor(y / line_mm)) : 0;
        const parts = at ? inner.split("<br>") : [];
        if (at && parts.length > at) {
          return `<div class="ink_host">${parts.slice(0, at).join("<br>")}<br><span class="free_anchor">${img(y - at * line_mm, y)}</span>${parts.slice(at).join("<br>")}</div>`;
        }
        return `<div class="ink_host">${inner}${img(y, y)}</div>`;
      }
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
      // 글 없는 문단은 그림이 붙었을 때와 같은 상자로 감싼다 (2026-12-12 — 미리보기는 그림을 떼고 그리는데, 상자가 없으면 빈 문단 자리가 인쇄와 1.4mm 달랐음)
      if (!image) return block.kind === "paragraph" && !block.target ? `<div class="ink_host">${body(block)}</div>` : body(block);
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
  // 칸 위 빈 줄(space_before): 한 줄 = 본문 줄 높이(1.5em), 화면과 같은 비율. 쪽 나누기면 다음 쪽 맨 위에 빈 줄을 두고 시작.
  // measure: 쪽 경계 계산용 — 칸마다 data-b로 감싼다 (감싼 div는 여백·테두리가 없어 자리는 같다)
  const parts = blocks.map((block, index) => {
    // 쪽 나누기 뒤 빈 줄은 새 쪽 맨 위에 (2026-12-11 담당자 요청)
    const lead = (breaks_before(blocks, index) ? '<div class="page_break"></div>' : "") + (space_lines(block) ? `<div class="space_lines">${"<div></div>".repeat(space_lines(block))}</div>` : "");
    // 원본의 가로 구분선 (2026-12-10 담당자 요청)
    const html = (block.rule_above ? '<hr class="rule">' : "") + with_ink_html(block, one(block));
    return { lead, html, id: block.id };
  });
  const wrap = (part: (typeof parts)[number], with_lead = true) => {
    const html = (with_lead ? part.lead : "") + part.html;
    return measure ? `<div data-b="${html_escape(part.id)}">${html}</div>` : html;
  };
  // 원본 테두리 상자 (2026-12-11 담당자 요청): 이어진 칸을 한 상자로. 첫 칸 위 쪽 나누기·빈 줄은 상자 밖에
  const runs = new Map(frame_runs(blocks).map((run) => [run.start, run]));
  let out = "";
  for (let index = 0; index < parts.length; index += 1) {
    const run = runs.get(index);
    if (!run) {
      out += wrap(parts[index]);
      continue;
    }
    const inner = parts.slice(run.start, run.end + 1).map((part, at) => wrap(part, at > 0)).join("");
    out += `${parts[index].lead}<div class="frame${run.fill ? " frame_fill" : ""}">${inner}</div>`;
    index = run.end;
  }
  return out;
}

/** PDF로 저장할 인쇄용 문서 (번역본 블록만). measure: 쪽 경계 계산용(칸마다 data-b로 감쌈, 모양은 같음) */
export function print_html(data: ExportData, measure = false) {
  // 본문 = 번역본 블록만. 쪽 여백을 0으로 두면 브라우저가 날짜·파일 이름·주소·쪽 번호(머리글·바닥글)를 찍을 자리가 없어 빠진다.
  // 대신 위·아래 여백은 바깥 표의 thead·tfoot(쪽마다 반복되는 빈 칸)으로, 좌우 여백은 본문 안쪽 여백으로 만든다
  const html = `<!doctype html><html lang="${data.target_lang}"><head><meta charset="utf-8"><title>${html_escape(data.file_base)}</title><style>
@page { size: A4; margin: 0; }
:root { --s: ${fill_scale_css(data.size_scale)}; }
body { margin: 0; padding: 0 15mm; font-family: ${east_of(data.target_lang).css}"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans", Arial, sans-serif; color: #182a45; font-size: calc(10.5pt * var(--s)); line-height: 1.5; }
table.page { width: 100%; margin: 0; border-collapse: collapse; }
table.page > thead > tr > td, table.page > tbody > tr > td, table.page > tfoot > tr > td { padding: 0; border: 0; }
.page_space { height: 15mm; }
table { width: 100%; border-collapse: collapse; margin: calc(4pt * var(--s)) 0 calc(10pt * var(--s)); page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 0.6pt solid #a3afc0; padding: calc(3pt * var(--s)) 5pt; text-align: left; vertical-align: top; font-size: calc(9.5pt * var(--s)); }
table:not(.page) :is(th, td) { white-space: pre-wrap; }
table.align_center th, table.align_center td { text-align: center; }
table.align_right th, table.align_right td { text-align: right; }
th { background: #eef2f7; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
td.label { background: #eef2f7; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1 { text-align: center; font-size: calc(15pt * var(--s)); margin: calc(6pt * var(--s)) 0 calc(8pt * var(--s)); }
h2 { font-size: calc(11.5pt * var(--s)); margin: calc(8pt * var(--s)) 0 calc(4pt * var(--s)); }
/* 편집 칸에서 앞에 넣은 빈칸(문장을 가운데·오른쪽으로 민 것)이 미리보기·PDF에서도 그대로 보이게 — 편집 칸(.doc_para)·Word와 같게 (2026-12-13 담당자 화면) */
p { margin: 0 0 calc(4pt * var(--s)); white-space: pre-wrap; }
h1, h2 { white-space: pre-wrap; }
.bullet { padding-left: 10pt; }
.signature { color: #53647a; white-space: pre-wrap; tab-size: 4; }
.signature_image { display: block; margin: 2pt 0 10pt; page-break-inside: avoid; }
.signature_image.above { margin: 6pt 0 1pt; page-break-after: avoid; break-after: avoid; }
.on_line { page-break-inside: avoid; break-inside: avoid; }
.signature_blank { position: relative; white-space: pre; }
.signature_overlay { position: absolute; left: 0; max-width: none; }
.ink_host { position: relative; }
/* 쪽 넘김을 미리보기·편집 화면의 쪽 계산(coa_page_lines)과 같게 (2026-12-12 담당자 지적 — 미리보기와 인쇄에서 서명 줄 자리가 한 줄 달랐음):
   브라우저 인쇄는 문단의 한 줄만 쪽 끝·쪽 처음에 남지 않게 줄을 더 넘기고(orphans·widows 2), 빈 줄 묶음은 줄 중간에서 자른다.
   쪽 계산은 들어가는 줄까지 두고 나머지 줄을 넘기므로, 인쇄도 한 줄 단위로 넘기게 한다 */
p, h1, h2 { orphans: 1; widows: 1; }
.space_lines { margin: 0; }
.space_lines > div { height: 1.5em; break-inside: avoid; page-break-inside: avoid; }
.label_line { white-space: pre-wrap; }
.right_line { display: flex; justify-content: space-between; gap: 1em; white-space: pre-wrap; }
.page_break { height: 0; margin: 0; break-before: page; page-break-before: always; }
.frame { border: 0.75pt solid #4a5a70; padding: calc(4pt * var(--s)) 8pt calc(2pt * var(--s)); margin: calc(2pt * var(--s)) 0 calc(8pt * var(--s)); }
.frame_fill { background: #eef1f5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
hr.rule { height: 0; margin: 6pt 0; border: 0; border-top: 0.75pt solid #c5ccd6; }
table.plain th, table.plain td { border: 0; background: none; padding: calc(3pt * var(--s)) 8pt calc(3pt * var(--s)) 0; font-size: calc(10.5pt * var(--s)); }
table.plain th { padding-bottom: 0; font-size: calc(8.5pt * var(--s)); font-weight: 700; }
table.plain tr:not(:has(th)) td { border-bottom: 0.6pt solid #e3e7ed; }
table.fixed { table-layout: fixed; }
table.fixed :is(th, td) { overflow-wrap: anywhere; }
table.lines_horizontal th, table.lines_horizontal td { border-left: 0; border-right: 0; }
table.lines_outer { border: 0.6pt solid #a3afc0; }
table.lines_outer th, table.lines_outer td { border: 0; }
table.lines_none th, table.lines_none td { border: 0; background: none; }
table.sized th, table.sized td { font-size: var(--cell_pt); }
table.plain.sized th { font-size: calc(var(--cell_pt) * .85); }
.free_host { position: relative; height: 0; text-align: left; }
.free_anchor { position: relative; display: inline-block; width: 0; height: 0; vertical-align: top; }
.free_image { position: absolute; z-index: 1; max-width: none; margin: 0; }
.ink { position: absolute; left: 0; top: 0; z-index: 1; overflow: visible; fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
.inline_image { display: inline-block; vertical-align: baseline; max-width: 100%; }
</style></head><body>
<table class="page"><thead><tr><td><div class="page_space"></div></td></tr></thead><tfoot><tr><td><div class="page_space"></div></td></tr></tfoot><tbody><tr><td>
${blocks_html(data.blocks, data.target_lang, measure)}
</td></tr></tbody></table>
</body></html>`;
  return html;
}

/**
 * 글 칸에 떠 있는 그림을 문서 보기와 같은 자리에 둔다 (인쇄 직전, 쪽 폭으로 그린 문서에서). 담당자 요구: 문서 보기에서 넣은 서명 자리 = PDF 인쇄 창의 서명 자리.
 * 문서 보기(coa_panes PrintPreview)의 규칙을 그대로 따른다: 칸 위 끝에서 (x, y)mm × 배율, 그림 가운데가 있는 쪽(칸이 걸친 쪽 안)의 본문 안으로 끝에서 6px 안쪽,
 * 종이 폭 안으로. 쪽은 문서 보기와 같은 계산(preview_pages)으로 나눈다.
 * 그렇게 정한 자리를 그 쪽에 있는 줄(자리 위쪽의 가장 가까운 보이는 줄)에 붙여, 인쇄가 쪽을 나눌 때 그림이 그 줄을 따라가게 한다.
 * 고친 일 (2026-12-14 담당자 화면): ① Enter로 나눈 줄만 세어 붙일 줄을 정해, 저절로 넘어간 줄이 있으면 그림이 한 줄 아래로 감
 * ② 재는 틀에 스크롤바가 생겨 줄바꿈이 인쇄와 달라 그림이 옆으로 밀려 쪽 밖으로 넘침(인쇄가 문서 전체를 줄임) ③ 서명 줄이 다음 쪽 첫 줄일 때
 * 문서 보기는 그림을 쪽 위 끝 안쪽으로 밀어 그리는데 PDF는 그러지 않아 1.3mm 차이
 */
export async function place_free_images(doc: Document) {
  const view = doc.defaultView;
  if (!view) return;
  const images = Array.from(doc.querySelectorAll<HTMLImageElement>("img.free_image[data-y]"));
  if (!images.length) return;
  const px_mm = 96 / 25.4;
  const scale = parseFloat(view.getComputedStyle(doc.documentElement).getPropertyValue("--s")) || 1;
  // 재는 동안 스크롤바를 없앤다 (②)
  const root = doc.documentElement;
  const overflow = root.style.overflow;
  root.style.overflow = "hidden";
  // 문서 보기와 같은 쪽 나눔 (coa_page_lines가 이 파일을 불러 쓰므로 여기서는 쓸 때 불러온다)
  const { preview_pages } = await import("./coa_page_lines");
  const pages = (await preview_pages(doc))?.pages ?? [];
  const sheet_at = (y: number) => (pages.length ? Math.max(0, pages.findLastIndex((page) => page.from <= y + 0.5)) : 0);
  // 문서 보기의 상수와 같게: 끝 여백 6px, 쪽 본문 높이(297 − 위아래 15mm), 종이 폭 794px
  const edge = 6;
  const body_px = ((297 - 30) * 96) / 25.4;
  const paper_px = 794;
  for (const image of images) {
    const host = image.closest<HTMLElement>(".ink_host");
    const y = Number(image.dataset.y);
    const x = Number(image.dataset.x);
    if (!host || !Number.isFinite(y) || !Number.isFinite(x)) continue;
    const scroll = view.scrollY;
    const box = host.getBoundingClientRect();
    const host_top = box.top + scroll;
    const own = image.getBoundingClientRect();
    let top = host_top + y * scale * px_mm;
    let sheet = -1;
    if (pages.length) {
      sheet = Math.min(pages.length - 1, Math.max(sheet_at(host_top), Math.min(sheet_at(box.bottom + scroll - 1), sheet_at(top + own.height / 2))));
      const page = pages[sheet];
      top = Math.max(page.from + edge, Math.min(top, page.from + body_px - edge - own.height));
    }
    const left = Math.max(edge, Math.min(box.left + x * scale * px_mm, paper_px - edge - own.width));
    // 붙일 줄: 자리 위쪽(같거나 위)에서 가장 가까운 보이는 줄의 첫 글자. 자리가 첫 줄보다 위면 첫 줄
    // 칸 안 글 전부에서 찾는다 — 문단·제목·서명 칸·양쪽 끝 줄(탭)·표(행마다 첫 글이 있는 칸, 같은 행의 다른 칸은 같은 높이라 건너뜀). 원본이 그림·PDF·Word 어느 것이든 (2026-12-14 담당자 요청)
    // 빈 줄(Enter만 친 줄)도 줄로 센다 — 빈 줄만 이어져 쪽이 넘어가면 그 쪽에는 글자 줄이 없어, 앞 쪽의 글자 줄에 붙여 그림이 앞 쪽으로 올라가거나
    // 두 쪽에 걸쳐 잘렸음 (PR #75 리뷰 2026-12-14, 'QC results' 뒤 빈 줄 10개). 붙일 줄은 그림을 놓을 쪽 안에서만 고른다
    // 인쇄용 문서는 줄바꿈을 <br>로 쓴다: 앞에 글이 없는 <br>(칸 첫머리 또는 <br> 바로 뒤)은 혼자 빈 줄에 놓인다
    const lines: { node: Node; offset: number; top: number }[] = [];
    const range = doc.createRange();
    let line_top = -Infinity;
    const walk = doc.createTreeWalker(host, 4);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      for (let offset = 0; offset < node.length; offset += 1) {
        if (node.data[offset] === "\n") continue;
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.height) continue;
        const at = rect.top + scroll;
        if (at <= line_top + 1) continue;
        line_top = at;
        lines.push({ node, offset, top: at });
      }
    }
    for (const br of Array.from(host.querySelectorAll("br"))) {
      // 앞의 그림 자리 표시(free_anchor)·빈 글 조각은 건너뛰고 본다
      let before = br.previousSibling;
      while (before && ((before instanceof view.HTMLElement && (before.classList.contains("free_anchor") || before.classList.contains("free_image"))) || (before.nodeType === 3 && !before.textContent))) before = before.previousSibling;
      if ((before && before.nodeName !== "BR") || !br.parentNode) continue;
      range.selectNode(br);
      const rect = range.getBoundingClientRect();
      if (!rect.height) continue;
      lines.push({ node: br.parentNode, offset: Array.prototype.indexOf.call(br.parentNode.childNodes, br), top: rect.top + scroll });
    }
    lines.sort((a, b) => a.top - b.top);
    // 그림을 놓을 쪽의 줄 가운데 자리 위쪽(같거나 위)에서 가장 가까운 줄, 없으면 그 쪽 첫 줄. 쪽을 모르면 칸 전체에서
    const own_sheet = lines.filter((line) => sheet < 0 || sheet_at(line.top) === sheet);
    const pool = own_sheet.length ? own_sheet : lines;
    const spot = pool.filter((line) => line.top <= top + 0.5).pop() ?? pool[0];
    // 그림을 그 줄 글 사이에 둔다: 세로는 놓인 줄 자리(top: auto)에서 margin만큼, 가로는 놓인 뒤 잰 기준에서 (줄 안 글자 자리·표 칸과 상관없게)
    const old_wrap = image.parentElement?.classList.contains("free_anchor") || image.parentElement?.classList.contains("free_host") ? image.parentElement : null;
    if (spot) {
      range.setStart(spot.node, spot.offset);
      range.collapse(true);
      range.insertNode(image);
    } else (host.querySelector<HTMLElement>("p, h1, h2, td, th") ?? host).prepend(image);
    old_wrap?.remove();
    image.style.top = "auto";
    image.style.marginTop = "0px";
    image.style.left = "0px";
    const placed = image.getBoundingClientRect();
    image.style.left = `${Math.round((left - placed.left) * 1000) / 1000}px`;
    image.style.marginTop = `${Math.round((top - (placed.top + scroll)) * 1000) / 1000}px`;
  }
  root.style.overflow = overflow;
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
  // display:none이면 인쇄되지 않는 브라우저가 있어 화면 밖에 둔다. 폭은 쪽 폭(A4 210mm) — 인쇄 직전에 그림 붙일 줄을 쪽과 같은 줄바꿈으로 재기 위해 (place_free_images)
  frame.style.cssText = "position:fixed;left:-260mm;top:0;width:210mm;height:0;border:0;visibility:hidden;";
  frame.srcdoc = print_html(data);
  const old_title = document.title;
  let done = false;
  // 인쇄가 끝나면 탭 제목만 되돌린다. 틀은 치우지 않고 다음 내보내기 때(위 첫 줄) 치운다 (2026-12-13 담당자 지적 — 인쇄 창에서 [저장]을 누르면
  // '저장 중…'에서 창이 멈춤). 전에는 print()가 돌아오거나 afterprint가 오면 1초 뒤 틀을 지웠는데, 브라우저에 따라 그때가 저장 위치를 고르거나
  // PDF를 만드는 도중일 수 있고, 그 사이 인쇄하던 문서가 사라지면 인쇄 창이 끝나지 못한다. 크기 0인 숨은 틀은 남아 있어도 화면에 영향이 없다
  const restore = () => {
    if (done) return;
    done = true;
    document.title = old_title;
  };
  frame.addEventListener("load", async () => {
    const view = frame.contentWindow;
    if (!view) return restore();
    // 서명 등 떠 있는 그림을 문서 보기와 같은 자리에 (실패해도 인쇄는 한다)
    if (frame.contentDocument) await place_free_images(frame.contentDocument).catch(() => undefined);
    view.addEventListener("afterprint", restore, { once: true });
    document.title = data.file_base;
    view.focus();
    const started = performance.now();
    view.print();
    // 인쇄 창을 닫을 때까지 print()가 돌아오지 않는 브라우저(Chrome)는 여기서 제목을 되돌린다. 바로 돌아오는 브라우저는 아직 인쇄 창이
    // 떠 있을 수 있으므로(제목 = 'PDF로 저장' 파일 이름) afterprint나 이 탭으로 돌아올 때 되돌리고, 그것도 없으면 10분 뒤에 되돌린다
    if (performance.now() - started > 500) return restore();
    window.addEventListener("focus", restore, { once: true });
    window.setTimeout(restore, 600000);
  }, { once: true });
  document.body.appendChild(frame);
}
