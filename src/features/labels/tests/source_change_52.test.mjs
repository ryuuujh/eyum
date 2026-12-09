// 12/9 발견 사항 52: 제품 관리 원자료가 바뀐 뒤 저장본을 열 때 미리보기가 통째로 사라지던 문제.
// 원자료 변경 감지(source_signature)는 그대로 두고, 저장 당시 자동 초안과 지금 자동 초안의 "줄별 원문"을 비교해 실제 바뀐 줄만 다룬다.
// 모의 제품 응답만 사용한다. ★ 실제 브라우저 화면·실제 저장본·실제 AI·DB·PDF는 검증하지 않았다(소스 문자열 검사는 화면 연결 확인용).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,source_signature} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {reconcile_source} from '../services/source_reconcile.ts';
import {allergen_summary} from '../services/ai_translation.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
import {merge_back} from '../services/meaning_request.ts';
import {untranslated_row_keys,make_guard,apply_selective_translation} from '../services/saved_translation.ts';
import {build_ai_request} from '../services/ai_translation.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const conf=(r,k,v)=>{let f=r.fields.find(x=>x.key===k);if(!f){f={key:k,scope:'product',component:null,field:k.split('.').pop(),label:k,value:null,raw:null,status:'missing',usable:false};r.fields.push(f);}Object.assign(f,{raw:v,value:typeof v==='string'?v:JSON.stringify(v),status:'confirmed',status_label:'확인됨',usable:true});};
const mk=mut=>{const r=base();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resum(r)));};
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];
const pure=(p,c,k)=>fill_from_product(p,generate_draft(p,c,k));
const OLD=r=>conf(r,'product.storage_text','직사광선을 피해 서늘한 곳에 보관');
const NEW_STORAGE=r=>conf(r,'product.storage_text','냉동(-18℃ 이하) 보관');
// 저장 당시(OLD) 상태: 자동 초안 + 사용자가 몇 줄을 고친 저장본
const saved=(c,k,edits={})=>{const p=mk(OLD);const original=pure(p,c,k);let current=original;for(const [key,text] of Object.entries(edits))current=edit_draft(current,key,text);return {p,original,current,loaded:Object.fromEntries(current.rows.filter(r=>r.status==='edited').map(r=>[r.key,r.text]))};};
const rec=(s,p_new,c,k,loaded=s.loaded)=>reconcile_source(s.original,s.current,pure(p_new,c,k),pure(p_new,c,k),loaded);
const row=(d,k)=>d.rows.find(r=>r.key===k);
const RES=()=>label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});

test('52 신규 제품 관리 필드만 추가돼 서명이 달라진 경우: 줄은 하나도 바뀌지 않으므로 저장본 문구(직접 수정 포함)가 그대로 미리보기에 남는다(FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of COMBOS){
  const s=saved(c,k,{precaution:'Keep dry.'});
  const p_new=mk(r=>{OLD(r);r.food_type_kr=null;r.report_no=null;r.label_nutrition=null;});
  assert.notEqual(source_signature(p_new),s.current.source_signature,'원자료 변경은 감지된다(우회 없음)');
  const out=rec(s,p_new,c,k);
  assert.ok(out,`${c}/${k}`);assert.deepEqual(out.followed,[]);assert.deepEqual(out.conflicts,[]);
  assert.deepEqual(out.draft.rows,s.current.rows,'줄 내용 불변');assert.equal(row(out.draft,'precaution').text,'Keep dry.');
  assert.equal(out.draft.source_signature,source_signature(p_new),'새 서명으로 새 값 기준 검증');
 }
});
test('52 실제로 바뀐 줄만 다룬다: 고치지 않은 줄은 새 값을 따르고, 직접 고친 줄은 덮어쓰지 않고 다시 확인할 줄로 남으며, 관계없는 직접 수정은 그대로다(FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of COMBOS){
  const p_new=mk(NEW_STORAGE);
  if(k==='outer'){ // 외박스는 보관 줄을 채우지 않으므로 바뀐 줄이 없다
   const s=saved(c,k,{precaution:'Keep dry.'});const out=rec(s,p_new,c,k);assert.deepEqual(out.followed,[]);assert.deepEqual(out.conflicts,[]);continue;
  }
  // 보관 줄을 고치지 않은 저장본: 새 값을 따른다 / 관계없는 직접 수정(주의 문구)은 유지
  const a=saved(c,k,{precaution:'Keep dry.'});const ra=rec(a,p_new,c,k);
  assert.deepEqual(ra.followed.map(x=>x.key),['storage']);assert.deepEqual(ra.conflicts,[]);
  assert.equal(row(ra.draft,'storage').text,'냉동(-18℃ 이하) 보관');assert.equal(row(ra.draft,'precaution').text,'Keep dry.');
  // 보관 줄을 직접 고친 저장본: 문구를 덮어쓰지 않고 다시 확인할 줄
  const b=saved(c,k,{storage:'Store in a cool place.',precaution:'Keep dry.'});const rb=rec(b,p_new,c,k);
  assert.deepEqual(rb.conflicts.map(x=>x.key),['storage']);assert.deepEqual(rb.followed,[]);
  assert.equal(row(rb.draft,'storage').text,'Store in a cool place.','직접 고친 문구 보존');assert.equal(row(rb.draft,'storage').status,'edited');
  // 입력 객체는 바뀌지 않는다(저장본 자동 변경 방지)
  const before=JSON.stringify([b.original,b.current]);rec(b,p_new,c,k);assert.equal(JSON.stringify([b.original,b.current]),before);
  // 사용자가 그 줄을 다시 고치면(저장본을 연 때와 문구가 달라지면) 다시 확인한 것으로 본다
  const re=reconcile_source(b.original,edit_draft(b.current,'storage','Store frozen at -18C or below.'),pure(p_new,c,k),pure(p_new,c,k),b.loaded);
  assert.deepEqual(re.conflicts,[]);assert.equal(row(re.draft,'storage').text,'Store frozen at -18C or below.');
 }
});
test('52 변경 원자료와 직접 수정이 충돌하는 줄은 검증 완료로 치지 않는다: 기준이 없으면(이번 화면에서 고친 초안) 보수적으로 모두 다시 확인, 비교할 수 없으면 null(기존처럼 멈춤)',()=>{
 const c='sg',k='unit',p_new=mk(NEW_STORAGE),s=saved(c,k,{storage:'Store in a cool place.'});
 assert.deepEqual(reconcile_source(s.original,s.current,pure(p_new,c,k),pure(p_new,c,k),undefined).conflicts.map(x=>x.key),['storage']);
 assert.equal(reconcile_source(undefined,s.current,pure(p_new,c,k),pure(p_new,c,k),s.loaded),null,'저장 당시 자동 초안 없음');
 assert.equal(reconcile_source(s.original,s.current,undefined,undefined,s.loaded),null);
 const other_pack=pure(p_new,c,'outer');assert.equal(reconcile_source(s.original,s.current,other_pack,other_pack,s.loaded),null,'줄 구성·포장이 다르면 비교하지 않음');
 const same=reconcile_source(s.original,s.current,pure(s.p,c,k),pure(s.p,c,k),s.loaded);assert.equal(same,null,'원자료가 같으면(서명 같음) 비교할 필요 없음');
});
test('52 충돌 줄이 있으면 최종 저장이 막힌다(source_conflict). 충돌이 없으면 이 사유는 없다',()=>{
 const none=final_save_blockers({missing_inputs:[],result:RES()});assert.ok(!none.some(b=>b.id==='source_conflict'));
 const b=final_save_blockers({missing_inputs:[],result:RES(),source_conflicts:['보관 방법']}).find(x=>x.id==='source_conflict');
 assert.ok(b&&b.lines.includes('보관 방법')&&b.title.includes('다시 확인'));
});
test('52 원재료별 allergen_status 최신 확인 없이는 원자료 변경이 정리돼도 최종 저장이 열리지 않는다(필드 누락·needs_check는 의심 유지, confirmed만 해제)',()=>{
 const ing=(st)=>({name:'건새우',name_en:'Dried shrimp',origin:'국산',is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens:['갑각류'],labeled_pct:null,pct_basis:null,children:[],...(st===undefined?{}:{allergen_status:st})});
 for(const st of [undefined,'needs_check']){
  const p_new=mk(r=>{OLD(r);r.components[0].ingredients=[ing(st)];r.components.slice(1).forEach(c=>{c.ingredients=[];});});
  const sus=allergen_summary(p_new,'sg',null).unresolved;assert.equal(sus.length,1,String(st));
  assert.ok(final_save_blockers({missing_inputs:[],result:RES(),allergen_suspicions:sus}).some(b=>b.id==='allergen_suspected'));
 }
 const ok=mk(r=>{OLD(r);r.components[0].ingredients=[ing('confirmed')];r.components.slice(1).forEach(c=>{c.ingredients=[];});});
 assert.equal(allergen_summary(ok,'sg',null).unresolved.length,0);
});
test('52 번역·한국어 뜻은 문구가 실제로 바뀐 줄에서만 무효화된다: 새 값을 따른 줄에는 이전 뜻이 붙지 않고, 바뀌지 않은 줄의 뜻은 유지된다',()=>{
 const c='sg',k='unit',s=saved(c,k,{precaution:'Keep dry.'}),p_new=mk(NEW_STORAGE);
 const out=rec(s,p_new,c,k);
 const old_storage=row(s.current,'storage').text,old_note=row(s.current,'precaution').text;
 const store={storage:{text:'옛 한국어 뜻',for_text:old_storage},precaution:{text:'건조하게 보관',for_text:old_note}};
 const merged=merge_back(out.draft,store);
 assert.equal(row(merged,'storage').back,undefined,'바뀐 줄에는 이전 뜻을 붙이지 않음');
 assert.equal(row(merged,'precaution').back?.text,'건조하게 보관','바뀌지 않은 줄의 뜻은 유지');
});
test('52 정리된 초안은 그대로 저장·복원할 수 있고(저장 검증 통과), 저장소의 기존 저장본은 읽기만 해서 바뀌지 않는다(모의 저장소)',async()=>{
 for(const [c,k] of [['sg','unit'],['fr','unit']]){
  const s=saved(c,k,{precaution:'Keep dry.'}),p_new=mk(NEW_STORAGE),out=rec(s,p_new,c,k);
  const a=ctx(p_new,c,k),output=a.output(out.draft);
  const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));
  const r=await repo.save('temp',info,out.original,output,new Date('2026-12-09T01:00:00Z'),undefined,null);assert.equal(r.ok,true,`${c}/${k}`);
  const back=(await repo.open(r.work.id)).saved.current.draft;assert.equal(row(back,'storage').text,'냉동(-18℃ 이하) 보관');assert.equal(row(back,'precaution').text,'Keep dry.');assert.equal(back.source_signature,source_signature(p_new));
 }
});
test('52 화면 연결(소스 검사): 서명 비교는 그대로 두고 줄 단위 비교를 쓰며, 충돌 시 저장·출력을 막고, 비교할 수 없을 때는 저장 당시 미리보기를 읽기 전용으로 보여 주며 새 버튼을 만들지 않는다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("draft.source_signature!==source_signature(selected)"),'원자료 변경 감지 유지');
 assert.ok(ws.includes('reconcile_source('));
 assert.ok(ws.includes('stale||source_conflicts.length)return;'),'임시·최종 저장 함수 차단');
 assert.ok(ws.includes('!source_conflicts.length}'),'출력 버튼 차단');
 assert.ok(/nutrition=\{null\}/.test(ws),'비교 불가 시 저장 당시 줄만 읽기 전용(영양표는 최신 값과 섞지 않음)');
 assert.ok(ws.includes('최신 제품 관리 값으로 검증된 라벨이 아닙니다'));
 assert.equal((ws.match(/onClick=\{refill\}/g)??[]).length,1,'버튼은 기존 하나뿐');
 assert.ok(!/source_signature\s*=\s*source_signature\(selected\)/.test(ws),'서명만 갱신하는 코드 없음');
});
test('52 보완: 원자료가 바뀐 저장본의 자동 번역은 정리된(새 서명) 초안에 적용된다 — 옛 서명 초안에 적용하면 모든 번역이 거절돼 한국어가 그대로 남던 문제',()=>{
 const c='sg',k='unit',s=saved(c,k),p_new=mk(r=>{OLD(r);r.food_type_kr=null;});
 const out=rec(s,p_new,c,k);assert.ok(out);
 const keys=untranslated_row_keys(out.draft);assert.ok(keys.includes('ingredients'),keys.join(','));
 const q=build_ai_request(p_new,c);
 const ai={country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:[],components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:x.name,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:'Ing '+i.path,origin_text:null,back_ko:i.name,groups:[],uncertain:false,conflict:false,note:''}))}))};
 const guard=make_guard(p_new,out.draft,keys);
 assert.ok(apply_selective_translation(p_new,out.draft,ai,guard).applied.includes('ingredients'),'정리된 초안에는 적용됨');
 assert.equal(apply_selective_translation(p_new,s.current,ai,guard).applied.length,0,'옛 서명 초안에는 서명 불일치로 거절됨(이전 증상)');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('const cur=source_review?current_ref.current.shown:stored')&&ws.includes('if(source_conflicts.length)return;'));
});
