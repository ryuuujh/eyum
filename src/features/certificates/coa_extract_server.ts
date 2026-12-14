import "server-only";

// CoA 원본에서 글자 읽기 (서버, 외부 서비스 사용 안 함). cursor_test extract.ts · office.ts 로직을 옮김.
// - PDF: 글자층을 위치 기준으로 다시 줄 맞춤 (같은 높이 = 한 줄, 넓은 간격 = 표의 칸 구분 탭)
// - Word·Excel: ZIP 안의 XML에서 문단·표·셀을 순서대로
// - TXT·CSV: 글자 그대로 (CSV는 칸을 탭으로)
// 스캔 PDF·사진처럼 글자층이 없으면 추측하지 않고 'ocr_required'로 알린다.
// PDF 일부 쪽만 글자층이 없으면(글자 표지 + 스캔 결과표 등) 그 쪽 번호를 missing_pages로 알린다.
// Excel은 셀 값에 셀 서식(퍼센트·앞자리 0·소수 자릿수·날짜)을 입혀 화면에 보이는 그대로 읽는다 (5.0%, 0012).
import { extractTextItems, getDocumentProxy, inspectPages } from "unpdf";
import { clean_text } from "./coa_document";
import { docx_mime, xlsx_mime } from "./coa_files";
import { inner_of, top_elements, without_elements, word_paragraph } from "./coa_xml";
import { read_xlsx_rows, xlsx_line } from "./coa_xlsx_read";
import { read_zip, read_zip_text } from "./coa_zip";

export type ExtractMethod = "pdf_text" | "office_text" | "plain_text";
export type ExtractResult = { status: "extracted" | "ocr_required" | "failed"; method: ExtractMethod | null; text: string | null; note: string; pages?: number; missing_pages?: number[] };

/** 쪽 번호(Page 2 of 3, 2/3, - 2 -, 2쪽, p.2)를 빼고 남은 내용 글자 수 */
function content_length(text: string) {
  return text
    .replace(/\b(?:page|pg|p)\.?\s*\d+(?:\s*(?:of|\/)\s*\d+)?/gi, " ")
    .replace(/\d+\s*(?:쪽|페이지)(?:\s*\/\s*\d+\s*(?:쪽|페이지)?)?/g, " ")
    .replace(/\d+\s*\/\s*\d+/g, " ")
    .replace(/[-–—]\s*\d+\s*[-–—]/g, " ")
    .replace(/(?<![\p{L}\p{N}])\d{1,3}(?![\p{L}\p{N}])/gu, " ")
    .replace(/\s/g, "").length;
}

async function extract_pdf(bytes: Uint8Array): Promise<ExtractResult> {
  let result: Awaited<ReturnType<typeof extractTextItems>>;
  let pages_info: Awaited<ReturnType<typeof inspectPages>>["pages"] = [];
  try {
    const pdf = await getDocumentProxy(bytes.slice());
    result = await extractTextItems(pdf);
    // 쪽마다 그림이 덮은 넓이와 보이지 않는 글자(스캔 위 OCR 글자층)를 본다
    try {
      pages_info = (await inspectPages(pdf)).pages;
    } catch {
      pages_info = [];
    }
  } catch (error) {
    return { status: "failed", method: null, text: null, note: `PDF를 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}` };
  }
  const page_texts: string[] = [];
  const missing_pages: number[] = [];
  for (const [index, items] of result.items.entries()) {
    const visible = items.filter((item) => item.str.trim().length > 0);
    // '확인 필요' 쪽: 그림에만 담긴 내용이 글자로 읽히지 않았을 수 있는 쪽
    // ① 쪽 번호·머리말 정도만 있고 내용 글자가 거의 없음 (전체가 스캔)
    // ② 제목·쪽 번호는 글자인데 결과표 같은 큰 그림(쪽 넓이 20% 이상)이 있고, 그 그림에 OCR 글자층이 없음
    // ③ 결과표가 작은 그림인 쪽: 그림이 있고(OCR 글자층 없음) 쪽 글자에 '결과·시험·분석' 같은 말은 있는데 결과값(숫자)이 거의 없음
    const info = pages_info[index];
    const page_text = visible.map((item) => item.str).join(" ");
    const no_ocr = Boolean(info && info.invisibleTextLength < 30);
    const text_only_header = content_length(page_text) < 20;
    const image_without_text = Boolean(info && no_ocr && info.imageCoverage >= 0.05);
    const numbers = (page_text.replace(/\b(?:page|pg|p)\.?\s*\d+(?:\s*(?:of|\/)\s*\d+)?/gi, " ").match(/\d+(?:[.,]\d+)?/g) ?? []).length;
    const result_words = /results?|test(?:ing)?|analys[ie]s|paramet|결과|시험|분석|항목|r[ée]sultat|analyse|param[èe]tre|k[ếe]t qu[ảa]|ph[âa]n t[íi]ch/iu.test(page_text);
    const small_result_image = Boolean(info && no_ocr && info.imageCount > 0 && result_words && numbers < 3);
    if (text_only_header || image_without_text || small_result_image) missing_pages.push(index + 1);
    const lines: { y: number; items: typeof visible }[] = [];
    for (const item of [...visible].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const tolerance = Math.max(2, item.fontSize * 0.4);
      const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance);
      if (line) line.items.push(item);
      else lines.push({ y: item.y, items: [item] });
    }
    const out = lines
      .sort((a, b) => b.y - a.y)
      .map((line) => {
        let text = "";
        let previous_end: number | null = null;
        for (const item of line.items.sort((a, b) => a.x - b.x)) {
          if (previous_end !== null) {
            const gap = item.x - previous_end;
            text += gap > Math.max(8, item.fontSize * 1.2) ? "\t" : gap > item.fontSize * 0.15 ? " " : "";
          }
          text += clean_text(item.str);
          previous_end = item.x + item.width;
        }
        return text.replace(/ +\t/g, "\t").trim();
      });
    page_texts.push(out.join("\n"));
  }
  const text = page_texts.join("\n\n").trim();
  if (text.replace(/\s/g, "").length < 30) {
    return { status: "ocr_required", method: null, text: null, pages: result.totalPages, note: "글자층이 없는 스캔 PDF로 보입니다" };
  }
  if (missing_pages.length) {
    return {
      status: "extracted",
      method: "pdf_text",
      text,
      pages: result.totalPages,
      missing_pages,
      note: `PDF ${result.totalPages}쪽 중 ${missing_pages.join(", ")}쪽은 내용(결과표 등)이 그림으로 들어 있어 글자로 읽지 못했을 수 있습니다. 확인이 필요하며, AI 번역은 원본 PDF를 함께 읽습니다.`,
    };
  }
  return { status: "extracted", method: "pdf_text", text, pages: result.totalPages, note: `PDF 글자층에서 ${result.totalPages}쪽을 읽었습니다.` };
}

export async function docx_text(entries: NonNullable<ReturnType<typeof read_zip>>, table_to_lines?: (rows: string[][]) => string[]) {
  const xml = await read_zip_text(entries, "word/document.xml");
  if (!xml) return null;
  // 글상자·도형은 새 형식(mc:Choice)과 옛 형식(mc:Fallback)에 같은 글이 두 번 들어 있으므로 옛 형식을 뺀다
  // without_elements: 닫는 태그가 없는 파일에서 서버가 멈추지 않게 (2026-12-11 무작위 시험)
  const body = without_elements(xml.slice(xml.indexOf("<w:body"), xml.lastIndexOf("</w:body>")), "mc:Fallback");
  const lines: string[] = [];
  for (const block of top_elements(body, ["w:tbl", "w:p"])) {
    if (block.startsWith("<w:tbl")) {
      // 표 안의 표는 그 칸의 글로 함께 읽는다 (바깥 표의 행·칸 구조를 지킨다)
      const rows = top_elements(inner_of(block), ["w:tbl", "w:tr"]).filter((item) => item.startsWith("<w:tr"))
        .map((row) => top_elements(inner_of(row), ["w:tc"]).map((cell) => top_elements(cell, ["w:p"]).map(word_paragraph).filter(Boolean).join(" ")))
        .filter((cells) => cells.some(Boolean));
      for (const line of table_to_lines ? table_to_lines(rows) : rows.map((cells) => cells.map((cell) => cell || "-").join("\t"))) {
        lines.push(line);
      }
      lines.push("");
    } else {
      const text = word_paragraph(block);
      if (text) lines.push(text);
    }
  }
  return lines.join("\n");
}

export async function xlsx_text(entries: NonNullable<ReturnType<typeof read_zip>>) {
  const sheets = await read_xlsx_rows(entries);
  if (!sheets) return null;
  const lines: string[] = [];
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      const line = xlsx_line(row.cells);
      if (line !== null) lines.push(line);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/** CSV 구분자 고르기: 세미콜론(;)이 있으면 프랑스·유럽식(소수점이 쉼표, 12,35)으로 보고 ;만 칸 구분으로 쓴다. 탭이 있으면 탭 */
function csv_delimiter(lines: string[]) {
  const sample = lines.filter((line) => line.trim()).slice(0, 20);
  const count = (char: string) => sample.reduce((sum, line) => sum + (line.split(char).length - 1), 0);
  if (count("\t") > 0) return "\t";
  if (count(";") > 0 && count(";") >= sample.length) return ";";
  return ",";
}

function csv_cells(line: string, delimiter: string) {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) {
      out.push(current.trim());
      current = "";
    } else current += char;
  }
  out.push(current.trim());
  return out;
}

function plain_text(bytes: Uint8Array, csv: boolean): ExtractResult {
  let text: string;
  try {
    const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
    text = new TextDecoder(utf16 ? "utf-16le" : "utf-8", { fatal: !utf16 }).decode(bytes).replace(/^﻿/, "");
  } catch {
    return { status: "failed", method: null, text: null, note: "글자 인코딩을 읽을 수 없습니다. UTF-8로 저장한 파일을 올려 주세요." };
  }
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const delimiter = csv ? csv_delimiter(lines) : ",";
  const out = clean_text((csv ? lines.map((line) => csv_cells(line, delimiter).join("\t").replace(/\t+$/, "")) : lines).join("\n")).trim();
  if (out.replace(/\s/g, "").length < 10) return { status: "failed", method: null, text: null, note: "파일에 글자가 거의 없습니다." };
  return { status: "extracted", method: "plain_text", text: out, note: `${csv ? "CSV" : "텍스트"} 파일에서 글자를 읽었습니다.` };
}

export async function extract_original(bytes: Uint8Array, mime: string): Promise<ExtractResult> {
  if (mime === "application/pdf") return extract_pdf(bytes);
  if (mime.startsWith("image/")) return { status: "ocr_required", method: null, text: null, note: "사진·스캔 이미지입니다" };
  if (mime === "text/plain" || mime === "text/csv") return plain_text(bytes, mime === "text/csv");
  if (mime === docx_mime || mime === xlsx_mime) {
    const kind = mime === docx_mime ? "Word" : "Excel";
    // 압축을 푼 크기 상한 (모양 읽기와 같은 64MB — 작은 파일이 수십 GB로 풀려 서버 메모리가 바닥나지 않게, 2026-12-11 무작위 시험)
    const entries = read_zip(bytes, 64 * 1024 * 1024);
    if (!entries) return { status: "failed", method: null, text: null, note: "파일을 열 수 없습니다. 손상되었거나 암호가 걸린 파일일 수 있습니다." };
    let raw: string | null;
    try {
      raw = mime === docx_mime ? await docx_text(entries) : await xlsx_text(entries);
    } catch {
      return { status: "failed", method: null, text: null, note: `${kind} 파일을 읽지 못했습니다.` };
    }
    if (raw === null) return { status: "failed", method: null, text: null, note: `${kind} 파일 형식이 아닙니다. 다른 파일의 확장자만 바뀐 것일 수 있습니다.` };
    const text = clean_text(raw).trim();
    if (text.replace(/\s/g, "").length < 10) return { status: "ocr_required", method: null, text: null, note: `${kind} 파일에 글자가 거의 없습니다(이미지로 붙여 넣은 문서로 보임).` };
    return { status: "extracted", method: "office_text", text, note: `${kind} 파일에서 글자를 읽었습니다.` };
  }
  return { status: "failed", method: null, text: null, note: "지원하지 않는 파일 형식입니다." };
}
