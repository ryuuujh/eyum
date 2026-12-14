import type { LabelDraft } from './label_generator';
import type { ProductionInput } from './label_output';
import type { OutputCheckId } from './output_checks';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { check_row_keys } from './output_checks.ts';

type Rows = LabelDraft['rows'];
type State = NonNullable<ProductionInput['output_checks']>;
export type CheckContext = { source:string; signatures:Partial<Record<OutputCheckId,string>> };

// 생산분과 원자료는 별도로 비교한다. 적용 여부를 바꾸는 문구까지 포함하되,
// 한 줄을 수정했다고 다른 모든 줄과 포장에 대한 확인까지 취소하지 않는다.
const claims = ['product_name','ingredients','allergens','precaution','instructions','storage'];
const dependencies:Partial<Record<OutputCheckId,string[]>> = {
  fr_prohibited_claims:claims, sg_prohibited_claims:claims,
  fr_quid:['product_name','ingredients'], fr_primary_origin:['origin','product_name','ingredients'],
  organic_terms:['product_name','ingredients','precaution'],
  additive_statements:['product_name','ingredients','precaution'],
  fr_allergen_emphasis:['ingredients','allergens'], sg_allergen_list:['ingredients','allergens'],
  fr_quick_frozen:['product_name','storage'], sg_drained_weight:['product_name','net_weight'],
  sg_date_mark:['storage','product_name'], sg_date_standard:['storage','product_name'],
};

function keys_for(id:OutputCheckId) {
  const row=check_row_keys[id];
  if (row==='nutrition') return claims;
  // 날짜·LOT 보류 조건은 생산분에 따르며, 라벨에 생성된 날짜 문구가 선택값에 역으로 영향을 주지 않는다.
  return dependencies[id]??(row && row!=='expiry_date' && row!=='lot'?[row]:[]);
}

function signature(id:OutputCheckId,rows:Rows):string {
  return JSON.stringify(keys_for(id).map(key=>{
    const row=rows.find(r=>r.key===key);
    return row?[row.text,row.emphasis?.map(range=>[range.start,range.end])]:null;
  }));
}

// 서명은 화면에서만 보관한다. 저장본은 당시 생산분 원자료와 최종 초안으로 복원한다.
export function restored_check_context(state:State,source:string,rows:Rows):CheckContext {
  const signatures:CheckContext['signatures']={};
  for(const id of Object.keys(state) as OutputCheckId[]) if(state[id])signatures[id]=signature(id,rows);
  return {source,signatures};
}

export function bind_check(input:ProductionInput,state:State,id:OutputCheckId,source:string,rows:Rows):ProductionInput {
  const signatures=input.check_context?.source===source?{...input.check_context.signatures}:{};
  if(state[id])signatures[id]=signature(id,rows);
  else delete signatures[id];
  return {...input,output_checks:state,check_context:{source,signatures}};
}

export function current_checks(input:ProductionInput,rows:Rows):ProductionInput {
  if(!input.output_checks||!input.check_context)return input;
  const state=input.output_checks;
  let copy: State | undefined;
  for(const id of Object.keys(state) as OutputCheckId[]){
    if(state[id]&&input.check_context.signatures[id]!==signature(id,rows)){
      copy??={...state};
      delete copy[id];
    }
  }
  return copy?{...input,output_checks:copy}:input;
}

// 직접 수정 후 복원해도 수정 전 확인이 저절로 살아나지 않게 한다.
export function invalidate_edit(input:ProductionInput,key:string):ProductionInput {
  const state={...input.output_checks};
  for(const id of Object.keys(state) as OutputCheckId[]){
    const linked=key==='packaging_claims' && (check_row_keys[id]==='nutrition'||
      ['sg_prohibited_claims','fr_prohibited_claims','organic_terms','gluten_free_claim','fr_quid'].includes(id));
    if(linked||keys_for(id).includes(key))delete state[id];
  }
  const next={...input,output_checks:state};
  if (next.country_answers) next.country_answers={...next.country_answers,scope:undefined,checked:undefined};
  return next;
}
