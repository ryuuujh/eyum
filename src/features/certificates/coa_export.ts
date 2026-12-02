"use client";

// CoA 번역본 내보내기 (브라우저). 새 패키지 없이 같은 데이터로 두 형식을 만든다.
// - Word(.docx): 문서 XML을 직접 만들어 ZIP으로 묶는다 (수정 가능한 Word 문서, 표 유지)
// - PDF: 같은 내용을 인쇄용 화면으로 열고 브라우저 인쇄의 'PDF로 저장'을 쓴다
// 모든 쪽 머리말에 '번역본 — 원본 아님'을 넣고, 공인 번역·공식 인증 문서가 아님을 밝힌다.
import { check_against_source, summarize_checks, verify_blocks, type DocBlock } from "./coa_document";
import { country_label, language_label } from "./coa_languages";
import { confirmed_pages_of, strict_columns_of, status_labels, type CoaOriginal, type CoaTranslation } from "./coa_storage";
import { write_zip } from "./coa_zip";

export const export_notice = "번역본 (TRANSLATION) — 원본 시험성적서가 아닙니다";
export const export_notice_en = "This document is a translation of the original Certificate of Analysis. It is not the original certificate.";
/** 검수 전(임시 저장·검수 대기·보완 필요) 번역본의 안내: 담당자가 확인했다고 쓰지 않는다 */
export const export_disclaimer_draft =
  "본 문서는 원본 시험성적서를 번역한 참고 문서이며, 아직 회사 담당자의 검수를 마치지 않은 번역 초안입니다. 원본과 다른 내용이 있을 수 있으며, 공인 번역이나 공식 인증 문서가 아닙니다. 시험 결과의 효력은 원본 성적서를 따릅니다.";

/** 검수 완료 번역본의 안내 */
export const export_disclaimer =
  "본 문서는 원본 시험성적서를 번역한 참고 문서이며, 담당자가 원본과 대조한 번역입니다. 공인 번역이나 공식 인증 문서가 아닙니다. '검수 완료'는 번역 내용에 대한 회사 내부 확인이며, 수출국 규제 적합성이나 시험기관의 성적서 발행·승인을 뜻하지 않습니다. 시험 결과의 효력은 원본 성적서를 따릅니다.";

export const format_time = (iso: string | null) => (iso ? new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "-");

export type ExportData = { heading: string; meta: [string, string][]; warning: string | null; disclaimer: string; blocks: DocBlock[]; file_base: string; target_lang: string };

export function export_data(original: CoaOriginal, translation: CoaTranslation): ExportData {
  const summary = summarize_checks(verify_blocks(translation.blocks));
  const source = check_against_source(original.source_text, translation.blocks, Boolean(original.missing_pages?.length), strict_columns_of(original));
  const approved = translation.status === "approved";
  // 원본의 '확인 필요' 쪽 중 담당자가 검수 완료 때 직접 대조했다고 확인하지 않은 쪽 (검수 완료본도 경고 유지)
  const unconfirmed = (original.missing_pages ?? []).filter((page) => !confirmed_pages_of(translation).includes(page));
  const warning_parts = [
    !approved ? `검수 완료 전 번역본입니다 (${status_labels[translation.status]}).` : "",
    summary.mismatch ? `원본 대조 필요 ${summary.mismatch}건.` : "",
    source.count ? `업로드 원문과 다른 곳 ${source.count}개.` : "",
    !approved && source.pair_unverified.length ? `시험명–결과 짝 직접 확인 필요 ${source.pair_unverified.length}개.` : "",
    unconfirmed.length ? `원본 ${unconfirmed.join(", ")}쪽은 결과표가 그림이라 자동으로 읽지 못했고, 담당자가 원본 PDF와 대조했다는 확인이 아직 없습니다.` : "",
    summary.empty ? `미번역 ${summary.empty}건.` : "",
    summary.unclear ? `원문 확인 필요 ${summary.unclear}건.` : "",
  ].filter(Boolean);
  return {
    // 보관함에서 바꾼 성적서 이름·번역본 이름이 Word·PDF 제목과 파일 이름에 그대로 들어간다
    heading: `${original.title} — ${language_label(translation.target_lang)} 번역본${translation.label ? ` (${translation.label})` : ""}`,
    meta: [
      ["제품", original.product_name],
      ["원본 성적서", `${original.title} (${original.file_name})`],
      ["원본 LOT", original.lot ?? "-"],
      ["번역", `${language_label(original.source_lang)} → ${language_label(translation.target_lang)}`],
      ["사용 국가", country_label(translation.country)],
      ["번역본 상태", status_labels[translation.status]],
      ["검수", approved ? `${translation.approved_by || "검수자 이름 없음 (로그인 전)"} · ${format_time(translation.approved_at)}` : "검수 전"],
      ["AI 번역 모델", translation.ai_model ?? "사용 안 함 (직접 번역)"],
    ],
    warning: warning_parts.length ? `주의: ${warning_parts.join(" ")}` : null,
    disclaimer: approved ? export_disclaimer : export_disclaimer_draft,
    blocks: translation.blocks,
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
  const body = [
    paragraph_xml(data.heading, { bold: true, size: 26, space: 120 }),
    table_xml(data.meta.map(([label, value]) => ({ cells: [label, value] })), [2400, 7200]),
    data.warning ? paragraph_xml(data.warning, { bold: true, color: "B42318", size: 18 }) : "",
    paragraph_xml("─".repeat(40), { color: "A3AFC0", space: 120 }),
    blocks_xml(data.blocks),
    paragraph_xml("─".repeat(40), { color: "A3AFC0", space: 80 }),
    paragraph_xml(data.disclaimer, { size: 16, color: "53647A" }),
    paragraph_xml(export_notice_en, { size: 16, color: "53647A" }),
  ].join("");
  const files = [
    {
      name: "[Content_Types].xml",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: "word/_rels/document.xml.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>',
    },
    {
      name: "word/styles.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="20"/><w:lang w:val="${data.target_lang}"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    },
    {
      name: "word/header1.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${ns}>${paragraph_xml(export_notice, { bold: true, size: 16, color: "B42318", align: "center", space: 0 })}</w:hdr>`,
    },
    {
      name: "word/document.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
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
  const html = `<!doctype html><html lang="${data.target_lang}"><head><meta charset="utf-8"><title>${html_escape(data.file_base)}</title><style>
@page { size: A4; margin: 18mm 15mm 16mm; }
body { font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans", Arial, sans-serif; color: #182a45; font-size: 10.5pt; line-height: 1.5; }
.notice { position: fixed; top: -12mm; left: 0; right: 0; text-align: center; color: #b42318; font-weight: 700; font-size: 8.5pt; }
.heading { font-size: 13pt; font-weight: 700; margin: 0 0 6pt; }
table { width: 100%; border-collapse: collapse; margin: 4pt 0 10pt; page-break-inside: auto; }
tr { page-break-inside: avoid; }
th, td { border: 0.6pt solid #a3afc0; padding: 3pt 5pt; text-align: left; vertical-align: top; font-size: 9.5pt; }
th { background: #eef2f7; }
.meta td:first-child { width: 28%; color: #53647a; }
.warning { color: #b42318; font-weight: 700; font-size: 9pt; }
hr { border: 0; border-top: 0.6pt solid #a3afc0; margin: 8pt 0; }
h1 { text-align: center; font-size: 15pt; margin: 6pt 0 8pt; }
h2 { font-size: 11.5pt; margin: 8pt 0 4pt; }
p { margin: 0 0 4pt; white-space: normal; }
.bullet { padding-left: 10pt; }
.signature { color: #53647a; }
.disclaimer { color: #53647a; font-size: 8pt; }
</style></head><body>
<div class="notice">${html_escape(export_notice)}</div>
<p class="heading">${html_escape(data.heading)}</p>
<table class="meta">${data.meta.map(([label, value]) => `<tr><td>${html_escape(label)}</td><td>${html_escape(value)}</td></tr>`).join("")}</table>
${data.warning ? `<p class="warning">${html_escape(data.warning)}</p>` : ""}
<hr>${blocks_html(data.blocks)}<hr>
<p class="disclaimer">${html_escape(data.disclaimer)}</p><p class="disclaimer">${html_escape(export_notice_en)}</p>
<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 200); });</script>
</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const opened = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(opened);
}
