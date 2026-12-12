// 12/7 E06: 제조일 [직접 입력] 체크(기본 체크). 끄면 제조일 입력·표시 안 함, 기한은 직접 입력. AI·공유 DB 접근 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,required_missing,with_auto_expiry,refill_expiry} from '../services/workspace_state.ts';
import {review_production,apply_production} from '../services/label_output.ts';
import {generate_draft} from '../services/label_generator.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const base=(over={})=>{const p=product();return {...empty_production(p,'fr','unit'),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',lot:entry('L1'),
  local_parties:[{...empty_local_party('fr'),role:'importer',name:entry('Importer SARL'),address:entry('1 rue de Paris')}],...over};};

test('기본(체크 켜짐·예전 저장본처럼 값 없음)은 기존과 같다: 제조일 필수·자동 기한',()=>{
 const legacy=base({manufactured_at:entry(''),expiry_at:entry('')});
 assert.equal('manufactured_enabled' in legacy,false);
 assert.ok(required_missing(legacy,'12개월',true).includes('제조일'));
 assert.ok(!required_missing(legacy,'12개월',true).includes('기한'),'자동 계산 가능하면 기한은 요구 안 함');
 assert.deepEqual(required_missing({...legacy,manufactured_enabled:true},'12개월',true),required_missing(legacy,'12개월',true));
 const filled=base({manufactured_at:entry('2026-01-01')});
 assert.deepEqual(with_auto_expiry(filled,'12개월').expiry_at,{value:'2026-12-31',confirmed:true});
});
test('체크 끔: 제조일은 필수가 아니고 기한은 직접 입력이 필수(제조일 없이 기한만 가능)',()=>{
 const off=base({manufactured_enabled:false,manufactured_at:entry(''),expiry_at:entry('')});
 const miss=required_missing(off,'12개월',true);
 assert.ok(!miss.includes('제조일'));assert.ok(miss.includes('기한'));
 assert.deepEqual(required_missing({...off,expiry_at:entry('2027-06-30')},'12개월',true),[],'기한을 직접 넣으면 저장 가능');
 // 기간을 못 읽는 제품도 같은 규칙
 assert.deepEqual(required_missing({...off,expiry_at:entry('2027-06-30')},'미정',true),[]);
});
test('체크 끔: 직접 입력한 기한을 자동 계산·다시 채우기가 덮지 않고, 입력해 둔 제조일은 남아 있다',()=>{
 const off=base({manufactured_enabled:false,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')});
 assert.equal(with_auto_expiry(off,'12개월'),off);
 const r=refill_expiry(off,'6개월');
 assert.equal(r.input,off);assert.equal(r.note,null);
 assert.equal(off.manufactured_at.value,'2026-01-01');
 // 다시 체크하면 자동 계산으로 돌아간다
 assert.deepEqual(with_auto_expiry({...off,manufactured_enabled:true},'12개월').expiry_at,{value:'2026-12-31',confirmed:true});
});
// 2026-12-12(담당자 결정 "제조일을 입력해도 라벨에는 넣지 마. 그냥 기한 자동계산용"): 제조일 값·사유는 항상 없음, 날짜 순서 검사는 기한 줄에 남음
test('출력 검토: 제조일은 입력 여부와 관계없이 라벨 값·사유가 없고, 기한은 정상 표시, 제조일 > 기한이면 기한 보류',()=>{
 const p=product();
 const off=review_production(p,'fr','unit',base({manufactured_enabled:false,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')}));
 assert.equal(off.values.production_date,'');
 assert.ok(!off.reasons.some(r=>r.includes('제조일')),off.reasons.join());
 assert.ok(off.values.expiry_date.endsWith('15/03/2027'),off.values.expiry_date);
 const on_empty=review_production(p,'fr','unit',base({manufactured_at:entry(''),expiry_at:entry('2027-03-15')}));
 assert.ok(!on_empty.reasons.some(r=>r.includes('제조일')),'비어도 사유 없음');
 for (const c of ['fr','sg']) {
  const on=review_production(p,c,'unit',base({country:c,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')}));
  assert.equal(on.values.production_date,'','입력해도 라벨 값 없음');assert.ok(!on.reasons.some(r=>r.includes('제조일')));
 }
 const on_order=review_production(p,'fr','unit',base({manufactured_at:entry('2030-01-01'),expiry_at:entry('2027-03-15')}));
 assert.equal(on_order.values.expiry_date,'');assert.ok(on_order.reasons.some(r=>r.includes('날짜 순서')));
 // 제조일을 껐을 때는 제조일 > 기한 순서 오류도 만들지 않는다
 const off_order=review_production(p,'fr','unit',base({manufactured_enabled:false,manufactured_at:entry('2030-01-01'),expiry_at:entry('2027-03-15')}));
 assert.ok(off_order.values.expiry_date);
});
test('초안 적용: 제조일 줄 문구는 입력해도 비어 있다(화면이 줄을 항상 숨김)',()=>{
 const p=product();
 const draft=generate_draft(p,'fr','unit');
 const off=apply_production(draft,review_production(p,'fr','unit',base({manufactured_enabled:false,expiry_at:entry('2027-03-15')})));
 assert.equal(off.rows.find(r=>r.key==='production_date').text,'');
 const on=apply_production(draft,review_production(p,'fr','unit',base({manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')})));
 assert.equal(on.rows.find(r=>r.key==='production_date').text,'');
});
test('화면 연결: 제조일은 기한 자동 계산용 — 미리보기·엑셀·PDF·저장본 보기 행에서 항상 제외',()=>{
 const form=src('components/production_form.tsx');
 // 12/7: 제조일·기한·로트가 공통 CheckedField(제목 옆 [직접 입력] 체크, 끄면 칸 잠금)를 썼다. 2026-12-11: 체크·잠금 삭제, 값 유무로 표시 여부.
 assert.ok(form.includes('<DateLotField title="제조일"')&&!form.includes('직접 입력</label>')&&!form.includes('disabled={!checked}'));
 assert.ok(form.includes("manufactured_enabled:manufactured_at.value.trim()!==''"));
 assert.ok(src('services/workspace_state.ts').includes('export function with_entry_flags')&&src('components/label_workspace.tsx').includes('with_term(with_entry_flags(with_product_terms('),'예전 저장본도 보이는 값 기준');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const hidden_rows=new Set<string>(['production_date',")&&ws.includes("without_date((output?.draft??live_draft??draft).rows)")&&ws.includes('const export_rows=without_date('));
 assert.ok(src('components/saved_retail_labels.tsx').includes('draft.rows.filter(row => row.key !== "production_date"'),'예전 저장본 보기도 제외');
 assert.ok(form.includes('기한 자동 계산용(라벨에는 표시 안 함)'));
 const out=src('services/label_output.ts');
 assert.ok(/manufactured_enabled\?: boolean/.test(out));
});

// ───── 12/8 발견 사항 24: 제조일 체크 해제 후 재활성화 시 수동 기한 잔류(PR #40 검토 ①) ─────
// 순수 함수·모의 데이터만 사용(AI·공유 DB 접근 없음). 화면의 onChange가 호출하는 expiry_on_date_change를 그대로 부른다.
import {expiry_on_date_change,auto_expiry,expiry_is_manual} from '../services/workspace_state.ts';
import {build_output} from '../services/label_output.ts';
import {create_work_store} from '../services/label_storage.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
const step=(prev,patch,period,loaded)=>expiry_on_date_change(prev,{...prev,...patch},period,loaded);
const manual=(over={})=>base({manufactured_at:entry('2026-01-01'),expiry_manual:true,expiry_at:entry('2027-03-15'),...over});
function built(input,country='fr',pack='unit'){
 const p=product(),original=generate_draft(p,country,pack),production=review_production(p,country,pack,input);
 const regulations=review_regulations(p,country,pack),nutrition=review_nutrition_label(review_nutrition(p),country,pack),evidence=regulatory_evidence(country,regulations);
 const review=summarize_review(p,country,pack,{ingredients:review_ingredients(p),allergens:review_allergens(p,country),nutrition,regulations});
 const draft=apply_production(original,production);
 return {p,production,draft,output:build_output(p,draft,review,nutrition,evidence,production)};
}
const expiry_row=draft=>draft.rows.find(r=>r.key==='expiry_date').text;

test('24-1·2 수동 기한 → 제조일 체크 해제 → 재활성화: 신규 작업·저장본(pinned) 모두 자동 계산으로 돌아가고 안내한다',()=>{
 for(const loaded of [false,true]){
  const start=manual();
  const off=step(start,{manufactured_enabled:false},'12개월',loaded);
  assert.equal(off.input.expiry_at.value,'2027-03-15','해제 중에는 기한을 건드리지 않음');assert.equal(off.input.manufactured_at.value,'2026-01-01','제조일 값 보존');
  const on=step(off.input,{manufactured_enabled:true},'12개월',loaded);
  assert.equal(on.input.expiry_manual,false,`loaded=${loaded}`);
  assert.deepEqual(on.input.expiry_at,{value:'2026-12-31',confirmed:true},'자동 계산값(제조일+12개월−1일)');
  assert.ok(on.note&&on.note.includes('기한'),'사용자에게 알림');
  assert.equal(expiry_is_manual(on.input,'12개월'),false,'체크 상태와 계산 상태 일치');
 }
});
test('24-3·4 해제 중: 제조일 값은 그대로, 기한은 직접 입력할 수 있고 자동으로 덮이지 않는다(재계산 없음)',()=>{
 const off=step(manual(),{manufactured_enabled:false},'12개월',true).input;
 assert.equal(expiry_is_manual(off,'12개월'),true);
 const typed=step(off,{expiry_at:entry('2027-06-30')},'12개월',true);
 assert.equal(typed.input.expiry_at.value,'2027-06-30');assert.equal(typed.note,null);
 assert.equal(with_auto_expiry(typed.input,'12개월'),typed.input,'자동 계산이 직접 입력을 덮지 않음');
 // 해제 중 제조일을 고쳐도 기한은 그대로(해제 중에는 자동 계산 대상 아님)
 const date_changed=step(typed.input,{manufactured_at:entry('2026-03-01')},'12개월',false);
 assert.equal(date_changed.input.expiry_at.value,'2027-06-30');
 // 해제 중 직접 입력한 기한(수동 정정 체크 없음)도 재활성화하면 자동 계산으로
 const forced=base({manufactured_enabled:false,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-06-30')});
 for(const loaded of [false,true]){const on=step(forced,{manufactured_enabled:true},'12개월',loaded);assert.equal(on.input.expiry_at.value,'2026-12-31',`loaded=${loaded}`);}
});
test('24-5 정확한 계산: 기존 공식(제조일 + 기간 − 1일)을 그대로 사용(월말 보정 포함)',()=>{
 const cases=[['2026-01-01','12개월','2026-12-31'],['2026-01-31','1개월','2026-02-27'],['2026-03-10','30일','2026-04-08'],['2026-02-28','1년','2027-02-27']];
 for(const [m,period,expected] of cases){
  assert.equal(auto_expiry(m,period),expected);
  const on=step(manual({manufactured_at:entry(m),manufactured_enabled:false}),{manufactured_enabled:true},period,true);
  assert.equal(on.input.expiry_at.value,expected,`${m} ${period}`);
 }
});
test('24-6·7·8 계산 근거가 없으면 날짜를 만들지 않고 기존 입력을 지우지 않는다(기간 없음·해석 불가·제조일 비어 있음·무효)',()=>{
 const off=(over)=>({...manual(over),manufactured_enabled:false});
 for(const period of [undefined,null,'','미정','1.5년','6~12개월']){
  const on=step(off(),{manufactured_enabled:true},period,true);
  assert.equal(on.input.expiry_at.value,'2027-03-15',`기간=${String(period)}`);assert.equal(on.input.expiry_manual,true,'직접 입력 상태 유지(자동 값으로 오인 금지)');
  assert.equal(expiry_is_manual(on.input,period),true);
 }
 for(const date of [entry(''),entry('2026-02-30'),entry('abc'),entry('2026-01-01',false)]){
  const on=step(off({manufactured_at:date}),{manufactured_enabled:true},'12개월',true);
  assert.equal(on.input.expiry_at.value,'2027-03-15',JSON.stringify(date));assert.equal(on.input.expiry_manual,true);assert.equal(on.input.manufactured_at,date,'제조일 입력값도 그대로');
  assert.ok(on.note&&/제조일|기한/.test(on.note),'확인 필요 안내');
 }
});
test('24-9·10 저장본을 단순히 열거나 LOT·사업자·기한 외 입력을 바꿔도 기한은 그대로(pinned 보호)',()=>{
 const saved=manual();
 assert.equal(expiry_on_date_change(saved,saved,'12개월',true).input,saved,'열기만으로 재계산 없음');
 for(const loaded of [true,false]){
  const lot=step(saved,{lot:entry('LOT-9')},'12개월',loaded);assert.equal(lot.input.expiry_at.value,'2027-03-15');assert.equal(lot.input.expiry_manual,true);
  const party=step(saved,{local_parties:[{...empty_local_party('fr'),role:'importer',name:entry('Other SARL'),address:entry('2 rue de Lyon')}]},'12개월',loaded);assert.equal(party.input.expiry_at.value,'2027-03-15');
  const on_already=step(saved,{manufactured_enabled:true},'12개월',loaded);assert.equal(on_already.input.expiry_at.value,'2027-03-15','켜짐→켜짐은 전환이 아니므로 수동 기한 유지');
 }
 // 기존 동작 유지: 제조일을 바꾸면(저장본에서도) 다시 계산, 수동 정정 체크를 끄면 자동 계산
 assert.equal(step(base({manufactured_at:entry('2026-01-01'),expiry_at:entry('2026-12-31')}),{manufactured_at:entry('2026-02-01')},'12개월',true).input.expiry_at.value,'2027-01-31');
 assert.equal(step(manual(),{expiry_manual:false},'12개월',true).input.expiry_at.value,'2026-12-31');
 assert.equal(with_auto_expiry(manual(),'12개월').expiry_at.value,'2027-03-15','수동 정정 켜짐이면 자동 계산이 덮지 않음(기존)');
});
test('24-11·12 FR·SG, 개별포장·외박스는 각자 독립: 한 입력의 전환이 다른 입력(국가·포장)을 바꾸지 않는다',()=>{
 const p=product();
 const mk=(c,k)=>({...empty_production(p,c,k),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',manufactured_at:entry('2026-01-01'),expiry_manual:true,expiry_at:entry('2027-03-15'),manufactured_enabled:false});
 const all={fr_unit:mk('fr','unit'),fr_outer:mk('fr','outer'),sg_unit:mk('sg','unit'),sg_outer:mk('sg','outer')};
 const before=structuredClone(all);
 const changed=step(all.fr_unit,{manufactured_enabled:true},'12개월',true).input;
 assert.equal(changed.expiry_at.value,'2026-12-31');assert.equal(changed.country,'fr');assert.equal(changed.pack,'unit');
 for(const k of ['fr_outer','sg_unit','sg_outer'])assert.deepEqual(all[k],before[k],`${k} 불변`);
 const sg=step(all.sg_outer,{manufactured_enabled:true},'12개월',false).input;assert.equal(sg.country,'sg');assert.equal(sg.pack,'outer');assert.equal(all.fr_unit.expiry_at.value,'2027-03-15');
});
test('24-13·14 미리보기·출력 모델·임시저장·재복원의 기한이 같다(FR·SG, 개별포장·외박스)',async()=>{
 for(const country of ['fr','sg'])for(const pack of ['unit','outer']){
  const p=product();
  const start={...manual(),country,pack,product_id:p.source.item_id,local_parties:[{...empty_local_party(country),role:country==='fr'?'importer':'importer',name:entry('Importer Co'),address:entry(country==='fr'?'1 rue de Paris, Paris':'1 Raffles Place, Singapore')}]};
  const toggled=step(step(start,{manufactured_enabled:false},'12개월',true).input,{manufactured_enabled:true},'12개월',true).input;
  const old=built(start,country,pack),fresh=built(toggled,country,pack),reference=built({...start,expiry_manual:false,expiry_at:entry('2026-12-31')},country,pack);
  assert.notEqual(expiry_row(old.draft),expiry_row(fresh.draft),'수동 값이 아닌 자동 값이 반영됨');
  assert.equal(expiry_row(fresh.draft),expiry_row(reference.draft),`${country}/${pack} 미리보기 행 = 자동 계산 기준`);
  assert.equal(expiry_row(fresh.output.draft),expiry_row(fresh.draft),'출력 모델 = 미리보기');
  assert.equal(fresh.output.production.values.expiry_date,reference.output.production.values.expiry_date);
  assert.equal(fresh.output.production.input.expiry_at.value,'2026-12-31');assert.equal(fresh.output.production.input.expiry_manual,false);
  // 임시저장 → 재복원(저장 입력 그대로, 열기만으로 재계산 없음)
  const m=new Map(),store=create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>`w-${country}-${pack}`);
  const repo=local_work_repository(store);
  const saved=await repo.save('temp',{product_code:p.source.code,product_name:'x'},fresh.draft,fresh.output,new Date('2026-12-08T01:00:00Z'),undefined,null);
  assert.equal(saved.ok,true);
  const opened=await repo.open(saved.work.id);const restored=opened.saved.current.production.input;
  assert.deepEqual(restored.expiry_at,{value:'2026-12-31',confirmed:true});assert.equal(restored.expiry_manual,false);assert.equal(restored.manufactured_enabled,true);
  assert.equal(expiry_on_date_change(restored,restored,'12개월',true).input,restored,'복원만으로는 재계산 없음');
  assert.equal(expiry_row(opened.saved.current.draft),expiry_row(fresh.draft));
 }
});
test('24-15 화면 연결: 모든 입력 변경이 expiry_on_date_change를 거치고(저장본 여부 전달) 생산분 입력만 바꾼다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('expiry_on_date_change(context,ensure_ids(value),selected?.date_period,Boolean(pinned[key]))'));
 assert.ok(src('components/production_form.tsx').includes("set({manufactured_at,manufactured_enabled:manufactured_at.value.trim()!==''})"),'제조일 입력은 생산분 입력의 제조일·표시 여부만 바꿈(2026-12-11)');
 const fn=src('services/workspace_state.ts').slice(src('services/workspace_state.ts').indexOf('export function expiry_on_date_change'));
 assert.ok(fn.includes('manufactured_enabled')&&!fn.slice(0,fn.indexOf('\n}\n')).includes('lot'),'사업자·LOT·면적·주의 문구를 다루지 않음');
});
