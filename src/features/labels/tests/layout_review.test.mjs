import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {review_layout,minimum_x} from '../services/layout_review.ts';
import {build_output} from '../services/label_output.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
function setup(country='fr',pack='unit',size=null){
 const r=raw();if(size){const f=r.fields.find(x=>x.key===`product.${pack==='unit'?'label_size':'outer_label_size'}`);Object.assign(f,{raw:{...size,unit:'mm'},value:'가상 확인 치수',status:'confirmed',status_label:'확인됨',usable:true});r.summary.usable++;r.summary.missing--;r.packs[pack].label_area_mm=size;}
 const product=map_product(validate_product(r)),draft=generate_draft(product,country,pack),regulations=review_regulations(product,country,pack),nutrition=review_nutrition_label(review_nutrition(product),country,pack),review=summarize_review(product,country,pack,{ingredients:review_ingredients(product),allergens:review_allergens(product,country),nutrition,regulations});
 return {product,output:build_output(product,draft,review,nutrition,regulatory_evidence(country,regulations))};
}
// 실제 글꼴이 아닌 결정론적 가상 측정값으로 경계·배치 로직만 검증한다.
const metric=(text,pt)=>({width_mm:[...text].length*pt/10,height_mm:pt/5});
test('FR 80cm² 경계 및 미확인 기본값',()=>{assert.equal(minimum_x('fr',79.999),0.9);assert.equal(minimum_x('fr',80),1.2);for(const a of [null,0,-1,Infinity,NaN])assert.equal(minimum_x('fr',a),1.2);});
test('SG 자체 목표는 법정 최소치와 분리',()=>{const {product,output}=setup('sg');const a=review_layout(product,output,metric);assert.equal(a.legal_x_mm,null);assert.equal(a.target_x_mm,1.5);assert.match(a.reasons.join(' '),/법정 최소치가 아님/);});
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 확인된 부착 치수 및 최대 표면 분리`,()=>{const {product,output}=setup(c,k,{w:100,h:200});const a=review_layout(product,output,metric);assert.deepEqual(a.dimensions,{width_mm:100,height_mm:200});assert.equal(a.largest_surface_cm2,null);assert.equal(a.print_ready,false);assert.equal(a.legal_approval,false);assert.equal(a.fit,'fits_candidate');});
test('미확인 부착 치수 배치 보류',()=>{const {product,output}=setup();const a=review_layout(product,output,metric);assert.equal(a.fit,'unknown');assert.equal(a.dimensions,null);assert.equal(a.used_height_mm,null);});
test('여백 및 줄 높이 부족 시 자동 축소 금지',()=>{const {product,output}=setup('fr','unit',{w:10,h:10});const a=review_layout(product,output,metric,10);assert.equal(a.fit,'overflow');assert.equal(a.pt,10);assert.match(a.reasons.join(' '),/자동 축소/);});
test('작은 x-height 측정 경고',()=>{const {product,output}=setup();const a=review_layout(product,output,metric,5);assert.equal(a.x_mm,1);assert.match(a.reasons.join(' '),/기준 미달/);});
test('측정 실패 및 잘못된 크기 보류',()=>{const {product,output}=setup();for(const a of [review_layout(product,output,()=>{throw Error('fail')}),review_layout(product,output,()=>({width_mm:NaN,height_mm:0})),review_layout(product,output,metric,0)]){assert.equal(a.fit,'unknown');assert.equal(a.x_mm,null);}});
test('원자료 불변 및 원자료 변경 검출',()=>{const {product,output}=setup();const before=JSON.stringify({product,output});review_layout(product,output,metric);assert.equal(JSON.stringify({product,output}),before);product.source.name_ko='changed';assert.throws(()=>review_layout(product,output,metric));});
