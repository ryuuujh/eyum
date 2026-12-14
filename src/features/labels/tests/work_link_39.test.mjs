// 12/8 발견 사항 39: 임시저장 고유 ID + revision 동시 검증과 연계 경쟁 상태(늦은 삭제·늦은 저장 응답·저장↔삭제 직렬화).
// 모의 Supabase(JS로 옮긴 규칙)만 사용한다. ★ 실제 PL/pgSQL 실행·실제 PostgreSQL 잠금·다중 브라우저·React 화면 비동기 렌더링 검증이 아니다(SQL은 label_works_sql_flow.test.mjs의 구조 검사).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {local_work_repository,AccountChangedError} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {edit_draft} from '../services/label_generator.ts';
import {run_save,run_delete,links_after_delete,link_of,bump_edit_version} from '../services/save_session.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const USER_A='user-a',USER_B='user-b';
const t0=new Date('2026-12-08T01:00:00Z');
const deferred=()=>{let res,rej;const p=new Promise((a,b)=>{res=a;rej=b;});return {p,res,rej};};
const tick=()=>new Promise(r=>setImmediate(r));
const setup=()=>{const db=create_fake_db();const c1=db.client(USER_A),c2=db.client(USER_A),cb=db.client(USER_B);
 return {db,c1,c2,cb,repo1:supabase_work_repository(c1,USER_A),repo2:supabase_work_repository(c2,USER_A),repo_b:supabase_work_repository(cb,USER_B)};};
const work=(c='fr',k='unit',text)=>{const a=ctx(demo_product(),c,k);return {a,key:a.original.key,base:a.original,output:a.output(text?edit_draft(a.original,'precaution',text):a.original)};};
const args=(over)=>({in_flight:new Set(),versions:{},loads:{},now:t0,area_input:undefined,base_link:null,...over});
const text_of=row=>row.saved.current.draft.rows.find(r=>r.key==='precaution').text;
const lk=r=>({id:r.id,revision:r.revision});
const rpc_args=(w,over)=>({p_owner_id:USER_A,p_state:'temp',p_label_key:w.key,p_product_code:info.product_code,p_product_name:info.product_name,p_country_code:w.a.original.country.toUpperCase(),p_pack:w.a.original.pack,p_reviewer:null,p_saved:{key:w.key,schema_version:1,current:{legal_approval:false,print_ready:false}},p_base_work_id:null,p_base_revision:null,...over});

test('39-1·2·3 덮어쓰기는 임시저장 ID와 revision이 모두 같을 때만: 같은 ID·같은 revision 성공, 같은 ID·다른 revision 차단, 다른 ID·같은 revision 차단',async()=>{
 const {db,repo1}=setup(),w=work(),other=work('sg','outer');
 const first=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);assert.equal(first.work.revision,1);
 const other_temp=await repo1.save('temp',info,other.base,other.output,t0,undefined,null);assert.equal(other_temp.work.revision,1);
 // 같은 revision(1)이지만 다른 임시저장의 ID
 assert.deepEqual(await repo1.save('temp',info,w.base,w.output,t0,undefined,{id:other_temp.work.id,revision:1}),{ok:false,reason:'conflict'},'다른 ID·같은 revision');
 // 같은 ID, 다른 revision
 assert.deepEqual(await repo1.save('temp',info,w.base,w.output,t0,undefined,{id:first.work.id,revision:9}),{ok:false,reason:'conflict'},'같은 ID·다른 revision');
 assert.equal(db.label_works.find(r=>r.id===first.work.id).revision,1,'차단된 저장은 아무것도 바꾸지 않음');
 const ok=await repo1.save('temp',info,w.base,w.output,t0,undefined,lk(first.work));assert.equal(ok.ok,true);assert.equal(ok.work.revision,2);assert.equal(ok.work.id,first.work.id,'같은 행을 갱신');
});
for(const [country,pack] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']])test(`39-4·5·9·10 유정현 재현(${country}/${pack}): 두 창이 A001/rev1을 열고, 한 창이 최종 저장한 뒤 새 초안(A002/rev1)을 만들면 오래된 창의 저장·최종 저장은 충돌로 차단되고 새 초안은 그대로, 자동 재시도 없음`,async()=>{
 const {db,repo1,repo2}=setup(),old=work(country,pack,'옛 초안 A001'),fresh=work(country,pack,'새 초안 A002'),stale=work(country,pack,'두 번째 창의 오래된 내용');
 const a001=await repo1.save('temp',info,old.base,old.output,t0,undefined,null);
 const window2=await repo2.open(a001.work.id);const stale_link=lk(window2);assert.equal(stale_link.revision,1);
 const fin=await repo1.save('final',{...info,reviewer:'확인자'},old.base,old.output,t0,undefined,lk(a001.work));assert.equal(fin.ok,true);
 assert.equal(db.label_works.some(r=>r.state==='temp'),false,'최종 저장이 옛 임시저장을 정리');
 const a002=await repo1.save('temp',info,fresh.base,fresh.output,t0,undefined,null);
 assert.equal(a002.work.revision,1);assert.notEqual(a002.work.id,a001.work.id,'새 초안은 새 ID(revision은 둘 다 1)');
 // 두 번째 창의 옛 초안 저장 → 차단
 const before=structuredClone({base:stale.base,output:stale.output}),calls_before=db.calls.filter(c=>c.name==='label_work_save').length;
 const in_flight=new Set(),versions={};
 const blocked=await run_save(args({repo:repo2,key:stale.key,state:'temp',info,base:stale.base,output:stale.output,base_link:stale_link,in_flight,versions}));
 assert.deepEqual(blocked,{kind:'failed',reason:'conflict'});
 assert.equal(db.calls.filter(c=>c.name==='label_work_save').length-calls_before,1,'충돌 뒤 자동 재시도 없음(요청 1회)');
 const temp=db.label_works.filter(r=>r.state==='temp');assert.equal(temp.length,1);assert.equal(temp[0].id,a002.work.id);assert.equal(temp[0].revision,1);assert.equal(text_of(temp[0]),'새 초안 A002','새 초안이 덮이지 않음');
 assert.deepEqual({base:stale.base,output:stale.output},before,'사용자(두 번째 창)의 미저장 입력은 그대로');assert.equal(in_flight.size,0);
 // 오래된 초안으로 최종 저장해도 새 임시저장을 지우지 않는다
 const finals_before=db.label_works.filter(r=>r.state==='final').length;
 const blocked_final=await run_save(args({repo:repo2,key:stale.key,state:'final',info:{...info,reviewer:'확인자'},base:stale.base,output:stale.output,base_link:stale_link}));
 assert.deepEqual(blocked_final,{kind:'failed',reason:'conflict'});assert.equal(db.label_works.filter(r=>r.state==='temp').length,1,'새 임시저장이 삭제되지 않음');assert.equal(db.label_works.filter(r=>r.state==='final').length,finals_before,'최종 저장 행이 추가되지 않음');
 // 충돌 후 기존 절차: 최신 저장본을 불러와(ID·revision) 저장하면 성공
 const latest=await repo2.open_temp_by_key(stale.key);assert.equal(latest.id,a002.work.id);
 const again=await run_save(args({repo:repo2,key:stale.key,state:'temp',info,base:stale.base,output:stale.output,base_link:link_of(latest)}));
 assert.equal(again.kind,'saved');assert.equal(again.link.revision,2);assert.equal(again.link.id,a002.work.id);
});
test('39-6 임시저장 삭제 뒤 새 초안을 만들면 이전 ID로는 저장할 수 없다',async()=>{
 const {db,repo1}=setup(),w=work(),n=work('fr','unit','새 초안');
 const a001=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const target=(await repo1.list())[0];assert.equal((await run_delete(repo1,target.id,target)).ok,true);
 const a002=await repo1.save('temp',info,n.base,n.output,t0,undefined,null);assert.equal(a002.ok,true);
 assert.deepEqual(await repo1.save('temp',info,w.base,w.output,t0,undefined,lk(a001.work)),{ok:false,reason:'conflict'});
 assert.equal(text_of(db.label_works[0]),'새 초안');
});
test('39-7·8 잘못된 요청(ID만·revision만)은 잘못된 요청(22023), 없는 ID·최종 저장 이력 ID·다른 작업 키·다른 계정의 ID는 같은 충돌(40001)이며 다른 사용자 작업의 존재가 드러나지 않는다',async()=>{
 const {db,c1,repo1,repo_b}=setup(),w=work(),other=work('sg','unit'),mine=work('fr','outer');
 const t=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const fin=await repo1.save('final',{...info,reviewer:'확인자'},mine.base,mine.output,t0,undefined,null);assert.equal(fin.ok,true,'연결된 임시저장이 없는 신규 최종 저장은 기존처럼 지원');
 const other_temp=await repo1.save('temp',info,other.base,other.output,t0,undefined,null);
 const theirs=await repo_b.save('temp',info,w.base,w.output,t0,undefined,null);assert.equal(theirs.ok,true);
 const call=(over)=>c1.rpc('label_work_save',rpc_args(w,over));
 assert.equal((await call({p_base_work_id:t.work.id})).error.code,'22023','ID만');
 assert.equal((await call({p_base_revision:1})).error.code,'22023','revision만');
 const missing=await call({p_base_work_id:'00000000-0000-4000-8000-0000000000ff',p_base_revision:1}),
  final_id=await call({p_base_work_id:fin.work.id,p_base_revision:1}),other_key=await call({p_base_work_id:other_temp.work.id,p_base_revision:1}),foreign=await call({p_base_work_id:theirs.work.id,p_base_revision:1});
 for(const [name,r] of [['없는 ID',missing],['최종 저장 이력 ID',final_id],['다른 작업 키 ID',other_key],['다른 계정 ID',foreign]])assert.equal(r.error.code,'40001',name);
 assert.deepEqual(foreign.error,missing.error,'다른 계정 ID와 없는 ID의 오류가 같다(존재 여부·세부 정보 비노출)');
 assert.equal(db.label_works.find(r=>r.id===t.work.id).revision,1,'거절된 요청은 아무것도 바꾸지 않음');assert.equal(db.label_works.find(r=>r.id===theirs.work.id).owner_id,USER_B);
 assert.equal((await call({p_base_work_id:t.work.id,p_base_revision:1})).error,null,'정상 ID·revision은 통과');
});
test('39-11 정상 정책 유지: 신규 저장(base 없음), 연결된 임시저장의 최종 저장(정리+이력), 임시저장 없는 신규 최종 저장, 소유자 불일치 거절',async()=>{
 const {db,c1,repo1}=setup(),w=work('sg','unit','내용');
 const t=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);assert.equal(t.work.revision,1);
 const f=await repo1.save('final',{...info,reviewer:'확인자'},w.base,w.output,t0,undefined,lk(t.work));assert.equal(f.ok,true);
 assert.equal(db.label_works.filter(r=>r.state==='temp').length,0);assert.equal(db.label_works.filter(r=>r.state==='final').length,1);
 const f2=await repo1.save('final',{...info,reviewer:'확인자2'},w.base,w.output,t0,undefined,null);assert.equal(f2.ok,true,'임시저장 없는 신규 최종 저장');assert.equal(db.label_works.filter(r=>r.state==='final').length,2,'최종 저장 이력 보존');
 assert.equal((await c1.rpc('label_work_save',rpc_args(w,{p_owner_id:USER_B}))).error.code,'42501','소유자 불일치');
});
test('39-12 늦은 삭제 응답: 같은 작업 키의 새 임시저장(다른 ID)이 연결돼 있으면 삭제 응답이 그 연결을 비우지 않는다. 같은 ID일 때만 비운다',async()=>{
 const {repo1}=setup(),w=work(),n=work('fr','unit','새 초안');
 const a001=await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const target=(await repo1.list())[0];
 // A001 삭제 응답 도착 전에 같은 키의 새 초안 A002를 불러와 연결(불러오기 번호도 바뀜)
 const gate=deferred();let calls=0;
 const slow={...repo1,remove:async(id,guard)=>{calls+=1;await gate.p;return repo1.remove(id,guard);}};
 const pending=run_delete(slow,target.id,target,new Set());await tick();
 const a002_link={id:'a002-id',revision:1};const links={[w.key]:a002_link};
 gate.res();const result=await pending;assert.equal(result.ok,true);assert.equal(calls,1);
 assert.equal(links_after_delete(links,result.reset),links,'ID가 다르면 새 초안 연결을 그대로 둔다');
 assert.deepEqual(links_after_delete({[w.key]:lk(a001.work)},result.reset),{[w.key]:null},'지운 바로 그 임시저장이면 비운다');
 void n;
});
test('39-13 저장하는 동안 같은 작업 키에 다른 저장본을 불러오면(불러오기 번호 변경) 늦은 저장 응답은 load_changed=true로 화면 상태를 바꾸지 않는다(서버에는 저장됨)',async()=>{
 const {db,repo1}=setup(),w=work('sg','outer','저장 중'),loads={},versions={};
 const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
 const pending=run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,loads,versions}));await tick();
 bump_edit_version(loads,w.key);gate.res();const run=await pending;db.inject=null;
 assert.equal(run.kind,'saved');assert.equal(run.load_changed,true);assert.equal(db.label_works.length,1,'서버에는 저장됨');
 const none=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,loads,versions,base_link:run.link}));assert.equal(none.load_changed,false,'불러오기가 없으면 정상 반영');
});
test('39-14 같은 임시저장의 저장과 삭제는 서로를 기다리지 않고 시작하지 않는다(busy). 다른 작업 키와 최종 저장 이력 삭제는 막지 않는다',async()=>{
 const {db,repo1}=setup(),w=work('fr','unit','A'),o=work('sg','unit','B');
 await repo1.save('temp',info,w.base,w.output,t0,undefined,null);
 const target=(await repo1.list()).find(s=>s.key===w.key);const in_flight=new Set();
 // 삭제 진행 중 → 같은 키 저장은 busy, 다른 키 저장은 진행
 const gate=deferred();db.inject=async(op)=>{if(op.kind==='from'&&op.op==='delete')await gate.p;return null;};
 const deleting=run_delete(repo1,target.id,target,in_flight);await tick();
 assert.deepEqual(await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,in_flight})),{kind:'busy'});
 assert.equal((await run_save(args({repo:repo1,key:o.key,state:'temp',info,base:o.base,output:o.output,in_flight}))).kind,'saved','다른 작업은 막지 않음');
 gate.res();assert.equal((await deleting).ok,true);db.inject=null;assert.equal(in_flight.size,0);
 // 저장 진행 중 → 같은 키의 임시저장 삭제는 busy
 const gate2=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate2.p;return null;};
 const saving=run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,in_flight}));await tick();
 const tw=(await repo1.list()).find(s=>s.key===o.key);   // 다른 키의 임시저장 삭제는 가능
 assert.equal((await run_delete(repo1,tw.id,tw,in_flight)).ok,true);
 const fake_target={id:'x',key:w.key,state:'temp'};assert.deepEqual(await run_delete(repo1,fake_target.id,fake_target,in_flight),{ok:false,busy:true,reset:null});
 const fake_final={id:'y',key:w.key,state:'final'};assert.equal((await run_delete(repo1,fake_final.id,fake_final,in_flight)).busy,false,'최종 저장 이력 삭제는 잠그지 않음');
 gate2.res();assert.equal((await saving).kind,'saved');db.inject=null;
});
test('39-15·16 저장 중 추가 수정 뒤 다음 저장은 서버가 돌려준 ID·revision을 그대로 보낸다(요청 인자 확인), 응답이 다른 계정이면 반영하지 않는다',async()=>{
 const {db,c1,repo1}=setup(),w=work(),versions={};
 const s1=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions}));
 bump_edit_version(versions,w.key);
 const s2=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,base_link:s1.link}));
 const sent=db.calls.filter(c=>c.name==='label_work_save').map(c=>[c.args.p_base_work_id,c.args.p_base_revision]);
 assert.deepEqual(sent,[[null,null],[s1.link.id,1]],'첫 저장은 null·null, 다음은 서버가 준 ID·revision');assert.equal(s2.link.revision,2);assert.equal(s2.link.id,s1.link.id);
 db.inject=async(op)=>{if(op.name==='label_work_save')c1.sign_in(USER_B);return null;};
 await assert.rejects(()=>run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:s2.link})),AccountChangedError);db.inject=null;
 assert.equal(db.label_works.length,1,'다른 계정으로 기록되지 않음');
});
test('39-17 계정·국가·포장 격리: 다른 계정의 임시저장 연결로는 저장할 수 없고, 한 작업 키의 연결이 다른 작업(국가·포장)의 저장에 쓰이지 않는다',async()=>{
 const {repo1,repo_b}=setup(),fr=work('fr','unit','FR'),sg=work('sg','unit','SG');
 const mine=await repo1.save('temp',info,fr.base,fr.output,t0,undefined,null);
 assert.deepEqual(await repo_b.save('temp',info,fr.base,fr.output,t0,undefined,lk(mine.work)),{ok:false,reason:'conflict'},'다른 계정은 내 임시저장 연결을 쓸 수 없음');
 assert.deepEqual(await repo1.save('temp',info,sg.base,sg.output,t0,undefined,lk(mine.work)),{ok:false,reason:'conflict'},'다른 작업 키의 연결은 쓸 수 없음');
 assert.equal((await repo_b.save('temp',info,fr.base,fr.output,t0,undefined,null)).ok,true,'다른 계정은 자기 작업을 새로 저장');
});
test('39-18 모의 저장소(localStorage, DB 연결 없음)와 기존 저장본 호환: 연결 인자를 무시하고 기존처럼 저장·열기, DB 순번이 없는 저장본은 연결 null',async()=>{
 const m=new Map(),backend={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};let n=0;
 const repo=local_work_repository(create_work_store(backend,()=>`w${++n}`)),w=work('fr','unit','모의');
 const s=await repo.save('temp',info,w.base,w.output,t0,undefined,{id:'아무거나',revision:99});assert.equal(s.ok,true,'모의 저장소는 DB 연결 인자에 영향받지 않음');assert.equal(link_of(s.work),null);
 const opened=await repo.open(s.work.id);assert.equal(link_of(opened),null);assert.equal(opened.saved.schema_version,1,'기존 schema_version=1 저장본을 변환하지 않음');
 assert.equal((await repo.save('final',{...info,reviewer:'확인자'},w.base,w.output,t0,undefined,null)).ok,true);
});
test('화면 연결(소스 검사, indexOf=-1로 통과하지 않도록 위치를 먼저 확인): 연결(ID·revision)을 보내고, 불러오기·삭제가 불러오기 번호를 올리며, 늦은 저장 응답은 연결을 바꾸기 전에 반환한다',()=>{
 const ws=src('components/label_workspace.tsx');
 const save_start=ws.indexOf('async function save_work');assert.ok(save_start>=0);const save=ws.slice(save_start,ws.indexOf('\n  function ',save_start));
 assert.ok(save.includes('base_link:links[k]??null')&&save.includes('loads:load_epochs.current'));
 const guard=save.indexOf('if(run.load_changed)return;'),set_link=save.indexOf('set_links(old=>({...old,[k]:run.link}))'),dirty=save.indexOf('set_dirty(');
 assert.ok(guard>=0&&set_link>guard&&dirty>guard,'늦은 응답 가드가 연결·미저장·메시지 변경보다 앞');
 const apply_start=ws.indexOf('function apply_saved_work');assert.ok(apply_start>=0);const apply=ws.slice(apply_start,ws.indexOf('\n  function ',apply_start));
 assert.ok(apply.includes('bump_edit_version(load_epochs.current,k)')&&apply.includes("work.state==='temp'?link_of(work):old[k]??null"),'임시저장만 ID·revision 연결(최종 저장 이력 ID는 연결하지 않음)');
 const del_start=ws.indexOf('function delete_work');assert.ok(del_start>=0);const del=ws.slice(del_start,ws.indexOf('\n  // 직접 고친 문구',del_start));
 assert.ok(del.includes('if(busy)')&&del.includes('bump_edit_version(load_epochs.current,reset.key)')&&del.includes('links_after_delete(old,reset)'));
 assert.ok(!ws.includes('revisions[')&&!ws.includes('set_revisions'),'revision 단독 상태가 남아 있지 않음');
 const repo=src('services/supabase_work_repository.ts');assert.ok(repo.includes('p_base_work_id: base?.id ?? null')&&repo.includes('p_base_revision: base?.revision ?? null'));
});
