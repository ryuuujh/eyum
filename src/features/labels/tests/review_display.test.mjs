// R1~R3: 화면 표시용 요약이 검토 데이터·법령 근거·출력 모델을 바꾸지 않고 정확히 계산되는지 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output,review_production,attach_production} from '../services/label_output.ts';
import {empty_production} from '../services/workspace_state.ts';
import {summarize_checks,display_review_groups,production_summary,check_status_labels,label_review_result,evidence_header,source_key,base_url} from '../services/review_display.ts';
import {regulation_sources} from '../services/regulatory_review.ts';
import {fill_from_product} from '../services/source_fill.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const ctx=(p,c,k)=>{const regulations=review_regulations(p,c,k),nutrition=review_nutrition_label(review_nutrition(p),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition,regulations});return {regulations,nutrition,evidence,review};};
const rank=s=>['input_needed','review','input_present'].indexOf(s);
const edit_draft_rows=p=>edit_draft(generate_draft(p,'sg','unit'),'precaution','Keep away').rows;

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

// 12/3 박진혁: 라벨 검토 결과 통합 분류. 검토 데이터는 바꾸지 않고, 미검증 항목을 "자료 확인됨"에 넣지 않으며, 같은 문장은 한 번만.
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 라벨 검토 결과: 조치 필요·검토 필요·자료 확인됨 분류`,()=>{
 const p=product(),{evidence,review}=ctx(p,c,k),before=[structuredClone(evidence),structuredClone(review)];
 const rows=fill_from_product(p,generate_draft(p,c,k)).rows;
 const r=label_review_result({evidence,review,missing_inputs:['제조일','로트 번호'],missing_fields:[{key:'a',label:'영문명',component:null,status_label:'미확인'}],rows,held_reasons:['영양 보류 사유']});
 assert.deepEqual([structuredClone(evidence),structuredClone(review)],before,'검토 데이터·근거 불변');
 const s=summarize_checks(evidence);
 // 규제 점검 14개가 빠짐없이 한 번씩: 입력 확인 필요 → 조치 필요, 조건 검토 → 검토 필요, 등록 자료 있음 → 자료 확인됨
 const action_checks=r.action.filter(a=>a.check).map(a=>a.check.id);
 assert.deepEqual(action_checks,s.sorted.filter(x=>x.status==='input_needed').map(x=>x.id));
 assert.deepEqual(r.review_checks.map(x=>x.id),s.sorted.filter(x=>x.status==='review').map(x=>x.id));
 assert.deepEqual(r.checked.map(x=>x.id),s.sorted.filter(x=>x.status==='input_present').map(x=>x.id));
 assert.equal(action_checks.length+r.review_checks.length+r.checked.length,evidence.checks.length);
 assert.ok(r.checked.every(x=>x.status==='input_present'),'미검증(입력 확인·조건 검토) 항목은 자료 확인됨에 없음');
 // 조치 필요 맨 앞은 라벨 필수 사항 미입력, 제품 관리 미확인(링크), 영양 보류도 포함
 assert.equal(r.action[0].id,'inputs');assert.equal(r.action[1].link,'products');assert.ok(r.action.some(a=>a.id==='nutrition_held'));
 // 필수 문구 보류 줄은 모두 조치 필요(번역 필요·확인 필요·제품 수치 확인 필요) 중 한 곳에 빠짐없이 한 번씩 들어감
 const pending=rows.filter(x=>x.status==='pending');
 assert.equal(r.action.filter(a=>['translate','pending','product_values'].includes(a.id)).reduce((n,a)=>n+a.lines.length,0),pending.length);
 // 12/3 필수 문구 카드 제거: 수치 줄은 사유와 제품 관리 링크로 따로, 문구 확인 필요에는 없음
 const values=pending.filter(x=>['net_weight','count','unit_quantity','gross'].includes(x.key)&&!x.source_fill?.translate);
 const pv=r.action.find(a=>a.id==='product_values');
 if(values.length){assert.equal(pv.link,'products');assert.deepEqual(pv.lines,values.map(x=>`${x.label_ko}${x.text.trim()?'':' (미입력)'} — ${x.reason}`));}
 else assert.equal(pv,undefined);
 assert.ok(!(r.action.find(a=>a.id==='pending')?.lines??[]).some(l=>values.some(v=>l.startsWith(v.label_ko))));
 // 중복 없음: 규제 점검 문장은 영역별 사유에 다시 나오지 않고, 영역 사이에서도 같은 문장 없음
 const lines=new Set(evidence.checks.map(x=>`${x.topic}: ${x.reason} (${x.reference})`));
 const reasons=r.groups.flatMap(g=>g.reasons);
 assert.ok(reasons.every(x=>!lines.has(x)));assert.equal(new Set(reasons).size,reasons.length);
 assert.ok(!r.groups.some(g=>g.id==='regulations'),'국가별 표시 조건 그룹은 위 규제 점검과 같은 문장이라 빠짐');
});
test('라벨 검토 결과: 생산분 입력 후 출력 모델의 바뀐 점검 상태를 따르고 같은 사유는 한 번만',()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,'fr','unit');
 const input={...empty_production(p,'fr','unit'),batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-10-31'),lot:entry('L-1'),date_type:'use_by'};
 const pr=review_production(p,'fr','unit',input);
 const o=build_output(p,attach_production(generate_draft(p,'fr','unit'),pr),review,nutrition,evidence,pr);
 const r=label_review_result({evidence:o.evidence,review:o.review,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
 const a09=o.evidence.checks.find(x=>x.id==='A09');
 assert.equal(a09.status,'review');assert.ok(r.review_checks.some(x=>x.id==='A09'),'로트 입력 후 조치 필요에서 검토 필요로');
 const reasons=r.groups.flatMap(g=>g.reasons);assert.equal(new Set(reasons).size,reasons.length);
 assert.ok(r.groups.some(g=>g.id==='production'));
 assert.ok(!reasons.includes(o.evidence.checks.find(x=>x.id==='A06').reason),'점검 사유와 같은 생산분 사유는 한 번만');
});
test('라벨 검토 결과: 조치할 것이 없으면 조치 필요 목록이 비고, 근거가 없으면 점검 0개',()=>{
 const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
 assert.deepEqual([r.action.length,r.review_checks.length,r.groups.length,r.checked.length,r.total_checks],[0,0,0,0,0]);
});

// 12/3 박진혁(최유진 PM 의견): 공통 법령 근거는 위에 한 번, 같은 주제 토글은 하나로. 근거·검토 데이터는 그대로.
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 공통 법령 근거 묶음과 같은 주제 토글 통합`,()=>{
 const p=product(),{evidence,review}=ctx(p,c,k),before=structuredClone(evidence);
 const r=label_review_result({evidence,review,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
 assert.deepEqual(structuredClone(evidence),before,'근거 데이터 불변');
 // 공통 묶음: 모든 출처가 같은 법령·출처·판본·최신성이면 하나. 묶음 수 = 서로 다른 조합 수(합치지 않음)
 const keys=new Set(evidence.checks.flatMap(x=>x.sources.map(source_key)));
 assert.equal(r.header.sources.length,keys.size);assert.equal(r.header.sources.length,1);
 const h=r.header.sources[0];
 assert.equal(h.law,c==='fr'?'Regulation (EU) No 1169/2011':'Food Regulations');assert.equal(h.checked_at,null);assert.equal(h.latest_verified,false);
 assert.ok(!h.url.includes('#'),'위 링크는 법령 기본 주소');
 assert.equal(r.header.shared_note,'보존 자료 기준 일부 근거 · 조항 전체 및 최신성 재확인 필요');
 // 프랑스 일반 표시 근거 링크는 법령 링크와 같은 주소(한 번만), 싱가포르는 다른 출처(따로)
 assert.equal(h.url===base_url(regulation_sources[c]),c==='fr');
 // 같은 주제 통합: 알레르기·영양표 검토 묶음은 C01·E01 토글 안으로, 따로 남지 않음
 const items=r.review_items;
 const c01=items.find(i=>i.id==='C01'),e01=items.find(i=>i.id==='E01');
 assert.deepEqual(c01.reasons,r.groups.find(g=>g.id==='allergens').reasons);assert.equal(c01.allergen_detail,true);
 assert.deepEqual(e01.reasons,r.groups.find(g=>g.id==='nutrition')?.reasons??[]);
 assert.ok(!items.some(i=>i.id==='allergens'||i.id==='nutrition'||i.id==='allergen_detail'));
 // 검토 필요 점검·묶음이 빠짐없이 한 번씩, 알레르기 상세는 한 곳
 assert.deepEqual(items.filter(i=>i.check).map(i=>i.id),r.review_checks.map(x=>x.id));
 const group_reasons=r.groups.flatMap(g=>g.reasons).sort(),item_reasons=items.flatMap(i=>i.reasons).sort();
 assert.deepEqual(item_reasons,group_reasons,'검토 사유 손실·중복 없음');
 assert.equal(items.filter(i=>i.allergen_detail).length,1);
});
test('출처·판본·최신성이 하나라도 다르면 공통 묶음을 나누고, 재확인 안내가 다르면 공통 안내 없음',()=>{
 const p=product(),{evidence}=ctx(p,'fr','unit'),e=structuredClone(evidence);
 const one=e.checks.find(x=>x.sources.length);one.sources[0]={...one.sources[0],version:'2026-01-01'};
 e.checks[0].note='다른 안내';
 const h=evidence_header(e.checks);
 assert.equal(h.sources.length,2);assert.equal(h.shared_note,null);
});
test('알레르기 점검이 검토 필요에 없으면 묶음과 상세를 따로 보존',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','unit'),e=structuredClone(evidence);
 e.checks.find(x=>x.id==='C01').status='input_needed';
 const r=label_review_result({evidence:e,review,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
 assert.ok(r.action.some(a=>a.check?.id==='C01'),'점검은 조치 필요에 그대로');
 const g=r.review_items.find(i=>i.id==='allergens');assert.ok(g&&g.reasons.length&&g.allergen_detail,'검토 사유와 상세는 검토 필요에 보존');
});

test('필수 문구 카드 제거 후: 직접 수정한 문구는 검토 필요 맨 앞에 문구·사유와 함께',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','unit');
 const rows=edit_draft_rows(p);
 const r=label_review_result({evidence,review,missing_inputs:[],missing_fields:[],rows,held_reasons:[]});
 assert.equal(r.review_items[0].id,'edited');assert.equal(r.review_items[0].reasons.length,1);
 assert.match(r.review_items[0].reasons[0],/^주의 문구: Keep away — 사용자 수정/);
 const none=label_review_result({evidence,review,missing_inputs:[],missing_fields:[],rows:generate_draft(p,'sg','unit').rows,held_reasons:[]});
 assert.ok(!none.review_items.some(i=>i.id==='edited'));
});
