import type { review_nutrition } from './nutrition_review';
import type { LabelCountry } from './label_generator';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { claim_parts, find_claims, type ClaimRow } from './claim_terms.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { available_carbs, nutrition_energy } from './nutrition_label.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { source_urls } from './source_urls.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { display_serving, portion_problem } from './nutrition_reference.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { preparation, type Preparation } from './nutrition_preparation.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { energy_gap } from './nutrition_integrity.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { missing_reference } from './evidence_reference.ts';

export type ClaimFacts = { type?: 'standard'|'meal'; low_energy_type?: 'beverage'|'spread'|'other'; serving?: string; daily?: string;
  preparation?:Preparation; energy_document?:string };
export type CountryCheck = { id:string; title:string; label:string; basis:string; url:string; row:string };
type Review = ReturnType<typeof review_nutrition>;
type Value = number | null | undefined;
const valid = (n: Value): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const amount = (s?: string) => {
  const n = typeof s === 'string' && /^(?:\d+|\d*\.\d+)$/.test(s.trim()) ? Number(s) : null;
  return valid(n) && n > 0 ? n : null;
};
const show = (n:number) => Number(n.toPrecision(12)).toString();
// 부동소수점 연산 오차만 제거한다. 표시용 반올림이나 영양표 허용 오차를 강조 한도에 적용하지 않는다.
const exceeds = (x:number, max:number) => x-max > Number.EPSILON*16*Math.max(1,Math.abs(x),Math.abs(max));
export const claims_guide = {
  fr:source_urls.ec_nutrition_claims,
  sg:source_urls.hpb_nutrition_labelling,
};
const eu_health = source_urls.ec_health_claims;
const sg_9b = source_urls.sg_food_regulations+'?ProvIds=pr9B-';

// EU 1924/2006 부속서 및 SG HPB Guide Appendix I(25~38쪽), 식품규정 9B.
// 포장 전체·제조공정·최종 조제 상태를 알 수 없는 사항은 직접 확인하도록 남긴다.
export function nutrition_claims(country: LabelCountry, rows: readonly ClaimRow[], n:Review, facts:ClaimFacts={}, original='') {
  const directions=[original,...rows.filter(r=>r.key==='instructions').map(r=>r.text)].join('\n');
  const claims=find_claims(claim_parts(rows).direct);
  const prep=preparation(country,n,facts.preparation,directions,claims.size>0);
  const source=n.unrounded;
  const energy=source?nutrition_energy(country,n):null;
  const gap=energy_gap(source?.kcal,energy?.kcal,n.basis);
  // 영양표와 분석자료는 판매 상태로 유지한다. 물만 첨가한 고형식의 강조용 사본만 환산한다.
  const scale=(v:number|null)=>valid(v)?v*prep.factor:v;
  const data:Review=prep.factor===1||!source?n:{...n,
    unrounded:Object.fromEntries(Object.entries(source).map(([k,v])=>[k,scale(v)])) as Review['unrounded'],
    alcohol_g:scale(n.alcohol_g),organic_acid_g:scale(n.organic_acid_g)};
  const review=assess(country,rows,data,facts);
  review.errors.push(...prep.errors);
  review.checks.push(...prep.checks);
  let need_document=false;
  if(gap){
    const other=claims.size?assess(country,rows,data,facts,gap.registered*prep.factor):null;
    // 등록 열량을 대입했을 때 저열량·단백질 비중 등 수치 판정이 달라지면 작은 차이도 담당자가 임의 해제할 수 없다.
    const flipped=other&&JSON.stringify(other.decisions)!==JSON.stringify(review.decisions);
    if(gap.blocked||flipped)review.errors.push(gap.text+(flipped?' 영양 강조 판정이 달라집니다.':'')+' 원자료와 산식을 수정하거나 별도 검토하세요.');
    else if(!gap.rounded){
      need_document=true;
      if(typeof facts.energy_document!=='string'||facts.energy_document.length>160||missing_reference(facts.energy_document))
        review.errors.push('등록 열량과 환산 열량의 차이를 설명하는 자료와 산식을 입력하세요.');
      review.checks.push({id:'energy_basis',row:'nutrition',title:'열량 산식 대조',
        label:gap.text+' 기준량과 산식, 식이섬유·유기산 등의 환산 근거를 대조했습니다.',basis:review.basis,url:review.guide});
    }
  }
  if(prep.errors.length||gap?.blocked||review.errors.some(e=>e.includes('영양 강조 판정이 달라집니다')))review.comparisons=[];
  return {...review,prep,gap,need_document};
}
function assess(country: LabelCountry, rows: readonly ClaimRow[], n:Review, facts:ClaimFacts, registered?:number) {
  const {direct:text,ambiguous}=claim_parts(rows), claims=find_claims(text), sg=country==='sg';
  const has=claims.has.bind(claims);
  const errors:string[]=[], checks:CountryCheck[]=[], comparisons:string[]=[];
  const guide=claims_guide[country], basis=sg?'HPB 영양표시 가이드 부록 I':'EU 1924/2006 부속서';
  const check=(id:string,title:string,label:string,reference=basis,url:string=guide) => checks.push({id,title,label,basis:reference,url,row:'nutrition'});
  const meal_question=sg&&(has('free_sugar')||has('free_fat'));
  // SG에서 1회분 무열량 조건을 충족해도 별도 저열량 표시는 식품 유형별 기준량으로 검사한다.
  const energy_question=sg&&has('low_energy');
  const daily_question=sg&&(has('source_protein')||has('high_protein')||has('source_energy')||has('high_energy'));
  let serving_question=meal_question&&facts.type==='meal';
  const decisions:boolean[]=[];
  const result=()=>({errors:[...new Set(errors)],checks,comparisons,decisions,meal_question,energy_question,serving_question,daily_question,registered_serving:display_serving(n.serving_size),guide,basis});
  // 영양 강조를 하지 않아도 등록한 1회량과 명시적으로 표시한 제공량이 다르면 검토한다.
  if (sg && n.serving_size!=null) {
    const problem=portion_problem('serving',n.serving_size,n.basis==='100mL'?'mL':'g',rows,n);
    if(problem)errors.push(problem);
  }
  if(find_claims(ambiguous).size)check('claim_context','표시 대상 구분','원재료·조리 예시·부정 표현을 대조했습니다. 완제품 강조에 해당하면 문구를 명확히 분리해 다시 검토하세요.');
  if (!claims.size) return result();
  if (has('disease')) errors.push('질병의 예방·치료를 직접 주장하는 문구를 삭제하거나 허용된 표현으로 수정하세요. '+(sg?'(식품규정 9)':'(EU 1169/2011 제7조)'));
  if (has('health')) check('health','건강 강조 허용 범위','허용 목록의 문구·성분과 섭취 조건, 필요한 주의사항 및 증빙을 원문과 대조했습니다.',
    sg?'싱가포르 식품규정 9·9A·9B':'EU 1924/2006 제10조와 허용 목록',sg?guide:eu_health);
  if (has('comparison')) check('comparison','비교 영양 강조','비교 대상과 같은 양 기준의 증빙, 영양소별 감소·증가율, 비교 문구와 부가 조건을 검토했습니다.');
  if (has('other')||has('micronutrients')) check('special_claim','개별 영양 강조 요건','별도 기준이 필요한 영양소·지수의 허용 조건과 시험 자료, 필수 영양표 항목과 표시 위치를 확인했습니다.');
  if(sg&&has('micronutrients'))errors.push('강조한 비타민·무기질 등의 함량을 표시할 별도 영양정보 양식이 필요합니다. (식품규정 8A)');
  if(sg&&/\d+\s*%\s*(?:sodium|salt|cholesterol) free\b/.test(text))
    errors.push('소금·나트륨·콜레스테롤의 무함유 비율을 백분율로 표현하면 오인 우려가 있습니다. HPB 가이드에 맞게 수정하세요.');
  const ingredients=rows.find(r=>r.key==='ingredients')?.text?.normalize('NFC').toLowerCase()??'';
  const added=/(?:^|[,;:(\[])\s*(?:sugar|cane sugar|glucose syrup|sucrose|sucre|sucre de canne|sirop de glucose|saccharose|설탕|백설탕|포도당시럽)\s*(?=\d|[,;:().\]]|$)/u.test(ingredients);
  if (has('added_sugar')||has('unsweetened')) {
    if (added) errors.push('당류 무첨가 문구와 원재료 목록의 설탕·시럽 표시가 서로 다릅니다. 제조 배합과 표시를 대조하세요.');
    check('added_sugar','당류 무첨가·무가당 표시',sg
      ? '꿀·맥아 등 유리당이 있는 원료를 포함해 제조 중 첨가한 원료를 확인했습니다. Unsweetened는 감미료·당알코올도 확인했습니다.'
      : '첨가 단당·이당류와 감미 목적의 원료가 없고 자연 유래 당류가 있으면 해당 안내 문구를 검토했습니다.');
  }
  if (has('added_sodium')) check('added_sodium','나트륨·소금 무첨가','소금과 나트륨 화합물, 복합 원료에 첨가된 나트륨까지 배합 기록을 대조했습니다.');
  if (has('added_trans')) check('added_trans','트랜스지방 무첨가','제조 중 첨가한 원료 자체에 들어 있는 트랜스지방까지 대조했습니다.');
  if (!sg && (has('low_carbs')||has('source_carbs')||has('low_protein')||has('free_trans')||has('added_trans')||has('free_cholesterol')||has('low_cholesterol')||has('source_energy')||has('high_energy')||has('unsweetened')))
    check('eu_claim_list','유럽 허용 강조 확인','허용 목록에 없는 독립적인 영양 강조를 제거하고 허용 표현과 동등한 의미인지 확인했습니다.');
  const numeric=[...claims].some(key=>!['disease','health','comparison','other','micronutrients','added_sugar','unsweetened','added_trans'].includes(key));
  if (!numeric) return result();
  if (n.basis==='mixed'||n.reasons?.length||n.differences?.length||!n.unrounded) {
    errors.push('영양 강조 기준량 또는 원자료 불일치 · 제품 관리의 영양 수치와 질량·부피 기준을 확인하세요.');
    return result();
  }
  const v=n.unrounded, liquid=n.basis==='100mL', unit=liquid?'mL':'g', per=liquid?'100 mL':'100 g';
  const energy_values=nutrition_energy(country,n), kcal=registered??energy_values?.kcal, serving=amount(facts.serving), daily=amount(facts.daily);
  const compare=(name:string,value:Value,limit:number,label:string,op:'≤'|'≥'|'<'|'>'='≤')=>{
    if (!valid(value)) {errors.push(name+' 강조를 확인할 수 없습니다. '+label+' 기준 원자료가 필요합니다.');return;}
    const fail=op==='≤'?exceeds(value,limit):op==='≥'?exceeds(limit,value):op==='>'?!exceeds(value,limit):!exceeds(limit,value);
    decisions.push(!fail);
    const line=name+' '+show(value)+' '+label+' · 기준 '+op+' '+limit+' '+label;
    if(fail)errors.push(line+' · 강조 문구 또는 원자료를 확인하세요.');
    else comparisons.push(line);
  };
  if (meal_question && facts.type!=='standard' && facts.type!=='meal') errors.push('무당류·무지방 표시의 적용 기준을 고르세요. 일반 식품과 한 끼 대용 제품의 기준이 다릅니다.');
  const portion=(name:string,value:Value,limit:number,op:'≤'|'≥'='≤',measure='g')=>{
    serving_question=true;
    if (!serving) {errors.push(name+' 강조의 1회 제공량('+unit+')을 입력하세요.');return;}
    const problem=portion_problem('serving',serving,unit,rows,n);
    if(problem){errors.push(problem);return;}
    compare(name,valid(value)?value*(n.serving_size??serving)/100:null,limit,measure+'/1회',op);
  };
  const free=(name:string,value:Value,limit:number)=>{
    if (meal_question&&facts.type==='meal') portion(name,value,0.5);
    else if (!meal_question||facts.type==='standard') compare(name,value,limit,'g/'+per);
  };
  if(has('free_sugar')) {
    free('당류',v.sugar_g,0.5);
    if (/\b(?<![.,])0(?: ?[g%])? ?(?:de )?(?:sugars?|sucres?)\b/.test(text)&&v.sugar_g!==0)
      check('literal_zero','당류 0 표시','무당류 강조의 허용 한도와 별도로 0 g·0%라는 수치 자체와 표시 단위의 근거를 확인했습니다.');
  }
  if(!sg && /\d+\s*%\s*(?:fat free|sans (?:graisses?|matieres? grasses?))\b/.test(text))
    errors.push('EU 부속서에서 금지한 백분율 무지방 강조 문구를 삭제하세요.');
  if(has('free_fat')) free('지방',v.fat_g,sg?0.15:0.5);
  if(has('low_sugar')){
    const limit=liquid?2.5:5;
    if(sg&&valid(v.sugar_g)&&exceeds(v.sugar_g,limit)) portion('당류',v.sugar_g,2);
    else compare('당류',v.sugar_g,limit,'g/'+per);
  }
  if(has('low_fat')){
    const skim=!sg&&liquid&&/\b(?:lait demi ecreme|semi skimmed milk)\b/.test(text);
    compare('지방',v.fat_g,liquid?(skim?1.8:1.5):3,'g/'+per);
    if(skim) check('semi_skimmed','부분 탈지유 예외','제품 자체가 부분 탈지유에 해당하고 성분 자료가 해당 기준을 충족합니다.');
  }
  if(has('free_sodium')||has('low_sodium')||(!sg&&has('added_sodium'))){
    const very=/\b(?:very low|tres faible)\b/.test(text);
    if(liquid&&(sg||has('free_sodium'))) errors.push('나트륨 강조는 100 g 기준 자료가 필요합니다. 100 mL 값을 질량으로 대체할 수 없습니다.');
    else compare('나트륨',v.sodium_mg,has('free_sodium')?5:very?40:120,'mg/'+per);
    if(!sg&&liquid) check('water_rule','음용수 적용 제외 확인','음용수의 별도 한도와 천연 광천수의 적용 범위, 매우 낮은 나트륨 강조 제한을 확인했습니다.');
  }
  const sum=valid(v.sat_fat_g)&&valid(v.trans_fat_g)?v.sat_fat_g+v.trans_fat_g:null;
  if(has('low_sat')||(sg&&(has('low_cholesterol')||has('free_cholesterol')&&v.cholesterol_mg!==0))){
    compare('포화지방과 트랜스지방 합',sum,liquid?0.75:1.5,'g/'+per);
    if(valid(sum)&&valid(kcal)&&kcal>0)compare('포화지방·트랜스지방 열량 비중(10% 이하)',sum*900/kcal,10,'%');
    else if(sum!==0)errors.push('포화지방 강조의 열량 비중 확인 자료가 필요합니다.');
  }
  if(has('free_sat')){
    if(!sg)compare('포화지방과 트랜스지방 합',sum,0.1,'g/'+per);
    else if(liquid)errors.push('포화지방 무함유는 100 g 기준 자료가 필요합니다.');
    else {
      compare('포화지방',v.sat_fat_g,0.5,'g/100 g');
      const trans=v.trans_fat_g===0?0:valid(v.trans_fat_g)&&valid(v.fat_g)&&v.fat_g>0?v.trans_fat_g*100/v.fat_g:null;
      compare('지방 중 트랜스지방',trans,1,'%');
    }
  }
  if(sg&&(has('free_trans')||has('free_cholesterol'))){
    if(liquid)errors.push('트랜스지방·콜레스테롤 무함유는 100 g 기준 자료가 필요합니다.');
    else {
      if(has('free_trans'))compare('트랜스지방',v.trans_fat_g,0.5,'g/100 g','<');
      if(has('free_cholesterol')){
        compare('콜레스테롤',v.cholesterol_mg,5,'mg/100 g','<');
        check('plant_only','콜레스테롤 무함유','식물성 원료만 썼다면 0 mg/100 g, 그 외에는 저포화지방 조건까지 충족함을 확인했습니다.');
      }
    }
  }
  if(sg&&has('low_cholesterol'))compare('콜레스테롤',v.cholesterol_mg,liquid?10:20,'mg/'+per);
  if(has('source_fibre')||has('high_fibre')){
    const high=has('high_fibre'),limit=high?6:3;
    if ((sg||!liquid)&&valid(v.fiber_g)&&!exceeds(limit,v.fiber_g)) compare('식이섬유',v.fiber_g,limit,'g/'+per,'≥');
    else if(valid(v.fiber_g)&&valid(kcal)&&kcal>0&&!exceeds(limit/2,100*v.fiber_g/kcal)) compare('식이섬유',100*v.fiber_g/kcal,limit/2,'g/100 kcal','≥');
    else if(sg&&high)portion('식이섬유',v.fiber_g,4,'≥');
    else errors.push('식이섬유 강조는 '+limit+' g/'+(sg?per:'100 g')+' 또는 '+limit/2+' g/100 kcal 이상을 입증해야 합니다.');
  }
  if(sg&&(has('source_carbs')||has('low_carbs'))){
    const carbs=available_carbs(v);
    if(has('source_carbs')){
      if(liquid)errors.push('탄수화물 공급원 표시는 100 g 기준 자료가 필요합니다.');
      else compare('가용 탄수화물',carbs,10,'g/100 g','>');
    }
    if(has('low_carbs')){
      if(liquid||valid(carbs)&&exceeds(carbs,10))portion('가용 탄수화물',carbs,2);
      else compare('가용 탄수화물',carbs,10,'g/100 g');
    }
  }
  if(sg&&has('low_protein'))compare('단백질 열량 비중',valid(kcal)&&kcal>0&&valid(v.protein_g)?v.protein_g*400/kcal:null,5,'%','<');
  if(has('high_protein')||has('source_protein')){
    compare('단백질 열량 비중',valid(kcal)&&kcal>0&&valid(v.protein_g)?v.protein_g*400/kcal:null,has('high_protein')?20:12,'%','≥');
  }
  if(sg&&has('source_energy'))portion('열량',kcal,100,'≥','kcal');
  if(sg&&has('high_energy')){
    compare('열량',kcal,liquid?80:300,'kcal/'+per,'≥');
    check('high_energy','고열량 강조 유형','스포츠 보충 목적의 특수 조제 식품 또는 영양 요건을 갖춘 식사대용식으로 허용되는 제품임을 확인했습니다.');
  }
  if(daily_question){
    const problem=daily&&portion_problem('daily',daily,unit,rows,n);
    if(!daily)errors.push('제품에 표시하는 1일 권장 섭취량('+unit+')을 확인하세요.');
    else if(problem)errors.push(problem);
    else {
      if(has('source_energy')||has('high_energy'))compare('열량',valid(kcal)?kcal*daily/100:null,300,'kcal/일','≥');
      if(has('high_protein')||has('source_protein'))compare('단백질',valid(v.protein_g)?v.protein_g*daily/100:null,10,'g/일','≥');
    }
    check('daily_label','1일 섭취량 표시','제품에 1일 섭취량과 영양정보 패널이 표시되고 입력한 1일분과 일치합니다.','싱가포르 식품규정 9B(1)·(2)',sg_9b);
  }
  if(has('free_energy')||has('low_energy')){
    if(!sg && (liquid||!has('free_energy'))){
      compare('열량',kcal,has('free_energy')?4:liquid?20:40,'kcal/'+per);
      compare('열량',energy_values?.kj,has('free_energy')?17:liquid?80:170,'kJ/'+per);
    }
    else if(sg&&has('free_energy')){
      if(valid(kcal)&&exceeds(kcal,1))portion('열량',kcal,5,'≤','kcal');
      else compare('열량',kcal,1,'kcal/'+per);
    } else if(!sg)errors.push('무열량 표시는 100 mL 기준 자료가 필요합니다. 별도 기준인 탁상용 감미료는 지원하지 않습니다.');
    if(energy_question){
      const type=facts.low_energy_type;
      if(!type||!['beverage','spread','other'].includes(type))errors.push('저열량 강조의 적용 식품 유형을 선택하세요.');
      else if((type==='beverage')!==liquid)errors.push('저열량 강조의 기준 단위가 맞지 않습니다. 음료는 100 mL, 그 외 식품은 100 g 자료가 필요합니다.');
      else compare('열량',kcal,type==='beverage'?8:type==='spread'?100:50,'kcal/'+per);
    }
  }
  if(serving_question)check('serving_label','1회 제공량 근거','표시된 1회 제공량과 제품 조제 방법, 이에 따른 영양정보 표기 조건을 확인했습니다.');
  check('claim_basis','강조 기준량 확인','계산에 사용한 제품 상태(조제 전후), 식품 유형, 표시 단위와 분석자료가 실제 판매 문구에 적용됩니다.');
  return result();
}
