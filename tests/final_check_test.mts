import { to_form, nutrition_final_errors } from '@/features/products/form';
import * as S from '@/features/products/sample';
const pc = S.sample_links.filter((l) => l.product_id === S.sample_products[0].id).sort((a, b) => a.sort_order - b.sort_order);
const before = {
  product: S.sample_products[0], exportInfo: null, packaging: [], labelTexts: [],
  components: pc.map((l) => ({ component: S.sample_components.find((c) => c.id === l.component_id)!, nutrition: S.sample_nutrition[l.component_id] ?? null, amount: l.amount, unit: l.unit, quantity: l.quantity, sort_order: l.sort_order })),
  ingredients: S.sample_ingredients, statuses: [],
} as never;
const f = () => to_form(before);
let ok = true; const t = (n: string, c: boolean) => { console.log(c ? 'PASS' : 'FAIL', n); if (!c) ok = false; };
const sauce = (x: ReturnType<typeof f>) => x.comps.find((c) => c.name.includes('소스'))!;
{ const x = f(); t('변경 없음 → 통과', nutrition_final_errors(x, before).length === 0); }
{ const x = f(); const s = sauce(x); s.unit = 'g'; s.nutrition.kcal = '60'; s.nutrition_source = '영양성분 분석표 (100mL당)'; const e = nutrition_final_errors(x, before); t('g로 바꿨는데 출처 100mL당 → 막힘', e.some((m) => m.includes('100mL당'))); t('남은 나트륨 → 막힘', e.some((m) => m.includes('남아 있어요'))); }
{ const x = f(); const s = sauce(x); s.unit = 'g'; for (const k of Object.keys(s.nutrition)) (s.nutrition as Record<string, string>)[k] = ''; s.nutrition.kcal = '60'; s.nutrition_source = '영양성분 분석표 (100g당)'; t('g + 100g당 + 값 모두 새로 → 통과', nutrition_final_errors(x, before).length === 0); }
{ const x = f(); const s = sauce(x); s.nutrition_source = '표 (100g당)'; t('mL 구성품에 100g당 출처 → 막힘', nutrition_final_errors(x, before).length === 1); }
import { apply_all } from '@/features/products/apply_changes';
{ const x = f(); const s = sauce(x); const old = s.nutrition_source;
  apply_all(x, [{ key: `component:${s.id}:nutrition_source`, scope: '', label: '', current: old, value: '영양성분 분석표 (100mL당)', answer: '' }, { key: `component:${s.id}:nutrition.fat_g`, scope: '', label: '', current: '0.3', value: '0.5 g 미만', answer: '' }]);
  t('수치 못 넣은 표는 출처도 안 바뀜', sauce(x).nutrition_source === old);
  const y = f(); const s2 = sauce(y);
  apply_all(y, [{ key: `component:${s2.id}:nutrition_source`, scope: '', label: '', current: '', value: '새 표', answer: '' }, { key: `component:${s2.id}:nutrition.kcal`, scope: '', label: '', current: '', value: '70 kcal', answer: '' }]);
  t('수치가 들어가면 출처도 바뀜', sauce(y).nutrition_source === '새 표' && sauce(y).nutrition.kcal === '70'); }
process.exit(ok ? 0 : 1);
