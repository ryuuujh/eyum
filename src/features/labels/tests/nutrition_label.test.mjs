import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
import { eu_format, beverage_grade, review_nutrition_label } from '../services/nutrition_label.ts';
const input=()=>review_nutrition(map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8')))));
const good=()=>({...input(), reasons:[], differences:[], per100g:{kcal:200, fat_g:10.5,sat_fat_g:.15,carb_g:20,sugar_g:1.25,protein_g:3,sodium_mg:400,cholesterol_mg:null,fiber_g:0},salt_g_reference:1});
const drink=(patch={})=>({confirmed:true,basis:'100mL',sugar:1,saturated_fat:.7,substitute:false,lactose_declared:0,galactose_declared:0,...patch});
test('실제 API 영양표 값 보류',()=>{for(const c of ['fr','sg'])assert.ok(review_nutrition_label(input(),c,'unit').rows.every(r=>r.value===null));});
test('FR 7항목 순서 및 한국어 뜻',()=>{const r=review_nutrition_label(good(),'fr','unit');assert.deepEqual(r.rows.map(x=>x.key),['energy','fat_g','sat_fat_g','carb_g','sugar_g','protein_g','salt_g']);assert.ok(r.rows.every(x=>x.ko));assert.equal(r.rows[0].value,'200 kcal');assert.equal(r.display_ready,false);});
test('EU 반올림 경계 및 소금',()=>{assert.equal(eu_format('fat_g',10.5),'11 g');assert.equal(eu_format('sugar_g',.5),'<0,5 g');assert.equal(eu_format('sat_fat_g',.1),'<0,1 g');assert.equal(eu_format('salt_g',.0125),'<0,01 g');assert.equal(eu_format('salt_g',.125),'0,13 g');});
test('SG 일반 참고 양식 및 0과 누락',()=>{const r=review_nutrition_label(good(),'sg','unit');assert.equal(r.rows.length,9);assert.equal(r.rows.find(x=>x.key==='fiber_g').value,'0.0 g');assert.equal(r.rows.find(x=>x.key==='cholesterol_mg').value,null);assert.equal(r.grade,null);});
test('API 불일치 시 출력 보류',()=>assert.ok(review_nutrition_label({...good(),differences:['total.kcal']},'fr','unit').rows.every(r=>r.value===null)));
// 12/10(실제 팀 제품 검증 반영): 영양 수치는 제품 단위라 외박스도 개별포장과 같은 조건을 충족할 때만 같은 수치를 보여 준다. 새 수치 생성·확인 상태 승격 없음.
test('외박스 영양표: 같은 완제품의 확인된 수치만 개별포장과 같게 표시하고 적용 범위는 확인 필요로 남긴다',()=>{
 for(const c of ['fr','sg']){
  const unit=review_nutrition_label(good(),c,'unit'),outer=review_nutrition_label(good(),c,'outer');
  assert.deepEqual(outer.rows.map(r=>[r.key,r.value]),unit.rows.map(r=>[r.key,r.value]),c+': 외박스 수치는 개별포장과 동일(새 수치 없음)');
  assert.ok(outer.rows.some(r=>r.value!==null));
  assert.ok(outer.reasons.includes('외박스 용도 및 영양표 적용 범위 확인 필요'),'적용 범위는 계속 확인 필요');
  assert.equal(outer.display_ready,false,'표시 준비 상태로 올리지 않음');
  // 수치가 확인되지 않은 제품은 외박스에서도 비운다(임의 생성·재사용 금지)
  assert.ok(review_nutrition_label({...good(),differences:['total.kcal']},c,'outer').rows.every(r=>r.value===null),c+': 불일치 시 외박스도 보류');
 }
});
test('음료 기준 미확정 및 잘못된 공제 보류',()=>{assert.equal(beverage_grade(null),null);assert.equal(beverage_grade(drink({confirmed:false})),null);assert.equal(beverage_grade(drink({basis:'100g'})),null);assert.equal(beverage_grade(drink({lactose_declared:2})),null);});
test('Nutri-Grade 경계 및 감미료',()=>{assert.equal(beverage_grade(drink()).grade,'A');assert.equal(beverage_grade(drink({substitute:true})).grade,'B');assert.equal(beverage_grade(drink({sugar:5.05})).grade,'C');assert.equal(beverage_grade(drink({saturated_fat:2.81})).grade,'D');});
test('선언된 당류 공제 및 마크 후보',()=>{const r=beverage_grade(drink({sugar:8,lactose_declared:2}));assert.equal(r.grade,'C');assert.equal(r.sugar_percent,6);assert.equal(r.mark_candidate,true);});
test('원자료 불변 및 최종 출력 금지',()=>{const r=good(),before=structuredClone(r);assert.equal(review_nutrition_label(r,'sg','unit').display_ready,false);assert.deepEqual(r,before);});
