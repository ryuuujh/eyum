// R1~R3: 화면 표시용 요약이 검토 데이터·법령 근거·출력 모델을 바꾸지 않고 정확히 계산되는지 검증한다.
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
import {build_output,review_production,attach_production} from '../services/label_output.ts';
import {empty_production} from '../services/workspace_state.ts';
import {summarize_checks,display_review_groups,production_summary,check_status_labels} from '../services/review_display.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const ctx=(p,c,k)=>{const regulations=review_regulations(p,c,k),nutrition=review_nutrition_label(review_nutrition(p),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition,regulations});return {regulations,nutrition,evidence,review};};
const rank=s=>['input_needed','review','input_present'].indexOf(s);

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 규제 검토 상태별 집계와 정렬`,()=>{
 const p=product(),{evidence}=ctx(p,c,k),before=structuredClone(evidence),s=summarize_checks(evidence);
 assert.equal(s.total,14);assert.equal(s.counts.input_needed+s.counts.review+s.counts.input_present,14);
 assert.equal(s.sorted.length,14);assert.deepEqual(new Set(s.sorted.map(x=>x.id)),new Set(evidence.checks.map(x=>x.id)));
 for(let i=1;i<s.sorted.length;i++){const a=s.sorted[i-1],b=s.sorted[i];assert.ok(rank(a.status)<=rank(b.status));if(a.status===b.status)assert.ok(evidence.checks.indexOf(a)<evidence.checks.indexOf(b));}
 // 근거·공식 출처를 포함한 원본 데이터는 바뀌지 않는다.
 assert.deepEqual(evidence,before);
 for(const x of s.sorted)assert.ok(check_status_labels[x.status]);
});

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 검토 사항 화면 중복만 제거하고 출력 데이터 유지`,()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,c,k),before=structuredClone(review);
 const v=display_review_groups(review,evidence);
 assert.equal(v.moved,1);assert.ok(!v.groups.some(g=>g.id==='regulations'));
 assert.deepEqual(v.groups.map(g=>g.id),review.groups.filter(g=>g.id!=='regulations').map(g=>g.id));
 assert.deepEqual(review,before);
 // PDF·출력 모델에는 국가별 표시 조건 그룹이 그대로 남는다.
 const o=build_output(p,generate_draft(p,c,k),review,nutrition,evidence);
 assert.ok(o.review.groups.some(g=>g.id==='regulations'&&g.reasons.length>0));
});
test('생산분 입력 후 갱신된 근거도 같은 기준으로 집계·중복 제거',()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,'fr','unit');
 const input={...empty_production(p,'fr','unit'),batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01'),date_type:'best_before',lot:entry('L-1'),local_parties:[{country:'FR',name:entry('Importer'),address:entry('Paris'),role:'importer'}]};
 const pr=review_production(p,'fr','unit',input),o=build_output(p,attach_production(generate_draft(p,'fr','unit'),pr),review,nutrition,evidence,pr);
 const s=summarize_checks(o.evidence);assert.equal(s.total,14);
 for(const id of ['A06','A09','A10'])assert.equal(o.evidence.checks.find(x=>x.id===id).status,'review');
 const v=display_review_groups(o.review,o.evidence);assert.equal(v.moved,1);assert.ok(v.groups.some(g=>g.id==='production'));
});
test('패널에 없는 문장이 섞인 그룹은 숨기지 않음',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','unit'),tampered=structuredClone(review);
 tampered.groups.find(g=>g.id==='regulations').reasons.push('패널에 없는 별도 경고');
 assert.equal(display_review_groups(tampered,evidence).moved,0);
 assert.equal(display_review_groups(review,null).moved,review.groups.find(g=>g.id==='regulations').reasons.length===0?1:0);
});

test('생산분 요약: 미입력·확인 전·확인됨과 사업자 수',()=>{
 const p=product(),e=empty_production(p,'fr','unit'),before=structuredClone(e);
 assert.deepEqual(production_summary(e),['제조일 미입력','실제 기한 미입력','LOT 미입력','현지 사업자 0명','제조원 주소 미입력']);
 assert.deepEqual(e,before);
 const i={...e,manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01',false),lot:entry('L-1'),local_parties:[{country:'FR',name:entry('A'),address:entry('B'),role:'importer'},{country:'DE',name:entry('C'),address:entry('D'),role:'food_business_operator'}],exporter:{country:'KR',name:entry('X'),address:entry('Y')}};
 const s=production_summary(i);
 assert.ok(s.includes('제조일 확인됨'));assert.ok(s.includes('실제 기한 확인 전'));assert.ok(s.includes('LOT 확인됨'));assert.ok(s.includes('현지 사업자 2명'));assert.ok(s.includes('수출자 입력됨'));
 const legacy={...e,importer:{country:'FR',name:entry('A'),address:entry('B')},operator:{country:'FR',name:entry('A'),address:entry('B'),role:'importer'}};
 assert.ok(production_summary(legacy).includes('현지 사업자 2명'));
 const pr=review_production(p,'fr','unit',{...i,batch_id:'B',export_id:'E'});
 assert.ok(production_summary(i,pr).some(x=>x===`검토 사항 ${pr.reasons.length}건`));
});
