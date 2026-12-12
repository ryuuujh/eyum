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
import { flavors_in, has_variant_mark, other_variant_name, same_name_base, strip_unclear } from './word_check';
import { PRODUCT_NAME_LINE } from './read_compare';
import { same_product_name } from './extract';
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
const ANY_NUTRIENT = /(?<![가-힣])(?:총\s*|조)?(?:불포화\s*지방|포화\s*지방|트랜스\s*지방|콜레스테롤|탄수화물|단백질|나트륨|당류|첨가당|당알코올|지방|열량|칼로리|에너지|식이\s*섬유|칼슘|칼륨|철분|비타민)|(?<![a-z])(?:unsaturated\s*fat|saturated(?:\s*fat)?|saturates|trans(?:\s*fat)?|cholesterol|(?:total\s*)?carbohydrates?|protein|sodium|added\s*sugars?|(?:total\s*)?sugars?|total\s*fat|fat|energy|calories|dietary\s*fib(?:er|re)|fib(?:er|re)|calcium|potassium|iron|vitamin)(?![a-rt-z])/gi;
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
type Occ = { line: number; col: number | null; at: number; value: number | null; raw: string; kj: boolean; row: number; note?: string; noted?: string };

/** 값 하나를 그 영양소의 저장 단위(kcal · g · mg)로 바꾼다. 단위가 없거나 다른 종류면 null */
function to_field_unit(key: Key, n: number, unit: string): { value: number; kj: boolean } | null {
  const u = unit.toLowerCase();
  if (key === 'kcal') return u === 'kcal' ? { value: n, kj: false } : u === 'kj' ? { value: n / 4.184, kj: true } : null;
  if (!(u in MASS_G)) return null;
  return { value: (n * MASS_G[u]) / MASS_G[LABEL_NUT_NAMES[key][1]], kj: false };
}

// 12/10 스스로 점검: 영양소 이름 뒤에 숫자만 있으면 그 영양소의 값으로 봐서 '지방 (소스 중량 3 g)' · '지방 제외 중량 3 g' · '불검출 (검출한계 5 mg)' · '지방 0.5 g 미만'이 근거가 됐다.
//  → 뒤집는다: 이름과 숫자 사이(표에서는 값이 든 칸)에 '아는 말'(함량 · 약 · 단위 · 기준 표기 · 엑셀 열 제목)만 있을 때만 그 영양소의 값이다. 모르는 낱말이 끼면 값으로 세지 않는다.
//    '미만 · 이하 · 약 · ±'가 붙은 값은 따로 표시해 두고(note), 읽은 값에 그 말이 없으면 근거로 인정하지 않는다
const PLAIN_WORD = /함량|총량|값|수치|결과값?|측정값|분석값|시험\s*결과|content|amount|result|value/gi;
const QUALIFIER = /약|최대|최소|미만|이하|이상|초과|내외|정도|전후|about|approx\.?|less\s*than|not\s*more\s*than|max\.?|min\.?|[<>≤≥±~∼]/gi;
const UNIT_ANY = new RegExp(`(?:${UNIT})(?![a-z])`, 'gi');
/** 이름과 숫자 사이의 글에 모르는 낱말이 없는가 */
const clean_gap = (gap: string) => !/[가-힣A-Za-z]/.test(gap.replace(BASIS_TEXT, ' ').replace(NOT_AMOUNT, ' ').replace(PLAIN_WORD, ' ').replace(QUALIFIER, ' ').replace(UNIT_ANY, ' '));
const qualifier_in = (text: string) => text.replace(NOT_AMOUNT, ' ').match(QUALIFIER)?.[0].trim() ?? '';

/** 글 한 조각에서 양(숫자 + 단위)들. 단위가 없는 숫자는 hint 단위를 쓴다. 앞의 글에 모르는 낱말이 있는 숫자는 세지 않는다 */
function amounts_in(key: Key, piece: string, hint: string, where: { line: number; col: number | null; at: number; row: number }, cell_label = false): Occ[] {
  const body = piece.replace(NOT_AMOUNT, (m) => ' '.repeat(m.length));
  // 표의 칸은 '열 제목: 값'으로 올 수 있다 (엑셀). 열 제목은 무슨 말이든 된다
  let from = cell_label ? (/^[^:：]*[:：]/.exec(piece)?.[0].length ?? 0) : 0;
  const all = [...body.matchAll(AMOUNT)].filter((m) => m.index >= from);
  return all.flatMap((m, k) => {
    const gap = piece.slice(from, m.index);
    const end = m.index + m[0].length;
    from = end;
    const n = Number(num_of(m[1]) ?? NaN);
    if (!Number.isFinite(n) || !clean_gap(gap)) return [];
    const unit = m[2] ?? hint;
    const conv = unit ? to_field_unit(key, n, unit) : null;
    // 단위가 다른 종류(열량 줄의 g · 지방 줄의 kcal)면 그 영양소의 양이 아니다
    if (unit && !conv) return [];
    const after = piece.slice(end, all[k + 1]?.index ?? piece.length);
    const lead = qualifier_in(gap);
    const note = lead || (/^\s*[)\]]?\s*(?:미만|이하|이상|초과|내외|정도|전후|[±~∼]|-\s*\d)/.exec(after)?.[0].replace(/[\s)\]]/g, '') ?? '');
    return [{ ...where, at: where.at + m.index, value: conv?.value ?? null, raw: `${m[1]}${unit ? ` ${unit}` : ''}`, kj: conv?.kj ?? false, ...(note ? { note, noted: lead ? `${lead} ${m[0].trim()}` : `${m[0].trim()} ${note}` } : {}) }];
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

// 12/10 PR #50 3차: 값이 빈 '지방' 줄 아래 '소스 중량: 3 g'의 3 g을 지방 값으로 읽었다 → 다른 이름표가 붙은 숫자는 그 영양소의 값이 아니다.
//  이름 아래 줄에서 값을 찾는 것은 그 줄(칸)이 '값만 적힌 줄'일 때뿐이고, 같은 줄에서도 이름과 숫자 사이에 다른 이름표('소스 중량:')가 있으면 세지 않는다
const WORDLESS = new RegExp(`${NUM_SRC}|(?:${UNIT})(?![a-z])|[%％]|약|이하|미만|이상|초과|당|per|about|[\\s()\\[\\]（）/·.,~\\-–<>≤≥±:：|\\t]`, 'gi');
const value_only = (text: string) => /\d/.test(text) && !text.replace(BASIS_TEXT, ' ').replace(WORDLESS, '').trim();
const LEAD_WORD = /crude|total|항목명?|영양\s*(?:성분|소|정보)|성분명?|구분|(?:시험|검사|분석)\s*항목|nutrition\s*facts|nutrients?|items?|parameters?|tests?|및|중|and|of\s*which/gi;
/** 영양소 이름 앞의 글에 모르는 낱말이 없는가 (앞에 적힌 다른 영양소와 그 값 · 열 제목 · 번호는 된다) */
const clean_lead = (lead: string) => !/[가-힣A-Za-z]/.test(lead.replace(/^[^:：]*[:：]/, ' ').replace(ANY_NUTRIENT, ' ').replace(BASIS_TEXT, ' ').replace(NOT_AMOUNT, ' ').replace(AMOUNT, ' ')
  .replace(LEAD_WORD, ' ').replace(PLAIN_WORD, ' ').replace(QUALIFIER, ' ').replace(UNIT_ANY, ' ').replace(/(?:^|[\s(])[가-하A-Za-z][.)]/g, ' '));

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
      // 이름이 다른 낱말의 앞부분이면 그 영양소가 아니다 (지방산 · 나트륨염 · 단백질분해물). '함량'이 붙거나, 포화 · 트랜스지방의 '산'은 같은 영양소다
      const tail = line.slice(start);
      if (/^[가-힣]/.test(tail) && !/^(?:함량|총량)(?![가-힣])/.test(tail) && !((key === 'sat_fat_g' || key === 'trans_fat_g') && /^산(?![가-힣])/.test(tail))) return;
      // 이름 앞(같은 칸 · 같은 줄)에 다른 낱말이 있으면 그 영양소의 줄이 아니다 ('지방 유래 열량 27 kcal'의 열량)
      const cell_start = cell_count(line) > 1 ? Math.max(line.lastIndexOf('|', m.index - 1), line.lastIndexOf('\t', m.index - 1)) + 1 : 0;
      if (!clean_lead(line.slice(cell_start, m.index))) return;
      const own = line.slice(start + (/^산/.test(tail) ? 1 : 0), marks[k + 1]?.index ?? line.length);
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
        found.push(...amounts_in(key, p, in_cell(p) || head || unit_cell || header_unit(lines, i, col), { line: i, col, at, row }, name_col != null && n > 0));
        at += p.length + 1;
      });
      if (found.length) { out.push(...found); return; }
      // 이름만 있고 값이 없는 자리: 다음 줄이 값만 적힌 줄일 때 그 줄(칸 수가 같으면 같은 칸)에서 찾는다
      const next = lines[i + 1] ?? '';
      if (!next.trim() || next.match(ANY_NUTRIENT)) return;
      const below = split_cells(next);
      if (name_col != null && cell_count(line) === below.length) {
        const before = below.slice(0, name_col).join('|').length + (name_col ? 1 : 0);
        if (value_only(below[name_col])) out.push(...amounts_in(key, below[name_col], head, { line: i + 1, col: name_col, at: before, row }));
      } else if (marks.length === 1 && value_only(next)) out.push(...amounts_in(key, next, head, { line: i + 1, col: null, at: 0, row }));
    });
  });
  if (key !== 'kcal') return out;
  // 열량은 이름 없이 '268kcal'만 따로 적히는 일이 많다 → 단위가 붙은 열량 숫자는 어디에 있든 후보다 ('2,000 kcal 기준' 문장은 열량이 아니다)
  const seen = new Set(out.map((o) => `${o.line}:${o.at}`));
  lines.forEach((line, i) => {
    for (const m of line.matchAll(new RegExp(`(${NUM_SRC})\\s*(kcal|kj)(?![a-z])(?!\\s*(?:을|를)?\\s*기준)`, 'gi'))) {
      if (seen.has(`${i}:${m.index}`)) continue;
      const cell_start = cell_count(line) > 1 ? Math.max(line.lastIndexOf('|', m.index - 1), line.lastIndexOf('\t', m.index - 1)) + 1 : 0;
      if (!clean_lead(line.slice(cell_start, m.index))) continue;   // 다른 이름표가 붙은 열량 숫자는 세지 않는다 ('지방 유래 열량 27 kcal')
      const n = Number(num_of(m[1]) ?? NaN);
      const conv = Number.isFinite(n) ? to_field_unit('kcal', n, m[2]) : null;
      if (conv) out.push({ line: i, col: col_at(line, m.index), at: m.index, value: conv.value, raw: `${m[1]} ${m[2]}`, kj: conv.kj, row: -1 - i });
    }
  });
  return out;
}

// ── 기준 (100g당 · 1회 제공량당 · 1팩(110g)당) ──
type Basis = { amount: number | null; unit?: 'g' | 'ml' | null; kind: 'serving' | 'total' | 'pack' | null };
function basis_of(text: string): Basis | null {
  const t = text.normalize('NFKC');
  const m = /(\d+(?:\.\d+)?)\s*(g|ml)(?![a-z])/i.exec(t);
  const kind = /1\s*회|제공량|분량|serving/i.test(t) ? 'serving' : /총\s*내용량|내용량|total|whole|net/i.test(t) ? 'total' : /\d+\s*(?:개|컵|봉|팩|포|조각|인분)|per\s*(?:pack|cup|piece|bar|bag)/i.test(t) ? 'pack' : null;
  return m || kind ? { amount: m ? Number(m[1]) : null, unit: m ? (m[2].toLowerCase() as 'g' | 'ml') : null, kind } : null;
}
/** 두 기준이 같은가. 견줄 수 없으면 null */
function same_basis(a: Basis | null, b: Basis | null): boolean | null {
  if (!a || !b) return null;
  // 12/10 PR #50 3차: 양의 숫자만 같으면 같은 기준으로 봐서 '100mL당'을 '100g당'으로 읽은 값이 통과했다 → 질량(g) · 부피(mL)도 같아야 한다
  if (a.amount != null && b.amount != null) return a.amount === b.amount && (!a.unit || !b.unit || a.unit === b.unit);
  if (a.kind && b.kind) return a.kind === b.kind;
  // 한쪽은 양만(100g당), 다른 쪽은 말만(1회 제공량당): 100g당은 1회 제공량 · 총 내용량과 다른 기준으로 본다
  return (a.amount === 100 && b.amount == null) || (b.amount === 100 && a.amount == null) ? false : null;
}
// 기준을 적은 말 ('100g당' · '1회 제공량(30g)당' · 'per serving' · '(mg/100g)' · '1회 제공량 기준')
const BASIS_TEXT = /(?:(?:1\s*회\s*(?:제공량|분량)|총\s*내용량|\d+\s*(?:개|컵|봉|팩|회|인분|포|조각))\s*)?(?:\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\)|\d+(?:\.\d+)?\s*(?:g|ml))\s*당|(?:1\s*회\s*(?:제공량|분량)|총\s*내용량)\s*당|\d+\s*(?:개|컵|봉|팩|포|조각)\s*당|per\s*(?:serving(?:\s*\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\))?|\d+(?:\.\d+)?\s*(?:g|ml)\b)|\/\s*\d+(?:\.\d+)?\s*(?:g|ml)\b|(?:1\s*회\s*)?(?:제공량|분량)\s*(?:\([^)]*\)\s*)?기준/gi;
const bases_in = (text: string) => [...text.matchAll(BASIS_TEXT)].map((m) => basis_of(m[0])).filter((b): b is Basis => !!b);

// 12/10 스스로 점검: g · mL로 적힌 기준만 알아봐서 '100cc당' · '100 밀리리터당' · '1kg당'은 기준이 없는 자료로 보고 통과시켰다.
//  → '…당 · per …' 꼴인데 읽을 수 없는 기준, 조건이 붙은 기준은 '정할 수 없는 기준'으로 보고 미리 선택하지 않는다
const OTHER_BASIS = /(?:\d+(?:[.,]\d+)?\s*(?:[a-z]{1,10}|[가-힣]{1,5})|[가-힣]{1,6})\s*(?:\([^)]*\)\s*)?당(?![가-힣])|\bper\s+[\w.]+|\/\s*\d+(?:\.\d+)?\s*(?!kcal|kj|cal\b)[a-z가-힣]+/i;
const BASIS_CONDITION = /건조\s*(?:기준|물|중량)|건물\s*기준|무수물|고형분|조리\s*(?:후|전|시)|섭취\s*시|희석|물\s*(?:포함|제외)|dry\s*(?:basis|weight|matter)|as\s*(?:prepared|sold|consumed)|drained|cooked|prepared/i;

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
/** 값과 같은 칸(칸 없는 줄이면 값 바로 앞)에 적힌 기준 ('100g당: 4 g' · '1회(25g)당 1 g'). 그 값만의 기준이다 */
function own_basis(lines: string[], o: Occ): Basis | undefined {
  let before = cell_before(lines, o);
  if (o.col == null) {
    // 칸 없는 줄: 영양소 이름이나 앞의 다른 값 뒤부터 이 값 앞까지만 본다 ('지방 100g당 4 g 1회(25g)당 1 g'). 이름 앞에 몰아 적은 기준들은 어느 값의 것인지 알 수 없다
    before = lines[o.line].slice(0, o.at);
    let cut = 0;
    for (const m of before.matchAll(ANY_NUTRIENT)) cut = Math.max(cut, m.index + m[0].length);
    for (const m of before.replace(BASIS_TEXT, (t) => '§'.repeat(t.length)).matchAll(AMOUNT)) cut = Math.max(cut, m.index + m[0].length);
    before = before.slice(cut);
  }
  const own = bases_in(before);
  return own.length ? own[own.length - 1] : undefined;
}
/** 값 앞에서 가장 가까운 '기준을 적은 줄'의 기준. 그 줄에 기준이 둘 이상이면(칸 없이 적은 병기표) 정할 수 없다(null). 없으면 undefined */
function basis_before(lines: string[], o: Occ): Basis | null | undefined {
  const own = own_basis(lines, o);
  if (own) return own;
  for (let j = o.line; j >= 0 && j >= o.line - 20; j--) {
    if (/^\s*\[조각 \d+\]\s*$/.test(lines[j])) break;
    const text = j === o.line ? lines[j].slice(0, o.at) : lines[j];
    const found = bases_in(text);
    // 읽을 수 없는 기준('100cc당' · '1kg당' · '1큰술당')이나 조건이 붙은 기준('건조 기준' · '조리 후 100g당')은 어느 기준인지 정할 수 없다
    if (OTHER_BASIS.test(text.replace(BASIS_TEXT, ' ')) || (found.length && BASIS_CONDITION.test(text))) return null;
    if (found.length === 1) return found[0];
    if (found.length > 1) return found.every((b) => same_basis(b, found[0]) === true) ? found[0] : null;
  }
  return undefined;
}

const fmt = (n: number) => String(Number(n.toFixed(4)));
const squeeze = (v: string) => v.replace(/\s+/g, '').toLowerCase();

/** 자료의 구역(구성품별 · 제품별로 나뉜 자리)을 읽는 도구. 영양값(이 파일)과 그 밖의 칸(grounding.ts)이 같이 쓴다 */
export function section_tools(lines: string[], components: (string | null | undefined)[], products: (string | null | undefined)[]) {
  // 12/10 PR #50 4차(정현님): '구성품: 조랭이떡 / 나트륨 170 mg / 구성품: 대파 참깨 고명 / 지방 3 g'에서 고명 구역의 지방이 조랭이떡 값으로 통과했다 —
  //  구역은 그 영양소의 값이 여러 개일 때만 봤고, 변경 목록에 없는 구성품 이름('고명')은 몰랐다.
  //  → 구성품 값은 늘 '어느 구역에 적혔는지'를 본다. 값 위로 올라가며 처음 만나는 구역 제목이 이 구성품이면 내 구역, 다른 이름이면 다른 구역이다.
  //    구역 제목 = 등록된 구성품 이름이 적힌 짧은 줄, 또는 '구성품: · 시료명: · Sample:' 이름표 줄(이름을 몰라도 다른 구역으로 본다). 제품 이름이 적힌 제목은 구역을 가르지 않는다
  const comp_names = [...new Set(components.map((n) => squeeze(n ?? '')))].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length);
  const product_names = products.map((n) => squeeze(n ?? '')).filter((n) => n.length >= 2);
  const SECTION_HEAD = /^\s*(?:[-•·*■□▶▷#[【(<]\s*)*(?:구성품|구성|시료|검체|품목|sample|component|item)\s*(?:명|name)?\s*\d{0,2}\s*[:：]\s*(.+?)\s*[\]】)>]*\s*$/i;
  const COMPONENT_LABEL = /^\s*(?:[-•·*■□▶▷#[【(<]\s*)*(?:구성품|component)/i;
  // 구역을 가르지 않는 흔한 제목 줄
  const SECTION_NEUTRAL = /시험|성적|검사|분석|결과|영양|성분|항목|단위|함량|기준|비고|참고|완제품|제품|원재료|원료|알레르기|보관|유통|기한|제조|포장|표시|주의|조리|정보|사항|내용|규격|특성|일반|기타|개요|물류|수출|인증|취급|사용|방법|안내|report|result|nutrition|analysis|test|item|unit|product|facts|ingredient|allergen|storage|packag|label|general|information|note|spec|direction|caution|warning/i;
  // 12/10 PR #50 5차(정현님): '구성품: 조랭이떡 전용 소스'(내 이름이 든 다른 구성품)와 이름표 구역 뒤의 '[가상 토핑]'(모양이 다른 제목)을 내 구역으로 봤다.
  //  → 제목처럼 꾸며진 줄(이름표 · 괄호 · 머리 기호 · 번호)은 모양과 상관없이 모두 구역 제목으로 보고, 거기 적힌 이름이 내 이름과 '같을 때만' 내 구역이다 (들어 있기만 하면 안 된다)
  const DECORATED = /^\s*(?:[[<【(《「]\s*(.{1,40}?)\s*[\]>】)》」]|[■□▶▷●◆◇○#*▣◎]+\s*(\S.{0,40}?)|\d{1,2}\s*[.)]\s*([^\d\s].{0,40}?)|[-–—=~]{1,3}\s*(\S.{0,40}?)\s*[-–—=~]{1,3})\s*$/;
  const pure_basis = (line: string) => bases_in(line).length > 0 && !/[가-힣a-z]/i.test(line.replace(BASIS_TEXT, ' ').replace(/[()（）]/g, ' '));
  /** 구역 제목처럼 꾸며진 줄에 적힌 이름 (제목이 아니면 null) */
  const heading_name = (line: string): string | null => {
    if (/[|\t]/.test(line) || /^\s*\[조각 \d+\]\s*$/.test(line) || line.length > 60) return null;
    const labelled = SECTION_HEAD.exec(line);
    if (labelled) return labelled[1];
    if (/[:：]/.test(line) || line.match(ANY_NUTRIENT) || pure_basis(line)) return null;
    const m = DECORATED.exec(line);
    return m ? (m[1] ?? m[2] ?? m[3] ?? m[4] ?? null) : null;
  };
  /** 제목에 적힌 이름의 몸통 (기준 · 괄호 설명 · '시험성적서' 같은 말은 뺀다) */
  const core = (name: string) => squeeze(name.replace(BASIS_TEXT, ' ').replace(/[(（[][^)）\]]*[)）\]]/g, ' ').replace(/시험\s*성적서|성적서|영양\s*(?:성분|정보)(?:표)?|분석\s*결과|검사\s*결과|coa|test\s*report/gi, ' '));
  const is_product = (sq: string) => product_names.some((p) => sq.includes(p) || (sq.length >= 2 && p.includes(sq)));
  const FINISHED = /완제품|제품\s*전체|전체\s*제품|finished\s*product|whole\s*product/i;
  const section_of = (o: { line: number; at: number }, mine: string): boolean | null => {
    if (!mine) return null;
    for (let j = o.line; j >= 0; j--) {
      const raw = j === o.line ? lines[j].slice(0, o.at) : lines[j];
      const whole = squeeze(raw);
      if (!whole) continue;
      // 12/10 PR #50 6차(정현님): '구성품: 조랭이떡 … 완제품 영양정보 / 지방 3 g'의 지방이 떡에 들어갔다 → 완제품 제목 아래는 어느 구성품 구역도 아니다
      if (j !== o.line && raw.length <= 40 && !raw.match(ANY_NUTRIENT) && !/[|\t]/.test(raw) && FINISHED.test(raw)) return false;
      const titled = j === o.line ? null : heading_name(raw);
      if (titled != null) {
        const name = core(titled);
        if (name === mine) return true;
        if (is_product(squeeze(titled))) continue;
        // 이름표 없이 꾸며진 흔한 제목('[시험 결과]' · '■ 영양성분')은 구역을 가르지 않는다
        if (!SECTION_HEAD.test(raw) && SECTION_NEUTRAL.test(titled) && !comp_names.some((n) => name.includes(n))) continue;
        // 내 이름과 다른 구성품 이름이 같이 적힌 제목은 어느 쪽인지 알 수 없다
        if (name.includes(mine) && comp_names.some((n) => n !== mine && !mine.includes(n) && !n.includes(mine) && name.includes(n))) return null;
        return false;
      }
      let text = whole;
      const hits = new Set<string>();
      for (const n of [...new Set([mine, ...comp_names])].sort((a, b) => b.length - a.length)) if (text.includes(n)) { hits.add(n); text = text.split(n).join('§'); }
      // 이름표 없는 줄은 이름이 줄의 대부분일 때만 구역 제목이다 ('비고: 소스 별도 포장' 같은 문장은 아님)
      const short = whole.length <= [...hits].reduce((a, n) => a + n.length, 0) + 10 && !raw.match(ANY_NUTRIENT) && !/[:：]/.test(raw);
      if (hits.has(mine) && hits.size === 1 && (short || j === o.line)) {
        if (j === o.line) return true;
        // 내 이름에 다른 말이 붙은 줄('조랭이떡 전용 소스')은 내 구역 제목이 아니다
        if (!core(raw).endsWith(mine)) return false;
        // 내 구역 제목과 값 사이에 '같은 모양의 다른 제목'이 있으면(이름을 모르는 구성품: '조랭이떡 시험성적서' … '가상 토핑 시험성적서') 그 구역의 값이다
        const [pre, post] = whole.split(mine).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\d+/g, '\\d+'));
        const shape = new RegExp(`^${pre ?? ''}(.{1,30})${post ?? ''}$`);
        const bare = !pre && !post;
        for (let k = j + 1; k < o.line; k++) {
          const line = lines[k]; const sq = squeeze(line);
          if (!sq || sq.includes(mine) || is_product(sq)) continue;
          if (line.match(ANY_NUTRIENT) || pure_basis(line) || /^\s*\[조각 \d+\]\s*$/.test(line)) continue;
          if (bare ? (sq.length <= 30 && !/[:：|\t\d]/.test(line) && !/[.。]\s*$/.test(line) && !SECTION_NEUTRAL.test(line)) : shape.test(sq)) return false;
        }
        return true;
      }
      if (hits.size && short) return hits.has(mine) ? null : false;
    }
    return null;
  };
  // 12/10 PR #50 5차(정현님): '구성품: 대파 참깨 고명' 구역의 지방 3 g이 완제품 표시 영양정보로 들어갔다 — 완제품 값은 구역을 보지 않았다.
  //  → 완제품 값도 위로 올라가며 처음 만나는 구역 제목을 본다. '구성품:' 이름표이거나 등록된 구성품 이름이 적힌 제목이면 구성품 구역의 값이다
  const in_component_section = (o: { line: number }): boolean => {
    for (let j = o.line - 1; j >= 0; j--) {
      const raw = lines[j]; const whole = squeeze(raw);
      if (!whole || /[|\t]/.test(raw)) continue;
      // '완제품 영양정보' · '[완제품]' · '■ 제품 전체' 아래는 완제품 구역이다
      if (!raw.match(ANY_NUTRIENT) && /완제품|제품\s*전체|전체\s*제품|finished\s*product|whole\s*product/i.test(raw)) return false;
      const titled = heading_name(raw);
      if (titled != null) {
        if (is_product(squeeze(titled))) return false;
        if (COMPONENT_LABEL.test(raw)) return true;
        const name = core(titled);
        if (comp_names.some((n) => name === n || name.includes(n))) return true;
        if (SECTION_HEAD.test(raw)) return false;   // '시료명: 가상 떡볶이 세트'처럼 다른 이름표가 붙은 모르는 이름은 제품일 수 있다
        continue;
      }
      if (raw.match(ANY_NUTRIENT) || /[:：]/.test(raw)) continue;
      if (is_product(whole)) return false;
      if (comp_names.some((n) => core(raw) === n)) return true;
    }
    return false;
  };

  // 12/10 5차 뒤 스스로 점검: 한 자료에 다른 제품이 같이 적혀 있으면('제품명: 가상 라면' 아래) 그 아래 값이 이 제품 값으로 들어갔다
  const raw_products = products.filter((n): n is string => !!n?.trim());
  // 12/10 채채: "이름표 없이 꾸민 제목이 다른 제품인지 구분 못 하는 건 큰 오류 아니야?" — '[가상 라면]' · '■ 가상 라면' · '가상 라면 120g' 아래의 값이 345가지 모두 미리 체크됐다.
  //  → 제품명 이름표가 없어도 '제목 자리의 줄'(꾸민 줄 · 빈 줄 뒤에 혼자 선 짧은 줄)을 본다. 흔한 문서 낱말 · 등록된 제품 · 구성품 이름으로 설명되지 않는 이름이 남으면 모르는 제목이고, 그 아래 값은 미리 체크하지 않는다.
  //    값 위로 올라가다 이 제품 이름이 적힌 줄을 먼저 만나면 이 제품 자리다 (메일 첫 줄 '… 테스트 떡볶이 포장 사양 보내드립니다').
  const GENERIC = /시험|성적서?|검사|분석|결과|영양|성분|항목|단위|함량|기준|비고|참고|참조|완제품|제품|상품|원재료|원료|알레르기|알러지|보관|유통|소비|품질|유지|기한|제조|포장|표시|주의|조리|정보|사항|사양|내용량?|규격|특성|일반|기타|개요|물류|수출|수입|인증|취급|사용|섭취|방법|안내|조건|납품|담당자?|확인|박스|상자|팔레트|파렛트|카톤|외박스|내박스|개별|치수|크기|중량|무게|수량|입수|적재|운송|배송|선적|라벨|디자인|전개도|문구|영문|국문|한글|번역|첨부|파일|자료|요청|회신|답변|문의|공지|메모|요약|목록|리스트|상세|세부|추가|변경|수정|최종|버전|날짜|일자|연락처|서명|바코드|코드|번호|원산지|국가|보존|해동|냉동|냉장|실온|상온|특이|공통|전체|구성품?|세트|본품|관련|대한|위한|총|순|아래|다음|기본|표\b|및|\b(?:test|report|results?|nutrition(?:al)?|analysis|items?|units?|products?|facts|ingredients?|allergens?|storage|packag(?:e|ing)|packing|labels?|general|information|info|notes?|specs?|specifications?|directions?|cautions?|warnings?|lists?|cartons?|ctn|box(?:es)?|pallets?|shelf|life|sizes?|weights?|dimensions?|details?|summary|memo|contact|dates?|export|shipping|logistics|barcode|codes?|hs|origin|country|packs?|outer|inner|quantity|qty|total|common|and|of|the|for|net|gross|kg|g|mg|ml|l|cm|mm|ea|pcs)\b/gi;
  const leftover = (v: string) => v.normalize('NFKC').replace(BASIS_TEXT, ' ').replace(/\d+(?:[.,]\d+)?\s*(?:kg|mg|g|ml|l|cm|mm|ea|pcs|개입|개|팩|입|봉|매|장|병|캔|박스|상자|단|회|당|%)*(?![a-z])/gi, ' ').replace(/(?:^|\s)(?:당|per)(?=\s|$)/gi, ' ').replace(GENERIC, ' ').replace(/[^\p{L}]+/gu, '');
  const COMPANY = /주식회사|㈜|\(주\)|유한회사|농업회사법인|영농조합|(?:식품|푸드|상사|물산|산업|유통|무역|컴퍼니)\s*$|\b(?:foods?|co\.?,?\s*ltd\.?|inc\.?|corp\.?|company|trading)\s*$/i;
  // 사람 직함 · 나라 · 식품유형('떡류')처럼 혼자 적혀도 제품 이름이 아닌 줄
  const NOT_A_NAME = /(?:과장|대리|팀장|부장|차장|사원|주임|이사|대표|실장|매니저|담당|manager)\s*$|^(?:대한민국|한국|국산|국내산|republic of korea|south korea|korea|made in [a-z ]+)$|^[가-힣]{1,6}류$/i;
  const SENTENCE_END = /(?:니다|세요|어요|아요|해요|드림|올림|배상|님|께|요|함|음|임)\s*[.!~^)]*\s*$/;
  const SYMBOL_EDGE = /^[\s[\]<>【】《》「」()（）■□▶▷●◆◇○#*▣◎★☆※=~\-–—·•①-⑳]+|[\s[\]<>【】《》「」()（）■□▶▷●◆◇○#*▣◎★☆※=~\-–—·•:：]+$/g;
  const blank = (j: number) => j < 0 || j >= lines.length || !lines[j].trim();
  /** 제목 자리의 줄이면 거기 적힌 글 (아니면 null) */
  const title_at = (j: number): string | null => {
    const line = lines[j];
    if (!line.trim() || line.length > 60 || /[|\t]/.test(line) || /^\s*\[조각 \d+\]\s*$/.test(line) || /판독 불가|읽지 않은 조각/.test(line)) return null;
    if (SECTION_HEAD.test(line) || line.match(ANY_NUTRIENT) || pure_basis(line)) return null;
    const inner = line.replace(/^\s*\d{1,2}\s*[.)]\s*(?=[^\d\s])/, '■ ').replace(SYMBOL_EDGE, '').replace(SYMBOL_EDGE, '');
    if (!inner || /[:：]/.test(inner)) return null;
    // 12/11 채채(OFF 측정): 원재료 목록이 줄바꿈으로 잘린 조각('료(크랙카향)' · '캐슈넛(인도산), 해바라기씨(미국산), 호두분태')과
    // 누리집 주소 줄('홈페이지 www.…')을 제목으로 잡아 맞는 영양값까지 보류했다 → 괄호가 짝이 안 맞거나, 괄호 밖에 쉼표가 있거나, 주소가 든 줄은 제목이 아니다.
    // 괄호만으로는 꾸민 줄로 보지 않는다(줄 끝 ')'는 원료 괄호인 경우가 많음). 줄 전체를 괄호로 감싼 줄은 그대로 꾸민 줄
    const opens = (line.match(/[(（]/g) ?? []).length, closes = (line.match(/[)）]/g) ?? []).length;
    if (opens !== closes || /[,，]/.test(line.replace(/[(（][^()（）]*[)）]/g, '')) || /www\.|https?:|\.(?:com|co\.kr|kr|net)\b/i.test(line)) return null;
    const plain_edge = line.replace(/^[\s(（]+|[\s)）]+$/g, '').trim();
    const wrapped = /^\s*[(（].*[)）]\s*$/.test(line);
    const decorated = heading_name(line) != null || (inner.length < line.trim().length && (wrapped || inner.length < plain_edge.length));
    if (decorated) return inner;
    // 꾸미지 않은 줄: 빈 줄(또는 글의 처음) 뒤에 혼자 서 있고 바로 아래에 글이 이어지는 짧은 줄만 제목 자리로 본다
    if (/[,，]/.test(line) || SENTENCE_END.test(line) || /[.。]\s*$/.test(line)) return null;
    // 규격 · 맛이 적힌 줄('가상 라면 120g')은 이어 적혀 있어도 제목 자리로 본다. 그 밖의 줄은 빈 줄 뒤에 혼자 서 있을 때만
    // 단, 바로 윗줄도 그런 줄이면 양을 늘어놓은 목록이다 ('조랭이떡 120g' / '고명 5g')
    if (has_variant_mark(line)) return !blank(j - 1) && has_variant_mark(lines[j - 1]) && !/[:：|\t]/.test(lines[j - 1]) ? null : inner;
    // '가상 라면 표시사항' · '가상 라면 포장 사양'처럼 문서 이름으로 끝나는 줄도 제목 자리다
    if (!/\d/.test(line) && squeeze(line).length <= 30 && /(?:표시\s*사항|사양서?|성적서|영양\s*성분표?|영양\s*정보|제품\s*정보|라벨|전개도|스펙|spec(?:ification)?s?|label)\s*$/i.test(line)) return inner;
    if (!blank(j - 1) || blank(j + 1) || squeeze(line).length > 20 || /\d/.test(line)) return null;
    return inner;
  };
  // 제품 이름 뒤에 구성품을 적은 제목('테스트 떡볶이 (조랭이떡, 소스 포함)')은 이 제품이다
  const part_words = [...new Set(components.flatMap((n) => [n ?? '', ...(n ?? '').split(/\s+/)]).map(squeeze).filter((w) => w.length >= 2))].sort((a, b) => b.length - a.length);
  const without_parts = (v: string) => part_words.reduce((t, w) => t.split(w).join(''), v.toLowerCase()).replace(/포함|동봉|별첨|구성|세트/g, '');
  /** 이름 몸통이 같고, 등록 이름에 없는 맛이 붙지 않은 이름인가 ('테스트 떡볶이 매운맛'은 아님) */
  const same_body = (name: string, p: string) => same_name_base(name, p) && flavors_in(name).every((f) => flavors_in(p).includes(f));
  /** 등록된 이름 + 내용량('테스트 떡볶이 166g')과 용량 · 묶음 수 · 맛이 어긋나는 이름인가 ('테스트 떡볶이 300g') */
  const other_size = (name: string) => raw_products.some((p) => other_variant_name(name, p));
  /** 값 위로 올라가며 처음 만나는 제품명 줄 · 제목 줄이 다른 제품(모르는 이름)이면 그 이름 */
  const other_product_above = (line: number): string | null => {
    if (!raw_products.length) return null;
    for (let j = line; j >= 0; j--) {
      const raw = lines[j];
      if (PRODUCT_NAME_LINE.test(raw) && !/[|\t]/.test(raw)) {
        const name = raw.replace(PRODUCT_NAME_LINE, '').trim();
        if (!name) continue;
        // '시료명: 조랭이떡'처럼 등록된 구성품 이름이 적힌 줄은 제품명 줄이 아니다 (구성품 구역 제목)
        if (comp_names.some((n) => squeeze(name).includes(n))) continue;
        // 이름 몸통이 같고 규격 · 맛이 어긋나지 않으면 이 제품이다 ('제품명: 단백질바' ⇄ 등록 '단백질바 100g 3팩')
        return raw_products.some((p) => same_product_name(name, p) || same_body(name, p)) && !other_size(name) ? null : name;
      }
      if (j === line) continue;   // 값이 적힌 줄 자체는 제목이 아니다
      const sq = squeeze(raw);
      if (!sq) continue;
      const title = title_at(j);
      const mine = raw_products.find((p) => sq.includes(squeeze(p)));
      if (mine) {
        if (title == null) {
          // 문장 속의 이 제품 이름: 바로 뒤에 맛이 붙어 있으면('테스트 떡볶이 매운맛 자료') 이 제품이라고 할 수 없어 더 위를 본다
          const after = sq.slice(sq.indexOf(squeeze(mine)) + squeeze(mine).length);
          if (/^[가-힣]{1,3}맛/.test(after)) continue;
          return null;
        }
        if (other_size(title)) return title;
        if (same_product_name(title, mine)) return null;
        const rest = leftover(title.replace(new RegExp(mine.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'i'), ' '));
        if (without_parts(rest).length < 2 && !other_variant_name(title, mine)) return null;
        return title;
      }
      if (title == null) continue;
      // 이름 몸통이 같은 제목('가상 떡볶이 100g × 2' ⇄ 등록 이름 '가상 떡볶이 100g 2팩')은 규격 · 맛이 어긋날 때만 다른 제품이다
      if (raw_products.some((p) => same_name_base(title, p))) return other_size(title) || !raw_products.some((p) => same_body(title, p)) ? title : null;
      if (comp_names.some((n) => squeeze(title).includes(n))) continue;
      if (COMPANY.test(title) || NOT_A_NAME.test(title.trim())) continue;
      if (leftover(title).length >= 2) return title;
    }
    return null;
  };
  return { section_of, in_component_section, other_product_above, heading_name, core, is_product };
}

/**
 * 자료에서 읽은 영양값(표시 영양정보 · 구성품 영양) 가운데 원문에서 근거를 찾지 못한 값에 보류 이유(hold)를 붙인다.
 * photo(기본): 사진에서 받아 적은 글이면 값과 % · 열량 계산이 안 맞는 숫자도 보류한다
 */
export function hold_unsupported_numbers(changes: Change[], source: string, opts: { photo?: boolean; components?: (string | null | undefined)[]; products?: (string | null | undefined)[] } = {}): Change[] {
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
  // 12/10 PR #50 3차: '항목 | 조랭이떡 | 대파 참깨 고명' 표에서 고명 칸의 3 g을 조랭이떡 값으로 인정했다 — 변경 목록에 있는 구성품 이름만 알아서 '고명' 칸을 다른 구성품 칸으로 보지 못했다.
  //  → 표 머리 줄에 이 구성품 이름이 적힌 칸이 따로 있으면, 값은 그 칸에 있어야 한다 (다른 칸의 이름을 몰라도 된다)
  const names_fit = (cell: string, name: string) => cell === name || (cell.length >= 2 && (name.includes(cell) || cell.includes(name)));
  const scope_ok = (o: Occ, mine: string): boolean | null => {
    if (o.col == null || !mine) return null;
    // 값과 같은 칸의 열 제목('떡볶이떡-S: 0.5 g') → 위쪽 머리 줄 차례로 본다
    const own = squeeze(cell_before(lines, o)).replace(/[:：]$/, '');
    const heads = [[own], ...rows_above(lines, o.line).map((j) => split_cells(lines[j]).map((c) => squeeze(c).replace(/[:：]$/, '')))];
    for (const cells of heads) {
      const cell = cells.length === 1 ? cells[0] : cells[o.col] ?? '';
      if (cells.length > 1 && cells.some((c, n) => n !== o.col && names_fit(c, mine)) && !names_fit(cell, mine)) return false;
      if (cell.length < 2) continue;
      if (names_fit(cell, mine) && !scopes.some((s) => s !== mine && names_fit(cell, s) && s.length > mine.length)) return true;
      const fits = scopes.filter((s) => names_fit(cell, s));
      if (fits.length === 1) return fits[0] === mine;
      if (fits.length > 1) return fits.includes(cell) ? cell === mine : null;
    }
    // 같은 줄의 다른 칸에 '이 구성품 이름: 값'이 따로 있으면(엑셀 표의 '조랭이떡: 0.5 g | 대파 참깨 고명: 3 g') 이 칸은 다른 구성품 칸이다
    const row_cells = split_cells(lines[o.line]).map((c) => squeeze(c.split(/[:：]/)[0] ?? ''));
    if (row_cells.some((c, n) => n !== o.col && c.length >= 2 && names_fit(c, mine))) return false;
    return null;
  };

  /** 값 위쪽에서 가장 가까운 '이 구성품 이름이 적힌 줄'과 값 사이에 그 영양소의 다른 줄이 없는가 (구성품마다 구역이 나뉜 자료) */
  const in_my_section = (o: Occ, mine: string, all: Occ[]): boolean => {
    if (!mine) return false;
    for (let j = o.line - 1; j >= 0; j--) {
      if (all.some((x) => x.line === j && x.row !== o.row)) return false;
      const text = squeeze(lines[j]);
      if (text.includes(mine)) return true;
      // 다른 구성품 이름이 적힌 줄을 먼저 만나면 그 구성품의 구역이다
      if (scopes.some((s) => s !== mine && text.includes(s))) return false;
    }
    return false;
  };

  const { section_of, in_component_section, other_product_above } = section_tools(lines, [...scopes, ...(opts.components ?? [])], opts.products ?? []);
  /** 값 하나(저장될 값)의 근거를 찾는다. 근거가 있으면 null, 없으면 이유 */
  const why_not = (key: Key, value: number, basis: Basis | null, mine: string, whole: boolean, unit_read: boolean, said: string): string | null => {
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
      const basis_fit = basis && near ? same_basis(basis, near) : near === null ? false : null;
      const scope_fit = scope_ok(o, mine);
      if (basis_fit === false) { reason ||= near === null ? `${shown}: 자료에 적힌 기준을 정할 수 없음` : `${shown}: 자료에 적힌 기준이 읽은 기준과 다름`; continue; }
      // '0.5 g 미만' · '5 g 이하' · '약 3 g'처럼 정확한 값이 아닌 표기는, 읽은 값에도 그 말이 있을 때만 근거다
      if (o.note && !said.includes(o.note)) { reason ||= `${shown}: 자료에는 '${o.noted}'처럼 정확한 값이 아닌 표기로 적힘`; continue; }
      if (scope_fit === false) { reason ||= `${shown}: 다른 구성품 칸의 값`; continue; }
      if (scope_fit !== true && section_of(o, mine) === false) { reason ||= `${shown}: 다른 구성품 구역에 적힌 값`; continue; }
      if (other_product_above(o.line)) { reason ||= `${shown}: 다른 제목(${other_product_above(o.line)!.slice(0, 30)}) 아래에 적힌 값`; continue; }
      if (!mine && in_component_section(o)) { reason ||= `${shown}: 구성품 구역에 적힌 값(완제품 값인지 알 수 없음)`; continue; }
      // 같은 줄에 그 영양소의 다른 값이 같이 있으면(칸이 여러 개인 표) 그 값만의 기준(표 머리의 기준 칸 · 같은 칸에 적힌 기준)이나 구성품 칸으로 가려져야 한다.
      //  표 위에 한 번 적힌 기준('100g당')은 줄 전체의 기준이라 칸을 가르지 못한다 (12/10 3차: 고명 칸의 값이 '100g당'이 맞다는 이유로 통과했다)
      const row_mates = pool.filter((x) => !eq(x) && x.row === o.row);
      const own = col === undefined ? own_basis(lines, o) : col;
      const own_fit = basis && own ? same_basis(basis, own) === true : false;
      if (row_mates.length && !own_fit && scope_fit !== true) {
        reason ||= `${shown}: 자료의 같은 줄에 ${name} 값이 여러 개(${[...new Set(pool.filter((x) => x.row === o.row).map((x) => x.raw))].join(' · ')})라 어느 칸의 값인지 알 수 없음`;
        continue;
      }
      // 다른 줄에 그 영양소의 다른 값이 또 있으면(기준이 다른 표 · 구성품마다 나뉜 구역) 어느 줄의 값인지 가려져야 한다:
      //  이 값의 기준이 읽은 기준과 맞고 다른 줄들은 기준이 다르다고 적혀 있거나, 구성품 칸 · 구성품 이름이 적힌 구역으로 정해질 때만 인정한다
      // 12/10 스스로 점검: 구성품 값은 같은 줄의 다른 값만 봐서 '조랭이떡 / 지방 0.5 g / 대파 참깨 고명 / 지방 3 g'에서 아래 구역의 3 g이 조랭이떡 값으로 통과했다
      // 완제품 값: 구성품 구역에 적힌 다른 값은 견줄 대상이 아니다 ('구성품: 조랭이떡 … 지방 1 g' 아래 '[완제품] … 지방 3 g')
      const others = pool.filter((x) => !eq(x) && x.row !== o.row && !(!mine && in_component_section(x)) && !other_product_above(x.line));
      if (others.length && scope_fit !== true && !in_my_section(o, mine, all)) {
        const told_apart = basis_fit === true && others.every((x) => {
          const c = column_basis(lines, x, amount_cols);
          const b = c === undefined ? basis_before(lines, x) : c;
          return !!basis && !!b && same_basis(basis, b) === false;
        });
        if (!told_apart) {
          reason ||= `${shown}: 자료에 ${name} 값이 여러 개(${[...new Set(pool.map((x) => x.raw))].join(' · ')})라 어느 ${whole ? '기준' : '줄'}의 값인지 알 수 없음`;
          continue;
        }
      }
      return null;
    }
    return reason;
  };
  /** 읽은 기준의 양(100g · 110g)이나 말(1회 제공량)이 원문에 있는가 */
  const basis_grounded = (text: string): boolean => {
    const b = basis_of(text);
    if (!b) return true;
    if (b.amount != null) return new RegExp(`(?<![\\d.])${String(b.amount).replace('.', '\\.')}\\s*(?:${b.unit ?? 'g|ml'})(?![a-z])`, 'i').test(clear);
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
        const why = why_not(k, Number(read.values[k]), basis, '', photo, occurrences(value_lines, k).some((o) => o.value != null), c.value.normalize('NFKC'));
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
        // 12/10 PR #50 4차: 구성품 기준을 늘 100g으로 봐서 mL로 재는 구성품의 '100mL당' 자료가 보류됐다 → 칸 이름에 적힌 기준('100mL당 지방(g)')을 쓴다
        const label_basis = /\d\s*(?:g|ml)\s*당/i.test(c.label.normalize('NFKC')) ? basis_of(c.label.normalize('NFKC').replace(/\([^)]*\)\s*$/, '')) : null;
        const why = why_not(key, Number(v), label_basis?.amount ? { amount: label_basis.amount, unit: label_basis.unit, kind: null } : { amount: 100, unit: 'g', kind: null }, squeeze(c.scope.replace(/\(새 구성품\)\s*$/, '')), false, unit_read, c.value.normalize('NFKC'));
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
