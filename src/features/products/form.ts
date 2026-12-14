// 등록 · 수정 화면의 입력 모델과 저장 규칙 (Claude)
// 규칙: 사람이 새로 적거나 바꾼 값 = confirmed. 빈 칸은 답변(제조사에 확인 중 등)에 따라 상태를 정한다.
import { NUTRIENT_KEYS, type Component, type FieldStatus, type FieldStatusValue, type Ingredient, type LabelItemKey, type LabelNutrition, type LabelPackLevel, type LabelText, type Nutrition,
  type Product, type ProductExport, type SteamState, type TriState, type WaitReason } from '@/features/products/types';
import type { PackagingPart, ProductDetail } from './data';
import { COMPONENT_FIELDS, COMPOSITE_FIELDS, EXPORT_FIELDS, PRODUCT_FIELDS, is_rice_cake, type FieldDef } from './fields';
import { extra_nutrient_valid, nutrient_label, nutrient_name_key, type ExtraNutrient } from './extra_nutrition';
import { normalize_hs6 } from './hs_format';
import { compound_paths, percentage_problems, stored_percentages, with_percentages, type PercentageInputs } from './ingredient_percentages';

// 12/13 채채: 영어로 저장된 추가 성분명도 화면에서는 한국어로 (아는 이름만, 저장하면 한국어로 남음)
// 영어 · 한국어 이름으로 같은 성분이 두 줄이고 수치 · 단위 · 기준 · 출처까지 같으면 한 줄로 보인다.
// 하나라도 다르면 두 줄 다 둔다: 한 줄을 조용히 지우면 다른 칸만 고쳐 저장해도 그 수치와 출처가 사라진다 (PR #67 검토 ④).
// 두 줄이 남으면 저장 전 검사가 '같은 성분은 한 번만'으로 멈추고, 담당자가 남길 줄을 고른다
const same_extra = (a: ExtraNutrient, b: ExtraNutrient) =>
  nutrient_name_key(a.name) === nutrient_name_key(b.name) && a.value === b.value && a.unit === b.unit && a.basis === b.basis && a.source.trim() === b.source.trim();
const ko_extra = (rows: Component['extra_nutrition'] | null | undefined) => (rows ?? [])
  .filter((row, i, all) => all.findIndex((x) => same_extra(x, row)) === i)
  .map((row) => ({ ...row, name: nutrient_label(row.name) }));

/** 묶은 칸(포장 크기 등)의 보여 줄 값: 하나라도 있으면 "150 × 90 × 60" (빈 칸은 ?) */
export function composite_text(src: Record<string, unknown> | null | undefined, key: string): string {
  const c = COMPOSITE_FIELDS[key];
  const v = c.cols.map((k) => src?.[k]).map((x) => (x == null ? '' : String(x).trim()));
  return v.some((x) => x !== '') ? v.map((x) => x || '?').join(' × ') : '';
}

// ---- 완제품 표시 영양정보 (12/7) ----
/** 표시 영양정보 항목 이름 · 단위 (화면 · 글 모양 공통) */
export const LABEL_NUT_NAMES: Record<keyof Nutrition, [string, string]> = {
  kcal: ['열량', 'kcal'], sodium_mg: ['나트륨', 'mg'], carb_g: ['탄수화물', 'g'], sugar_g: ['당류', 'g'], fat_g: ['지방', 'g'],
  sat_fat_g: ['포화지방', 'g'], trans_fat_g: ['트랜스지방', 'g'], cholesterol_mg: ['콜레스테롤', 'mg'], protein_g: ['단백질', 'g'], fiber_g: ['식이섬유', 'g'],
};
export type LabelNutForm = { basis: string; values: Record<keyof Nutrition, string> };
export const empty_label_nut = (): LabelNutForm => ({ basis: '', values: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, ''])) as LabelNutForm['values'] });
const label_nut_form = (n: LabelNutrition | null): LabelNutForm => (n ? { basis: n.basis ?? '', values: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, n.values[k] == null ? '' : String(n.values[k])])) as LabelNutForm['values'] } : empty_label_nut());

/** DB에서 읽은 표시 영양정보를 정해진 모양으로만 받는다 (12/8: 저장본이 깨져 basis가 숫자 · values가 글이면 목록 · 상세 · 라벨 통로가 500으로 죽었음).
 *  기준은 글자일 때만, 값은 영양 항목 중 숫자로 읽히는 것만. 숫자가 하나도 없으면 null */
export function clean_label_nutrition(x: unknown): LabelNutrition | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as { basis?: unknown; values?: unknown };
  const src = o.values && typeof o.values === 'object' && !Array.isArray(o.values) ? (o.values as Record<string, unknown>) : {};
  const values: LabelNutrition['values'] = {};
  for (const k of NUTRIENT_KEYS) {
    const v = src[k];
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (Number.isFinite(n) && n >= 0) values[k] = n;   // 12/8 3차 리뷰: 음수는 영양 수치가 아니다
  }
  if (!Object.keys(values).length) return null;
  return { basis: typeof o.basis === 'string' ? o.basis : null, values };
}

/** 상태 · 화면용 한 줄: "1컵(110g)당 · 열량 250 kcal · 나트륨 410 mg". 숫자가 하나도 없으면 '' */
export function label_nutrition_text(n: { basis?: string | null; values: Partial<Record<keyof Nutrition, string | number | null>> } | null | undefined): string {
  if (!n || typeof n !== 'object') return '';
  if (!n.values || typeof n.values !== 'object') return '';
  const parts = NUTRIENT_KEYS.filter((k) => n.values[k] != null && String(n.values[k]).trim() !== '')
    .map((k) => `${LABEL_NUT_NAMES[k][0]} ${String(n.values[k]).trim()} ${LABEL_NUT_NAMES[k][1]}`);
  if (!parts.length) return '';
  return [typeof n.basis === 'string' ? n.basis.trim() : '', ...parts].filter(Boolean).join(' · ');
}

const LABEL_NUT_NAME: Record<keyof Nutrition, RegExp> = {
  kcal: /열량|칼로리|에너지|energy|calories/i,
  sodium_mg: /나트륨|sodium/i,
  carb_g: /탄수화물|carbohydrates?/i,
  sugar_g: /당류|sugars?/i,
  fat_g: /(?<!포화|트랜스|saturated |trans )(?:지방|fat)(?!산)/i,
  sat_fat_g: /포화지방|saturated fat/i,
  trans_fat_g: /트랜스지방|trans fat/i,
  cholesterol_mg: /콜레스테롤|cholesterol/i,
  protein_g: /단백질|protein/i,
  fiber_g: /식이섬유|dietary fib(?:er|re)/i,
};
const ANY_NUT_NAME = new RegExp(Object.values(LABEL_NUT_NAME).map((r) => r.source).join('|'), 'i');
const MASS: Record<string, number> = { g: 1, mg: 1e-3, '㎎': 1e-3, 'µg': 1e-6, 'μg': 1e-6, mcg: 1e-6, '㎍': 1e-6 };
const fmt_num = (n: number) => String(Number(n.toFixed(4)));

const MASS_UNIT = 'kcal|㎉|kj|mg|㎎|µg|μg|mcg|㎍|g';
// "나트륨(mg/100g) 173.21"처럼 항목 이름 바로 뒤 괄호에 단위(와 기준)를 적은 표 머리 (12/8 PR #42 2차 리뷰)
const HEAD_UNIT = new RegExp(`^\\s*[(\\[（]\\s*(${MASS_UNIT})\\s*(?:\\/\\s*\\d+(?:\\.\\d+)?\\s*(?:g|ml)\\s*)?[)\\]）]`, 'i');
// 기준 양("/100g", "100g당", "(110g)")은 값이 아니다. 숫자를 고르기 전에 지운다
const BASIS_IN_SEGMENT = /\/\s*\d+(?:\.\d+)?\s*(?:g|ml)\b|\(?\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\)?\s*당|\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\)|per\s*\d+(?:\.\d+)?\s*(?:g|ml)\b/gi;
/** '미만 · 이하 · <' 같은 조건이 붙은 값 (정확한 수치가 아님) */
export const NUTRIENT_CONDITION = /미만|이하|초과|이상|[<>≤≥＜＞]|less than|not more than|under|below|over/i;
/** 'mg/kg' · 'g/L' · 'per kg' · 'ppm'처럼 100g당 · 100mL당이 아닌 단위 */
export const OTHER_DENOMINATOR = /(?:\/|per)\s*(?:1\s*)?(?:kg|㎏|l|ℓ|리터)(?![a-z])|ppm|ppb|mg\s*%/i;
/** 천 단위 쉼표만 지운다 ('1,050' → '1050'). '0,5' 같은 소수 쉼표는 그대로 둔다 */
export const strip_thousands = (text: string) => text.replace(/(?<![\d.,])[1-9]\d{0,2}(?:,\d{3})+(?![\d,])/g, (m) => m.replace(/,/g, ''));
/** '10~20 mg' · '10-20 mg' · '10 mg ~ 20 mg' 같은 범위 */
// 12/9 PR #46 8차: '10 ± 2 mg'(측정 오차)도 범위로 본다 — 오차 2를 값으로 넣던 것
export const NUMBER_RANGE = new RegExp(`[~∼～〜±∓]|[+＋]\\s*[\\/／]\\s*[-−－]|[+＋][-−－]|오차|편차|tolerance|\\d\\s*(?:${MASS_UNIT})?\\s*[-–—]\\s*\\d`, 'i');
const unit_key = (u: string) => u.toLowerCase().replace('㎉', 'kcal');

/** 항목 이름 뒤(다음 항목 이름 전까지)에서 그 항목 단위에 맞는 숫자를 고른다. 단위가 다르면 바꾼다
 *  (12/8 PR #42 리뷰: '열량 840 kJ / 200 kcal'에서 840을 kcal로, '나트륨 500 µg'을 500 mg으로 넣던 문제)
 *  (12/8 2차 리뷰: '나트륨(mg/100g) 173.21'에서 기준 100g을 값으로 보고 100,000mg으로 넣던 문제 → 머리 단위를 쓰고 기준 양은 지움) */
export function label_amount(key: keyof Nutrition, segment: string): string | null {
  // 12/8 3차 리뷰: '5 mg 미만'을 5로, '350 mg/kg'을 100g당 350 mg으로 넣던 문제 → 조건이 붙었거나 kg · L당 · ppm으로 적힌 값은 넣지 않는다
  if (NUTRIENT_CONDITION.test(segment) || OTHER_DENOMINATOR.test(segment)) return null;
  const head = segment.match(HEAD_UNIT);
  const head_unit = head ? unit_key(head[1]) : '';
  // 12/8 통합 검토 1번: '0,5 g'를 5 g로, '10~20 mg'를 20 mg로 넣던 문제 → 천 단위 쉼표(1,050)만 지우고, 소수 쉼표 · 범위는 넣지 않는다(직접 확인)
  const body = strip_thousands(head ? segment.slice(head[0].length) : segment).replace(BASIS_IN_SEGMENT, ' ');
  if (/\d,\d/.test(body) || NUMBER_RANGE.test(body)) return null;
  // 12/10: '.85 g'처럼 0을 빼고 적은 소수를 85로 읽던 것 → 0.85로 읽는다
  const pairs = [...body.matchAll(new RegExp(`([+−-]?(?:\\d+(?:\\.\\d+)?|(?<![\\d.])\\.\\d+))\\s*(${MASS_UNIT}|%)?`, 'gi'))]
    .map((m) => ({ n: Number(m[1].replace('−', '-')), unit: m[2] ? unit_key(m[2]) : head_unit }));
  if (pairs.some(({ n }) => n < 0)) return null;
  const want = key === 'kcal' ? 'kcal' : key.endsWith('_mg') ? 'mg' : 'g';
  const exact = pairs.find((x) => x.unit === want);
  if (exact) return fmt_num(exact.n);
  if (want === 'kcal') {
    const kj = pairs.find((x) => x.unit === 'kj');
    if (kj) return fmt_num(kj.n / 4.184);
  } else {
    const other = pairs.find((x) => x.unit in MASS);
    if (other) return fmt_num((other.n * MASS[other.unit]) / MASS[want]);
  }
  // 단위가 하나도 안 붙은 숫자는 표의 기본 단위로 본다. 다른 단위(%, kJ 등)만 있으면 넣지 않는다
  return pairs[0] && pairs[0].unit === '' ? fmt_num(pairs[0].n) : null;
}

/** 구성품 성적서 한 칸 (예: "나트륨(mg/100g) 173.21", "100g당 57kcal", "1.2 g"). 표시 영양정보와 같은 규칙으로 고르고,
 *  단위가 없으면 해당 칸 기준으로 읽고, 지원하지 않는 단위는 비워 둔다. */
export function component_nutrient_amount(key: keyof Nutrition, raw: string): string {
  return label_amount(key, raw.replace(LABEL_NUT_NAME[key], '')) ?? '';
}

/** 구성품 영양값(100g당 · 100mL당 칸)에 넣을 수 없는 이유. 값과 그 근거 글을 같이 본다 (12/8 PR #42 3차 리뷰).
 *  - 그 항목 줄에 '미만 · 이하' 조건이 붙음 → 'cond'
 *  - 'mg/kg' · 'ppm'처럼 다른 단위 → 'unit'
 *  - 근거에 '1회 제공량당 · 25g당 · 1봉당'처럼 100g당이 아닌 기준 → 'basis'
 *  근거가 여러 항목을 한 줄에 적었으면 그 항목 이름 뒤 ~ 다음 항목 이름 앞까지만 조건 · 단위를 본다 */
export function component_nutrient_block(key: keyof Nutrition, raw: string, evidence = ''): 'cond' | 'unit' | 'basis' | null {
  const at = evidence.match(LABEL_NUT_NAME[key]);
  let own = evidence;
  if (at) {
    const rest = evidence.slice((at.index ?? 0) + at[0].length).split('\n')[0];
    const next = rest.search(ANY_NUT_NAME);
    own = next >= 0 ? rest.slice(0, next) : rest;
  }
  const text = `${raw} ${own}`;
  if (NUTRIENT_CONDITION.test(text)) return 'cond';
  if (OTHER_DENOMINATOR.test(text) || /\d,\d/.test(strip_thousands(text)) || NUMBER_RANGE.test(strip_thousands(text).replace(BASIS_IN_SEGMENT, ' '))) return 'unit';
  const all = `${raw} ${evidence}`;
  if (/1\s*회\s*(?:제공량|분량)|제공량\s*당|per\s*serving|serving\s*size|\d+\s*(?:회|봉|포|팩|개|컵|인분|조각)\s*(?:\([^)]*\))?\s*당/i.test(all)) return 'basis';
  if ([...all.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:g|ml)\s*\)?\s*당/gi)].some((m) => Number(m[1]) !== 100)) return 'basis';
  // '530 mg/25 g' · '530 mg per 25 g' (12/8 통합 검토 1번)
  if ([...all.matchAll(/(?:\/|per)\s*(\d+(?:\.\d+)?)\s*(?:g|ml)\b/gi)].some((m) => Number(m[1]) !== 100)) return 'basis';
  return null;
}

/** 표시 영양정보의 기준 ("1컵(110g)당", "1회 제공량(110g)당", "100g당"). 표 머리 "(mg/100g)"만 있으면 "100g당" (12/8 2차 리뷰) */
function label_nutrition_bases(text: string): string[] {
  const per = [...text.matchAll(/((?:1\s*회\s*제공량|1\s*회\s*분량|총\s*내용량|\d+\s*(?:개|컵|봉|팩|회|인분|포|조각))?\s*(?:\(\s*\d+(?:\.\d+)?\s*(?:g|mL|ml)\s*\)|\d+(?:\.\d+)?\s*(?:g|mL|ml))\s*당|(?:1\s*회\s*제공량|총\s*내용량)\s*당|\d+\s*(?:개|컵|봉|팩|포|조각)\s*당)/g)];
  const head = [...text.matchAll(/\/\s*(\d+(?:\.\d+)?)\s*(g|mL|ml)\b/g)];
  // 12/8 통합 검토 1번: '1회 제공량 기준' · 'per serving (30 g)' · 'per 25 g'도 기준으로 본다 (100g당 값과 섞이면 어느 값이 어느 기준인지 알 수 없다)
  const serving = [...text.matchAll(/(?:1\s*회\s*)?(?:제공량|분량)\s*(?:\([^)]*\)\s*)?기준|per\s*serving(?:\s*\(\s*\d+(?:\.\d+)?\s*(?:g|ml)\s*\))?/gi)];
  const per_en = [...text.matchAll(/per\s*(\d+(?:\.\d+)?)\s*(g|ml)\b/gi)];
  const unit = (u: string) => (u.toLowerCase() === 'ml' ? 'mL' : 'g');
  const bases = [...per.map((match) => match[1].trim()), ...head.map((match) => `${match[1]}${unit(match[2])}당`),
    ...per_en.map((match) => `${match[1]}${unit(match[2])}당`), ...serving.map(() => '1회 제공량당')];
  // 같은 기준을 다르게 적은 것은 하나로 센다 ('1회 제공량(30g)당' = 'per serving')
  const key = (basis: string) => (/제공량|분량/.test(basis) ? 'serving' : basis.replace(/\s+/g, '').toLowerCase());
  const unique = new Map<string, string>();
  for (const basis of bases) if (!unique.has(key(basis)) || (basis.length > unique.get(key(basis))!.length && key(basis) === 'serving')) unique.set(key(basis), basis);
  return [...unique.values()];
}

export function label_nutrition_basis(text: string): string {
  const bases = label_nutrition_bases(text);
  return bases.length === 1 ? bases[0] : '';
}

/** 자료 글 → 표시 영양정보 ("1컵(110g)당 250 kcal, 나트륨 410 mg"). 기준은 첫 "…당" 앞부분 */
export function parse_label_nutrition(text: string): LabelNutForm {
  const out = empty_label_nut();
  const bases = label_nutrition_bases(text);
  if (bases.length > 1) return out;
  out.basis = bases[0] ?? '';
  for (const k of NUTRIENT_KEYS) {
    const m = text.match(LABEL_NUT_NAME[k]);
    let v: string | null = null;
    if (m) {
      const rest = text.slice((m.index ?? 0) + m[0].length).split('\n')[0];
      const next = rest.search(ANY_NUT_NAME);
      v = label_amount(k, next >= 0 ? rest.slice(0, next) : rest);
    } else if (k === 'kcal') {
      // 이름 없이 적힌 열량 ('100g당 250 kcal'). 앞뒤에 '<' · '미만' · 범위가 붙어 있으면 정확한 수치가 아니다 (12/8 통합 검토 1번: '<5 kcal'가 5로 들어감)
      const flat = strip_thousands(text);
      const bare = flat.match(/[+−-]?\d+(?:[.,]\d+)?\s*(?:kcal|㎉)/i);
      if (bare) {
        const at = bare.index ?? 0;
        const before = flat.slice(Math.max(0, at - 12), at), after = flat.slice(at + bare[0].length, at + bare[0].length + 8);
        const limited = /(?:[<>≤≥＜＞]|less than|not more than|under|below|over|\d\s*[~∼～〜–—-])\s*$/i.test(before) || /^\s*(?:미만|이하|초과|이상|[~∼～〜])/.test(after);
        v = limited ? null : label_amount(k, bare[0]);
      }
    }
    if (v) out.values[k] = v;
  }
  return out;
}

/** 빈 칸에 고르는 답변. confirm = 값이 맞다고 확인 */
export type Answer = '' | WaitReason | 'not_applicable' | 'confirm';
export const ANSWER_LABEL: Record<Exclude<Answer, '' | 'confirm'>, string> = {
  asking_supplier: '제조사에 확인 중',
  undecided: '아직 정하지 않음',
  not_applicable: '해당 없음',
  unknown: '모름',
};

export const PRODUCT_TEXT_KEYS = [
  'name_ko', 'name_en', 'net_content_value', 'net_content_unit', 'net_content_note', 'serving_desc', 'servings_per_pack',
  'storage_condition', 'date_type', 'date_period', 'manufacturer_name', 'finished_country', 'gtin', 'halal', 'storage_text', 'cooking_en',
  'caution_en', 'claims', 'food_type_kr', 'report_no', 'pack_w_mm', 'pack_d_mm', 'pack_h_mm', 'label_w_mm', 'label_h_mm', 'outer_label_w_mm', 'outer_label_h_mm',
] as const;
export const EXPORT_TEXT_KEYS = [
  'hs6', 'hsk10', 'unit_price', 'currency', 'units_per_ctn', 'ctn_net_kg', 'ctn_gross_kg', 'ctn_l_cm', 'ctn_w_cm', 'ctn_h_cm',
  'unit_gross_g', 'pallet_l_cm', 'pallet_w_cm', 'pallet_layers', 'pallet_ctn_count', 'pallet_h_cm', 'pallet_kg',
] as const;
export const PRODUCT_NUMBER_LABELS: Record<string, string> = {
  net_content_value: '총 내용량', servings_per_pack: '포장당 제공 횟수',
  pack_w_mm: '포장 가로', pack_d_mm: '포장 세로', pack_h_mm: '포장 높이',
  label_w_mm: '라벨 가로', label_h_mm: '라벨 세로',
  outer_label_w_mm: '외박스 라벨 가로', outer_label_h_mm: '외박스 라벨 세로',
};
export const EXPORT_NUM = new Set(EXPORT_TEXT_KEYS.filter((k) => !['hs6', 'hsk10', 'currency'].includes(k)));

export type CompForm = {
  extra_nutrition?: Component['extra_nutrition'];
  id: string; isNew: boolean;
  name: string; amount: string; unit: 'g' | 'mL'; quantity: string;
  manufacturer_name: string; manufacturer_public: '' | 'yes' | 'no';
  report_no: string; food_type_kr: string;
  animal_ingredient: TriState; animal_ingredient_detail: string; steamed: SteamState; cross_contact: string;
  unit_weight_g: string; nutrition_source: string;
  stored_nutrition_basis?: Component['nutrition_basis'];
  nutrition_replaced?: boolean;
  library_revision?: string;
  ingredients: string;                          // 한 줄에 원료 하나: 이름(원산지) · INS 330 · 산도조절제
  ingredient_percentages?: PercentageInputs;
  allergen_checks?: Record<string, AllergenEntry>;   // 원재료 줄마다 알레르기 (12/9 라벨 요청). key: allergen_key(상위 원료 이름, 원료 이름)
  nutrition: Record<keyof Nutrition, string>;
};

/** 원재료 한 줄의 알레르기 입력 (12/9 라벨 담당 요청: 알레르기 없음도 사람이 확인했는지 구분).
 *  confirmed_line: 이 값을 확인했을 때의 원재료 줄. 지금 줄과 다르면(원재료를 고쳤으면) 다시 '확인 필요' */
/** full: 확인했을 때의 줄 글자(영문명까지). under: 그때 이 줄이 달려 있던 상위 원료 줄 글자(상위 원료가 없으면 ''). 11차: 같은 이름의 하위 원료가
 *  서로 다른 상위 원료('베이스(한국산)' · '베이스(태국산)') 아래에 있으면 하위 줄 글자만으로는 어느 줄인지 알 수 없다 */
export type AllergenEntry = { allergens: string; none: boolean; confirmed_line: string | null; needs_check?: boolean; line?: string; id?: string; full?: string; under?: string };
export const ALLERGEN_FIELD = 'allergens';
export const allergen_key = (parent: string | null | undefined, name: string, nth = 1) => `${parent ?? ''}>${name}${nth > 1 ? `#${nth}` : ''}`;
/** 원재료 줄마다 알레르기 키 (12/9 PR #46 5차: 같은 이름 줄이 두 개면 '간장', '간장#2'처럼 나눠서 서로 덮지 않게).
 *  줄 순서(상위 원료 순서 → 그 안의 하위 원료 순서)로 세므로 저장본 · 입력 화면 · 비교 화면이 같은 키를 쓴다 */
export function allergen_keys(list: Pick<Ingredient, 'id' | 'parent_id' | 'name' | 'seq'>[]): Map<string, string> {
  const out = new Map<string, string>(); const seen = new Map<string, number>();
  const by_seq = (a: { seq: number }, b: { seq: number }) => a.seq - b.seq;
  const give = (i: Pick<Ingredient, 'id' | 'name'>, parent: string | null) => {
    const base = allergen_key(parent, i.name); const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    out.set(i.id, allergen_key(parent, i.name, n));
  };
  for (const t of list.filter((i) => !i.parent_id).sort(by_seq)) {
    give(t, null);
    for (const k of list.filter((i) => i.parent_id === t.id).sort(by_seq)) give(k, t.name);
  }
  for (const i of list) if (!out.has(i.id)) give(i, null);   // 상위 원료가 없는 하위 줄(고장 난 자료)도 키는 준다
  return out;
}
/** 알레르기 입력칸에 적어 두는 원재료 줄 (영문명 뺀 글). 확인 상태를 잇는 기준은 영문명까지 든 줄 글자다 (allergen_entries, 10차: 영문명만 고쳐도 다시 확인) */
export const allergen_line = (i: Pick<Ingredient, 'name' | 'origin' | 'ins_no' | 'additive_function'>) => ingredient_line(i, { en: false });
export const split_allergens = (v: string) => [...new Set(v.split(/[,，、·/]|\s및\s/).map((x) => x.trim()).filter(Boolean))];
/** 원재료 줄의 알레르기 상태. 알레르기를 적었으면 확인됨, '없음 확인'이면 해당 없음, 확인한 뒤 원재료 줄을 고쳤으면 확인 필요, 아니면 비어 있음 */
export function allergen_status(e: AllergenEntry | undefined, line: string): FieldStatusValue {
  // 12/9 PR #46 5차: 값 없이 '확인 필요'였던 줄(없음 확인 뒤 원산지를 바꾼 줄 등)은 다음 저장에서도 확인 필요로 남긴다
  if (!e || (!split_allergens(e.allergens).length && !e.none)) return e?.needs_check ? 'needs_check' : 'missing';
  if (e.confirmed_line !== line) return 'needs_check';
  return split_allergens(e.allergens).length ? 'confirmed' : 'not_applicable';
}
/** 저장된 원재료 → 알레르기 입력칸. 상태 줄이 없는데 알레르기가 적혀 있으면 '확인 필요'(누가 확인했는지 모름) */
function stored_allergen(i: Ingredient, row: FieldStatus | undefined, under: string): AllergenEntry {
  const ok = row?.status === 'confirmed' || row?.status === 'not_applicable';
  const e: AllergenEntry = { allergens: (i.allergens ?? []).join(', '), none: row?.status === 'not_applicable' && !(i.allergens ?? []).length, confirmed_line: ok ? allergen_line(i) : null };
  // id · full(영문명까지 든 줄): 같은 이름 · 같은 원산지 줄이 둘일 때 어느 줄의 값인지 가리는 데 쓴다 (12/9 PR #46 7차)
  return { ...e, line: allergen_line(i), id: i.id, full: ingredient_line(i), under, ...(row?.status === 'needs_check' ? { needs_check: true } : {}) };
}
/** 이 줄이 달린 상위 원료 줄 글자. 상위 원료가 없는 줄은 '' */
const allergen_under = (i: Ingredient, list: Ingredient[], compounds: ReturnType<typeof compound_paths>): string => {
  const compound = compounds.get(i.id);
  if (compound) return compound.key;
  const parent = i.parent_id ? list.find((x) => x.id === i.parent_id) : undefined;
  return parent ? ingredient_line(parent) : '';
};
/** 원재료 줄마다 알레르기 입력을 찾는다. 입력 화면(AllergenChecks)과 저장(to_rows)이 같은 글 · 같은 입력으로 이 함수 하나만 쓴다.
 *  12/9 PR #46 10차: 화면은 글만 보고, 저장은 저장된 줄 ID를 물려받은 줄에 옛 값을 붙여서 '화면은 확인 필요, 저장하면 확인됨'이 됐다.
 *  이제 글자만 본다 (저장된 줄 ID는 보지 않음). '확인됨 · 없음 확인'이 남는 길은 ① 하나뿐이다:
 *  ① 확인했을 때의 줄 글자(영문명 · 원산지 · INS · 용도까지, full)와 지금 줄 글자가 완전히 같은 입력만 상태 그대로.
 *     11차: 하위 원료는 상위 원료 줄 글자(under)까지 같아야 같은 줄이다. '베이스(한국산)[조미분말]' · '베이스(태국산)[조미분말]'의 두 베이스 순서만
 *     바꿨을 때, 하위 줄 글자가 같다고 줄 순서대로 이어 한국산의 '밀'과 태국산의 '없음 확인'이 서로 바뀌던 것.
 *     똑같은 줄이 여럿인데 줄 수와 입력 수가 다르고 값도 서로 다르면 어느 줄이 남았는지 알 수 없다 → ③처럼 비우고 확인 필요.
 *  ①-2 줄 글자는 그대로인데 상위 원료 줄만 달라진 하위 원료(상위 원료의 이름 · 원산지 · 영문명을 고침): 상위 원료가 달라졌으니 다시 확인한다.
 *     그런 줄 하나 ↔ 그런 입력 하나이거나 입력들의 값이 모두 같을 때만 값을 옮기고 '확인 필요'. 아니면 어느 상위 원료의 값인지 알 수 없다 → 비우고 확인 필요.
 *  ② 글자가 달라진 줄(영문명만 고쳐도): 같은 이름의 남은 줄 하나 ↔ 남은 입력 하나일 때만 값을 옮기고 '확인 필요'.
 *  ③ 그 밖(줄을 더하거나 지우면서 고쳐 줄 수와 입력 수가 안 맞음)은 어느 줄 값인지 알 수 없다 → 값도 옮기지 않고 그 이름의 남은 줄을 모두 빈 값 '확인 필요'.
 *  ④ 상위 원료 이름이 바뀐 하위 원료(키 '상위>이름'이 달라짐): 줄 글자가 완전히 같은 입력이 하나, 그런 줄도 하나뿐이면 값을 옮기고 ①-2처럼 '확인 필요'
 *     (상위 원료 줄을 적지 않은 옛 입력만 전처럼 상태 그대로).
 *  돌려주는 값은 지금 줄 순서의 키로 다시 정리한 것 */
export function allergen_entries(list: Ingredient[], checks: Record<string, AllergenEntry> | undefined): Map<string, { key: string; entry: AllergenEntry | undefined; full: string; under: string }> {
  const keys = allergen_keys(list);
  const base = (k: string) => k.replace(/#\d+$/, '');
  const nth = (k: string) => Number(k.match(/#(\d+)$/)?.[1] ?? 1);
  const pool = Object.entries(checks ?? {}).sort((a, b) => nth(a[0]) - nth(b[0]));
  const taken = new Set<string>(); const got = new Map<string, AllergenEntry>();
  const compounds = compound_paths(list);
  const unders = new Map(list.map((i) => [i.id, allergen_under(i, list, compounds)]));
  const unsure = (e?: AllergenEntry): AllergenEntry => ({ allergens: '', none: false, ...e, confirmed_line: null, needs_check: true });
  const value = (e: AllergenEntry) => `${allergen_status(e, e.line ?? e.confirmed_line ?? '')}|${split_allergens(e.allergens).sort().join(',')}`;
  type Pair = [string, AllergenEntry];
  const same_value = (es: Pair[]) => new Set(es.map(([, e]) => value(e))).size === 1;
  /** 글자가 같은 줄들 ↔ 그 줄의 입력들. 줄 수와 입력 수가 같거나 값이 모두 같으면 차례로 잇고, 아니면 어느 줄이 남았는지 모르므로 비우고 확인 필요 */
  const give = (ls: Ingredient[], es: Pair[], clear = ls.length === es.length || same_value(es), recheck = false) => {
    if (!ls.length || !es.length) return;
    ls.forEach((i, n) => { if (!clear) got.set(i.id, unsure()); else if (es[n]) got.set(i.id, recheck ? unsure(es[n][1]) : es[n][1]); });
    for (const [k] of es) taken.add(k);
  };
  for (const b of new Set(list.map((i) => base(keys.get(i.id)!)))) {
    const lines = list.filter((i) => base(keys.get(i.id)!) === b).sort((x, y) => nth(keys.get(x.id)!) - nth(keys.get(y.id)!));
    const entries = pool.filter(([k]) => base(k) === b);
    // ① 줄 글자가 완전히 같은 입력
    for (const full of new Set(lines.map((i) => ingredient_line(i)))) {
      const same_lines = lines.filter((i) => ingredient_line(i) === full);
      const same = entries.filter(([, e]) => e.full === full);
      if (!same.length) continue;
      // 상위 원료 줄까지 같은 것끼리 먼저 (상위 원료 줄을 적지 않은 옛 입력은 그다음에 전처럼 차례로)
      for (const under of new Set(same_lines.map((i) => unders.get(i.id)!))) give(same_lines.filter((i) => unders.get(i.id) === under), same.filter(([, e]) => e.under === under));
      // 상위 원료 줄을 적지 않은 옛 입력(11차 전에 브라우저에 남은 임시 저장): 줄들이 서로 다른 상위 원료 아래에 있고 값이 다르면
      // 어느 상위 원료의 값인지 알 수 없다 → 차례로 잇지 않고 비운 뒤 확인 필요 (12/9 스스로 점검: 옛 입력에서는 상위 원료 순서를 바꾸면 여전히 값이 바뀜)
      const old_lines = same_lines.filter((i) => !got.has(i.id)); const old = same.filter(([k, e]) => e.under == null && !taken.has(k));
      give(old_lines, old, (old_lines.length === old.length && new Set(old_lines.map((i) => unders.get(i.id))).size <= 1) || same_value(old));
      // ①-2 상위 원료 줄만 달라진 하위 원료
      const moved_lines = same_lines.filter((i) => !got.has(i.id)); const moved = same.filter(([k]) => !taken.has(k));
      give(moved_lines, moved, (moved_lines.length === 1 && moved.length === 1) || (moved_lines.length <= moved.length && same_value(moved)), true);
    }
    // 줄 글자(full)를 적지 않은 옛 입력: 이 이름의 줄 수와 입력 수가 같을 때만 같은 자리(키) 줄에 잇는다. 상태는 allergen_status가 확인했을 때의 줄로 판단
    if (lines.length === entries.length) for (const i of lines) {
      const hit = entries.find(([k, e]) => !taken.has(k) && e.full == null && k === keys.get(i.id));
      if (hit && !got.has(i.id)) { taken.add(hit[0]); got.set(i.id, compounds.has(i.id) ? unsure() : hit[1]); }
    }
    // ② · ③ 글자가 달라진 줄
    const rest_lines = lines.filter((i) => !got.has(i.id));
    const rest = entries.filter(([k]) => !taken.has(k));
    // 남은 줄이 없으면 남은 입력은 그대로 둔다 → 상위 원료 이름이 바뀌어 다른 키가 된 줄(④)이 찾아 쓸 수 있게
    if (!rest.length || !rest_lines.length) continue;
    const one = rest_lines.length === 1 && rest.length === 1;
    for (const i of rest_lines) got.set(i.id, one ? unsure(rest[0][1]) : unsure());
    for (const [k] of rest) taken.add(k);
  }
  // ④ 상위 원료 이름을 고치면 하위 원료의 키('상위>이름')가 바뀐다 (9차). 줄 글자가 완전히 같은 입력이 하나, 그런 줄도 하나뿐일 때만 잇는다.
  //    11차: 상위 원료 줄이 달라진 것이므로 값은 옮기되 '확인 필요' (상위 원료 줄을 적지 않은 옛 입력은 전처럼)
  for (const i of list) {
    if (got.has(i.id)) continue;
    const full = ingredient_line(i);
    const rest = pool.filter(([k, e]) => !taken.has(k) && base(k).slice(base(k).indexOf('>') + 1) === i.name && e.full === full);
    if (rest.length !== 1 || list.filter((j) => !got.has(j.id) && j.name === i.name && ingredient_line(j) === full).length !== 1) continue;
    taken.add(rest[0][0]); got.set(i.id, rest[0][1].under != null && rest[0][1].under !== unders.get(i.id) ? unsure(rest[0][1]) : rest[0][1]);
  }
  return new Map(list.map((i) => [i.id, { key: keys.get(i.id)!, entry: got.get(i.id), full: ingredient_line(i), under: unders.get(i.id)! }]));
}
export function allergen_checks_of(list: Ingredient[], statuses: FieldStatus[]): Record<string, AllergenEntry> {
  const keys = allergen_keys(list);
  const compounds = compound_paths(list);
  return Object.fromEntries(list.map((i) => [keys.get(i.id)!,
    stored_allergen(i, statuses.find((r) => r.entity_type === 'ingredient' && r.entity_id === i.id && r.field_key === ALLERGEN_FIELD), allergen_under(i, list, compounds))]));
}

export type ProductForm = {
  id: string; isNew: boolean; code: string;
  p: Record<(typeof PRODUCT_TEXT_KEYS)[number], string>;
  comps: CompForm[];
  packaging: { part: string; material: string; separable: '' | '분리됨' | '붙어 있음' }[];
  label_nut: LabelNutForm;                      // 완제품 표시 영양정보 (12/7)
  exp: Record<(typeof EXPORT_TEXT_KEYS)[number], string>;
  labels: { language: string; pack_level: LabelPackLevel; item_key: LabelItemKey; text: string; source: string }[];   // 기존 라벨 문구
  answers: Record<string, Answer>;              // key: statusKey()
  aiNotes?: Record<string, string>;            // AI가 채운 칸 → 확인 필요 + 근거 메모
  import_exclusions?: Record<string, string>;
};

export const status_key = (entity: 'product' | 'component', id: string, field: string) => `${entity}:${id}:${field}`;
/** 보관 조건 글 → DB 값(상온 · 냉장 · 냉동). '실온 보관' · 'Store at room temperature' → 상온. 둘 이상이면 null (12/8: '실온 보관'이 DB 검사에 걸려 저장 실패) */
export function storage_condition_of(v: string): '상온' | '냉장' | '냉동' | null {
  // 12/9 PR #46 4차 리뷰: 미리 정한 '분명한 보관 지시'와 글 전체가 맞을 때만 고른다 (허용 목록 방식).
  // 금지 · 불필요 · 개봉 후 · 해동 후 · 여러 문장 등 해석이 필요한 글은 모두 null = 원문 확인 ('냉장 보관 불필요', '실온 보관 절대 엄금')
  const t = v.normalize('NFC').toLowerCase()
    // 온도 표시는 빼고 본다: '(0~10℃)' · '-18℃ 이하' · 'at -18°c or below' · '(0-10°c)'
    // (12/9 5차: 괄호 안이 숫자 · 단위 · 범위뿐일 때만 지운다. '(개봉 후에만, 0~10℃)'처럼 다른 말이 섞이면 남겨서 원문 확인)
    .replace(/\((?:\s|,|-?\d+(?:\.\d+)?|℃|°\s*[cf]|[~\-–]|to|and|or|below|lower|less|colder|이하|이상|사이|between)+\)/g, ' ')
    .replace(/(?:at|below|under|between)?\s*-?\d+(?:\.\d+)?\s*(?:(?:℃|°\s*[cf])\s*)?(?:[~\-–]|to|and)\s*-?\d+(?:\.\d+)?\s*(?:℃|°\s*[cf])/g, ' ')
    .replace(/(?:at|below|under)?\s*-?\d+(?:\.\d+)?\s*(?:℃|°\s*[cf])\s*(?:이하|이상|or\s+(?:below|lower|less|colder))?(?:에서|의)?/g, ' ')
    // 흔한 덧말: 직사광선을 피해 · 서늘하고 건조한 곳에 · away from direct sunlight
    .replace(/직사광선을?\s*피(?:하여|하고|해서?|한)\s*/g, ' ')
    .replace(/(?:서늘하고\s*)?(?:서늘한|건조한)\s*곳(?:에서|에)?\s*/g, ' ')
    .replace(/,?\s*away\s+from\s+(?:direct\s+)?(?:sun\s*light|sunlight|heat)(?:\s+and\s+(?:moisture|humidity|heat))?/g, ' ')
    .replace(/\(\s*\)/g, ' ').replace(/[.。!]+\s*$/, '').replace(/\s+/g, ' ').trim();
  const ko = t.match(/^(상온|실온|냉장|냉동)\s*(?:에서|으로|상태로)?\s*(?:보관|유통|저장)?\s*(?:하십시오|하세요|합니다|해\s*주세요|하여\s*주십시오|할\s*것)?$/);
  if (ko) return ko[1] === '실온' ? '상온' : (ko[1] as '상온' | '냉장' | '냉동');
  const en = t.match(/^(?:(?:keep|store|stored|storage)\s+)?(?:(refrigerated|refrigerate|chilled|in\s+(?:a|the)\s+refrigerator)|(frozen|in\s+(?:a|the)\s+freezer)|((?:at\s+)?(?:room|ambient)\s+temperature|ambient|(?:in\s+)?(?:a\s+)?cool,?\s*(?:and\s+)?dry\s+place))$/);
  if (en) return en[1] ? '냉장' : en[2] ? '냉동' : '상온';
  return null;
}
const s = (v: unknown) => (v == null ? '' : String(v));

// ---- 원재료 한 줄 ↔ 표 ----
// 영문 원재료명(선택)은 "쌀가루(태국산) / Rice flour"처럼 " / " 뒤에 적는다
export function ingredient_line(i: Pick<Ingredient, 'name' | 'origin' | 'ins_no' | 'additive_function'> & { name_en?: string | null }, opt: { en?: boolean } = {}): string {
  // 12/9 2차: 영문명에 쉼표가 있으면 따옴표로 감싸 다시 읽을 때 원료가 갈라지지 않게 ('탈지분유 / "Milk, nonfat dry"')
  // (12/9 추가 검증: ' / ' · '·' · 대괄호가 든 영문명도 감싼다 — 'Vitamin C / ascorbic acid'가 'Vitamin C'로 잘리던 것)
  const en = i.name_en && /,|\s\/\s|·|\[|\]/.test(i.name_en) ? `"${i.name_en.replace(/"/g, '')}"` : i.name_en;
  const head = i.name + (i.origin ? `(${i.origin})` : '') + (opt.en !== false && en ? ` / ${en}` : '');
  // 12/9 4차 리뷰: 용도에 쉼표가 있으면('유화제, 산화방지제') 따옴표로 감싸 원료 구분 쉼표와 헷갈리지 않게
  const fn = i.additive_function && /,|·|\[|\]/.test(i.additive_function) ? `"${i.additive_function.replace(/"/g, '')}"` : i.additive_function;
  return [head, i.ins_no && `INS ${i.ins_no}`, fn].filter(Boolean).join(' · ');
}
/** 상태 비교용: 영문명만 바꿨을 때 원재료(한글) 칸이 "확인됨"으로 바뀌지 않게 영문명을 뺀 글 */
// 12/9: 영문명 속 쉼표('Milk, nonfat dry')에서 끊기지 않게 글 바꾸기 대신 표로 읽은 뒤 영문명 없이 다시 적는다
const strip_en = (text: string) => ingredients_text(parse_ingredients(text, '', []), { en: false });

/** 따옴표 밖에서만 나눈다 */
function split_outside_quotes(text: string, sep: RegExp): string[] {
  const out: string[] = []; let cur = ''; let quoted = false;
  const re = new RegExp(`^(?:${sep.source})`);
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    const m = quoted ? null : text.slice(i).match(re);
    if (m && m[0].length) { out.push(cur); cur = ''; i += m[0].length - 1; } else cur += text[i];
  }
  out.push(cur);
  return out;
}
/** 괄호 · 대괄호 밖의 쉼표로 나눈다: '쌀(미국산), 양파분말(유기농, 국산)' → 2개 */
function split_top_commas(text: string): string[] {
  const out: string[] = []; let depth = 0; let cur = ''; let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (quoted) { cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  // 12/9 PR #46 3차 리뷰: 원료 경계는 쉼표 그대로 (대소문자로 짐작해 합치지 않음). 영문명 속 쉼표는 따옴표로 감싼다 (ingredient_line)
  return out.map((x) => x.trim()).filter(Boolean);
}
/** 줄 끝의 하위 원료 대괄호: '설탕 [유기농사탕수수당(아르헨티나산)]' → { head: '설탕', kids: [...] } (괄호 밖 대괄호만) */
function split_kids(line: string): { head: string; kids: string[] | null } {
  let depth = 0; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { quoted = !quoted; continue; }
    if (quoted) continue;
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === '[' && depth === 0) {
      let d = 0; let j = i; let q = false;
      for (; j < line.length; j++) { if (line[j] === '"') q = !q; else if (q) continue; else if (line[j] === '[') d++; else if (line[j] === ']' && --d === 0) break; }
      if (j >= line.length) return { head: line, kids: null };
      return { head: (line.slice(0, i) + line.slice(j + 1)).replace(/\s{2,}/g, ' ').trim(), kids: split_top_commas(line.slice(i + 1, j)) };
    }
  }
  return { head: line, kids: null };
}

/** 한 줄에 원료 하나. 하위 원료는 '설탕 [유기농사탕수수당(아르헨티나산)]'처럼 대괄호에 (라벨 표기와 같은 모양, 12/8 채채: 형식 통일).
 *  예전 모양(다음 줄 앞에 칸을 띄우거나 "-")도 그대로 읽는다 */
export function parse_ingredients(text: string, component_id: string, before: Ingredient[]): Ingredient[] {
  const lines: { raw: string; child: boolean }[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const child = /^(\s+|-\s*)/.test(raw);
    const { head, kids } = split_kids(raw.replace(/^\s*-?\s*/, '').trim());
    lines.push({ raw: head, child });
    for (const k of kids ?? []) lines.push({ raw: k, child: true });
  }
  const out: Ingredient[] = [];
  const used = new Set<string>();
  // 입력 글에 있는 '이름|원산지' (같은 이름 줄을 저장된 줄과 이을 때 씀)
  const head_of = (raw: string) => { const all = split_outside_quotes(raw.trim(), /\s*·\s*/)[0]; const at = all.search(/\s+\/\s+/); const h = at < 0 ? all : all.slice(0, at); const mm = h.match(/^(.+?)\s*\((.+)\)$/);
    return `${(mm ? mm[1] : h).trim()}|${mm ? mm[2].trim() : ''}|${at < 0 ? '' : all.slice(at).replace(/^\s+\/\s+/, '').trim().replace(/^"([^"]*)"$/, '$1').trim()}`; };
  const fulls = new Set(lines.map(({ raw }) => head_of(raw)));
  // 같은 이름의 상위 원료를 여러 번 쓴 경우에만 먼저 하위 구성을 읽어 저장된 ID·알레르기·함량의 대상을 고른다.
  const old_paths = compound_paths(before);
  const heads = lines.filter(l => !l.child).map(l => head_of(l.raw));
  const incoming = before.length && (old_paths.size || new Set(heads).size !== heads.length)
    ? parse_ingredients(text, component_id, []) : [];
  const paths = compound_paths(incoming);
  before = [...before].sort((a, b) => a.seq - b.seq);
  let parent: Ingredient | null = null;
  let top = 0; let sub = 0;
  for (const { raw, child } of lines) {
    const is_child = child && parent !== null;
    const line = raw.trim();
    // 따옴표 안의 '·' · ' / '는 나누지 않는다. 이름과 영문명은 첫 ' / '에서만 나눈다 (영문명에 ' / '가 있어도 잘리지 않게)
    const [head_all, ...rest] = split_outside_quotes(line, /\s*·\s*/);
    const slash = head_all.search(/\s+\/\s+/);
    const head = slash < 0 ? head_all : head_all.slice(0, slash);
    const en = slash < 0 ? undefined : head_all.slice(slash).replace(/^\s+\/\s+/, '');
    const m = head.match(/^(.+?)\s*\((.+)\)$/);
    const name = (m ? m[1] : head).trim();
    let ins: string | null = null; let fn: string | null = null;
    for (const r of rest) {
      const im = r.match(/^INS\s*(\S+)$/i);
      if (im) ins = im[1]; else fn = r.trim().replace(/^"([^"]*)"$/, '$1').trim() || null;
    }
    const parent_id = is_child ? parent!.id : null;
    // 알레르기 · 표기 함량은 같은 자리(부모 · 이름)가 같으면 이어받음
    const prev_parent = parent_id ? before.find((b) => b.id === parent_id) : null;
    // 12/9 PR #46 5차: 같은 이름 줄이 둘이면 저장된 줄도 순서대로 하나씩만 이어받는다 (두 줄이 같은 ID를 받지 않게)
    // 6차: 같은 이름 줄이 여럿이면 원산지가 같은 저장 줄을 먼저 잇는다 (앞줄을 지웠을 때 남은 줄이 지운 줄의 ID · 값을 받지 않게).
    //      원산지가 같은 것이 없으면, 다른 줄이 원산지로 이을 저장 줄은 남겨 두고 고른다
    const origin = m ? m[2].trim() : null;
    const path = paths.get(incoming[out.length]?.id)?.key;
    const cands = before.filter((b) => !used.has(b.id) && b.name === name && old_paths.get(b.id)?.key === path
      && (is_child ? b.parent_id === prev_parent?.id && !!prev_parent : !b.parent_id));
    // 7차: 원산지까지 같은 줄이 둘이면 영문명 · 첨가물 표시가 같은 저장 줄을 먼저 ('Wheat Free Soy Sauce' ⇄ 'Soy Sauce with Wheat')
    // 8차: 입력 글의 다른 줄과 정확히 같은 저장 줄은 그 줄 몫으로 남긴다 (새 줄을 맨 앞에 넣으면 새 줄이 첫 저장 줄의 ID · 알레르기를 가져가던 것).
    //      정확히 같은 저장 줄이 없는 줄은, 입력 글 어디에도 없는(= 이 줄로 고쳐 쓴 것으로 보이는) 저장 줄만 잇고, 그것도 없으면 새 줄
    const en_now = en?.trim().replace(/^"([^"]*)"$/, '$1').trim() || null;
    const same_origin = cands.filter((b) => (b.origin ?? null) === origin);
    const free = (b: Ingredient) => !fulls.has(`${b.name}|${b.origin ?? ''}|${b.name_en ?? ''}`);
    const prev = same_origin.find((b) => (b.name_en ?? null) === en_now && (b.ins_no ?? null) === ins && (b.additive_function ?? null) === fn)
      ?? same_origin.find((b) => (b.name_en ?? null) === en_now)
      ?? same_origin.find(free) ?? cands.find(free);
    if (prev) used.add(prev.id);
    const ing: Ingredient = {
      id: prev?.id ?? crypto.randomUUID(), component_id: component_id, parent_id: parent_id, seq: is_child ? ++sub : ++top, name,
      name_en: en?.trim().replace(/^"([^"]*)"$/, '$1').trim() || null,
      origin: m ? m[2].trim() : null, is_organic: prev?.is_organic ?? false,
      is_additive: !!(ins || fn), additive_function: fn, ins_no: ins,
      allergens: prev?.allergens ?? [], labeled_pct: prev?.labeled_pct ?? null, pct_basis: prev?.pct_basis ?? null,
    };
    if (!is_child) { parent = ing; sub = 0; }
    out.push(ing);
  }
  return out;
}

/** 원재료 표 → 입력칸 글. 한 줄에 원료 하나, 하위 원료는 같은 줄 대괄호 (12/8 채채: '설탕' 아래 '- 유기농사탕수수당'처럼 줄이 갈리던 것 통일) */
export function ingredients_text(list: Ingredient[], opt: { en?: boolean } = {}): string {
  const tops = list.filter((i) => !i.parent_id).sort((a, b) => a.seq - b.seq);
  return tops.map((t) => {
    const kids = list.filter((i) => i.parent_id === t.id).sort((a, b) => a.seq - b.seq).map((c) => ingredient_line(c, opt));
    return ingredient_line(t, opt) + (kids.length ? ` [${kids.join(', ')}]` : '');
  }).join('\n');
}
/** 자료에서 읽은 원재료 글(예전 모양 포함)을 입력칸 모양으로 맞춘다 */
export function normalize_ingredients_text(text: string): string {
  return ingredients_text(parse_ingredients(text, '', []));
}

/** 화면 표시용 한 줄: 고춧가루(중국산) [고추, 소금] */
export function ingredients_display(list: Ingredient[]): string[] {
  const tops = list.filter((i) => !i.parent_id).sort((a, b) => a.seq - b.seq);
  return tops.map((t) => {
    const kids = list.filter((i) => i.parent_id === t.id).sort((a, b) => a.seq - b.seq).map((k) => ingredient_line(k, { en: false }));
    return ingredient_line(t, { en: false }) + (kids.length ? ` [${kids.join(', ')}]` : '');
  });
}

// ---- 화면 → 칸 값 (상태 판단용) ----
type Tracked = { entity: 'product' | 'component'; id: string; def: FieldDef; value: string; scope: string };

function blank_tri(v: string | null | undefined) { return !v || v === '미확인' ? '' : v; }

export function tracked_fields(f: ProductForm): Tracked[] {
  const out: Tracked[] = [];
  const pv = (k: string): string => {
    if (k === 'packaging') return f.packaging.filter((x) => x.material.trim()).map((x) => `${x.part} ${x.material}`).join(', ');
    if (k === 'halal') return blank_tri(f.p.halal);
    if (k === 'label_nutrition') return label_nutrition_text(f.label_nut);
    if (k in COMPOSITE_FIELDS) return composite_text(f.p, k);
    return s((f.p as Record<string, string>)[k]).trim();
  };
  for (const def of PRODUCT_FIELDS) out.push({ entity: 'product', id: f.id, def, value: pv(def.key), scope: f.p.name_ko });
  for (const c of f.comps) {
    for (const def of COMPONENT_FIELDS) {
      if (def.key === 'unit_weight_g' && c.unit === 'g') continue;
      if (def.key === 'steamed' && !is_rice_cake(c.food_type_kr)) continue;   // 떡 구성품만
      const raw = def.key === 'animal_ingredient' ? blank_tri(c.animal_ingredient)
        : def.key === 'steamed' ? blank_tri(c.steamed)
        : def.key === 'ingredients' ? strip_en(normalize_ingredients_text(c.ingredients)).trim()
        : s((c as unknown as Record<string, unknown>)[def.key]).trim();
      out.push({ entity: 'component', id: c.id, def, value: raw, scope: c.name });
    }
  }
  for (const def of EXPORT_FIELDS) {
    const value = def.key in COMPOSITE_FIELDS ? composite_text(f.exp, def.key) : s(f.exp[def.key as keyof ProductForm['exp']]).trim();
    out.push({ entity: 'product', id: f.id, def, value, scope: f.p.name_ko });
  }
  return out;
}

// ---- DB → 화면 ----
const empty_nut = () => Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, ''])) as Record<keyof Nutrition, string>;

export function change_component_unit(c: CompForm, unit: CompForm['unit']): CompForm {
  if (c.unit === unit) return c;
  return {
    ...start_new_nutrition(c), unit, amount: '', unit_weight_g: '',
  };
}

export function start_new_nutrition(c: CompForm): CompForm {
  return { ...c, nutrition_source: '', nutrition: empty_nut(), nutrition_replaced: true };
}

export function nutrition_basis_units(source: string): Set<'g' | 'mL'> {
  // 시험성적서 표의 항목 단위 '열량(kcal/100g)' · '나트륨(mg/100g)'처럼 '/100g'으로 적힌 기준도 100g당으로 읽는다 (12/8 떡볶이떡-s 성적서)
  return new Set([...source.matchAll(/100[ \t]*(ml|g)[ \t]*당|per[ \t]*100[ \t]*(ml|g)\b|\/[ \t]*100[ \t]*(ml|g)\b/gi)]
    .map((m) => (m[1] ?? m[2] ?? m[3]).toLowerCase() === 'g' ? 'g' : 'mL'));
}

export function content_amount_warning(f: ProductForm): string | null {
  const scales: Record<string, number> = { g: 1, kg: 1000, mL: 1, L: 1000 };
  const unit = f.p.net_content_unit;
  const component_unit = unit === 'kg' ? 'g' : unit === 'L' ? 'mL' : unit;
  const declared = decimal_value(f.p.net_content_value) * scales[unit];
  if (!(declared > 0) || !f.comps.length || f.comps.some((c) => c.unit !== component_unit)) return null;
  const amounts = f.comps.map((c) => decimal_value(c.amount) * (c.quantity.trim() ? decimal_value(c.quantity) : 1));
  if (amounts.some((n) => !(n > 0))) return null;
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  return Math.abs(declared - total) < 0.01 ? null
    : `총 내용량(${declared} ${component_unit})과 구성품 합계(${Number(total.toFixed(2))} ${component_unit})가 다름. 표시 자료와 구성품 양 확인 필요.`;
}

export function new_comp(): CompForm {
  return {
    id: crypto.randomUUID(), isNew: true, name: '', amount: '', unit: 'g', quantity: '1',
    manufacturer_name: '', manufacturer_public: '', report_no: '', food_type_kr: '',
    animal_ingredient: '미확인', animal_ingredient_detail: '', steamed: '미확인', cross_contact: '', unit_weight_g: '', nutrition_source: '',
    ingredients: '', nutrition: empty_nut(),
  };
}

export function to_form(d: ProductDetail | null): ProductForm {
  const p = (d?.product ?? {}) as Partial<Product>;
  const form: ProductForm = {
    id: d?.product.id ?? crypto.randomUUID(), isNew: !d, code: d?.product.code ?? '',
    p: Object.fromEntries(PRODUCT_TEXT_KEYS.map((k) => [k, s(p[k as keyof Product])])) as ProductForm['p'],
    comps: (d?.components ?? []).map((pc) => {
      const c = pc.component;
      return {
        id: c.id, isNew: false, name: c.name, amount: s(pc.amount), unit: pc.unit, quantity: s(pc.quantity), extra_nutrition: ko_extra(c.extra_nutrition),
        manufacturer_name: s(c.manufacturer_name), manufacturer_public: c.manufacturer_public == null ? '' : c.manufacturer_public ? 'yes' : 'no',
        report_no: s(c.report_no), food_type_kr: s(c.food_type_kr), animal_ingredient: c.animal_ingredient,
        animal_ingredient_detail: s(c.animal_ingredient_detail), steamed: c.steamed ?? '미확인', cross_contact: s(c.cross_contact),
        unit_weight_g: s(c.unit_weight_g), nutrition_source: s(c.nutrition_source), stored_nutrition_basis: c.nutrition_basis,
        ingredients: ingredients_text((d?.ingredients ?? []).filter((i) => i.component_id === c.id)),
        ingredient_percentages: stored_percentages((d?.ingredients ?? []).filter(i => i.component_id === c.id)),
        allergen_checks: allergen_checks_of((d?.ingredients ?? []).filter((i) => i.component_id === c.id), d?.statuses ?? []),
        nutrition: pc.nutrition ? (Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, s(pc.nutrition![k])])) as CompForm['nutrition']) : empty_nut(),
      };
    }),
    packaging: (d?.packaging ?? []).map((x) => ({ part: x.part, material: s(x.material), separable: (x.separable ?? '') as '' })),
    label_nut: label_nut_form(clean_label_nutrition(p.label_nutrition)),
    exp: Object.fromEntries(EXPORT_TEXT_KEYS.map((k) => [k, s(d?.exportInfo?.[k as keyof ProductExport])])) as ProductForm['exp'],
    labels: (d?.labelTexts ?? []).map((x) => ({ language: x.language, pack_level: x.pack_level, item_key: x.item_key, text: x.text, source: s(x.source) })),
    answers: {},
  };
  if (!d) { form.p.halal = '미확인'; form.p.net_content_unit = 'g'; form.comps = [new_comp()]; form.packaging = [{ part: '', material: '', separable: '' }]; }
  for (const t of tracked_fields(form)) {
    const row = d?.statuses.find((r) => r.entity_type === t.entity && r.entity_id === t.id && r.field_key === t.def.key);
    if (row?.status === 'not_applicable') form.answers[status_key(t.entity, t.id, t.def.key)] = 'not_applicable';
    else if (row?.wait_reason) form.answers[status_key(t.entity, t.id, t.def.key)] = row.wait_reason;
  }
  return form;
}

// ---- 화면 → DB 줄 ----
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));
const txt = (v: string) => (v.trim() === '' ? null : v.trim());
/** HS 코드에서 숫자만 (1902.30-1000 → 1902301000) */
export const hs_digits = (v: string) => v.replace(/\D/g, '');

export type SaveRows = {
  product: Omit<Product, 'created_at' | 'updated_at'>;
  components: Component[];
  links: { product_id: string; component_id: string; amount: number; unit: 'g' | 'mL'; quantity: number; sort_order: number }[];
  ingredients: Ingredient[];
  nutrition: (Nutrition & { component_id: string })[];
  packaging: PackagingPart[];
  labelTexts: LabelText[];
  exportInfo: Partial<ProductExport> & { product_id: string } | null;
  statuses: Omit<FieldStatus, 'id' | 'updated_at'>[];
};

const DECIMAL_INPUT = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
export const decimal_value = (value: string) => {
  const parsed = num(value);
  return parsed !== null && DECIMAL_INPUT.test(value.trim()) && Number.isFinite(parsed) ? parsed : NaN;
};

export function export_issues(exp: ProductForm['exp']): Record<string, string> {
  const issues: Record<string, string> = {};
  const integers = new Set(['units_per_ctn', 'pallet_layers', 'pallet_ctn_count']);
  for (const key of EXPORT_NUM) {
    const value = exp[key as keyof ProductForm['exp']].trim();
    if (!value) continue;
    const n = decimal_value(value);
    if (Number.isNaN(n)) {
      issues[key] = '숫자로 입력 소수점은 점(.) 사용';
    } else if (integers.has(key) && (!Number.isInteger(n) || n < 1 || n > 2147483647)) {
      issues[key] = '1 이상 2,147,483,647 이하의 정수로 입력';
    } else if (key === 'unit_price' ? n < 0 : n <= 0) {
      issues[key] = key === 'unit_price' ? '단가는 0 이상' : '0보다 큰 값 입력';
    }
  }
  const hs6 = exp.hs6.trim();
  const normalized_hs6 = normalize_hs6(hs6);
  const hsk = exp.hsk10.trim();
  if (hs6 && !normalized_hs6) issues.hs6 = '숫자 6자리로 입력 예: 190230 또는 1902.30';
  if (hsk && (!/^\d+(?:[.-]\d+)*$/.test(hsk) || hs_digits(hsk).length !== 10)) {
    issues.hsk10 = '숫자 10자리로 입력 예: 1902.30-1000';
  } else if (hsk && normalized_hs6 && !hs_digits(hsk).startsWith(normalized_hs6)) {
    issues.hsk10 = '앞 6자리가 HS 6자리와 일치해야 함.';
  }
  const dimensions = [['ctn_l_cm', '가로'], ['ctn_w_cm', '세로'], ['ctn_h_cm', '높이']] as const;
  if (dimensions.some(([key]) => exp[key].trim())) {
    for (const [key, label] of dimensions) {
      if (!exp[key].trim()) issues[key] = `외박스 ${label}를 입력 외박스 크기를 모르면 세 칸 모두 비움.`;
    }
  }
  if (exp.ctn_net_kg.trim() && exp.ctn_gross_kg.trim() && !issues.ctn_net_kg && !issues.ctn_gross_kg
    && num(exp.ctn_gross_kg)! < num(exp.ctn_net_kg)!) {
    issues.ctn_gross_kg = '총중량은 순중량 이상';
  }
  return issues;
}

export function nutrition_value_issues(c: CompForm): Partial<Record<keyof Nutrition, string>> {
  const issues: Partial<Record<keyof Nutrition, string>> = {};
  if (decimal_value(c.nutrition.sugar_g) > decimal_value(c.nutrition.carb_g)) issues.sugar_g = '당류는 탄수화물보다 클 수 없음.';
  if (decimal_value(c.nutrition.sat_fat_g) > decimal_value(c.nutrition.fat_g)) issues.sat_fat_g = '포화지방은 지방보다 클 수 없음.';
  return issues;
}

export type FormIssue = { message: string; tab?: 'basic' | 'comps' | 'nutrition' | 'label' | 'export'; field?: string; component_id?: string };

export function form_issues(f: ProductForm): FormIssue[] {
  const e: FormIssue[] = [];
  if (!f.p.name_ko.trim()) e.push({ message: '제품명 입력', tab: 'basic', field: 'name_ko' });
  // 12/8: DB는 상온 · 냉장 · 냉동만 받는다. 다른 글이 들어가면 저장 자체가 실패해 '저장 결과 확인 실패'만 떴다
  if (f.p.storage_condition.trim() && !['상온', '냉장', '냉동'].includes(f.p.storage_condition.trim())) e.push({ message: `보관 조건 '${f.p.storage_condition.trim()}'은 상온 · 냉장 · 냉동 중 하나로 다시 고르기`, tab: 'basic', field: 'storage_condition' });
  if (f.comps.length === 0) e.push({ message: '구성품 하나 이상 필요', tab: 'comps' });
  f.comps.forEach((c, i) => {
    const issue = (field: string, message: string) => e.push({ message, tab: 'comps', field, component_id: c.id });
    if (!c.name.trim()) issue('name', `구성품 ${i + 1}의 이름 입력`);
    const label = c.name || `구성품 ${i + 1}`;
    if (c.ingredient_percentages && Object.keys(c.ingredient_percentages).length) {
      for (const problem of percentage_problems(parse_ingredients(c.ingredients, c.id, []), c.ingredient_percentages))
        issue('ingredients', label + ' · ' + problem);
    }
    const extras = c.extra_nutrition ?? [];
    if (extras.length > 50 || extras.some((row) => !extra_nutrient_valid(row))
      || new Set(extras.map(({ name }) => nutrient_name_key(name))).size !== extras.length) {
      e.push({ message: `${label}의 추가 영양성분 이름·수치·단위·기준·출처를 확인 필요. 같은 성분은 한 번만 입력할 수 있음.`, tab: 'nutrition' });
    }
    if (!(decimal_value(c.amount) > 0)) issue('amount', `${label}의 양은 0보다 큰 숫자 소수점은 점(.) 사용`);
    const quantity = decimal_value(c.quantity);
    if (c.quantity.trim() !== '' && !(Number.isSafeInteger(quantity) && quantity > 0)) issue('quantity', `${label}의 개수는 1 이상의 정수`);
    if (c.unit === 'mL' && c.unit_weight_g.trim() !== '' && !(decimal_value(c.unit_weight_g) > 0)) issue('unit_weight_g', `${label}의 한 포 실중량은 0보다 큰 숫자`);
    const bad_nut = NUTRIENT_KEYS.filter((k) => c.nutrition[k].trim() !== '' && !(decimal_value(c.nutrition[k]) >= 0));
    for (const msg of Object.values(nutrition_value_issues(c))) e.push({ message: `${label}: ${msg}`, tab: 'nutrition' });
    if (bad_nut.length) e.push({ message: `${label}의 영양성분은 0 이상의 숫자만 가능 (${bad_nut.join(', ')}).`, tab: 'nutrition' });
  });
  for (const [key, label] of Object.entries(PRODUCT_NUMBER_LABELS)) {
    const value = f.p[key as keyof ProductForm['p']];
    if (value.trim() && !(decimal_value(value) > 0)) e.push({ message: `${label}을(를) 0보다 큰 숫자로 입력 소수점은 점(.) 사용`, tab: 'basic', field: key });
  }
  f.packaging.forEach((row, i) => {
    if (!row.part.trim() && (row.material.trim() || row.separable)) {
      e.push({ tab: 'label', message: `포장 재질 ${i + 1}행: 포장 부위 입력 필요. 안 쓰는 행은 재질과 분리 여부 비우기` });
    }
  });
  const bad_label = NUTRIENT_KEYS.filter((k) => f.label_nut.values[k].trim() !== '' && !(decimal_value(f.label_nut.values[k]) >= 0));
  if (bad_label.length) e.push({ message: `완제품 표시 영양정보는 0 이상의 숫자만 가능 (${bad_label.map((k) => LABEL_NUT_NAMES[k][0]).join(', ')}).`, tab: 'nutrition' });
  if (NUTRIENT_KEYS.some((k) => f.label_nut.values[k].trim() !== '') && !f.label_nut.basis.trim()) e.push({ message: '완제품 표시 영양정보의 기준 입력 (예: 1컵(110g)당)', tab: 'nutrition' });
  for (const [key, issue] of Object.entries(export_issues(f.exp))) {
    const label = EXPORT_FIELDS.find((field) => field.key === key)?.label ?? '수출 · 물류';
    e.push({ message: `${label}: ${issue}`, tab: 'export' });
  }
  return e;
}

export function validate(f: ProductForm): string[] {
  return form_issues(f).map(({ message }) => message);
}

/** 단위(g · mL)를 바꾼 구성품에 기존 영양값이 있으면, 영양값을 다시 확인했다는 표시로 '영양성분 자료'(출처)를 새로 적게 한다.
 *  화면 · 자료 업로드 어느 쪽으로 단위가 바뀌어도 서버에서 한 번 더 막는다 (리뷰 12/2) */
export function unit_move_errors(f: ProductForm, before: ProductDetail | null): string[] {
  if (!before) return [];
  const e: string[] = [];
  for (const c of f.comps) {
    const old = before.components.find((x) => x.component.id === c.id);
    if (!old || old.unit === c.unit) continue;
    if (!Object.values(c.nutrition).some((x) => x.trim() !== '')) continue;
    const src = c.nutrition_source.trim();
    if (!src || src === (old.component.nutrition_source ?? '').trim()) e.push(`${c.name || '구성품'}: 단위가 ${old.unit}에서 ${c.unit}로 바뀌어 영양값(100${old.unit}당)을 100${c.unit}당 값으로 재확인 필요. 영양값 확인 후 영양성분 자료 새로 입력`);
    else if (!nutrition_basis_units(src).size) e.push(`${c.name || '구성품'}: 새 자료의 영양 기준(100${c.unit}당)을 영양성분 자료에 함께 입력`);
  }
  return e;
}

/** 저장 직전 최종 상태 검사 (어느 화면·어느 경로로 왔든 같이 막는다, 12/2 리뷰)
 *  ① 영양 자료 출처에 '100mL당/100g당'이 적혀 있으면 구성품 단위와 같아야 한다
 *  ② 단위가 바뀐 구성품은 예전 기준의 영양값이 그대로 남아 있으면 안 된다 */
function same_stored_nutrition(c: CompForm, old: ProductDetail['components'][number]) {
  return !c.nutrition_replaced && c.unit === old.unit && txt(c.nutrition_source) === txt(old.component.nutrition_source ?? '')
    && NUTRIENT_KEYS.every((k) => num(c.nutrition[k]) === (old.nutrition?.[k] ?? null));
}

export function nutrition_final_errors(f: ProductForm, before: ProductDetail | null): string[] {
  const e: string[] = [];
  for (const c of f.comps) {
    const nm = c.name || '구성품';
    const old = before?.components.find((x) => x.component.id === c.id);
    if (old && same_stored_nutrition(c, old)) continue;
    const has = Object.values(c.nutrition).some((x) => x.trim() !== '');
    const bases = nutrition_basis_units(c.nutrition_source);
    if (has && bases.size > 1) e.push(`${nm}: 영양 기준이 두 가지. 적용할 자료의 기준을 하나로 확인`);
    const source_unit = bases.size === 1 ? [...bases][0] : null;
    if (has && source_unit && source_unit !== c.unit) e.push(`${nm}: 영양 자료(${c.nutrition_source.trim()})는 100${source_unit}당인데 구성품 단위는 ${c.unit}임. 단위에 맞는 영양값 재입력 또는 자료 출처 수정 필요.`);
    if (has && !source_unit && old && old.component.nutrition_basis !== (c.unit === 'mL' ? '100mL' : '100g')) {
      e.push(`${nm}: 기존 영양 기준이 구성품 단위와 다름. ${c.unit === 'mL' ? '100mL' : '100g'}당 값 확인 후 자료에 기준 입력`);
    }
    if (has && old && old.unit === c.unit && old.component.nutrition_basis !== (c.unit === 'mL' ? '100mL' : '100g') && !c.nutrition_replaced) {
      e.push(`${nm}: 이전 기준 수치가 섞이지 않게 영양성분 탭에서 새 기준으로 재입력`);
    }
    if (old && old.unit !== c.unit && old.nutrition && (source_unit !== c.unit || c.nutrition_source.trim() === (old.component.nutrition_source ?? '').trim())) {
      const stale = NUTRIENT_KEYS.filter((k) => c.nutrition[k].trim() !== '' && old.nutrition![k] != null && Number(c.nutrition[k].replace(/,/g, '')) === Number(old.nutrition![k]));
      if (stale.length) e.push(`${nm}: 단위가 ${old.unit}에서 ${c.unit}로 바뀌었는데 예전 기준(100${old.unit}당) 영양값 잔존(${stale.map((k) => k.replace(/_(mg|g)$/, '')).join(', ')}). 새 기준 값으로 변경하거나 비움`);
    }
  }
  return e;
}

/** prevBase: 저장 전 상태 비교용. 다른 제품에서 불러온 구성품까지 합친 것 (없으면 before) */
export function to_rows(f: ProductForm, before: ProductDetail | null, today = new Date(), prev_base?: ProductDetail | null): SaveRows {
  const base = prev_base ?? before;
  // 수출할 제품 체크는 목록 · 상세에서 따로 바꾼다 (등록 · 수정 화면은 원래 값 유지)
  const p: Record<string, unknown> = { id: f.id, code: f.code, status: before?.product.status ?? 'draft', export_selected: before?.product.export_selected ?? false };
  for (const k of PRODUCT_TEXT_KEYS) p[k] = Object.hasOwn(PRODUCT_NUMBER_LABELS, k) ? num(f.p[k]) : txt(f.p[k]);
  p.halal = f.p.halal || '미확인';
  const label_values = Object.fromEntries(NUTRIENT_KEYS.filter((k) => f.label_nut.values[k].trim() !== '').map((k) => [k, num(f.label_nut.values[k])]));
  p.label_nutrition = Object.keys(label_values).length ? ({ basis: txt(f.label_nut.basis), values: label_values } satisfies LabelNutrition) : null;

  const components: Component[] = f.comps.map((c) => {
    const old = base?.components.find((x) => x.component.id === c.id);
    return {
      id: c.id, name: c.name.trim(), manufacturer_name: txt(c.manufacturer_name),
      manufacturer_public: c.manufacturer_public === '' ? null : c.manufacturer_public === 'yes',
      report_no: txt(c.report_no), food_type_kr: txt(c.food_type_kr), animal_ingredient: c.animal_ingredient,
      animal_ingredient_detail: txt(c.animal_ingredient_detail), steamed: c.steamed || '미확인', cross_contact: txt(c.cross_contact),
      nutrition_basis: old && same_stored_nutrition(c, old) ? old.component.nutrition_basis : c.unit === 'mL' ? '100mL' : '100g',
      unit_weight_g: c.unit === 'mL' ? num(c.unit_weight_g) : null,
      nutrition_source: txt(c.nutrition_source),
      extra_nutrition: c.extra_nutrition ?? [],
    };
  });
  const links = f.comps.map((c, i) => ({ product_id: f.id, component_id: c.id, amount: Number(c.amount.replace(/,/g, '')), unit: c.unit, quantity: Number(c.quantity.replace(/,/g, '')) || 1, sort_order: i + 1 }));
  // 12/9 PR #46 3차 리뷰: 원재료 칸을 건드리지 않았으면(글이 저장본과 같으면) 다시 읽지 않고 기존 행을 그대로 저장한다
  const allergen_rows: SaveRows['statuses'] = [];
  const ingredients = f.comps.flatMap((c) => {
    const prev = base?.ingredients.filter((i) => i.component_id === c.id) ?? [];
    const parsed = prev.length && c.ingredients.trim() === ingredients_text(prev).trim() ? prev : parse_ingredients(c.ingredients, c.id, prev);
    const list = with_percentages(parsed, c.ingredient_percentages ?? stored_percentages(prev));
    // 12/9 라벨 요청: 원재료 줄마다 알레르기 + 확인 상태. 원재료 행은 저장마다 지웠다 다시 넣어(상태 줄도 같이 지워짐) 줄마다 상태를 다시 보낸다.
    // 입력칸이 없는 줄(자료에서 새로 읽은 줄 등)은 같은 자리 · 같은 이름의 저장된 원재료 값을 이어받는다
    const stored = base ? allergen_checks_of(prev, base.statuses) : {};
    // 10차: 입력 화면(AllergenChecks)과 똑같이 계산한다 — 입력칸 글을 새로 읽은 줄 + 같은 입력(입력칸 값, 없으면 저장된 값).
    // 저장할 줄(list: 저장된 줄 ID를 이어받음)과는 줄 순서로만 잇는다. 그래서 화면에 보인 상태가 그대로 저장된다
    const checks = c.allergen_checks ?? stored;
    const in_order = (all: Ingredient[]) => all.filter((i) => !i.parent_id).sort((x, y) => x.seq - y.seq).flatMap((t) => [t, ...all.filter((k) => k.parent_id === t.id).sort((x, y) => x.seq - y.seq)]);
    const shown = parse_ingredients(c.ingredients, c.id, []);
    const rows = in_order(list);
    const same_shape = shown.length === list.length && rows.length === list.length && rows.every((i, n) => ingredient_line(i) === ingredient_line(shown[n]));
    const found = allergen_entries(same_shape ? shown : list, checks);
    const entry_of = new Map(same_shape ? rows.map((i, n) => [i.id, found.get(shown[n].id)!.entry] as const) : list.map((i) => [i.id, found.get(i.id)!.entry] as const));
    return list.map((i) => {
      const e = entry_of.get(i.id);
      const status = allergen_status(e, allergen_line(i));
      if (status !== 'missing') allergen_rows.push({ entity_type: 'ingredient', entity_id: i.id, field_key: ALLERGEN_FIELD, status, wait_reason: null, wait_who: null,
        requested_at: null, note: status === 'needs_check' ? '원재료가 바뀌어 알레르기 다시 확인 필요' : null, source_doc_id: null, updated_by: null });
      return { ...i, allergens: e ? split_allergens(e.allergens) : [] };
    });
  });
  const nutrition = f.comps.map((c) => ({ component_id: c.id, ...(Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, num(c.nutrition[k])])) as unknown as Nutrition) }));
  const packaging: PackagingPart[] = f.packaging.filter((x) => x.part.trim()).map((x, i) => ({
    id: crypto.randomUUID(), part: x.part.trim(), material: txt(x.material), separable: x.separable || null, sort_order: i + 1,
  }));

  const label_texts: LabelText[] = f.labels.filter((x) => x.text.trim()).map((x, i) => ({
    id: crypto.randomUUID(), language: x.language.trim() || '영어', pack_level: x.pack_level, item_key: x.item_key,
    text: x.text.trim(), source: txt(x.source), sort_order: i + 1,
  }));

  const exp_has = EXPORT_TEXT_KEYS.some((k) => f.exp[k].trim() !== '') || !!before?.exportInfo;
  const export_info = exp_has
    ? { ...(before?.exportInfo ?? {}), product_id: f.id, ...Object.fromEntries(EXPORT_TEXT_KEYS.map((k) => [k, EXPORT_NUM.has(k) ? num(f.exp[k]) : txt(f.exp[k])])),
        hsk10: txt(hs_digits(f.exp.hsk10)), hs6: normalize_hs6(f.exp.hs6) ?? (hs_digits(f.exp.hsk10).length === 10 ? hs_digits(f.exp.hsk10).slice(0, 6) : null) }
    : null;

  return { product: p as SaveRows['product'], components, links, ingredients, nutrition, packaging, labelTexts: label_texts, exportInfo: export_info, statuses: [...next_statuses(f, base, today), ...allergen_rows] };
}

/** 저장할 때 칸 상태를 정한다. 바뀌지 않은 칸은 원래 상태를 그대로 둔다. */
export function next_statuses(f: ProductForm, before: ProductDetail | null, today = new Date()): SaveRows['statuses'] {
  const prev = new Map(before ? tracked_fields(to_form(before)).map((t) => [status_key(t.entity, t.id, t.def.key), t.value]) : []);
  const day = today.toISOString().slice(0, 10);
  const out: SaveRows['statuses'] = [];
  for (const t of tracked_fields(f)) {
    const key = status_key(t.entity, t.id, t.def.key);
    const row = before?.statuses.find((r) => r.entity_type === t.entity && r.entity_id === t.id && r.field_key === t.def.key);
    const answer = f.answers[key] ?? '';
    const base = { entity_type: t.entity, entity_id: t.id, field_key: t.def.key, wait_reason: null, wait_who: null, requested_at: null,
      note: row?.note ?? null, source_doc_id: row?.source_doc_id ?? null, updated_by: null } as SaveRows['statuses'][number];
    let status: FieldStatusValue | null = null;

    if (t.value !== '') {
      const changed = t.value !== (prev.get(key) ?? '');
      const ai = f.aiNotes?.[key];
      const refreshed_price_evidence = t.def.key === 'unit_price' && row?.status === 'needs_check'
        && ai?.includes('"자료 원문 단가: ');
      if (ai && (changed || refreshed_price_evidence)) { status = 'needs_check'; base.note = ai; }
      else if (changed || answer === 'confirm') { status = 'confirmed'; base.note = null; }
    } else if (answer === 'not_applicable') {
      status = 'not_applicable';
    } else if (answer === 'asking_supplier' || answer === 'undecided' || answer === 'unknown') {
      status = 'missing';
      base.wait_reason = answer;
      base.wait_who = row?.wait_reason === answer ? row.wait_who : answer === 'asking_supplier' ? `${t.scope} 제조사` : answer === 'undecided' ? '혜윰' : null;
      base.requested_at = row?.wait_reason === answer ? (row.requested_at ?? row.updated_at?.slice(0, 10) ?? day) : day;   // 12/9: 모름도 고른 날을 남겨 7일 뒤 다시 지금 할 일로
    } else if (f.import_exclusions?.[key] && !row?.wait_reason) {
      status = 'missing';
      base.note = `자료에 있었으나 제외 · ${f.import_exclusions[key].slice(0, 200)}`;
    } else if (row && (row.status !== 'missing' || row.wait_reason)) {
      status = 'missing';                      // 값을 지웠거나 답변을 풀었으면 다시 비어 있음
    } else if ((prev.get(key) ?? '') !== '') {
      status = 'missing';
    }
    if (status) out.push({ ...base, status });
  }
  return out;
}

/** 복사해서 새로 등록 (12/8 채채: 또떡 GF처럼 성분 · HS는 같고 1인분 · 2인분만 다른 제품).
 *  제품마다 다른 칸(제품명 · 영문명 · 바코드 · 품목보고번호 · 내용량 · 표시 영양정보 · 포장 크기 · 라벨 면적 · CTN · 팔레트 · 단가)은 비운다.
 *  나머지 제품 칸은 복사하되 저장하면 '확인 필요'로 남긴다(새 제품 값인지 사람이 확인). 구성품은 같은 구성품을 함께 쓰고(불러오기와 같음) 양 · 개수는 복사한다 */
export const COPY_CLEARED_PRODUCT = ['name_ko', 'name_en', 'gtin', 'report_no', 'net_content_value', 'servings_per_pack',
  'pack_w_mm', 'pack_d_mm', 'pack_h_mm', 'label_w_mm', 'label_h_mm', 'outer_label_w_mm', 'outer_label_h_mm'] as const;
export const COPY_CLEARED_EXPORT = ['unit_price', 'currency', 'units_per_ctn', 'ctn_net_kg', 'ctn_gross_kg', 'ctn_l_cm', 'ctn_w_cm', 'ctn_h_cm',
  'unit_gross_g', 'pallet_l_cm', 'pallet_w_cm', 'pallet_layers', 'pallet_ctn_count', 'pallet_h_cm', 'pallet_kg'] as const;
export function copy_form(d: ProductDetail, new_id: string = crypto.randomUUID()): ProductForm {
  const from = to_form(d);
  const old_id = from.id;
  const f: ProductForm = {
    ...from, id: new_id, isNew: true, code: '',
    p: { ...from.p }, exp: { ...from.exp },
    label_nut: label_nut_form(null),
    comps: from.comps.map((c) => ({ ...c, library_revision: d.components.find((x) => x.component.id === c.id)?.component.updated_at })),
    packaging: from.packaging.map((x) => ({ ...x })),
    labels: from.labels.map((x) => ({ ...x })),
    answers: Object.fromEntries(Object.entries(from.answers).map(([k, v]) => [k.startsWith(`product:${old_id}:`) ? `product:${new_id}:${k.slice(`product:${old_id}:`.length)}` : k, v])),
    aiNotes: {}, import_exclusions: {},
  };
  for (const k of COPY_CLEARED_PRODUCT) f.p[k] = '';
  for (const k of COPY_CLEARED_EXPORT) f.exp[k] = '';
  const note = `${d.product.name_ko}에서 복사 · 이 제품 값인지 확인 필요`;
  for (const t of tracked_fields(f)) if (t.entity === 'product' && t.value !== '') f.aiNotes![status_key('product', new_id, t.def.key)] = note;
  // 비운 칸에 남은 답변(해당 없음 · 확인 중)은 새 제품에 맞지 않을 수 있어 뺀다
  for (const k of Object.keys(f.answers)) {
    const field = k.split(':').at(-1) ?? '';
    if (k.startsWith(`product:${new_id}:`) && ([...COPY_CLEARED_PRODUCT, ...COPY_CLEARED_EXPORT, 'pack_size', 'label_size', 'outer_label_size', 'ctn_size', 'label_nutrition'] as string[]).includes(field)) delete f.answers[k];
  }
  return f;
}

/** 불러오기용: 다른 제품에 이미 등록된 구성품 → 입력칸 (양 · 봉 수는 새로 적음) */
export function comp_from_library(l: { component: Component; nutrition: Nutrition | null; ingredients: Ingredient[]; statuses?: FieldStatus[] }): CompForm {
  const c = l.component;
  return {
    id: c.id, isNew: false, name: c.name, amount: '', unit: c.nutrition_basis === '100mL' ? 'mL' : 'g', quantity: '1', library_revision: c.updated_at, extra_nutrition: ko_extra(c.extra_nutrition),
    manufacturer_name: s(c.manufacturer_name), manufacturer_public: c.manufacturer_public == null ? '' : c.manufacturer_public ? 'yes' : 'no',
    report_no: s(c.report_no), food_type_kr: s(c.food_type_kr), animal_ingredient: c.animal_ingredient,
    animal_ingredient_detail: s(c.animal_ingredient_detail), steamed: c.steamed ?? '미확인', cross_contact: s(c.cross_contact),
    unit_weight_g: s(c.unit_weight_g), nutrition_source: s(c.nutrition_source), stored_nutrition_basis: c.nutrition_basis,
    ingredients: ingredients_text(l.ingredients),
    ingredient_percentages: stored_percentages(l.ingredients),
    allergen_checks: allergen_checks_of(l.ingredients, l.statuses ?? []),
    nutrition: l.nutrition ? (Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, s(l.nutrition![k])])) as CompForm['nutrition']) : empty_nut(),
  };
}

/** 예전 버전 화면이 이 브라우저에 남긴 임시 저장본(이어서 쓰기)을 지금 양식으로 맞춘다 (12/8 통합 검토 3번).
 *  옛 양식에는 표시 영양정보(label_nut) · 식품유형 · 품목보고번호 칸이 없어 영양성분 탭 · 저장 검사에서 화면이 죽었다.
 *  사용자가 써 둔 내용은 그대로 두고, 초안에 없던 칸만 지금 서버에서 읽은 값(current)으로 채운다.
 *  기준본(baseline)에도 같은 값을 채우므로 그 칸은 '내가 안 바꾼 칸'이 되어 서버에 나중에 저장된 값이 유지된다. 모양이 아니면 null */
export function upgrade_draft_form(draft: unknown, current: ProductForm): ProductForm | null {
  const is_obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!is_obj(draft) || !is_obj(draft.p) || !Array.isArray(draft.comps)) return null;
  const d = draft as unknown as Partial<ProductForm> & { p: ProductForm['p']; comps: CompForm[] };
  const text = <T extends Record<string, string>>(now: T, old: unknown): T => ({
    ...now, ...(is_obj(old) ? Object.fromEntries(Object.entries(old).filter(([, v]) => typeof v === 'string')) : {}),
  });
  const nut = d.label_nut as unknown;
  const label_ok = is_obj(nut) && typeof nut.basis === 'string' && is_obj(nut.values);
  const by_id = new Map(current.comps.map((c) => [c.id, c]));
  return {
    ...current,
    ...d,
    id: typeof d.id === 'string' ? d.id : current.id, code: typeof d.code === 'string' ? d.code : current.code, isNew: typeof d.isNew === 'boolean' ? d.isNew : current.isNew,
    p: text(current.p, d.p),
    exp: text(current.exp, d.exp),
    label_nut: label_ok ? { basis: (nut as LabelNutForm).basis, values: text(empty_label_nut().values, (nut as LabelNutForm).values) } : structuredClone(current.label_nut),
    comps: d.comps.filter(is_obj).map((c) => {
      const part = c as unknown as CompForm;
      const template = by_id.get(part.id) ?? new_comp();
      return { ...template, ...part, steamed: part.steamed || '미확인', nutrition: text(empty_nut(), part.nutrition),
        ingredients: typeof part.ingredients === 'string' ? part.ingredients : template.ingredients,
        // 필드가 없던 임시저장은 현재 저장값을 원료별 키 그대로 대조한다. 명시적으로 비운 값은 복원하지 않는다.
        ingredient_percentages: part.ingredient_percentages ?? template.ingredient_percentages };
    }),
    packaging: Array.isArray(d.packaging) ? d.packaging : current.packaging,
    labels: Array.isArray(d.labels) ? d.labels : current.labels,
    answers: is_obj(d.answers) ? d.answers as ProductForm['answers'] : {},
  };
}
