// 시험용 가상 엑셀 성적서 (기업 원본 아님): 합친 칸(가로·세로), 열 넓이, 굵은 글씨, 표 테두리, 숫자 서식(일반·퍼센트·날짜)
import { write_zip } from "../src/features/certificates/coa_zip.ts";

const shared = ["Certificate of Analysis", "Product name", "Sesame oil", "LOT No.", "SO-2612-01", "Test item", "Result", "Method", "Value", "Unit", "Lead", "mg/kg", "ICP-MS", "Moisture", "AOAC", "Date"];
const s = (ref: string, text: string, style: number) => `<c r="${ref}" t="s" s="${style}"><v>${shared.indexOf(text)}</v></c>`;
const n = (ref: string, value: number, style: number) => `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
const e = (ref: string, style: number) => `<c r="${ref}" s="${style}"/>`;

const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="30" customWidth="1"/><col min="2" max="2" width="12" customWidth="1"/><col min="3" max="3" width="10" customWidth="1"/><col min="4" max="4" width="18" customWidth="1"/></cols>
<sheetData>
<row r="1">${s("A1", "Certificate of Analysis", 1)}${e("B1", 1)}${e("C1", 1)}${e("D1", 1)}</row>
<row r="2">${s("A2", "Product name", 2)}${s("B2", "Sesame oil", 3)}</row>
<row r="3">${s("A3", "LOT No.", 2)}${s("B3", "SO-2612-01", 3)}</row>
<row r="4"></row>
<row r="5">${s("A5", "Test item", 4)}${s("B5", "Result", 4)}${e("C5", 4)}${s("D5", "Method", 4)}</row>
<row r="6">${e("A6", 4)}${s("B6", "Value", 4)}${s("C6", "Unit", 4)}${e("D6", 4)}</row>
<row r="7">${s("A7", "Lead", 5)}${n("B7", 0.01, 6)}${s("C7", "mg/kg", 5)}${s("D7", "ICP-MS", 5)}</row>
<row r="8">${s("A8", "Moisture", 5)}${n("B8", 0.052, 7)}${e("C8", 5)}${s("D8", "AOAC", 5)}</row>
<row r="9">${s("A9", "Date", 3)}${n("B9", 46358, 8)}</row>
</sheetData>
<mergeCells count="3"><mergeCell ref="A1:D1"/><mergeCell ref="A5:A6"/><mergeCell ref="B5:C5"/></mergeCells>
</worksheet>`;

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="10"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1"/>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0"/>
</cellXfs></styleSheet>`;

const strings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${shared.map((text) => `<si><t>${text}</t></si>`).join("")}</sst>`;
const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="CoA" sheetId="1"/></sheets></workbook>`;

/** 가상 엑셀 성적서 파일 바이트 */
export async function make_xlsx() {
  return new Uint8Array(
    await write_zip([
      { name: "xl/workbook.xml", text: workbook },
      { name: "xl/styles.xml", text: styles },
      { name: "xl/sharedStrings.xml", text: strings },
      { name: "xl/worksheets/sheet1.xml", text: sheet },
    ]).arrayBuffer(),
  );
}

/** 이 파일에서 글자 읽기(xlsx_text)가 내야 할 원문 줄 */
export const xlsx_source_lines = [
  "Certificate of Analysis",
  "Product name\tSesame oil",
  "LOT No.\tSO-2612-01",
  "Test item\tResult\t-\tMethod",
  "-\tValue\tUnit",
  "Lead\t0.01\tmg/kg\tICP-MS",
  "Moisture\t5.2%\t-\tAOAC",
  "Date\t2026-12-02",
];
