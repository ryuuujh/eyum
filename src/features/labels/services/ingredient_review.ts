import type { Ingredient } from '../adapters/product_validator';
import type { map_product } from '../adapters/product_mapper';

// 등록 순서와 계층만 보존한다. 실제 투입 순서 및 현지 표시 적법성은 별도 검토한다.
export function review_ingredients(product: ReturnType<typeof map_product>) {
  const reasons = new Set<string>(['등록 순서와 실제 제조 투입 순서 일치 여부 확인 필요']);
  let ingredient_count = 0;
  let additive_count = 0;
  function visit(items: Ingredient[], parent: string, confirmed: boolean) {
    return items.map((item, index): ReviewNode => {
      ingredient_count++;
      const path = `${parent}.${index + 1}`;
      const flagged = item.is_additive || Boolean(item.ins_no?.trim() || item.additive_function?.trim());
      const warnings: string[] = [];
      if (!confirmed) warnings.push('원재료 등록값 확인 필요');
      if (!item.name_en?.trim()) warnings.push('등록 영문 명칭 없음');
      if (item.labeled_pct !== null) warnings.push('등록 함량 기준 및 현지 표시 조건 검토 · 자동 병기 보류');
      if (flagged) {
        additive_count++;
        if (!item.is_additive) warnings.push('첨가물 등록 상태 불일치');
        if (!item.ins_no?.trim()) warnings.push('등록 INS 번호 미확인');
        if (!item.additive_function?.trim()) warnings.push('첨가물 기능 미확인');
        warnings.push('현지 허용 여부·식품 유형·사용량·기능 및 표시 예외 검토 필요');
      }
      for (const warning of warnings) reasons.add(`${path} ${item.name}: ${warning}`);
      return { path, name: item.name, name_en: item.name_en, confirmed, percentage: item.labeled_pct, percentage_basis: item.pct_basis,
        additive: flagged ? { registered_flag: item.is_additive, ins: item.ins_no, function: item.additive_function, e_number: null, legal_status: 'pending_review' } : null,
        warnings, children: visit(item.children, path, confirmed) };
    });
  }
  const components = product.components.map((component, index) => {
    if (!component.ingredients_confirmed || !component.ingredients.length) reasons.add(`${component.name}: 원재료 확인 필요`);
    return { path: String(index + 1), name: component.name, confirmed: component.ingredients_confirmed, items: visit(component.ingredients, String(index + 1), component.ingredients_confirmed) };
  });
  if (!components.length) reasons.add('등록 구성품 없음');
  return { components, ingredient_count, additive_count, reasons: [...reasons], display_ready: false as const };
}
export type ReviewNode = { path: string; name: string; name_en: string | null; confirmed: boolean; percentage: number | null; percentage_basis: string | null; additive: { registered_flag: boolean; ins: string | null; function: string | null; e_number: null; legal_status: 'pending_review' } | null; warnings: string[]; children: ReviewNode[] };
