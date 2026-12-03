import { to_form, to_rows, nutrition_final_errors } from '@/features/products/form';
import * as S from '@/features/products/sample';
import { calc_nutrition } from '@/features/products/nutrition';
import { validate_import_selection } from '@/features/products/import_validation';
import type { Change } from '@/features/products/change';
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
{
  const legacy = structuredClone(before) as NonNullable<Parameters<typeof to_rows>[1]>;
  const part = legacy.components.find((item) => item.component.name.includes('소스'))!;
  part.component.nutrition_basis = '100g';
  part.component.nutrition_source = '이전 분석표 (100g당)';
  part.component.unit_weight_g = null;
  part.amount = 45;
  part.quantity = 1;
  part.nutrition!.kcal = 57;
  part.nutrition!.sodium_mg = 690;
  const x = to_form(legacy);
  const make = (field: string, value: string, material_group = 0): Change => ({
    key: `component:${part.component.id}:${field}`, scope: '', label: '', current: '', value, answer: '', material_group,
  });
  const milk = [make('nutrition.kcal', '60 kcal'), make('nutrition_source', '새 성적서 (100mL당)')];
  const model_rows = [make('nutrition.kcal', '57 kcal'), make('nutrition_source', '영양성분 분석 결과')];
  for (const bases of [['g'], ['g', 'mL']] as const) {
    const rows = model_rows.map((row) => ({ ...row, material_nutrition_bases: [...bases] }));
    t('추출값에 기준이 없어도 원문의 불일치·혼합 기준으로 제외', validate_import_selection(x, [rows]).accepted[0].length === 0);
  }
  const empty = to_form(null);
  const unknown = model_rows.map((row) => ({ ...row, key: row.key.replace(part.component.id, 'new~시험용 소스') }));
  apply_all(empty, unknown);
  t('영양표만으로 양 없는 구성품이 만들어지지 않음', empty.comps.every((row) => !row.name));
  const blocked = validate_import_selection(x, [[...milk, make('nutrition.sodium_mg', '690 mg (100g당)')]]);
  t('혼합 기준 자료는 폼 반영 전 제외', blocked.accepted[0].length === 0);
  const unmatched = validate_import_selection(x, [[milk[0]], [make('nutrition_source', '다른 성적서 (100mL당)', 1)]]);
  t('다른 파일의 수치와 출처를 짝짓지 않음', unmatched.accepted.flat().length === 0);
  const base = to_form(legacy);
  const apply = (draft: ReturnType<typeof f>, changes: Change[]) => {
    apply_all(draft, changes);
    const r = to_rows(draft, legacy);
    return { ...r.links.find((l) => l.component_id === part.component.id)!,
      component: r.components.find((c) => c.id === part.component.id)!,
      nutrition: r.nutrition.find((n) => n.component_id === part.component.id)! };
  };
  const saved = apply(base, milk);
  const result = calc_nutrition([saved], 1);
  t('45mL × 60kcal/100mL → 27kcal', result.total.kcal === 27);
  t('기존 나트륨은 보류, 실중량이 없어 100g당 환산도 보류', result.total.sodium_mg === null && result.per100g === null);
  t('새 출처와 기준이 함께 저장', saved.component.nutrition_basis === '100mL' && saved.component.nutrition_source === '새 성적서 (100mL당)');
  t('새 기준 적용 후 최종 검사 통과', nutrition_final_errors(base, legacy).length === 0);
  const invalid_report = [
    make('nutrition_source', '잘못된 성적서 (100mL당)'),
    make('nutrition.carb_g', '62 g'), make('nutrition.sugar_g', '70 g'),
    make('nutrition.fat_g', '2 g'), make('nutrition.sat_fat_g', '3.5 g'),
  ];
  const invalid = validate_import_selection(base, [invalid_report]);
  t('당류·포화지방이 역전된 성적서는 미리보기에서 제외', invalid.accepted[0].length === 0
    && [...invalid.blocked.values()].some((reason) => reason.includes('당류') && reason.includes('포화지방')));
  const amount = make('amount', '30 mL × 1', 1);
  const other = [make('nutrition.kcal', '240 kcal', 2), make('nutrition_source', '다른 기준 (100g당)', 2)];
  for (const changes of [[...milk, amount, ...other], [...other, amount, ...milk]]) {
    const p = apply(to_form(legacy), changes);
    t('자료 순서와 관계없이 선택한 30mL와 일치하는 표만 반영', calc_nutrition([p], 1).total.kcal === 18);
  }
}
process.exit(ok ? 0 : 1);
