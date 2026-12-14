import type { ProductResponse, nutrient_keys } from '../adapters/product_validator';
import type { ClaimRow } from './claim_terms';

type Nutrient = typeof nutrient_keys[number];
type Values = Record<Nutrient, number | null>;
type Unit = 'g' | 'mL';
type Serving = { serving_size:number|null; legacy_per_serving:Partial<Values>|null };
type Reference = Serving & { reference_errors:string[] };

export const reference_labels = {
  sugar_g:'당류', sodium_mg:'나트륨', protein_g:'단백질', carb_g:'탄수화물', fat_g:'지방',
  sat_fat_g:'포화지방', trans_fat_g:'트랜스지방', fiber_g:'식이섬유', cholesterol_mg:'콜레스테롤', kcal:'열량',
} as const satisfies Record<Nutrient,string>;
export const reference_unit=(key:Nutrient)=>key==='kcal'?'kcal':key.endsWith('_mg')?'mg':'g';
const keys=Object.keys(reference_labels) as Nutrient[];
const valid=(value:unknown):value is number=>typeof value==='number' && Number.isFinite(value) && value>=0;
const object=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);
const show=(value:number)=>Number(value.toPrecision(12)).toString();
// 화면은 유효숫자 12자리로 안내한다. 100g / 3회처럼 순환하는 값은 같은 안내값으로 입력해도
// 판정에는 입력용 문자열 대신 나눗셈 원값을 사용한다.
export const display_serving=(value?:number|null)=>value==null?null:Number(show(value));
// 표시 반올림과 법령상 허용 오차를 추정하지 않는다. 이진 부동소수점의 계산 오차만 배제한다.
const same=(a:number,b:number)=>Number.isFinite(a) && Number.isFinite(b) &&
  Math.abs(a-b)<=Number.EPSILON*16*Math.max(1,Math.abs(a),Math.abs(b));
const base_amount=(num:string,unit:string,expected:Unit)=>{
  const value=Number(num)*(['kg','l'].includes(unit)?1000:1);
  return valid(value)&&value>0&&(['ml','l'].includes(unit)===(expected==='mL'))?value:null;
};

// 제품 관리가 저장하는 자유 형식의 표시 기준 중 기준량이 하나로 정해지는 경우만 대조한다.
// 1컵(110g)은 110g당으로 읽고, 1컵을 임의로 1회 제공량 또는 한 포장으로 간주하지 않는다.
function label_basis(raw:string, unit:Unit, total:number, serving:number|null) {
  const normalized=raw.normalize('NFKC').toLowerCase();
  if(/\d\s+\d/.test(normalized))return {amount:null,whole:false,portion:false};
  const text=normalized.replace(/\s+/g,'').replace(/(?:당|기준)$/,'');
  const prefix=text.match(/^(총내용량|총중량|제품전체|perpack(?:age)?|1회(?:제공량|분량|분)?|per(?:serving|portion)|servingsize|\d+(?:개|컵|봉|팩|인분|포|조각)|per|pour|\/)/)?.[0]??'';
  const whole=/^(총내용량|총중량|제품전체|perpack(?:age)?)$/.test(prefix);
  const portion=/^(1회.*|perserving|perportion|servingsize)$/.test(prefix);
  const rest=text.slice(prefix.length);
  const measure=rest.startsWith('(')&&rest.endsWith(')')?rest.slice(1,-1):rest;
  const pair=measure.match(/^(\d+(?:\.\d+)?|\.\d+)(kg|g|ml|l)$/);
  const amount=pair?base_amount(pair[1],pair[2],unit):!rest?(whole?total:portion?serving:null):null;
  return {amount,whole,portion};
}

// 제품 관리의 중간 계산값(total)은 소수 둘째 자리까지 반올림되어 있다.
// 기존 API에 제공 횟수가 없을 때는 입력한 제공량과 1회 영양값이 함께 성립할 수 있는지 대조한다.
function serving_conflict(total:Values, per_serving:Partial<Values>, count:number, legacy=false) {
  return keys.find(key=>{
    const supplied=per_serving[key], value=total[key];
    if (value==null) return supplied!=null;
    if (!valid(supplied)) return !legacy;
    return !same(Math.round(value/count*100)/100,supplied);
  });
}

export function nutrition_reference(source:ProductResponse, total:Values, unrounded:Values, weight:number, unit:Unit):Reference {
  const reference_errors:string[]=[];
  const count=source.servings_per_pack;
  const per_serving=source.nutrition.perServing as Partial<Values>|undefined;
  let serving_size:number|null=null;
  if (count!=null) {
    if (!valid(count)||!count||!Number.isFinite(weight/count)) {
      reference_errors.push('제품 관리에서 포장당 제공 횟수를 확인하세요.');
    } else {
      serving_size=weight/count;
      const key=serving_conflict(total,per_serving??{},count);
      if(key) reference_errors.push('제품 관리 1회 영양정보의 '+reference_labels[key]+' 값이 합계와 맞지 않습니다. 포장당 제공 횟수와 구성품 자료를 확인하세요.');
    }
  }
  const measure=source.serving_measure;
  if(measure){
    if(measure.unit!==unit || (serving_size!=null&&!same(measure.value,serving_size))) {
      reference_errors.push('제품 관리에서 1회 제공량('+show(measure.value)+' '+measure.unit+')과 총 내용량·포장당 제공 횟수를 대조하세요.');
    } else if(serving_size==null) serving_size=measure.value;
  }
  const legacy_per_serving=count==null && per_serving && keys.some(k=>valid(per_serving[k]))?per_serving:null;
  const result=()=>({reference_errors,serving_size,legacy_per_serving});
  const field=source.fields?.find(f=>f.key==='product.label_nutrition');
  if(!field || (field.raw==null&&!field.value&&field.status!=='confirmed'))return result();
  const raw=field.raw;
  if(!field.usable || field.status!=='confirmed' || !object(raw) || typeof raw.basis!=='string' ||
    !object(raw.values) || !Object.keys(raw.values).length) {
    reference_errors.push('제품 관리에서 완제품 표시 영양정보의 기준과 수치를 확인하고 확인됨으로 저장하세요.');
    return result();
  }
  const {amount,whole,portion}=label_basis(raw.basis,unit,weight,serving_size);
  if(amount==null) {
    reference_errors.push('완제품 표시 영양정보 기준을 대조할 수 없습니다. 제품 관리에서 조제 전 기준량과 단위('+unit+')를 명시하세요.');
    return result();
  }
  if(whole&&!same(amount,weight)) reference_errors.push('제품 관리에서 완제품 표시 영양정보의 총 내용량과 등록 내용량('+show(weight)+' '+unit+')을 대조하세요.');
  if(portion){
    if((serving_size!=null&&!same(amount,serving_size)) ||
      (legacy_per_serving&&serving_conflict(total,legacy_per_serving,weight/amount,true))){
      reference_errors.push('제품 관리에서 완제품 표시 영양정보의 1회 제공량과 포장당 제공 횟수를 대조하세요.');
    } else if(serving_size==null) serving_size=amount;
  }
  for(const [key,value] of Object.entries(raw.values)){
    if(!Object.hasOwn(reference_labels,key)||!valid(value)){
      reference_errors.push('제품 관리에서 완제품 표시 영양정보의 항목과 수치 형식을 확인하세요.');
      break;
    }
    const k=key as Nutrient;
    const raw_value=unrounded[k];
    const calc=valid(raw_value)?raw_value*amount/100:null;
    if(valid(calc)&&same(calc,value)) continue;
    const suffix=' '+reference_unit(k);
    reference_errors.push('완제품 '+show(amount)+' '+unit+'당 '+reference_labels[k]+' 표시값 '+show(value)+suffix+
      ' · 구성품 합산 '+(valid(calc)?show(calc)+suffix:'자료 없음')+' · 제품 관리에서 포장과 영양자료의 기준·반올림·원본을 대조하세요.');
  }
  return result();
}

// '단백질 10 g/1회'처럼 영양소 함량을 제공량으로 읽지 않는다. 표시된 제품 자체 수량만 비교한다.
// 파악할 수 없는 자연어·별도 포장 표시는 기존 수동 확인을 유지한다.
const serving_terms=String.raw`\b(?:(?:one|1|each)\s+(?:serving|portion)|(?:serving|portion)\s+size)\b|\bper\s+(?:serving|portion)(?=\s*\()|1\s*회\s*제공량`;
const daily_terms=String.raw`\b(?:recommended\s+)?daily\s+(?:intake|serving|portion|consumption|amount|dose)\b|1\s*일\s*(?:권장\s*)?섭취량`;
const measure=String.raw`([+-]?(?:\d+(?:[.,]\d+)?|\.\d+)(?:\s*(?:[-~–—]|to)\s*\d+(?:[.,]\d+)?)?)\s*(kg|ml|g|l)\b`;
const following=(terms:string)=>new RegExp('(?:'+terms+')\\s*(?:(?:is|of|equals)\\s*)?[:=(]?\\s*'+measure,'gi');
const printed={
  serving:[following(serving_terms),new RegExp('(?:^|[.;]\\s*|\\b(?:eat|consume|take)\\s+)'+measure+'\\s+(?:per|a)\\s+(?:serving|portion)\\b','gi')],
  daily:[following(daily_terms),new RegExp('(?:^|[.;]\\s*|\\b(?:eat|consume|take)\\s+)'+measure+'(?:\\s+(?:(?:per|a|each)\\s+day|daily)|\\s*/\\s*day)\\b','gi')],
};

export function portion_problem(
  kind:'serving'|'daily', entered:number, unit:Unit, rows:readonly ClaimRow[],
  review:Serving & {total:Values;weight_g:number|null;volume_ml:number|null},
) {
  const title=kind==='serving'?'1회 제공량':'1일 섭취량';
  if(kind==='serving'){
    if(review.serving_size!=null && !same(entered,review.serving_size) && entered!==display_serving(review.serving_size))
      return '제품 관리의 1회 제공량('+show(review.serving_size)+' '+unit+')과 입력값이 다릅니다. 포장당 제공 횟수와 표시를 확인하세요.';
    const weight=review.weight_g??review.volume_ml;
    if(weight && review.legacy_per_serving && serving_conflict(review.total,review.legacy_per_serving,weight/entered,true))
      return '입력한 1회 제공량과 제품 관리의 1회 영양정보가 일치하지 않습니다. 포장당 제공 횟수를 확인하세요.';
  }
  for(const row of rows) {
    if(!['instructions','precaution','product_name','net_weight','unit_quantity','storage'].includes(row.key))continue;
    const text=(row.text??'').normalize('NFKC').toLowerCase();
    for(const re of printed[kind])for(const match of text.matchAll(re)){
      const amount=base_amount(match[1],match[2],unit);
      const tail=text.slice(match.index+match[0].length);
      if(/^\s*(?:[-~–—]|to)\s*\d/.test(tail))return title+' 표시 범위를 입력한 단일 기준량과 비교할 수 없습니다. 표시 문구를 확인하세요.';
      if(amount===null || !same(amount,entered))return title+' 표시 문구('+match[1]+' '+match[2]+')와 대조값('+show(entered)+' '+unit+')의 수치와 단위를 확인하세요.';
    }
  }
  return null;
}
