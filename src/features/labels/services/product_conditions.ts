import type { MappedProduct } from '../adapters/product_api';
import type { LabelCountry, LabelPack } from './label_generator';
import type { ProductionInput } from './label_output';
import type { CountryCheck } from './nutrition_claims';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { claim_text, find_claims } from './claim_terms.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { auto_expiry } from './workspace_state.ts';

type Rows = readonly {key:string; text:string}[];
const sg_law = (article:string) => source_urls.sg_food_regulations+'?ProvIds=pr'+article+'-';
const eu_law = eurlex_html(eu_doc.eu_1169_consolidated);
const clean = (s:string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const normalized_type = (s:string) => clean(s).replace(/[\s·ㆍ/]/g,'');
const oil_type = /^(?:식용유지류?|식물성유지류?|식용유|콩기름(?:\(대두유\))?|대두유|옥수수기름|옥배유|참기름|들기름|채종유|카놀라유|올리브유|해바라기유|해바라기씨유|미강유|팜유|야자유|혼합식용유|마가린|쇼트닝|기타식용유지)$/;
const drink_type = /^(?:음료류?|(?:기타|혼합|과채|과일|탄산|유산균|발효|인삼홍삼|인삼|홍삼|이온|커피|스포츠)음료류?|과채주스|주스|액상차|두유류?|가공두유|우유|가공유|유음료|식물성음료)$/;
const processed_food = /(?:떡류?|소스|조미식품|가공품|조리식품|섭취식품|간편식|면류|식육제품|유제품|유가공품|음료|주스|가공유|두부|반찬|김치)/;
const date_marked = /^(?:밀가루|마요네즈|요구르트|살균우유|두부|초콜릿|건포도|샐러드드레싱|식용유)$/;

// 개봉·해동 뒤 별도 보관법과 "냉동하지 마세요"는 미개봉 보관 온도가 아니다.
// 수치 범위만 있거나 판별이 모호하면 온도를 추측하지 않고 원문 대조를 요청한다.
function storage_modes(text:string) {
  const modes=new Set<string>();
  for(const sentence of text.split(/[.;!\n]/)){
    const phrase=clean(sentence);
    if(/after (?:opening|thawing|defrosting)|once (?:opened|thawed|defrosted)|apr[eè]s (?:l[' ]?)?(?:ouverture|d[eé]cong[eé]lation)|une fois (?:ouvert|d[eé]congel)/.test(phrase)) continue;
    const positive=phrase.replace(/\b(?:do not|never|don't)\s+(?:re)?(?:freeze|refrigerate|chill)\b|ne (?:pas|jamais) (?:re)?(?:congeler|r[eé]frig[eé]rer)/g,'');
    if(/\b(?:keep|store|remain) (?:deep )?frozen\b|(?:conserver|garder|maintenir) (?:au cong[eé]lateur|(?:surgel|congel)[eé])|^frozen$/.test(positive)) modes.add('냉동');
    if(/\b(?:refrigerate|keep chilled|keep refrigerated|store chilled|store refrigerated|in (?:a |the )?(?:fridge|refrigerator))\b|(?:au r[eé]frig[eé]rateur|conserver r[eé]frig[eé]r[eé])/.test(positive)) modes.add('냉장');
    if(/(?:keep|store) at (?:room|ambient) temperature|[àa] temp[eé]rature ambiante/.test(positive)) modes.add('상온');
  }
  return [...modes];
}

const sugars=/^(?:설탕|백설탕|흑설탕|갈색설탕|황설탕|원당|백당|정백당|자당|포도당|무수포도당|결정과당|과당|액상과당|물엿|맥아당|유당|포도당시럽|설탕시럽|(?:white |brown |cane |raw |invert )?sugar|sucrose|fructose|glucose|dextrose|maltose|lactose|(?:glucose|corn|sugar|high fructose corn) syrup|sucre(?: blanc| roux| de canne)?|saccharose|sirop de glucose)$/;
const sg_free_sugars=/^(?:벌꿀|꿀|맥아|맥아추출물|맥아엑기스|honey|malt|malt extract|miel|extrait de malt)$/;
const salt=/^(?:소금|정제소금|정제염|천일염|가공소금|식염|염화나트륨|(?:sea |table |refined |iodised |iodized )?salt|sodium chloride|sel(?: marin)?|chlorure de sodium)$/;
const sodium_compound=/나트륨$|^(?:monosodium glutamate|sodium (?:bicarbonate|citrate|benzoate|phosphate)|baking soda|glutamate monosodique)$/;
const sweetener=/^(?:감미료|아스파탐|아스파르탐|수크랄로스|아세설팜칼륨|스테비올배당체|에리스리톨|자일리톨|소르비톨|말티톨|aspartame|sucralose|xylitol|erythritol|sorbitol|maltitol|steviol glycosides|sweetener)$/;
function source_claim_errors(country:LabelCountry, product:MappedProduct, rows:Rows) {
  const claims=find_claims(claim_text(rows));
  const unsweet=country==='sg'&&claims.has('unsweetened');
  const no_sugar=claims.has('added_sugar')||unsweet;
  const no_salt=claims.has('added_sodium');
  const errors=new Set<string>();
  if(!no_sugar&&!no_salt) return [];
  const basis=country==='sg'?'HPB 영양표시 가이드 부록 I':'EU 1924/2006 부속서';
  function compare(terms:string[],path:string,role=''){
    const names=terms.map(n=>clean(n).replace(/\s*\d+(?:[.,]\d+)?\s*%\s*$/,'').replace(/(?<=[가-힣])\s+(?=[가-힣])/g,''));
    const matches=(p:RegExp)=>names.some(n=>p.test(n));
    const conflict=(claim:string)=>errors.add(claim+' 표시와 배합이 일치하지 않습니다. '+path+' 및 강조 문구를 확인하세요. ('+basis+')');
    if(no_sugar&&(matches(sugars)||country==='sg'&&matches(sg_free_sugars))) conflict(unsweet?'무가당':'당류 무첨가');
    if(unsweet&&(matches(sweetener)||/감미료|sweetener/i.test(role))) conflict('무가당');
    if(no_salt&&(matches(salt)||matches(sodium_compound))) conflict('소금·나트륨 무첨가');
  }
  function walk(items:MappedProduct['components'][number]['ingredients'],parent:string){
    for(const item of items) {
      const path=parent+' › '+item.name;
      compare([item.name,item.name_en??''],'등록 원료 '+path,item.additive_function??'');
      walk(item.children??[],path);
    }
  }
  for(const component of product.components)walk(component.ingredients,component.name);
  // 원재료에서 지운 성분은 원자료로, 수동으로 추가한 성분은 실제 표시명으로 각각 검사한다.
  for(const row of rows)if(row.key==='ingredients'){
    for(const term of row.text.split(/[,;:()[\]\n]/)){
      if(term.trim())compare([term.trim()],'표시 원료 '+term.trim());
    }
  }
  return [...errors];
}

export function product_conditions(country:LabelCountry, pack:LabelPack, product:MappedProduct, rows:Rows, input:ProductionInput){
  const errors=source_claim_errors(country,product,rows);
  const checks:CountryCheck[]=[];
  const field=(name:string)=>{
    const f=product.fields?.find(f=>f.key==='product.'+name&&f.usable&&f.status==='confirmed');
    return typeof f?.raw==='string'?f.raw.trim():'';
  };
  const type=normalized_type(field('food_type_kr')), storage=field('storage_condition');
  const value=(key:string)=>rows.find(r=>r.key===key)?.text.trim()??'';
  const state=input.output_checks, sg=country==='sg', unit=pack==='unit';
  const beverage_question=sg&&unit&&(drink_type.test(type)||state?.sg_claim_beverage===true||
    input.country_answers?.facts?.low_energy_type==='beverage'&&find_claims(claim_text(rows)).has('low_energy'));
  const beverage=beverage_question?input.country_answers?.beverage:undefined;
  const storage_text=value('storage');
  const use_by=state?.fr_date_dlc===true;
  const cold=storage==='냉장'||storage==='냉동';
  const made=input.manufactured_enabled!==false&&input.manufactured_at?.confirmed?input.manufactured_at.value:'';
  const manual_date=Boolean(input.expiry_at?.confirmed&&input.expiry_at.value?.trim()&&!auto_expiry(made,product.date_period));
  if(manual_date)checks.push({id:'manual_date',row:'expiry_date',title:'직접 입력한 기한 대조',
    label:'제조일이나 등록 기간으로 계산할 수 없어 생산 기록에서 이 생산분의 기한 '+input.expiry_at.value+'을 직접 확인했습니다.',
    basis:sg?'싱가포르 식품규정 10':'EU 1169/2011 제24조·부속서 X',url:sg?sg_law('10'):eu_law+'#anx_X'});
  if(storage_text&&['상온','냉장','냉동'].includes(storage)){
    const modes=storage_modes(storage_text);
    if(modes.length===1&&modes[0]!==storage)
      errors.push('등록된 보관 조건은 '+storage+'인데 표시 문구는 '+modes[0]+'입니다. 미개봉 상태의 보관 방법을 대조하세요.');
    else if(modes.length!==1&&cold)checks.push({id:'storage_temperature',row:'storage',title:'미개봉 보관 방법',
      label:'등록된 '+storage+' 조건과 표시 온도·기간이 일치하며 개봉 후 안내와 구분됩니다.',
      basis:sg?'싱가포르 식품규정 5(4)(fa)·10(3)':'EU 1169/2011 제25조',url:sg?sg_law('10'):eu_law+'#art_25'});
  }
  if(unit&&!storage_text&&((!sg&&(cold||use_by))||(sg&&storage==='냉장')))
    errors.push('미개봉 보관 조건을 입력하세요. '+(sg?'냉장 제품의 기한과 보관 조건을 대조하세요. (식품규정 10(3))':'특별 보관 조건과 소비기한 뒤의 보관법을 확인하세요. (EU 1169/2011 제25조·부속서 X)'));
  if(sg&&unit){
    const oil=oil_type.test(type);
    if(oil&&(!state?.sg_nip_duty_yes||state.sg_nip_duty_none||!state.sg_claim_trans_fat))
      errors.push('등록된 식용 유지 제품은 영양정보 패널 표시 의무와 트랜스지방 항목을 선택하세요. (식품규정 79(2))');
    if(state?.sg_date_standard===true){
      if(date_marked.test(type)||storage==='냉장'&&processed_food.test(type))
        errors.push('등록된 '+(storage==='냉장'?'냉장 ':'')+type+'의 기한은 3 mm 대상입니다. 기한 줄에서 표시 크기를 변경하세요. (식품규정 10(4)·제2부속표)');
      else if(storage==='냉장'||oil||!storage||!type)
        checks.push({id:'sg_date_exception',row:'expiry_date',title:'기한 일반 크기 적용 근거',
          label:'제2부속표의 품목과 냉장 보관 목적을 대조해 3 mm 대상에서 제외되는 근거를 확인했습니다.',
          basis:'싱가포르 식품규정 10(1)·(4) 및 제2부속표',url:sg_law('10')});
    }
    if(beverage_question){
      if(beverage==='covered'){
        if(!state?.sg_nip_duty_yes||state.sg_nip_duty_none||!state.sg_claim_beverage)
          errors.push('영양정보 패널에서 Nutri-Grade 음료의 당류와 포화지방 항목을 선택하세요. (식품규정 184C)');
        checks.push({id:'sg_beverage_grade',row:'nutrition',title:'포장 음료 등급과 표시',
          label:'바로 마시는 상태 또는 지시대로 조제한 상태의 등급을 검토했고 C·D 등급은 앞면 표시까지 대조했습니다.',
          basis:'싱가포르 식품규정 184B~D·제16부속표',url:sg_law('184D')});
      }else if(beverage==='excluded'){
        if(state?.sg_claim_beverage)errors.push('Nutri-Grade 적용 제외와 영양정보의 음료 대상 선택이 서로 다릅니다.');
        checks.push({id:'sg_beverage_exception',row:'nutrition',title:'음료의 적용 제외 근거',
          label:'제품 유형·조제 방식·판매 형태에 따른 적용 제외 근거를 대조하고 다른 영양표 의무도 확인했습니다.',
          basis:'싱가포르 식품규정 184A·184B',url:sg_law('184A')});
      }else errors.push('포장 음료의 Nutri-Grade 적용 여부를 확인하세요. 제외 여부를 자동으로 판단하지 않습니다.');
    }
  }
  if(!sg&&unit){
    if(/d[eé]congel[eé]e?s?\b|defrosted/i.test(value('product_name'))||/vendu[e]? d[eé]congel[eé]|sold defrosted/i.test(storage_text))
      checks.push({id:'fr_defrosted',row:'product_name',title:'해동 상태 판매와 식품명',
        label:'냉동 후 해동 상태로 판매하는 경우 식품명에 décongelé 표시를 확인했습니다. 생략 시 원료·기술상 필요·안전 및 품질 영향에 관한 예외 근거를 검토했습니다.',
        basis:'EU 1169/2011 부속서 VI A 2항',url:eu_law+'#anx_VI'});
    if(storage==='냉장'&&state?.fr_date_ddm===true)
      checks.push({id:'fr_chilled_date',row:'expiry_date',title:'냉장 식품의 품질유지기한 적용 근거',
        label:'보관 온도와 미생물 위험 평가 자료를 대조해 소비기한 대신 품질유지기한을 선택한 근거를 확인했습니다.',
        basis:'EU 1169/2011 제24조·부속서 X',url:eu_law+'#art_24'});
  }
  return {errors,checks,beverage_question,beverage,manual_date};
}
