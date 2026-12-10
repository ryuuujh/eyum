// 자료에서 읽은 영양값을 원문과 맞춰 본다 (Claude, 12/9 밤 채채 결정)
// 실제 컵또떡 전개도: 받아 적은 글에는 '지방 | [판독 불가](보이는 글자: 0.5g 또는 0.85g) | 2%'인데 칸 뽑기 AI가 '지방 1 g'을 지어 넣었다.
//  ① 원문(판독 불가를 뺀 또렷한 글)에서 근거를 찾지 못한 영양값 → 미리 체크하지 않고 보류 (값은 보이고 사람이 체크하면 적용)
//  ② 값과 %가 맞지 않는 영양값(nutrition_check와 같은 검사) → 같은 방법으로 보류 (사진 자료만)
//
// 12/10 PR #50 리뷰: '지방 | 0.8 g' 다음 줄 '단백질 | 3 g'의 3을 지방 근거로 인정했다 → 영양소마다 '그 영양소의 자리'에서만 찾는다.
// 12/10 PR #50 재검토(정현님): 숫자만 같으면 근거로 인정해서
//   (가) 원문 '나트륨 500 µg'인데 '나트륨 500 mg'이,  (나) '100g당 4 g | 1회(25g)당 1 g' 표에서 '100g당 지방 1 g'이,
//   (다) 원문에 지방 줄이 없는데 '지방 3 g'(단백질 3 g의 3)이 미리 선택됐다.
//  → 근거는 '같은 영양소 줄 · 같은 단위(또는 정확한 환산값) · 같은 기준 칸'에서 저장될 값과 맞을 때만 인정한다. 하나라도 정할 수 없으면 보류(직접 확인):
//   · 저장될 값(단위를 바꾼 뒤의 값)을 원문 값(단위를 같은 방법으로 바꾼 값)과 견준다. 단위가 적히지 않은 원문 숫자는 근거가 아니다
//   · 그 영양소 줄이 원문에 없으면 문서의 다른 곳에서 같은 숫자를 찾지 않는다
//   · 한 줄에 값이 여러 개(기준 칸 여러 개)면 표 머리의 기준이 읽은 기준과 맞는 칸의 값이어야 한다. 머리로 정할 수 없으면 보류
//   · 값 앞에 적힌 기준('1회 제공량당' …)이 읽은 기준('100g당')과 다르면 보류. 읽은 기준의 양(100g)이 원문 어디에도 없으면 보류
import type { Change } from './change';
import { check_nutrition } from './nutrition_check';
import { strip_unclear } from './word_check';
import { LABEL_NUT_NAMES, component_nutrient_amount, label_nutrition_basis, parse_label_nutrition } from './form';
import { NUTRIENT_KEYS, type Nutrition } from './types';

type Key = keyof Nutrition;
const NUM_SRC = '(?<![\\d.])(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:[.,]\\d+)?|(?<![\\d.])\\.\\d+';
const NUM = new RegExp(NUM_SRC, 'g');
const num_of = (raw: string) => {
  const t = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? String(n) : null;
};

// 표시 영양정보 한 줄에서 '영양소 이름 + 숫자 + 단위'만 본다 (기준 '1팩(110g)당' · '내용량 110g당'은 보지 않음) — %·열량 계산 검사용
const NUTRIENT_AMOUNT = /([가-힣A-Za-z]+)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d+)?|\.\d+)\s*(kcal|kj|mg|µg|μg|mcg|g)(?![a-z])(?!\s*당)/gi;
const NOT_NUTRIENT = /^(?:내용량|제공량|총|기준|per|serving|pack|팩|컵|봉|개)$/i;
const NUTRIENTS = ['포화지방', '트랜스지방', '콜레스테롤', '탄수화물', '단백질', '나트륨', '당류', '지방', '열량'];
function amounts(value: string): { name: string; raw: string; n: string }[] {
  return [...value.matchAll(NUTRIENT_AMOUNT)].filter((m) => !NOT_NUTRIENT.test(m[1]))
    .map((m) => ({ name: m[1], raw: `${m[2]}${m[3]}`, n: num_of(m[2]) ?? m[2] }));
}

// ── 원문에서 영양소마다 딸린 값 찾기 ──
// 영양소 이름. 다른 낱말의 뒷부분(글루탐산나트륨 · 유단백질 · 올리고당류)은 영양소 줄이 아니다. '총' · 성적서의 '조'는 붙어도 된다(총 지방 · 조지방 · Total Fat)
const ANY_NUTRIENT = /(?<![가-힣])(?:총\s*|조)?(?:불포화\s*지방|포화\s*지방|트랜스\s*지방|콜레스테롤|탄수화물|단백질|나트륨|당류|첨가당|당알코올|지방|열량|칼로리|에너지|식이\s*섬유|칼슘|칼륨|철분|비타민)|(?<![a-z])(?:unsaturated\s*fat|saturated(?:\s*fat)?|saturates|trans(?:\s*fat)?|cholesterol|(?:total\s*)?carbohydrates?|protein|sodium|added\s*sugars?|(?:total\s*)?sugars?|total\s*fat|fat|energy|calories|dietary\s*fib(?:er|re)|fib(?:er|re)|calcium|potassium|iron|vitamin)/gi;
const NAME_OF: Record<Key, RegExp> = {
  kcal: /^(?:열량|칼로리|에너지|energy|calories)$/i,
  sat_fat_g: /^(?:포화\s*지방|saturated(?:\s*fat)?|saturates)$/i, trans_fat_g: /^(?:트랜스\s*지방|trans(?:\s*fat)?)$/i, cholesterol_mg: /^(?:콜레스테롤|cholesterol)$/i,
  carb_g: /^(?:총\s*)?(?:탄수화물|(?:total\s*)?carbohydrates?)$/i, protein_g: /^(?:총\s*|조)?(?:단백질|protein)$/i, sodium_mg: /^(?:나트륨|sodium)$/i, sugar_g: /^(?:총\s*)?(?:당류|(?:total\s*)?sugars?)$/i,
  fat_g: /^(?:총\s*|조)?(?:지방|total\s*fat|fat)$/i, fiber_g: /^(?:총\s*|조)?(?:식이\s*섬유|dietary\s*fib(?:er|re)|fib(?:er|re))$/i,
};
const UNIT = 'kcal|kj|mg|μg|mcg|kg|g';
const UNIT_WORD = new RegExp(`^(?:${UNIT})$`, 'i');
// 양이 아닌 숫자: 기준치 비율(%), 기준 양('/100g' · '100g당' · '(110g)' · 'per 100 g')
const NOT_AMOUNT = new RegExp(`(?:${NUM_SRC})?\\s*[%％]|\\/\\s*\\d+(?:\\.\\d+)?\\s*(?:g|ml)\\b|\\(?\\s*\\d+(?:\\.\\d+)?\\s*(?:g|ml)\\s*\\)?\\s*당|\\(\\s*\\d+(?:\\.\\d+)?\\s*(?:g|ml)\\s*\\)|per\\s*\\d+(?:\\.\\d+)?\\s*(?:g|ml)\\b`, 'gi');
const AMOUNT = new RegExp(`(${NUM_SRC})\\s*(${UNIT})?(?![a-z])`, 'gi');
const MASS_G: Record<string, number> = { g: 1, mg: 1e-3, 'μg': 1e-6, mcg: 1e-6, kg: 1e3 };
const split_cells = (line: string) => line.split(/[|\t]/);
const cell_count = (line: string) => split_cells(line).length;
const col_at = (line: string, index: number) => (cell_count(line) > 1 ? split_cells(line.slice(0, index)).length - 1 : null);

/** 원문의 값 하나: 저장 단위로 바꾼 값(value) · 적힌 그대로(raw) · 자리(줄 · 칸) */
type Occ = { line: number; col: number | null; at: number; value: number | null; raw: string; kj: boolean; row: number };

/** 값 하나를 그 영양소의 저장 단위(kcal · g · mg)로 바꾼다. 단위가 없거나 다른 종류면 null */
function to_field_unit(key: Key, n: number, unit: string): { value: number; kj: boolean } | null {
  const u = unit.toLowerCase();
  if (key === 'kcal') return u === 'kcal' ? { value: n, kj: false } : u === 'kj' ? { value: n / 4.184, kj: true } : null;
  if (!(u in MASS_G)) return null;
  return { value: (n * MASS_G[u]) / MASS_G[LABEL_NUT_NAMES[key][1]], kj: false };
}

/** 글 한 조각에서 양(숫자 + 단위)들. 단위가 없는 숫자는 hint 단위를 쓴다 */
function amounts_in(key: Key, piece: string, hint: string, where: { line: number; col: number | null; at: number; row: number }): Occ[] {
  const body = piece.replace(NOT_AMOUNT, (m) => ' '.repeat(m.length));
  return [...body.matchAll(AMOUNT)].flatMap((m) => {
    const n = Number(num_of(m[1]) ?? NaN);
    if (!Number.isFinite(n)) return [];
    const unit = m[2] ?? hint;
    const conv = unit ? to_field_unit(key, n, unit) : null;
    // 단위가 다른 종류(열량 줄의 g · 지방 줄의 kcal)면 그 영양소의 양이 아니다
    if (unit && !conv) return [];
    return [{ ...where, at: where.at + m.index, value: conv?.value ?? null, raw: `${m[1]}${unit ? ` ${unit}` : ''}`, kj: conv?.kj ?? false }];
  });
}

/** 같은 칸 수로 이어지는 표에서 위쪽 줄들 (가까운 줄부터) */
function rows_above(lines: string[], i: number): number[] {
  const n = cell_count(lines[i]);
  const out: number[] = [];
  if (n < 2) return out;
  for (let j = i - 1; j >= 0 && cell_count(lines[j]) === n; j--) out.push(j);
  return out;
}
function rows_below(lines: string[], i: number): number[] {
  const n = cell_count(lines[i]);
  const out: number[] = [];
  if (n < 2) return out;
  for (let j = i + 1; j < lines.length && cell_count(lines[j]) === n; j++) out.push(j);
  return out;
}
/** 표 머리 칸에 적힌 단위 ('함량(g)' · '단위: mg') */
function header_unit(lines: string[], i: number, col: number | null): string {
  if (col == null) return '';
  for (const j of rows_above(lines, i)) {
    const m = new RegExp(`[(\\[（]\\s*(${UNIT})\\s*(?:\\/[^)\\]）]*)?[)\\]）]|단위\\s*[:：]?\\s*(${UNIT})(?![a-z])`, 'i').exec(split_cells(lines[j])[col] ?? '');
    if (m) return m[1] ?? m[2];
  }
  return '';
}

/** 원문에서 한 영양소에 딸린 값들 */
function occurrences(lines: string[], key: Key): Occ[] {
  const out: Occ[] = [];
  const is_mine = NAME_OF[key];
  let row = 0;
  lines.forEach((line, i) => {
    const marks = [...line.matchAll(ANY_NUTRIENT)];
    marks.forEach((m, k) => {
      if (!is_mine.test(m[0].trim())) return;
      row++;
      const start = m.index + m[0].length;
      const own = line.slice(start, marks[k + 1]?.index ?? line.length);
      // 이름 바로 뒤 괄호의 단위('나트륨(mg/100g)'), 같은 줄의 단위만 적힌 칸('나트륨 | 173.2 | mg')
      const head = new RegExp(`^\\s*[(\\[（]\\s*(${UNIT})(?![a-z])`, 'i').exec(own)?.[1] ?? '';
      const pieces = cell_count(line) > 1 ? split_cells(own) : [own];
      // 엑셀 · 표 파일은 칸이 '열 제목: 값'으로 온다 ('단위: mg' · '함량(g): 3')
      const unit_cell = pieces.map((p) => p.replace(/^[^:：]*[:：]/, '').replace(/\/\s*\d+\s*(?:g|ml)\s*$/i, '').trim()).find((p) => UNIT_WORD.test(p)) ?? '';
      const in_cell = (p: string) => new RegExp(`[(\\[（]\\s*(${UNIT})\\s*(?:\\/[^)\\]）]*)?[)\\]）]\\s*[:：]`, 'i').exec(p)?.[1] ?? '';
      const name_col = col_at(line, m.index);
      let at = start;
      const found: Occ[] = [];
      pieces.forEach((p, n) => {
        const col = name_col == null ? null : name_col + n;
        found.push(...amounts_in(key, p, in_cell(p) || head || unit_cell || header_unit(lines, i, col), { line: i, col, at, row }));
        at += p.length + 1;
      });
      if (found.length) { out.push(...found); return; }
      // 이름만 있고 값이 없는 자리: 다음 줄이 값만 적힌 줄일 때 그 줄(칸 수가 같으면 같은 칸)에서 찾는다
      const next = lines[i + 1] ?? '';
      if (!next.trim() || next.match(ANY_NUTRIENT)) return;
      const below = split_cells(next);
      if (name_col != null && cell_count(line) === below.length) {
        const before = below.slice(0, name_col).join('|').length + (name_col ? 1 : 0);
        out.push(...amounts_in(key, below[name_col], head, { line: i + 1, col: name_col, at: before, row }));
      } else if (marks.length === 1) out.push(...amounts_in(key, next, head, { line: i + 1, col: null, at: 0, row }));
    });
  });
  if (key !== 'kcal') return out;
  // 열량은 이름 없이 '268kcal'만 따로 적히는 일이 많다 → 단위가 붙은 열량 숫자는 어디에 있든 후보다 ('2,000 kcal 기준' 문장은 열량이 아니다)
  const seen = new Set(out.map((o) => `${o.line}:${o.at}`));
  lines.forEach((line, i) => {
    for (const m of line.matchAll(new RegExp(`(${NUM_SRC})\\s*(kcal|kj)(?![a-z])(?!\\s*(?:을|를)?\\s*기준)`, 'gi'))) {
      if (seen.has(`${i}:${m.index}`)) continue;
      const n = Number(num_of(m[1]) ?? NaN);
      const conv = Number.isFinite(n) ? to_field_unit('kcal', n, m[2]) : null;
      if (conv) out.push({ line: i, col: col_at(line, m.index), at: m.index, value: conv.value, raw: `${m[1]} ${m[2]}`, kj: conv.kj, row: -1 - i });
    }
  });
  return out;
}

// ── 기준 (100g당 · 1회 제공량당 · 1팩(110g)당) ──
type Basis = { amount: number | null; kind: 'serving' | 'total' | 'pack' | null };
function basis_of(text: string): Basis | null {
  const t = text.normalize('NFKC');
  const m = /(\d+(?:\.\d+)?)\s*(g|ml)(?![a-z])/i.exec(t);
  const kind = /1\s*회|제공량|분량|serving/i.test(t) ? 'serving' : /총\s*내용량|내용량|total|whole|net/i.test(t) ? 'total' : /\d+\s*(?:개|컵|봉|팩|포|조각|인분)|per\s*(?:pack|cup|piece|bar|bag)/i.test(t) ? 'pack' : null;
  return m || kind ? { amount: m ? Number(m[1]) : null, kind } : null;
}
/** 두 기준이 같은가. 견줄 수 없으면 null */
function same_basis(a: Basis | null, b: Basis | null): boolean | null {
  if (!a || !b) return null;
  if (a.amount != null && b.amount != null) return a.amount === b.amount;
  if (a.kind && b.kind) return a.kind === b.kind;
  // 한쪽은 양만(100g당), 다른 쪽은 말만(1회 제공량당): 100g당은 1회 제공량 · 총 내용량과 다른 기준으로 본다
  return (a.amount === 100 && b.amount == null) || (b.amount === 100 && a.amount == null) ? false : null;
}
// 기준을 적은 말 ('100g당' · '1회 제공량(30g)당' · 'per serving' · '(mg/100g)' · '1회 제공량 기준')
const BASIS_TEXT = /(?:(?:1\s*회\s*(?:제공량|분량)|총\s*내용량|\d+\s*(?:개|컵|봉|팩|회|인분|포|조각))\s*)?(?:\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\)|\d+(?:\.\d+)?\s*(?:g|ml))\s*당|(?:1\s*회\s*(?:제공량|분량)|총\s*내용량)\s*당|\d+\s*(?:개|컵|봉|팩|포|조각)\s*당|per\s*(?:serving(?:\s*\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\))?|\d+(?:\.\d+)?\s*(?:g|ml)\b)|\/\s*\d+(?:\.\d+)?\s*(?:g|ml)\b|(?:1\s*회\s*)?(?:제공량|분량)\s*(?:\([^)]*\)\s*)?기준/gi;
const bases_in = (text: string) => [...text.matchAll(BASIS_TEXT)].map((m) => basis_of(m[0])).filter((b): b is Basis => !!b);

/** 값이 놓인 칸의 표 머리 기준. 머리 줄에 기준 칸이 둘 이상이고 그 아래 칸들에 실제 양이 적혀 있을 때만(기준 칸이 여러 개인 표) 쓴다 */
function column_basis(lines: string[], o: Occ, amount_cols: (line: number) => Set<number>): Basis | null | undefined {
  if (o.col == null) return undefined;
  const cols = amount_cols(o.line);
  for (const j of rows_above(lines, o.line)) {
    if (lines[j].match(ANY_NUTRIENT)) continue;   // 영양소 줄은 표 머리가 아니다 ('지방 | 3 g | 0.8 g'의 '3 g'을 기준으로 읽지 않게)
    const cells = split_cells(lines[j]).map((c) => (bases_in(c)[0] ?? (/^\s*(?:1\s*회\s*(?:제공량|분량)|총\s*내용량)[^|]*$|^\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*$/i.test(c) ? basis_of(c) : null)));
    const over_amounts = cells.filter((b, c) => b && cols.has(c)).length;
    if (over_amounts >= 2) return cells[o.col] ?? null;
  }
  return undefined;
}
/** 값이 든 칸에서 값 앞까지의 글 (칸이 없는 줄이면 '') */
const cell_before = (lines: string[], o: Occ) => (o.col == null ? '' : lines[o.line].slice(0, o.at).split(/[|\t]/).pop() ?? '');
/** 값 앞에서 가장 가까운 '기준을 적은 줄'의 기준. 그 줄에 기준이 둘 이상이면(칸 없이 적은 병기표) 정할 수 없다(null). 없으면 undefined */
function basis_before(lines: string[], o: Occ): Basis | null | undefined {
  // 값과 같은 칸에 기준이 적혀 있으면 그 기준이다 ('100g당: 4 g' · '1회(25g)당 1 g')
  const own = bases_in(cell_before(lines, o));
  if (own.length) return own[own.length - 1];
  for (let j = o.line; j >= 0 && j >= o.line - 20; j--) {
    if (/^\s*\[조각 \d+\]\s*$/.test(lines[j])) break;
    const found = bases_in(j === o.line ? lines[j].slice(0, o.at) : lines[j]);
    if (found.length === 1) return found[0];
    if (found.length > 1) return found.every((b) => same_basis(b, found[0]) === true) ? found[0] : null;
  }
  return undefined;
}

const fmt = (n: number) => String(Number(n.toFixed(4)));
const squeeze = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/**
 * 자료에서 읽은 영양값(표시 영양정보 · 구성품 영양) 가운데 원문에서 근거를 찾지 못한 값에 보류 이유(hold)를 붙인다.
 * photo(기본): 사진에서 받아 적은 글이면 값과 % · 열량 계산이 안 맞는 숫자도 보류한다
 */
export function hold_unsupported_numbers(changes: Change[], source: string, opts: { photo?: boolean } = {}): Change[] {
  const photo = opts.photo !== false;
  const look = photo ? '사진을 보고' : '자료를 보고';
  const clear = strip_unclear(source, ' ').normalize('NFKC');
  const lines = clear.split(/\r?\n/);
  const cache = new Map<Key, Occ[]>();
  const occ = (key: Key) => { if (!cache.has(key)) cache.set(key, occurrences(lines, key)); return cache.get(key)!; };
  // 표의 어느 칸에 양이 적혀 있는가 (% 칸 · 이름 칸은 아님)
  const amount_cols = (line: number) => {
    const rows = new Set([line, ...rows_above(lines, line), ...rows_below(lines, line)]);
    return new Set(NUTRIENT_KEYS.flatMap((k) => occ(k)).filter((o) => o.col != null && rows.has(o.line) && o.value != null).map((o) => o.col!));
  };
  const scopes = [...new Set(changes.filter((c) => /^component:[^:]+:nutrition\./.test(c.key)).map((c) => squeeze(c.scope.replace(/\(새 구성품\)\s*$/, ''))).filter((s) => s.length >= 2))];
  /** 값이 놓인 칸의 머리가 이 구성품 이름인가 (구성품마다 칸이 나뉜 표). 다른 구성품 칸이면 false, 알 수 없으면 null */
  const scope_ok = (o: Occ, mine: string): boolean | null => {
    if (o.col == null || !mine) return null;
    // 값과 같은 칸의 열 제목('떡볶이떡-S: 0.5 g') → 위쪽 머리 줄 차례로 본다
    for (const text of [cell_before(lines, o), ...rows_above(lines, o.line).map((j) => split_cells(lines[j])[o.col!] ?? '')]) {
      const cell = squeeze(text).replace(/[:：]$/, '');
      if (cell.length < 2) continue;
      const fits = scopes.filter((s) => s === cell || s.includes(cell) || cell.includes(s));
      if (fits.length === 1) return fits[0] === mine;
      if (fits.length > 1) return fits.includes(cell) ? cell === mine : null;
    }
    return null;
  };

  /** 값 하나(저장될 값)의 근거를 찾는다. 근거가 있으면 null, 없으면 이유 */
  const why_not = (key: Key, value: number, basis: Basis | null, mine: string, whole: boolean, unit_read: boolean): string | null => {
    const [name, unit] = LABEL_NUT_NAMES[key];
    const shown = `${name} ${fmt(value)}${unit}`;
    const all = occ(key);
    // 그 영양소 줄이 아예 없으면 문서의 다른 곳에서 같은 숫자를 찾지 않는다. 줄은 있는데 또렷한 값이 없으면(판독 불가) 없는 숫자
    if (!all.length) return lines.some((l) => [...l.matchAll(ANY_NUTRIENT)].some((m) => NAME_OF[key].test(m[0].trim()))) ? `${shown}은(는) 자료에 없는 숫자` : `${shown}: 자료에 ${name} 줄이 없음`;
    // 단위가 적히지 않은 원문 숫자: 읽은 값에도 단위가 없으면 그 칸의 기본 단위(g · mg · kcal)로 견준다. 읽은 값에만 단위가 붙었으면 근거가 아니다
    const known = all.flatMap((o) => (o.value != null ? [o] : unit_read ? [] : [{ ...o, value: Number(num_of(o.raw) ?? NaN) }])).filter((o) => Number.isFinite(o.value));
    // 열량: kcal로 적힌 값이 있으면 그 값만 본다. kJ만 있으면 kJ를 바꾼 값과 견준다
    const pool = key === 'kcal' && known.some((o) => !o.kj) ? known.filter((o) => !o.kj) : known;
    const eq = (o: Occ) => Math.abs(o.value! - value) <= (o.kj ? 1e-3 : 1e-9 * Math.max(1, Math.abs(value)));
    const match = pool.filter(eq);
    if (!match.length) {
      const same_digits = all.find((o) => Number(num_of(o.raw.split(' ')[0]) ?? NaN) === value);
      if (same_digits && same_digits.value == null) return `${shown}: 자료의 ${same_digits.raw}에 단위가 없음`;
      if (same_digits) return `${shown}: 자료에는 ${same_digits.raw}(= ${fmt(same_digits.value!)}${unit})로 적혀 단위가 다름`;
      return `${shown}은(는) 자료에 없는 숫자`;
    }
    let reason = '';
    for (const o of match) {
      const col = column_basis(lines, o, amount_cols);
      const near = col === undefined ? basis_before(lines, o) : col;
      const basis_fit = basis && near ? same_basis(basis, near) : near === null && col !== undefined ? false : null;
      const scope_fit = scope_ok(o, mine);
      if (basis_fit === false) { reason ||= `${shown}: 자료에 적힌 기준이 읽은 기준과 다름`; continue; }
      if (scope_fit === false) { reason ||= `${shown}: 다른 구성품 칸의 값`; continue; }
      // 같은 줄(구성품 값) · 문서 전체(표시 영양정보)에 다른 값이 같이 있으면 기준이나 구성품 칸으로 가려져야 한다
      const others = pool.filter((x) => !eq(x) && (whole || x.row === o.row));
      if (others.length && basis_fit !== true && scope_fit !== true) {
        reason ||= `${shown}: 자료에 ${name} 값이 여러 개(${[...new Set(pool.filter((x) => whole || x.row === o.row).map((x) => x.raw))].join(' · ')})라 어느 기준의 값인지 알 수 없음`;
        continue;
      }
      return null;
    }
    return reason;
  };
  /** 읽은 기준의 양(100g · 110g)이나 말(1회 제공량)이 원문에 있는가 */
  const basis_grounded = (text: string): boolean => {
    const b = basis_of(text);
    if (!b) return true;
    if (b.amount != null) return new RegExp(`(?<![\\d.])${String(b.amount).replace('.', '\\.')}\\s*(?:g|ml)(?![a-z])`, 'i').test(clear);
    return b.kind === 'serving' ? /1\s*회|제공량|분량|serving/i.test(clear) : b.kind === 'total' ? /내용량|total|net/i.test(clear) : true;
  };

  const mismatches = check_nutrition(clear).map((m) => {
    const name = NUTRIENTS.find((k) => new RegExp(`${k}[^\\d]{0,12}${m.found.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(m.text))
      ?? (/kcal/i.test(m.found) ? '열량' : '');
    return { ...m, name, n: num_of(m.found.match(/\d+(?:[.,]\d+)?/)?.[0] ?? '') };
  });
  return changes.map((c) => {
    if (c.value == null || c.hold) return c;
    const label = /^product:[^:]+:label_nutrition$/.test(c.key);
    const comp = /^component:[^:]+:nutrition\.([a-z_]+)$/.exec(c.key);
    if (!label && !comp) return c;
    // 저장될 값: 표시 영양정보는 읽은 글을 적용 규칙 그대로 풀고, 구성품 값은 그 칸의 단위로 바꾼 값
    const reasons: string[] = [];
    if (label) {
      const read = parse_label_nutrition(c.value);
      const basis_text = label_nutrition_basis(c.value);
      const basis = basis_text ? basis_of(basis_text) : null;
      const value_lines = c.value.normalize('NFKC').split(/\r?\n/);
      for (const k of NUTRIENT_KEYS) {
        if (!read.values[k]) continue;
        const why = why_not(k, Number(read.values[k]), basis, '', photo, occurrences(value_lines, k).some((o) => o.value != null));
        if (why) reasons.push(why);
      }
      if (!reasons.length && basis_text && !basis_grounded(basis_text)) reasons.push(`읽은 기준 '${basis_text}'이 자료에 없음`);
    } else if (comp) {
      // 칸 이름이 영양 항목 키가 아니면 칸 표시 이름으로 찾는다 (긴 이름 먼저: 포화지방 ⊃ 지방)
      const by_label = [...NUTRIENT_KEYS].sort((a, b) => LABEL_NUT_NAMES[b][0].length - LABEL_NUT_NAMES[a][0].length).find((k) => c.label.includes(LABEL_NUT_NAMES[k][0]));
      const key = (NUTRIENT_KEYS as string[]).includes(comp[1]) ? (comp[1] as Key) : by_label;
      const v = key ? component_nutrient_amount(key, c.value) : '';
      if (key && v) {
        const unit_read = new RegExp(`(?:${UNIT})(?![a-z])`, 'i').test(c.value.normalize('NFKC').replace(NOT_AMOUNT, ' '));
        const why = why_not(key, Number(v), { amount: 100, kind: null }, squeeze(c.scope.replace(/\(새 구성품\)\s*$/, '')), false, unit_read);
        if (why) reasons.push(why);
      }
    }
    if (reasons.length) return { ...c, hold: `${reasons.join(' / ')}. ${look} 직접 입력` };
    if (!photo) return c;
    const got = label ? amounts(c.value) : [...c.value.matchAll(NUM)].map((m) => ({ name: c.label, raw: m[0], n: num_of(m[0]) ?? m[0] }));
    // 12/9 밤 채채: 열량과 탄수화물 · 단백질 · 지방 계산이 안 맞으면 그 넷 중 하나라도 든 영양값을 보류한다 (어느 숫자가 틀렸는지 모름)
    const energy = mismatches.find((m) => m.name === '열량' && m.expected.startsWith('계산하면'));
    if (energy && got.some((a) => /열량|탄수화물|단백질|(?<![화스])지방/.test(a.name))) {
      return { ...c, hold: `열량 ${energy.found}과 탄수화물·단백질·지방 ${energy.expected.replace('계산하면 ', '계산(')})이 맞지 않음. 사진을 보고 확인` };
    }
    const off = mismatches.find((m) => m.name && got.some((a) => a.n === m.n && (a.name.includes(m.name) || m.name.includes(a.name))));
    if (off) return { ...c, hold: `${off.name} ${off.found}이(가) 표의 %·열량과 맞지 않음(${off.expected}). 사진을 보고 확인` };
    return c;
  });
}
