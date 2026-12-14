import type { CompForm, ProductForm, SaveRows } from './form';

export function keep_changed_components(rows: SaveRows, form: ProductForm, latest: ProductForm | null): SaveRows {
  const previous = new Map(latest?.comps.map((component) => [component.id, component]));
  // 양과 개수는 연결 행에 들어가며, 공유 구성품의 원재료·영양·사양을 바꾸지 않는다.
  const per_product = new Set<keyof CompForm>(['amount', 'quantity', 'isNew', 'library_revision']);
  const changed = new Set(form.comps.filter((component) => {
    const prior = previous.get(component.id);
    if (!prior) return true;
    return (Object.keys(component) as (keyof CompForm)[]).some((key) =>
      !per_product.has(key) && JSON.stringify(component[key]) !== JSON.stringify(prior[key]));
  }).map(({ id }) => id));
  return {
    ...rows,
    components: rows.components.filter(({ id }) => changed.has(id)),
    ingredients: rows.ingredients.filter(({ component_id }) => changed.has(component_id)),
    nutrition: rows.nutrition.filter(({ component_id }) => changed.has(component_id)),
  };
}
