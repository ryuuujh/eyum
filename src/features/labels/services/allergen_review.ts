import type { map_product } from '../adapters/product_mapper';
import type { Ingredient } from '../adapters/product_validator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시 (pdf_review_document.ts와 같은 방식)
import { component_refs } from './component_ref.ts';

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
// 12/4: AI 알레르기 후보 재검토에 쓰는 분류 목록(기존 조사 자료 기준 잠정 분류, 최신성·법적 적용은 후속 법령 연동에서 검증).
export const allergen_groups = groups.map(([key]) => key);
// 12/4: 원문(교차접촉 등) 안에서 알레르기 이름을 찾을 때 쓰는 이름 목록(ai_checks.ts). 분류 기준은 위 목록 그대로.
export const allergen_alias_list: [string, string][] = [...aliases.entries()];
export function allergen_group_of(raw: string): string | null { return aliases.get(raw.trim().toLowerCase()) ?? null; }
export function allergen_listed(group: string, country: 'fr' | 'sg'): boolean { return allergen_groups.includes(group) && !(country === 'sg' && fr_only.has(group)); }
// 12/4 박진혁(PR #26 추가 확인): 교차접촉 원문이 정확히 "해당 없음"(·"없음"·"해당없음")일 때만 '해당 없음'으로 본다. 다른 부정·복합 문장은 그대로 미분류 후보.
const none_text = /^(해당\s*없음|없음)[.。]?$/u;
// 명시적 시설 문장만 나눈다: "같은 시설에서 ○○ 사용", "○○(을/를) 사용한/하는 시설에서 제조/생산".
const facility_patterns = [
  /^같은\s*시설에서\s*(.+?)\s*사용[.]?$/u,
  /^(.+?)\s*(?:을|를)?\s*사용(?:한|하는)\s*(?:같은\s*)?(?:시설|공장|제조\s*시설)에서\s*(?:제조|생산)(?:하였습니다|했습니다|함|됨|되었습니다)?[.]?$/u,
];
const facility_split = /[·ㆍ,、/]|\s+및\s+/u;
export function review_allergens(product: ReturnType<typeof map_product>, country: 'fr' | 'sg') {
  const classify = (raw: string) => {
    const group = aliases.get(raw.trim().toLowerCase()) ?? null;
    return { raw, group, category: group === null ? 'unknown' as const : country === 'sg' && fr_only.has(group) ? 'outside_list' as const : 'listed_candidate' as const };
  };
  // 12/4: 같은 이름 구성품은 "소스 (1)"처럼 구분(component_ref.ts). ref는 AI 결과 연결용.
  const refs = component_refs(product.components);
  const components = product.components.map((component,index) => {
    const ingredients_confirmed = component.ingredients_confirmed && component.ingredients.length>0;
    // 12/4(PR #26 의견): 원재료가 확인되지 않은 구성품에서 나온 후보는 source_confirmed=false — 라벨 문구에 확정으로 넣지 않고 '확인 필요'.
    const direct: (ReturnType<typeof classify> & { path: string; ingredient: string; source_confirmed: boolean })[] = [];
    function visit(items: Ingredient[], parent: string) {
      items.forEach((item,i) => { const path = `${parent}.${i+1}`; for (const raw of new Set(item.allergens)) direct.push({...classify(raw),path,ingredient:item.name,source_confirmed:ingredients_confirmed}); visit(item.children,path); });
    }
    visit(component.ingredients,String(index+1));
    const field = component.cross_contact;
    const raw = field?.raw;
    const valid_list = Array.isArray(raw) && raw.every(x=>typeof x==='string' && x.trim().length>0);
    // 제품 관리 API는 교차접촉을 자유 문구로도 전달한다. 원문은 보존하고
    // 명시적인 시설 사용 문구만 분리한다. 그 밖의 문장은 미분류 후보로 남긴다.
    const raw_text = typeof raw==='string' && raw.trim() ? raw.trim() : null;
    const source_text = field?.value || raw_text;
    const is_none = raw_text !== null && none_text.test(raw_text);
    const facility = raw_text && !is_none ? facility_patterns.map(re => raw_text.match(re)).find(Boolean) : null;
    const names = facility ? facility[1].split(facility_split).map(x=>x.trim()).filter(Boolean) : raw_text && !is_none ? [raw_text] : [];
    const cross = (is_none ? [] : valid_list ? [...new Set(raw as string[])] : [...new Set(names)]).map(classify);
    const usable = (field?.status==='confirmed' || field?.status==='not_applicable') && field.usable;
    const cross_state = usable && (is_none || (field?.status==='not_applicable' && (raw==null || (valid_list && !cross.length)))) ? 'not_applicable'
      : field?.status==='confirmed' && field.usable && (valid_list || raw_text!==null) ? (cross.length ? 'reported' : 'reported_empty') : 'pending_review';
    return {name:refs[index].label,ref:refs[index].ref,direct,cross,cross_state,source_status:field?.status ?? 'missing',source_text:source_text ?? null,ingredients_confirmed};
  });
  const direct = components.flatMap(c=>c.direct);
  const cross = components.flatMap(c=>c.cross);
  // 12/4: 제품 관리에는 원재료별 알레르기 입력 칸이 없어 등록값이 하나도 없을 수 있다. 이때 "없음"으로 보지 않고 확인 필요로 알린다.
  const registered_any = product.components.some(c => { const any = (items: Ingredient[]): boolean => items.some(i => i.allergens.length > 0 || any(i.children)); return any(c.ingredients); });
  return {components,registered_any,cross_count:cross.length,cross_listed_count:cross.filter(a=>a.category==='listed_candidate').length,direct_count:direct.length,listed_count:direct.filter(a=>a.category==='listed_candidate').length,completeness:'pending_review' as const,display_ready:false as const};
}
