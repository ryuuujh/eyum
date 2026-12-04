// 12/3 PM 결정: 브라우저 저장(임시저장·저장·이전 작업), [저장] 필수 입력 판정, 포장 전환 시 자료 이어받기.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,carry_edits} from '../services/label_generator.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output} from '../services/label_output.ts';
import {create_work_store,works_key} from '../services/label_storage.ts';
import {empty_production,required_missing,carry_production,exporter_missing} from '../services/workspace_state.ts';
const p=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const ctx=(product=p(),c='sg',k='unit')=>{const original=generate_draft(product,c,k),regulations=review_regulations(product,c,k),nutrition=review_nutrition_label(review_nutrition(product),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(product,c,k,{ingredients:review_ingredients(product),allergens:review_allergens(product,c),nutrition,regulations});return {product,original,output:(draft=original)=>build_output(product,draft,review,nutrition,evidence)};};
const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),m};};
const info={product_code:'P1',product_name:'데모 컵떡볶이'};
let n=0;const ids=()=>`id${++n}`;

test('임시저장은 제품·수출국·포장마다 하나로 덮어쓰고, 저장은 기록을 남기며 임시저장을 정리',()=>{
 const b=memory(),store=create_work_store(b,ids),a=ctx();
 store.save_temp(info,a.original,a.output(),new Date('2026-12-03T01:00:00Z'));
 store.save_temp(info,a.original,a.output(edit_draft(a.original,'precaution','Keep away')),new Date('2026-12-03T02:00:00Z'));
 assert.equal(store.list().length,1);assert.equal(store.list()[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'Keep away');
 const o=ctx(p(),'sg','outer');store.save_temp(info,o.original,o.output(),new Date('2026-12-03T02:30:00Z'));
 assert.equal(store.list().length,2,'포장이 다르면 따로');
 const f=store.save_final({...info,reviewer:' 확인자 '},a.original,a.output(),new Date('2026-12-03T03:00:00Z'));
 assert.equal(f.ok,true);assert.equal(f.work.reviewer,'확인자');
 const list=store.list();assert.deepEqual(list.map(w=>w.state),['final','temp']);assert.equal(list[1].saved.current.draft.pack,'outer');
 assert.equal(list[0].saved.current.legal_approval,false,'저장해도 법적 승인 아님');
 assert.ok(b.m.has(works_key));
});
test('저장은 확인 담당자 이름 필수',()=>{const a=ctx(),store=create_work_store(memory(),ids);assert.throws(()=>store.save_final({...info,reviewer:'  '},a.original,a.output(),new Date()));assert.equal(store.list().length,0);});
test('불러오기는 저장본 원본·수정본 짝을 다시 검사하고, 손상된 기록은 목록에서 뺀다',()=>{
 const b=memory(),store=create_work_store(b,ids),a=ctx();
 const {work}=store.save_temp(info,a.original,a.output(edit_draft(a.original,'precaution','X')),new Date());
 assert.equal(store.open(work.id).saved.current.draft.rows.find(r=>r.key==='precaution').text,'X');
 const raw=JSON.parse(b.m.get(works_key));raw[0].saved.current.draft.rows.find(r=>r.key==='lot').text='위조';raw.push({id:'bad'});b.m.set(works_key,JSON.stringify(raw));
 assert.equal(store.list().length,1);assert.throws(()=>store.open(work.id));
 b.m.set(works_key,'{깨진 값');assert.deepEqual(store.list(),[]);
});
test('저장 공간에 쓰지 못하면 ok=false, 저장소가 없으면 빈 목록',()=>{
 const a=ctx(),store=create_work_store({getItem:()=>null,setItem:()=>{throw new Error('quota');}},ids);
 assert.equal(store.save_temp(info,a.original,a.output(),new Date()).ok,false);
 assert.deepEqual(create_work_store(null).list(),[]);
});
test('지우기',()=>{const a=ctx(),store=create_work_store(memory(),ids),{work}=store.save_temp(info,a.original,a.output(),new Date());assert.equal(store.remove(work.id),true);assert.equal(store.list().length,0);});

const e=(value)=>({value,confirmed:Boolean(value)});
test('[저장] 필수 입력: 화면 빨간 칸과 같은 기준',()=>{
 const base=empty_production(p(),'sg','unit');
 assert.deepEqual(required_missing(base,'12개월',false),['제조일','로트 번호','라벨 부착 면적','현지 사업자']);
 assert.ok(required_missing(base,'알 수 없음',true).includes('기한'),'기간을 못 읽으면 기한 직접 입력 필요');
 const party={role:'importer',name:e('SG Foods'),address:e(''),country:'SG'};
 const filled={...base,manufactured_at:e('2026-11-01'),lot:e('L1'),local_parties:[party]};
 assert.deepEqual(required_missing(filled,'12개월',true),['현지 사업자 주소']);
 assert.deepEqual(required_missing({...filled,local_parties:[{...party,address:e('1 Road')}]},'12개월',true),[]);
 assert.deepEqual(required_missing(null,'12개월',true),['제조일','로트 번호','현지 사업자']);
});
test('포장 전환: 생산분 입력은 포장만 바꿔 이어받고 원본은 그대로',()=>{
 const from={...empty_production(p(),'sg','unit'),batch_id:'B',export_id:'E',lot:e('L1')};
 const to=carry_production(from,'outer');
 assert.equal(to.pack,'outer');assert.equal(to.lot.value,'L1');assert.equal(from.pack,'unit');
 to.lot.value='X';assert.equal(from.lot.value,'L1','깊은 복사');
});
test('포장 전환: 직접 고친 공통 문구만 이어받고 포장별 문구는 옮기지 않음',()=>{
 const product=p(),unit=generate_draft(product,'sg','unit'),outer=generate_draft(product,'sg','outer');
 const edited=edit_draft(edit_draft(unit,'precaution','Keep away'),'net_weight','999 g');
 const carried=carry_edits(edited,outer);
 assert.equal(carried.rows.find(r=>r.key==='precaution').text,'Keep away');assert.equal(carried.rows.find(r=>r.key==='precaution').status,'edited');
 assert.equal(carried.rows.find(r=>r.key==='net_weight').text,'','외박스 순중량은 개별 내용량과 다름');
 assert.equal(carry_edits(edited,generate_draft(product,'fr','outer')).edited,false,'다른 수출국은 이어받지 않음');
 assert.equal(carry_edits(unit,outer),outer,'고친 줄이 없으면 그대로');
});
test('수출자(선택): 비어 있으면 요구하지 않고, 한 칸이라도 입력하면 나머지 칸 요구',()=>{
 const party=(name,address,country)=>({name:e(name),address:e(address),country});
 assert.deepEqual(exporter_missing(null),[]);
 assert.deepEqual(exporter_missing(party('','','')),[]);
 assert.deepEqual(exporter_missing(party('Hyeum Co., Ltd.','','')),['수출자 주소','수출자 소재국']);
 assert.deepEqual(exporter_missing(party('Hyeum Co., Ltd.','Seoul','KR')),[]);
 const base={...empty_production(p(),'sg','unit'),manufactured_at:e('2026-11-01'),lot:e('L1'),local_parties:[{role:'importer',name:e('SG'),address:e('1 Road'),country:'SG'}]};
 assert.deepEqual(required_missing({...base,exporter:party('Hyeum Co., Ltd.','','')},'12개월',true),['수출자 주소','수출자 소재국']);
});

// ───── 12/4 PR #26 의견 2: 저장본 복원 ─────
test('저장본에 부착 면적 입력칸 값(빈칸 포함)을 담고 다시 열어도 그대로, 값 없이 저장한 예전 형식도 열림',()=>{
 const store=create_work_store(memory(),ids),a=ctx();
 store.save_temp(info,a.original,a.output(),new Date('2026-12-04T01:00:00Z'),{w:'',h:''});
 const w=store.list()[0];assert.deepEqual(w.saved.area_input,{w:'',h:''});
 assert.equal(store.open(w.id).saved.area_input.w,'');
 const old=create_work_store(memory(),ids),b=ctx(p(),'fr','unit');
 old.save_temp(info,b.original,b.output(),new Date('2026-12-04T02:00:00Z'));
 assert.equal(old.list()[0].saved.area_input,undefined,'예전 형식: 없는 정보를 만들어 넣지 않음');
 assert.equal(old.open(old.list()[0].id).saved.key,b.original.key);
});
test('빈 개별포장 저장본을 열 때 외박스 입력(LOT·주의 문구)은 따라오지 않음: 이어받기는 불러온 초안(pinned)에는 적용하지 않는 규칙의 데이터 부분',()=>{
 // 포장 전환 이어받기 함수는 그대로 쓰이지만 불러온 저장본은 저장된 초안·입력을 그대로 쓴다(workspace의 pinned 규칙).
 const product=p(),unit=ctx(product,'fr','unit'),outer=ctx(product,'fr','outer');
 const outer_edit=edit_draft(outer.original,'precaution','Outer only');
 const store=create_work_store(memory(),ids);
 store.save_temp(info,unit.original,unit.output(),new Date('2026-12-04T01:00:00Z'));
 const saved=store.open(store.list()[0].id).saved;
 assert.equal(saved.current.draft.rows.find(r=>r.key==='precaution').text,'','저장된 개별포장 주의 문구는 빈 값 그대로');
 assert.equal(saved.current.production,undefined,'빈 상태 저장 = 생산분 입력 없음(외박스 LOT가 섞이지 않음)');
 // 일반 전환 이어받기(불러온 저장본이 아닌 경우)는 기존대로 공통 문구만 이어받음
 assert.equal(carry_edits(outer_edit,unit.original).rows.find(r=>r.key==='precaution').text,'Outer only');
});
