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

export type CountryAnswers = {
  facts?: ClaimFacts; scope?: string; checked?: string[];
  beverage?: 'covered'|'excluded'; assay?: Assay;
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
  const nutrition=nutrition_claims(country,rows,nutrients,facts);
  const food=food_law(country,product,rows,pack);
  const ingredients=ingredient_law(country,product,rows);
  const translation=ingredient_review(country,product,rows);
  const conditions=product_conditions(country,pack,product,rows,input);
  const assay=nutrition_assay(country,nutrients,saved?.assay);
  const checks=[...translation.checks,...nutrition.checks,...food.checks,...ingredients.checks,...conditions.checks,...assay.checks];
  const sg=country==='sg'?sg_claim_problems(input.output_checks,rows):[];
  const conflicts=allergen_statement_errors(allergens??allergen_summary(product,country,null),country,rows);
  const errors=[...new Set([...translation.errors,...(nutrients.reference_errors??[]),...assay.errors,...sg,
    ...nutrition.errors,...food.errors,...ingredients.errors,...conflicts,...conditions.errors])];
  // 각 저장본의 원자료는 with_product_terms에서 비교한다. DB JSON 키 순서와 무관하게 배열로 기록한다.
  const choices=Object.entries(input.output_checks??{}).filter(([id,on])=>on===true&&/^(?:sg_(?:date_|nip_|claim_)|fr_date_)/.test(id))
    .map(([id])=>id).sort();
  const production_scope=assay.signature.length||conditions.manual_date
    ?[input.batch_id,input.lot?.value,input.manufactured_at?.value,input.expiry_at?.value]:null;
  const scope=JSON.stringify([evidence_revision,country,pack,product.source.item_id,
    rows.filter(r=>!['production_date','expiry_date','lot'].includes(r.key)).map(r=>[r.key,r.title,r.text]),
    facts.type,facts.low_energy_type,facts.serving,facts.daily,nutrients.basis,nutrition.comparisons,
    choices,conditions.beverage,assay.signature,production_scope,
    checks.map(c=>[c.id,c.label,c.basis])]);
  const checked=checks.filter(c=>saved?.scope===scope && Array.isArray(saved.checked) && saved.checked.includes(c.id)).map(c=>c.id);
  const pending=checks.filter(c=>!checked.includes(c.id));
  const problems=[...errors,...pending.map(c=>'국가별 추가 확인 필요 · '+c.title+' ('+c.basis+')')];
  return {country,scope,facts,checks,checked,errors,problems,nutrition,assay,beverage:conditions.beverage,
    beverage_question:conditions.beverage_question,basis:nutrients.basis,unit:nutrients.basis==='100mL'?'mL':'g'};
}

export function confirm_country_check(review:CountryReview,id:string,on:boolean): CountryAnswers {
  const checked=review.checks.filter(c=>c.id===id?on:review.checked.includes(c.id)).map(c=>c.id);
  const assay=Object.fromEntries(review.assay.fields.filter(f=>f.entered).map(f=>[f.key,f.text]));
  return {facts:review.facts,scope:review.scope,checked,beverage:review.beverage,assay};
}
