import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
import type { LabelCountry } from './label_generator';
import type { CountryCheck } from './nutrition_claims';
// @ts-expect-error -- Node 직접 실행용 확장자
import { component_order, component_refs } from './component_ref.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { allergen_status_unconfirmed } from './allergen_review.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { allergen_term } from './allergen_terms.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { glossary_match, same_ingredient_name } from './ingredient_glossary.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';

export type IngredientReference = {name:string; allergens:string};
export type IngredientReferences = Record<string,IngredientReference>;
type Field = {
  id:string; label:string; registered:string; registered_allergens:string[];
  compound:boolean; value:IngredientReference;
};
const potential_compound=/간장|발효추출물|고추장|된장|혼합조미|시즈닝|복합조미|혼합분말|소스|조미액|soy(?:a)? sauce|seasoning|soy(?:a|bean)? extract/i;
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const aliases=(s:string)=>allergen_term(normalize(s))?.fr??normalize(s);
const allergen_set=(terms:string[])=>[...new Set(terms.map(aliases))].sort();
const invalid='원료 규격서 대조 정보가 현재 구성과 맞지 않습니다. 대조 입력을 초기화하고 다시 확인하세요.';

// 비교 단위는 현재 구성품의 해당 경로와 그 하위 원료다. 다른 구성품의 원료나 시설 혼입은 포함하지 않는다.
function contained(items:Ingredient[]):string[]{
  return items.flatMap(item=>[...(item.allergens??[]),...contained(item.children??[])]);
}
export function ingredient_sources(country:LabelCountry,product:MappedProduct,saved?:IngredientReferences){
  const fields:Field[]=[], errors:string[]=[], checks:CountryCheck[]=[];
  const values:IngredientReferences={};
  const refs=component_refs(product.components);
  const basis=country==='fr'
    ? {basis:'EU 1169/2011 제18·21조',url:eurlex_html(eu_doc.eu_1169_consolidated)+'#art_21'}
    : {basis:'싱가포르 식품규정 5(4)(b)',url:source_urls.sg_food_regulations+'?ProvIds=pr5-'};
  const valid=saved===undefined||!!saved&&typeof saved==='object'&&!Array.isArray(saved);
  let malformed=!valid;
  for(const index of component_order(product.components)){
    function visit(items:Ingredient[],parent:string){
      items.forEach((item,i)=>{
        const path=parent?parent+'.'+(i+1):String(i+1);
        const id=index+'_'+path;
        const label=refs[index].label+' · '+path+' '+item.name;
        const entry=valid&&saved&&Object.hasOwn(saved,id)?saved[id]:undefined;
        const value={name:typeof entry?.name==='string'?entry.name:'',allergens:typeof entry?.allergens==='string'?entry.allergens:''};
        if(entry!==undefined&&(!entry||entry.name!==value.name||entry.allergens!==value.allergens))malformed=true;
        const submitted=value.name.trim()!==''||value.allergens.trim()!=='';
        if(submitted)values[id]=value;
        const children=item.children??[];
        const compound=!!children.length||potential_compound.test(normalize(item.name+' '+(item.name_en??'')).replace(/([가-힣])\s+(?=[가-힣])/g,'$1'));
        const registered_allergens=[...new Set(contained([item]))];
        fields.push({id,label,registered:item.name,registered_allergens,compound,value});
        if(item.name_en&&glossary_match(item.name,item.name_en,'sg')?.conflict)
          errors.push(label+' · 등록 한글 원료명과 영문명('+item.name_en+')이 다릅니다. 원료 규격서와 제품 관리를 대조하세요.');
        if(parent&&allergen_status_unconfirmed(item))
          errors.push(label+' · 하위 원료의 알레르기가 미확인입니다. 상위 원료와 별도로 제품 관리에서 확인하세요.');
        if(value.name.trim()&&!same_ingredient_name(item.name.trim(),value.name.trim()))
          errors.push(label+' · 규격서 원료명('+value.name.trim()+')이 등록값과 다릅니다. 같은 수출용 배합인지 확인하고 원자료를 정정하세요.');
        if(value.allergens.trim()){
          const list=value.allergens.trim()==='없음'?[]:value.allergens.split(/[,，·/;\n]/).map(s=>s.trim()).filter(Boolean);
          if((!list.length&&value.allergens.trim()!=='없음')||list.includes('없음')||
            JSON.stringify(allergen_set(list))!==JSON.stringify(allergen_set(registered_allergens)))
            errors.push(label+' · 하위 원료 포함 규격서 알레르기와 등록값이 다릅니다. 직접 함유 성분과 시설 혼입을 구분해 확인하세요.');
        }
        if(compound||submitted){
          checks.push({id:'source_'+id,row:'ingredients',title:label+' · 규격서 대조',
            label:(compound&&!children.length?'하위 원료가 등록되지 않았습니다. ':'')+
              '현행 수출용 규격서의 원료명·하위 구성·직접 함유 알레르기를 확인했습니다.'+
              (/간장|발효추출물/.test(item.name)?' 밀·대두 사용 여부를 공급자 자료에서 확인했습니다.':''),...basis});
        }
        visit(children,path);
      });
    }
    visit(product.components[index].ingredients,'');
  }
  if(valid&&saved&&Object.keys(saved).some(id=>!fields.some(f=>f.id===id)))malformed=true;
  if(malformed)errors.push(invalid);
  const signature=fields.filter(f=>f.compound||Object.hasOwn(values,f.id))
    .map(f=>[f.id,f.label,f.registered_allergens,f.value.name,f.value.allergens]);
  return {fields,values,checks,errors,malformed,signature};
}
