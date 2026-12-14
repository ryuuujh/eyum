import type { LabelCountry, LabelPack } from './label_generator';
import type { MappedProduct } from '../adapters/product_api';
import type { ProductionInput } from './label_output';
import type { review_nutrition } from './nutrition_review';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { food_law } from './food_law.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { ingredient_law } from './ingredient_law.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { ingredient_review } from './ingredient_translation.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { product_conditions } from './product_conditions.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { nutrition_assay, type Assay } from './nutrition_assay.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { nutrition_claims, type ClaimFacts } from './nutrition_claims.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { sg_claim_problems } from './sg_nutrients.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { evidence_revision } from './regulatory_evidence.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { allergen_summary, type AllergenSummary } from './ai_translation.ts';
// @ts-expect-error -- Node 직접 실행에 필요한 확장자
import { allergen_statement_errors } from './allergen_statements.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { edited_safety_errors } from './edited_safety.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { food_description } from './food_description.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { nutrition_evidence, reference_rounding_checks, type NutritionEvidence } from './nutrition_reference.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { packaging_evidence, type PackagingReview } from './packaging_evidence.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { composition_errors } from './nutrition_integrity.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { ingredient_sources, type IngredientReferences } from './ingredient_sources.ts';

export type CountryAnswers = {
  facts?: ClaimFacts; scope?: string; checked?: string[];
  beverage?: 'covered'|'excluded'; assay?: Assay;
  packaging_claims?:string;
  packaging_review?:PackagingReview;
  nutrition_evidence?:NutritionEvidence;
  ingredient_references?:IngredientReferences;
};
export type CountryReview = ReturnType<typeof country_review>;
type Input = {
  country:LabelCountry; pack:LabelPack; product:MappedProduct;
  rows:readonly {key:string; text:string; title?:string}[];
  nutrients:ReturnType<typeof review_nutrition>;
  input:ProductionInput;
  allergens?:AllergenSummary;
};

// 저장본도 화면에 실제 표시되는 줄과 현재 계산값으로 재검사한다. 확인란으로 수치 오류를 풀 수 없다.
export function country_review({country, pack, product, rows, nutrients, input, allergens}:Input) {
  const saved=input.country_answers;
  const facts=saved?.facts??{};
  const packaging_claims=typeof saved?.packaging_claims==='string'?saved.packaging_claims:'';
  const packaging=packaging_evidence(country,product,rows,packaging_claims,saved?.packaging_review);
  const statements=packaging.statements;
  const proof=nutrition_evidence(saved?.nutrition_evidence);
  const cooking=product.source.fields?.find(f=>f.key==='product.cooking_en'&&f.usable&&f.status==='confirmed')?.raw;
  const nutrition=nutrition_claims(country,statements,nutrients,facts,typeof cooking==='string'?cooking:'');
  const food=food_law(country,product,rows,pack);
  const description=food_description(country,product,rows.find(r=>r.key==='product_name')?.text);
  const ingredients=ingredient_law(country,product,statements);
  const translation=ingredient_review(country,product,rows);
  const sources=ingredient_sources(country,product,saved?.ingredient_references);
  const conditions=product_conditions(country,pack,product,statements,input);
  const assay=nutrition_assay(country,nutrients,saved?.assay);
  const safety=edited_safety_errors(country,pack,product,rows);
  const checks=[...translation.checks,...nutrition.checks,...food.checks,...ingredients.checks,...conditions.checks,...assay.checks,
    ...sources.checks,...packaging.checks,...reference_rounding_checks(country,nutrients.reference_rounding),
    ...description.checks.filter(()=>!food.checks.some(c=>c.id===country+'_name_description'))];
  if(packaging.visible.trim()||rows.some(r=>r.key==='product_name')&&rows.some(r=>r.key==='ingredients')){
    checks.push({id:'packaging_claims',row:'product_name',title:'기존 포장 문구 대조',
      label:packaging.visible.trim()?'포장에 남는 강조 문구·로고를 모두 입력하고, 자동으로 분류하지 못한 표현도 근거를 확인했습니다.'
        :'포장 앞면·옆면·뚜껑을 대조했습니다. 추가로 남는 영양·건강 강조 문구나 로고가 없습니다.',
      basis:nutrition.basis,url:nutrition.guide});
  }
  const sg=country==='sg'?sg_claim_problems(input.output_checks,statements):[];
  const summary=allergens??allergen_summary(product,country,null);
  const conflicts=allergen_statement_errors(summary,country,statements);
  // 수출국 언어와 별개로 이미 인쇄된 영·불문 미함유 문구도 등록 성분과 대조한다.
  if(packaging.visible.trim())conflicts.push(...allergen_statement_errors(summary,country==='fr'?'sg':'fr',
    [{key:'packaging_claims',text:packaging.visible}]));
  const errors=[...new Set([...safety,...description.errors,...sources.errors,...translation.errors,...(nutrients.reference_errors??[]),...assay.errors,...sg,
    ...composition_errors(nutrients.unrounded??{},nutrients.basis==='100g'),
    ...packaging.errors,...nutrition.errors,...food.errors,...ingredients.errors,...conflicts,...conditions.errors])];
  // 각 저장본의 원자료는 with_product_terms에서 비교한다. DB JSON 키 순서와 무관하게 배열로 기록한다.
  const choices=Object.entries(input.output_checks??{}).filter(([id,on])=>on===true&&/^(?:sg_(?:date_|nip_|claim_)|fr_date_)/.test(id))
    .map(([id])=>id).sort();
  const production_scope=assay.signature.length||conditions.manual_date||proof.signature.some(Boolean)||packaging.needs_reference||nutrition.prep.active||nutrition.need_document
    ?[input.batch_id,input.lot?.value,input.manufactured_at?.value,input.expiry_at?.value]:null;
  const scope=JSON.stringify([evidence_revision,country,pack,product.source.item_id,
    rows.filter(r=>!['production_date','expiry_date','lot'].includes(r.key)).map(r=>[r.key,r.title,r.text]),
    facts.type,facts.low_energy_type,facts.serving,facts.daily,nutrients.basis,nutrition.comparisons,
    nutrition.prep.signature,facts.energy_document,nutrition.gap?.registered,nutrition.gap?.calculated,
    choices,conditions.beverage,assay.signature,production_scope,packaging_claims,sources.signature,packaging.signature,proof.signature,
    nutrients.reference_rows?.map(r=>[r.key,r.basis,r.printed,r.calculated,r.selected]),
    checks.map(c=>[c.id,c.label,c.basis])]);
  const checked=checks.filter(c=>saved?.scope===scope && Array.isArray(saved.checked) && saved.checked.includes(c.id)).map(c=>c.id);
  const pending=checks.filter(c=>!checked.includes(c.id));
  const problems=[...errors,...pending.map(c=>'국가별 추가 확인 필요 · '+c.title+' ('+c.basis+')')];
  return {country,scope,facts,checks,checked,errors,problems,nutrition,assay,description,sources,packaging_claims,packaging,
    proof,reference_rows:nutrients.reference_rows??[],beverage:conditions.beverage,
    beverage_question:conditions.beverage_question,basis:nutrients.basis,unit:nutrients.basis==='100mL'?'mL':'g'};
}

export function confirm_country_check(review:CountryReview,id:string,on:boolean): CountryAnswers {
  const checked=review.checks.filter(c=>c.id===id?on:review.checked.includes(c.id)).map(c=>c.id);
  const assay=Object.fromEntries(review.assay.fields.filter(f=>f.entered).map(f=>[f.key,f.text]));
  return {facts:review.facts,scope:review.scope,checked,beverage:review.beverage,assay,
    packaging_claims:review.packaging_claims,ingredient_references:review.sources.values,
    packaging_review:review.packaging.value,nutrition_evidence:review.proof.value};
}
