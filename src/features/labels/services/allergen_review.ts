import type { map_product } from '../adapters/product_mapper';
import type { Ingredient } from '../adapters/product_validator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { component_refs } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { allergen_term } from './allergen_terms.ts';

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
// 2026-12-13 원문 대조: 싱가포르 식품규정 5(4)(ea)(SSO 현행본 확인)가 라벨에 표시하도록 정한 과민반응 식품은 다음 8개 항목이다.
//   (i) cereals containing gluten, i.e. wheat, rye, barley, oats, spelt or their hybridised strains and their products
//   (ii) crustacea and crustacean products  (iii) eggs and egg products  (iv) fish and fish products
//   (v) peanuts, soybeans and their products  (vi) milk and milk products (including lactose)  (vii) tree nuts and nut products
//   (viii) sulphites in concentrations of 10 mg/kg or more
// 코드는 (v)를 peanut·soy로 나눠 9개 그룹(gluten·crustacean·egg·fish·peanut·soy·milk·tree_nut·sulphite)으로 본다.
// 연체동물: SFA "A Guide to Food Labelling and Advertisements"(2025-11 개정판) Table 2가 (iv) fish and fish products에 연체동물(굴·조개·가리비 등)을 포함한다.
//   SG에서는 별도 분류를 두지 않고 원문 (iv)처럼 어류(fish)로 묶는다(country_group). 라벨 문구는 등록값의 구체 이름(squid·oyster 등)을 그대로 쓴다.
// 셀러리·겨자·참깨·루핀 네 그룹은 SG 목록에 없다(EU 부속서 II에만 있음).
// (viii) 총 SO₂ 농도 자료는 제품 API에 없으므로 ingredient_law에서 별도 확인을 요청한다.
export const sg_hypersensitivity_groups = ['gluten','crustacean','egg','fish','peanut','soy','milk','tree_nut','sulphite'] as const;
export function country_group(group: string, country: 'fr' | 'sg'): string { return country === 'sg' && group === 'mollusc' ? 'fish' : group; }
const fr_only = new Set(['celery','mustard','sesame','lupin']);
// 12/4: AI 알레르기 후보 재검토에 쓰는 분류 목록(기존 조사 자료 기준 잠정 분류, 최신성·법적 적용은 후속 법령 연동에서 검증).
export const allergen_groups = groups.map(([key]) => key);
// 12/4: 원문(교차접촉 등) 안에서 알레르기 이름을 찾을 때 쓰는 이름 목록(ai_checks.ts). 분류 기준은 위 목록 그대로.
export const allergen_alias_list: [string, string][] = [...aliases.entries()];
// 2026-12-10: 나라별 표시 이름 표(allergen_terms.ts)에 있는 이름(오징어·굴·고등어·아황산류 등)도 같은 분류로 본다.
export function allergen_group_of(raw: string): string | null { return aliases.get(raw.trim().toLowerCase()) ?? allergen_term(raw)?.group ?? null; }
export function allergen_listed(group: string, country: 'fr' | 'sg'): boolean { return country === 'sg' ? (sg_hypersensitivity_groups as readonly string[]).includes(country_group(group, country)) : allergen_groups.includes(group); }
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
    const found = allergen_group_of(raw), group = found === null ? null : country_group(found, country);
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

// ───── 12/8(발견 사항 36): 원재료명 기반 알레르기 누락 "의심" 후보 ─────
// 제품 관리의 등록 알레르기가 비어 있거나 일부만 있어도 원재료명(한글·영문)에 알레르기 분류와 관련된 낱말이 있으면 "확인 필요" 후보로만 알린다.
// 확정 표시가 아니다: 라벨의 알레르기 문구를 만들거나 바꾸지 않고, 등록된 직접 함유·교차접촉 정보와도 섞지 않는다(교차접촉 등록은 이 후보를 덮지 않는다).
// 보수적인 낱말 목록이라 모든 원재료를 잡지는 못한다(예: 이름에 단서가 없는 복합 원료). 국가별 표시 범위는 기존 allergen_listed를 따른다(SG에서 목록 밖인 분류는 후보를 만들지 않는다).
type Suspect_term = { ko?: string[]; ko_exact?: string[]; en?: string[]; except?: RegExp };
const suspect_terms: Record<string, Suspect_term> = {
  fish: { ko: ['어묵','맛살','멸치','명태','황태','북어','고등어','참치','연어','가쓰오','까나리','액젓','생선','어류','어분'], en: ['fish','fishcake','fish cake','anchovy','anchovies','tuna','salmon','mackerel','bonito','pollock','surimi','cod'] },
  crustacean: { ko: ['새우','꽃게','대게','크랩','크릴'], ko_exact: ['게'], en: ['shrimp','shrimps','prawn','prawns','crab','crabs','krill','lobster','crayfish'] },
  // 2026-12-13: SFA 안내서 Table 2의 알류(오리·메추리 등 알 포함)·우유(소·물소·염소젖)·견과(브라질너트 포함) 설명에 맞춰 단서를 더한다.
  egg: { ko: ['계란','달걀','난황','난백','전란','메추리알','오리알'], en: ['egg','eggs','yolk','egg yolk','egg white'] },
  // 2026-12-13: 원문 (vi)에 유당이 명시돼 유당·버터·크림을 더한다. 식물성 크림·코코넛크림·땅콩버터·코코아버터·주석영(cream of tartar)은 우유가 아니라 예외로 뺀다.
  milk: { ko: ['우유','분유','유청','치즈','카제인','연유','밀크','유당','버터','크림','산양유'], en: ['milk','cheese','whey','casein','milk powder','lactose','butter','cream'], except: /(코코넛|아몬드|귀리|쌀|두|땅콩|coconut|almond|oat|rice|soy|peanut)\s*(우유|밀크|milk|크림|cream)|(땅콩|코코아|카카오|시어|peanut|cocoa|cacao|shea)\s*(버터|butter)|식물성\s*크림|vegetable\s*cream|cream\s+of\s+tartar/i },
  soy: { ko: ['대두','두부','두유','간장','된장','청국장','콩단백'], en: ['soy','soya','soybean','soybeans','tofu','miso','edamame'] },
  // 2026-12-13: 원문 (i)의 귀리(oats)·스펠트를 더하고, 이름이 정확히 "밀"인 원재료도 잡는다(한 글자라 정확히 같을 때만 · 밀봉·메밀 등 오탐 방지).
  gluten: { ko: ['밀가루','소맥','밀단백','글루텐','보리','호밀','귀리','스펠트'], ko_exact: ['밀'], en: ['wheat','barley','rye','gluten','semolina','spelt','oat','oats','oatmeal'], except: /메밀/ },   // 메밀(buckwheat)은 밀가루가 아니다
  peanut: { ko: ['땅콩'], en: ['peanut','peanuts'] },
  tree_nut: { ko: ['아몬드','호두','캐슈','피칸','헤이즐넛','피스타치오','마카다미아','브라질너트'], en: ['almond','almonds','walnut','walnuts','cashew','cashews','pecan','hazelnut','pistachio','macadamia','brazil nut','brazil nuts'] },
  sesame: { ko: ['참깨','참기름'], en: ['sesame','tahini'] },
  celery: { ko: ['셀러리'], en: ['celery'] },
  mustard: { ko: ['겨자'], en: ['mustard'] },
  lupin: { ko: ['루핀','루피너스'], en: ['lupin','lupins','lupine','lupines'] },
  mollusc: { ko: ['오징어','문어','조개','전복','홍합','바지락','가리비','굴소스'], ko_exact: ['굴'], en: ['squid','octopus','clam','clams','mussel','mussels','oyster','oysters','scallop','abalone'] },
};
const esc_re = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const en_re: Record<string, RegExp> = Object.fromEntries(Object.entries(suspect_terms).map(([g, t]) => [g, new RegExp(`(?<![a-z])(?:${(t.en ?? []).map(esc_re).join('|')})(?![a-z])`, 'i')]));
export type AllergenSuspect = { group: string; term: string; in_field: 'name' | 'name_en' };
// 한 원재료의 이름(한글)·영문명에서 알레르기 분류 단서를 찾는다. 같은 분류는 한 번만 돌려준다(이름 우선).
export function suspect_groups_in(name: string, name_en: string | null | undefined, country: 'fr' | 'sg'): AllergenSuspect[] {
  const out: AllergenSuspect[] = [];
  const ko = name.normalize('NFC').trim(), en = (name_en ?? '').normalize('NFC').trim();
  for (const [group, t] of Object.entries(suspect_terms)) {
    if (!allergen_listed(group, country)) continue;
    // except에 걸리는 부분(예: 코코넛밀크, 메밀)은 지우고 나머지에서만 단서를 찾는다.
    const ex = t.except ? new RegExp(t.except.source, t.except.flags.includes('g') ? t.except.flags : `${t.except.flags}g`) : null;
    const stripped = ex ? ko.replace(ex, '') : ko;
    const ko_hit = (t.ko ?? []).find(w => stripped.includes(w)) ?? (t.ko_exact ?? []).find(w => ko === w);
    const key = country_group(group, country);
    if (out.some(o => o.group === key)) continue;   // SG에서 연체동물은 어류로 묶이므로 같은 원재료에서 한 번만 낸다
    if (ko_hit) { out.push({ group: key, term: ko_hit, in_field: 'name' }); continue; }
    const en_target = ex ? en.replace(ex, '') : en;
    const m = en_target ? en_re[group].exec(en_target) : null;
    if (m) out.push({ group: key, term: m[0], in_field: 'name_en' });
  }
  return out;
}
// 12/9(채주현 합의): 제품 관리가 원재료마다(하위 원료 포함) 넘기는 allergen_status. 칸이 없거나(undefined)·null이면 null(기존 저장본·기존 API와 같은 동작),
// 정해진 4가지 외의 값은 'unsupported'(미확인으로 안전하게 처리, 조회 실패 아님). 부모 상태는 자식에게 적용하지 않는다.
export type AllergenStatus = 'confirmed' | 'not_applicable' | 'needs_check' | 'missing' | 'unsupported' | null;
export function allergen_status_of(item: { allergen_status?: unknown }): AllergenStatus {
  const v = item.allergen_status;
  if (v === undefined || v === null) return null;
  return v === 'confirmed' || v === 'not_applicable' || v === 'needs_check' || v === 'missing' ? v : 'unsupported';
}
// 의심 해제 조건: confirmed 또는 not_applicable 뿐(합의). 등록 allergens는 이 판정에 쓰지 않는다.
export function allergen_status_clears(item: { allergen_status?: unknown }): boolean { const v = allergen_status_of(item); return v === 'confirmed' || v === 'not_applicable'; }
// 명시적으로 미확인(needs_check·missing·알 수 없는 값)인 원재료: 등록 allergens만으로 의심을 풀지 않는다.
export function allergen_status_unconfirmed(item: { allergen_status?: unknown }): boolean { const v = allergen_status_of(item); return v !== null && v !== 'confirmed' && v !== 'not_applicable'; }
// 원재료·하위 원재료 전체에서 "등록·AI 후보에 아직 없는" 분류만 돌려준다. covered = 이미 라벨 알레르기 줄에 오르는 분류(직접 함유 등록 또는 AI 후보).
// covered(ref, group): 그 구성품에서 이미 라벨 알레르기 줄에 오르는(확인된·불확실하지 않은) 분류인지. 다른 구성품의 등록은 이 구성품의 의심을 덮지 않는다.
export function suspect_allergens(product: ReturnType<typeof map_product>, country: 'fr' | 'sg', covered: (ref: string, group: string, path: string, item: Ingredient) => boolean): { component: string; ref: string; path: string; ingredient: string; group: string; term: string; in_field: 'name' | 'name_en' }[] {
  const refs = component_refs(product.components);
  const out: ReturnType<typeof suspect_allergens> = [];
  product.components.forEach((component, index) => {
    const walk = (items: Ingredient[], parent: string) => items.forEach((item, i) => {
      const path = parent ? `${parent}.${i + 1}` : String(i + 1);
      if (!allergen_status_clears(item)) for (const s of suspect_groups_in(item.name, item.name_en, country)) if (!covered(refs[index].ref, s.group, path, item)) out.push({ component: refs[index].label, ref: refs[index].ref, path, ingredient: item.name, ...s });
      walk(item.children, path);
    });
    walk(component.ingredients, '');
  });
  return out;
}

// 12/10(최종 개발 마무리 2): 한국 알레르기 표시 대상이지만 프랑스(EU 14종)·싱가포르 목록에는 없는 식품. 이 나라 라벨에는 의무 표시 대상이 아니므로 "분류 미확인" 경고가 아니라
// 별도 참고로 처리한다(라벨 알레르기 줄에는 넣지 않고 등록값도 지우지 않는다). 이 나라 목록에 있는지는 allergen_group_of로 먼저 판정하고, 없을 때만 여기서 본다.
const non_mandatory_names = new Map<string, string>([
  ['토마토', '토마토'], ['tomato', '토마토'], ['tomatoes', '토마토'], ['복숭아', '복숭아'], ['peach', '복숭아'],
  ['돼지고기', '돼지고기'], ['pork', '돼지고기'], ['쇠고기', '쇠고기'], ['소고기', '쇠고기'], ['beef', '쇠고기'], ['닭고기', '닭고기'], ['chicken', '닭고기'],
  ['메밀', '메밀'], ['buckwheat', '메밀'], ['잣', '잣'], ['pine nut', '잣'], ['pine nuts', '잣'],
]);
export function non_mandatory_allergen(raw: string): string | null { return non_mandatory_names.get(raw.trim().toLowerCase()) ?? null; }

// 교차접촉 칸 값이 "알레르기 이름 목록뿐"이면(예: "대두, 밀 함유 시설", "우유·계란") AI 없이 분류한다. 이름이 아닌 말이 섞인 자유 문장이면 null(AI 번역 대상).
// 이름·연결어(및·와·과·쉼표·가운뎃점·슬래시)와 흔한 군더더기(함유·포함·혼입 가능·사용·시설·제조·공장·라인·설비 등)만 있을 때 목록으로 본다.
const cross_filler = new Set(['함유', '포함', '혼입', '가능', '가능성', '사용', '시설', '제조', '생산', '취급', '공장', '라인', '설비', '같은', '동일', '에서', '알레르기', '알러지', '유발', '물질', '성분', '있음', '의', '및', '와', '과', '등']);
export type CrossList = { groups: string[]; tokens: { raw: string; group: string }[]; other: string[] };
export function parse_cross_list(text: string): CrossList | null {
  const raw_tokens = text.split(/[,，、·ㆍ/]+|\s+/).map(t => t.trim().replace(/[.。]+$/, '')).filter(Boolean);
  const tokens: CrossList['tokens'] = [], other: string[] = [];
  for (const t of raw_tokens) {
    if (cross_filler.has(t)) continue;
    const g = allergen_group_of(t);
    if (g) { tokens.push({ raw: t, group: g }); continue; }
    const n = non_mandatory_allergen(t);
    if (n) { other.push(n); continue; }
    return null;   // 이름이 아닌 말이 있으면 자유 문장 — 사람이 쓴 뜻을 AI가 번역한다
  }
  if (!tokens.length && !other.length) return null;
  return { groups: [...new Set(tokens.map(t => t.group))], tokens, other: [...new Set(other)] };
}
