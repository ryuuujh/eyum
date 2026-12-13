// 12/9 발견 사항 59 보완: 화면과 같은 경로(생산분 검토 → 출력 모델의 검토 그룹 → 라벨 검토 결과 → 최종 저장 차단)로 LOT 생략 조건 미충족이 "라벨 검토 결과"에 뜨는지 확인한다. 모의 입력만 사용.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,required_missing} from '../services/workspace_state.ts';
import {review_production,apply_production,lot_omission_problem} from '../services/label_output.ts';
import {label_review_result,production_input_errors} from '../services/review_display.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {ctx} from './helpers/work_fixture.mjs';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const input=(p,c,k,over={})=>({...empty_production(p,c,k),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',manufactured_enabled:false,manufactured_at:entry(''),expiry_at:entry('2026-12-31'),expiry_manual:true,lot_enabled:false,lot:entry(''),
 local_parties:[{...empty_local_party(c),role:c==='fr'?'importer':'importer',name:entry('Importer'),address:entry('1 Road, City')}],...over});
// 화면과 같은 순서: review_production → apply_production → build_output → active_review(output.review) → label_review_result
const screen=(c,k,over)=>{
 const p=product(),a=ctx(p,c,k),inp=input(p,c,k,over),production=review_production(p,c,k,inp,'2026-12-09');
 const out=a.output(apply_production(a.original,production),production);
 const missing=required_missing(inp,'12개월',true);
 const result=label_review_result({evidence:out.evidence,review:out.review,missing_inputs:missing,missing_fields:[],rows:[],held_reasons:[],pack:k});
 return {out,result,missing,errors:production_input_errors(missing,out.review.groups.find(g=>g.id==='production').reasons,false)};
};
for(const k of ['unit','outer']){
 test(`SG ${k}: LOT 끄고 대체 표시 확인이 없으면 라벨 검토 결과(조치 필요)에 뜨고 최종 저장을 막는다 · 확인하면 사라진다`,()=>{
  const bad=screen('sg',k);
  assert.ok(bad.errors.some(x=>x.includes('LOT 번호 미입력')),bad.errors.join('|'));
  const item=bad.result.action.find(a=>a.id==='input_errors');assert.ok(item&&item.lines.some(x=>x.includes('싱가포르')&&x.includes('제4항(da)')),JSON.stringify(item));
  assert.ok(final_save_blockers({missing_inputs:bad.missing,result:bad.result}).some(b=>b.id==='input_errors'));
  const ok=screen('sg',k,{output_checks:{sg_lot_printed:true}});
  assert.ok(!ok.errors.some(x=>x.includes('로트')),ok.errors.join('|'));assert.ok(!ok.result.action.some(a=>a.lines.some(x=>x.includes('LOT 번호 미입력'))));
 });
 test(`FR ${k}: LOT 끄고 유효한 기한이 없으면 뜨고, 일·월이 있는 유효한 기한이면 뜨지 않는다`,()=>{
  const bad=screen('fr',k,{expiry_at:entry('2026-12')});
  assert.ok(bad.errors.some(x=>x.includes('LOT 번호 미입력')&&x.includes('프랑스')),bad.errors.join('|'));
  assert.ok(bad.result.action.some(a=>a.id==='input_errors'));
  const ok=screen('fr',k);
  assert.ok(!ok.errors.some(x=>x.includes('로트')),ok.errors.join('|'));
 });
}
test('FR: 기한이 비어 있어 빨간 칸(기한)이 있어도 LOT 생략 불가 사유는 따로 표시된다(12/9 변경: 기한 빈칸과 LOT 요건은 다른 원인)',()=>{
 const s=screen('fr','unit',{expiry_at:entry('')});
 assert.ok(s.missing.includes('기한'));
 assert.ok(s.errors.some(x=>x.includes('LOT 번호 미입력')&&x.includes('프랑스')),s.errors.join('|'));
 assert.ok(s.result.action.some(a=>a.id==='input_errors'&&a.lines.some(x=>x.includes('LOT 번호 미입력'))));
 assert.ok(final_save_blockers({missing_inputs:s.missing,result:s.result}).some(b=>b.id==='input_errors'));
});

// 12/9 보완(박진혁 지적): 새로고침 직후 기본 상태(생산분 식별자 없음·제조일·LOT 꺼짐)에서도 LOT 경고가 라벨 검토 결과에 떠야 한다.
// 이전에는 review_production이 식별자(batch_id·export_id)가 있어야 돌아서 기본 상태에는 LOT 사유가 만들어지지 않았다.
import {initial_production} from '../services/workspace_state.ts';
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k}: 새 생산분 기본 상태(식별자 없음)에서 LOT 경고가 라벨 검토 결과에 뜨고 최종 저장을 막는다`,()=>{
 const p=product(),inp={...initial_production(p,c,k),date_type:product_date_type(p)??'use_by'};
 assert.equal(inp.batch_id,'');assert.equal(inp.lot_enabled,false);
 const problem=lot_omission_problem(p,c,inp,'2026-12-09');
 assert.ok(problem&&problem.startsWith('LOT 번호 미입력'),String(problem));
 const missing=required_missing(inp,'12개월',true);
 const result=label_review_result({evidence:null,review:null,missing_inputs:missing,missing_fields:[],rows:[],held_reasons:[],extra_input_errors:[problem]});
 const item=result.action.find(a=>a.id==='input_errors');assert.ok(item&&item.lines.includes(problem));
 assert.ok(final_save_blockers({missing_inputs:missing,result}).some(b=>b.id==='input_errors'));
 // 충족하면 없음: FR=유효 기한, SG=포장 식별 표시 확인 / LOT를 켜면 없음
 // 2026-12-10(레퍼런스 대조): FR은 EU 기한 종류(DDM·DLC)를 골라야 기한 줄이 나오므로 그 전에는 LOT 생략도 불가.
 const ok=c==='fr'?{...inp,expiry_at:entry('2026-12-31'),output_checks:{fr_date_ddm:true}}:{...inp,output_checks:{sg_lot_printed:true}};
 assert.equal(lot_omission_problem(p,c,ok,'2026-12-09'),null);
 if(c==='fr')assert.ok(lot_omission_problem(p,c,{...ok,output_checks:{}},'2026-12-09'),'기한 종류 미선택이면 LOT 생략 불가');
 assert.equal(lot_omission_problem(p,c,{...inp,lot_enabled:true},'2026-12-09'),null);
});
test('화면 연결(소스): 기본 상태 LOT 경고를 라벨 검토 결과와 저장 제한이 같은 기준으로 쓴다',()=>{
 const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
 assert.ok(ws.includes('lot_omission_problem(selected,country_code,context)')&&ws.includes('const extra_errors=[...(lot_problem?[lot_problem]:[]),...check_problems]')&&ws.includes('extra_input_errors:extra_errors')/*2026-12-10(2단계): 출력 전 확인 사유와 함께 묶음*/);
 assert.ok(ws.includes('...extra_errors])]'),'저장 제한(save_blocked)에도 합침');
});
