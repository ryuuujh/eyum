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

const decode_xml = (value: string) =>
  value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");

/**
 * xml 안에서 바깥쪽(다른 요소 안에 들어 있지 않은) 요소만 순서대로 꺼낸다.
 * 표 안의 표, 글상자 안의 문단처럼 같은 요소가 안에 또 있으면 짧은 일치(.*?)로는 바깥 요소가 안쪽 닫는 태그에서 일찍 끝난다
 */
function top_elements(xml: string, tags: string[]) {
  const out: string[] = [];
  const re = new RegExp(`<(/?)(${tags.join("|")})(?=[\\s>/])[^>]*?(/?)>`, "g");
  let depth = 0;
  let start = -1;
  for (const match of xml.matchAll(re)) {
    const closing = match[1] === "/";
    const self_closing = match[3] === "/";
    if (closing) {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && start !== -1) {
        out.push(xml.slice(start, match.index + match[0].length));
        start = -1;
      }
    } else if (self_closing) {
      if (depth === 0) out.push(match[0]);
    } else {
      if (depth === 0) start = match.index;
      depth += 1;
    }
  }
  return out;
}

/** 요소의 여는·닫는 태그를 뺀 안쪽 */
const inner_of = (element: string) => element.slice(element.indexOf(">") + 1, element.lastIndexOf("</"));

function word_paragraph(xml: string) {
  let out = "";
  for (const match of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) out += match[0].startsWith("<w:t") && match[1] !== undefined ? decode_xml(match[1]) : " ";
  return out.replace(/\s+/g, " ").trim();
}

export async function docx_text(entries: NonNullable<ReturnType<typeof read_zip>>, table_to_lines?: (rows: string[][]) => string[]) {
  const xml = await read_zip_text(entries, "word/document.xml");
  if (!xml) return null;
  // 글상자·도형은 새 형식(mc:Choice)과 옛 형식(mc:Fallback)에 같은 글이 두 번 들어 있으므로 옛 형식을 뺀다
  const body = xml.slice(xml.indexOf("<w:body"), xml.lastIndexOf("</w:body>")).replace(/<mc:Fallback[\s>][\s\S]*?<\/mc:Fallback>/g, "");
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

const column_index = (ref: string) => {
  let n = 0;
  for (const char of ref.replace(/\d+/g, "")) n = n * 26 + (char.charCodeAt(0) - 64);
  return n - 1;
};

// ---------- Excel 셀 서식 (화면에 보이는 그대로 읽기) ----------
const builtin_formats: Record<number, string> = {
  0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "General", 13: "General",
  14: "yyyy-mm-dd", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "yyyy-mm-dd h:mm",
  37: "#,##0 ;(#,##0)", 38: "#,##0 ;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss.0", 48: "##0.0E+0", 49: "@",
};

/** styles.xml의 cellXfs 순서대로 서식 문자열 (셀의 s="번호"가 이 순서를 가리킨다) */
async function xlsx_formats(entries: NonNullable<ReturnType<typeof read_zip>>) {
  const xml = await read_zip_text(entries, "xl/styles.xml");
  if (!xml) return [] as (string | null)[];
  const custom = new Map<number, string>();
  for (const match of xml.matchAll(/<numFmt\s([^>]*?)\/?>/g)) {
    const id = /numFmtId="(\d+)"/.exec(match[1]);
    const code = /formatCode="([^"]*)"/.exec(match[1]);
    if (id && code) custom.set(Number(id[1]), decode_xml(code[1]));
  }
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  return [...xfs.matchAll(/<xf\s([^>]*?)\/?>/g)].map((match) => {
    const id = Number(/numFmtId="(\d+)"/.exec(match[1])?.[1] ?? 0);
    return custom.get(id) ?? builtin_formats[id] ?? null;
  });
}

/** 서식 없음(General): 엑셀처럼 유효숫자 15자리로 (0.050000000000000003 → 0.05) */
function excel_general(raw: string) {
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value)) return raw;
  return String(Number(value.toPrecision(15)));
}

const month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 날짜 일련번호 → 서식의 y·m·d·h·s 모양대로. date1904: 매킨토시용 1904 날짜 체계(일련번호 0 = 1904-01-01) */
function excel_date(serial: number, format: string, date1904 = false) {
  const date = new Date((date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + Math.round(serial * 86_400_000));
  const pad = (value: number, size = 2) => String(value).padStart(size, "0");
  const has_time = /h/i.test(format);
  let out = "";
  const tokens = format.match(/yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s|AM\/PM|[^ymdhsA]+|./gi) ?? [];
  tokens.forEach((token, index) => {
    const lower = token.toLowerCase();
    // m·mm는 시(h) 바로 뒤나 초(s) 바로 앞이면 '분'
    const near_time = /h/i.test(tokens[index - 1] ?? "") || /h/i.test(tokens[index - 2] ?? "") || /^s/i.test(tokens[index + 1] ?? "") || /^s/i.test(tokens[index + 2] ?? "");
    if (lower === "yyyy") out += date.getUTCFullYear();
    else if (lower === "yy") out += pad(date.getUTCFullYear() % 100);
    else if (lower === "mmmm" || lower === "mmm") out += month_names[date.getUTCMonth()];
    else if (lower === "mm" || lower === "m") out += has_time && near_time ? pad(date.getUTCMinutes()) : lower === "mm" ? pad(date.getUTCMonth() + 1) : date.getUTCMonth() + 1;
    else if (lower === "dd") out += pad(date.getUTCDate());
    else if (lower === "d") out += date.getUTCDate();
    else if (lower === "hh" || lower === "h") out += lower === "hh" ? pad(date.getUTCHours()) : date.getUTCHours();
    else if (lower === "ss" || lower === "s") out += pad(date.getUTCSeconds());
    else if (lower === "am/pm") out += date.getUTCHours() < 12 ? "AM" : "PM";
    else out += token;
  });
  return out;
}

/** 숫자 셀 값 + 서식 문자열 → 화면에 보이는 글자 (5.0%, 0012, 1,234.50, 0.20 mg/kg 등) */
function excel_format(raw: string, code: string | null, date1904 = false) {
  const value = Number(raw);
  if (!code || !raw.trim() || !Number.isFinite(value)) return excel_general(raw);
  const sections = code.split(";");
  let format = sections[0];
  let number = value;
  let sign = "";
  if (value < 0) {
    if (sections[1]) {
      format = sections[1];
      number = -value;
    } else {
      number = -value;
      sign = "-";
    }
  }
  const bare = format.replace(/"[^"]*"/g, "").replace(/\\./g, "").replace(/\[[^\]]*\]/g, "");
  if (/^\s*(general|@)\s*$/i.test(bare)) return excel_general(raw);
  if (/[ymdhs]/i.test(bare) && !/[0#?]/.test(bare.replace(/[ymdhs]/gi, ""))) return excel_date(value, bare.trim(), date1904);
  if (/E[+-]/i.test(bare)) return excel_general(raw);
  if (bare.includes("%")) number *= 100;
  const placeholder = /[0#?][0#?,]*(?:\.[0#?]*)?|\.[0#?]+/.exec(bare)?.[0];
  if (!placeholder) return excel_general(raw);
  const [int_part, dec_part = ""] = placeholder.split(".");
  const decimals = (dec_part.match(/[0#?]/g) ?? []).length;
  const min_decimals = (dec_part.match(/0/g) ?? []).length;
  let text = Number(number.toPrecision(15)).toFixed(decimals);
  if (decimals > min_decimals) text = text.replace(new RegExp(`0{0,${decimals - min_decimals}}$`), "").replace(/\.$/, "");
  const [int_raw, dec_text] = text.split(".");
  let int_text = int_raw;
  int_text = int_text.padStart((int_part.match(/0/g) ?? []).length, "0");
  if (int_part.includes(",")) int_text = int_text.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const number_text = sign + (dec_text ? `${int_text}.${dec_text}` : int_text);
  // 서식의 글자(따옴표 안 단위, 괄호, %)는 그대로, 숫자 자리에는 만든 숫자를 한 번만 넣는다
  let out = "";
  let placed = false;
  for (let i = 0; i < format.length; i += 1) {
    const char = format[i];
    if (char === '"') {
      const end = format.indexOf('"', i + 1);
      out += format.slice(i + 1, end === -1 ? undefined : end);
      i = end === -1 ? format.length : end;
    } else if (char === "\\") {
      out += format[i + 1] ?? "";
      i += 1;
    } else if (char === "_" || char === "*") {
      i += 1;
    } else if (char === "[") {
      i = Math.max(i, format.indexOf("]", i));
    } else if (/[0#?,.]/.test(char)) {
      if (!placed) out += number_text;
      placed = true;
    } else out += char;
  }
  return (placed ? out : number_text).trim();
}

/** 엑셀 글자 셀: 글자 조각(<t>)을 잇는다. 일본어 엑셀의 읽는 법(후리가나, <rPh>)은 화면에 보이지 않는 글이므로 뺀다 (大腸菌群ダイチョウキングン이 되지 않게) */
const cell_string = (xml: string) =>
  [...xml.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decode_xml(t[1])).join("");

async function xlsx_text(entries: NonNullable<ReturnType<typeof read_zip>>) {
  if (!entries.has("xl/workbook.xml")) return null;
  const formats = await xlsx_formats(entries);
  // 1904 날짜 체계 파일이면 날짜 일련번호의 기준일이 다르다 (그대로 읽으면 4년 1일 어긋남)
  const workbook = (await read_zip_text(entries, "xl/workbook.xml")) ?? "";
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/i.test(workbook);
  const shared: string[] = [];
  const strings = await read_zip_text(entries, "xl/sharedStrings.xml");
  if (strings) for (const si of strings.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(cell_string(si[1]));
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
        const style = Number(/\ss="(\d+)"/.exec(` ${attrs}`)?.[1] ?? -1);
        const raw = decode_xml(/<v>([^<]*)<\/v>/.exec(inner)?.[1] ?? "");
        let value = "";
        if (type === "s") value = shared[Number(raw || -1)] ?? "";
        else if (type === "inlineStr") value = cell_string(inner);
        else if (type === "str" || type === "e") value = raw;
        else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
        else value = excel_format(raw, formats[style] ?? null, date1904);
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
