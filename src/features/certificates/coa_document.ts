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

type TokenKind = "number" | "comparator" | "detection" | "unit" | "code";
const kind_label: Record<TokenKind, string> = { number: "수치", comparator: "비교 기호", detection: "검출 표기", unit: "단위", code: "코드·LOT" };

const normalize_comparator = (value: string) => value.replace("<=", "≤").replace(">=", "≥").replace("≦", "≤").replace("≧", "≥").replace("＜", "<").replace("＞", ">");

// 코드·LOT: 대문자가 있거나(CT2611-03, 5JN09JSEZ01), 한 덩어리 안에 영문과 숫자가 붙은 것(ab12)만.
// '4-year', '3-month' 같은 일반 표현(숫자-소문자 낱말)은 코드로 보지 않는다.
const is_code = (value: string) => /[A-Za-z]/.test(value) && /\d/.test(value) && (/[A-Z]/.test(value) || value.split("-").some((part) => /[A-Za-z]/.test(part) && /\d/.test(part)));

function protected_tokens(text: string): Record<TokenKind, string[]> {
  const plain = text.replaceAll(unclear_mark, " ");
  const units = (plain.match(unit_re) ?? []).map((unit) => unit.replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C"));
  const without_units = plain.replace(unit_re, " ");
  // 코드·LOT 안의 숫자(CT2611-03의 2611, 03)는 코드로만 대조한다 (같은 불일치가 수치로 한 번 더 잡히지 않게)
  const codes = (plain.match(code_re) ?? []).filter(is_code);
  const without_codes = codes.reduce((text, code) => text.replace(code, " "), without_units);
  return {
    number: (without_codes.match(number_re) ?? []).map((value) => value.replace("−", "-")),
    comparator: (plain.match(comparator_re) ?? []).map(normalize_comparator),
    detection: (plain.match(detection_re) ?? []).map((value) => value.toUpperCase().replace(/^N\.D$/, "N.D.")),
    unit: units,
    code: codes,
  };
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
  code: { title: "코드·LOT 불일치", why: "LOT·제품·보고서 번호는 번역하지 않습니다. 원문에 없는 코드가 생기거나 빠지면 다른 제품의 정보가 섞였을 수 있습니다.", fix: "원문의 코드를 글자 그대로 옮기고, 원문에 없는 코드는 지우세요." },
  unclear: { title: "원문 확인 필요", why: "원문이 흐리거나 잘려서 확실히 읽지 못한 부분입니다.", fix: "원본 파일을 보고 맞는 내용으로 고친 뒤 [원문 확인 필요] 표시를 지우세요." },
};

export const cell_key = (block_id: string, row: number, cell: number) => `${block_id}:${row}:${cell}`;

export const token_kind_label = kind_label;
export type SourceDiff = { kind: TokenKind; values: string[] }[];

/**
 * 업로드한 원문 기준 대조 (AI가 돌려준 원문이 아니라, 등록할 때 원본 파일에서 읽어 낸 글자 기준).
 * - missing: 원문에 있는데 번역본 전체에 없는 값 (값이 바뀌었거나 시험 항목이 빠진 경우)
 * - extra: 번역본에만 있는 값 (값이 바뀌었거나 원문에 없는 값이 생긴 경우)
 * - ai_source: AI가 돌려준 원문 칸이 업로드 원문과 다른 값
 * partial: 원본 일부 쪽을 글자로 읽지 못했으면(스캔 쪽) 번역본에만 있는 값은 그 쪽에서 왔을 수 있어 보지 않는다
 */
export type SourceCheck = { available: boolean; partial: boolean; missing: SourceDiff; extra: SourceDiff; ai_source: SourceDiff; count: number };

function joined(blocks: DocBlock[], side: "source" | "target") {
  return blocks
    .flatMap((block) => (block.kind === "table" ? block.rows.flatMap((row) => row.cells.map((cell) => cell[side])) : block.kind === "signature" ? [] : [block[side]]))
    .join("\n");
}

export function check_against_source(source_text: string | null, blocks: DocBlock[], partial = false): SourceCheck {
  const empty: SourceCheck = { available: Boolean(source_text?.trim()), partial, missing: [], extra: [], ai_source: [], count: 0 };
  if (!source_text?.trim() || !has_any_target(blocks)) return empty;
  const original = protected_tokens(source_text);
  const target = protected_tokens(joined(blocks, "target"));
  const ai_source = protected_tokens(joined(blocks, "source"));
  const missing: SourceDiff = [];
  const extra: SourceDiff = [];
  const changed: SourceDiff = [];
  for (const kind of Object.keys(kind_label) as TokenKind[]) {
    const diff = multiset_diff(original[kind], target[kind]);
    if (diff.missing.length) missing.push({ kind, values: diff.missing });
    if (!partial && diff.extra.length) extra.push({ kind, values: diff.extra });
    if (!partial) {
      const ai = multiset_diff(original[kind], ai_source[kind]);
      const values = [...ai.missing, ...ai.extra];
      if (values.length) changed.push({ kind, values });
    }
  }
  const count = [...missing, ...extra].reduce((sum, item) => sum + item.values.length, 0);
  return { available: true, partial, missing, extra, ai_source: changed, count };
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
