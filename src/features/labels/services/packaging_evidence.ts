import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { LabelCountry } from './label_generator';
import type { CountryCheck } from './nutrition_claims';
// @ts-expect-error -- Node 직접 실행용 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { organic_wording, gluten_free_claim } from './output_checks.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { allergen_term } from './allergen_terms.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { missing_reference } from './evidence_reference.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { ingredient_declarations } from './ingredient_declarations.ts';

export type PackagingReview = { registered_removed?: boolean; reference?: string };
type Rows = readonly {key:string; text:string; title?:string}[];

// 비건 인증 여부를 판정하지 않는다. 직접 사용한 동물성 원료와 충돌하거나 자료가 비면 검토를 보류한다.
// 같은 공장의 교차접촉, 코코넛밀크와 같은 원료명의 일부는 동물성 원료로 간주하지 않는다.
const animal_groups = new Set(['egg','milk','fish','mollusc','crustacean']);
const animal_name = /^(?:우유|전지분유|탈지분유|유청(?:분말)?|버터|치즈|달걀|계란|난황|난백|벌?꿀|쇠고기|소고기|돼지고기|닭고기|닭기름|젓갈|멸치|생선|밀크|milk|milk powder|whey|cheese|butter|eggs?|honey|beef|pork|chicken|fish|lait|fromage|beurre|œufs?|miel|bœuf|porc|poulet|poisson)$/iu;
function animal_sources(items: Ingredient[]): string[] {
  return items.flatMap(item=>{
    const found=[item.name,item.name_en].some(n=>n && animal_name.test(n.trim())) ||
      (item.allergens??[]).some(a=>animal_groups.has(allergen_term(a)?.group??''));
    return [...(found?[item.name]:[]),...animal_sources(item.children??[])];
  });
}

const clean = (s:string)=>s.replace(/[™®]/g,' ').normalize('NFKC').replace(/[\u00ad\u200b\ufeff]/g,'').toLowerCase();
const vegan_wording = (s:string) => /(?<!\p{L})v[ée]g(?:ane?|[ée]talien(?:ne)?)s?(?!\p{L})|비건/u.test(
  s.replace(/\b(?:non|not|pas)[\s-]+v[ée]g(?:ane?|[ée]talien(?:ne)?)s?\b|비건(?: ?제품)?(?:이|은)? ?아(?:니|님|닌|닙)/gu,''));
const organic_label = (s:string) => organic_wording(s.replace(/\b(?:non|not|pas)[\s-]+(?:organic|bio(?:logiques?)?)\b|유기농(?: ?제품)?(?:이|은)? ?아(?:니|님|닌|닙)/gu,''));
const free_from = /(?:[-\s]free\b|\b(?:free from|free of|without|sans|no|zero|zéro)\b|(?<![.\d,])0\s*%|[무미]\s*함유|무\s*(?:첨가|가당|설탕|당류|글루텐|대두|우유)|프리(?!미엄))/iu;

// 등록 문구는 기본적으로 남는 것으로 본다. 삭제/가림은 실제 포장 대조와 근거 기록을 별도로 요구한다.
// 사용자가 적어 둔 문구는 삭제/가림 여부와 관계없이 항상 검사한다. 번역·인쇄용 줄은 바꾸지 않는다.
export function packaging_evidence(country:LabelCountry, product:MappedProduct, rows:Rows, manual:string, saved?:PackagingReview) {
  const registered=typeof product.source?.claims==='string'?product.source.claims.trim():'';
  const registered_removed=Boolean(registered)&&saved?.registered_removed===true;
  const reference=typeof saved?.reference==='string'?saved.reference:'';
  const value={registered_removed,reference};
  const visible=[registered_removed?'':registered,manual.trim()].filter(Boolean).join('\n');
  const statements=visible?[...rows,{key:'packaging_claims',text:visible}]:rows;
  const errors:string[]=[],checks:CountryCheck[]=[],animal_notes:string[]=[];
  const fr=country==='fr';
  const basis=fr?'EU 1169/2011 제7·36조':'싱가포르 식품규정 9';
  const url=fr?eurlex_html(eu_doc.eu_1169_consolidated)+'#art_7':source_urls.sg_food_regulations+'?ProvIds=pr9-';
  const check=(id:string,title:string,label:string)=>checks.push({id,title,label,basis,url,row:'product_name'});
  if(visible){
    const declarations=ingredient_declarations(country,product,[{key:'packaging_claims',text:visible}]);
    errors.push(...declarations.errors);
    declarations.reviews.forEach((r,i)=>check('packaging_origin_'+i,'기존 포장 원산지·함량 대조',r.label));
  }
  if (registered_removed) check('registered_removed','기존 표시 삭제·가림',
    '실제 수출 포장에서 등록된 문구와 로고를 제거하거나 가렸으며 필수 표시를 가리지 않았습니다. 남는 문구는 모두 다시 입력했습니다.');
  const front=statements.filter(r=>r.key==='product_name'||r.key==='packaging_claims').map(r=>clean(r.text));
  const vegan=front.some(vegan_wording);
  const organic=front.some(organic_label)||rows.some(r=>r.key==='ingredients'&&organic_label(clean(r.text)));
  if (vegan) {
    if (!product.components.length) errors.push('비건 표시를 대조할 구성품 자료가 없습니다.');
    for (const c of product.components) {
      const flag=c.animal_ingredient??'미확인', detail=c.animal_ingredient_detail?.trim();
      const found=animal_sources(c.ingredients);
      const label=c.name+' · 동물성 원료 '+flag+(detail?' ('+detail+')':'');
      animal_notes.push(label);
      if (flag==='있음'||found.length) {
        errors.push('비건 표시와 등록 정보 충돌 · '+label+(found.length?' · 직접 함유 원료 '+found.join(', '):'')+
          '. 공급자 규격서로 확인하고 잘못된 등록값 또는 표시를 수정하세요.');
      } else if (flag!=='없음'||c.animal_ingredient_status!=='confirmed'||!c.ingredients_confirmed) {
        errors.push('비건 표시 확인 필요 · '+label+'. 제품 관리에서 동물성 원료와 원재료 확인 상태를 점검하세요.');
      } else if (detail&&!missing_reference(detail)) {
        check('animal_detail_'+(c.id??c.name),'동물성 원료 상세 정보 대조',
          label+'으로 등록됐습니다. 원료 여부와 상세 설명이 서로 맞는지 공급자 규격서로 확인했습니다.');
      }
    }
    check('vegan_source','비건 표시 근거','하위 원료와 제조공정까지 공급자 자료와 대조했습니다. 인증 로고를 쓰는 경우 사용 권한과 적용 범위를 확인했습니다.');
  }
  if (organic) checks.push({id:'organic_source',title:'유기농 표현과 인증 근거',row:'ingredients',
    label:fr?'유기농 인증 적용 범위와 관리기관 코드를 확인했습니다. 제30조 제5항 (b)·(c)에 해당하면 농산 원료 중 유기 원료 총비율 표시를 대조했습니다.'
      :'유기농 표현에 해당하는 인증서와 적용 대상, 유효기간 및 해당 인증제도의 인정 요건을 대조했습니다.',
    basis:fr?'EU 2018/848 제30·32조':'싱가포르 식품규정 9B(5)',
    url:fr?eurlex_html(eu_doc.eu_2018_848_consolidated)+'#art_30':source_urls.sg_food_regulations+'?ProvIds=pr9B-'});
  const absence=free_from.test(clean(visible))||gluten_free_claim([visible])||
    /\b(?:aucune?|not present|not contain|ne contient pas)\b|불포함|(?:함유|포함|첨가|사용|들어\s*있|들어가)(?:하|되)?지\s*않|유발\s*물질\s*없음/iu.test(visible);
  if (absence) check('absence_source','포장 미함유·무첨가 등 표시 근거',
    '각 표시가 미함유와 무첨가 중 어느 주장인지 구분했습니다. 해당 원료, 교차접촉·시험 자료와 표시 조건을 대조하고 인증 로고는 사용 근거를 확인했습니다.');
  const needs_reference=registered_removed||vegan||organic||absence;
  if(needs_reference&&missing_reference(reference)) errors.push('포장 표시 대조 근거가 없습니다. 규격서·인증서 번호, 시험 자료 또는 변경된 포장 판본 등 확인한 근거를 기록하세요.');
  const signature=[registered,registered_removed,reference,vegan?product.components.map(c=>[
    c.id??c.name,c.animal_ingredient,c.animal_ingredient_detail,c.animal_ingredient_status,c.ingredients_confirmed,
  ]):null];
  return {registered,visible,value,statements,checks,errors,animal_notes,needs_reference,signature};
}
