// 엑셀(.xlsx) 칸 읽기 (브라우저·서버 공용). 원본 글자 읽기(coa_extract_server.ts xlsx_text)와 원본 모양 읽기(coa_xlsx_layout.ts)가 같이 써서
// 칸 값(셀 서식을 입힌 화면 글자)이 서로 똑같다 (2026-12-10 — 엑셀 원본 모양 옮기기를 위해 coa_extract_server.ts에서 옮김, 동작은 그대로)
import { decode_xml, without_elements, xml_elements } from "./coa_xml";
import { read_zip_text, type read_zip } from "./coa_zip";

export const column_index = (ref: string) => {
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
export async function xlsx_formats(entries: NonNullable<ReturnType<typeof read_zip>>) {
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
export function excel_format(raw: string, code: string | null, date1904 = false) {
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
  // 엑셀 소수 자릿수는 30까지 (그보다 긴 서식은 toFixed가 예외를 내어 파일 전체를 못 읽었음, 2026-12-11 무작위 시험)
  const decimals = Math.min(30, (dec_part.match(/[0#?]/g) ?? []).length);
  const min_decimals = Math.min(decimals, (dec_part.match(/0/g) ?? []).length);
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
export const cell_string = (xml: string) =>
  [...without_elements(xml, "rPh").matchAll(/<t(?:\s[^<>]*)?>([^<]*)<\/t>/g)].map((t) => decode_xml(t[1])).join("");

/** 엑셀 칸 하나: 열 번호(0부터), 화면 글자(띄어쓰기 정리), 셀 서식 번호(s, 없으면 -1), 종류(t) */
export type XlsxCell = { col: number; value: string; style: number; type: string | undefined };
/** 시트 하나: 파일 이름, 시트 XML, 행(r 번호, 칸) */
export type XlsxSheet = { name: string; xml: string; rows: { r: number; cells: XlsxCell[] }[] };

/** 엑셀 파일의 시트·행·칸을 순서대로 (엑셀이 아니면 null) */
export async function read_xlsx_rows(entries: NonNullable<ReturnType<typeof read_zip>>): Promise<XlsxSheet[] | null> {
  if (!entries.has("xl/workbook.xml")) return null;
  const formats = await xlsx_formats(entries);
  // 1904 날짜 체계 파일이면 날짜 일련번호의 기준일이 다르다 (그대로 읽으면 4년 1일 어긋남)
  const workbook = (await read_zip_text(entries, "xl/workbook.xml")) ?? "";
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/i.test(workbook);
  const shared: string[] = [];
  const strings = await read_zip_text(entries, "xl/sharedStrings.xml");
  // 행·칸·글 조각은 정규식 대신 xml_elements로 (닫는 태그가 없는 파일에서 서버가 멈추지 않게, 2026-12-11 무작위 시험)
  if (strings) for (const si of xml_elements(strings, "si")) shared.push(cell_string(si.inner));
  const names = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const sheets: XlsxSheet[] = [];
  for (const name of names) {
    const xml = (await read_zip_text(entries, name)) ?? "";
    const rows: XlsxSheet["rows"] = [];
    for (const row of xml_elements(xml, "row")) {
      const r = Number(/(?:^|\s)r="(\d+)"/.exec(row.attrs)?.[1] ?? rows.length + 1);
      const cells: XlsxCell[] = [];
      let next = 0;
      for (const cell of xml_elements(row.inner, "c")) {
        const attrs = cell.attrs;
        const inner = cell.inner;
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
        const col = ref ? column_index(ref) : next;
        next = Math.max(next, col + 1);
        cells.push({ col, value: value.replace(/\s+/g, " ").trim(), style, type });
      }
      rows.push({ r, cells });
    }
    sheets.push({ name, xml, rows });
  }
  return sheets;
}

/** 행 하나 → 원문 글자 한 줄 (칸 사이 탭, 빈 칸 '-', 끝 빈 칸 뺌, 칸이 하나면 그 글만). 글이 없으면 null */
export function xlsx_line(cells: XlsxCell[]) {
  const values: string[] = [];
  for (const cell of cells) values[cell.col] = cell.value;
  const filled = Array.from(values, (value) => value ?? "");
  while (filled.length && !filled[filled.length - 1]) filled.pop();
  if (!filled.some(Boolean)) return null;
  return filled.length > 1 ? filled.map((value) => value || "-").join("\t") : filled[0];
}
