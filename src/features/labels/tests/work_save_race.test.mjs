// 12/8 발견 사항 29~31: 저장 경쟁 상태(고유 제약 충돌 분류)·삭제 후 revision 초기화·저장 중 추가 수정 처리.
// 모의 Supabase(tests/helpers/fake_supabase.mjs)와 제어 가능한 지연 응답만 사용한다. ★ 실제 PostgreSQL 동시 실행·실제 다중 브라우저·React 화면 비동기 렌더링 검증이 아니다.
// 저장소(supabase_work_repository·local_work_repository)와 화면이 쓰는 상태 처리 함수(save_session.ts)를 실제로 연결해 시험하고, 화면 연결은 소스 검사로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supabase_work_repository,classify_work_error} from '../services/supabase_work_repository.ts';
import {local_work_repository,AccountChangedError,failure_messages} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {make_saved_draft} from '../services/draft_storage.ts';
import {edit_draft} from '../services/label_generator.ts';
import {run_save,run_delete,links_after_delete,bump_edit_version,edit_version_of} from '../services/save_session.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const USER_A='user-a',USER_B='user-b';
const t0=new Date('2026-12-08T01:00:00Z');
const deferred=()=>{let res,rej;const p=new Promise((a,b)=>{res=a;rej=b;});return {p,res,rej};};
const tick=()=>new Promise(r=>setImmediate(r));
const setup=()=>{const db=create_fake_db();const c1=db.client(USER_A),c2=db.client(USER_A);return {db,c1,c2,repo1:supabase_work_repository(c1,USER_A),repo2:supabase_work_repository(c2,USER_A)};};
const args=(over)=>({in_flight:new Set(),versions:{},loads:{},now:t0,area_input:undefined,base_link:null,...over});
const link=r=>r&&{id:r.id,revision:r.revision};   // 열어 본 저장본(SavedWork)·요약의 임시저장 ID+revision
const work=(c='fr',k='unit',text)=>{const a=ctx(demo_product(),c,k);return {a,key:a.original.key,base:a.original,output:a.output(text?edit_draft(a.original,'precaution',text):a.original)};};

// ───── 29 ─────
test('29 오류 분류: 임시저장 고유 제약(label_works_one_temp) 23505만 충돌, 다른 23505·제약 이름을 알 수 없는 23505는 일반 저장 오류, 기존 40001 충돌은 그대로',()=>{
 assert.equal(classify_work_error({code:'23505',message:'duplicate key value violates unique constraint "label_works_one_temp"'}),'conflict');
 assert.equal(classify_work_error({code:'23505',message:'duplicate key',details:'Key (owner_id, label_key)... violates unique constraint "label_works_one_temp"'}),'conflict','details에만 이름이 있어도');
 assert.equal(classify_work_error({code:'23505',message:'duplicate key value violates unique constraint "label_works_pkey"'}),'storage','다른 고유 제약');
 assert.equal(classify_work_error({code:'23505',message:'duplicate key value violates unique constraint'}),'storage','이름을 알 수 없으면 보수적으로 일반 오류');
 assert.equal(classify_work_error({code:'23505'}),'storage');
 assert.equal(classify_work_error({code:'40001',message:'revision conflict'}),'conflict');
 for(const [code,reason] of [['42501','not_signed_in'],['23514','invalid'],['22023','invalid'],['XX000','storage']])assert.equal(classify_work_error({code,message:'x'}),reason,code);
 assert.ok(failure_messages.conflict.includes('이전 작업'),'기존 충돌 안내(이전 작업에서 최신 저장본을 불러오는 절차)');
});
test('29 두 PC가 같은 작업을 동시에 처음 저장: 늦은 쪽은 충돌로 실패하고 먼저 저장된 내용을 덮지 않으며, 자동 재시도·입력 변경이 없다. 이후 최신본을 불러와 다시 저장하면 성공',async()=>{
 for(const [country,pack] of [['fr','unit'],['sg','outer']]){
  const {db,repo1,repo2}=setup();const w1=work(country,pack,'PC1 문구'),w2=work(country,pack,'PC2 문구');
  const snapshot=structuredClone({base:w1.base,output:w1.output});
  db.before_insert=(me,label_key)=>{db.before_insert=null;   // PC1이 "임시저장 없음"을 확인한 뒤 INSERT 하기 전에 PC2가 먼저 저장
   db.label_works.push({id:'pc2-row',owner_id:me,label_key,product_code:info.product_code,product_name:info.product_name,country_code:country.toUpperCase(),pack,state:'temp',reviewer:null,saved:make_saved_draft(w2.base,w2.output,t0),revision:1,saved_at:t0.toISOString()});};
  const in_flight=new Set(),versions={};
  const run=await run_save(args({repo:repo1,in_flight,versions,key:w1.key,state:'temp',info,base:w1.base,output:w1.output}));
  assert.deepEqual(run,{kind:'failed',reason:'conflict'},`${country}/${pack}`);
  assert.equal(db.calls.filter(c=>c.name==='label_work_save').length,1,'자동 재시도 없음(저장 요청 1회)');
  assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].id,'pc2-row');assert.equal(db.label_works[0].revision,1);
  assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'PC2 문구','먼저 저장된 내용 그대로');
  assert.deepEqual({base:w1.base,output:w1.output},snapshot,'사용자 입력(저장하려던 내용)은 바뀌지 않음');assert.equal(in_flight.size,0,'진행 중 표시 해제');assert.equal(edit_version_of(versions,w1.key),0);
  // 기존 충돌 절차: 이전 작업에서 최신 저장본을 불러오면(revision 1) 다음 저장은 성공하고 revision 2
  const latest=await repo1.open_temp_by_key(w1.key);assert.equal(latest.revision,1);
  const again=await run_save(args({repo:repo1,key:w1.key,state:'temp',info,base:w1.base,output:w1.output,base_link:link(latest)}));
  assert.equal(again.kind,'saved');assert.equal(again.link.revision,2);assert.equal(db.label_works.length,1);void repo2;
 }
});
test('29 관련 없는 23505는 충돌이 아니라 저장 오류로 알리고, 입력은 그대로(권한·고유 제약 완화 없음)',async()=>{
 const {db,repo1}=setup(),w=work();
 db.inject=async(op)=>op.name==='label_work_save'?{code:'23505',message:'duplicate key value violates unique constraint "label_works_pkey"'}:null;
 assert.deepEqual(await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output})),{kind:'failed',reason:'storage'});
});

// ───── 30 ─────
test('30 임시저장 삭제 성공 뒤 그 작업 키의 임시저장 연결(ID·revision)을 비우고, 다시 저장하면 새 임시저장으로 성공한다(비우지 않으면 충돌)',async()=>{
 for(const [country,pack] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const {db,repo1}=setup(),w=work(country,pack,'삭제 전');
  let links={};
  const first=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:links[w.key]??null}));
  links={...links,[w.key]:first.link};assert.equal(links[w.key].revision,1);
  const target=(await repo1.list()).find(s=>s.key===w.key&&s.state==='temp');
  // (참고) 연결을 안 비우면 삭제 뒤 저장이 충돌 — 수정 전 동작
  const gone=await run_delete(repo1,target.id,target);assert.deepEqual(gone,{ok:true,busy:false,reset:target});assert.equal(db.label_works.length,0);
  assert.deepEqual(await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:links[w.key]})),{kind:'failed',reason:'conflict'},'연결을 안 비우면: 삭제된 임시저장의 ID·revision으로 저장하면 충돌');
  links=links_after_delete(links,gone.reset);assert.equal(links[w.key],null);
  const again=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,base_link:links[w.key]??null}));
  assert.equal(again.kind,'saved',`${country}/${pack}`);assert.equal(again.link.revision,1,'신규 임시저장으로 처리');assert.equal(db.label_works.length,1);
  assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'삭제 전','화면 내용(원본·수정본)은 그대로 저장');
 }
});
test('30 삭제 실패·다른 작업 삭제·최종 저장 이력 삭제는 현재 작업의 revision을 바꾸지 않는다',async()=>{
 const {db,repo1,c1}=setup(),w=work('fr','unit','내용'),other=work('fr','outer','다른 포장');
 const s1=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output}));
 const s2=await run_save(args({repo:repo1,key:other.key,state:'temp',info,base:other.base,output:other.output}));
 const fin=await run_save(args({repo:repo1,key:other.key,state:'final',info:{...info,reviewer:'확인자'},base:other.base,output:other.output,base_link:s2.link}));
 const links={[w.key]:s1.link,[other.key]:null};
 const list=await repo1.list(),temp_w=list.find(s=>s.key===w.key),final_other=list.find(s=>s.key===other.key&&s.state==='final');
 assert.ok(fin.kind==='saved'&&temp_w&&final_other);
 // 최종 저장 이력 삭제: 임시저장 연결 영향 없음(같은 객체 유지)
 const d_final=await run_delete(repo1,final_other.id,final_other);assert.deepEqual(d_final,{ok:true,busy:false,reset:null});assert.equal(links_after_delete(links,d_final.reset),links);
 // 삭제 실패(다른 계정 행·존재하지 않는 행): ok=false → revision 유지, 저장된 기록도 그대로
 const d_none=await run_delete(repo1,'없는-id',temp_w);assert.deepEqual(d_none,{ok:false,busy:false,reset:null});assert.equal(links[w.key].revision,1);assert.equal(db.label_works.filter(r=>r.key!==undefined||true).some(r=>r.id===temp_w.id),true);
 // 오류로 삭제 실패(네트워크): 예외 전달, revision 유지
 db.inject=async(op)=>op.kind==='from'&&op.op==='delete'?{code:'',message:'Failed to fetch'}:null;
 await assert.rejects(()=>run_delete(repo1,temp_w.id,temp_w));assert.equal(links[w.key].revision,1);assert.ok(db.label_works.some(r=>r.id===temp_w.id));db.inject=null;
 // 다른 작업(외박스) 임시저장 삭제: 그 키만 비우고 현재 작업(개별포장)의 revision은 그대로
 const s3=await run_save(args({repo:repo1,key:other.key,state:'temp',info,base:other.base,output:other.output}));
 const temp_other=(await repo1.list()).find(s=>s.key===other.key&&s.state==='temp');
 const d_other=await run_delete(repo1,temp_other.id,temp_other);const next=links_after_delete({[w.key]:s1.link,[other.key]:s3.link},d_other.reset);
 assert.deepEqual(next,{[w.key]:s1.link,[other.key]:null});void c1;
});
test('30 계정이 바뀐 뒤 도착하는 삭제 응답은 무시된다(AccountChangedError, revision 변경 없음). 응답이 늦어도 작업 키별로만 반영',async()=>{
 const {db,repo1,c1}=setup(),w=work();
 const s1=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output}));
 const target=(await repo1.list())[0];const links={[w.key]:s1.link};
 const gate=deferred();db.inject=async(op)=>{if(op.kind==='from'&&op.op==='delete')await gate.p;return null;};
 const pending=run_delete(repo1,target.id,target);await tick();c1.sign_in(USER_B);gate.res();
 await assert.rejects(()=>pending,AccountChangedError);assert.equal(links[w.key].revision,1,'이전 계정의 늦은 삭제 응답이 현재 상태를 바꾸지 않음');
 // 다른 작업으로 전환한 뒤 도착해도 응답은 자기 작업 키(지운 기록의 key)와 ID가 같은 연결에만 쓰인다
 const A={id:'a-id',key:work('fr','unit').key,state:'temp'},B={id:'b-id',key:work('sg','unit').key,state:'temp'};
 assert.deepEqual(links_after_delete({[A.key]:{id:'a-id',revision:1},[B.key]:{id:'b-id',revision:2}},A),{[A.key]:null,[B.key]:{id:'b-id',revision:2}});
 assert.equal(links_after_delete({[B.key]:{id:'b-id',revision:2}},A)[A.key],undefined,'연결이 없던 키는 새로 만들지 않음');
});

// ───── 31 ─────
test('31 저장 중 추가 수정: 수정이 없으면 완료, 수정이 있으면 edited_since=true(미저장 유지)이며 저장된 것은 시작 시점 내용이고 다음 저장은 올바른 revision으로 최신 수정을 저장',async()=>{
 for(const [country,pack] of [['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']]){
  const {db,repo1}=setup(),w=work(country,pack,'시작 시점 문구'),versions={},in_flight=new Set();
  // 수정 없음
  const clean=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight}));
  assert.equal(clean.kind,'saved');assert.equal(clean.edited_since,false);assert.equal(clean.link.revision,1);
  // 저장 중 수정(제조일·LOT·사업자·문구·면적 어느 것이든 화면은 같은 수정 번호를 올린다)
  const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
  const edited_later=work(country,pack,'저장 중에 고친 문구');
  const pending=run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight,base_link:clean.link}));
  await tick();bump_edit_version(versions,w.key);gate.res();
  const mid=await pending;db.inject=null;
  assert.equal(mid.kind,'saved');assert.equal(mid.edited_since,true,`${country}/${pack} 저장하는 동안 고친 내용 있음`);assert.equal(mid.link.revision,2);
  assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'시작 시점 문구','저장된 것은 저장을 시작한 시점의 내용(최신 수정이 저장된 것으로 오인되지 않음)');
  // 첫 저장 성공 후 추가 수정 내용을 다음 revision으로 저장
  const next=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:edited_later.base,output:edited_later.output,versions,in_flight,base_link:mid.link}));
  assert.equal(next.kind,'saved');assert.equal(next.link.revision,3);assert.equal(next.edited_since,false);
  assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'저장 중에 고친 문구');assert.equal(db.label_works.length,1);
 }
});
test('31 최종 저장 중 추가 수정: 이전 스냅샷이 최종 저장되고 edited_since=true로 최신 화면은 미저장 유지(저장 완료로 오인하지 않음), revision 연결은 비워짐',async()=>{
 const {db,repo1}=setup(),w=work('sg','unit','최종 시점'),versions={};
 const temp=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions}));
 const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
 const pending=run_save(args({repo:repo1,key:w.key,state:'final',info:{...info,reviewer:'확인자'},base:w.base,output:w.output,versions,base_link:temp.link}));
 await tick();bump_edit_version(versions,w.key);gate.res();const fin=await pending;db.inject=null;
 assert.equal(fin.kind,'saved');assert.equal(fin.edited_since,true);assert.equal(fin.link,null);assert.equal(fin.work.state,'final');
 assert.equal(db.label_works.filter(r=>r.state==='final').length,1);assert.equal(db.label_works.some(r=>r.state==='temp'),false,'기존 최종 저장 정리 규칙 유지');
});
test('31 저장 실패: 실패 사유만 돌려주고 입력·수정 번호·진행 중 표시를 건드리지 않으며(미저장 유지), 같은 작업의 중복 저장 요청은 시작하지 않는다(다른 작업은 동시에 가능)',async()=>{
 const {db,repo1}=setup(),w=work('fr','unit','입력'),other=work('sg','unit','다른 작업'),versions={},in_flight=new Set();
 const before=structuredClone({base:w.base,output:w.output});
 db.inject=async(op)=>op.name==='label_work_save'?{code:'',message:'Failed to fetch'}:null;
 assert.deepEqual(await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight})),{kind:'failed',reason:'network'});
 assert.deepEqual({base:w.base,output:w.output},before);assert.equal(in_flight.size,0);assert.equal(db.label_works.length,0,'실패한 저장은 아무것도 남기지 않음');
 // 중복 저장 방지
 const gate=deferred();db.inject=async(op)=>{if(op.name==='label_work_save')await gate.p;return null;};
 const first=run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight}));await tick();
 const dup=await run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight}));assert.deepEqual(dup,{kind:'busy'});
 const parallel=run_save(args({repo:repo1,key:other.key,state:'temp',info,base:other.base,output:other.output,versions,in_flight}));await tick();assert.equal(in_flight.size,2,'다른 작업은 막지 않음');
 gate.res();const [r1,r2]=await Promise.all([first,parallel]);db.inject=null;
 assert.equal(r1.kind,'saved');assert.equal(r2.kind,'saved');assert.equal(db.calls.filter(c=>c.name==='label_work_save').length,3,'중복 요청은 서버로 가지 않음(실패 1 + 두 작업 1씩)');assert.equal(in_flight.size,0);
 assert.equal(db.label_works.length,2,'FR·SG 작업은 서로 독립');
});
test('31 계정이 바뀌면 이전 계정의 저장 응답은 버려지고(AccountChangedError) 아무것도 기록되지 않으며 진행 중 표시도 해제된다',async()=>{
 const {db,c1,repo1}=setup(),w=work(),versions={},in_flight=new Set();
 db.inject=async(op)=>{if(op.name==='label_work_save')c1.sign_in(USER_B);return null;};
 await assert.rejects(()=>run_save(args({repo:repo1,key:w.key,state:'temp',info,base:w.base,output:w.output,versions,in_flight})),AccountChangedError);
 assert.equal(in_flight.size,0);assert.equal(db.label_works.length,0);
});
test('모의 저장소(브라우저 localStorage, revision 없음)에서도 같은 흐름: 저장·저장 중 수정 판단·삭제 후 재저장, 기존 동작 유지',async()=>{
 const m=new Map(),backend={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};let n=0;
 const repo=local_work_repository(create_work_store(backend,()=>`w${++n}`)),w=work('sg','unit','모의'),versions={};
 const s=await run_save(args({repo,key:w.key,state:'temp',info,base:w.base,output:w.output,versions}));
 assert.equal(s.kind,'saved');assert.equal(s.link,null,'모의 저장소에는 DB 임시저장 연결(ID·revision) 없음');assert.equal(s.edited_since,false);
 bump_edit_version(versions,w.key);
 const target=(await repo.list())[0];const gone=await run_delete(repo,target.id,target);assert.deepEqual(gone,{ok:true,busy:false,reset:target});
 assert.equal((await run_save(args({repo,key:w.key,state:'temp',info,base:w.base,output:w.output,versions}))).kind,'saved');assert.equal((await repo.list()).length,1);
});
test('화면 연결(소스 검사): 수정 번호·중복 저장 차단·저장 응답의 작업 키별 반영·삭제 후 revision 초기화가 워크스페이스에 연결되어 있다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('bump_edit_version(edit_versions.current,k)'),'모든 입력 변경(mark_dirty)이 수정 번호를 올림');
 const save_start=ws.indexOf('async function save_work'),save=ws.slice(save_start,ws.indexOf('\n  function ',save_start));   // save_work 함수 본문만
 assert.ok(save.includes('run_save({repo:work_repo,in_flight:saves_in_flight.current,versions:edit_versions.current,loads:load_epochs.current,key:k'));
 assert.ok(save.includes("if(run.kind==='failed'){report(failure_messages[run.reason]);return;}")&&save.includes("run.kind==='busy'"),'실패·중복은 성공으로 표시하지 않음');
 assert.ok(save.includes('if(!run.edited_since)set_dirty(old=>({...old,[k]:false}))'),'추가 수정이 없을 때만 미저장 상태를 지움');
 assert.ok(save.includes('set_links(old=>({...old,[k]:run.link}))')&&save.includes('저장하는 동안 고친 내용은 아직 저장되지 않았어요'));
 assert.ok(!save.slice(save.indexOf('run_save(')).includes('set_drafts')&&!save.includes('set_contexts'),'저장 응답이 최신 입력(초안·생산분)을 덮지 않음');
 const del=ws.slice(ws.indexOf('function delete_work'),ws.indexOf('// 직접 고친 문구'));
 assert.ok(del.includes('run_delete(work_repo,id,target,saves_in_flight.current)')&&del.indexOf("if(!ok){report('저장 기록을 지우지 못했습니다.');return;}")<del.indexOf('set_links(old=>links_after_delete(old,reset))'),'삭제 성공 뒤에만 연결 초기화');
 assert.ok(!del.includes('set_drafts')&&!del.includes('set_contexts'),'삭제는 화면 입력·초안을 건드리지 않음');
 const repo=src('services/supabase_work_repository.ts');assert.ok(repo.includes("e.code === '23505'")&&repo.includes('label_works_one_temp'));
});
