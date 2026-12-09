import "server-only";

// CoA AI 처리 (서버 전용). cursor_test ai.ts의 지시문·결과 검사를 옮겼다.
// - 키: 서버 환경변수 OPENAI_API_KEY (브라우저로 보내지 않음, 코드에 쓰지 않음). 모델: OPENAI_MODEL (비어 있으면 기본값)
// - 기업의 외부 AI 사용 승인 여부는 '기업 확인 필요'(기능 명세). 담당자가 [AI 번역]을 누를 때만 호출한다 (전송 동의 창은 담당자 요청으로 뺐다).
// - 결과는 초안이다. 숫자·단위·기호·LOT는 글자 그대로 두게 하고, 읽을 수 없는 곳은 [원문 확인 필요]로 표시하게 한다.
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { ResponseInputContent } from "openai/resources/responses/responses";
import { z } from "zod";
import { align_tables_to_source, clean_text, unclear_mark, type DocBlock } from "./coa_document";
import { language_english, source_languages } from "./coa_languages";

export const ai_provider = "OpenAI";
export const ai_model = process.env.OPENAI_MODEL?.trim() || "gpt-5.5";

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
- If text is illegible, cut off or ambiguous, write "${unclear_mark}" followed by what you can read, instead of guessing. This marker is a fixed Korean code: copy it exactly as "${unclear_mark}" in every language and never translate it.
- Write each translation only in the target language and its normal script. Never leave source-language words or Chinese characters (Hanja/Kanji) in it (e.g. Korean "판정" must not become "判定" in English); only proper nouns copied exactly from the original may keep their script.
- For a signature / stamp / seal area, output one block of kind "signature" whose source is the label printed next to it exactly as written (e.g. "Signature & Seal:") and whose target is the translation of that label, like any other label. Do not describe or transcribe the handwriting, stamp or seal image itself.
  If the original prints a blank to sign on right after the label (underscores "____", dots "......" or a printed line), keep it as underscores of about the same length after the label in both "source" and "target" (e.g. "Signature & Seal: ____________" → "Signature et sceau : ____________"). If the original has no such blank, do not add one.`;

const layout_guide = `Return the whole document as blocks in reading order:
- "title": the document title.
- "heading": section headings.
- "paragraph": any other line, including "Label: value" lines (keep label and value in the same block).
- "bullet": bullet list items (without the bullet symbol).
- "table": a table; put every row in "rows", mark header rows with header=true, one cell per column. For non-table blocks "rows" must be [].
  In the extracted text, table cells are separated by TAB characters; two TABs in a row mean an EMPTY cell. Keep every empty cell as its own cell with source "" and target "" so that every row has the same number of cells as the original and no value moves into another column.
- "signature": signature / seal areas.
For every "table" block set "align" to how the text inside its cells is horizontally aligned in the original (look at most body and header cells): "center" if centered in the cells, "right" if right-aligned, otherwise "left". For non-table blocks set "align" to "left".
Set "page" of every block to the 1-based page number of the original file where the block is printed (if the input is extracted text or a single image, use 1).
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
      rows: z.array(z.object({ header: z.boolean(), cells: z.array(z.object({ source: z.string(), target: z.string() })) })),
      align: z.enum(["left", "center", "right"]),
    }),
  ),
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
  const content: ResponseInputContent[] = input.text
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
  const saw_layout = !input.text && Boolean(input.file);
  const blocks = parsed.data.blocks.map((block, index): DocBlock => {
    const id = `b${index + 1}`;
    const page = use_pages ? { page: pages[index]! } : {};
    if (block.kind === "table") return { id, kind: "table", rows: block.rows.map((row) => ({ header: row.header, cells: row.cells.map((cell) => ({ source: clean_text(cell.source), target: keep_mark(cell.source, clean_text(cell.target)) })) })), ...page, ...(saw_layout && (block.align === "center" || block.align === "right") ? { align: block.align } : {}) };
    return { id, kind: block.kind, source: clean_text(block.source), target: keep_mark(block.source, clean_text(block.target)), ...page };
  });
  // AI가 판단한 원문 언어: 화면에서 고를 수 있는 언어 코드일 때만 쓰고, 아니면 "unknown"
  const code = parsed.data.source_language.trim().toLowerCase();
  const source_language = source_languages.some((language) => language.code === code) ? code : "unknown";
  // AI가 빈칸을 빼서 값이 옆 칸으로 밀렸으면 원문 줄을 보고 빈칸을 제자리에 다시 넣는다
  return { blocks: align_tables_to_source(blocks, input.text), source_language };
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
            text: `Transcribe this laboratory Certificate of Analysis exactly as written, in its original language. Do not translate.\n- One line per printed line. For table rows, separate cells with " | ".\n- Copy numbers, units, symbols, codes and dates character for character.\n- Where text is illegible or uncertain, write "${unclear_mark}" instead of guessing.\n- For signatures or stamps write only "[Signature / Seal]".\nOutput only the transcription.`,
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
