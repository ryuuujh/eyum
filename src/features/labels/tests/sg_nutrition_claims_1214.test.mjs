import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks, output_check_problems, pick_output_check, sg_nip_required_reasons } from '../services/output_checks.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { sg_required_nutrients, sg_claim_problems } from '../services/sg_nutrients.ts';
const values={sugar_g:null,fiber_g:1,carb_g:20,protein_g:4,fat_g:1,sat_fat_g:null,trans_fat_g:null,sodium_mg:400,cholesterol_mg:null};
const base={basis:'100g',reasons:[],differences:[],per100g:values,salt_g_reference:1};
const duty={sg_nip_duty_yes:true};
const checks=output_checks('sg','unit',{sg_nutrition_held:false,sg_nip_duty_yes:true});
const reasons=checks.filter(c=>c.group==='sg_nutrients');
const pick=(state,key,on=true)=>pick_output_check(checks,state,key,on);

test('복수 강조와 Nutri-Grade의 중복 필수 항목을 합치고 이전 선택은 새 의무 판정에 적용하지 않음',()=>{
  const s={...duty,sg_claim_beverage:true,sg_claim_sugar:true,sg_claim_sodium:true};
  assert.deepEqual(sg_required_nutrients(s).sort(),['sat_fat_g','sodium_mg','sugar_g']);
  assert.deepEqual(sg_required_nutrients({...s,sg_nip_duty_none:true}),[]);
  assert.deepEqual(sg_required_nutrients({sg_claim_sugar:true}),[]);
  assert.deepEqual(sg_required_nutrients(undefined),[]);
  const n=review_nutrition_label(base,'sg','unit',sg_required_nutrients(s));
  assert.match(n.label_held_reasons.join(),/포화지방.*당류/);
});

test('영문 강조가 있는 저장본은 패널 생략·기본 4종 선택으로 누락을 우회할 수 없음',()=>{
  for(const text of ['Sugar-free sauce','NO ADDED SUGAR','Low‑sugar','Zero sugars']){
    const rows=[{key:'product_name',text}];
    for(const state of [{sg_nip_duty_none:true,sg_nip_not_required:true},{...duty,sg_claim_basic:true}]){
      assert.match(sg_claim_problems(state,rows).join(),/당류/);
    }
    assert.deepEqual(sg_claim_problems({...duty,sg_claim_sugar:true},rows),[]);
  }
  const rows=[{key:'precaution',text:'Low sodium / high in fibre / trans fat free'}];
  assert.match(sg_claim_problems(duty,rows).join(),/나트륨.*식이섬유.*트랜스지방/);
  assert.deepEqual(sg_claim_problems({...duty,sg_claim_sodium:true,sg_claim_fibre:true,sg_claim_trans_fat:true},rows),[]);
  assert.deepEqual(sg_claim_problems({},[{key:'nutrition',text:'Sugar free'}, {key:'ingredients',text:'Sugar, salt, protein'}]),[]);
});

test('SG 표시 의무가 있으면 강조 영양소를 모두 선택하며 없음과 상호 배타',()=>{
  assert.ok(reasons.length>1);
  assert.equal(output_check_problems(reasons,duty).length,1);
  const both=pick(pick(pick(duty,'sg_claim_basic'),'sg_claim_sugar'),'sg_claim_sat_fat');
  assert.equal(both.sg_claim_basic,false);
  assert.ok(both.sg_claim_sugar&&both.sg_claim_sat_fat);
  assert.deepEqual(output_check_problems(reasons,both),[]);
  assert.ok(output_check_problems(reasons,{...both,sg_claim_basic:true}).length);
  assert.equal(pick(both,'sg_claim_basic').sg_claim_sugar,false);
  assert.equal(pick(both,'sg_nip_duty_none').sg_claim_sugar,false);
  assert.ok(output_check_problems(reasons,pick(duty,'sg_claim_other')).length);
});

test('Sugar-free 강조 시 당류 미입력은 숨기지 않고 표시·최종 저장 보류, 확인한 0은 허용',()=>{
  const n=review_nutrition_label(base,'sg','unit',['sugar_g']);
  assert.equal(n.display_ready,false);
  assert.equal(n.rows.find(r=>r.key==='sugar_g')?.value,null);
  assert.match(sg_nip_required_reasons(duty,n.label_held_reasons).join(),/당류/);
  assert.ok(!n.rows.some(r=>r.key==='cholesterol_mg'));
  const ok=review_nutrition_label({...base,per100g:{...values,sugar_g:0}},'sg','unit',['sugar_g']);
  assert.equal(ok.display_ready,true);
  assert.match(ok.rows.find(r=>r.key==='sugar_g').value,/^0/);
  assert.equal(review_nutrition_label(base,'sg','unit').display_ready,true);
});
test('중복 선택한 추가 항목과 식용 유지 트랜스지방 값을 요구하고 입력 시 표시',()=>{
  const n=review_nutrition_label(base,'sg','outer',['sat_fat_g','trans_fat_g']);
  assert.match(n.label_held_reasons.join(),/포화지방.*트랜스지방/);
  const ok=review_nutrition_label({...base,per100g:{...values,trans_fat_g:1}},'sg','outer',['trans_fat_g']);
  assert.match(ok.rows.find(r=>r.key==='trans_fat_g').value,/^1/);
});
