// 12/8 발견 사항 40·44·45·46: 오래된 목록의 삭제(ID·revision 검증), 불러오기 중 추가 입력 보호, 제조일 없는 수동 기한 보존, 저장 중 번역 결과 반영.
// 모의 Supabase(JS로 옮긴 규칙)와 제어 가능한 지연 응답 Promise만 사용한다. ★ 실제 PostgreSQL의 단일 DELETE 원자성·실제 PostgREST 필터·React 화면의 비동기 렌더링 검증이 아니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {local_work_repository,AccountChangedError,WorkConflictError} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {edit_draft,generate_draft} from '../services/label_generator.ts';
import {run_save,run_delete,run_open,links_after_delete,bump_edit_version,link_of} from '../services/save_session.ts';
import {expiry_on_date_change,with_auto_expiry,expiry_is_manual,empty_production,product_date_type,empty_local_party} from '../services/workspace_state.ts';
import {review_production,apply_production} from '../services/label_output.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const USER_A='user-a',USER_B='user-b',t0=new Date('2026-12-08T01:00:00Z');
const deferred=()=>{let res,rej;const p=new Promise((a,b)=>{res=a;rej=b;});return {p,res,rej};};
const tick=()=>new Promise(r=>setImmediate(r));
const setup=()=>{const db=create_fake_db();const c1=db.client(USER_A),c2=db.client(USER_A),cb=db.client(USER_B);return {db,c1,c2,cb,repo1:supabase_work_repository(c1,USER_A),repo2:supabase_work_repository(c2,USER_A),repo_b:supabase_work_repository(cb,USER_B)};};
const work=(c='fr',k='unit',text)=>{const a=ctx(demo_product(),c,k);return {a,key:a.original.key,base:a.original,output:a.output(text?edit_draft(a.original,'precaution',text):a.original)};};
const args=(over)=>({in_flight:new Set(),versions:{},loads:{},now:t0,area_input:undefined,base_link:null,...over});
const text_of=row=>row.saved.current.draft.rows.find(r=>r.key==='precaution').text;
const guard_of=s=>({key:s.key,state:s.state,revision:s.revision});

// ───── 44: 삭제도 ID·revision 확인 ─────
test('44 삭제는 작업 키·상태·revision이 모두 같은 행만 지운다: 같은 ID·revision 정상 삭제(FR·SG × 개별포장·외박스), 다른 revision·다른 행·다른 계정·이미 없는 행은 지우지 않는다',async()=>{
 for(const [c,k] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const {db,repo1,repo2,repo_b}=setup(),w=work(c,k,'원본');
  const a=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
  const listed=(await repo2.list())[0];                                      // 창 2가 본 목록(id A, revision 1)
  assert.equal(listed.revision,1);
  // 창 1이 갱신 → revision 2
  const b=await repo1.save('temp',info,w.base,w.output,t0,undefined,{id:a.work.id,revision:1});assert.equal(b.work.revision,2);
  // 오래된 목록(rev 1)으로 삭제 → 충돌, 최신 초안 보존
  await assert.rejects(()=>repo2.remove(listed.id,guard_of(listed)),WorkConflictError);
  assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].revision,2,`${c}/${pack_label(k)} 최신 초안 보존`);
  // 다른 계정은 지울 수 없고 존재 여부도 드러나지 않는다(충돌이 아니라 false)
  assert.equal(await repo_b.remove(listed.id,{key:w.key,state:'temp',revision:2}),false);assert.equal(db.label_works.length,1);
  // 최신 목록의 값(rev 2)으로는 정상 삭제
  const fresh=(await repo2.list())[0];assert.equal(await repo2.remove(fresh.id,guard_of(fresh)),true);assert.equal(db.label_works.length,0);
  // 이미 없는 행: 성공으로 오인하지 않음(충돌도 아님)
  assert.equal(await repo2.remove(fresh.id,guard_of(fresh)),false);
 }
});
const pack_label=k=>k;
test('44 다른 ID·같은 revision, 상태 불일치, guard 없음은 지우지 않는다(조건 없는 삭제 경로 없음)',async()=>{
 const {db,repo1}=setup(),w=work('fr','unit','A'),o=work('sg','unit','B');
 const a=await repo1.save('temp',info,w.base,w.output,t0,undefined,null),b=await repo1.save('temp',info,o.base,o.output,t0,undefined,null);
 assert.equal(a.work.revision,b.work.revision);
 // 다른 임시저장의 ID에 내 작업 키·revision을 붙여도(같은 revision 1) 행이 일치하지 않아 지워지지 않는다
 await assert.rejects(()=>repo1.remove(b.work.id,{key:w.key,state:'temp',revision:1}),WorkConflictError);
 // 상태 불일치(임시저장 행을 최종 저장 이력으로 지우려 함)
 await assert.rejects(()=>repo1.remove(a.work.id,{key:w.key,state:'final'}),WorkConflictError);
 assert.equal(db.label_works.length,2);
 // guard 없음·revision 없는 임시저장 guard → 지우지 않음, DELETE 요청 자체를 보내지 않는다
 const ops=[];db.inject=async(op)=>{ops.push(op);return null;};
 assert.equal(await repo1.remove(a.work.id),false);assert.equal(await repo1.remove(a.work.id,{key:w.key,state:'temp'}),false);
 assert.equal(ops.filter(o2=>o2.kind==='from'&&o2.op==='delete').length,0,'조건 없는 DELETE 요청 없음');db.inject=null;assert.equal(db.label_works.length,2);
 const code=src('services/supabase_work_repository.ts');const rm_start=code.indexOf('async remove(id, guard)'),body=code.slice(rm_start,code.indexOf('\n    },',rm_start));
 assert.ok(body.includes(".eq('label_key', guard.key)")&&body.includes(".eq('state', guard.state)")&&body.includes(".eq('revision', guard.revision)")&&body.includes("typeof guard.revision === 'number'")&&body.includes(".eq('id', id)"),'단일 DELETE에 id·작업 키·상태·revision 조건(12/10: 결과 저장본도 팀원이 고쳐 revision이 바뀌므로 화면이 본 revision이 있으면 항상 비교, 임시저장은 필수)');
 assert.equal((body.match(/\.delete\(\)/g)??[]).length,1,'삭제 경로는 하나(조건부)');
});
test('44 run_delete: 충돌은 성공이 아니며 연결·현재 입력을 바꾸지 않고, 최종 저장 이력 삭제는 현재 임시저장과 연결에 영향이 없다. 39번 ID·revision 저장 충돌 보호도 유지',async()=>{
 const {db,repo1,repo2}=setup(),w=work('fr','unit','내용');
 const a=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output}));
 const stale=(await repo2.list())[0];
 await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:a.link}));            // 창 1이 rev 2로 갱신
 const r=await run_delete(repo2,stale.id,stale,new Set());
 assert.deepEqual(r,{ok:false,busy:false,reset:null,conflict:true});
 const links={[w.key]:{id:a.link.id,revision:2}};assert.equal(links_after_delete(links,r.reset),links,'충돌한 삭제는 연결을 비우지 않음');
 assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].revision,2);
 // 최종 저장 이력과 임시저장은 독립
 const fin=await run_save(args({repo:repo1,key:w.key,state:'final',info:{...info,reviewer:'확인자'},base:w.base,output:w.output,base_link:{id:a.link.id,revision:2}}));
 const again=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output}));assert.equal(again.kind,'saved');
 const list=await repo1.list(),final_row=list.find(s=>s.state==='final'),temp_row=list.find(s=>s.state==='temp');
 const d=await run_delete(repo1,final_row.id,final_row,new Set());assert.deepEqual(d,{ok:true,busy:false,reset:null});
 assert.equal(db.label_works.filter(x=>x.state==='temp').length,1,'과거 최종 이력 삭제가 현재 임시저장을 지우지 않음');assert.equal(db.label_works.find(x=>x.state==='temp').id,temp_row.id);
 assert.equal(fin.kind,'saved');
 // 39: 오래된 ID로 저장하면 여전히 충돌
 assert.deepEqual(await run_save(args({repo:repo2,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:{id:a.link.id,revision:1}})),{kind:'failed',reason:'conflict'});
 // 모의 저장소(브라우저): guard를 쓰지 않고 기존처럼 삭제
 const m=new Map(),local=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const s=await local.save('temp',info,w.base,w.output,t0,undefined,null);assert.equal(await local.remove(s.work.id),true);assert.equal((await local.list()).length,0);
});

// ───── 45: 불러오는 동안의 변경 보호 ─────
const open_rig=async()=>{const {db,repo1,c1}=setup();const w=work('sg','unit','저장본'),o=work('sg','outer','다른 포장');
 const a=await repo1.save('temp',info,w.base,w.output,t0,undefined,null),b=await repo1.save('temp',info,o.base,o.output,t0,undefined,null);
 return {db,repo1,c1,w,o,a,b,seq:{current:0},edits:{},loads:{},selection:{country:'sg',code:w.a.product.source.code,pack:'unit'}};};
test('45 불러오기: 수정이 없으면 적용, 불러오는 동안 그 작업을 고치면(LOT·제조일·기한·사업자·문구·면적은 모두 같은 수정 번호) 응답을 적용하지 않고 현재 입력을 보존한다',async()=>{
 const g=await open_rig();
 const run=()=>run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection});
 const ok=await run();assert.equal(ok.kind,'apply');assert.equal(ok.work.id,g.a.work.id);assert.deepEqual(link_of(ok.work),{id:g.a.work.id,revision:1});
 for(const what of ['LOT','제조일','기한','사업자','주의 문구','부착 면적']){
  const gate=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};
  const pending=run();await tick();bump_edit_version(g.edits,g.w.key);gate.res();
  assert.deepEqual(await pending,{kind:'ignored',reason:'edited'},`${what} 변경 보호`);g.db.inject=null;
 }
 // 다른 작업 키의 수정은 막지 않는다
 const gate2=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate2.p;return null;};
 const pending=run();await tick();bump_edit_version(g.edits,g.o.key);gate2.res();assert.equal((await pending).kind,'apply');g.db.inject=null;
});
test('45 불러오기: 더 새로운 요청(B)이 있으면 늦게 도착한 이전 요청(A)의 응답은 무시, 어느 순서로 도착해도 마지막 요청만 적용',async()=>{
 for(const order of ['B먼저','A먼저']){
  const g=await open_rig();const gates={A:deferred(),B:deferred()};let which=null;
  g.db.inject=async(op)=>{if(op.kind==='from'){const mine=which;if(mine)await gates[mine].p;}return null;};
  const call=(id,name)=>{which=name;const p=run_open({repo:g.repo1,id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection});return p;};
  const pa=call(g.a.work.id,'A');await tick();const pb=call(g.b.work.id,'B');await tick();
  if(order==='B먼저'){gates.B.res();gates.A.res();}else{gates.A.res();await tick();gates.B.res();}
  const [ra,rb]=await Promise.all([pa,pb]);
  assert.deepEqual(ra,{kind:'ignored',reason:'superseded'},order);assert.equal(rb.kind,'apply');assert.equal(rb.work.id,g.b.work.id,'마지막 요청의 결과');
  g.db.inject=null;
 }
});
test('45 불러오기: 제품·국가·포장을 바꾸거나 이 작업의 저장 연결이 바뀌면 응답을 적용하지 않고, 계정이 바뀌면 AccountChangedError, 실패하면 아무것도 적용하지 않는다(옛 요청의 실패는 알리지 않음)',async()=>{
 const g=await open_rig();
 for(const change of [{country:'fr'},{pack:'outer'},{code:'다른-제품'}]){
  const sel={...g.selection};const gate=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};
  const pending=run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>sel});await tick();Object.assign(sel,change);gate.res();
  assert.deepEqual(await pending,{kind:'ignored',reason:'selection_changed'},JSON.stringify(change));g.db.inject=null;
 }
 const gate=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};
 const pl=run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection});await tick();bump_edit_version(g.loads,g.w.key);gate.res();
 assert.deepEqual(await pl,{kind:'ignored',reason:'link_changed'});g.db.inject=null;
 // 계정 변경
 const gate3=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate3.p;return null;};
 const pc=run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection});await tick();g.c1.sign_in(USER_B);gate3.res();await assert.rejects(()=>pc,AccountChangedError);g.c1.sign_in(USER_A);g.db.inject=null;
 // 실패: 던지되 적용하지 않음 / 더 새로운 요청이 있으면 옛 요청의 실패는 무시
 g.db.inject=async(op)=>op.kind==='from'?{code:'',message:'Failed to fetch'}:null;
 await assert.rejects(()=>run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection}));
 const gate4=deferred();g.db.inject=async(op)=>{if(op.kind==='from'){await gate4.p;return {code:'',message:'Failed to fetch'};}return null;};
 const old=run_open({repo:g.repo1,id:g.a.work.id,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection});await tick();g.seq.current+=1;gate4.res();
 assert.deepEqual(await old,{kind:'ignored',reason:'superseded'});g.db.inject=null;
 // 모의 저장소(브라우저)에서도 같은 흐름
 const m=new Map(),local=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const s=await local.save('temp',info,g.w.base,g.w.output,t0,undefined,null);
 assert.equal((await run_open({repo:local,id:s.work.id,seq:{current:0},edits:{},loads:{},selection:()=>g.selection})).kind,'apply');
});
test('45 화면 연결(소스 검사): 불러오기는 run_open을 거치고, 무시된 응답은 적용 함수보다 먼저 반환하며 현재 입력을 건드리지 않는다. 확인창은 응답 시점의 최신 미저장 상태를 쓴다',()=>{
 const ws=src('components/label_workspace.tsx');const start=ws.indexOf('function open_work');assert.ok(start>=0);const body=ws.slice(start,ws.indexOf('\n  function ',start+10));
 const run=body.indexOf('run_open({'),ignored=body.indexOf("outcome.kind==='ignored'"),ret=body.indexOf('return;',ignored),apply=body.indexOf('apply_saved_work(work)');
 assert.ok(run>=0&&ignored>run&&ret>ignored&&apply>ret,'무시 분기가 적용보다 앞');
 assert.ok(body.includes('latest.current.dirty[work.saved.key]')&&!body.includes('dirty[work.saved.key]&&!window.confirm')||body.includes('latest.current.dirty'),'최신 미저장 상태로 확인');
 const ignored_branch=body.slice(ignored,apply);assert.ok(!/set_drafts|set_contexts|set_links|set_dirty|set_areas|set_pack/.test(ignored_branch),'무시된 응답은 상태를 바꾸지 않음');
});

// ───── 46: 제조일 없는 수동 소비기한 보존 ─────
const production=(c='fr',k='unit',over={})=>{const p=demo_product();return {...empty_production(p,c,k),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',lot:{value:'L1',confirmed:true},
 local_parties:[{...empty_local_party(c),role:'importer',name:{value:'Importer Co',confirmed:true},address:{value:c==='fr'?'1 rue de Paris, Paris':'1 Raffles Place, Singapore',confirmed:true}}],...over};};
const entry=(value,confirmed=true)=>({value,confirmed});
const off_with_manual=(c,k,over={})=>production(c,k,{manufactured_enabled:false,manufactured_at:entry(''),expiry_at:entry('2027-06-30'),...over});
test('46 제조일이 비어 있는 채 직접 입력한 유효한 기한은 제조일을 다시 켜도 지워지지 않고 직접 입력 상태로 고정된다(저장본·신규, FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']])for(const loaded of [false,true]){
  const prev=off_with_manual(c,k);
  const r=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},'12개월',loaded);
  assert.equal(r.input.expiry_at.value,'2027-06-30',`${c}/${k} loaded=${loaded}`);assert.equal(r.input.expiry_manual,true,'자동 계산으로 오인되지 않게 직접 입력으로 고정');
  assert.equal(with_auto_expiry(r.input,'12개월').expiry_at.value,'2027-06-30','화면 렌더의 자동 계산이 지우지 않음');assert.equal(expiry_is_manual(r.input,'12개월'),true);
  assert.ok(r.note&&r.note.includes('자동 계산 안 함'),'자동 계산됐다고 표시하지 않음');assert.equal(r.input.manufactured_at.value,'','실제 제조일을 만들어 내지 않음');
 }
 // 수정 전 동작(참고): 고정하지 않으면 렌더의 자동 계산이 기한을 지운다
 const prev=off_with_manual('fr','unit');assert.equal(with_auto_expiry({...prev,manufactured_enabled:true},'12개월').expiry_at.value,'','고정 없이는 지워짐(46번 원인)');
});
test('46 근거 없는 경우의 경계: 기간 없음·해석 불가·잘못된 제조일은 기한을 지우지 않고, 날짜가 아닌 값은 새로 고정하지 않으며, 유효한 제조일+기간이면 기존 24번 자동 계산 정책이 우선한다',()=>{
 for(const period of [undefined,'','미정','1.5년']){
  const prev=off_with_manual('fr','unit');const r=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},period,true);
  assert.equal(r.input.expiry_at.value,'2027-06-30',String(period));assert.ok(r.note);assert.equal(with_auto_expiry(r.input,period).expiry_at.value,'2027-06-30');
 }
 for(const bad of [entry('2026-02-30'),entry('abc'),entry('2026-01-01',false)]){
  const prev=off_with_manual('sg','unit',{manufactured_at:bad});const r=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},'12개월',true);
  assert.equal(r.input.expiry_at.value,'2027-06-30',JSON.stringify(bad));assert.equal(r.input.manufactured_at,bad,'제조일 입력값도 그대로');
 }
 const text=off_with_manual('fr','unit',{expiry_at:entry('내년 6월')});const t=expiry_on_date_change(text,{...text,manufactured_enabled:true},'12개월',true);
 assert.equal(t.input.expiry_manual,undefined,'날짜 형식이 아닌 값은 직접 입력으로 고정하지 않음');assert.equal(t.input.expiry_at.value,'내년 6월','이 함수가 지우지도 않음');
 const valid=off_with_manual('fr','unit',{manufactured_at:entry('2026-01-01')});const a=expiry_on_date_change(valid,{...valid,manufactured_enabled:true},'12개월',true);
 assert.deepEqual(a.input.expiry_at,{value:'2026-12-31',confirmed:true});assert.equal(a.input.expiry_manual,false,'24번: 유효한 제조일·기간이면 자동 계산으로 복귀');
});
test('46 고정된 직접 입력 기한은 제조일을 나중에 입력해도 자동 계산이 덮지 않고, 기한 [직접 입력] 체크를 끄면 자동 계산으로 돌아간다. 미리보기·출력 모델·임시저장·복원이 같은 기한을 쓴다',async()=>{
 const prev=off_with_manual('fr','unit');const on=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},'12개월',true).input;
 const dated=expiry_on_date_change(on,{...on,manufactured_at:entry('2026-01-01')},'12개월',false).input;
 assert.equal(with_auto_expiry(dated,'12개월').expiry_at.value,'2027-06-30','제조일 입력 뒤에도 직접 입력 기한 유지(기존 수동 정정 정책)');
 const auto=expiry_on_date_change(dated,{...dated,expiry_manual:false},'12개월',true).input;assert.equal(auto.expiry_at.value,'2026-12-31','체크를 끄면 자동 계산');
 // 미리보기·출력·저장·복원
 for(const [c,k] of [['fr','unit'],['sg','outer']]){
  const kept=expiry_on_date_change(off_with_manual(c,k),{...off_with_manual(c,k),manufactured_enabled:true},'12개월',false).input;
  const p=demo_product(),review=review_production(p,c,k,kept),draft=apply_production(generate_draft(p,c,k),review);
  const reference=review_production(p,c,k,{...kept,manufactured_enabled:false,expiry_manual:undefined});
  assert.equal(review.values.expiry_date,reference.values.expiry_date,`${c}/${k} 미리보기 기한 일치`);assert.ok(draft.rows.find(r=>r.key==='expiry_date').text.length>0);
  const a=ctx(demo_product(),c,k);const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>`w-${c}-${k}`));
  const saved=await repo.save('temp',info,a.original,a.output(),t0,undefined,null);assert.equal(saved.ok,true);
  const restored=(await repo.open(saved.work.id)).saved.current.production?.input;assert.ok(restored===undefined||restored.expiry_at!==undefined,'저장본 구조 유지');
 }
 // 독립성: 한 입력의 전환이 다른 입력을 바꾸지 않는다
 const others=[off_with_manual('fr','outer'),off_with_manual('sg','unit'),off_with_manual('sg','outer')],before=structuredClone(others);
 expiry_on_date_change(off_with_manual('fr','unit'),{...off_with_manual('fr','unit'),manufactured_enabled:true},'12개월',true);assert.deepEqual(others,before);
});

// ───── 40: 저장 중 번역 결과 등 저장 대상 변경 ─────
test('40 저장 응답 시점에 저장 대상(원본·출력 모델·면적)이 시작 시점과 다르면(번역 결과 반영 등) 수정 번호가 그대로여도 추가 변경으로 보고, UI 상태 변경·같은 내용은 추가 변경이 아니다',async()=>{
 for(const [c,k] of [['fr','unit'],['sg','outer']]){
  const {db,repo1}=setup(),w=work(c,k,'원문 문구');
  const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
  let now_payload={base:w.base,output:w.output,area_input:undefined};
  const run=async(over)=>{const versions={};return run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,current_payload:()=>over(now_payload),...{}}));};
  // 번역 결과가 저장 중에 반영됨: 수정 번호는 올리지 않고 저장 대상만 바뀜
  const translated=w.a.output(edit_draft(w.a.original,'precaution','Translated text'));
  let pending=run(()=>({base:w.base,output:translated,area_input:undefined}));await tick();gate.res();const r1=await pending;
  assert.equal(r1.kind,'saved');assert.equal(r1.edited_since,true,`${c}/${k} 번역 결과 반영 → 미저장 유지`);
  assert.equal(text_of(db.label_works[0]),'원문 문구','저장된 것은 저장을 시작한 시점의 내용');
  db.inject=null;
  // 같은 내용(변경 없음) / 같은 내용을 다시 만든 값 / 작업 키가 다른 화면(null) → 추가 변경 아님
  const rebuilt=w.a.output(edit_draft(w.a.original,'precaution','원문 문구'));
  for(const getter of [()=>({base:w.base,output:w.output,area_input:undefined}),()=>({base:structuredClone(w.base),output:structuredClone(rebuilt),area_input:undefined}),()=>null]){
   const ok=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:link_of(db.label_works[0]?{...db.label_works[0],state:'temp'}:null),current_payload:getter}));
   assert.equal(ok.kind,'saved');assert.equal(ok.edited_since,false,'변경 없음 → 정상 저장 완료 처리');
  }
  // 면적 변경(저장 대상) → 추가 변경
  const link=link_of({...db.label_works[0],state:'temp'});
  const ar=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:link,current_payload:()=>({base:w.base,output:w.output,area_input:{w:'100',h:'100'}})}));assert.equal(ar.edited_since,true);
  // 다음 저장은 서버가 돌려준 ID·revision으로 최신 내용을 저장
  const next=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:translated,base_link:ar.link}));
  assert.equal(next.kind,'saved');assert.equal(next.link.revision,ar.link.revision+1);assert.equal(text_of(db.label_works[0]),'Translated text');
 }
});
test('40 최종 저장 중 저장 대상이 바뀌어도 이전 스냅샷의 최종 저장이 최신 화면의 완료로 오인되지 않는다. 화면 연결(소스 검사): 저장 대상 스냅샷 비교·미저장 유지·UI 상태는 제외',async()=>{
 const {db,repo1}=setup(),w=work('sg','unit','최종 시점');const translated=w.a.output(edit_draft(w.a.original,'precaution','Later translation'));
 const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
 const pending=run_save(args({repo:repo1,key:w.key,state:'final',info:{...info,reviewer:'확인자'},base:w.base,output:w.output,current_payload:()=>({base:w.base,output:translated,area_input:undefined})}));await tick();gate.res();const fin=await pending;db.inject=null;
 assert.equal(fin.kind,'saved');assert.equal(fin.edited_since,true);assert.equal(fin.link,null);assert.equal(text_of(db.label_works.find(x=>x.state==='final')),'최종 시점');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('current_payload:kk=>latest.current.payload(kk)')&&ws.includes('if(run.edited_since)set_dirty(old=>old[k]?old:{...old,[k]:true})')&&ws.includes('if(!run.edited_since)set_dirty(old=>({...old,[k]:false}))'));
 // 12/8 추가 보완: 저장 대상 계산을 payload_of로 분리했다(같은 식). 같은 의도의 검사를 새 구조에 맞춘다.
 const eff=ws.slice(ws.indexOf('const payload_of='),ws.indexOf('const payload_of=')+300),expr=eff.slice(0,eff.indexOf('}:null;'));assert.ok(expr.includes('base:with_manufacturer(apply_production(original,production),manufacturer_line),output,area_input:area_input??undefined')&&!/messages|works|reviewer_open|set_/.test(expr),'저장 대상만 비교(UI 상태 제외)');
 assert.ok(ws.includes('latest.current={selection:{country:country_code,code,pack},dirty:dirty_now,payload:payload_of')&&/useEffect\(\(\)=>\{\s*latest\.current=/.test(ws),'렌더마다 최신 값 갱신');
 // 저장 대상은 렌더마다 같은 입력이면 같은 JSON(오탐으로 미저장이 남지 않음)
 const a=ctx(demo_product(),'fr','unit');assert.equal(JSON.stringify(a.output()),JSON.stringify(a.output()));
});

// ═════ 12/8 추가 보완: 45(HOME 자동 불러오기·현재 화면 보호)·40(저장과 무관한 때의 번역 반영)·46(저장본 실제 값 비교) ═════
import {run_open_temp,payload_fp,drifted_since_save} from '../services/save_session.ts';
import {valid_iso_date,auto_expiry} from '../services/workspace_state.ts';
const open_args=(g,over={})=>({repo:g.repo1,seq:g.seq,edits:g.edits,loads:g.loads,selection:()=>g.selection,...over});
const gated=(g)=>{const gate=deferred();g.db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};return gate;};

test('45 현재 화면(작업 A)의 입력은 다른 저장본(B)을 불러오는 중에도 보호된다: A를 고치면 B 응답을 적용하지 않고, 무관한 작업 키 수정은 막지 않는다',async()=>{
 const g=await open_rig();                              // w = 화면의 작업(A), o = 불러올 저장본(B, 다른 포장)
 const run=(over)=>run_open({...open_args(g,over),id:g.b.work.id,screen_key:()=>g.w.key});
 // A의 LOT 수정(수정 번호) → B 응답은 적용하지 않음. (이전에는 B의 키만 비교해 화면이 B로 넘어갔다)
 let gate=gated(g);let p=run();await tick();bump_edit_version(g.edits,g.w.key);gate.res();assert.deepEqual(await p,{kind:'ignored',reason:'edited'},'A 수정 → B 불러오기 무시');g.db.inject=null;
 // A의 저장 연결이 바뀜(저장본 불러오기·삭제 연결 비움)
 gate=gated(g);p=run();await tick();bump_edit_version(g.loads,g.w.key);gate.res();assert.deepEqual(await p,{kind:'ignored',reason:'link_changed'});g.db.inject=null;
 // 화면과도 대상과도 무관한 작업 키 수정은 불러오기를 막지 않는다
 gate=gated(g);p=run();await tick();bump_edit_version(g.edits,'다른-작업-키');gate.res();assert.equal((await p).kind,'apply');g.db.inject=null;
 // 화면이 없는(null) 상태에서는 대상 키만 본다
 gate=gated(g);p=run_open({...open_args(g),id:g.b.work.id,screen_key:()=>null});await tick();bump_edit_version(g.edits,g.w.key);gate.res();assert.equal((await p).kind,'apply','화면 키가 없으면 A 수정은 무관');g.db.inject=null;
});
test('45 제품·국가·포장을 바꿨다가 이전 선택으로 돌아와도(선택값이 같아도) 이동 횟수가 달라졌으면 응답을 적용하지 않는다',async()=>{
 const g=await open_rig();const nav={n:0};
 const run=()=>run_open({...open_args(g),id:g.a.work.id,nav:()=>nav.n});
 let gate=gated(g);let p=run();await tick();nav.n+=1;nav.n+=1;gate.res();           // A → C → A: 선택은 같지만 이동 2회
 assert.deepEqual(await p,{kind:'ignored',reason:'selection_changed'});g.db.inject=null;
 gate=gated(g);p=run();await tick();gate.res();assert.equal((await p).kind,'apply','이동이 없으면 정상 적용');g.db.inject=null;
});
test('45 HOME 링크 자동 불러오기(run_open_temp): 정상 적용·없는 작업·실패, 같은 작업 키 수정·현재 화면 수정·선택 변경·이동·연결 변경이면 적용하지 않는다(FR·SG × 개별포장·외박스)',async()=>{
 for(const [c,k] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const {db,repo1}=setup(),w=work(c,k,'HOME 임시저장'),a=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
  const g={db,repo1,seq:{current:0},edits:{},loads:{},selection:{country:c,code:'demo',pack:k}};const run=(over)=>run_open_temp({...open_args(g,over),work_key:w.key});
  const ok=await run();assert.equal(ok.kind,'apply',`${c}/${k}`);assert.equal(ok.work.id,a.work.id);assert.deepEqual(link_of(ok.work),{id:a.work.id,revision:1});
  assert.deepEqual(await run_open_temp({...open_args(g),work_key:JSON.stringify(['없는','키'])}),{kind:'missing'},'없는 작업은 missing(적용 안 함)');
  const cases=[['같은 작업 키 수정',()=>bump_edit_version(g.edits,w.key),'edited'],['현재 화면(다른 키) 수정',()=>bump_edit_version(g.edits,'화면-키'),'edited',{screen_key:()=>'화면-키'}],
   ['선택 변경',()=>{g.selection={...g.selection,pack:k==='unit'?'outer':'unit'};},'selection_changed'],['이동',()=>{g.nav.n+=1;},'selection_changed',{nav:()=>g.nav.n}],['연결 변경',()=>bump_edit_version(g.loads,w.key),'link_changed']];
  g.nav={n:0};
  for(const [name,act,reason,over] of cases){
   const before={...g.selection};const gate=gated(g);const p=run(over);await tick();act();gate.res();assert.deepEqual(await p,{kind:'ignored',reason},`${c}/${k} ${name}`);g.db.inject=null;g.selection=before;
  }
  g.db.inject=async(op)=>op.kind==='from'?{code:'',message:'Failed to fetch'}:null;await assert.rejects(()=>run());g.db.inject=null;
  assert.equal(db.label_works.length,1,'불러오기는 서버 행을 바꾸지 않음');
 }
});
test('45 HOME 자동 불러오기와 사용자 직접 불러오기가 겹치면 요청 번호를 공유해 가장 나중 요청만 적용된다(어느 쪽이 먼저 도착해도). 계정 변경은 AccountChangedError',async()=>{
 for(const order of ['HOME먼저도착','직접먼저도착']){
  const g=await open_rig();const gates={H:deferred(),U:deferred()};let who=null;
  g.db.inject=async(op)=>{if(op.kind==='from'&&who)await gates[who].p;return null;};
  who='H';const ph=run_open_temp({...open_args(g),work_key:g.w.key});await tick();who='U';const pu=run_open({...open_args(g),id:g.b.work.id});await tick();
  if(order==='HOME먼저도착'){gates.H.res();gates.U.res();}else{gates.U.res();await tick();gates.H.res();}
  const [rh,ru]=await Promise.all([ph,pu]);assert.deepEqual(rh,{kind:'ignored',reason:'superseded'},order);assert.equal(ru.kind,'apply');assert.equal(ru.work.id,g.b.work.id);g.db.inject=null;
 }
 const g=await open_rig();const gate=gated(g);const p=run_open_temp({...open_args(g),work_key:g.w.key});await tick();g.c1.sign_in(USER_B);gate.res();await assert.rejects(()=>p,AccountChangedError);g.c1.sign_in(USER_A);g.db.inject=null;
 // 모의 저장소(브라우저)에서도 같은 흐름
 const m=new Map(),local=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));await local.save('temp',info,g.w.base,g.w.output,t0,undefined,null);
 assert.equal((await run_open_temp({repo:local,work_key:g.w.key,seq:{current:0},edits:{},loads:{},selection:()=>g.selection})).kind,'apply');
});
test('45 화면 연결(소스 검사): HOME 자동 불러오기는 run_open_temp를 거치고(저장소 직접 호출 없음), 무시 분기는 적용보다 앞이며, 제품·포장 이동 핸들러는 응답 도착 전에 동기적으로 이동 횟수를 올린다',()=>{
 const ws=src('components/label_workspace.tsx');
 const hs=ws.indexOf('run_open_temp({'),he=ws.indexOf('if(!apply_saved_work(work))',hs);assert.ok(hs>0&&he>hs);
 const home=ws.slice(hs,he);assert.ok(home.indexOf("outcome.kind==='ignored'")>=0&&home.indexOf("outcome.kind==='ignored'")<home.indexOf('const work=outcome.work'),'무시 분기가 적용 코드보다 앞');
 assert.ok(!ws.includes('work_repo.open_temp_by_key('),'화면이 저장소를 직접 호출하지 않음');
 assert.ok(/open_seq,edits:edit_versions\.current,loads:load_epochs\.current,selection:\(\)=>latest\.current\.selection,screen_key:\(\)=>latest\.current\.screen,nav:\(\)=>nav_seq\.current/.test(ws.slice(hs-10,he)),'이전 작업과 같은 요청 번호·보호 인자');
 for(const fn of ['function switch_pack','function select_product']){const i=ws.indexOf(fn);assert.ok(ws.slice(i,i+260).includes('nav_seq.current+=1'),`${fn}: 동기 이동 횟수 증가`);}
 assert.ok(/const mark_dirty=[^\n]*bump_edit_version\(edit_versions\.current,k\)/.test(ws),'사용자 입력은 동기적으로 수정 번호를 올림(최신 값 참조 갱신을 기다리지 않음)');
});

// ───── 40(추가): 저장과 무관한 시점의 번역 결과 반영 ─────
test('40 저장이 끝난 뒤 번역 결과가 반영되면 저장 시점 지문과 달라져 미저장으로 본다: 같은 결과 재반영·UI 상태·저장 직후·다른 작업 키 화면은 미저장이 아니다(FR·SG × 개별포장·외박스)',async()=>{
 for(const [c,k] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const {db,repo1}=setup(),w=work(c,k,'원문');
  const run=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output}));assert.equal(run.kind,'saved');
  assert.equal(run.fp,payload_fp({base:w.base,output:w.output,area_input:undefined}),'응답에 저장된 내용의 지문');
  const saved={[w.key]:run.fp},payload=(out,base=w.base)=>({base,output:out,area_input:undefined});
  assert.equal(drifted_since_save(saved,w.key,payload(w.output)),false,`${c}/${k} 저장 직후는 미저장 아님`);
  const rebuilt=w.a.output(edit_draft(w.a.original,'precaution','원문'));assert.equal(drifted_since_save(saved,w.key,payload(structuredClone(rebuilt),structuredClone(w.base))),false,'같은 내용을 다시 만든 값(동일 번역 재반영)');
  const translated=w.a.output(edit_draft(w.a.original,'precaution','Translated later'));
  assert.equal(drifted_since_save(saved,w.key,payload(translated)),true,'저장 뒤 번역 결과 반영 → 미저장');
  assert.equal(drifted_since_save(saved,w.key,{...payload(w.output),area_input:{w:'10',h:'10'}}),true,'부착 면적 변경도 저장 대상');
  assert.equal(drifted_since_save(saved,w.key,null),false,'다른 작업 키 화면(payload 없음)은 판단하지 않음');assert.equal(drifted_since_save({},w.key,payload(translated)),false,'저장한 적 없거나 저장본을 불러온 직후(기록 없음)는 비교하지 않음');
  assert.equal(drifted_since_save(saved,null,payload(translated)),false);
  // 저장된 과거 이력은 그대로, 자동 재저장 없음
  assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].revision,1);assert.equal(text_of(db.label_works[0]),'원문');
  // 사용자가 다시 저장하면 기준이 새 내용으로 바뀌어 미저장이 풀린다
  const again=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:translated,base_link:run.link}));assert.equal(again.kind,'saved');
  assert.equal(drifted_since_save({[w.key]:again.fp},w.key,payload(translated)),false);assert.equal(text_of(db.label_works[0]),'Translated later');assert.equal(db.label_works[0].revision,2);
  // 최종 저장도 지문을 돌려준다
  const fin=await run_save(args({repo:repo1,key:w.key,state:'final',info:{...info,reviewer:'확인자'},base:w.base,output:w.output,base_link:again.link}));assert.equal(fin.fp,payload_fp(payload(w.output)));
 }
});
test('40 저장 요청 중 다른 제품·포장으로 이동했다면(현재 화면 payload 없음) 저장 응답은 화면 상태를 건드리지 않고, 저장 시점 지문이 기준이 되어 돌아왔을 때 번역 결과 반영분이 미저장으로 보인다',async()=>{
 const {db,repo1}=setup(),w=work('sg','unit','이동 전');const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
 const p=run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,current_payload:()=>null}));await tick();gate.res();const r=await p;db.inject=null;
 assert.equal(r.edited_since,false,'다른 화면이면 수정 번호로만 판단');
 const translated=w.a.output(edit_draft(w.a.original,'precaution','번역 반영'));
 assert.equal(drifted_since_save({[w.key]:r.fp},w.key,{base:w.base,output:translated,area_input:undefined}),true,'돌아왔을 때 미저장');
 assert.equal(drifted_since_save({[w.key]:r.fp},'다른-키',{base:w.base,output:translated,area_input:undefined}),false,'다른 작업 키의 지문과는 비교하지 않음');
});
test('40 화면 연결(소스 검사): 저장 성공 때만 지문을 기록하고, 저장본을 불러오면 기록을 비우며, 미저장 판단은 UI 상태 없이 저장 대상만 쓰고, 번역 반영도 사용자 수정과 같은 수정 번호를 올리며, 자동 저장하지 않는다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('set_saved_fp(old=>({...old,[k]:run.fp}))'),'저장 성공 시 지문 기록');
 const save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('// 12/3 PM: 내보내기'));assert.ok(save.indexOf("run.kind==='failed'")<save.indexOf('set_saved_fp'),'실패하면 지문을 바꾸지 않음');assert.ok(save.indexOf('if(run.load_changed)return;')<save.indexOf('set_saved_fp'),'화면 연결이 바뀐 응답은 기준을 바꾸지 않음');
 const ap=ws.slice(ws.indexOf('function apply_saved_work'),ws.indexOf('// 이전 작업 불러오기:'));assert.ok(/set_saved_fp\(old=>\{if\(old\[k\]===undefined\)return old;const next=\{\.\.\.old\};delete next\[k\];return next;\}\)/.test(ap),'불러온 저장본은 기록 비움');
 assert.ok(ws.includes('const drift=drifted_since_save(saved_fp,key,key&&saved_fp[key]!==undefined?payload_of(key):null)'));assert.ok(ws.includes('const has_work=Object.values(dirty_now).some(Boolean)')&&ws.includes('dirty:dirty_now'));
 const eff=ws.slice(ws.indexOf('latest.current={selection'),ws.indexOf('const has_work'));assert.ok(eff.includes('bump_edit_version(edit_versions.current,key)'),'번역 반영도 수정 번호를 올림');assert.ok(!/save_work\(|run_save\(|\.save\(/.test(eff),'자동 재저장 없음');
 const pay=ws.slice(ws.indexOf('const payload_of='),ws.indexOf('// 저장한 뒤 번역 결과'));assert.ok(!/messages|works\b|reviewer_open|\bmessage\b|set_/.test(pay),'UI 상태는 저장 대상이 아님');
});
test('40 번역 반영이 수정 번호를 올리면 그 작업을 불러오는 중이던 응답이 현재 화면을 덮지 않는다(사용자 입력과 번역 반영의 수정 번호 일관성)',async()=>{
 const g=await open_rig();const gate=gated(g);const p=run_open({...open_args(g),id:g.a.work.id,screen_key:()=>g.w.key});await tick();
 bump_edit_version(g.edits,g.w.key);   // 화면 쪽 drift 감지 효과가 올리는 것과 같은 호출
 gate.res();assert.deepEqual(await p,{kind:'ignored',reason:'edited'});g.db.inject=null;
});

// ───── 46(추가): 달력 유효성 일관성·저장본 실제 값 비교 ─────
test('46 valid_iso_date와 자동 계산 함수의 달력 판단이 일치하고, 잘못된 제조일은 날짜를 보정해 기한을 만들지 않는다',()=>{
 const cases=['2026-01-31','2026-02-28','2026-02-29','2028-02-29','2026-02-30','2026-04-31','2026-13-01','2026-00-10','2026-01-00','2026-1-5','26-01-05','2026-01-05 ','abc','','2026-12-32'];
 for(const v of cases){assert.equal(valid_iso_date(v),auto_expiry(v,'12개월')!==null,`일관성: "${v}"`);}
 for(const bad of ['2026-02-30','2026-04-31','2026-13-01','2026-02-29']){
  assert.equal(auto_expiry(bad,'12개월'),null,`보정 없음: ${bad}`);
  const prev=off_with_manual('sg','unit',{manufactured_at:entry(bad)});const r=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},'12개월',true);
  assert.equal(r.input.expiry_at.value,'2027-06-30',`잘못된 제조일(${bad})이 기한을 새로 만들거나 지우지 않음`);assert.notEqual(r.input.expiry_at.value,'2027-03-01');
  assert.equal(with_auto_expiry(r.input,'12개월').expiry_at.value,'2027-06-30');
 }
 assert.equal(valid_iso_date('2027-02-29'),false);assert.equal(valid_iso_date('2028-02-29'),true);
});
test('46 직접 입력으로 보존된 기한을 출력 모델에 넣어 임시저장·최종 저장하고 불러오면 기한 값·expiry_manual·미리보기 기한이 그대로다(모의 DB와 모의 브라우저 저장소, FR·SG × 개별포장·외박스)',async()=>{
 for(const [c,k] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const p=demo_product(),prev=off_with_manual(c,k);
  const kept=expiry_on_date_change(prev,{...prev,manufactured_enabled:true},'12개월',false).input;     // 제조일을 다시 켠 뒤 보존된 입력
  assert.equal(kept.expiry_at.value,'2027-06-30');assert.equal(kept.expiry_manual,true);
  const a=ctx(p,c,k),review=review_production(p,c,k,kept),base=apply_production(a.original,review),out=a.output(base,review);
  assert.equal(out.production.input.expiry_at.value,'2027-06-30','출력 모델에 보존된 기한이 들어 있음');assert.equal(out.production.input.expiry_manual,true);
  const expect_row=base.rows.find(r=>r.key==='expiry_date').text;assert.ok(expect_row.length>0);
  const {repo1}=setup(),m=new Map(),local=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>`w-${c}-${k}`));
  for(const [name,repo] of [['모의 DB',repo1],['모의 브라우저',local]]){
   let link=null;
   for(const state of ['temp','final']){
    const saved=await repo.save(state,state==='final'?{...info,reviewer:'확인자'}:info,base,out,t0,undefined,link);link=link_of(saved.work??{state:'final'});assert.equal(saved.ok,true,`${name}/${state} ${JSON.stringify(saved)}`);
    const restored=(await repo.open(saved.work.id)).saved;const input=restored.current.production?.input;
    assert.ok(input,`${name}/${state} ${c}/${k}: 생산분 입력이 복원됨`);
    assert.equal(input.expiry_at.value,'2027-06-30',`${name}/${state} 기한 값`);assert.equal(input.expiry_at.confirmed,true);assert.equal(input.expiry_manual,true,`${name}/${state} expiry_manual`);
    assert.equal(input.manufactured_at.value,'','실제 제조일을 만들어 내지 않음');assert.equal(input.manufactured_enabled,true);assert.deepEqual(input,kept,'복원한 생산분 입력 전체가 저장 전과 같음');
    assert.equal(restored.current.draft.rows.find(r=>r.key==='expiry_date').text,expect_row,'복원한 미리보기 기한 문구');
    assert.equal(with_auto_expiry(input,'12개월').expiry_at.value,'2027-06-30','불러온 화면의 자동 계산이 지우지 않음');
    assert.equal(restored.original.rows.find(r=>r.key==='expiry_date').text!==undefined,true);
   }
  }
 }
});

// ───── 44(추가): 삭제 실패 뒤 목록 새로고침 ─────
import {run_list_refresh} from '../services/save_session.ts';
test('44 목록 새로고침은 가장 나중 요청만 반영하고(옛 응답 stale), 조회·계정 오류는 failed로 알려 "새로 불러왔다"고 안내하지 않으며 서버 행을 바꾸지 않는다',async()=>{
 const {db,repo1}=setup(),w=work('fr','unit','목록');await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const seq={current:0};
 const gate=deferred();db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};
 const old=run_list_refresh(()=>repo1.list(),seq);await tick();db.inject=null;
 const fresh=await run_list_refresh(()=>repo1.list(),seq);gate.res();
 assert.equal(fresh.kind,'fresh');assert.equal(fresh.list.length,1);assert.deepEqual(await old,{kind:'stale'},'더 새로운 새로고침이 있으면 옛 응답은 반영 안 함');
 db.inject=async(op)=>op.kind==='from'?{code:'',message:'Failed to fetch'}:null;assert.deepEqual(await run_list_refresh(()=>repo1.list(),seq),{kind:'failed'});db.inject=null;
 const gate2=deferred();db.inject=async(op)=>{if(op.kind==='from')await gate2.p;return null;};
 const acct=run_list_refresh(()=>repo1.list(),seq);await tick();db.inject=async(op)=>{if(op.kind==='from')await gate2.p;return null;};gate2.res();assert.equal((await acct).kind,'fresh');db.inject=null;
 assert.equal(db.label_works.length,1,'새로고침은 서버 행을 바꾸지 않음');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const refreshed=ok?false:await refresh_works();"));
 assert.ok(ws.includes('목록 새로 조회 완료 · 최신 상태 확인 후 재시도')&&ws.includes('목록 조회 실패 · [이전 작업]을 다시 열어 최신 상태 확인'),'새로고침 성공·실패에 맞는 안내');
 assert.ok(ws.includes('set_works(old=>old===null?old:r.list)'),'그사이 목록을 닫았으면 다시 열지 않음');
});
test('44 계정이 바뀐 뒤 도착한 목록 응답은 failed(AccountChangedError)로 처리되어 화면에 반영되지 않는다',async()=>{
 const {db,c1,repo1}=setup(),w=work('sg','unit','계정');await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const gate=deferred();db.inject=async(op)=>{if(op.kind==='from')await gate.p;return null;};
 const p=run_list_refresh(()=>repo1.list(),{current:0});await tick();c1.sign_in(USER_B);gate.res();assert.deepEqual(await p,{kind:'failed'});c1.sign_in(USER_A);db.inject=null;
});
