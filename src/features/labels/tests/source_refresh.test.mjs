import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {refresh_source} from '../services/source_refresh.ts';
import {accept_source_row,reconcile_source} from '../services/source_reconcile.ts';
import {edit_draft,restored_entry} from '../services/label_generator.ts';
import {with_product_terms,carry_production} from '../services/workspace_state.ts';
import {packaging_evidence} from '../services/packaging_evidence.ts';

const product={source:{code:'demo',item_id:'1',updated_at:'a'},components:[{name:'가상',ingredients:[],animal_ingredient:'있음'}],fields:[]};
const newer={...product,source:{...product.source,updated_at:'b'}};
test('동일 응답만 저장·출력 가능, 제품 교체·수정·조회 실패·늦은 응답 구별',async()=>{
  const run=read=>refresh_source(product,read,()=>true);
  assert.equal((await run(async()=>structuredClone(product))).kind,'same');
  assert.equal((await run(async()=>newer)).kind,'changed');
  assert.equal((await run(async()=>({source:{...product.source,item_id:'2'}}))).kind,'different_product');
  assert.equal((await run(async()=>{throw new Error('offline')})).kind,'failed');
  for(const reply of [newer,product]){
    let current=true;
    const deferred=Promise.withResolvers();
    const result=refresh_source(product,()=>deferred.promise,()=>current);
    current=false;
    deferred.resolve(reply);
    assert.equal((await result).kind,'stale');
  }
});
for(const country of ['fr','sg']){
  test(country+' 원자료 변경 시 수기 문구와 대조 근거를 남기고 가림·반올림·확인 및 분석값 해제',()=>{
    const input={country_answers_source:JSON.stringify(product.source),country_answers:{
      checked:['vegan_source'],scope:'old',packaging_claims:'VEGAN',packaging_review:{registered_removed:true,reference:'가상 판본'},
      nutrition_evidence:{document:'가상 분석서',edition:'A',steps:{kcal:'5'}},assay:{sugar_g:'5'},
      facts:{preparation:{state:'water',document:'가상 실측표',prepared_g:'190'}},
      ingredient_references:{a:{name:'가상',allergens:'우유'}}}};
    const refreshed=with_product_terms(input,newer);
    const a=refreshed.country_answers;
    assert.equal(refreshed.source_recheck,true);
    assert.equal(a.packaging_claims,'VEGAN');
    assert.deepEqual(a.packaging_review,{reference:'가상 판본'});
    assert.deepEqual(a.nutrition_evidence,{document:'가상 분석서',edition:'A'});
    assert.equal(a.ingredient_references.a.name,'가상');
    assert.equal(a.checked??a.scope??a.assay,undefined);
    assert.equal(a.facts,undefined);
    assert.match(refreshed.previous_source_notes.join(),/가상 실측표.*190 g.*당류 5 g/);
    assert.equal(carry_production(refreshed,'outer').previous_source_notes,undefined);
    assert.match(packaging_evidence(country,newer,[],a.packaging_claims,a.packaging_review).errors.join(),/충돌/);
    assert.equal(carry_production(refreshed,'outer').source_recheck,undefined);
    assert.deepEqual(input.country_answers.checked,['vegan_source']);
  });
  for(const pinned of [true,false])test(country+' 원본 복원·재수정은 해당 줄의 충돌만 해소, 개별 수정 보존 pinned='+pinned,()=>{
    const make=v=>({source_signature:v,key:'A',country,pack:'unit',edited:false,
      rows:['product_name','ingredients','storage'].map(key=>({key,text:key==='storage'?'keep':key+v,status:'candidate'}))});
    let original=make('a');
    let draft=edit_draft(edit_draft(edit_draft(original,'product_name','custom'),'ingredients','custom'),'storage','cool');
    const review=(v='b')=>reconcile_source(original,draft,make(v),make(v),undefined);
    assert.deepEqual(review().conflicts.map(x=>x.key),['product_name','ingredients']);
    original=accept_source_row(original,review(),'product_name');
    draft=restored_entry(draft,original,'product_name',{pinned,carry_edited:false});
    assert.equal(review().draft.rows[0].text,'product_nameb');
    assert.deepEqual(review().conflicts.map(x=>x.key),['ingredients']);
    original=accept_source_row(original,review(),'ingredients');
    draft=edit_draft(draft,'ingredients','revised');
    assert.deepEqual(review().conflicts,[]);
    assert.equal(review().draft.rows[2].text,'cool');
    assert.deepEqual(review('c').conflicts.map(x=>x.key),['ingredients']);
  });
}
test('최종 저장과 임시저장 및 실규격 출력 모두 조회 결과를 기다린다',()=>{
  const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
  const save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('await run_save'));
  const print=ws.slice(ws.indexOf('async function print_actual'),ws.indexOf('void export_pdf_exact(part'));
  assert.match(save,/if\(!await verify_latest\(\)\)return/);
  assert.match(print,/!await verify_latest\(\)\)return/);
  assert.match(ws,/else void read_product\(work.product_code\)/);
});
