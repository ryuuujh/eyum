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
import {change_batch,draft_stale,change_entry} from '../services/workspace_state.ts';
import {create_memory_draft_store,restore_draft} from '../services/draft_storage.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const party=(country,name='Demo business',address='Demo address')=>({country,name:entry(name),address:entry(address)});
const input=(p,c='fr',k='unit')=>({output_checks:{fr_date_ddm:true},batch_id:'demo-batch',product_id:p.source.item_id,export_id:'demo-export',country:c,pack:k,manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01'),date_type:'best_before',lot:entry('DEMO-001'),manufacturer:party('TH','Demo manufacturer'),exporter:party('KR','Demo exporter'),importer:party(c.toUpperCase()),operator:{...party(c.toUpperCase()),role:'importer'}});
const make=(p,i)=>{const c=i.country,k=i.pack,pr=review_production(p,c,k,i),d=attach_production(generate_draft(p,c,k),pr),regulations=review_regulations(p,c,k),nutrition=review_nutrition_label(review_nutrition(p),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition,regulations});return {pr,d,out:(draft=d,production=pr)=>build_output(p,draft,review,nutrition,evidence,production)};};
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 생산분 정보 및 출력 후보`,()=>{const p=product(),a=make(p,input(p,c,k));assert.equal(a.pr.values.lot,'DEMO-001');assert.match(a.pr.values.expiry_date,/01\/01\/2027/);assert.ok(a.pr.values.operator);assert.equal(a.out().legal_approval,false);assert.equal(a.out().print_ready,false);assert.equal(a.out().production.input.pack,k);});
test('제조일 및 기한 실재 날짜 검증',()=>{const p=product(),i=input(p);i.manufactured_at=entry('2026-02-30');i.expiry_at=entry('2027-02-29');const a=make(p,i);assert.equal(a.pr.values.production_date,'');assert.equal(a.pr.values.expiry_date,'');});
test('제조일보다 앞선 기한 보류',()=>{const p=product(),i=input(p);i.expiry_at=entry('2026-10-31');const a=make(p,i);assert.equal(a.pr.values.expiry_date,'');assert.equal(a.pr.values.production_date,'');});
test('기한 기간 역산 및 미확인값 표시 금지',()=>{const p=product(),i=input(p);p.date_period='12개월';i.manufactured_at=entry('',false);i.expiry_at=entry('',false);i.lot=entry('UNKNOWN',false);const a=make(p,i);for(const k of ['production_date','expiry_date','lot'])assert.equal(a.pr.values[k],'');});
test('기한 유형 불일치 보류',()=>{const p=product(),i=input(p);p.date_type='소비기한';assert.equal(make(p,i).pr.values.expiry_date,'');i.date_type='use_by';assert.match(make(p,i).pr.values.expiry_date,/de préférence/)/*2026-12-10: FR 문구는 담당자가 고른 EU 기한 종류(여기 DDM)*/;});
test('FR EU 소재지 후보 및 SG 역할 분리',()=>{const p=product(),i=input(p);i.operator={...party('DE'),role:'food_business_operator'};assert.ok(make(p,i).pr.values.operator);i.operator={...party('FR'),role:'agent'};assert.equal(make(p,i).pr.values.operator,'');const j=input(p,'sg');j.operator={...party('SG'),role:'distributor'};assert.ok(make(p,j).pr.values.operator);});
test('베트남 및 한국 주소 자동 전용 금지',()=>{const p=product(),i=input(p);i.importer=party('VN');i.operator={...party('FR','Demo','Seoul, Korea'),role:'importer'};const a=make(p,i);assert.equal(a.pr.values.importer,'');assert.equal(a.pr.values.operator,'');});
// 2026-12-13(담당자 결정): 수출자 = 제조원 → [제조원 (선택)] 입력(저장 칸 exporter)을 제조원 줄로 · 예전 제조원 입력(manufacturer)은 라벨에 쓰지 않음
test('제조원 줄은 [제조원 (선택)] 입력값 · 수출자 줄은 비움 · 예전 제조원 입력은 쓰지 않음',()=>{const p=product(),i=input(p);i.manufacturer.address.confirmed=false;const a=make(p,i);assert.match(a.pr.values.manufacturer,/^Demo exporter\n/);assert.equal(a.pr.values.exporter,'');});
test('동일 수입자 역할 정보 충돌 보류',()=>{const p=product(),i=input(p);i.operator.name=entry('Other business');const a=make(p,i);assert.equal(a.pr.values.importer,'');assert.equal(a.pr.values.operator,'');});
test('생산분 제품·국가·포장 불일치 차단',()=>{const p=product(),i=input(p);for(const v of [{product_id:'other'},{country:'sg'},{pack:'outer'},{batch_id:''}])assert.throws(()=>review_production(p,'fr','unit',{...i,...v}));});
test('편집 덮어쓰기 금지 및 원자료 불변',()=>{const p=product(),i=input(p),before=structuredClone(i),a=make(p,i);assert.deepEqual(i,before);assert.throws(()=>attach_production(edit_draft(a.d,'lot','EDIT'),a.pr));});
test('출력 검토 위조 및 다른 생산분 차단',()=>{const p=product(),i=input(p),a=make(p,i),b=make(p,{...i,batch_id:'other'});assert.throws(()=>a.out(a.d,b.pr));const tampered=structuredClone(a.pr);tampered.values.lot='forged';assert.throws(()=>a.out(a.d,tampered));});
test('임시저장 생산분 변경 검출 및 수정본 보존',()=>{const p=product(),i=input(p),a=make(p,i),store=create_memory_draft_store(),saved=store.save(a.d,a.out(edit_draft(a.d,'lot','EDIT')),new Date('2026-12-01'));const changed=make(p,{...i,batch_id:'other'});const r=restore_draft(saved,saved.key,a.d.source_signature,a.out().evidence_revision,changed.pr.signature);assert.equal(r.production_changed,true);assert.equal(r.saved.current.draft.rows.find(x=>x.key==='lot').text,'EDIT');assert.equal(r.recheck_required,true);assert.throws(()=>store.save(changed.d,changed.out(),new Date()));});

test('생산분 입력과 규제 검토 표시 정합성',()=>{const p=product(),a=make(p,input(p)),o=a.out();for(const id of ['A06','A09','A10'])assert.equal(o.evidence.checks.find(x=>x.id===id).status,'review');assert.ok(o.review.groups.some(g=>g.id==='production'));assert.ok(!o.review.groups.flatMap(g=>g.reasons).some(r=>r.includes('실제 날짜 미연동')));});

for(const country of ['fr','sg'])for(const pack of ['unit','outer'])test(`${country} ${pack} 변경된 생산분 출력에서 이전 날짜와 LOT 차단`,()=>{const p=product(),a=input(p,country,pack),old=make(p,a),b=change_batch(a,'B'),next=make(p,b);assert.equal(draft_stale(old.d,old.d.source_signature,next.pr.signature),true);for(const k of ['lot','production_date','expiry_date'])assert.equal(next.d.rows.find(x=>x.key===k).text,'');b.lot=change_entry(b.lot,'LOT-B');assert.equal(make(p,b).pr.values.lot,'');b.lot.confirmed=true;assert.equal(make(p,b).pr.values.lot,'LOT-B');});
