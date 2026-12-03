import { to_form, to_rows, nutrition_final_errors } from '@/features/products/form';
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
{
  const legacy = structuredClone(before) as Parameters<typeof to_rows>[1];
  const part = legacy!.components.find((item) => item.component.name.includes('소스'))!;
  part.component.nutrition_basis = '100g';
  part.component.nutrition_source = '이전 분석표 (100g당)';
  part.nutrition!.kcal = 57;
  const x = to_form(legacy);
  x.p.name_en = 'Updated name';
  t('45mL 구성품과 다른 제품 정보만 수정하면 저장 가능', nutrition_final_errors(x, legacy).length === 0);
  t('기존 100g당 기준 유지', to_rows(x, legacy).components.find((c) => c.id === part.component.id)?.nutrition_basis === '100g');
}
{
  const x = f();
  const s = sauce(x);
  const kcal = s.nutrition.kcal;
  apply_all(x, [
    { key: `component:${s.id}:nutrition_source`, scope: '', label: '', current: s.nutrition_source, value: '새 성적서 (100mL당)', answer: '' },
    { key: `component:${s.id}:nutrition.kcal`, scope: '', label: '', current: kcal, value: `${kcal} kcal`, answer: '' },
  ]);
  t('같은 수치도 적용된 새 성적서 출처는 저장', to_rows(x, before).components.find((c) => c.id === s.id)?.nutrition_source === '새 성적서 (100mL당)');
}
process.exit(ok ? 0 : 1);
