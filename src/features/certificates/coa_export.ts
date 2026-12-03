"use client";

// CoA 번역본 내보내기 (브라우저). 새 패키지 없이 같은 데이터로 두 형식을 만든다.
// - Word(.docx): 문서 XML을 직접 만들어 ZIP으로 묶는다 (수정 가능한 Word 문서, 표 유지)
// - PDF: 같은 내용을 인쇄용 화면으로 열고 브라우저 인쇄의 'PDF로 저장'을 쓴다
// 본문은 번역본 화면과 같은 내용·순서·양식만 넣는다 (제목·정보 표·주의 문구·안내문을 덧붙이지 않는다).
// 번역본임은 모든 쪽 맨 아래 한 줄로만 밝힌다. 검수 전이거나 원본 대조가 남은 곳이 있으면 그 한 줄에 짧게 덧붙인다.
import { check_against_source, summarize_checks, verify_blocks, type DocBlock } from "./coa_document";
import { confirmed_pages_of, strict_columns_of, type CoaOriginal, type CoaTranslation } from "./coa_storage";
import { write_zip } from "./coa_zip";

/** 모든 쪽 맨 아래 한 줄: 번역본이며 원본 시험성적서가 아님 */
export const export_footer = "번역본 (Translation) · 원본 시험성적서가 아닙니다 (Not the original certificate)";

export const format_time = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "-");

export type ExportData = { footer: string; blocks: DocBlock[]; file_base: string; target_lang: string };

export function export_data(original: CoaOriginal, translation: CoaTranslation): ExportData {
  const summary = summarize_checks(verify_blocks(translation.blocks));
  const source = check_against_source(original.source_text, translation.blocks, Boolean(original.missing_pages?.length), strict_columns_of(original));
  const approved = translation.status === "approved";
  // 원본의 '확인 필요' 쪽 중 담당자가 검수 완료 때 직접 대조했다고 확인하지 않은 쪽 (검수 완료본도 표시 유지)
  const unconfirmed = (original.missing_pages ?? []).filter((page) => !confirmed_pages_of(translation).includes(page));
  const left = summary.mismatch + summary.empty + summary.unclear + source.count + (approved ? 0 : source.pair_unverified.length + source.missing_lines.length);
  const tail = [
    !approved ? "검수 전 초안 (Draft, not reviewed)" : "",
    left ? `원본 대조 확인이 남은 곳 ${left}개` : "",
    unconfirmed.length ? `원본 ${unconfirmed.join(", ")}쪽 대조 확인 전` : "",
  ].filter(Boolean);
  return {
    footer: [export_footer, ...tail].join(" · "),
    blocks: translation.blocks,
    // 보관함에서 바꾼 성적서 이름·번역본 이름이 파일 이름에 그대로 들어간다
    file_base: `${original.title}_${translation.target_lang}_번역본${translation.label ? `_${translation.label}` : ""}`.replace(/[\\/:*?"<>|]/g, "_"),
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

const xml_escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function run_xml(text: string, options: { bold?: boolean; size?: number; color?: string } = {}) {
  const props = `${options.bold ? "<w:b/>" : ""}${options.color ? `<w:color w:val="${options.color}"/>` : ""}${options.size ? `<w:sz w:val="${options.size}"/>` : ""}`;
  return text
    .split("\n")
    .map((line, index) => `${index ? "<w:r><w:br/></w:r>" : ""}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${xml_escape(line)}</w:t></w:r>`)
    .join("");
}

function paragraph_xml(text: string, options: { bold?: boolean; size?: number; color?: string; align?: "center"; bullet?: boolean; space?: number } = {}) {
  const props = `${options.align ? `<w:jc w:val="${options.align}"/>` : ""}<w:spacing w:after="${options.space ?? 80}"/>${options.bullet ? '<w:ind w:left="360" w:hanging="240"/>' : ""}`;
  return `<w:p><w:pPr>${props}</w:pPr>${run_xml(options.bullet ? `• ${text}` : text, options)}</w:p>`;
}

function table_xml(rows: { header?: boolean; cells: string[] }[], widths?: number[]) {
  const columns = Math.max(1, ...rows.map((row) => row.cells.length));
  const width = Math.floor(9600 / columns);
  const border = '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="A3AFC0"/><w:left w:val="single" w:sz="4" w:color="A3AFC0"/><w:bottom w:val="single" w:sz="4" w:color="A3AFC0"/><w:right w:val="single" w:sz="4" w:color="A3AFC0"/><w:insideH w:val="single" w:sz="4" w:color="A3AFC0"/><w:insideV w:val="single" w:sz="4" w:color="A3AFC0"/></w:tblBorders>';
  const grid = `<w:tblGrid>${Array.from({ length: columns }, (_, i) => `<w:gridCol w:w="${widths?.[i] ?? width}"/>`).join("")}</w:tblGrid>`;
  const body = rows
    .map((row) => {
      const cells = Array.from({ length: columns }, (_, i) => row.cells[i] ?? "");
      return `<w:tr>${row.header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells
        .map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${widths?.[i] ?? width}" w:type="dxa"/>${row.header ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>' : ""}</w:tcPr>${paragraph_xml(cell, { bold: row.header, size: 18, space: 0 })}</w:tc>`)
        .join("")}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/>${border}<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${body}</w:tbl>${paragraph_xml("", { space: 80 })}`;
}

function blocks_xml(blocks: DocBlock[]) {
  return blocks
    .map((block) => {
      if (block.kind === "table") return table_xml(block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => cell.target) })));
      if (block.kind === "title") return paragraph_xml(block.target, { bold: true, size: 32, align: "center", space: 160 });
      if (block.kind === "heading") return paragraph_xml(block.target, { bold: true, size: 24, space: 100 });
      if (block.kind === "bullet") return paragraph_xml(block.target, { bullet: true });
      if (block.kind === "signature") return paragraph_xml(`${block.source ? `${block.source}: ` : ""}${block.target}`, { color: "53647A" });
      return paragraph_xml(block.target);
    })
    .join("");
}

export function download_docx(data: ExportData) {
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const font = '<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="Malgun Gothic" w:cs="Arial"/>';
  // 본문 = 번역본 블록만 (번역본 화면과 같은 순서·양식)
  const body = blocks_xml(data.blocks);
  const files = [
    {
      name: "[Content_Types].xml",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: "word/_rels/document.xml.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>',
    },
    {
      name: "word/styles.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="20"/><w:lang w:val="${data.target_lang}"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    },
    {
      name: "word/footer1.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${ns}>${paragraph_xml(data.footer, { size: 14, color: "7A8AA0", align: "center", space: 0 })}</w:ftr>`,
    },
    {
      name: "word/document.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    },
  ];
  download(new Blob([write_zip(files)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), `${data.file_base}.docx`);
}

// ---------------- PDF (인쇄 화면) ----------------

const html_escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

/** 번역 문서 블록 → HTML (인쇄용, 화면 미리보기와 같은 순서·구조) */
export function blocks_html(blocks: DocBlock[]) {
  return blocks
    .map((block) => {
      if (block.kind === "table") {
        const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
        return `<table>${block.rows
          .map((row) => `<tr>${Array.from({ length: columns }, (_, i) => `<${row.header ? "th" : "td"}>${html_escape(row.cells[i]?.target ?? "")}</${row.header ? "th" : "td"}>`).join("")}</tr>`)
          .join("")}</table>`;
      }
      if (block.kind === "title") return `<h1>${html_escape(block.target)}</h1>`;
      if (block.kind === "heading") return `<h2>${html_escape(block.target)}</h2>`;
      if (block.kind === "bullet") return `<p class="bullet">• ${html_escape(block.target)}</p>`;
      if (block.kind === "signature") return `<p class="signature">${block.source ? `${html_escape(block.source)}: ` : ""}${html_escape(block.target)}</p>`;
      return `<p>${html_escape(block.target)}</p>`;
    })
    .join("");
}

export function open_print(data: ExportData) {
  // 본문 = 번역본 블록만. 모든 쪽 맨 아래 한 줄(번역본 표시·검수 전 초안)은 인쇄할 때 쪽마다 반복되는 고정 줄로 넣는다.
  // 고정 줄은 쪽 안(아래 여백 밖이 아님)에 두어야 브라우저가 쪽마다 반복한다 — 여백 쪽으로 내리면 마지막 쪽에 한 번만 찍히고,
  // 본문이 짧으면 그 줄만 2쪽으로 넘어간다. 본문은 바깥 표의 tfoot(쪽마다 반복되는 빈 칸)로 그 자리를 비워 두어 겹치지 않게 한다
  const html = `<!doctype html><html lang="${data.target_lang}"><head><meta charset="utf-8"><title>${html_escape(data.file_base)}</title><style>
@page { size: A4; margin: 15mm 15mm 8mm; }
body { margin: 0; font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans", Arial, sans-serif; color: #182a45; font-size: 10.5pt; line-height: 1.5; }
.footer { position: fixed; bottom: 0; left: 0; right: 0; max-height: 12mm; overflow: hidden; padding-top: 1.5mm; background: #fff; text-align: center; color: #7a8aa0; font-size: 7.5pt; line-height: 1.35; }
table.page { width: 100%; margin: 0; border-collapse: collapse; }
table.page > tbody > tr > td, table.page > tfoot > tr > td { padding: 0; border: 0; }
.footer_space { height: 14mm; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 10pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 0.6pt solid #a3afc0; padding: 3pt 5pt; text-align: left; vertical-align: top; font-size: 9.5pt; }
th { background: #eef2f7; }
h1 { text-align: center; font-size: 15pt; margin: 6pt 0 8pt; }
h2 { font-size: 11.5pt; margin: 8pt 0 4pt; }
p { margin: 0 0 4pt; white-space: normal; }
.bullet { padding-left: 10pt; }
.signature { color: #53647a; }
</style></head><body>
<div class="footer">${html_escape(data.footer)}</div>
<table class="page"><tfoot><tr><td><div class="footer_space"></div></td></tr></tfoot><tbody><tr><td>
${blocks_html(data.blocks)}
</td></tr></tbody></table>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 200); });</script>
</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const opened = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(opened);
}
