"use client";

// CoA 번역본 내보내기 (브라우저). 새 패키지 없이 같은 데이터로 두 형식을 만든다.
// - Word(.docx): 문서 XML을 직접 만들어 ZIP으로 묶는다 (수정 가능한 Word 문서, 표 유지)
// - PDF: 같은 내용을 인쇄용 화면으로 열고 브라우저 인쇄의 'PDF로 저장'을 쓴다
// 번역본 화면에 나온 내용만 같은 순서·양식으로 넣는다. 제목·정보 표·주의 문구·쪽 아래 한 줄(번역본 표시·검수 전·남은 곳)과
// 브라우저 인쇄 머리글·바닥글(날짜·파일 이름·주소·쪽 번호)도 넣지 않는다 (2026-12-03 담당자 요청)
import { signature_text, type DocBlock } from "./coa_document";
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

function blocks_xml(blocks: DocBlock[], lang: string) {
  return blocks
    .map((block) => {
      if (block.kind === "table") return table_xml(block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => cell.target) })));
      if (block.kind === "title") return paragraph_xml(block.target, { bold: true, size: 32, align: "center", space: 160 });
      if (block.kind === "heading") return paragraph_xml(block.target, { bold: true, size: 24, space: 100 });
      if (block.kind === "bullet") return paragraph_xml(block.target, { bullet: true });
      // 서명 칸: 담당자가 고친 글, 아니면 번역 언어의 빈 자리 '서명·직인: ____'. 원문 이름표(원본 언어)는 넣지 않는다
      if (block.kind === "signature") return paragraph_xml(signature_text(block.target, lang), { color: "53647A", space: 240 });
      return paragraph_xml(block.target);
    })
    .join("");
}

// 번역 언어별 글꼴·언어 표시: 중국어·일본어 글자를 한국어 글꼴(맑은 고딕)로 찍으면 한자 모양이 그 나라 글자와 달라진다
const east_asia: Record<string, { font: string; lang: string; css: string }> = {
  zh: { font: "Microsoft YaHei", lang: "zh-CN", css: `"Microsoft YaHei", "PingFang SC", "Noto Sans SC", ` },
  ja: { font: "Yu Gothic", lang: "ja-JP", css: `"Yu Gothic", "Meiryo", "Hiragino Sans", "Noto Sans JP", ` },
};
const east_of = (lang: string) => east_asia[lang] ?? { font: "Malgun Gothic", lang: "ko-KR", css: "" };

export function download_docx(data: ExportData) {
  const east = east_of(data.target_lang);
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const font = `<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="${east.font}" w:cs="Arial"/>`;
  // 본문 = 번역본 블록만 (번역본 화면과 같은 순서·양식)
  const body = blocks_xml(data.blocks, data.target_lang);
  const files = [
    {
      name: "[Content_Types].xml",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: "word/_rels/document.xml.rels",
      text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    },
    {
      name: "word/styles.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${ns}><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="20"/><w:lang w:val="${data.target_lang}" w:eastAsia="${east.lang}"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`,
    },
    {
      name: "word/document.xml",
      text: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${ns}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    },
  ];
  download(new Blob([write_zip(files)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), `${data.file_base}.docx`);
}

// ---------------- PDF (인쇄 화면) ----------------

const html_escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\n/g, "<br>");

/** 번역 문서 블록 → HTML (인쇄용, 화면 미리보기와 같은 순서·구조) */
export function blocks_html(blocks: DocBlock[], lang: string) {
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
      if (block.kind === "signature") return `<p class="signature">${html_escape(signature_text(block.target, lang))}</p>`;
      return `<p>${html_escape(block.target)}</p>`;
    })
    .join("");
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
th { background: #eef2f7; }
h1 { text-align: center; font-size: 15pt; margin: 6pt 0 8pt; }
h2 { font-size: 11.5pt; margin: 8pt 0 4pt; }
p { margin: 0 0 4pt; white-space: normal; }
.bullet { padding-left: 10pt; }
.signature { color: #53647a; }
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
