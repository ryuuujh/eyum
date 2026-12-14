import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { business_day, expiry_review, party_field_problem, printed_expiry } from '../services/production_safety.ts';
import { actual_print_gate } from '../services/actual_print_gate.ts';
import { initial_production, with_product_terms, carry_production, required_missing } from '../services/workspace_state.ts';
import { review_production } from '../services/label_output.ts';
import { food_law } from '../services/food_law.ts';
import { bind_check, current_checks, invalidate_edit, restored_check_context } from '../services/check_context.ts';
import { pick_output_check, output_checks, sg_nip_omit } from '../services/output_checks.ts';
const p=map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const source=JSON.stringify(p.source);
const entry=value=>({value,confirmed:true});
function sample(country='fr'){
  const party={name:entry('Demo Foods'),address:entry(country==='sg'?'2 Demo Road, Singapore 123456':'1 rue Exemple, 75001 Paris, France'),country:country.toUpperCase(),role:'importer'};
  return {...initial_production(p,country,'unit'),batch_id:'batch',export_id:'export',local_parties:[party],lot:entry('demo'),lot_enabled:true,
    date_type:'use_by',expiry_at:entry('2026-12-14'),expiry_manual:true,output_checks:country==='fr'?{fr_date_dlc:true}:{}};
}
const print=(country,expiry,today)=>actual_print_gate({country,expiry,signed_in:true,content_blockers:[],
 dimensions_confirmed:true,fit_ok:true,min_x_height_mm:1.5,largest_surface_cm2:null,part:'all',split:null,reviewer:'demo',legal_check_confirmed:true},today);

test('한국 날짜가 바뀌면 당일에는 가능했던 소비기한 라벨도 출력 직전 보류한다',()=>{
  assert.equal(business_day(new Date('2026-12-14T14:59:59Z')),'2026-12-14');
  assert.equal(business_day(new Date('2026-12-14T15:00:00Z')),'2026-12-15');
  for(const country of ['sg','fr']){
    const input=sample(country);
    const expiry=printed_expiry(input);
    assert.equal(expiry_review(country,expiry,'2026-12-14'),null);
    assert.equal(print(country,expiry,'2026-12-14').allowed,true);
    const late=print(country,expiry,'2026-12-15');
    assert.equal(late.allowed,false);assert.match(late.blockers.join(),/소비기한.*2026-12-14/);
    assert.deepEqual(input.expiry_at,entry('2026-12-14'));
  }
});
test('FR 품질유지기한은 별도 경고, SG 표시 기한과 FR 소비기한은 보류한다',()=>{
  const best={date:'2026-12-01',use_by:false};
  const fr=print('fr',best,'2026-12-14');
  assert.equal(fr.allowed,true);assert.match(fr.notes.join(),/품질유지기한/);
  assert.equal(print('sg',best,'2026-12-14').allowed,false);
  assert.equal(printed_expiry({...sample(),date_type:'best_before'}).use_by,true);
  assert.equal(printed_expiry({...sample(),expiry_at:entry('')}),undefined);
});
test('주소 대체값과 연락처 단독은 필수 입력·생산분·라벨 문구에서 모두 거부한다',()=>{
  for(const country of ['sg','fr']){
    const input=sample(country);
    const review=()=>review_production(p,country,'unit',input);
    assert.ok(review().values.importer.includes('Demo Foods'));
    for(const value of ['N/A','ＴＢＤ','n.a.','미정','-','info@example.com','https://example.com','TEL: 1234 5678','N/A, Singapore']){
      input.local_parties[0].address=entry(value);
      assert.ok(required_missing(input,null,true).includes('현지 사업자 주소'),value);
      assert.equal(review().values.importer,'',value);
      assert.match(food_law(country,p,[{key:'operator',text:'Demo\n'+value}],'unit').errors.join(),/주소/,value);
    }
    input.local_parties[0].name=entry('TBC');
    assert.ok(required_missing(input,null,true).includes('현지 사업자 사업자명'));
  }
  assert.equal(party_field_problem('address','11 Demo Rd, Singapore 123456','sg'),null);
  assert.equal(party_field_problem('address','1 rue Démo, Paris, France','fr'),null);
});
test('수정한 원재료 공란을 부착용 인쇄까지 미루지 않고 국가별 오류로 표시한다',()=>{
  for(const country of ['fr','sg'])for(const text of ['','   ','N/A']){
    const r=food_law(country,p,[{key:'ingredients',text,status:'edited'}],'unit');
    assert.match(r.errors.join(),/원재료/);
  }
});
const rows=[{key:'product_name',text:'Sauce'},{key:'ingredients',text:'lait',emphasis:[{start:0,end:4}]},{key:'origin',text:'Corée du Sud'}];
function confirm(input,id){
  const checks=output_checks(input.country,'unit',{sg_nutrition_held:false,sg_nip_duty_none:true});
  return bind_check(input,pick_output_check(checks,input.output_checks,id,true),id,source,rows);
}
function confirmed(){
  return ['fr_date_dlc','food_name','fr_quid','fr_primary_origin','fr_allergen_emphasis','additive_statements'].reduce(confirm,sample());
}
test('문구와 강조가 달라지면 관련 기본 확인만 초기화하고 기존 입력은 바꾸지 않는다',()=>{
  const input=confirmed();
  const changed=structuredClone(rows);
  changed[1].emphasis=[];
  const revised=current_checks(input,changed);
  assert.equal(revised.output_checks.fr_allergen_emphasis,undefined);
  assert.equal(revised.output_checks.food_name,true);
  assert.equal(revised.output_checks.fr_date_dlc,true);
  const renamed=invalidate_edit(input,'product_name');
  assert.equal(renamed.output_checks.fr_quid,undefined);
  assert.equal(renamed.output_checks.fr_primary_origin,undefined);
  assert.equal(renamed.output_checks.food_name,undefined);
  assert.equal(renamed.output_checks.fr_allergen_emphasis,true);
  assert.equal(current_checks(renamed,rows).output_checks.food_name,undefined);
  assert.equal(input.output_checks.food_name,true);
});
test('제품 변경 시 확인을 승계하지 않으며 동일 제품의 저장본은 당시 문구로 확인을 복원한다',()=>{
  const input=confirmed();
  const saved=JSON.parse(JSON.stringify(review_production(p,'fr','unit',input)));
  assert.equal(saved.input.check_context,undefined);
  const loaded={...saved.input,check_context:restored_check_context(saved.input.output_checks,saved.source_signature,rows)};
  assert.deepEqual(current_checks(with_product_terms(loaded,p),rows).output_checks,input.output_checks);
  const newer=structuredClone(p);
  newer.source.components[0].amount+=1;
  assert.equal(with_product_terms(loaded,newer).output_checks,undefined);
  assert.equal(review_production(newer,'fr','unit',loaded).input.output_checks,undefined);
  assert.equal(loaded.output_checks.fr_quid,true);
});
test('SG 영양정보 생략 확인은 포장이 같아도 문구가 달라지면 무효다',()=>{
  const input=confirm(confirm(sample('sg'),'sg_nip_duty_none'),'sg_nip_not_required');
  const outer=carry_production(input,'outer');
  for (const item of [input,outer]){
    assert.equal(sg_nip_omit(current_checks(item,rows).output_checks),true);
    assert.equal(sg_nip_omit(current_checks(item,[...rows,{key:'precaution',text:'0 sugar'}]).output_checks),false);
  }
});
