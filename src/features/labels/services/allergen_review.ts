import type { map_product } from '../adapters/product_mapper';
import type { Ingredient } from '../adapters/product_validator';

// 기존 V3-F2 분류를 검토 후보로만 이식한다. 예외·농도·법적 적용은 별도 판정한다.
const groups = [
  ['gluten','밀','호밀','보리','귀리','스펠트밀','카무트','글루텐','wheat','rye','barley','oats','spelt','kamut'],
  ['crustacean','갑각류','새우','게','crustaceans','shrimp','crab'],
  ['egg','알류','계란','달걀','난류','eggs'], ['fish','어류','생선'],
  ['peanut','땅콩','peanuts'], ['soy','대두','콩','soybean','soybeans','soya'],
  ['milk','우유','유제품','milk products'], ['tree_nut','견과류','nuts','tree nuts','아몬드','헤이즐넛','호두','캐슈넛','피칸','브라질너트','피스타치오','마카다미아'],
  ['celery','셀러리'], ['mustard','겨자'], ['sesame','참깨','sesame seeds'],
  ['sulphite','아황산염','이산화황','sulfite','sulphites','sulfites','sulphur dioxide','sulfur dioxide'],
  ['lupin','루핀','루핀콩'], ['mollusc','연체동물','연체류','molluscs','mollusks'],
];
const aliases = new Map(groups.flatMap(([key,...names]) => [key,...names].map(name => [name.toLowerCase(),key] as const)));
const fr_only = new Set(['celery','mustard','sesame','lupin','mollusc']);
export function review_allergens(product: ReturnType<typeof map_product>, country: 'fr' | 'sg') {
  const classify = (raw: string) => {
    const group = aliases.get(raw.trim().toLowerCase()) ?? null;
    return { raw, group, category: group === null ? 'unknown' as const : country === 'sg' && fr_only.has(group) ? 'outside_list' as const : 'listed_candidate' as const };
  };
  const components = product.components.map((component,index) => {
    const direct: (ReturnType<typeof classify> & { path: string; ingredient: string })[] = [];
    function visit(items: Ingredient[], parent: string) {
      items.forEach((item,i) => { const path = `${parent}.${i+1}`; for (const raw of new Set(item.allergens)) direct.push({...classify(raw),path,ingredient:item.name}); visit(item.children,path); });
    }
    visit(component.ingredients,String(index+1));
    const field = component.cross_contact;
    const raw = field?.raw;
    const valid_list = Array.isArray(raw) && raw.every(x=>typeof x==='string' && x.trim().length>0);
    // 제품 관리 API는 교차접촉을 자유 문구로도 전달한다. 원문은 보존하고
    // 명시적인 시설 사용 문구만 분리한다. 그 밖의 문장은 미분류 후보로 남긴다.
    const raw_text = typeof raw==='string' && raw.trim() ? raw.trim() : null;
    const source_text = field?.value || raw_text;
    const facility = raw_text?.match(/^같은\s*시설에서\s*(.+?)\s*사용[.]?$/u);
    const names = facility ? facility[1].split(/[·ㆍ,、/]/u).map(x=>x.trim()).filter(Boolean) : raw_text ? [raw_text] : [];
    const cross = (raw_text==='해당 없음' && field?.status==='not_applicable' ? [] : valid_list ? [...new Set(raw as string[])] : [...new Set(names)]).map(classify);
    const cross_state = field?.status==='confirmed' && field.usable && (valid_list || raw_text!==null) ? (cross.length ? 'reported' : 'reported_empty') : field?.status==='not_applicable' && field.usable && (raw==null || (valid_list && !cross.length) || raw_text==='해당 없음') ? 'not_applicable' : 'pending_review';
    return {name:component.name,direct,cross,cross_state,source_status:field?.status ?? 'missing',source_text:source_text ?? null,ingredients_confirmed:component.ingredients_confirmed && component.ingredients.length>0};
  });
  const direct = components.flatMap(c=>c.direct);
  const cross = components.flatMap(c=>c.cross);
  return {components,cross_count:cross.length,cross_listed_count:cross.filter(a=>a.category==='listed_candidate').length,direct_count:direct.length,listed_count:direct.filter(a=>a.category==='listed_candidate').length,completeness:'pending_review' as const,display_ready:false as const};
}
