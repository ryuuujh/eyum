import type { ProductComponent } from './types';

export type ExtraNutrient = {
  name: string;
  value: number | null;
  unit: 'g' | 'mg' | 'µg';
  basis: '100g' | '100mL';
  source: string;
};

const aliases: Record<string, string> = { calcium: '칼슘', vitaminc: '비타민c', iron: '철', 철분: '철', potassium: '칼륨', magnesium: '마그네슘', zinc: '아연' };
const standard = /^(?:열량|칼로리|나트륨|탄수화물|당류|지방|포화지방|트랜스지방|콜레스테롤|단백질|식이섬유|energy|calories|sodium|carbohydrates?|sugars?|totalfat|fat|saturatedfat|transfat|cholesterol|protein|dietaryfiber|fiber)$/i;
const scales = { g: 1, mg: 0.001, 'µg': 0.000001 };

export function nutrient_name_key(name: string) {
  const key = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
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
    return { name: row.name, unit: row.unit, total: total == null ? null : rounded(total), held,
      per_serving: total != null && servings ? rounded(total / servings) : null,
      per_100g: total != null && weight ? rounded(total * 100 / weight) : null };
  });
}
