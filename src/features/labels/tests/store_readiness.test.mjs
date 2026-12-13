// 12/8 발견 사항 34: 로그인 환경에서 DB 객체 준비 상태에 따른 단계별 기능 활성화(개인 작업 저장).
// 2026-12-10(최유진): 기업 공용 사업자 목록을 없애(담당자 결정) 그 검증을 뺐다.
// 모의 Supabase(JS로 옮긴 규칙)와 주입한 오류 응답만 사용한다. ★ 실제 PostgREST 오류 문장·실제 DB 객체 적용 상태·실제 UI 렌더링을 검증한 것이 아니다(오류 코드·문장은 PostgREST 문서 형태를 따른 모의값).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classify_store_error,store_gate,store_view,store_notice,probe_stores,work_store_objects} from '../services/store_readiness.ts';
import {supabase_work_repository,classify_work_error} from '../services/supabase_work_repository.ts';
import {local_work_repository,failure_messages} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {run_save} from '../services/save_session.ts';
import {create_home_bridge,HomeWorkError} from '../home_work_items.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const USER='user-a',t0=new Date('2026-12-08T01:00:00Z');
const T_MISSING=(name)=>({code:'PGRST205',message:`Could not find the table 'public.${name}' in the schema cache`});
const F_MISSING=(name)=>({code:'PGRST202',message:`Could not find the function public.${name}(p_base_revision, p_label_key) in the schema cache`,hint:'Perhaps you meant to call another function'});
const work=(c='fr',k='unit')=>{const a=ctx(demo_product(),c,k);return {a,key:a.original.key,base:a.original,output:a.output()};};
const args=(over)=>({in_flight:new Set(),versions:{},loads:{},now:t0,area_input:undefined,base_link:null,...over});
const rig=()=>{const db=create_fake_db();const client=db.client(USER);return {db,client,works:supabase_work_repository(client,USER)};};

test('34 오류 분류: 표·함수 미적용은 오류 코드와 "기대한 객체 이름"이 함께 보일 때만, 인증·권한·연결 오류와 구분한다',()=>{
 const W=work_store_objects;
 assert.equal(classify_store_error(T_MISSING('label_works'),W),'not_deployed');
 assert.equal(classify_store_error({code:'42P01',message:'relation "public.label_works" does not exist'},W),'not_deployed');
 assert.equal(classify_store_error(T_MISSING('some_other_table'),W),'error','다른 표 이름이면 단정하지 않음');
 assert.equal(classify_store_error({code:'PGRST205',message:'Could not find the table'},W),'error','이름이 없으면 단정하지 않음');
 assert.equal(classify_store_error(F_MISSING('label_work_save'),W),'rpc_missing','서명 불일치·스키마 캐시일 수도 있어 저장 함수 연결 확인 필요');
 assert.equal(classify_store_error({code:'42883',message:'function public.label_work_save(uuid, text) does not exist'},W),'rpc_missing');
 assert.equal(classify_store_error(F_MISSING('another_function'),W),'error');
 assert.equal(classify_store_error({code:'42501',message:'login required'},W),'auth','로그인 필요');
 assert.equal(classify_store_error({code:'PGRST301',message:'JWT expired'},W),'auth');assert.equal(classify_store_error({status:401,message:'Unauthorized'},W),'auth');
 assert.equal(classify_store_error({code:'42501',message:'permission denied for table label_works'},W),'permission','권한 거절은 준비 중이 아님');
 assert.equal(classify_store_error(new TypeError('Failed to fetch'),W),'network');assert.equal(classify_store_error({code:'',message:'network timeout'},W),'network');
 assert.equal(classify_store_error({code:'XX000',message:'internal'},W),'error');assert.equal(classify_store_error(null,W),'error');
 assert.equal(classify_store_error({code:'42P01',message:'relation "public.organization_members" does not exist'},W),'error','다른 표 오류로 판단하지 않음');
});
test('34 허용 범위(store_gate)·화면 상태(store_view): 표 없음·권한 거절 = 목록·저장 제한, 저장 함수 없음 = 저장만 제한, 확인 중·미확인·연결 실패·기타는 막지 않는다. 미확인은 "준비 완료"로 표시하지 않는다',()=>{
 assert.deepEqual(store_gate('not_deployed'),{list:false,save:false});assert.deepEqual(store_gate('permission'),{list:false,save:false});
 assert.deepEqual(store_gate('rpc_missing'),{list:true,save:false});
 for(const k of ['checking','unverified','network','error','auth'])assert.deepEqual(store_gate(k),{list:true,save:true},k);
 const none=store_view('works','not_deployed',null);assert.equal(none.list,false);assert.equal(none.save,false);assert.ok(none.notice.includes('저장 DB 미적용'));   // 12/10: 정상 동작 설명을 뺀 원인·조치 문구로 변경
 assert.ok(store_notice.works.rpc_missing.includes('저장 함수 미적용')&&store_notice.works.rpc_missing.includes('이전 작업 조회'));
 const unverified=store_view('works','unverified',null);assert.equal(unverified.kind,'unverified');assert.equal(unverified.notice,'','표만 읽혔다는 이유로 준비 완료·사용 가능 안내를 만들지 않음');
 assert.equal(store_view('works',undefined,null).kind,'checking');
 assert.equal(store_view('works','unverified','rpc_missing').kind,'rpc_missing','실제 시도의 오류가 확인 결과보다 우선');
 assert.deepEqual(Object.keys(store_notice),['works'],'공용 사업자 목록 안내 없음(2026-12-10 삭제)');
});
test('34 준비 상태 확인(probe): 읽기 전용 조회만 하고 저장·삭제 함수를 부르지 않는다(표를 읽어도 최신 저장 함수는 확인되지 않아 unverified)',async()=>{
 const {db,works}=rig();const ops=[];
 db.inject=async(op)=>{ops.push(op);return null;};
 const r=await probe_stores({works},()=>true);
 assert.deepEqual(r,{works:'unverified'});assert.notEqual(r.works,'ready');
 assert.equal(db.calls.length,0,'RPC(저장·삭제 함수) 호출 없음');assert.ok(ops.every(o=>o.kind==='from'&&o.op==='select'),'읽기 조회만');assert.deepEqual(ops.map(o=>o.table),['label_works']);
 assert.equal(db.label_works.length,0,'임시 데이터 생성·삭제 없음');
 db.inject=async(op)=>op.kind==='from'&&op.table==='label_works'?T_MISSING('label_works'):null;
 assert.deepEqual(await probe_stores({works},()=>true),{works:'not_deployed'});
 // 인증·권한·연결 오류는 미적용으로 보지 않는다
 for(const [err,kind] of [[{status:401,message:'Unauthorized'},'auth'],[{code:'42501',message:'permission denied for table label_works'},'permission'],[new TypeError('Failed to fetch'),'network'],[T_MISSING('unknown_table'),'error']]){
  db.inject=async(op)=>op.kind==='from'&&op.table==='label_works'?err:null;
  assert.equal((await probe_stores({works},()=>true)).works,kind);
 }
});
test('34 계정 변경: 확인 중 계정이 바뀌거나 더 이상 현재 범위가 아니면 늦은 준비 상태 응답은 버린다(null), 저장소 probe가 없으면(모의 저장소) 조회 없이 unverified',async()=>{
 const {db,client,works}=rig();
 db.inject=async(op)=>{if(op.kind==='from'&&op.table==='label_works')client.sign_in('user-b');return null;};
 assert.equal(await probe_stores({works},()=>true),null,'계정 전환 → 이전 계정의 결과를 버림');
 client.sign_in(USER);db.inject=null;
 let current=true;const gate={};const slow={probe:()=>new Promise(res=>{gate.res=()=>res('not_deployed');})};
 const pending=probe_stores({works:slow},()=>current);current=false;gate.res();
 assert.equal(await pending,null,'범위가 바뀐 뒤 도착한 응답은 반영하지 않음');
 const mock=local_work_repository(create_work_store({getItem:()=>null,setItem(){}}));
 assert.equal(mock.probe,undefined,'모의 저장소에는 준비 상태 확인이 없음');assert.deepEqual(await probe_stores({works:mock},()=>true),{works:'unverified'});
});
test('34 저장 실패 구분(개인 작업): 저장 함수 미적용·서명 불일치는 not_deployed(저장 기능 준비 중), 권한·로그인·연결은 각각 따로, 입력·저장 상태는 그대로이며 localStorage로 바꾸지 않는다',async()=>{
 const {db,works}=rig(),w=work();
 const traps={get(){throw new Error('localStorage 사용 금지');}};globalThis.localStorage=new Proxy({},traps);
 try{
  const cases=[[F_MISSING('label_work_save'),'not_deployed'],[{code:'42P01',message:'relation "public.label_works" does not exist'},'not_deployed'],[F_MISSING('another_function'),'storage'],
   [{code:'42501',message:'permission denied for table label_works'},'permission'],[{code:'42501',message:'login required'},'not_signed_in'],[{code:'42501',message:'new row violates row-level security policy for table "label_works"'},'permission'],
   [new TypeError('Failed to fetch'),'network'],[{code:'40001',message:'revision conflict'},'conflict'],[{code:'22023',message:'invalid base'},'invalid']];
  for(const [err,reason] of cases){
   db.inject=async(op)=>op.name==='label_work_save'?err:null;
   const before=structuredClone({base:w.base,output:w.output}),in_flight=new Set();
   const run=await run_save(args({repo:works,key:w.key,state:'temp',info,base:w.base,output:w.output,in_flight}));
   assert.deepEqual(run,{kind:'failed',reason},JSON.stringify(err).slice(0,60));assert.deepEqual({base:w.base,output:w.output},before,'입력 보존');assert.equal(in_flight.size,0);
   assert.ok(failure_messages[reason].length>10);
  }
  assert.ok(failure_messages.not_deployed.includes('저장 기능 준비 중')&&failure_messages.not_deployed.includes('PDF 사용 가능'));
  assert.equal(db.label_works.length,0,'실패한 저장은 아무것도 남기지 않음');
  assert.equal(classify_work_error({code:'PGRST202',message:'Could not find the function public.label_work_save(p_base_revision)'}),'not_deployed');
 }finally{delete globalThis.localStorage;}
});
test('34 HOME 연동: 작업 표 미적용은 빈 목록·모두 완료가 아니라 not_ready 오류(조회 실패와 구분), 일반 조회 실패는 query_failed, 비로그인은 정상 빈 배열 — 목록 캐시·계정 분리는 그대로',async()=>{
 const make=(err)=>{const client={auth:{getSession:async()=>({data:{session:{user:{id:'u'}}}}),onAuthStateChange(){}}};
  return create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>{throw new Error('localStorage 대체 금지');},get_client:async()=>client,list_in_progress:async()=>{throw err;}});};
 await assert.rejects(()=>make(T_MISSING('label_works')).refresh(),e=>e instanceof HomeWorkError&&e.code==='not_ready'&&!/u\b/.test(e.message));
 await assert.rejects(()=>make({code:'XX000',message:'internal'}).refresh(),e=>e instanceof HomeWorkError&&e.code==='query_failed');
 await assert.rejects(()=>make(new TypeError('Failed to fetch')).refresh(),e=>e.code==='query_failed','연결 실패를 미적용으로 확정하지 않음');
 const out=create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>[],get_client:async()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}}}),list_in_progress:async()=>[]});
 assert.deepEqual(await out.refresh(),[]);
 assert.equal(make(T_MISSING('label_works')).list().length,0);
});
test('34 연결(소스 검사): 훅은 db 계정 범위마다 한 번만 읽기 전용 확인을 하고(폴링·반복 없음) mock은 그대로이며, 확인 코드에는 저장 함수 호출·localStorage 대체가 없다. 화면은 작업 저장만 판단한다(공용 사업자 목록 없음)',()=>{
 const hook=src('components/use_label_account.ts');
 assert.ok(hook.includes('probe_stores(')&&hook.includes('}, [base]);'),'계정 범위(base)가 바뀔 때만 확인');assert.ok(hook.includes('if (base.mode !== "db") return;')&&hook.includes('mode: "mock"'));
 assert.ok(!/setInterval|setTimeout|requestAnimationFrame/.test(hook+src('services/store_readiness.ts')),'폴링 없음');
 const wr=src('services/supabase_work_repository.ts');
 for(const [text,name] of [[wr,'작업']]){const start=text.indexOf('async probe()');assert.ok(start>=0,name);const body=text.slice(start,text.indexOf('async list',start));assert.ok(body.includes(".select('id').limit(1)")&&!body.includes('.rpc(')&&!/localStorage/.test(body),name+' probe는 읽기 전용 1건 조회');}
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("account.mode === 'db' ? store_view('works', account.stores.works, runtime_works) : null"),'db 환경에서만 판단, mock은 영향 없음');
 assert.ok(ws.includes('const work_repo = account.works && (works_view?.list ?? true)'));
 assert.ok(!/party_repo|parties_view|save_used|local_party_store/.test(ws)&&!/parties|local_party_store|supabase_party_repository/.test(hook),'공용 사업자 목록 연결 없음(2026-12-10 삭제)');
 assert.ok(ws.includes('store_notices')&&ws.includes("set_runtime_works('rpc_missing')"));
 assert.ok(!/localStorage/.test(ws.replace(/\/\/.*$/gm,'')),'DB 오류를 브라우저 저장으로 바꾸지 않음');
});
