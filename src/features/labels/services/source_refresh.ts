import type { MappedProduct } from '../adapters/product_api';
import type { ProductionInput } from './label_output';
// @ts-expect-error -- Node 직접 실행용 확장자
import { reference_labels, reference_unit } from './nutrition_reference.ts';

type RefreshResult = {kind:'same'|'failed'|'stale'|'different_product'} | {kind:'changed'; product:MappedProduct};

// 조회한 코드가 같아도 삭제 후 새 제품으로 등록됐으면 현재 작업에 덮어쓸 수 없다.
// 대기하는 사이 사용자 입력·화면·저장본이 바뀌면 이전 요청을 이어서 저장하거나 출력하지 않는다.
export async function refresh_source(
  current:MappedProduct, read:()=>Promise<MappedProduct>, is_current:()=>boolean,
):Promise<RefreshResult>{
  let product:MappedProduct;
  try{product=await read();}
  catch{return {kind:is_current()?'failed':'stale'};}
  if(!is_current())return {kind:'stale'};
  if(product.source.item_id!==current.source.item_id||product.source.code!==current.source.code)
    return {kind:'different_product'};
  return JSON.stringify(current.source)===JSON.stringify(product.source)?{kind:'same'}:{kind:'changed',product};
}

// 표시와 대조 원문은 유지한다. 가림·반올림 선택 및 기존 수치 판정은 새 제품에 승계하지 않는다.
export function recheck_country_inputs(input:ProductionInput,source:string):ProductionInput {
  const previous=input.country_answers;
  if(!previous||input.country_answers_source===source)return input;
  const next={...input};
  delete next.country_answers;
  delete next.country_answers_source;
  const packaging_claims=previous.packaging_claims;
  const reference=previous.packaging_review?.reference;
  const {edition,document}=previous.nutrition_evidence??{};
  const ingredient_references=previous.ingredient_references;
  // 이전 분석값과 조제 조건은 계산에 넣지 않고, 새 기준에 맞춰 다시 입력할 때 참고하도록 표시한다.
  const facts=previous.facts,prep=facts?.preparation;
  const notes:string[]=[];
  const note=(label:string,value:unknown,unit='')=>{
    if(typeof value==='string'&&value.trim())notes.push(label+' '+value+unit);
  };
  note('열량 근거',facts?.energy_document);
  note('제조사 조리 조건',prep?.instructions);
  note('조제 근거',prep?.document);
  note('조제 후 중량',prep?.prepared_g,' g');
  note('1회 제공량',facts?.serving);
  note('1일 섭취량',facts?.daily);
  for(const key of Object.keys(reference_labels) as (keyof typeof reference_labels)[]){
    note('분석값 '+reference_labels[key],previous.assay?.[key],' '+reference_unit(key));
  }
  if(notes.length){
    next.previous_source_notes=notes;
    next.source_recheck=true;
  }
  if(packaging_claims||reference||edition||document||Object.keys(ingredient_references??{}).length){
    next.country_answers={packaging_claims,packaging_review:{reference},nutrition_evidence:{edition,document},ingredient_references};
    next.country_answers_source=source;
    next.source_recheck=true;
  }
  return next;
}
