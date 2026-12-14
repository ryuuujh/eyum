import type { review_nutrition } from './nutrition_review';
import type { LabelCountry } from './label_generator';
import type { CountryCheck } from './nutrition_claims';
// @ts-expect-error -- Node 직접 실행용 확장자
import { missing_reference } from './evidence_reference.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';

export type Preparation = {
  state?:'unchanged'|'water'|'other'|'sold';
  prepared_g?:string;
  instructions?:string;
  document?:string;
};
type Review = ReturnType<typeof review_nutrition>;
const text=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max?v:'';
const has_water=/(?:\b(?:water|eau)\b|끓는\s*물|물(?:을|과|에|\s*\d))/iu;
const needs_cooking=/(?:\b(?:add|pour|mix|cook|boil|microwave|bake|fry|heat|reheat|dilute|ajout\w*|mélang\w*|vers\w*|cuire|cuisson|chauff\w*|dilue\w*|micro-ondes)\b|조리|가열|희석|전자레인지|끓이|넣고)/iu;
// 원재료가 더해지거나 국물을 버리는 조리는 무게만으로 환산할 수 없다.
const discarded=/(?<!\p{L})(?:drain|strain|discard (?:the )?water|[ée]goutt\p{L}*|jeter l.eau)(?!\p{L})|물(?:을)?\s*버리|물기(?:를)?\s*빼/iu;
const additions=/\b(?:milk|butter|broth|oil|sugar|lait|beurre|bouillon|huile|sucre)\b|우유|버터|육수|식용유|설탕/iu;
// 한 포장이 한 번 분량이고 물 투입량이 하나로 명시된 경우에 한해 자리수 오입력을 검출한다.
// 물 1 mL를 약 1 g으로 보는 내부 대조이며 조리 후 중량이나 법정 허용차로 사용하지 않는다.
function single_water_ml(directions:string) {
  const volumes=new Set<number>();
  for(const line of directions.normalize('NFKC').split('\n')){
    if(!has_water.test(line))continue;
    const found=[...line.matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)(?![a-z])/gi)];
    if(found.length>1||/\d\s*[-~–]\s*\d/.test(line))return null;
    if(found.length){
      const [,amount,unit]=found[0];
      volumes.add(Number(amount.replace(',','.'))*({ml:1,cl:10,l:1000}[unit.toLowerCase()]??1));
    }
  }
  return volumes.size===1?[...volumes][0]:null;
}
export function preparation(country:LabelCountry,n:Review,raw:Preparation|undefined,directions:string,applicable:boolean) {
  const fr=country==='fr';
  const state=raw?.state;
  const instructions=text(raw?.instructions,180),document=text(raw?.document,160),prepared_g=text(raw?.prepared_g,16);
  const errors:string[]=[],checks:CountryCheck[]=[];
  const water=has_water.test(directions);
  const active=applicable&&Boolean(state||water||needs_cooking.test(directions));
  const can_scale=fr&&water&&!discarded.test(directions)&&!additions.test(directions)&&n.basis==='100g'&&!!n.weight_g;
  const signature=[state,prepared_g,instructions,document,directions,n.weight_g];
  const result=(factor=1)=>({active,errors,checks,water,can_scale,signature,factor,source_g:n.weight_g});
  if(!active)return result();
  if((fr&&state!=='unchanged'&&state!=='water')||(!fr&&state!=='sold')){
    errors.push(state==='other'?'다른 원료가 추가되거나 영양소가 손실되는 조제 방식은 별도 완제품 분석과 표시 검토가 필요합니다.':'영양 강조에 적용할 조제 상태와 근거를 확인하세요.');
    return result();
  }
  if(missing_reference(instructions)||missing_reference(document))
    errors.push('제조사의 조리 조건과 영양 강조 기준량을 확인한 자료를 모두 입력하세요.');
  if(fr&&state==='unchanged'&&water)errors.push('물 사용 지시가 있습니다. 물 첨가 후 실측 기준이나 별도 검토를 선택하세요.');
  let factor=1;
  if(state==='water'){
    const weight=/^(?:\d+|\d*\.\d+)$/.test(prepared_g.trim())?Number(prepared_g):0;
    const water_ml=n.serving_size===n.weight_g?single_water_ml(directions):null;
    if(!can_scale||!n.weight_g||discarded.test(instructions)||additions.test(instructions))errors.push('물만 추가하는 고형식과 판매 시 질량을 확인할 수 없어 조리 후 기준을 계산하지 않습니다.');
    else if(!Number.isFinite(weight)||weight<=n.weight_g)errors.push('조리 후 실측 중량은 판매 상태 한 포장 전체 중량보다 커야 합니다.');
    else if(water_ml&&weight>n.weight_g+water_ml+1e-8)
      errors.push('조리 후 실측 중량이 한 포장 '+n.weight_g+' g과 조리 지시의 물 '+water_ml+' mL를 합친 예상 중량보다 큽니다. 용기 무게와 조리 단위를 확인하세요.');
    else factor=n.weight_g/weight;
  }
  if(errors.length)return result();
  checks.push({id:'preparation_basis',row:'nutrition',title:'영양 강조 조제 상태',
    label:state==='water'?'물만 추가하고 영양소 손실 없이 한 포장을 전량 섭취하는 고형식입니다. 조리 후 내용물만 실측했습니다.':
      fr?'제조사 지시대로 조리한 식품의 구성과 기준량이 판매 상태와 같습니다.':'해당 강조의 HPB 적용 조건과 판매 상태 기준량을 원본과 대조했습니다.',
    basis:fr?'EU 1924/2006 제5조 제3항':'HPB 영양표시 안내',
    url:fr?eurlex_html(eu_doc.eu_1924)+'#art_5':source_urls.hpb_nutrition_labelling});
  return result(factor);
}
