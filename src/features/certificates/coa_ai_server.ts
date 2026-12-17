import "server-only";

// CoA AI 처리 (서버 전용). cursor_test ai.ts의 지시문·결과 검사를 옮겼다.
// - 키: 서버 환경변수 OPENAI_API_KEY (브라우저로 보내지 않음, 코드에 쓰지 않음). 모델: OPENAI_MODEL (비어 있으면 기본값)
// - 기업의 외부 AI 사용 승인 여부는 '기업 확인 필요'(기능 명세). 담당자가 [AI 번역]을 누를 때만 호출한다 (전송 동의 창은 담당자 요청으로 뺐다).
// - 결과는 초안이다. 숫자·단위·기호·LOT는 글자 그대로 두게 하고, 읽을 수 없는 곳은 [원문 확인 필요]로 표시하게 한다.
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { ResponseInputContent } from "openai/resources/responses/responses";
import { z } from "zod";
import { merge_twin_lines, align_tables_to_source, apply_frames, body_pt, clean_text, original_font_scale, restore_table_cells, signature_label_line, unclear_mark, without_lone_table_frames, with_table_layout, type DocBlock, type TableLayout } from "./coa_document";
import { language_english, source_languages } from "./coa_languages";

export const ai_provider = "OpenAI";
export const ai_model = process.env.OPENAI_MODEL?.trim() || "gpt-6.2-sol";

export function ai_status() {
  const has_key = Boolean(process.env.OPENAI_API_KEY?.trim());
  return { enabled: has_key, provider: ai_provider, model: ai_model, reason: has_key ? null : "서버에 AI 키(OPENAI_API_KEY)가 설정되지 않았습니다." };
}

export class AiUnavailableError extends Error {}

function client() {
  const status = ai_status();
  if (!status.enabled) throw new AiUnavailableError(status.reason ?? "AI를 사용할 수 없습니다.");
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
}

function file_input(bytes: Uint8Array, mime: string): ResponseInputContent {
  const data_url = `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
  return mime === "application/pdf" ? { type: "input_file", filename: "coa.pdf", file_data: data_url } : { type: "input_image", image_url: data_url, detail: "high" };
}

function check_response(response: OpenAI.Responses.Response) {
  if (response.output.some((item) => item.type === "message" && item.content.some((content) => content.type === "refusal"))) throw new Error("AI가 이 요청의 처리를 거절했습니다.");
  if (response.status === "incomplete") throw new Error(response.incomplete_details?.reason === "max_output_tokens" ? "AI 응답이 길이 제한으로 잘렸습니다. 문서를 나눠서 다시 시도해 주세요." : "AI 응답이 완료되지 않았습니다.");
}

const system_prompt = `You translate food Certificates of Analysis (CoA) for an exporter's internal use, reproducing the document in the target language with the SAME layout and order. This is a translation of an existing certificate, not a new certificate.
Accuracy of test data matters more than fluency. Rules:
- Copy EXACTLY, character for character: all numbers (keep the decimal separator and digit grouping as written, e.g. "12.35" stays "12.35" even in French), measurement units (mg/kg, µg/kg, CFU/g, %, g ...), comparison symbols (<, >, ≤, ≥, ±), ND / N.D. / LOD / LOQ notations, batch/LOT numbers, report numbers, product codes, dates, method codes. Never convert units, formats or notations.
- Dates written with date words of the source language (Korean "2025년 6월 9일", Chinese/Japanese "2025年6月9日", Vietnamese "ngày 9 tháng 6 năm 2025") are the one exception to copying exactly: when the target language is Korean, Chinese or Japanese, write the same date with that language's date words ("2025년 6월 9일", "2025年6月9日"); in every other target language write it as YYYY-MM-DD ("2025-06-09"). Never translate the date words literally (never "2025 year 6 month 9 day"). Dates written only with digits and separators, or with month names, stay as written.
- Keep proper nouns exactly as written: company names, laboratory names, addresses, brand/product names, people's names.
- Translate only descriptive words: titles, headings, field labels, test item names, results written in words (e.g. "Not Detected", "PASS"), sentences.
- Do not add, remove, summarize, judge or infer information. Never decide whether results meet any country's standard. If a text contains only values/codes/symbols, return it unchanged.
- Keep the order of test items and the column structure of every table (same number of columns as the original).
- The file may bundle pages that are not a test report (self-declarations, cover pages, letters, attachments, labels). Translate EVERY page from the first page to the last, in page order. Never skip, merge or summarize a page, even if it is not a Certificate of Analysis.
- If text is illegible, cut off or ambiguous, do not guess: keep what you can read where it is and put "${unclear_mark}" exactly where the unreadable part is, in reading order (e.g. "12${unclear_mark}" when "12" is readable and the unit after it is covered, "${unclear_mark} mg/kg" when the number before the unit is covered, "${unclear_mark}" alone when nothing is readable). This marker is a fixed Korean code: copy it exactly as "${unclear_mark}" in every language and never translate it.
- One rule for every kind of text (words, names, numbers, addresses, codes, anything): if you can read it, read it and do not mark it, however the page looks (tilted, rotated, photographed, small). Mark only what you cannot actually read and would have to guess — there, never write the guess as if it were read: keep the part you can read and put "${unclear_mark}" in place of the rest (e.g. "Hotline: 085 ${unclear_mark}"). Never fill in a value from memory or from what such documents usually contain — copy only what is printed.
- Character by character, in every part of the page (very small print such as header contact lines, addresses, phone numbers, e-mail and web addresses and footnotes most of all): if even ONE character could be read as two different characters (a digit such as 3/8/9/5/0/6, a letter such as A/4, v/y, l/1/I, O/0, or a diacritic or tone mark such as ô/ő/õ/ơ), you have NOT read it. Put "${unclear_mark}" in place of exactly that character and copy the characters you are certain of around it (e.g. "012 345 67${unclear_mark}9", "Đường Tr${unclear_mark}n Phú", "Room ${unclear_mark}201"). Never pick the more likely character. A marker on a readable character costs a reviewer a glance; a wrong character that looks read is a false statement.
- Write each translation only in the target language and its normal script. Never leave source-language words or Chinese characters (Hanja/Kanji) in it (e.g. Korean "판정" must not become "判定" in English); only proper nouns copied exactly from the original may keep their script.
- For a signature / stamp / seal area, output one block of kind "signature" whose source is the label printed next to it exactly as written (e.g. "Signature & Seal:") and whose target is the translation of that label, like any other label. Do not describe or transcribe the handwriting, stamp or seal image itself.
  A signature label that is a cell of a table (e.g. a "Signature / date" cell next to "Approved by" in an authorization table) is NOT a signature block: keep it, and the blank cell after it, as ordinary cells in that table row.
  If the original prints a blank to sign on right after the label (underscores "____", dots "......" or a printed line), keep it as underscores of about the same length after the label in both "source" and "target" (e.g. "Signature & Seal: ____________" → "Signature et sceau : ____________"). If the original has no such blank, do not add one.
  If other text is printed on the SAME line before the signature label (e.g. "Authorized by: Quality Manager    Signature & Seal: ________"), do not split that line: put the whole line in the one "signature" block (source = the whole line as written, target = its translation), with a TAB character between the parts that are visibly spaced apart in the original.`;

const layout_guide = `Return the whole document as blocks in reading order:
- "title": the document title.
- "heading": section headings only — a short line that opens a section and is visibly set apart in the original (bold, larger or underlined). A subtitle, product description or any other plain line under the title (e.g. "Ready-to-cook rice cake with spicy sauce" under "Certificate of Analysis") is a "paragraph", not a heading.
- "paragraph": any other line, including "Label: value" lines (keep label and value in the same block). When the label and the value are printed in two aligned columns (e.g. "Product name    Seasoned Laver" with the values of several lines starting at the same x), put one TAB character between label and value in both "source" and "target" instead of spaces.
- "bullet": list items marked with a symbol such as "•", "-", "*" (without the symbol). Lines that start with a number or letter marker ("1.", "2)", "(3)", "①", "a)") are NOT bullets: make them "paragraph" and keep the marker, exactly as printed, at the start of both "source" and "target".
- "table": a table; put every row in "rows", mark header rows with header=true, one cell per column. For non-table blocks "rows" must be [].
  In the extracted text, table cells are separated by TAB characters; two TABs in a row mean an EMPTY cell. Keep every empty cell as its own cell with source "" and target "" so that every row has the same number of cells as the original and no value moves into another column.
  Merged cells: keep the full grid (every row has one cell per column of the table). When a cell of the original spans several columns and/or rows, put its text in the top-left cell of the span, and give every other cell it covers source "", target "" and "merge": "left" if it is in the first row of the span (covered by the cell to its left), "up" if it is in a lower row of the span (covered by the cell above). Every other cell has "merge": "none". An ordinary empty cell is "none", not merged.
- "signature": signature / seal areas.
Fields printed as a small bold label with its value on the line below, laid out side by side in two or more columns (e.g. "Product" over "Cup Tteokbokki", next to "Batch / lot" over "DEMO-SG-261201"), are a "table": one header row with the labels and one row with the values.
For every non-table block set "right_part" to true if the line is split into a left part at the left margin and a last part pushed to the right margin on the same line (e.g. "EXAMPLE FOOD LAB A" at the left and "SG | DEMO-A-001" at the right edge); then put the left part, one TAB, and the right part in "source" and "target" (a "paragraph" block). Otherwise false; for table blocks false.
For every block set "line_above" to true if a horizontal divider line (a rule running across the page or column) is printed directly above this block in the original, otherwise false. Table cell borders and underscores of a blank to sign on are not divider lines.
For every "table" block set "borders" to the lines the original table prints: "all" (every cell boxed), "horizontal" (only horizontal lines between rows and/or at top and bottom, no vertical lines), "outer" (only a box around the whole table, no lines inside), "none" (no cell borders and no shaded header cells, like the label-over-value fields above, maybe with only a thin line under each value). For non-table blocks set "borders" to "all".
For every "table" block set "col_widths" to the width of each column as a percentage of the whole table width, one number per column, summing to 100, measured from the original (e.g. [40, 15, 25, 20]). For non-table blocks set "col_widths" to [].
For every "table" block set "label_columns" to the 1-based numbers of the columns whose cells are field labels rather than values, in a form-like table that pairs labels with values side by side (e.g. "Report No. | GA-2026-0412 | Date of issue | 2026-11-20" has label columns [1, 3]). List a column when the original prints its label cells differently from the value cells next to them: a shaded background (often a very light gray — look closely, it is easy to miss on scans and photos), bold text, or both. Only when label cells and value cells are printed exactly alike (same background, same weight) set []. A table with a header row on top and data rows below has no label columns: set []. Judge only from what you see in the original; if you only got extracted text, and for non-table blocks, set [].
For every "table" block set "align" to how the text inside its cells is horizontally aligned in the original (look at most body and header cells): "center" if centered in the cells, "right" if right-aligned, otherwise "left"; and set "col_align" to the alignment of the body (non-header) cells of each column, one value per column (e.g. names "left", numbers "right"). For non-table blocks set "col_align" to [] and set "align" to how the line sits on the page: "center" if centered between the margins, "right" if it ends at the right margin, otherwise "left".
For every non-table block set "bold" to "all" if the whole line is printed in bold, "label" if only its label part (the words before the value, e.g. "Product name" in "Product name    Seasoned Laver") is bold, otherwise "none". For table blocks set "bold" to "none". Bold means the strokes are clearly thicker and darker than the normal body text of the same document — compare each line with the plain lines right above and below it. A line ending with a colon, a signature or approval line, or a line next to a bold line is not bold for that reason alone. Scans and photos look darker or blurrier in places: if you are not sure, set "none".
For every block set "font_pt" to the printed font size of its text in points as measured on the page (for a table, the size of its body cell text), e.g. 9, 10, 14. What matters most is the size compared with the normal body text of the same document, so measure every block the same way. Judge only from what you see in the original; if you only got extracted text, set 0.
Set "page" of every block to the 1-based page number of the original file where the block is printed (if the input is extracted text or a single image, use 1).
Set "frames" to the rectangles printed around a group of consecutive blocks in the original (e.g. a box around the header with the title, a framed notice, a framed signature area): one entry per rectangle, "first" and "last" are the 1-based positions in "blocks" of the first and last block inside it, "shaded" is true if the inside of the rectangle has a gray or colored background. A table's own cell borders, the page edge and single divider lines are not rectangles. Rectangles do not overlap. If you only got extracted text or there are none, set "frames" to [].
Bilingual originals often print the same statement or title twice, once in each language (e.g. a Korean line followed by its English version, or "시험성적서" over "Certificate of Analysis"). Keep both blocks, but give them exactly the same "target" wording, character for character. But when both languages are printed on ONE line of the original, one after the other (e.g. "1. 이 성적서는 의뢰 시료에만 유효함/ This report is valid only for the sample tested."), that line is ONE block: source is the whole line as printed (both languages), target is one translation of it, written once. Never split such a line into two blocks.
For every text and every cell give "source" (exact original text) and "target" (translation). For table blocks, source and target are "".
Also set "source_language" to the ISO 639-1 two-letter lowercase code of the document's main language (e.g. en, ko, fr, vi, zh, ja, th), judged by the words of headings, item names and sentences, not by numbers, units, codes, company names or addresses. If you cannot tell, set "unknown".`;

const document_schema = z.object({
  source_language: z.string(),
  blocks: z.array(
    z.object({
      kind: z.enum(["title", "heading", "paragraph", "bullet", "table", "signature"]),
      page: z.number().int(),
      source: z.string(),
      target: z.string(),
      // merge: 합친 칸에 가려진 칸 (2026-12-10 담당자 요청)
      rows: z.array(z.object({ header: z.boolean(), cells: z.array(z.object({ source: z.string(), target: z.string(), merge: z.enum(["none", "left", "up"]) })) })),
      align: z.enum(["left", "center", "right"]),
      // 열 넓이(%)·열마다 정렬 (2026-12-10 담당자 요청)
      col_widths: z.array(z.number()),
      col_align: z.array(z.enum(["left", "center", "right"])),
      // 이름표 열 번호 (1부터, 2026-12-13 담당자 요청 — 원본의 회색 이름표 칸을 번역문도 같게)
      label_columns: z.array(z.number()),
      // 글 굵기·크기 (2026-12-10 담당자 요청 — 원본 맨 위 기관명처럼 굵고 큰 줄을 번역문도 같게). 크기는 pt로 받아 본문과의 비율로 옮긴다
      bold: z.enum(["none", "all", "label"]),
      font_pt: z.number(),
      // 원본 가로 구분선·표 선 모양 (2026-12-10 담당자 요청)
      line_above: z.boolean(),
      borders: z.enum(["all", "horizontal", "outer", "none"]),
      // 한 줄 왼쪽·오른쪽 끝으로 나뉜 글 (2026-12-10 담당자 요청)
      right_part: z.boolean(),
    }),
  ),
  // 원본 테두리 상자 (2026-12-11 담당자 요청): 칸마다 필드를 두지 않고 문서 끝에 상자가 있을 때만 몇 글자 (비용 거의 그대로)
  frames: z.array(z.object({ first: z.number().int(), last: z.number().int(), shaded: z.boolean() })),
});

/** 원문이 [원문 확인 필요] 표시뿐인데 AI가 표시를 번역해 버렸으면('[Original text needs verification]') 표시로 되돌린다 (2026-12-05 담당자 요청) */
function keep_mark(source: string, target: string) {
  return source.trim() === unclear_mark && !target.includes(unclear_mark) ? unclear_mark : target;
}

/** 성적서 전체를 같은 양식으로 번역. 읽어 낸 글자가 있으면 글자만, 없으면(스캔본) 원본 파일을 보낸다.
 *  원문 언어(source_language)도 함께 받는다 — 사진 PDF처럼 등록 때 언어를 못 정한 원본을 채우는 데 쓴다 (추가 호출 없음) */
export async function translate_document(input: { text: string | null; file: { bytes: Uint8Array; mime: string } | null; source: string; target: string }, signal?: AbortSignal) {
  const ai = client();
  const instruction = `Source language: ${input.source === "unknown" ? "auto-detect" : language_english(input.source)}\nTarget language: ${language_english(input.target)}\n\n${layout_guide}`;
  // 글자를 읽은 PDF는 원본 파일도 같이 받는다: 글은 읽어 낸 글자 그대로, 모양(가로선·표 선·굵기·크기·정렬)은 파일을 보고 (2026-12-10)
  const content: ResponseInputContent[] = input.text && input.file
    ? [file_input(input.file.bytes, input.file.mime), { type: "input_text", text: `Attached is a Certificate of Analysis, and below is the text extracted from it (table cells are separated by tabs or " | "). Take the exact wording from the extracted text, and look at the attached file for the layout: divider lines, table borders, column widths, merged cells, bold text, font sizes, alignment. Rebuild its layout and translate it.\n\n${instruction}\n\n<document>\n${input.text}\n</document>` }]
    : input.text
    ? [{ type: "input_text", text: `Below is the text extracted from a Certificate of Analysis (table cells are separated by tabs or " | "). Rebuild its layout and translate it.\n\n${instruction}\n\n<document>\n${input.text}\n</document>` }]
    : input.file
      ? [file_input(input.file.bytes, input.file.mime), { type: "input_text", text: `Translate this document (a Certificate of Analysis, possibly bundled with other pages). Translate all of its pages.\n\n${instruction}` }]
      : [];
  if (!content.length) throw new Error("번역할 원문이 없습니다.");
  const response = await ai.responses.parse({
    model: ai_model,
    instructions: system_prompt,
    input: [{ role: "user", content }],
    max_output_tokens: 32000,
    text: { format: zodTextFormat(document_schema, "coa_document") },
  }, { signal });
  check_response(response);
  const parsed = document_schema.safeParse(response.output_parsed);
  if (!parsed.success || !parsed.data.blocks.length) throw new Error("AI 응답 형식이 올바르지 않습니다. 다시 시도해 주세요.");
  // 쪽 번호는 AI가 원본 PDF를 직접 읽었을 때만 믿을 수 있다 (읽어 낸 글자로 번역하면 쪽 경계를 모름). 쪽이 하나뿐이면 넣지 않는다
  const pages = input.file?.mime === "application/pdf" ? parsed.data.blocks.map((block) => (Number.isInteger(block.page) && block.page >= 1 ? block.page : null)) : [];
  // 쪽이 하나뿐이어도 남긴다 (2026-12-09): 여러 쪽 원본에서 AI가 한 쪽만 번역했는지 알 수 있게 (absent_pages). 쪽 구분선은 쪽이 바뀌는 곳에만 그려진다
  const use_pages = pages.length > 0 && pages.every((page) => page !== null);
  // 표 글 정렬(2026-12-08 담당자 요청 — AI가 원본을 보고 표 안 정렬까지 같게): AI가 원본 파일(스캔본·사진)을 직접 봤을 때만 믿는다.
  // 읽어 낸 글자만 보낸 원본은 칸 안 위치를 알 수 없어 왼쪽(기본) 그대로
  // 모양(정렬·굵기·크기·가로선·선 없는 표·테두리 상자)은 AI가 원본 파일을 봤으면 (글자와 같이 받은 PDF 포함)
  const saw_layout = Boolean(input.file);
  // 글자 크기 (2026-12-10 담당자 요청): 원본 본문 크기와의 비율로 옮긴다 (original_font_scale). 그 줄 종류의 기본 크기와 0.75pt 넘게 다를 때만 남긴다
  const scale = original_font_scale(saw_layout ? parsed.data.blocks : []);
  const pt_of = (pt: number, usual: number) => {
    const scaled = scale.scaled(pt);
    return scaled !== null && Math.abs(scaled - usual) >= 0.75 ? { font_pt: scaled } : {};
  };
  // 표 열 넓이·열 정렬·합친 칸은 칸 수가 AI가 준 그대로일 때만 넣는다 (아래 칸 되돌리기로 칸 수가 바뀐 표는 넣지 않음 — 엉뚱한 칸이 합쳐지지 않게)
  const table_layout = new Map<string, TableLayout>();
  const blocks = parsed.data.blocks.map((block, index): DocBlock => {
    const id = `b${index + 1}`;
    const page = use_pages ? { page: pages[index]! } : {};
    const rule = saw_layout && block.line_above && index > 0 ? { rule_above: true } : {};
    if (block.kind === "table") {
      const plain = saw_layout && block.borders === "none";
      if (saw_layout) {
        const columns = Math.max(1, ...block.rows.map((row) => row.cells.length));
        table_layout.set(id, { columns, row_count: block.rows.length, widths: block.col_widths.length === columns && block.col_widths.every((value) => Number.isFinite(value) && value > 0) ? block.col_widths : [], col_align: block.col_align.length === columns ? block.col_align : [], merges: block.rows.map((row) => row.cells.map((cell) => cell.merge)), label_cols: Array.from({ length: columns }, (_, c) => block.label_columns.includes(c + 1)) });
      }
      return {
        id,
        kind: "table",
        rows: block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => ({ source: clean_text(cell.source), target: keep_mark(cell.source, clean_text(cell.target)) })) })),
        ...page,
        ...(saw_layout && (block.align === "center" || block.align === "right") ? { align: block.align } : {}),
        ...rule,
        ...(plain ? { plain: true } : {}),
        ...(saw_layout && (block.borders === "horizontal" || block.borders === "outer") ? { borders: block.borders } : {}),
        ...pt_of(block.font_pt, plain ? 10.5 : body_pt),
      };
    }
    // 굵기·크기는 AI가 원본을 직접 봤을 때만 (읽어 낸 글자만 보내면 모양을 알 수 없다). 제목·소제목은 이미 굵으므로 굵기는 문단·글머리표·서명 줄만
    // 원본을 본 AI가 '굵지 않고 본문보다 크지 않다'고 한 소제목은 보통 문단으로 (2026-12-10 담당자 지적 — 제목 아래 보통 글씨 설명 줄이
    // 소제목으로 와서 번역문에서만 굵고 크게 나왔음). 소제목은 화면·PDF·Word에서 늘 굵게 찍힌다
    const larger = scale.larger(block.font_pt);
    // 값 없는 서명·직인 이름표 줄('Signature et cachet :')은 AI가 굵다·소제목이라 해도 보통 문단으로 (2026-12-11 담당자 지적)
    const sign_label = signature_label_line(block.source) && !larger;
    const kind = block.kind === "heading" && (sign_label || (saw_layout && block.bold === "none" && !larger)) ? "paragraph" : block.kind;
    // 본문 줄 굵기는 번역문에 옮기지 않는다 (2026-12-11 담당자 요청 — AI 굵기 판단이 자주 틀림). AI가 알려 준 굵기는 위 소제목 판단에만 쓴다
    const look = {};
    // 오른쪽 끝으로 미는 줄: 파일을 봤고 문단이며 글에 탭이 있을 때만
    const to_right = saw_layout && block.right_part && kind === "paragraph" && block.target.includes("\t");
    const right = to_right ? { tab_right: true } : {};
    // 줄 정렬·크기. 기본(제목 가운데·다른 줄 왼쪽)과 다를 때만 남긴다. 서명 줄도 정렬을 남긴다 (2026-12-13 담당자 지적 — 원본은 오른쪽 끝의 서명 줄이
    // 번역문에서 왼쪽에 나옴): 서명 칸은 화면에서 받을 때 보통 문단이 되어(without_signature_kind) 다른 줄처럼 정렬된다
    const usual_align = kind === "title" ? "center" : "left";
    const align = saw_layout && !to_right && block.align !== usual_align ? { align: block.align } : {};
    const size = kind === "signature" ? {} : pt_of(block.font_pt, kind === "title" ? 15 : kind === "heading" ? 11.5 : body_pt);
    return { id, kind, source: clean_text(block.source), target: keep_mark(block.source, clean_text(block.target)), ...page, ...look, ...rule, ...right, ...align, ...size };
  });
  // AI가 판단한 원문 언어: 화면에서 고를 수 있는 언어 코드일 때만 쓰고, 아니면 "unknown"
  const code = parsed.data.source_language.trim().toLowerCase();
  const source_language = source_languages.some((language) => language.code === code) ? code : "unknown";
  // AI가 빈칸을 빼서 값이 옆 칸으로 밀렸으면 원문 줄을 보고 빈칸을 제자리에 다시 넣는다
  // AI가 표 안 서명 칸('Signature / date')을 표 밖 줄로 뺐으면 원문 줄을 보고 표 안으로 되돌린다 (2026-12-10)
  // 원본 테두리 상자는 AI가 원본 파일을 봤을 때만 (칸 순서로 받으므로 칸을 되돌리기 전에 붙인다)
  const framed = saw_layout ? apply_frames(blocks, parsed.data.frames) : blocks;
  // 서명 줄이 표 안으로 돌아가 표 하나만 남은 상자는 뺀다
  const restored = without_lone_table_frames(align_tables_to_source(restore_table_cells(framed, input.text), input.text));
  // 원본 쪽이 바뀌는 칸에 쪽 나누기 (2026-12-11 담당자 요청 — 번역본도 원본과 같은 자리에서 쪽이 바뀌게). 쪽 번호가 있을 때(AI가 원본 PDF를 직접 읽음)만
  // 두 언어로 나란히 찍힌 같은 줄(번역이 같은 이어진 두 줄)은 한 칸으로 (2026-12-12). 쪽 나누기를 붙이기 전에 — 쪽이 갈리는 칸은 합치지 않는다
  const laid = with_table_layout(restored, table_layout);
  // 개발 중 확인용 (2026-12-13): AI가 준 이름표 열 번호와 표에 실제로 들어갔는지. 문서 내용은 찍지 않는다
  if (process.env.NODE_ENV !== "production") {
    parsed.data.blocks.forEach((block, index) => {
      if (block.kind !== "table") return;
      const kept = laid.find((item) => item.id === `b${index + 1}`);
      console.info(`[coa] 표 b${index + 1}: AI 이름표 열 [${block.label_columns.join(", ")}], 원본 봄 ${saw_layout}, 표에 넣음 ${Boolean(kept && kept.kind === "table" && kept.label_cols)}`);
    });
  }
  return { blocks: merge_twin_lines(laid), source_language };
}

/** 스캔 PDF·사진의 글자를 원문 그대로 받아 적는다 (원본 파일 전송) */
export async function ocr_document(bytes: Uint8Array, mime: string) {
  const ai = client();
  const response = await ai.responses.create({
    model: ai_model,
    max_output_tokens: 16000,
    input: [
      {
        role: "user",
        content: [
          file_input(bytes, mime),
          {
            type: "input_text",
            text: `Transcribe this laboratory Certificate of Analysis exactly as written, in its original language. Do not translate.\n- One line per printed line. For table rows, separate cells with " | ".\n- Copy numbers, units, symbols, codes and dates character for character.\n- Where text is illegible or uncertain, do not guess: keep the readable part and write "${unclear_mark}" exactly where the unreadable part is (e.g. "12${unclear_mark}" when only the end is covered).\n- One rule for every kind of text: if you can read it, write it and do not mark it, however the page looks (tilted, rotated, photographed, small). Mark only what you cannot actually read and would have to guess, and never fill in a value from memory.\n- For signatures or stamps write only "[Signature / Seal]".\nOutput only the transcription.`,
          },
        ],
      },
    ],
  });
  check_response(response);
  return clean_text(response.output_text).trim();
}

/** 원본 언어 판단 (원문 앞부분 3000자만 보냄). ISO 639-1 두 글자, 모르면 "unknown" */
export async function detect_language_ai(text: string) {
  const ai = client();
  const response = await ai.responses.create({
    model: ai_model,
    max_output_tokens: 200,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: `What is the main language of this laboratory Certificate of Analysis text?\nIgnore numbers, units, codes, company names and addresses; judge by the words of headings, item names and sentences.\nReply with only the ISO 639-1 two-letter code in lowercase (e.g. en, ko, fr, vi, zh, ja, th). If you cannot tell, reply "unknown".\n\n---\n${text.slice(0, 3000)}`,
          },
        ],
      },
    ],
  });
  check_response(response);
  const code = response.output_text.trim().toLowerCase().replace(/[^a-z]/g, "");
  return /^[a-z]{2}$/.test(code) ? code : "unknown";
}

/**
 * 번역문의 한국어 뜻 (2026-12-08 담당자 요청 — 번역 언어를 몰라도 검수할 수 있게, 번역본 [한국어 뜻 표시]).
 * 번역문을 한국어로 옮긴 참고용 글이다. 번역본·내보낸 파일에는 넣지 않는다.
 * texts의 순서대로 한국어 뜻을 돌려준다(못 받은 칸은 "").
 */
const gloss_prompt = `You help a Korean reviewer check a translated food Certificate of Analysis (CoA).
For every item, write what the given text means in natural Korean so the reviewer can understand it.
- Translate faithfully, including any mistakes or odd wording in the text; do not fix, improve or judge it.
- Copy numbers, units, symbols (<, >, ≤, ≥, ±), codes, LOT/report numbers and dates exactly as written.
- Keep company names, addresses, brand/product names and people's names as written.
- If a text is already Korean, return it unchanged. Keep "${unclear_mark}" exactly as it is.
Return one item per input with the same index.`;

const gloss_schema = z.object({ items: z.array(z.object({ index: z.number().int(), korean: z.string() })) });

export const gloss_limits = { items: 600, chars: 120_000 };

export async function gloss_korean(texts: string[], lang: string, signal?: AbortSignal) {
  const ai = client();
  const input = JSON.stringify(texts.map((text, index) => ({ index, text })));
  const response = await ai.responses.parse({
    model: ai_model,
    // 번역문의 언어를 알려 같은 글자의 다른 언어 낱말로 읽지 않게 한다 (프랑스어 pain = 빵)
    instructions: `${gloss_prompt}
The texts are written in ${language_english(lang)}; read every word as ${language_english(lang)}.`,
    input: [{ role: "user", content: [{ type: "input_text", text: input }] }],
    max_output_tokens: 32000,
    text: { format: zodTextFormat(gloss_schema, "coa_gloss") },
  }, { signal });
  check_response(response);
  const parsed = gloss_schema.safeParse(response.output_parsed);
  if (!parsed.success) throw new Error("AI 응답 형식이 올바르지 않습니다. 다시 시도해 주세요.");
  const out = texts.map(() => "");
  for (const item of parsed.data.items) if (item.index >= 0 && item.index < out.length) out[item.index] = clean_text(item.korean).trim();
  return out;
}
