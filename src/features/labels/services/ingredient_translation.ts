// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { allergen_term, find_term, local_name, name_variants, specific_terms } from './allergen_terms.ts';
import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { ingredient_law } from './ingredient_law';
import type { AiResult } from './ai_translation';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { glossary_match, glossary_name } from './ingredient_glossary.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { ingredient_sections } from './ingredient_list.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { component_order, component_refs } from './component_ref.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { ingredient_origin_note, origin_problems, target_allergen_groups } from './ai_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트용 확장자
import { direct_ingredient, direct_ingredient_spans } from './allergen_statements.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { allergen_listed } from './allergen_review.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { ingredient_declarations, ingredient_quantity, without_percentage } from './ingredient_declarations.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { component_title_conflict } from './food_description.ts';

type Country = 'fr' | 'sg';
type Term = (typeof specific_terms)[number];
// 성분 하나와 식별 가능한 가공 형태만 대조한다. 단일 글자를 부분 검색하면 메밀·밀봉·가게 등도 걸린다.
const forms = [
  { ko: /(?:분말|가루|파우더)$/, sg: /\b(?:powder(?:ed)?|flour|meal|ground|dust)\b/i, fr: /\b(?:poudre|farine|moulu[e]?)\b/i },
  { ko: /(?:오일|기름|유)$/, sg: /\boil\b/i, fr: /\bhuile\b/i },
  { ko: /소스$/, sg: /\bsauce\b/i, fr: /\bsauce\b/i },
  { ko: /(?:추출물|추출액|엑기스|엑스)$/, sg: /\bextract\b/i, fr: /\bextrait\b/i },
];
const aliases: Record<string,string> = { 크랩:'게', 대게:'게', 밀크:'우유', 캐슈:'캐슈넛' };
function identity(raw: string) {
  const name = raw.normalize('NFC').trim().replace(/\s+/g,'').replace(/^(?:전지|탈지)?분유$/,'우유분말');
  const exact = allergen_term(raw);
  const form = exact ? undefined : forms.find(f=>f.ko.test(name));
  const stem = (form ? name.replace(form.ko,'') : name)
    .replace(/^(?:볶은|구운|건조|동결건조|건|탈지|전지|농축|훈제|생|분쇄)/,'')
    .replace(/(?:추출|농축|단백질|단백|조미|맛|건조|살)$/,'');
  const term = exact ?? allergen_term(aliases[stem] ?? stem);
  if (!term?.specific || term.group==='sulphite') return null;
  return { term, form };
}
const names = (t:Term,country:Country) => country==='fr'
  ? [t.fr]
  : t.fr==='crevette'?['shrimp','prawn']:t.sg==='oats'?['oat','oats']:name_variants(t.sg);
const mentions = (text:string, t:Term, country:Country) => names(t,country).some(n=>find_term(text,n)!==null);
const distinct = [...new Map(specific_terms.filter(t=>t.group!=='sulphite').map(t=>[t.fr,t])).values()];

// 다른 원료명에 등록명을 괄호로 추가해도 잘못된 원료명은 그대로 남는다.
// 새우와 게처럼 같은 분류에 속하거나 우유와 땅콩처럼 분류가 달라도 원문과 비교한다.
export function ingredient_substitution(source:string, target:string, country:Country, back?:string) {
  const standard=glossary_match(source,target,country,back);
  if (standard?.conflict)return standard.conflict;
  const expected=identity(source);
  if (!expected) {
    if(standard && back && identity(back))return source+' 역번역의 원료명이 다릅니다 ('+back+')';
    if (standard && !standard.exact && target_allergen_groups(target).length) {
      const added=distinct.find(t=>mentions(target,t,country));
      if(added)return source+'에 다른 알레르기 원료명('+added[country]+') 추가';
    }
    return null;
  }
  const {term,form}=expected;
  if(glossary_name(target,country) && !mentions(target,term,country))
    return source+' 번역에서 원료명('+term[country]+')이 빠졌습니다.';
  const other=distinct.find(t=>t.fr!==term.fr && mentions(target,t,country));
  if (other) return source + ': 다른 알레르기 원료명(' + other[country] + ')으로 변경됨';
  const reversed=back ? identity(back) : null;
  if (reversed && reversed.term.fr!==term.fr) return source + ': 역번역의 원료명이 다름(' + back + ')';
  // 단일 분말류의 재료가 빠져도 뒤에서 등록명을 덧붙이므로 재료명과 형태를 각각 확인한다.
  // '밀가루 → flour (wheat)'처럼 곡물명만 뒤에 따로 명시하는 기존 표기는 유지한다.
  if (form && !mentions(target,term,country) && term.group!=='gluten')
    return source + ': 번역에 원료명(' + term[country] + ') 확인 필요';
  if (form && !form[country].test(target)) return source + ': 번역의 가공 형태 확인 필요(' + target + ')';
  if (form && reversed?.form && reversed.form!==form) return source + ': 역번역의 가공 형태가 다름(' + back + ')';
  return null;
}

// 제품에 등록된 원산지와 직접 함유 알레르기 주석만 이름에서 떼어낸다.
// 괄호 속에 임의로 추가한 다른 원료명은 그대로 남겨 재검사한다.
function printed_name(item:Ingredient,text:string,country:Country){
  const allowed=(item.allergens??[]).flatMap(a=>{
    const name=local_name(a,country);
    return name ? name_variants(name) : [];
  });
  let origin:string|null=null;
  const name=without_percentage(text).replace(/\(([^()]*)\)/g,(all,inner:string)=>{
    const note=inner.trim();
    if(note.split(',').every(t=>allowed.includes(t.trim().toLowerCase())))return '';
    if(!origin && ingredient_origin_note(note)){
      origin=note;
      return '';
    }
    return all;
  }).trim();
  return {name,origin};
}
function matches(source:string,name:string,country:Country) {
  const expected=identity(source);
  const standard=glossary_match(source,name,country);
  return standard ? standard.exact : !!expected && mentions(name,expected.term,country);
}

type SourceName = {name:string; allergens?:string[]; children?:SourceName[]};
// 구성품 제목도 표시 문구다. 같은 구성품의 등록 원료와 하위 원료까지 포함한 근거만 인정한다.
// 다른 구성품의 갑각류나 교차접촉 등록값은 직접 함유 표기의 근거로 사용하지 않는다.
function extra_title_allergen(title:string,country:Country,items:SourceName[]){
  if(!title || !target_allergen_groups(title).length)return null;
  const registered=new Set<string>();
  function collect(item:SourceName){
    const expected=identity(item.name);
    if(expected)registered.add(expected.term.fr);
    for(const raw of item.allergens??[]){
      const term=allergen_term(raw);
      if(term)registered.add(term.fr);
    }
    item.children?.forEach(collect);
  }
  items.forEach(collect);
  return distinct.find(t=>!registered.has(t.fr) && names(t,country).some(n=>direct_ingredient_spans(title,n).length));
}

export function ingredient_corrected(source:string,text:string,country:Country) {
  const sections=ingredient_sections(text);
  if(!sections || sections.length!==1 || sections[0].items.size!==1)return false;
  if(extra_title_allergen(sections[0].title,country,[{name:source}]))return false;
  const name=sections[0].items.get('1')!;
  return matches(source,name,country) && !ingredient_substitution(source,name,country);
}

// AI에서 보류한 오역은 실제 수정을 같은 구성품·원료 경로에 적용했을 때만 해제한다.
// 원산지·수치 등 독립 오류는 기존 경고를 유지한다.
export function corrected_ingredients(ai:AiResult,text:string,product?:MappedProduct|null): Set<string> {
  const resolved=new Set<string>();
  const sections=ingredient_sections(text);
  if(!sections || sections.length!==ai.components.length)return resolved;
  const refs=product ? component_refs(product.components) : [];
  const ordered=product ? component_order(product.components) : ai.components.map((_,i)=>i);
  for(const [index,i] of ordered.entries()){
    const c=product ? ai.components.find(c=>c.ref===refs[i].ref) : ai.components[i];
    const section=sections[index];
    if(!c || !section || section.items.size!==c.ingredients.length || c.ingredients.some(i=>!section.items.has(i.path)))return new Set();
    const original=product?.components[i];
    const sources=original?.ingredients??c.ingredients.map(item=>({name:item.correction?.source??item.source}));
    if(extra_title_allergen(section.title,ai.country,sources))continue;
    for(const {path,correction} of c.ingredients) {
      if(!correction)continue;
      let list=original?.ingredients;
      let item:Ingredient|undefined;
      for(const n of path.split('.')){
        item=list?.[Number(n)-1];
        list=item?.children;
      }
      const target=section.items.get(path)!;
      const name=item?printed_name(item,target,ai.country).name:target;
      if(!ingredient_quantity(target,item).error && ingredient_corrected(correction.source,name,ai.country))
        resolved.add(correction.issue);
    }
  }
  return resolved;
}

// 미리보기·저장본을 다시 검사한다. 대조 불가 이름은 해당 원료·문구별로 확인을 요청한다.
type Row={key:string;text:string;ai?:{checks?:number}};
export function ingredient_review(country:Country, product:MappedProduct, rows:readonly Row[]):ReturnType<typeof ingredient_law>{
  const errors:string[]=[], checks:ReturnType<typeof ingredient_law>['checks']=[];
  for (const id of product.source?.shared_percentage_ids ?? []) {
    const name = product.components.find(c => c.id === id)?.name ?? '공유 구성품';
    errors.push(name+' · 여러 제품에 연결된 완제품 기준 표시 함량은 사용할 수 없습니다. 제품 관리에서 구성품을 분리하거나 함량 기준을 정리하세요.');
  }
  const declarations=ingredient_declarations(country,product,rows);
  errors.push(...declarations.errors);
  declarations.reviews.forEach(({row,label},i)=>{
    const origin=row==='origin';
    const basis=country==='fr'?(origin?'EU 1169/2011 제26조':'EU 1169/2011 제22조'):
      (origin?'싱가포르 식품규정 5(4)(e)':'싱가포르 식품규정 5(4)(b)');
    const url=country==='fr'?eurlex_html(eu_doc.eu_1169_consolidated)+(origin?'#art_26':'#art_22'):source_urls.sg_food_regulations+'?ProvIds=pr5-';
    checks.push({id:'ingredient_declaration_'+i,row,title:origin?'원산지 문구 대조':'식품명 함량 대조',label,basis,url});
  });
  const row=rows.find(r=>r.key==='ingredients');
  if(!product.components.some(c=>c.ingredients.length))return {errors,checks};
  if(!row){
    // 일부 검사에서는 식품명 등 한 줄만 전달한다. 등록 함량이 있는데 목록 전체가
    // 없는 경우에는 경로를 대조할 수 없으므로 생략 확인만으로 해제하지 않는다.
    const registered=(items:Ingredient[]):boolean=>items.some(i=>i.labeled_pct!=null||registered(i.children??[]));
    if(product.components.some(c=>registered(c.ingredients)))errors.push('등록 표시 함량을 대조할 원재료 목록이 없습니다. 원재료 줄을 확인하세요.');
    return {errors,checks};
  }
  const sections=ingredient_sections(row.text);
  if(!sections || sections.length!==product.components.length){
    errors.push('원재료 구성품 수 또는 구분 확인 필요 · 구성품은 /, 원료는 쉼표, 하위 원료는 [ ]로 구분하세요.');
    return {errors,checks};
  }
  const refs=component_refs(product.components);
  const titled=sections.some(section=>section.title);
  const source=country==='fr'
    ? {basis:'EU 1169/2011 제18조',url:eurlex_html(eu_doc.eu_1169_consolidated)+'#art_18'}
    : {basis:'싱가포르 식품규정 5(4)(b)',url:source_urls.sg_food_regulations+'?ProvIds=pr5-'};
  function quantity(where:string,id:string,text:string,item?:Ingredient,nested=false){
    const result=ingredient_quantity(text,item,nested||product.components.length>1);
    if(result.error)errors.push(where+' · '+result.error);
    if(result.review){
      const guidance=result.omitted&&country==='fr'
        ? {basis:'EU 1169/2011 제22조 · 부속서 VIII',url:eurlex_html(eu_doc.eu_1169_consolidated)+'#anx_VIII'}
        :source;
      checks.push({id:(result.omitted?'ingredient_quantity_omitted_':'ingredient_quantity_')+id,
        row:'ingredients',title:where+(result.omitted?' · 등록 표시 함량 누락 확인':' · 표시 함량 기준'),
        label:result.review,...guidance});
    }
  }
  if(row.ai?.checks===3)checks.push({id:'ingredient_back_review',row:'ingredients',title:'이전 저장본의 원재료 역번역',
    label:'일반 원료 대조 도입 전 저장본입니다. 원재료명과 한국어 역번역을 제품 관리 원문과 직접 대조했습니다.',...source});
  for(const [position,index] of component_order(product.components).entries()){
    const c=product.components[index];
    const section=sections[position];
    if(titled&&!section.title)errors.push(refs[index].label+' · 일부 구성품명만 빠졌습니다. 구성품 구분과 표시 순서를 확인하세요.');
    const conflict=component_title_conflict(c,section.title);
    if(conflict)errors.push(refs[index].label+' · 구성품명 · '+conflict);
    quantity(refs[index].label+' · 구성품명',String(index),section.title);
    const title_error=extra_title_allergen(section.title,country,c.ingredients);
    if(title_error)errors.push(refs[index].label+' · 구성품명에 등록되지 않은 알레르기 원료명 '+title_error[country]+' 확인 필요');
    const pending=new Map(section.items);
    function visit(items:Ingredient[],parent:string){
      items.forEach((item,i)=>{
        const path=parent?parent+'.'+(i+1):String(i+1);
        const where=refs[index].label+' · 원재료 '+path;
        const text=pending.get(path);
        if(!text){
          errors.push(where+' 누락 · '+item.name);
          return;
        }
        pending.delete(path);
        quantity(where,index+'_'+path.replaceAll('.','_'),text,item,Boolean(parent));
        // 다른 구성품이나 같은 복합원료의 형제 경로에 적은 이름으로 이 원료의 누락을 해소하지 않는다.
        for(const raw of item.allergens??[]){
          const term=allergen_term(raw);
          const required=local_name(raw,country);
          if(term && required && allergen_listed(term.group,country) && !direct_ingredient(text,required,country))
            errors.push(where+' · 이 원료에 등록된 알레르기 이름('+required+') 누락');
        }
        const {name,origin}=printed_name(item,text,country);
        const changed=ingredient_substitution(item.name,name,country);
        const expected=identity(item.name);
        const allowed=(item.allergens??[]).map(allergen_term).map(t=>t?.fr);
        const added=!glossary_match(item.name,name,country)?.exact && target_allergen_groups(name).length && distinct.find(t=>t.fr!==expected?.term.fr && !allowed.includes(t.fr) &&
          names(t,country).some(n=>direct_ingredient_spans(name,n).length));
        if(changed)errors.push(where+' · '+changed);
        else if(added)errors.push(where+' · 등록되지 않은 알레르기 원료명 '+added[country]+' 확인 필요');
        else if(!name || /[가-힣]/.test(name))errors.push(where+' · '+item.name+' 현지어 원료명 확인 필요');
        else if(!matches(item.name,name,country)){
          checks.push({id:'ingredient_name_'+index+'_'+path.replaceAll('.','_'),row:'ingredients',...source,
            title:where+' · 번역 대조',label:item.name+' → '+text+' 표기의 원료명·가공 형태·하위 구성을 원자료와 대조했습니다.'});
        }
        if(item.origin||origin)for(const issue of origin_problems(item.name,item.origin,{name_text:name,origin_text:origin}))errors.push(where+' · '+issue);
        visit(item.children??[],path);
      });
    }
    visit(c.ingredients,'');
    for(const [path,text] of pending)errors.push(refs[index].label+' · 등록되지 않은 원재료 '+path+' 추가 ('+text+')');
  }
  return {errors,checks};
}
