import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
const mapped=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
function complete(){const p=mapped();p.components=p.components.slice(0,1);const c=p.components[0];c.amount=50;c.quantity=2;c.unit='g';c.nutrition.basis='100g';c.nutrition_source_confirmed=true;c.nutrition.values.kcal=200;c.nutrition.values.sodium_mg=400;c.nutrition.values.sugar_g=0;c.nutrition.values.fiber_g=null;p.net_content.confirmed={value:100,unit:'g'};p.source.nutrition.heldReasons=[];p.source.nutrition.total={...c.nutrition.values};p.source.nutrition.per100g={...c.nutrition.values};p.source.nutrition.totalWeightG=100;p.source.nutrition.eu={kj:837,salt_g:1};return p;}
test('실제 가상 API 질량·영양 보류',()=>{const r=review_nutrition(mapped());assert.equal(r.weight_g,null);assert.equal(r.per100g.kcal,null);assert.ok(r.reasons.length);});
test('확인된 질량과 수량 재계산',()=>{const r=review_nutrition(complete());assert.equal(r.weight_g,100);assert.equal(r.total.kcal,200);assert.equal(r.per100g.kcal,200);assert.equal(r.differences.length,0);});
test('kg 환산 및 100g 기준',()=>{const p=complete();p.components[0].amount=.1;p.components[0].unit='kg';p.net_content.confirmed={value:.2,unit:'kg'};const r=review_nutrition(p);assert.equal(r.weight_g,200);assert.equal(r.total.kcal,400);assert.equal(r.per100g.kcal,200);});
test('0과 누락 구분',()=>{const r=review_nutrition(complete());assert.equal(r.per100g.sugar_g,0);assert.equal(r.per100g.fiber_g,null);});
test('내용량 불일치 보류',()=>{const p=complete();p.net_content.confirmed.value=101;assert.equal(review_nutrition(p).total.kcal,null);});
test('확인되지 않은 영양자료 보류',()=>{const p=complete();p.components[0].nutrition_source_confirmed=false;assert.equal(review_nutrition(p).total.kcal,null);});
test('API 보류 사유 유지',()=>{const p=complete();p.source.nutrition.heldReasons=['검토 필요'];assert.equal(review_nutrition(p).total.kcal,null);});
test('API 전달값 불일치 식별',()=>{const p=complete();p.source.nutrition.total.kcal=190;assert.ok(review_nutrition(p).differences.includes('total.kcal'));});
test('kJ 추정 및 소금 참고값 구분',()=>{const r=review_nutrition(complete());assert.equal(r.energy_kj_estimate,836.8000000000001);assert.equal(r.salt_g_reference,1);assert.equal(r.display_ready,false);});
test('원자료 불변',()=>{const p=complete(),before=structuredClone(p);review_nutrition(p);assert.deepEqual(p,before);});

// 제품 관리: 총량 소수 2자리 → 그 값으로 100g당 소수 2자리.
test('포화지방 반올림 순서 일치 및 FR/SG 영양표 유지',()=>{const p=complete(),c=p.components[0];c.nutrition.values.fiber_g=0;c.amount=30;c.quantity=1;c.nutrition.values.sat_fat_g=0.05;p.net_content.confirmed={value:30,unit:'g'};const total={},per100g={};for(const [k,v] of Object.entries(c.nutrition.values)){total[k]=v===null?null:Math.round(v*(30/100)*100)/100;per100g[k]=total[k]===null?null:Math.round((total[k]/30)*100*100)/100;}Object.assign(p.source.nutrition,{total,per100g,totalWeightG:30,eu:{kj:Math.round(per100g.kcal*4.184),salt_g:Math.round((per100g.sodium_mg/1000)*2.5*100)/100}});const r=review_nutrition(p);assert.equal(r.total.sat_fat_g,0.02);assert.equal(r.per100g.sat_fat_g,0.07);assert.deepEqual(r.differences,[]);assert.ok(review_nutrition_label(r,'fr','unit').rows.find(x=>x.key==='sat_fat_g').value);assert.ok(review_nutrition_label(r,'sg','unit').rows.find(x=>x.key==='sat_fat_g').value,'2026-12-12: SG도 100 g 기준 표시');p.source.nutrition.per100g.sat_fat_g=0.08;assert.ok(review_nutrition(p).differences.includes('per100g.sat_fat_g'));});
