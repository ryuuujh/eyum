import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { label_review_result } from '../services/review_display.ts';
import { final_save_blockers } from '../services/final_save_gate.ts';
import { actual_print_gate } from '../services/actual_print_gate.ts';
import { review_production } from '../services/label_output.ts';
import { initial_production, with_product_terms, carry_production } from '../services/workspace_state.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { gluten_free_claim } from '../services/output_checks.ts';
import { review_targets } from '../services/law_change_review.ts';

function sample(sugar_g=0.5){
  return {
    country:'sg',pack:'unit',product:{source:{item_id:'demo'},components:[],manufacturing_country:'KR'},
    rows:[{key:'product_name',text:'Sugar-free sauce'},{key:'origin',title:'Country of origin',text:'Korea'}],
    nutrients:{basis:'100g',unrounded:{sugar_g},reasons:[],differences:[]},
    input:{output_checks:{sg_nip_duty_yes:true,sg_claim_sugar:true},country_answers:{facts:{type:'standard'}}}
  };
}
function approve(x){
  for (const check of country_review(x).checks) x.input.country_answers=confirm_country_check(country_review(x),check.id,true);
  return country_review(x);
}
function can_print(r){
  const result=label_review_result({missing_inputs:[],missing_fields:[],held_reasons:[],rows:[],pack:'unit',extra_input_errors:r.problems});
  const blockers=final_save_blockers({missing_inputs:[],result});
  return actual_print_gate({country:r.country,signed_in:true,content_blockers:blockers.map(b=>b.title),
    dimensions_confirmed:true,fit_ok:true,min_x_height_mm:2,largest_surface_cm2:null,part:'all',split:null,
    reviewer:'QA',legal_check_confirmed:true}).allowed;
}

test('SG 추가 확인은 최종 저장·출력에 연결되고 확인으로 수치 위반을 해제할 수 없다',()=>{
  const x=sample();
  const before=country_review(x);
  assert.ok(before.checks.some(c=>c.id==='sg_origin_evidence'));
  assert.ok(before.checks.some(c=>c.id==='claim_basis'));
  assert.ok(before.checks.every(c=>c.url.startsWith('https://') && c.basis));
  assert.equal(can_print(before),false);
  const ready=approve(x);
  assert.deepEqual(ready.problems,[]);
  assert.equal(can_print(ready),true);
  const bad=approve(sample(2));
  assert.equal(bad.checked.length,bad.checks.length);
  assert.match(bad.errors.join(),/당류 2/);
  assert.equal(can_print(bad),false);
  x.input.output_checks={sg_nip_duty_none:true};
  assert.equal(can_print(approve(x)),false);
});
test('제품 문구·영양값·기준량·포장 변경 및 잘못된 저장 형식은 확인을 승계하지 않는다',()=>{
  const x=sample();
  approve(x);
  for (const mutate of [
    x=>x.rows[0].text+=' extra',
    x=>x.rows[1].text='Singapore',
    x=>x.nutrients.unrounded.sugar_g=0.49,
    x=>x.input.country_answers.facts={type:'meal',serving:'100'},
    x=>x.pack='outer',
    x=>x.input.country_answers.checked='claim_basis',
  ]){
    const y=structuredClone(x);
    mutate(y);
    assert.deepEqual(country_review(y).checked,[]);
  }
  x.rows.push({key:'lot',text:'L123'});
  assert.deepEqual(country_review(x).problems,[]);
});
test('FR 경고 누락과 SG 우편함 주소는 국가별 검토에서 오류로 남는다',()=>{
  const fr=sample();
  fr.country='fr';
  fr.rows=[{key:'product_name',text:'Sauce avec édulcorant'},{key:'ingredients',text:'édulcorant : E951'}];
  const reviewed=approve(fr);
  assert.match(reviewed.errors.join(),/페닐알라닌/);
  assert.equal(can_print(reviewed),false);
  const sg=sample();
  sg.rows.push({key:'importer',text:'Demo\nP.O. Box 12, Singapore'});
  assert.match(approve(sg).errors.join(),/우편함/);
});
test('생산분 JSON 복원 시 동일 원자료에서만 확인을 유지하고 다른 포장으로 넘기지 않는다',()=>{
  const p=map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
  const x=sample();
  x.product=p;
  x.input={...initial_production(p,'sg','unit'),...x.input,batch_id:'demo',export_id:'demo',country_answers_source:JSON.stringify(p.source)};
  approve(x);
  const saved=JSON.parse(JSON.stringify(review_production(p,'sg','unit',with_product_terms(x.input,p))));
  assert.equal(saved.input.country_answers_source,undefined);
  const loaded={...saved.input,country_answers_source:saved.source_signature};
  assert.deepEqual(country_review({...x,input:with_product_terms(loaded,p)}).problems,[]);
  assert.equal(carry_production(loaded,'outer').country_answers,undefined);
  const changed=structuredClone(p);
  changed.source.components[0].amount+=1;
  assert.equal(with_product_terms(loaded,changed).country_answers,undefined);
  assert.equal(review_production(changed,'sg','unit',loaded).input.country_answers,undefined);
  assert.ok(loaded.country_answers.checked.length>0);
});
test('글루텐 함유·저감 표시에 글루텐 무함유 시험 한도를 적용하지 않는다',()=>{
  assert.equal(gluten_free_claim(['Contains gluten','contient du gluten','글루텐 함유']),false);
  assert.equal(gluten_free_claim(['Gluten‑free']),true);
  for (const [country,text] of [['fr','Pâtes à très faible teneur en gluten'],['sg','Reduced gluten pasta']]){
    assert.equal(gluten_free_claim([text]),false);
    const r=country_review({...sample(),country,rows:[{key:'product_name',text}]});
    assert.ok(r.checks.some(c=>c.id==='reduced_gluten'&&c.label.includes('100 mg/kg')));
    assert.equal(can_print(r),false);
  }
});
test('법령 변경 검토 대상에 추가 분야와 근거만 포함한다',()=>{
  for (const country of ['fr','sg']){
    const targets=review_targets(country);
    for(const area of ['nutrition_claims','food_law','ingredient_law']){
      const check=targets.find(t=>t.id===country+'_'+area);
      assert.deepEqual(Object.keys(check).sort(),['basis','id','title']);
    }
    assert.equal(new Set(targets.map(t=>t.id)).size,targets.length);
  }
});
