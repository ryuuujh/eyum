// CoA 번역 '문서' 모델 (브라우저·서버 공용).
// 원본 성적서의 양식(제목·소제목·문단·글머리표·표·서명란)을 읽는 순서대로 블록에 담는다.
// 화면 편집·Word·PDF 내보내기가 모두 이 블록을 그대로 그리므로 화면과 내보낸 파일의 내용이 같다.
// 숫자·단위·기호·LOT 대조는 블록(표는 칸) 단위로 한다. (cursor_test document.ts · segments.ts 로직을 옮김)

/** ignored: 담당자가 '이 경고 무시'를 누른 대조 경고의 키 (같은 불일치일 때만 숨긴다) */
export type DocCell = { source: string; target: string; ignored?: string[] };
export type DocTextKind = "title" | "heading" | "paragraph" | "bullet" | "signature";
export type DocBlock =
  | { id: string; kind: DocTextKind; source: string; target: string; ignored?: string[] }
  | { id: string; kind: "table"; rows: { header: boolean; cells: DocCell[] }[] };

/** 원문을 읽을 수 없는 부분 표시 (OCR·AI·담당자 공통) */
export const unclear_mark = "[원문 확인 필요]";
/** 서명·직인은 번역하거나 다시 만들지 않는다 */
export const signature_note = "[서명·직인 — 원본 참조]";

/** 저장·표시할 수 없는 제어문자 제거 (탭·줄바꿈은 유지) */
export function clean_text(text: string) {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13) out += char;
    else if (code < 32 || (code >= 0x7f && code < 0xa0) || code === 0xfffd || code === 0xfffe || code === 0xffff) continue;
    else out += char;
  }
  return out;
}

const bullet_re = /^[•·●▪◦\-–*]\s+/;
const heading_re = /^(\d{1,2}|[IVX]{1,4}|[A-Z])[.)]\s+\S/;

/**
 * 읽어 낸 원문 → 블록 뼈대 (번역문은 비어 있음).
 * 탭·3칸 이상 공백·" | "로 나뉜 줄은 표의 한 행, 연속된 행은 하나의 표로 묶는다.
 */
export function blocks_from_text(text: string): DocBlock[] {
  const out: DocBlock[] = [];
  let table: Extract<DocBlock, { kind: "table" }> | null = null;
  let first_text = true;
  for (const raw of clean_text(text).replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      table = null;
      continue;
    }
    const cells = line.split(/\t+| {3,}| \| /).map((cell) => cell.trim()).filter(Boolean);
    if (cells.length >= 2) {
      if (!table) {
        table = { id: `b${out.length + 1}`, kind: "table", rows: [] };
        out.push(table);
      }
      table.rows.push({ header: table.rows.length === 0 && cells.every((cell) => !/\d/.test(cell)), cells: cells.map((cell) => ({ source: cell, target: "" })) });
      continue;
    }
    table = null;
    const kind: DocTextKind =
      first_text && line.length <= 60 && !line.includes(":")
        ? "title"
        : bullet_re.test(line)
          ? "bullet"
          : heading_re.test(line) && line.length <= 80
            ? "heading"
            : /signature|seal|서명|직인|chữ ký|con dấu/i.test(line) && line.length <= 60
              ? "signature"
              : "paragraph";
    first_text = false;
    const source = kind === "bullet" ? line.replace(bullet_re, "") : line;
    out.push({ id: `b${out.length + 1}`, kind, source, target: kind === "signature" ? signature_note : "" });
  }
  return out;
}

export function has_any_target(blocks: DocBlock[]) {
  return blocks.some((block) => (block.kind === "table" ? block.rows.some((row) => row.cells.some((cell) => cell.target.trim())) : block.kind !== "signature" && block.target.trim()));
}

// ---------------- 숫자·단위·기호·LOT 대조 (검수 보조) ----------------

// 숫자: 앞에 글자·숫자가 붙지 않은 마이너스(-18, −18)는 숫자에 포함한다 (-18°C ≠ 18°C).
// 2026-11-12 같은 날짜의 '-'는 앞에 숫자가 있어 빼기로 보지 않는다.
const number_re = /(?:(?<![\p{L}\p{N}])[-−])?\d+(?:[.,]\d+)*/gu;
const comparator_re = /≤|≥|<=|>=|≦|≧|<|>|±|＜|＞/g;
const detection_re = /\b(?:N\.D\.|N\.D|ND|n\.d\.|LOD|LOQ|MDL|LOR)(?![A-Za-z])/g;
// 단위는 홀로 쓰인 것만 (앞뒤에 다른 글자가 붙으면 낱말의 일부: écologique의 log, mppm 등은 단위가 아님)
const unit_re =
  /(?<!\p{L})(?:[µμu]g\/(?:kg|g|L|mL)|mg\/(?:kg|g|L|mL|100\s?g)|g\/(?:100\s?g|100\s?mL|kg|L)|CFU\/(?:g|mL)|cfu\/(?:g|mL)|MPN\/(?:g|100\s?g|mL)|ppm|ppb|kcal|kJ|°C|℃|%|log(?:10)?)(?!\p{L})/gu;
const code_re = /\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;

type TokenKind = "number" | "comparator" | "detection" | "unit" | "code" | "date";
const kind_label: Record<TokenKind, string> = { number: "수치", comparator: "비교 기호", detection: "검출 표기", unit: "단위", code: "코드·LOT", date: "날짜" };

// 날짜는 통째로 하나의 값으로 비교한다 (12월 2일 ≠ 2월 12일). 형식이 달라도 같은 날이면 같게 본다:
// 2026-12-02 · 2026.12.2 · 2026년 12월 2일 · December 2, 2026 · 2 décembre 2026 → 2026-12-02 / 연도 없으면 12-02
// 숫자만 있는 일·월 순서 형식(02/12/2026)은 나라마다 뜻이 달라 바꾸지 않고 숫자 순서 그대로 비교한다 (02-12-2026)
const month_index: Record<string, number> = {
  jan: 1, january: 1, janv: 1, janvier: 1, feb: 2, february: 2, fev: 2, févr: 2, fevrier: 2, février: 2, mar: 3, march: 3, mars: 3, apr: 4, april: 4, avr: 4, avril: 4,
  may: 5, mai: 5, jun: 6, june: 6, juin: 6, jul: 7, july: 7, juil: 7, juillet: 7, aug: 8, august: 8, aout: 8, août: 8, sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10, nov: 11, november: 11, novembre: 11, dec: 12, december: 12, déc: 12, decembre: 12, décembre: 12,
};
const month_word = Object.keys(month_index).sort((a, b) => b.length - a.length).join("|");
const date_patterns: { re: RegExp; value: (m: RegExpExecArray) => string | null }[] = [
  { re: /(?<!\d)(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/gu, value: (m) => ymd(m[1], m[2], m[3]) },
  { re: /(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/gu, value: (m) => md(m[1], m[2]) },
  { re: /(?<![\d.\-/])(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?![\d.\-/])/gu, value: (m) => ymd(m[1], m[2], m[3]) },
  { re: /(?<![\d.\-/])(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?![\d.\-/])/gu, value: (m) => `${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}-${m[3]}` },
  // 일-월-연(2 décembre 2026)을 먼저 본 뒤 월-일-연(December 2, 2026). 일은 1~2자리에서 끝나야 한다 (December 2026의 20을 일로 읽지 않게)
  { re: new RegExp(`(?<![\\d\\p{L}])(\\d{1,2})(?:er)?\\.?\\s+(${month_word})\\.?(?:\\s+(\\d{4}))?(?![\\p{L}\\d])`, "giu"), value: (m) => (m[3] ? ymd(m[3], String(month_index[m[2].toLowerCase()]), m[1]) : md(String(month_index[m[2].toLowerCase()]), m[1])) },
  { re: new RegExp(`(?<!\\p{L})(${month_word})\\.?\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?,?(?:\\s+(\\d{4}))?(?![\\p{L}\\d])`, "giu"), value: (m) => (m[3] ? ymd(m[3], String(month_index[m[1].toLowerCase()]), m[2]) : md(String(month_index[m[1].toLowerCase()]), m[2])) },
];
function ymd(y: string, m: string, d: string) {
  const month = Number(m);
  const day = Number(d);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}
function md(m: string, d: string) {
  const month = Number(m);
  const day = Number(d);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}

const normalize_comparator = (value: string) => value.replace("<=", "≤").replace(">=", "≥").replace("≦", "≤").replace("≧", "≥").replace("＜", "<").replace("＞", ">");

// 코드·LOT: 대문자가 있거나(CT2611-03, 5JN09JSEZ01), 한 덩어리 안에 영문과 숫자가 붙은 것(ab12)만.
// '4-year', '3-month' 같은 일반 표현(숫자-소문자 낱말)은 코드로 보지 않는다.
const is_code = (value: string) => /[A-Za-z]/.test(value) && /\d/.test(value) && (/[A-Z]/.test(value) || value.split("-").some((part) => /[A-Za-z]/.test(part) && /\d/.test(part)));

type Token = { kind: TokenKind; value: string; index: number };

/** 글에서 지켜야 할 값을 읽는 순서대로 뽑는다. 날짜·코드·단위로 쓴 부분은 지워 두고 숫자를 뽑아, 같은 값이 두 번 잡히지 않게 한다 */
function ordered_tokens(text: string): Token[] {
  let masked = text.replaceAll(unclear_mark, " ".repeat(unclear_mark.length));
  const out: Token[] = [];
  const take = (kind: TokenKind, re: RegExp, value: (m: RegExpExecArray) => string | null, mask = true) => {
    re.lastIndex = 0;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      if (!m[0]) {
        re.lastIndex += 1;
        continue;
      }
      const v = value(m);
      if (v !== null) out.push({ kind, value: v, index: m.index });
      if (mask && v !== null) masked = masked.slice(0, m.index) + " ".repeat(m[0].length) + masked.slice(m.index + m[0].length);
    }
  };
  for (const pattern of date_patterns) take("date", pattern.re, pattern.value);
  take("unit", new RegExp(unit_re.source, unit_re.flags), (m) => m[0].replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C"));
  // 코드·LOT 안의 숫자(CT2611-03의 2611, 03)는 코드로만 대조한다 (같은 불일치가 수치로 한 번 더 잡히지 않게)
  take("code", new RegExp(code_re.source, code_re.flags), (m) => (is_code(m[0]) ? m[0] : null));
  take("comparator", new RegExp(comparator_re.source, comparator_re.flags), (m) => normalize_comparator(m[0]), false);
  take("detection", new RegExp(detection_re.source, detection_re.flags), (m) => m[0].toUpperCase().replace(/^N\.D$/, "N.D."));
  take("number", new RegExp(number_re.source, number_re.flags), (m) => m[0].replace("−", "-"));
  return out.sort((a, b) => a.index - b.index);
}

function protected_tokens(text: string): Record<TokenKind, string[]> {
  const grouped: Record<TokenKind, string[]> = { number: [], comparator: [], detection: [], unit: [], code: [], date: [] };
  for (const token of ordered_tokens(text)) grouped[token.kind].push(token.value);
  return grouped;
}

function multiset_diff(source: string[], target: string[]) {
  const counts = new Map<string, number>();
  for (const item of source) counts.set(item, (counts.get(item) ?? 0) + 1);
  const extra: string[] = [];
  for (const item of target) {
    const left = counts.get(item) ?? 0;
    if (left > 0) counts.set(item, left - 1);
    else extra.push(item);
  }
  const missing: string[] = [];
  for (const [item, left] of counts) for (let i = 0; i < left; i += 1) missing.push(item);
  return { missing, extra };
}

/** key: 같은 불일치인지 가리는 값 ('이 경고 무시'에 쓴다). missing: 원문에만 있음, extra: 번역문에만 있음 */
export type VerifyIssue = { kind: TokenKind | "unclear" | "empty"; message: string; key: string; missing?: string[]; extra?: string[] };

/** 원문 한 조각과 번역문 한 조각의 수치·단위·기호·LOT가 같은지 */
export function verify_pair(source: string, target: string, ignored: string[] = []): VerifyIssue[] {
  if (!source.trim()) return [];
  if (!target.trim()) return [{ kind: "empty", message: "번역 미입력", key: "empty" }];
  const issues: VerifyIssue[] = [];
  if (target.includes(unclear_mark) || source.includes(unclear_mark)) issues.push({ kind: "unclear", message: "원문 확인 필요 표시가 있습니다", key: "unclear" });
  const s = protected_tokens(source);
  const t = protected_tokens(target);
  for (const kind of Object.keys(kind_label) as TokenKind[]) {
    const { missing, extra } = multiset_diff(s[kind], t[kind]);
    if (missing.length || extra.length) {
      const parts = [missing.length ? `원문에만 ${missing.join(", ")}` : "", extra.length ? `번역문에만 ${extra.join(", ")}` : ""].filter(Boolean);
      issues.push({ kind, message: `${kind_label[kind]} 불일치 — ${parts.join(" / ")}`, key: `${kind}:${missing.join(",")}|${extra.join(",")}`, missing, extra });
    }
  }
  return issues.filter((issue) => !ignored.includes(issue.key));
}

/** 경고 종류별: 왜 문제인지 · 어떻게 고치는지 (경고를 누르면 보여 준다) */
export const issue_help: Record<Exclude<VerifyIssue["kind"], "empty">, { title: string; why: string; fix: string }> = {
  number: { title: "수치 불일치", why: "측정값·기준값의 숫자가 하나라도 다르면 시험 결과가 달라집니다.", fix: "원문의 숫자를 소수점·자릿수까지 그대로 옮기세요. 숫자를 바꾸거나 반올림하지 않습니다." },
  unit: { title: "단위 불일치", why: "단위가 바뀌면 값의 크기가 달라집니다 (예: mg/kg ↔ µg/kg는 1,000배 차이).", fix: "원문의 단위를 바꾸거나 환산하지 말고 글자 그대로 쓰세요." },
  comparator: { title: "비교 기호 불일치", why: "≤·<·≥·>가 바뀌거나 빠지면 기준 충족 여부가 뒤집힐 수 있습니다.", fix: "원문의 비교 기호를 그대로 쓰세요." },
  detection: { title: "검출 표기 불일치", why: "N.D.·LOQ·LOD 같은 검출 표기는 시험 결과의 일부입니다.", fix: "원문의 검출 표기를 그대로 남기세요. 필요하면 옆에 풀이를 덧붙입니다." },
  date: { title: "날짜 불일치", why: "시험일·제조일·유통기한의 일·월이 바뀌면 다른 날짜가 됩니다 (12월 2일 ≠ 2월 12일).", fix: "원문의 날짜를 연·월·일 순서와 숫자까지 그대로 옮기세요." },
  code: { title: "코드·LOT 불일치", why: "LOT·제품·보고서 번호는 번역하지 않습니다. 원문에 없는 코드가 생기거나 빠지면 다른 제품의 정보가 섞였을 수 있습니다.", fix: "원문의 코드를 글자 그대로 옮기고, 원문에 없는 코드는 지우세요." },
  unclear: { title: "원문 확인 필요", why: "원문이 흐리거나 잘려서 확실히 읽지 못한 부분입니다.", fix: "원본 파일을 보고 맞는 내용으로 고친 뒤 [원문 확인 필요] 표시를 지우세요." },
};

export const cell_key = (block_id: string, row: number, cell: number) => `${block_id}:${row}:${cell}`;

export const token_kind_label = kind_label;

/** 원문 기준 대조의 한 값: 어떤 값이, 원문(또는 번역문)의 어느 줄에 있었는지 */
export type SourceItem = { kind: TokenKind; value: string; line: string };

/**
 * 업로드한 원문 기준 대조 (AI가 돌려준 원문이 아니라, 등록할 때 원본 파일에서 읽어 낸 글자 기준).
 * 값을 '읽는 순서'대로 늘어놓고 가장 길게 같은 순서로 맞는 부분을 찾아 비교한다(LCS).
 * 그래서 값의 개수만 같고 자리가 바뀐 경우(시험 A=5·B=2 → A=2·B=5)와 날짜의 일·월이 바뀐 경우도 잡는다.
 * - missing: 원문에서 제자리에 맞는 값을 번역본에서 찾지 못함 (바뀌었거나, 자리가 바뀌었거나, 시험 항목이 빠짐)
 * - extra: 번역본에서 원문과 제자리로 맞지 않는 값
 * - ai_source: AI가 돌려준 원문 칸이 업로드 원문과 다른 값
 * partial: 원본 일부 쪽을 글자로 읽지 못했으면(스캔 쪽) 번역본에만 있는 값은 그 쪽에서 왔을 수 있어 보지 않는다
 */
export type SourceCheck = { available: boolean; partial: boolean; missing: SourceItem[]; extra: SourceItem[]; ai_source: SourceItem[]; count: number };

function joined(blocks: DocBlock[], side: "source" | "target") {
  return blocks
    .flatMap((block) => (block.kind === "table" ? block.rows.map((row) => row.cells.map((cell) => cell[side]).join("\t")) : block.kind === "signature" ? [] : [block[side]]))
    .join("\n");
}

const line_at = (text: string, index: number) => {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? undefined : end).replace(/\t/g, " | ").replace(/\s+/g, " ").trim();
};

/** 두 값 목록을 순서까지 맞춰 보고, 짝을 찾지 못한 값을 돌려준다 */
function ordered_diff(a: Token[], b: Token[]) {
  const key = (token: Token) => `${token.kind}:${token.value}`;
  const n = a.length;
  const m = b.length;
  const table = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * (m + 1) + j] = key(a[i]) === key(b[j]) ? table[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(table[(i + 1) * (m + 1) + j], table[i * (m + 1) + j + 1]);
    }
  }
  const only_a: Token[] = [];
  const only_b: Token[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (key(a[i]) === key(b[j])) {
      i += 1;
      j += 1;
    } else if (table[(i + 1) * (m + 1) + j] >= table[i * (m + 1) + j + 1]) only_a.push(a[i++]);
    else only_b.push(b[j++]);
  }
  while (i < n) only_a.push(a[i++]);
  while (j < m) only_b.push(b[j++]);
  return { only_a, only_b };
}

export function check_against_source(source_text: string | null, blocks: DocBlock[], partial = false): SourceCheck {
  const empty: SourceCheck = { available: Boolean(source_text?.trim()), partial, missing: [], extra: [], ai_source: [], count: 0 };
  if (!source_text?.trim() || !has_any_target(blocks)) return empty;
  const target_text = joined(blocks, "target");
  const ai_text = joined(blocks, "source");
  const original = ordered_tokens(source_text);
  const diff = ordered_diff(original, ordered_tokens(target_text));
  const missing = diff.only_a.map((token) => ({ kind: token.kind, value: token.value, line: line_at(source_text, token.index) }));
  const extra = partial ? [] : diff.only_b.map((token) => ({ kind: token.kind, value: token.value, line: line_at(target_text, token.index) }));
  const ai = partial ? { only_a: [], only_b: [] } : ordered_diff(original, ordered_tokens(ai_text));
  const ai_source = [
    ...ai.only_a.map((token) => ({ kind: token.kind, value: token.value, line: line_at(source_text, token.index) })),
    ...ai.only_b.map((token) => ({ kind: token.kind, value: token.value, line: line_at(ai_text, token.index) })),
  ];
  return { available: true, partial, missing, extra, ai_source, count: missing.length + extra.length };
}

/** 블록(표는 칸)별 대조 결과. 키: "b3" 또는 "b4:2:1" */
export function verify_blocks(blocks: DocBlock[]) {
  const out = new Map<string, VerifyIssue[]>();
  for (const block of blocks) {
    if (block.kind === "table") block.rows.forEach((row, r) => row.cells.forEach((cell, c) => out.set(cell_key(block.id, r, c), verify_pair(cell.source, cell.target, cell.ignored))));
    else if (block.kind !== "signature") out.set(block.id, verify_pair(block.source, block.target, block.ignored));
  }
  return out;
}

export function summarize_checks(checks: Map<string, VerifyIssue[]>) {
  let mismatch = 0;
  let empty = 0;
  let unclear = 0;
  for (const issues of checks.values()) {
    if (issues.some((issue) => issue.kind !== "empty" && issue.kind !== "unclear")) mismatch += 1;
    if (issues.some((issue) => issue.kind === "empty")) empty += 1;
    if (issues.some((issue) => issue.kind === "unclear")) unclear += 1;
  }
  return { mismatch, empty, unclear, total: checks.size };
}

/** 읽어 낸 원문에서 찾은 LOT 번호 (보관함 검색용. 문서에 없으면 만들지 않는다) */
export function find_lot(text: string | null | undefined) {
  if (!text) return null;
  const match = /(?:LOT|Lot|lot|Batch|batch|로트|제조번호|Số lô)\s*(?:No\.?|번호|Number)?\s*[:：#]?\s*([A-Za-z0-9][A-Za-z0-9-]{2,30})/.exec(text);
  return match ? match[1] : null;
}
