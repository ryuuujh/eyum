import type { ProductResponse, SharedField, Ingredient, Component } from './product_validator';
// 상태가 확인됨이고 원값이 존재할 때만 확정 원자료 후보로 사용한다.
export function confirmed_value(field: SharedField | undefined): unknown {
  return field?.status === 'confirmed' && field.usable ? field.raw ?? null : null;
}
export function map_product(product: ProductResponse) {
  // 복제본만 가공한다. 원자료의 배열 순서와 중첩 구조는 변경하지 않는다.
  const source = structuredClone(product);
  const fields = new Map(source.fields.map(f => [f.key, f]));
  const get = (key: string) => fields.get(key);
  const component_field = (c: Component, field: string) => get(`component.${c.id ?? c.name}.${field}`);
  const candidates = new Set<string>();
  function collect(i: Ingredient) { for (const a of i.allergens) candidates.add(a); for (const child of i.children) collect(child); }
  const components = source.components.map(c => {
    for (const i of c.ingredients) collect(i);
    const ingredient_field = component_field(c,'ingredients');
    const cross_contact = component_field(c,'cross_contact');
    const nutrition_field = component_field(c,'nutrition_source');
    const basis_matches = c.nutrition !== null && ((['g','kg'].includes(c.unit)&&c.nutrition.basis==='100g')||(['mL','L'].includes(c.unit)&&c.nutrition.basis==='100mL'));
    return { ...c, total_amount:c.amount*c.quantity, ingredient_field, cross_contact, nutrition_field, basis_matches, ingredients_confirmed: confirmed_value(ingredient_field)!==null, nutrition_source_confirmed: confirmed_value(nutrition_field)!==null && Boolean(c.nutrition?.source) };
  });
  const review_reasons: string[] = [];
  if (!components.length) review_reasons.push('등록 구성품 없음');
  for (const c of components) {
    if (!c.ingredients_confirmed || !c.ingredients.length) review_reasons.push(`${c.name}: 원재료 확인 필요`);
    if (!c.nutrition_source_confirmed || !c.basis_matches) review_reasons.push(`${c.name}: 영양자료 또는 기준 단위 확인 필요`);
    if (confirmed_value(c.cross_contact)===null && c.cross_contact?.status!=='not_applicable') review_reasons.push(`${c.name}: 교차접촉 확인 필요`);
  }
  const nutrition_held = (source.nutrition.heldReasons as string[]).slice();
  if (!components.length || components.some(c=>!c.nutrition_source_confirmed||!c.basis_matches)) nutrition_held.push('구성품 영양자료 확인 또는 단위 검증 필요');
  if (source.nutrition.per100g===null||source.nutrition.totalWeightG===null) nutrition_held.push('100g당 환산 보류');
  const net_field = get('product.net_content_value');
  const net = confirmed_value(net_field);
  if (net===null) review_reasons.push('총 내용량 확인 필요');
  return {source,components,fields:source.fields, product_name:{ko:source.name_ko,en:confirmed_value(get('product.name_en'))}, net_content:{registered:source.packs.unit.net_content,unit:source.packs.unit.net_unit,confirmed:net},
    manufacturing_country:confirmed_value(get('product.finished_country')), legal_origin:null, date_type:confirmed_value(get('product.date_type')), date_period:confirmed_value(get('product.date_period')),
    allergen_candidates:[...candidates], allergen_completeness:'pending_review' as const, nutrition:{reference:source.nutrition,held_reasons:[...new Set(nutrition_held)], display_ready:false as const},
    packs:source.packs, label_texts:source.label_texts, review_reasons, missing_fields:source.fields.filter(f=>!f.usable),
  };
}
