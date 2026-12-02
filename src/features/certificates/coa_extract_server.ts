import "server-only";

// CoA 원본에서 글자 읽기 (서버, 외부 서비스 사용 안 함). cursor_test extract.ts · office.ts 로직을 옮김.
// - PDF: 글자층을 위치 기준으로 다시 줄 맞춤 (같은 높이 = 한 줄, 넓은 간격 = 표의 칸 구분 탭)
// - Word·Excel: ZIP 안의 XML에서 문단·표·셀을 순서대로
// - TXT·CSV: 글자 그대로 (CSV는 칸을 탭으로)
// 스캔 PDF·사진처럼 글자층이 없으면 추측하지 않고 'ocr_required'로 알린다.
import { extractTextItems } from "unpdf";
import { clean_text } from "./coa_document";
import { docx_mime, xlsx_mime } from "./coa_files";
import { read_zip, read_zip_text } from "./coa_zip";

export type ExtractMethod = "pdf_text" | "office_text" | "plain_text";
export type ExtractResult = { status: "extracted" | "ocr_required" | "failed"; method: ExtractMethod | null; text: string | null; note: string; pages?: number };

async function extract_pdf(bytes: Uint8Array): Promise<ExtractResult> {
  let result: Awaited<ReturnType<typeof extractTextItems>>;
  try {
    result = await extractTextItems(bytes);
  } catch (error) {
    return { status: "failed", method: null, text: null, note: `PDF를 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}` };
  }
  const page_texts: string[] = [];
  for (const items of result.items) {
    const visible = items.filter((item) => item.str.trim().length > 0);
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
  return { status: "extracted", method: "pdf_text", text, pages: result.totalPages, note: `PDF 글자층에서 ${result.totalPages}쪽을 읽었습니다.` };
}

const decode_xml = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

function word_paragraph(xml: string) {
  let out = "";
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) out += match[0].startsWith("<w:t") && match[1] !== undefined ? decode_xml(match[1]) : " ";
  return out.replace(/\s+/g, " ").trim();
}

async function docx_text(entries: NonNullable<ReturnType<typeof read_zip>>) {
  const xml = await read_zip_text(entries, "word/document.xml");
  if (!xml) return null;
  const body = xml.slice(xml.indexOf("<w:body"), xml.lastIndexOf("</w:body>"));
  const lines: string[] = [];
  for (const match of body.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p[\s>][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    const block = match[0];
    if (block.startsWith("<w:tbl")) {
      for (const row of block.matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)) {
        const cells = [...row[0].matchAll(/<w:tc[\s>][\s\S]*?<\/w:tc>/g)].map((cell) => [...cell[0].matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((p) => word_paragraph(p[0])).filter(Boolean).join(" "));
        if (cells.some(Boolean)) lines.push(cells.map((cell) => cell || "-").join("\t"));
      }
      lines.push("");
    } else {
      const text = word_paragraph(block);
      if (text) lines.push(text);
    }
  }
  return lines.join("\n");
}

const column_index = (ref: string) => {
  let n = 0;
  for (const char of ref.replace(/\d+/g, "")) n = n * 26 + (char.charCodeAt(0) - 64);
  return n - 1;
};

async function xlsx_text(entries: NonNullable<ReturnType<typeof read_zip>>) {
  if (!entries.has("xl/workbook.xml")) return null;
  const shared: string[] = [];
  const strings = await read_zip_text(entries, "xl/sharedStrings.xml");
  if (strings) for (const si of strings.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push([...si[1].matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decode_xml(t[1])).join(""));
  const sheets = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const lines: string[] = [];
  for (const sheet of sheets) {
    const xml = (await read_zip_text(entries, sheet)) ?? "";
    for (const row of xml.matchAll(/<row[\s>][\s\S]*?<\/row>/g)) {
      const cells: string[] = [];
      for (const cell of row[0].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cell[1];
        const inner = cell[2] ?? "";
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const type = /t="(\w+)"/.exec(attrs)?.[1];
        let value = "";
        if (type === "s") value = shared[Number(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? -1)] ?? "";
        else if (type === "inlineStr") value = [...inner.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decode_xml(t[1])).join("");
        else value = decode_xml(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? "");
        cells[ref ? column_index(ref) : cells.length] = value.replace(/\s+/g, " ").trim();
      }
      const filled = Array.from(cells, (value) => value ?? "");
      while (filled.length && !filled[filled.length - 1]) filled.pop();
      if (filled.some(Boolean)) lines.push(filled.length > 1 ? filled.map((value) => value || "-").join("\t") : filled[0]);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

function csv_cells(line: string) {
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
    else if (char === "," || char === ";") {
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
  const out = clean_text((csv ? lines.map((line) => csv_cells(line).join("\t").replace(/\t+$/, "")) : lines).join("\n")).trim();
  if (out.replace(/\s/g, "").length < 10) return { status: "failed", method: null, text: null, note: "파일에 글자가 거의 없습니다." };
  return { status: "extracted", method: "plain_text", text: out, note: `${csv ? "CSV" : "텍스트"} 파일에서 글자를 읽었습니다.` };
}

export async function extract_original(bytes: Uint8Array, mime: string): Promise<ExtractResult> {
  if (mime === "application/pdf") return extract_pdf(bytes);
  if (mime.startsWith("image/")) return { status: "ocr_required", method: null, text: null, note: "사진·스캔 이미지입니다" };
  if (mime === "text/plain" || mime === "text/csv") return plain_text(bytes, mime === "text/csv");
  if (mime === docx_mime || mime === xlsx_mime) {
    const kind = mime === docx_mime ? "Word" : "Excel";
    const entries = read_zip(bytes);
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
