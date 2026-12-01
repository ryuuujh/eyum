import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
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
