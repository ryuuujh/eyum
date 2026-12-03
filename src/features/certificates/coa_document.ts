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
    // 탭으로 나눈 표(CSV·엑셀·Word·PDF)는 빈칸도 한 칸으로 유지한다 (기준 칸이 비어도 결과가 기준 칸으로 밀리지 않게)
    const tab_cells = raw.includes("\t") ? raw.replace(/\s+$/, "").split("\t").map((cell) => cell.trim()) : null;
    while (tab_cells && tab_cells.length && !tab_cells[tab_cells.length - 1]) tab_cells.pop();
    const cells = tab_cells && tab_cells.length >= 2 ? tab_cells : line.split(/\t+| {3,}| \| /).map((cell) => cell.trim()).filter(Boolean);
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
// 복합 단위(mg/kg 등)를 먼저 보고, 숫자 바로 뒤의 단순 단위(25 g, 25 mg, 5 mL, 100 IU)도 단위로 본다 (25 g ≠ 25 mg)
const unit_re =
  /(?<!\p{L})(?:[µμu]g\/(?:kg|g|L|mL)|mg\/(?:kg|g|L|mL|100\s?g)|g\/(?:100\s?g|100\s?mL|kg|L)|CFU\/(?:g|mL)|cfu\/(?:g|mL)|MPN\/(?:g|100\s?g|mL)|ppm|ppb|kcal|kJ|°C|℃|%|log(?:10)?)(?!\p{L})|(?<=\d\s?)(?:mg|[µμu]g|ng|kg|g|mL|ml|[µμ]L|L|IU|mmol|mol|cal)(?![\p{L}\d/])/gu;
// 칸 하나가 통째로 단위인 경우 (표의 단위 열). 줄 처음·탭 뒤에서 시작해 탭·줄 끝에서 끝나야 한다
const unit_cell_re =
  /(?<=^|\t)[ ]*((?:[µμu]g\/(?:kg|g|L|mL)|mg\/(?:kg|g|L|mL|100\s?g)|g\/(?:100\s?g|100\s?mL|kg|L)|CFU\/(?:g|mL)|cfu\/(?:g|mL)|MPN\/(?:g|100\s?g|mL)|\/\s?\d+\s?(?:g|mL)|ppm|ppb|kcal|kJ|°C|℃|%|log(?:10)?|mg|[µμu]g|ng|kg|g|mL|ml|[µμ]L|L|IU|mmol|mol|cal))[ ]*(?=\t|$)/gmu;
const code_re = /\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g;

type TokenKind = "number" | "comparator" | "detection" | "unit" | "code" | "date" | "result";
const kind_label: Record<TokenKind, string> = { number: "수치", comparator: "비교 기호", detection: "검출 표기", unit: "단위", code: "코드·LOT", date: "날짜", result: "판정" };

// 판정(정성 결과): 언어가 달라도 같은 뜻이면 같은 값으로 본다 (Negative = 음성 = Négatif ≠ 양성)
// 부정형을 먼저 찾아 지운다 (불검출 안의 '검출', 부적합 안의 '적합', non conforme 안의 'conforme'를 따로 세지 않게)
const qualitative: { value: string; re: RegExp }[] = [
  { value: "검출한계", re: /검출\s?한계|limit of detection|limite de d[ée]tection/giu },
  { value: "불검출", re: /불검출|미검출|검출되지\s?않음|not\s+detected|non[-\s]?d[ée]tect[ée]e?s?|undetected|kh[ôo]ng ph[áa]t hi[ệe]n/giu },
  { value: "부적합", re: /부적합|불합격|non[-\s]?conformes?|does\s+not\s+comply|not\s+compliant|non[-\s]?compliant|failed|(?<!\p{L})fail(?!\p{L})|kh[ôo]ng đạt/giu },
  { value: "음성", re: /음성|(?<!\p{L})negative(?!\p{L})|(?<!\p{L})n[ée]gati(?:f|ve)s?(?!\p{L})|(?<!\p{L})neg(?!\p{L})|[âa]m t[íi]nh/giu },
  { value: "양성", re: /양성|(?<!\p{L})positive(?!\p{L})|(?<!\p{L})positi(?:f|ve)s?(?!\p{L})|(?<!\p{L})pos(?!\p{L})|d[ưu]ơng t[íi]nh/giu },
  { value: "불검출", re: /(?<!\p{L})absent(?:e|s)?(?!\p{L})|(?<!\p{L})absence(?!\p{L})/giu },
  { value: "검출", re: /검출|(?<!\p{L})detected(?!\p{L})|(?<!\p{L})d[ée]tect[ée]e?s?(?!\p{L})|(?<!\p{L})present(?!\p{L})|(?<!\p{L})pr[ée]sence(?!\p{L})|ph[áa]t hi[ệe]n/giu },
  { value: "적합", re: /적합|합격|(?<!\p{L})conformes?(?!\p{L})|(?<!\p{L})compl(?:ies|iant|y)(?!\p{L})|(?<!\p{L})pass(?:ed)?(?!\p{L})|đạt/giu },
];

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
  // 판정 낱말 (Negative·음성·Not detected·적합 등)
  for (const item of qualitative) take(item.value === "검출한계" ? "detection" : "result", new RegExp(item.re.source, item.re.flags), () => (item.value === "검출한계" ? "LOD" : item.value));
  // 단위만 따로 쓴 칸 (시험명 | 단위 | 결과 표의 g·mg·mg/kg·%·/25 g)
  take("unit", new RegExp(unit_cell_re.source, unit_cell_re.flags), (m) => m[1].replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C"));
  take("unit", new RegExp(unit_re.source, unit_re.flags), (m) => m[0].replace(/\s/g, "").replace("μ", "µ").replace("℃", "°C"));
  // 코드·LOT 안의 숫자(CT2611-03의 2611, 03)는 코드로만 대조한다 (같은 불일치가 수치로 한 번 더 잡히지 않게)
  take("code", new RegExp(code_re.source, code_re.flags), (m) => (is_code(m[0]) ? m[0] : null));
  take("comparator", new RegExp(comparator_re.source, comparator_re.flags), (m) => normalize_comparator(m[0]), false);
  take("detection", new RegExp(detection_re.source, detection_re.flags), (m) => m[0].toUpperCase().replace(/^N\.D$/, "N.D."));
  take("number", new RegExp(number_re.source, number_re.flags), (m) => m[0].replace("−", "-"));
  return out.sort((a, b) => a.index - b.index);
}

function protected_tokens(text: string): Record<TokenKind, string[]> {
  const grouped: Record<TokenKind, string[]> = { number: [], comparator: [], detection: [], unit: [], code: [], date: [], result: [] };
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
  result: { title: "판정 불일치", why: "음성·양성, 검출·불검출, 적합·부적합 같은 판정이 바뀌면 시험 결과가 반대가 됩니다.", fix: "원문의 판정과 같은 뜻으로 번역하세요 (Negative = 음성 = Négatif)." },
  date: { title: "날짜 불일치", why: "시험일·제조일·유통기한의 일·월이 바뀌면 다른 날짜가 됩니다 (12월 2일 ≠ 2월 12일).", fix: "원문의 날짜를 연·월·일 순서와 숫자까지 그대로 옮기세요." },
  code: { title: "코드·LOT 불일치", why: "LOT·제품·보고서 번호는 번역하지 않습니다. 원문에 없는 코드가 생기거나 빠지면 다른 제품의 정보가 섞였을 수 있습니다.", fix: "원문의 코드를 글자 그대로 옮기고, 원문에 없는 코드는 지우세요." },
  unclear: { title: "원문 확인 필요", why: "원문이 흐리거나 잘려서 확실히 읽지 못한 부분입니다.", fix: "원본 파일을 보고 맞는 내용으로 고친 뒤 [원문 확인 필요] 표시를 지우세요." },
};

export const cell_key = (block_id: string, row: number, cell: number) => `${block_id}:${row}:${cell}`;

export const token_kind_label = kind_label;


// ---------------- 시험명 ↔ 결과 짝 확인 ----------------
// 같은 값이 같은 순서로 있어도, 시험명과 결과의 짝이 바뀌면(납 5·카드뮴 2 → 카드뮴 5·납 2) 결과가 틀린다.
// 원문 줄(시험명 + 결과)마다 번역본에서 같은 결과를 가진 줄을 찾아, 시험명이 같은 시험인지 본다.
// - 자주 쓰는 시험 항목은 언어별 이름을 묶어 같은 시험인지 판정한다 (납 = Lead = Plomb = (Pb))
// - 원소기호·약어처럼 번역해도 그대로인 표시가 있으면 그것으로 판정한다
// - 판정할 수 없으면 '일치'로 보지 않고 '직접 확인 필요'로 돌려준다
const test_items: { id: string; re: RegExp }[] = [
  { id: "coliform", re: /대장균군|coliformes?|coliforms?/iu },
  { id: "ecoli", re: /대장균|e\.?\s?coli|escherichia/iu },
  { id: "salmonella", re: /살모넬라|salmonella/iu },
  { id: "listeria", re: /리스테리아|listeria/iu },
  { id: "staph", re: /황색포도상구균|staphylococcus|s\.\s?aureus/iu },
  { id: "tpc", re: /일반세균|세균수|total (?:plate|aerobic|viable) count|aerobic plate count|\btpc\b|\bapc\b|flore (?:a[ée]robie )?(?:m[ée]sophile )?totale|germes totaux/iu },
  { id: "yeast", re: /효모|yeasts?|levures?/iu },
  { id: "mold", re: /곰팡이|mou?lds?|moisissures?/iu },
  { id: "aflatoxin", re: /아플라톡신|aflatoxines?/iu },
  { id: "satfat", re: /포화지방|saturated fat|acides gras satur[ée]s/iu },
  { id: "transfat", re: /트랜스지방|trans fat|acides gras trans/iu },
  { id: "pb", re: /납|\blead\b|\bplomb\b|\bpb\b|\bchì\b/iu },
  { id: "cd", re: /카드뮴|cadmium|\bcd\b/iu },
  { id: "hg", re: /수은|mercury|mercure|\bhg\b|thủy ngân/iu },
  { id: "as", re: /비소|arsenic|\(as\)/iu },
  { id: "sn", re: /주석|\(sn\)|\btin\b|[ée]tain/iu },
  { id: "moisture", re: /수분|moisture|water content|humidit[ée]|teneur en eau|độ ẩm/iu },
  { id: "fat", re: /지방|\bfat\b|lipides?|mati[èe]res? grasses?|chất béo/iu },
  { id: "protein", re: /단백질|proteins?|prot[ée]ines?|chất đạm/iu },
  { id: "carb", re: /탄수화물|carbohydrates?|glucides/iu },
  { id: "sugar", re: /당류|sugars?|sucres?/iu },
  { id: "fiber", re: /식이섬유|dietary fib(?:er|re)|fibres? alimentaires?/iu },
  { id: "sodium", re: /나트륨|sodium|\bna\b|natri/iu },
  { id: "cholesterol", re: /콜레스테롤|cholest[ée]rol/iu },
  { id: "energy", re: /열량|에너지|energy|calories|[ée]nergie|valeur [ée]nerg[ée]tique/iu },
  { id: "ash", re: /회분|\bash\b|cendres?/iu },
  { id: "ph", re: /\bph\b/iu },
  { id: "appearance", re: /외관|성상|appearance|aspect/iu },
  { id: "taste", re: /맛|taste|flavou?r|go[ûu]t|saveur/iu },
  { id: "color", re: /색상|색깔|colou?r|couleur/iu },
  { id: "odor", re: /냄새|향|odou?r|smell|odeur/iu },
  { id: "foreign", re: /이물|foreign (?:matter|material|bod(?:y|ies))|corps [ée]trangers?|mati[èe]res? [ée]trang[èe]res?/iu },
  { id: "allergen", re: /알레르기|알러지|allerg[eè]ne?s?|allergens?/iu },
];

/** 시험명에서 알아본 시험 항목 (긴 이름부터 지워 가며: 대장균군을 대장균으로 다시 세지 않게) */
function test_ids(name: string) {
  let rest = name;
  const ids = new Set<string>();
  for (const item of test_items) {
    const m = item.re.exec(rest);
    if (m) {
      ids.add(item.id);
      rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return ids;
}

/** 번역해도 그대로 남는 표시: 괄호 속 원소기호·약어(Pb, Cd, TPC), 라틴 학명(Salmonella spp., E. coli) */
function anchors(name: string) {
  const out = new Set<string>();
  for (const m of name.matchAll(/\(([A-Z][a-z]?|[A-Z]{2,6})\)/g)) out.add(m[1].toLowerCase());
  for (const m of name.matchAll(/\b([A-Z][a-z]+ spp?\.|[A-Z]\. ?[a-z]{3,})/g)) out.add(m[1].toLowerCase().replace(/\s/g, ""));
  return out;
}

const plain_name = (value: string) => value.toLowerCase().replace(/[\s.,:;()\[\]\-–—_*•·|]+/g, "");

type ResultRow = { name: string; line: string; key: string; cells: string[] | null };

// 순번(행 번호) 칸·머리 표시: 1 · 1. · 1) · (1) · No. 1 · #1 · N° 1 · i. · iv)
// 순번은 시험명도 결과도 아니므로 시험명–결과 짝을 볼 때 뺀다 (값 순서 대조에는 그대로 들어가 행 순서가 바뀌면 잡힌다)
const ordinal_cell_re = /^\s*(?:no\.?\s*|#\s*|n[°º]\.?\s*)?\(?\s*(?:\d{1,3}|[ivx]{1,5})\s*[.)]?\s*$/iu;
const ordinal_prefix_re = /^\s*(?:(?:no\.?\s*|#\s*|n[°º]\.?\s*)?(?:\d{1,3}|[ivx]{1,5})[.)]|\(\s*(?:\d{1,3}|[ivx]{1,5})\s*\)|(?:no\.?|#|n[°º]\.?)\s*\d{1,3})\s+(?=\S)/iu;

const has_letters = (value: string) => /[\p{Script=Hangul}\p{Script=Han}]|\p{L}{2,}/u.test(value);
const is_result_token = (token: Token) => token.kind === "number" || token.kind === "detection" || token.kind === "result";

/**
 * 한 줄(또는 표 한 행)을 시험명과 결과 값으로 나눈다. 결과 값이 없거나 시험명 글자가 없으면 null.
 * 맨 앞 순번 칸(표)이나 순번 머리(문장: '1. 수분 5%')는 빼고 본다. cells는 칸 위치 대조용으로 원래 칸 그대로 둔다.
 */
function result_row(cells: string[], line: string): ResultRow | null {
  const table = cells.length > 1;
  let body = cells;
  if (table && ordinal_cell_re.test(cells[0]) && cells.slice(1).some(has_letters)) body = cells.slice(1);
  if (!table) body = [cells[0].replace(ordinal_prefix_re, "")];
  const first_value_cell = body.findIndex((cell) => ordered_tokens(cell).some(is_result_token));
  if (first_value_cell === -1) return null;
  let name: string;
  let values_text: string;
  if (body.length > 1 && first_value_cell > 0) {
    name = body.slice(0, first_value_cell).join(" ");
    values_text = body.slice(first_value_cell).join("\t");
  } else {
    const text = body.join("\t");
    const first = ordered_tokens(text).find(is_result_token);
    name = first ? text.slice(0, first.index) : "";
    values_text = first ? text.slice(first.index) : "";
  }
  name = name.replace(/[:：\t]+\s*$/, "").trim();
  // 시험명 글자: 한글·한자는 한 글자도 이름이 된다(납, 铅), 그 밖의 글자는 두 글자 이상
  if (!has_letters(name)) return null;
  const key = ordered_tokens(values_text)
    .filter((token) => token.kind !== "code")
    .map((token) => `${token.kind}:${token.value}`)
    .join(" ");
  return key ? { name, line: line.replace(/\t/g, " | ").replace(/\s+/g, " ").trim(), key, cells: table ? cells : null } : null;
}

/** 칸 하나의 지켜야 할 값 (칸 위치 대조용): 수치·단위·기호·판정·날짜·코드를 순서대로 */
const cell_values = (cell: string) =>
  ordered_tokens(cell)
    .map((token) => `${token.kind}:${token.value}`)
    .join(" ");

export type PairIssue = { source: string; target: string };

/**
 * 결과 열(머리줄이 Result·결과·Résultat)의 값이 숫자·판정 낱말이 아닌 글(예: Trace, 소량, Red sauce)이면
 * 번역이 같은 뜻인지 기계로 판별할 수 없으므로 '직접 확인 필요'로 돌려준다
 */
function text_results(source_text: string): PairIssue[] {
  const out: PairIssue[] = [];
  let result_column = -1;
  for (const raw of source_text.split("\n")) {
    if (!raw.includes("\t")) {
      result_column = -1;
      continue;
    }
    const cells = raw.split("\t").map((cell) => cell.trim());
    const header = cells.findIndex((cell) => /^(?:results?|결과|시험\s?결과|r[ée]sultats?|k[ếe]t qu[ảa])$/iu.test(cell));
    if (header !== -1) {
      result_column = header;
      continue;
    }
    if (result_column === -1) continue;
    const cell = cells[result_column] ?? "";
    if (!cell || /^[-–—/]+$/.test(cell) || !/\p{L}/u.test(cell)) continue;
    const judged = ordered_tokens(cell).some((token) => token.kind === "number" || token.kind === "detection" || token.kind === "result");
    if (!judged) out.push({ source: raw.replace(/\t/g, " | ").replace(/\s+/g, " ").trim(), target: `결과 '${cell}'를 자동으로 판별할 수 없음` });
  }
  return out;
}

/**
 * AI가 돌려준 표에서 빈칸이 빠져 값이 옆 칸으로 밀렸으면, 업로드 원문의 같은 줄(탭으로 나눈 칸)을 보고 빈칸을 제자리에 다시 넣는다.
 * 빈칸이 아닌 칸의 원문이 순서대로 같을 때만 고친다 (확실하지 않으면 그대로 둔다).
 */
export function align_tables_to_source(blocks: DocBlock[], source_text: string | null): DocBlock[] {
  if (!source_text) return blocks;
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();
  const lines = source_text
    .split("\n")
    .filter((line) => line.includes("\t"))
    .map((line) => line.replace(/\s+$/, "").split("\t").map((cell) => cell.trim()));
  return blocks.map((block) => {
    if (block.kind !== "table") return block;
    return {
      ...block,
      rows: block.rows.map((row) => {
        const filled = row.cells.filter((cell) => cell.source.trim() && !/^[-–—]$/.test(cell.source.trim()));
        const line = lines.find((cells) => {
          const non_empty = cells.filter((cell) => cell && !/^[-–—]$/.test(cell));
          return non_empty.length === filled.length && non_empty.length > 0 && non_empty.every((cell, i) => norm(cell) === norm(filled[i].source));
        });
        if (!line || line.length <= row.cells.length) return row;
        let next = 0;
        const cells = line.map((cell) => {
          if (!cell || /^[-–—]$/.test(cell)) {
            // 원문이 빈칸(또는 -)이면 AI 칸 중 같은 표시가 있으면 쓰고, 없으면 빈칸
            const same = row.cells[next] && norm(row.cells[next].source) === norm(cell) && cell ? row.cells[next++] : null;
            return same ?? { source: cell, target: cell };
          }
          while (next < row.cells.length && !(row.cells[next].source.trim() && !/^[-–—]$/.test(row.cells[next].source.trim()))) next += 1;
          return row.cells[next++] ?? { source: cell, target: "" };
        });
        return { ...row, cells };
      }),
    };
  });
}

/**
 * 원문 줄마다 같은 결과를 가진 번역 줄을 찾아
 * ① 시험명 짝(같은 시험인지)과 ② 칸 위치(값이 원문과 같은 칸에 있는지)를 본다.
 * strict_columns: 원문 칸 구조가 확실한 파일(CSV·엑셀·Word)이면 칸 수가 다를 때 '직접 확인 필요'로 돌려준다
 */
function check_pairs(source_text: string, blocks: DocBlock[], strict_columns: boolean) {
  // 원문 표의 머리줄(결과 값이 없는 탭 줄)을 기억해 두었다가 칸 이름으로 쓴다
  const source_rows: (ResultRow & { header: string[] | null })[] = [];
  let header: string[] | null = null;
  for (const line of source_text.split("\n")) {
    if (!line.includes("\t")) header = null;
    const row = result_row(line.split("\t"), line);
    if (row) source_rows.push({ ...row, header });
    else if (line.includes("\t")) header = line.split("\t").map((cell) => cell.trim());
  }
  const target_rows: (ResultRow & { ai_name: string })[] = [];
  for (const block of blocks) {
    if (block.kind === "table") {
      for (const row of block.rows) {
        const target = result_row(row.cells.map((cell) => cell.target), row.cells.map((cell) => cell.target).join("\t"));
        const source = result_row(row.cells.map((cell) => cell.source), row.cells.map((cell) => cell.source).join("\t"));
        if (target) target_rows.push({ ...target, ai_name: source?.name ?? "" });
      }
    } else if (block.kind !== "signature") {
      for (const [index, line] of block.target.split("\n").entries()) {
        const target = result_row([line], line);
        const source = result_row([block.source.split("\n")[index] ?? ""], block.source.split("\n")[index] ?? "");
        if (target) target_rows.push({ ...target, ai_name: source?.name ?? "" });
      }
    }
  }
  const used = new Set<number>();
  const mismatch: PairIssue[] = [];
  const unverified: PairIssue[] = [];
  const columns: PairIssue[] = [];
  let cursor = 0;
  for (const row of source_rows) {
    // 같은 결과 값을 가진 번역 줄을 순서대로 찾는다 (못 찾으면 값 대조에서 이미 경고됨)
    let found = -1;
    for (let i = cursor; i < target_rows.length && found === -1; i += 1) if (!used.has(i) && target_rows[i].key === row.key) found = i;
    for (let i = 0; i < cursor && found === -1; i += 1) if (!used.has(i) && target_rows[i].key === row.key) found = i;
    if (found === -1) continue;
    used.add(found);
    cursor = found + 1;
    const target = target_rows[found];
    const issue = { source: row.line, target: target.line };

    // ① 시험명 짝
    const source_ids = test_ids(row.name);
    const target_ids = test_ids(target.name);
    const ai_ids = target.ai_name ? test_ids(target.ai_name) : new Set<string>();
    const shares = (a: Set<string>, b: Set<string>) => [...a].some((id) => b.has(id));
    if (source_ids.size && target_ids.size) {
      if (!shares(source_ids, target_ids) || (ai_ids.size > 0 && !shares(source_ids, ai_ids))) mismatch.push(issue);
      continue;
    }
    if (plain_name(row.name) === plain_name(target.name)) continue;
    const source_marks = anchors(row.name);
    if (source_marks.size) {
      const target_marks = anchors(target.name);
      const target_plain = target.name.toLowerCase();
      if ([...source_marks].every((mark) => target_marks.has(mark) || target_plain.includes(mark))) continue;
      mismatch.push(issue);
      continue;
    }
    unverified.push(issue);
  }
  const column_check = check_columns(source_text, blocks, strict_columns);
  return { mismatch, columns: [...columns, ...column_check.moved], unverified: [...unverified, ...column_check.unverified, ...text_results(source_text)] };
}

/**
 * 칸 위치 대조: 원문 표의 모든 줄(결과 줄뿐 아니라 LOT·날짜·코드가 있는 정보 줄도)에서
 * 지켜야 할 값이 원문과 같은 칸(열)에 있는지 본다. 예: 결과 25가 '기준' 칸으로, LOT가 '비고' 칸으로 옮겨 감.
 * 줄 짝은 '그 줄의 값 묶음'이 같은 번역 표 줄로 찾는다 (값이 바뀐 줄은 값 대조에서 따로 경고됨).
 */
function check_columns(source_text: string, blocks: DocBlock[], strict_columns: boolean) {
  const moved: PairIssue[] = [];
  const unverified: PairIssue[] = [];
  const signature = (cells: string[]) => cells.flatMap((cell) => (cell_values(cell) ? cell_values(cell).split(" ") : [])).sort().join(" ");
  const show_line = (cells: string[]) => cells.map((cell) => cell.trim() || "(빈칸)").join(" | ");
  const target_rows = blocks.flatMap((block) => (block.kind === "table" ? block.rows.map((row) => row.cells.map((cell) => cell.target)) : []));
  const used = new Set<number>();
  let header: string[] | null = null;
  let cursor = 0;
  for (const line of source_text.split("\n")) {
    if (!line.includes("\t")) {
      header = null;
      continue;
    }
    const cells = line.replace(/\s+$/, "").split("\t").map((cell) => cell.trim());
    const sig = signature(cells);
    if (!sig) {
      header = cells;
      continue;
    }
    let found = -1;
    for (let i = cursor; i < target_rows.length && found === -1; i += 1) if (!used.has(i) && signature(target_rows[i]) === sig) found = i;
    for (let i = 0; i < cursor && found === -1; i += 1) if (!used.has(i) && signature(target_rows[i]) === sig) found = i;
    if (found === -1) continue;
    used.add(found);
    cursor = found + 1;
    const target = target_rows[found];
    // 칸 수가 다를 때: 칸 구조가 확실한 원문(CSV·엑셀·Word)이면 뒤를 빈칸으로 채워 같은 칸끼리 비교하고(칸이 줄거나 늘어 값이 밀리면 경고),
    // 칸 구분이 어림인 원문(PDF 글자 간격)이면 위치를 판단하지 않는다 (값·짝 대조는 따로 함)
    if (cells.length !== target.length && !strict_columns) continue;
    const width = Math.max(cells.length, target.length);
    const diff = Array.from({ length: width }, (_, j) => j).filter((j) => cell_values(cells[j] ?? "") !== cell_values(target[j] ?? ""));
    if (!diff.length) continue;
    const label = (j: number) => (header?.[j] ? `'${header[j]}'` : `${j + 1}번째`);
    moved.push({ source: show_line(cells), target: `${show_line(target)} — ${diff.map((j) => `${label(j)} 칸: 원문 ${cells[j] || "(빈칸)"} → 번역 ${target[j]?.trim() || "(빈칸)"}`).join(", ")}` });
  }
  return { moved, unverified };
}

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
/** pair_mismatch: 시험명과 결과의 짝이 원문과 다름 / pair_unverified: 시험명이 번역돼 같은 시험인지 자동으로 판정할 수 없음 → 직접 확인 필요 */
/** column_mismatch: 값이 원문과 다른 칸(열)에 있음 */
export type SourceCheck = { available: boolean; partial: boolean; missing: SourceItem[]; extra: SourceItem[]; ai_source: SourceItem[]; pair_mismatch: PairIssue[]; column_mismatch: PairIssue[]; pair_unverified: PairIssue[]; count: number };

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

export function check_against_source(source_text: string | null, blocks: DocBlock[], partial = false, strict_columns = false): SourceCheck {
  const empty: SourceCheck = { available: Boolean(source_text?.trim()), partial, missing: [], extra: [], ai_source: [], pair_mismatch: [], column_mismatch: [], pair_unverified: [], count: 0 };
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
  const pairs = check_pairs(source_text, blocks, strict_columns);
  return {
    available: true,
    partial,
    missing,
    extra,
    ai_source,
    pair_mismatch: pairs.mismatch,
    column_mismatch: pairs.columns,
    pair_unverified: pairs.unverified,
    count: missing.length + extra.length + pairs.mismatch.length + pairs.columns.length,
  };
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
