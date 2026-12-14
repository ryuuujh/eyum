// 테스트 공용: 가상 데모 제품으로 저장 가능한 라벨 작업(원본·출력 모델)을 만든다. 실제 기업 데이터·AI·DB 접근 없음.
import {readFileSync} from 'node:fs';
import {validate_product} from '../../adapters/product_validator.ts';
import {map_product} from '../../adapters/product_mapper.ts';
import {generate_draft} from '../../services/label_generator.ts';
import {review_ingredients} from '../../services/ingredient_review.ts';
import {review_allergens} from '../../services/allergen_review.ts';
import {review_nutrition} from '../../services/nutrition_review.ts';
import {review_nutrition_label} from '../../services/nutrition_label.ts';
import {review_regulations} from '../../services/regulatory_review.ts';
import {summarize_review} from '../../services/draft_review.ts';
import {regulatory_evidence} from '../../services/regulatory_evidence.ts';
import {build_output} from '../../services/label_output.ts';
export const demo_product=()=>map_product(validate_product({
  ...JSON.parse(readFileSync(new URL('../demo_product_response.json',import.meta.url),'utf8')),
  label_source_revision:'a'.repeat(32),
}));
export const ctx=(product=demo_product(),c='sg',k='unit')=>{const original=generate_draft(product,c,k),regulations=review_regulations(product,c,k),nutrition=review_nutrition_label(review_nutrition(product),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(product,c,k,{ingredients:review_ingredients(product),allergens:review_allergens(product,c),nutrition,regulations});return {product,original,output:(draft=original,production)=>build_output(product,draft,review,nutrition,evidence,production)};};
export const info={product_code:'demo-tteokbokki',product_name:'데모 컵떡볶이'};
