import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
import { eu_format, review_nutrition_label } from '../services/nutrition_label.ts';
const input=()=>review_nutrition(map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8')))));
const good=()=>({...input(), reasons:[], differences:[], per100g:{kcal:200, fat_g:10.5,sat_fat_g:.15,carb_g:20,sugar_g:1.25,protein_g:3,sodium_mg:400,cholesterol_mg:null,fiber_g:0},salt_g_reference:1});
test('실제 API 영양표 값 보류',()=>{for(const c of ['fr','sg'])assert.ok(review_nutrition_label(input(),c,'unit').rows.every(r=>r.value===null));});
// 2026-12-10: 부속서 XV 순서(식이섬유는 자발 표시, 단백질 앞) · 에너지는 부속서 XIV 재계산 37×10.5+17×20+17×3=779.5→780 kJ, 9×10.5+4×20+4×3=186.5→187 kcal(원자료 200 kcal 사용 안 함).
test('FR 8항목 순서 및 한국어 뜻',()=>{const r=review_nutrition_label(good(),'fr','unit');assert.deepEqual(r.rows.map(x=>x.key),['energy','fat_g','sat_fat_g','carb_g','sugar_g','fiber_g','protein_g','salt_g']);assert.ok(r.rows.every(x=>x.ko));assert.equal(r.rows[0].value,'780 kJ / 187 kcal');assert.equal(r.rows.find(x=>x.key==='fiber_g').value,'0 g');assert.equal(r.display_ready,false);});
test('FR·SG 탄수화물은 식이섬유를 뺀 값 · 식이섬유가 없으면 보류',()=>{const r=review_nutrition_label({...good(),per100g:{...good().per100g,fiber_g:2.5}},'fr','unit');assert.equal(r.rows.find(x=>x.key==='carb_g').value,'18 g','20−2,5=17,5 → 10 g 이상은 정수');const small=review_nutrition_label({...good(),per100g:{...good().per100g,carb_g:9,fiber_g:1.5,sugar_g:1}},'fr','unit');assert.equal(small.rows.find(x=>x.key==='carb_g').value,'7,5 g','9−1,5=7,5');for(const c of ['fr','sg']){const n=review_nutrition_label({...good(),per100g:{...good().per100g,fiber_g:null}},c,'unit');assert.ok(n.rows.every(x=>x.value===null));assert.ok(n.reasons.some(x=>x.includes('식이섬유 값 필요')),n.reasons.join('|'));}});
test('FR 폴리올·알코올 원재료가 있으면 EU 에너지 계산 보류',()=>{const n=review_nutrition_label({...good(),energy_unknown:['맛술(맛술)']},'fr','unit');assert.ok(n.rows.every(x=>x.value===null));assert.ok(n.reasons.some(x=>x.includes('폴리올·알코올')));});
test('EU 반올림 경계 및 소금',()=>{assert.equal(eu_format('fat_g',10.5),'11 g');assert.equal(eu_format('sugar_g',.5),'<0,5 g');assert.equal(eu_format('sat_fat_g',.1),'<0,1 g');assert.equal(eu_format('salt_g',.0125),'<0,01 g');assert.equal(eu_format('salt_g',.125),'0,13 g');});
// 2026-12-10: HPB 기본 목록 9종 순서는 유지하되, 1회 제공량·포장당 제공 횟수(HPB 가이드 3.2) 자료가 라벨 API에 없어 값을 보류한다.
test('SG 기본 목록 9종 · 제공량 자료 없으면 보류',()=>{const r=review_nutrition_label(good(),'sg','unit');assert.deepEqual(r.rows.map(x=>x.key),['energy','protein_g','fat_g','sat_fat_g','cholesterol_mg','carb_g','sugar_g','fiber_g','sodium_mg']);assert.ok(r.rows.every(x=>x.value===null));assert.ok(r.reasons.some(x=>x.includes('1회 제공량')));assert.equal(r.grade,null);});
// 2026-12-10(최유진): 영양표 보류 이유는 검토 결과 "조치 필요"에 보이도록 label_held_reasons로 따로 나온다(표시 가능하면 빈 목록).
test('영양표 보류 이유를 화면용으로 따로 돌려준다',()=>{assert.deepEqual(review_nutrition_label(good(),'fr','unit').label_held_reasons,[]);const sg=review_nutrition_label(good(),'sg','unit');assert.ok(sg.label_held_reasons.some(x=>x.includes('1회 제공량')),sg.label_held_reasons.join('|'));const nf=review_nutrition_label({...good(),per100g:{...good().per100g,fiber_g:null}},'fr','unit');assert.ok(nf.label_held_reasons.some(x=>x.includes('식이섬유 값 필요')));assert.ok(!review_nutrition_label(good(),'fr','outer').label_held_reasons.length,'외박스 적용 범위 사유는 수치 보류 이유가 아님');});
test('API 불일치 시 출력 보류',()=>assert.ok(review_nutrition_label({...good(),differences:['total.kcal']},'fr','unit').rows.every(r=>r.value===null)));
// 12/10(실제 팀 제품 검증 반영): 영양 수치는 제품 단위라 외박스도 개별포장과 같은 조건을 충족할 때만 같은 수치를 보여 준다. 새 수치 생성·확인 상태 승격 없음.
test('외박스 영양표: 같은 완제품의 확인된 수치만 개별포장과 같게 표시하고 적용 범위는 확인 필요로 남긴다',()=>{
 for(const c of ['fr','sg']){
  const unit=review_nutrition_label(good(),c,'unit'),outer=review_nutrition_label(good(),c,'outer');
  assert.deepEqual(outer.rows.map(r=>[r.key,r.value]),unit.rows.map(r=>[r.key,r.value]),c+': 외박스 수치는 개별포장과 동일(새 수치 없음)');
  if(c==='fr')assert.ok(outer.rows.some(r=>r.value!==null));   // SG는 제공량 자료가 없어 개별포장·외박스 모두 보류(동일)
  assert.ok(outer.reasons.includes('외박스 용도 및 영양표 적용 범위 확인 필요'),'적용 범위는 계속 확인 필요');
  assert.equal(outer.display_ready,false,'표시 준비 상태로 올리지 않음');
  // 수치가 확인되지 않은 제품은 외박스에서도 비운다(임의 생성·재사용 금지)
  assert.ok(review_nutrition_label({...good(),differences:['total.kcal']},c,'outer').rows.every(r=>r.value===null),c+': 불일치 시 외박스도 보류');
 }
});
test('원자료 불변 및 최종 출력 금지',()=>{const r=good(),before=structuredClone(r);assert.equal(review_nutrition_label(r,'sg','unit').display_ready,false);assert.deepEqual(r,before);});
