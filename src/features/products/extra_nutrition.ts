import type { ProductComponent } from './types';

export type ExtraNutrient = {
  name: string;
  value: number | null;
  unit: 'g' | 'mg' | 'µg';
  basis: '100g' | '100mL';
  source: string;
};

// 12/13 채채: 영어로 받은 성분명도 제품 관리 안에서는 한국어로. 아는 이름만 바꾸고 모르는 이름은 그대로 둔다 (AI 안 씀)
const KO_NAMES: Record<string, string> = {
  calcium: '칼슘', iron: '철', potassium: '칼륨', magnesium: '마그네슘', zinc: '아연', phosphorus: '인', iodine: '요오드', selenium: '셀레늄',
  copper: '구리', manganese: '망간', chromium: '크롬', molybdenum: '몰리브덴',
  vitamina: '비타민 A', vitaminb1: '비타민 B1', vitaminb2: '비타민 B2', vitaminb6: '비타민 B6', vitaminb12: '비타민 B12', vitaminc: '비타민 C',
  vitamind: '비타민 D', vitamine: '비타민 E', vitamink: '비타민 K', thiamin: '비타민 B1', thiamine: '비타민 B1', riboflavin: '비타민 B2',
  niacin: '나이아신', folate: '엽산', folicacid: '엽산', biotin: '비오틴', pantothenicacid: '판토텐산',
  addedsugars: '첨가당', addedsugar: '첨가당', sugaralcohols: '당알코올', sugaralcohol: '당알코올',
  unsaturatedfat: '불포화지방', monounsaturatedfat: '단일불포화지방', polyunsaturatedfat: '다가불포화지방', caffeine: '카페인',
};
const plain = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const aliases: Record<string, string> = { ...Object.fromEntries(Object.entries(KO_NAMES).map(([en, ko]) => [en, plain(ko)])), 철분: '철' };

/** 화면 · 저장에 쓸 성분명: 아는 영어 이름이면 한국어, 아니면 적힌 그대로 */
export function nutrient_label(name: string) {
  const key = plain(name);
  return Object.hasOwn(KO_NAMES, key) ? KO_NAMES[key] : name;
}
const standard = /^(?:열량|칼로리|나트륨|탄수화물|당류|지방|포화지방|트랜스지방|콜레스테롤|단백질|식이섬유|energy|calories|sodium|carbohydrates?|sugars?|totalfat|fat|saturatedfat|transfat|cholesterol|protein|dietaryfiber|fiber)$/i;
const scales = { g: 1, mg: 0.001, 'µg': 0.000001 };

export function nutrient_name_key(name: string) {
  const key = plain(name);
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

export function extra_nutrient_valid(row: ExtraNutrient) {
  const name = row.name.trim();
  return name.length > 0 && name.length <= 60 && /^[\p{L}\p{N} ()+·.-]+$/u.test(name)
    && !standard.test(nutrient_name_key(name)) && row.value !== null && Number.isFinite(row.value) && row.value >= 0
    && Object.hasOwn(scales, row.unit) && ['100g', '100mL'].includes(row.basis) && row.source.trim().length > 0 && row.source.length <= 240;
}

export function set_extra_nutrient(rows: ExtraNutrient[], row: ExtraNutrient) {
  return [...rows.filter((previous) => nutrient_name_key(previous.name) !== nutrient_name_key(row.name)), row];
}

export function extra_nutrition_totals(components: ProductComponent[], servings: number | null, weight: number | null) {
  const nutrients = new Map<string, ExtraNutrient>();
  for (const pc of components) for (const row of pc.component.extra_nutrition ?? []) {
    if (extra_nutrient_valid(row) && !nutrients.has(nutrient_name_key(row.name))) nutrients.set(nutrient_name_key(row.name), row);
  }
  const rounded = (value: number) => Number(value.toPrecision(10));
  return [...nutrients].map(([key, row]) => {
    let total: number | null = 0;
    const no_value: string[] = [], no_weight: string[] = [];   // 합산 보류 이유: 값이 없는 구성품, 중량을 못 구하는 구성품
    for (const pc of components) {
      const data = pc.component.extra_nutrition?.find((item) => nutrient_name_key(item.name) === key);
      if (!data || !extra_nutrient_valid(data) || data.value == null) { total = null; no_value.push(pc.component.name); continue; }
      const amount = data.basis === `100${pc.unit}` ? pc.amount
        : pc.unit === 'mL' && data.basis === '100g' ? pc.component.unit_weight_g : null;
      if (amount == null || amount <= 0) { total = null; no_weight.push(pc.component.name); continue; }
      if (total != null) total += data.value * (scales[data.unit] / scales[row.unit]) * amount * pc.quantity / 100;
    }
    const held = total != null ? null
      : [no_value.length ? `${no_value.join(', ')} 값 없음` : '', no_weight.length ? `${no_weight.join(', ')} 중량 없음` : ''].filter(Boolean).join(', ');
    return { name: nutrient_label(row.name), unit: row.unit, total: total == null ? null : rounded(total), held,
      per_serving: total != null && servings ? rounded(total / servings) : null,
      per_100g: total != null && weight ? rounded(total * 100 / weight) : null };
  });
}
