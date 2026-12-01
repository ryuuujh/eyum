import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry, LabelPack, LabelDraft } from './label_generator';
import type { review_ingredients } from './ingredient_review';
import type { review_allergens } from './allergen_review';
import type { review_nutrition_label } from './nutrition_label';
import type { review_regulations } from './regulatory_review';

type Inputs = { ingredients: ReturnType<typeof review_ingredients>; allergens: ReturnType<typeof review_allergens>; nutrition: ReturnType<typeof review_nutrition_label>; regulations: ReturnType<typeof review_regulations> };
export function summarize_review(product: MappedProduct, country: LabelCountry, pack: LabelPack, input: Inputs) {
  const {ingredients, allergens, nutrition, regulations} = input;
  // 원자료 경고를 삭제하지 않고 주제별로 묶는다. 동일 문구만 중복 제거한다.
  const unique = (items: string[]) => [...new Set(items)];
  const groups = [
    {id:'ingredients',title:'원재료·첨가물',rows:['ingredients'],reasons:unique([...ingredients.reasons, `등록 원재료 ${ingredients.ingredient_count}개 · 첨가물 후보 ${ingredients.additive_count}건 · 최종 문구 보류`])},
    {id:'allergens',title:'알레르기·교차접촉',rows:['allergens','precaution'],reasons:unique([`직접 함유 등록 후보 ${allergens.direct_count}건 · 직접 함유 지정 후보 ${allergens.listed_count}건 · 교차접촉 후보 ${allergens.cross_count}건`, ...allergens.components.filter(c=>c.source_text).map(c=>`${c.name}: 교차접촉 등록 원문 ${c.source_text}`), ...allergens.components.filter(c=>c.cross_state==='pending_review').map(c=>`${c.name}: 교차접촉 확인 필요`),'정보 완전성 및 예외·농도·교차접촉 위험 확인 필요'])},
    {id:'nutrition',title:'영양표',rows:['nutrition'],reasons:unique(nutrition.reasons)},
    {id:'source',title:'제품 원자료',rows:['net_weight','count','unit_quantity','gross'],reasons:unique(product.review_reasons)},
    {id:'regulations',title:'국가별 표시 조건',rows:['product_name','origin','manufacturer','exporter','importer','operator','lot','production_date','expiry_date','storage','instructions'],reasons:regulations.checks.map(c=>`${c.topic}: ${c.reason} (${c.reference})`)},
  ];
  // 원자료와 개별 검사에서 동일한 경고가 반복되면 첫 주제에서만 보여준다.
  const seen = new Set<string>();
  for (const group of groups) group.reasons = group.reasons.filter(reason=>{if(seen.has(reason))return false;seen.add(reason);return true;});
  return {country,pack,source_signature:JSON.stringify(product.source),groups,legal_approval:false as const};
}
export type DraftReview = ReturnType<typeof summarize_review>;
export function attach_review(draft: LabelDraft, review: DraftReview): LabelDraft {
  if (draft.country!==review.country || draft.pack!==review.pack || draft.source_signature!==review.source_signature) return draft;
  return {...draft,rows:draft.rows.map(row=>{
    if(row.status==='edited')return row;
    const group=review.groups.find(g=>g.rows.includes(row.key));
    return group ? {...row,reason:`${row.reason} · ${group.title} 검토 사항 참조`} : row;
  })};
}
