// 2026-12-13 PR #59 검토(브라우저 재현 3건) 반영.
//  ① PDF 출력 확인을 체크한 뒤 LOT·수입자명 등 라벨 내용이 바뀌면 체크를 쓰지 않는다(다시 확인해야 출력).
//  ② SG에서 영양정보 패널 "표시 의무 있음"을 골랐는데 수치를 낼 수 없으면(패널 전체가 확인 필요) 최종 저장도 막는다.
//  ③ SG LOT 생략 확인은 로트 번호를 넣었다 지우거나 제조일·기한을 바꾸면 풀린다. 체크하기 전에는 줄 옆 표시가 [확인됨]이 아니다.
// 모의 제품·입력만 사용. 실제 DB·AI 호출 없음. 화면 동작(브라우저)은 이 시험으로 확인하지 못한다 — 화면 코드는 소스 문자열로만 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,reset_lot_omission} from '../services/workspace_state.ts';
import {lot_omission_problem} from '../services/label_output.ts';
import {output_checks,output_check_problems,output_checks_left,sg_nip_required_reasons,pick_output_check} from '../services/output_checks.ts';
import {final_save_blockers,sg_nutrition_required_basis} from '../services/final_save_gate.ts';
import {print_content_key,actual_checks_for,actual_checks_reset,empty_actual_checks,actual_print_gate} from '../services/actual_print_gate.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const TODAY='2026-12-13';
const sg_input=(over={})=>{const p=product();return {...empty_production(p,'sg','unit'),batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',
 manufactured_at:entry('2026-12-01'),expiry_at:entry('2027-06-01'),lot:entry(''),lot_enabled:false,manufactured_enabled:true,
 local_parties:[{...empty_local_party('sg'),role:'importer',name:entry('Importer'),address:entry('1 Road')}],...over};};

// ───── ① 출력 확인 체크는 체크한 순간의 내용에만 유효 ─────
const rows=(lot,importer)=>[{key:'product_name',text:'Rice cake'},{key:'lot',text:`Lot number: ${lot}`},{key:'importer',text:`Imported by: ${importer}`}];
const key_of=(lot,importer,over={})=>print_content_key({country:'sg',pack:'unit',part:'all',rows:rows(lot,importer),nutrition:{rows:[{ko:'열량',value:'100'}]},...over});

test('① 내용 지문: LOT·수입자명·영양 수치·포장·출력 단위가 바뀌면 달라지고, 같으면 같다',()=>{
 const base=key_of('L1','Importer A');
 assert.equal(key_of('L1','Importer A'),base);
 assert.notEqual(key_of('L2','Importer A'),base,'LOT 변경');
 assert.notEqual(key_of('L1','Importer B'),base,'수입자명 변경');
 assert.notEqual(key_of('L1','Importer A',{nutrition:{rows:[{ko:'열량',value:'120'}]}}),base,'영양 수치 변경');
 assert.notEqual(key_of('L1','Importer A',{pack:'outer'}),base,'포장 변경');
 assert.notEqual(key_of('L1','Importer A',{part:'info'}),base,'출력 단위 변경');
});

test('① 체크 뒤 LOT·수입자명이 바뀌면 체크가 풀리고 실제 출력 판정이 "담당자 법령 확인 미완료"로 막힌다(재현)',()=>{
 const checked={content:true,same_pack:true,covers_all:true,same_view:true},at=key_of('L1','Importer A');
 const gate=c=>actual_print_gate({country:'sg',signed_in:true,content_blockers:[],dimensions_confirmed:true,fit_ok:true,min_x_height_mm:2,largest_surface_cm2:null,part:'all',split:null,reviewer:'담당자',legal_check_confirmed:c.content});
 // 내용 그대로: 체크 유지·출력 허용
 assert.deepEqual(actual_checks_for(checked,at,at),checked);
 assert.equal(gate(actual_checks_for(checked,at,at)).allowed,true);
 assert.equal(actual_checks_reset(checked,at,at),false);
 // 예전 동작(체크를 내용과 묶지 않음)이면 바뀐 내용으로도 출력이 허용됐다
 assert.equal(gate(checked).allowed,true,'재현: 체크만 보면 허용');
 for(const now of [key_of('L2','Importer A'),key_of('L1','Importer B')]){
  const live=actual_checks_for(checked,at,now);
  assert.deepEqual(live,empty_actual_checks());
  const g=gate(live);
  assert.equal(g.allowed,false);assert.ok(g.blockers.includes('담당자 법령 확인 미완료'),g.blockers.join());
  assert.equal(actual_checks_reset(checked,at,now),true,'풀렸다는 안내');
 }
 // 아직 아무것도 체크하지 않았으면 안내하지 않는다
 assert.equal(actual_checks_reset(empty_actual_checks(),null,at),false);
 assert.deepEqual(actual_checks_for(checked,null,at),empty_actual_checks(),'체크한 내용 기록이 없으면 체크로 치지 않음');
});

test('① 분리 출력 확인도 내용이 바뀌면 풀려 분리 부착 사유로 막힌다',()=>{
 const checked={content:true,same_pack:true,covers_all:true,same_view:true};
 const live=actual_checks_for(checked,key_of('L1','A',{part:'info'}),key_of('L9','A',{part:'info'}));
 const g=actual_print_gate({country:'fr',signed_in:true,content_blockers:[],dimensions_confirmed:true,fit_ok:true,min_x_height_mm:2,largest_surface_cm2:null,part:'info',reviewer:'담당자',legal_check_confirmed:live.content,
  split:{same_pack:live.same_pack,covers_all_mandatory:live.covers_all,name_and_quantity_same_view:live.same_view}});
 assert.equal(g.allowed,false);
 assert.ok(g.blockers.some(b=>b.startsWith('분리 부착: 기존 포장')),g.blockers.join());
});

test('① 화면: 출력 확인 칸·출력 판정 모두 내용과 묶인 체크(live_checks)를 쓰고, 체크할 때 내용 지문을 적는다',()=>{
 const w=src('components/label_workspace.tsx');
 assert.match(w,/const live_checks=\(part:LabelPart\)=>actual_checks_for\(actual_checks,actual_checked_key,print_key\(part\)\)/);
 assert.match(w,/const by=actual_by\.trim\(\),c=live_checks\(part\)/,'출력 판정');
 assert.match(w,/pre=actual_preview\(part\),c=live_checks\(part\)/,'출력 확인 칸');
 assert.match(w,/set_actual_checks\(next\);set_actual_checked_key\(print_key\(part\)\)/);
 assert.ok(!/onChange=\{e=>set_actual_checks\(/.test(w),'체크박스가 내용 지문 없이 체크를 바꾸지 않는다');
 assert.match(w,/라벨 내용이 바뀌어 확인이 풀림/);
 // 지문은 시트에 찍히는 줄(export_rows)과 영양표로 만든다
 assert.match(w,/print_content_key\(\{country:country_code,pack,part,rows:export_rows,nutrition:sg_nip_omitted\?null:nutrition,mark_mm:output_mark\(part\)\?\.mm\}\)/);
});

// ───── ② SG 영양정보 패널 "표시 의무 있음" + 수치 보류 → 최종 저장 차단 ─────
const held=['식이섬유 값 없음'];
const ok_result={action:[],allergen_held:false};
test('② "표시 의무 있음"을 골랐고 수치가 보류면 보류 이유를 돌려준다 · 그 밖에는 빈 목록',()=>{
 assert.deepEqual(sg_nip_required_reasons({sg_nip_duty_yes:true},held),held);
 assert.deepEqual(sg_nip_required_reasons({sg_nip_duty_yes:true},[]),[],'수치가 나오면 막지 않음');
 assert.deepEqual(sg_nip_required_reasons({sg_nip_duty_yes:true},undefined),[]);
 assert.deepEqual(sg_nip_required_reasons({sg_nip_duty_none:true},held),[],'의무 없음: 빼기 확인이 따로 막는다');
 assert.deepEqual(sg_nip_required_reasons(undefined,held),[],'고르기 전: 필수 확인이 따로 막는다');
 assert.deepEqual(sg_nip_required_reasons({sg_nip_duty_yes:true,sg_nip_duty_none:true},held),[],'모순 상태: 다시 선택 사유가 따로 막는다');
});

test('② 최종 저장 차단: 예전에는 이 상태에서 차단 사유가 없었다(재현) → 이제 nutrition_required로 막고 근거는 싱가포르',()=>{
 const state=pick_output_check(output_checks('sg','unit',{sg_nutrition_held:true}),{},'sg_nip_duty_yes',true);
 // "표시 의무 있음"을 고르면 필수 확인 묶음은 통과한다 → 다른 차단 사유가 없었다
 const checks=output_checks('sg','unit',{sg_nutrition_held:true,sg_nip_duty_none:false});
 assert.ok(!output_check_problems(checks,state).some(p=>p.includes('영양정보 패널')),'확인 묶음은 통과');
 assert.deepEqual(final_save_blockers({missing_inputs:[],result:ok_result}),[],'재현: 사유를 넘기지 않으면 저장 가능');
 const blockers=final_save_blockers({missing_inputs:[],result:ok_result,nutrition_required:sg_nip_required_reasons(state,held),nutrition_required_basis:sg_nutrition_required_basis});
 assert.equal(blockers.length,1);
 assert.equal(blockers[0].id,'nutrition_required');
 assert.match(blockers[0].title,/싱가포르 영양정보 패널 표시 의무 있음/);
 assert.ok(!blockers[0].title.includes('EU 1169/2011'));
 assert.deepEqual(blockers[0].lines,held);
 // 근거를 주지 않으면 예전 FR 문구 그대로
 assert.match(final_save_blockers({missing_inputs:[],result:ok_result,nutrition_required:held})[0].title,/EU 1169\/2011 제9조 제1항\(l\)/);
});

test('② 화면: SG는 표시 의무 선택으로, FR 개별포장은 예전처럼 영양표 필수 사유를 최종 저장 판정에 넘긴다',()=>{
 const w=src('components/label_workspace.tsx');
 assert.match(w,/const sg_nutrition_required=country_code==='sg'\?sg_nip_required_reasons\(context\?\.output_checks,nutrition\?\.label_held_reasons\):\[\]/);
 assert.match(w,/const nutrition_required=country_code==='fr'&&pack==='unit'\?nutrition\?\.label_held_reasons\?\?\[\]:sg_nutrition_required/);
 assert.match(w,/nutrition_required,nutrition_required_basis:country_code==='sg'\?sg_nutrition_required_basis:undefined/);
});

// ───── ③ SG LOT 생략 확인 ─────
const printed=(over={})=>sg_input({output_checks:{sg_lot_printed:true},...over});
test('③ 재현 순서: 인쇄 완료 체크 → 새 LOT 입력 → 제조일 변경 → LOT 삭제 → 생략 확인이 풀려 다시 막힌다',()=>{
 const p=product();
 let cur=printed();
 assert.equal(lot_omission_problem(p,'sg',cur,TODAY),null,'체크한 직후: 생략 허용');
 // 화면과 같은 순서로 바뀐 입력을 reset_lot_omission에 통과시킨다
 const step=next=>{cur=reset_lot_omission(cur,next);};
 step({...cur,lot:entry('LOT-NEW'),lot_enabled:true});
 assert.equal(cur.output_checks.sg_lot_printed,false,'LOT를 넣으면 생략 확인이 풀린다');
 step({...cur,manufactured_at:entry('2026-12-05')});
 step({...cur,lot:entry(''),lot_enabled:false});
 assert.equal(cur.output_checks.sg_lot_printed,false);
 assert.ok(lot_omission_problem(p,'sg',cur,TODAY),'LOT 없이 출력되지 않고 생략 조건 사유가 다시 뜬다');
 // 고치기 전 동작(확인을 그대로 둠)이면 LOT 없이 통과했다
 assert.equal(lot_omission_problem(p,'sg',printed({manufactured_at:entry('2026-12-05')}),TODAY),null,'재현: 확인이 남으면 생략 허용');
});

test('③ 로트 칸이 비어 있는 채로 제조일이나 기한만 바꿔도 풀린다 · 다른 입력만 바꾸면 유지',()=>{
 const cur=printed();
 assert.equal(reset_lot_omission(cur,{...cur,manufactured_at:entry('2026-12-02')}).output_checks.sg_lot_printed,false);
 assert.equal(reset_lot_omission(cur,{...cur,expiry_at:entry('2027-07-01')}).output_checks.sg_lot_printed,false);
 const same=reset_lot_omission(cur,{...cur,local_parties:[]});
 assert.equal(same.output_checks.sg_lot_printed,true);
 // 저장본처럼 확인과 LOT 값이 함께 있던 상태에서 LOT를 지워도 확인은 풀린다
 const saved=printed({lot:entry('OLD'),lot_enabled:true});
 assert.equal(reset_lot_omission(saved,{...saved,lot:entry(''),lot_enabled:false}).output_checks.sg_lot_printed,false);
});

test('③ 방금 체크한 것은 풀지 않는다 · 다른 확인은 건드리지 않는다',()=>{
 const before=sg_input({output_checks:{food_name:true}});
 const after=reset_lot_omission(before,{...before,output_checks:{food_name:true,sg_lot_printed:true}});
 assert.equal(after.output_checks.sg_lot_printed,true);
 const cur=sg_input({output_checks:{food_name:true,sg_lot_printed:true}});
 const next=reset_lot_omission(cur,{...cur,lot:entry('X'),lot_enabled:true});
 assert.deepEqual(next.output_checks,{food_name:true,sg_lot_printed:false});
 // 확인이 없으면 받은 입력을 그대로 돌려준다
 const plain=sg_input();const changed={...plain,lot:entry('X')};
 assert.equal(reset_lot_omission(plain,changed),changed);
});

test('③ 줄 옆 표시: SG LOT 생략 확인은 체크 전 남은 확인 1건([확인됨] 아님), 체크하면 0건 · 차단 사유 문장은 여전히 한 곳에서만',()=>{
 const lot_check=output_checks('sg','unit',{sg_nutrition_held:false,sg_lot_empty:true}).filter(c=>c.id==='sg_lot_printed');
 assert.equal(lot_check.length,1);
 assert.equal(output_check_problems(lot_check,{}).length,0,'재현: 예전에는 이 수로 표시를 정해 [확인됨]이었다');
 assert.equal(output_checks_left(lot_check,{}),1);
 assert.equal(output_checks_left(lot_check,undefined),1);
 assert.equal(output_checks_left(lot_check,{sg_lot_printed:true}),0);
 // 다른 확인은 두 함수의 수가 같다(묶음은 하나로 셈)
 const all=output_checks('sg','unit',{sg_nutrition_held:false}),state={sg_nip_duty_yes:true};
 assert.equal(output_checks_left(all,state),output_check_problems(all,state).length);
 const sheet=src('components/label_sheet.tsx');
 assert.match(sheet,/const left = output_checks_left\(checks, state\)/);
});

test('③ 화면: 생산분 입력이 바뀔 때마다 reset_lot_omission을 거친다',()=>{
 assert.match(src('components/label_workspace.tsx'),/next=reset_lot_omission\(context,changed\.input\)/);
});
