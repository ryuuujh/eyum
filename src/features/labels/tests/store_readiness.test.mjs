// 12/8 발견 사항 34: 로그인 환경에서 DB 객체 준비 상태에 따른 단계별 기능 활성화(개인 작업 저장 / 기업 공용 사업자 목록을 따로).
// 모의 Supabase(JS로 옮긴 규칙)와 주입한 오류 응답만 사용한다. ★ 실제 PostgREST 오류 문장·실제 DB 객체 적용 상태·실제 UI 렌더링을 검증한 것이 아니다(오류 코드·문장은 PostgREST 문서 형태를 따른 모의값).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classify_store_error,store_gate,store_view,store_notice,probe_stores,work_store_objects,party_store_objects} from '../services/store_readiness.ts';
import {supabase_work_repository,classify_work_error} from '../services/supabase_work_repository.ts';
import {supabase_party_repository} from '../services/supabase_party_repository.ts';
import {local_work_repository,failure_messages} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {party_save_message} from '../services/local_party_store.ts';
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
const P=(name,address,country)=>({role:'importer',name:{value:name,confirmed:true},address:{value:address,confirmed:true},country});
const fr_party=P('Maison Seoul SAS','12 rue de Rivoli, 75004 Paris','FR');
const rig=()=>{const db=create_fake_db();db.add_member('org-x',USER);const client=db.client(USER);return {db,client,works:supabase_work_repository(client,USER),parties:supabase_party_repository(client,USER)};};

test('34 오류 분류: 표·함수 미적용은 오류 코드와 "기대한 객체 이름"이 함께 보일 때만, 인증·권한·조직 소속·연결 오류와 구분한다',()=>{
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
 assert.equal(classify_store_error({code:'42501',message:'organization membership required'},party_store_objects),'membership');
 assert.equal(classify_store_error(new TypeError('Failed to fetch'),W),'network');assert.equal(classify_store_error({code:'',message:'network timeout'},W),'network');
 assert.equal(classify_store_error({code:'XX000',message:'internal'},W),'error');assert.equal(classify_store_error(null,W),'error');
 // 사업자 쪽 객체(조직 표 포함)는 사업자 객체 이름으로만 미적용 판정
 assert.equal(classify_store_error({code:'42P01',message:'relation "public.organization_members" does not exist'},party_store_objects),'not_deployed');
 assert.equal(classify_store_error({code:'42P01',message:'relation "public.organization_members" does not exist'},W),'error','작업 저장 쪽에서는 조직 표 오류로 판단하지 않음');
});
test('34 허용 범위(store_gate)·화면 상태(store_view): 표 없음·권한 거절 = 목록·저장 제한, 저장 함수 없음·조직 소속 필요 = 저장만 제한, 확인 중·미확인·연결 실패·기타는 막지 않는다. 미확인은 "준비 완료"로 표시하지 않는다',()=>{
 assert.deepEqual(store_gate('not_deployed'),{list:false,save:false});assert.deepEqual(store_gate('permission'),{list:false,save:false});
 assert.deepEqual(store_gate('rpc_missing'),{list:true,save:false});assert.deepEqual(store_gate('membership'),{list:true,save:false});
 for(const k of ['checking','unverified','network','error','auth'])assert.deepEqual(store_gate(k),{list:true,save:true},k);
 const none=store_view('works','not_deployed',null);assert.equal(none.list,false);assert.equal(none.save,false);assert.ok(none.notice.includes('저장 DB 미적용'));   // 12/10: 정상 동작 설명을 뺀 원인·조치 문구로 변경
 assert.ok(store_notice.works.rpc_missing.includes('저장 함수 미적용')&&store_notice.works.rpc_missing.includes('이전 작업 조회'));
 const unverified=store_view('works','unverified',null);assert.equal(unverified.kind,'unverified');assert.equal(unverified.notice,'','표만 읽혔다는 이유로 준비 완료·사용 가능 안내를 만들지 않음');
 assert.equal(store_view('works',undefined,null).kind,'checking');
 assert.equal(store_view('works','unverified','rpc_missing').kind,'rpc_missing','실제 시도의 오류가 확인 결과보다 우선');
 // 독립 판단: 작업 저장은 열려 있고 공용 사업자만 제한
 const w=store_view('works','unverified',null),p=store_view('parties','not_deployed',null);
 assert.equal(w.save,true);assert.equal(p.list,false);assert.equal(p.save,false);assert.ok(p.notice.includes('직접 입력 가능'));
 const m=store_view('parties','unverified','membership');assert.equal(m.list,true);assert.equal(m.save,false);assert.ok(m.notice.includes('조직 소속')&&m.notice.includes('직접 입력'));
});
test('34 준비 상태 확인(probe): 읽기 전용 조회만 하고 저장·삭제 함수를 부르지 않으며, 작업 저장과 공용 사업자 목록을 따로 판단한다(표를 읽어도 최신 저장 함수는 확인되지 않아 unverified)',async()=>{
 const {db,works,parties}=rig();const ops=[];
 db.inject=async(op)=>{ops.push(op);return null;};
 const r=await probe_stores({works,parties},()=>true);
 assert.deepEqual(r,{works:'unverified',parties:'unverified'});assert.notEqual(r.works,'ready');
 assert.equal(db.calls.length,0,'RPC(저장·삭제·사업자 저장 함수) 호출 없음');assert.ok(ops.every(o=>o.kind==='from'&&o.op==='select'),'읽기 조회만');assert.deepEqual(ops.map(o=>o.table).sort(),['label_local_parties','label_works']);
 assert.equal(db.label_works.length+db.label_local_parties.length,0,'임시 데이터 생성·삭제 없음');
 // 작업 표만 없음 → 작업 저장 준비 중, 사업자 목록은 따로
 db.inject=async(op)=>op.kind==='from'&&op.table==='label_works'?T_MISSING('label_works'):null;
 assert.deepEqual(await probe_stores({works,parties},()=>true),{works:'not_deployed',parties:'unverified'});
 // 사업자 객체(조직·공용 사업자 표)만 없음 → 개인 작업 저장은 영향 없음
 db.inject=async(op)=>op.kind==='from'&&op.table==='label_local_parties'?{code:'42P01',message:'relation "public.label_local_parties" does not exist'}:null;
 assert.deepEqual(await probe_stores({works,parties},()=>true),{works:'unverified',parties:'not_deployed'});
 // 인증·권한·연결 오류는 미적용으로 보지 않는다
 for(const [err,kind] of [[{status:401,message:'Unauthorized'},'auth'],[{code:'42501',message:'permission denied for table label_works'},'permission'],[new TypeError('Failed to fetch'),'network'],[T_MISSING('unknown_table'),'error']]){
  db.inject=async(op)=>op.kind==='from'&&op.table==='label_works'?err:null;
  assert.equal((await probe_stores({works,parties},()=>true)).works,kind);
 }
});
test('34 계정 변경: 확인 중 계정이 바뀌거나 더 이상 현재 범위가 아니면 늦은 준비 상태 응답은 버린다(null), 저장소 probe가 없으면(모의 저장소) 조회 없이 unverified',async()=>{
 const {db,client,works,parties}=rig();
 db.inject=async(op)=>{if(op.kind==='from'&&op.table==='label_works')client.sign_in('user-b');return null;};
 assert.equal(await probe_stores({works,parties},()=>true),null,'계정 전환 → 이전 계정의 결과를 버림');
 client.sign_in(USER);db.inject=null;
 let current=true;const gate={};const slow={probe:()=>new Promise(res=>{gate.res=()=>res('not_deployed');})};
 const pending=probe_stores({works:slow,parties:null},()=>current);current=false;gate.res();
 assert.equal(await pending,null,'범위가 바뀐 뒤 도착한 응답은 반영하지 않음');
 const mock=local_work_repository(create_work_store({getItem:()=>null,setItem(){}}));
 assert.equal(mock.probe,undefined,'모의 저장소에는 준비 상태 확인이 없음');assert.deepEqual(await probe_stores({works:mock,parties:null},()=>true),{works:'unverified',parties:'unverified'});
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
test('34 공용 사업자 목록 오류는 개인 라벨 저장을 막거나 취소하지 않는다: 라벨은 저장되고 사업자 저장 실패만 종류별로 안내한다(미적용·조직 소속 필요·권한·로그인·연결)',async()=>{
 const {db,client,works,parties}=rig(),w=work('fr','unit');
 const non_member=supabase_party_repository(db.client('user-nobody'),'user-nobody');
 for(const [name,repo,inject,kind,expect] of [
  ['공용 사업자 객체 미적용',parties,async(op)=>op.name==='label_party_use'?F_MISSING('label_party_use'):null,'rpc_missing','미적용'],
  ['조직 표 미적용',parties,async(op)=>op.name==='label_party_use'?{code:'42P01',message:'relation "public.organization_members" does not exist'}:null,'not_deployed','미적용'],
  ['조직 소속 필요',non_member,null,'membership','조직 소속'],
  ['권한 거절',parties,async(op)=>op.name==='label_party_use'?{code:'42501',message:'permission denied for table label_local_parties'}:null,'permission','권한'],
  ['로그인 필요',parties,async(op)=>op.name==='label_party_use'?{status:401,message:'JWT expired'}:null,'auth','로그인'],
  ['연결 실패',parties,async(op)=>op.name==='label_party_use'?new TypeError('Failed to fetch'):null,'network','연결'],
 ]){
  db.inject=inject;
  const saved=await run_save(args({repo:works,key:w.key,state:'final',info:{...info,reviewer:'확인자'},base:w.base,output:w.output}));
  assert.equal(saved.kind,'saved',`${name}: 라벨 저장은 성공`);
  const r=await repo.save_used('fr',[fr_party]);
  assert.equal(r.ok,false,name);assert.equal(r.failed,1);assert.equal(r.failure_kind,kind,name);
  const text=party_save_message(r,'db');assert.ok(text.includes(expect)&&text.includes('직접 입력'),`${name}: ${text}`);
 }
 assert.equal(db.label_works.filter(x=>x.state==='final').length,6,'공용 사업자 오류와 무관하게 라벨 저장 6건 유지');
 // 소속 없음은 읽기 전용 조회로는 오류가 아니라 빈 목록이다 → 처음 저장할 때의 오류로만 확인된다(한계)
 db.inject=null;assert.deepEqual(await non_member.list('fr'),[]);assert.equal(await non_member.probe(),'unverified');void client;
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
test('34 연결(소스 검사): 훅은 db 계정 범위마다 한 번만 읽기 전용 확인을 하고(폴링·반복 없음) mock은 그대로이며, 확인 코드에는 저장 함수 호출·localStorage 대체가 없다. 화면은 작업 저장·공용 사업자를 따로 막는다',()=>{
 const hook=src('components/use_label_account.ts');
 assert.ok(hook.includes('probe_stores(')&&hook.includes('}, [base]);'),'계정 범위(base)가 바뀔 때만 확인');assert.ok(hook.includes('if (base.mode !== "db") return;')&&hook.includes('mode: "mock"'));
 assert.ok(!/setInterval|setTimeout|requestAnimationFrame/.test(hook+src('services/store_readiness.ts')),'폴링 없음');
 const wr=src('services/supabase_work_repository.ts'),pr=src('services/supabase_party_repository.ts');
 for(const [text,name] of [[wr,'작업'],[pr,'사업자']]){const start=text.indexOf('async probe()');assert.ok(start>=0,name);const body=text.slice(start,text.indexOf('async list',start));assert.ok(body.includes(".select('id').limit(1)")&&!body.includes('.rpc(')&&!/localStorage/.test(body),name+' probe는 읽기 전용 1건 조회');}
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("account.mode === 'db' ? store_view('works', account.stores.works, runtime_works) : null")&&ws.includes("account.mode === 'db' ? store_view('parties', account.stores.parties, runtime_parties) : null"),'db 환경에서만 판단, mock은 영향 없음');
 assert.ok(ws.includes('const work_repo = account.works && (works_view?.list ?? true)')&&ws.includes('const party_repo = account.parties && (parties_view?.list ?? true)'),'작업 저장과 공용 사업자를 따로 막음');
 assert.ok(ws.includes('store_notices')&&ws.includes("set_runtime_works('rpc_missing')"));
 assert.ok(!/localStorage/.test(ws.replace(/\/\/.*$/gm,'')),'DB 오류를 브라우저 저장으로 바꾸지 않음');
 // 사업자 저장 실패 처리는 라벨 저장 성공 뒤에, 라벨 저장을 되돌리지 않는 별도 비동기로 한다
 const save_start=ws.indexOf('async function save_work'),save=ws.slice(save_start,ws.indexOf('\n  function ',save_start));
 assert.ok(save.indexOf('run_save(')>=0&&save.indexOf('party_repo.save_used(')>save.indexOf("set_messages(old=>({...old,[k]:text}))"),'사업자 저장은 라벨 저장 성공 뒤');
});
