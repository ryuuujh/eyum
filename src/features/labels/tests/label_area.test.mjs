// 12/3 PM 결정: 부착 면적은 라벨 탭에서 입력한다. 입력값이 올바르면 먼저 쓰고, 없으면 제품 관리 확인값을 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output,product_label_area} from '../services/label_output.ts';
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const p=(r=raw())=>map_product(validate_product(r));
const output=(product,k,area)=>{const c='sg',draft=generate_draft(product,c,k),regulations=review_regulations(product,c,k),nutrition=review_nutrition_label(review_nutrition(product),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(product,c,k,{ingredients:review_ingredients(product),allergens:review_allergens(product,c),nutrition,regulations});return build_output(product,draft,review,nutrition,evidence,undefined,area);};
const confirm_area=(r,k,w,h)=>{const f=r.fields.find(x=>x.key===`product.${k==='unit'?'label_size':'outer_label_size'}`);Object.assign(f,{raw:{w,h,unit:'mm'},value:`${w} × ${h} mm`,status:'confirmed',status_label:'확인됨',usable:true});r.summary.usable++;r.summary.missing--;r.packs[k].label_area_mm={w,h};return r;};

for(const k of ['unit','outer'])test(`${k} 라벨 탭 입력값으로 부착 면적 확정`,()=>{
 const o=output(p(),k,{width_mm:120,height_mm:60});
 assert.deepEqual(o.dimensions,{width_mm:120,height_mm:60});assert.equal(o.dimension_state,'confirmed');assert.equal(o.print_ready,false);
});
test('입력값이 없거나 잘못되면 제품 관리 확인값, 그것도 없으면 미확정',()=>{
 assert.equal(output(p(),'outer',null).dimensions,null);
 for(const bad of [{width_mm:0,height_mm:60},{width_mm:-1,height_mm:60},{width_mm:Number.NaN,height_mm:60},{width_mm:6000,height_mm:60}])assert.equal(output(p(),'outer',bad).dimensions,null);
 const product=p(confirm_area(raw(),'outer',200,100));
 assert.deepEqual(product_label_area(product,'outer'),{width_mm:200,height_mm:100});
 assert.deepEqual(output(product,'outer',null).dimensions,{width_mm:200,height_mm:100});
 assert.deepEqual(output(product,'outer',{width_mm:150,height_mm:90}).dimensions,{width_mm:150,height_mm:90});
});
test('제품 관리 값은 확인 상태가 아니면 쓰지 않음',()=>{const r=raw();r.packs.outer.label_area_mm={w:200,h:100};assert.equal(product_label_area(p(r),'outer'),null);});
