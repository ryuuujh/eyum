// 12/8 STEP 2: 기업 공용 현지 사업자 저장소(Supabase) — 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증한다. 실제 공유 DB가 아니며 실제 기업 계정 간 공유·RLS는 DB 적용 이후 검증 대상이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {supabase_party_repository,shared_party_read_limit} from '../services/supabase_party_repository.ts';
import {local_party_repository,create_party_store,party_pick,party_option_value,party_save_message} from '../services/local_party_store.ts';
import {AccountChangedError} from '../services/work_repository.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const P=(role,name,address,country)=>({role,name:{value:name,confirmed:true},address:{value:address,confirmed:true},country});
const fr_imp=P('importer','Maison Seoul SAS','12 rue de Rivoli, 75004 Paris','FR');
const sg_imp=P('importer','Lion Foods Pte Ltd','1 Raffles Place, Singapore 048616','SG');
const ORG_X='org-x',ORG_Y='org-y';
const setup=()=>{const db=create_fake_db();db.add_member(ORG_X,'staff-a');db.add_member(ORG_X,'staff-b');db.add_member(ORG_Y,'staff-y');db.add_member(ORG_X,'pending-p','pending');
 const repo=(u)=>{const c=db.client(u);return {c,repo:supabase_party_repository(c,u)};};return {db,repo};};

test('같은 기업 직원 B가 직원 A가 등록한 사업자를 다시 선택할 수 있다(FR·SG 따로, 사용 기록만 갱신)',async()=>{
 const {db,repo}=setup(),a=repo('staff-a').repo,b=repo('staff-b').repo;
 for(const [c,p] of [['fr',fr_imp],['sg',sg_imp]]){
  const r=await a.save_used(c,[p]);assert.equal(r.ok,true);assert.equal(r.created,1);
 }
 assert.equal((await b.list('fr')).length,1);assert.equal((await b.list('sg')).length,1,'국가별 목록');
 assert.equal((await b.list('fr'))[0].name,'Maison Seoul SAS');assert.equal((await b.list('sg'))[0].country_code,'SG');
 const again=await b.save_used('fr',[{...fr_imp,name:{...fr_imp.name,value:'  maison  seoul sas '},address:{...fr_imp.address,value:'12 RUE DE RIVOLI 75004 PARIS'}}]);
 assert.equal(again.created,0);assert.equal(again.updated,1,'대소문자·공백·쉼표 차이는 같은 사업자');
 const row=db.label_local_parties.find(p=>p.label_country==='FR');
 assert.equal(row.use_count,2);assert.equal(row.last_used_by,'staff-b');assert.equal(row.created_by,'staff-a');assert.equal(row.name,'Maison Seoul SAS','이름·주소는 사용으로 바뀌지 않음');
 assert.equal(db.label_local_parties.length,2);
});
test('다른 기업·미승인(pending)·로그인 안 함·구성원이 아닌 계정은 목록을 볼 수도 등록할 수도 없다',async()=>{
 const {db,repo}=setup();await repo('staff-a').repo.save_used('fr',[fr_imp]);
 assert.deepEqual(await repo('staff-y').repo.list('fr'),[],'다른 기업 목록은 보이지 않음');
 const y=await repo('staff-y').repo.save_used('fr',[fr_imp]);assert.equal(y.ok,true);assert.equal(y.created,1,'다른 기업은 자기 기업 목록에만 등록(서로 섞이지 않음)');
 assert.equal(new Set(db.label_local_parties.map(p=>p.org_id)).size,2);
 assert.equal((await repo('staff-a').repo.list('fr')).length,1,'기업 X 목록에 기업 Y 사업자가 없음');
 for(const u of ['pending-p','stranger',null]){
  const {repo:r,c}=(()=>{const c=db.client(u);return {c,repo:u?supabase_party_repository(c,u):null};})();
  if(!r){assert.deepEqual(await db.client(null).from('label_local_parties').select('id'),{data:null,error:{code:'42501',message:'permission denied'}});continue;}
  assert.deepEqual(await r.list('fr'),[]);
  const res=await r.save_used('fr',[fr_imp]);assert.equal(res.ok,false);assert.equal(res.failed,1,'구성원 아님/미승인은 거절 — 성공으로 표시하지 않음');void c;
 }
 assert.equal(db.label_local_parties.length,2,'거절된 등록은 아무것도 남기지 않음');
});
test('위조된 기업·구성원 정보는 소용없다: 요청 인자에 기업·소유자·지문이 없고 DB가 소속에서 기업을 정한다',async()=>{
 const {db,repo}=setup(),{c,repo:r}=repo('staff-a');
 await r.save_used('sg',[sg_imp]);
 const args=db.calls.find(x=>x.name==='label_party_use').args;
 assert.deepEqual(Object.keys(args).sort(),['p_address','p_country_code','p_label_country','p_name','p_owner_id','p_role'],'기업 ID·지문을 보내지 않음(요청한 계정은 거절 조건으로만)');
 // 직접 위조 호출: 남의 기업을 지정해도 무시(인자 자체가 없음), 미승인 구성원 위조 시도는 거절
 const forged=await db.client('pending-p').rpc('label_party_use',{p_owner_id:'pending-p',p_label_country:'SG',p_country_code:'SG',p_role:'importer',p_name:'X',p_address:'Y',p_org_id:ORG_X});
 assert.equal(forged.error.code,'42501');
 // 구성원 표는 클라이언트(일반 사용자)가 쓸 수 있는 경로가 없다
 assert.equal(typeof c.from('organization_members').insert,'undefined');
 const code=src('services/supabase_party_repository.ts').replace(/\/\/.*$/gm,'');
 assert.ok(!/org_id|organization|service_role|fingerprint\s*:/.test(code.replace(/label_party_fingerprint|label_party_use/g,'')),'저장소 코드가 기업 ID·서비스 키를 다루지 않음');
});
test('같은 사업자를 여러 직원이 동시에 등록해도 기업·수출국·지문당 한 행만 남고 사용 횟수가 맞는다',async()=>{
 const {db,repo}=setup(),a=repo('staff-a').repo,b=repo('staff-b').repo;
 const rs=await Promise.all([a.save_used('fr',[fr_imp]),b.save_used('fr',[fr_imp]),a.save_used('fr',[{...fr_imp,role:'importer'}]),b.save_used('fr',[fr_imp])]);
 assert.ok(rs.every(r=>r.ok));assert.equal(db.label_local_parties.length,1);assert.equal(db.label_local_parties[0].use_count,4);
 assert.equal(rs.reduce((n,r)=>n+r.created,0),1,'생성은 정확히 한 번');
 // 한 번의 저장 안에서 같은 사업자가 두 번 나와도 한 번만 처리, 서로 다른 사업자는 각각
 const two=await a.save_used('sg',[sg_imp,{...sg_imp},P('importer','Other Pte Ltd','2 Orchard Rd, Singapore 238801','SG')]);
 assert.equal(two.created,2);
 // 이름은 같고 주소가 다르면 다른 사업자(국가·주소 구분)
 await a.save_used('sg',[P('importer','Lion Foods Pte Ltd','9 Other Street, Singapore 111111','SG')]);
 const list=await b.list('sg');assert.equal(list.length,3);
 const same=list.filter(x=>x.name==='Lion Foods Pte Ltd');assert.equal(same.length,2);
 assert.ok(party_option_value(list,same[0]).includes(' — '),'같은 이름은 주소로 구분해 표시');assert.equal(party_pick(list,party_option_value(list,same[1])).id,same[1].id);
});
test('역할은 처음 등록한 값이 기본 역할로 남고, 라벨에서 역할이 바뀌어도 공용 사업자의 기본 역할은 자동으로 바뀌지 않는다',async()=>{
 const {db,repo}=setup(),a=repo('staff-a').repo,b=repo('staff-b').repo;
 await a.save_used('sg',[sg_imp]);
 const as_agent=await b.save_used('sg',[{...sg_imp,role:'agent'}]);assert.equal(as_agent.updated,1);
 assert.equal(db.label_local_parties[0].default_role,'importer');
 assert.equal((await b.list('sg'))[0].role,'importer');
 // FR에서는 SG 전용 역할을 기본 역할로 저장하지 않는다(빈 역할)
 await a.save_used('fr',[{...fr_imp,name:{value:'Agent SARL',confirmed:true},role:'agent'}]);
 assert.equal(db.label_local_parties.find(p=>p.name==='Agent SARL')?.default_role??'','');
});
test('수출국·소재국 규칙: FR은 EU 회원국, SG는 SG만, 한국 주소·형식만 맞는 코드·빈 값은 저장하지 않고 건너뜀(DB도 거절)',async()=>{
 const {db,repo}=setup(),{c,repo:r}=repo('staff-a');
 const res=await r.save_used('fr',[P('importer','Seoul Co','서울 강남구 1','FR'),P('importer','US Inc','1 Main St, NY','US'),P('importer','Zed','1 Rue','ZZ'),P('importer','','1 Rue','FR'),fr_imp]);
 assert.equal(res.created,1);assert.equal(res.skipped.length,4);assert.equal(res.ok,true);
 const sg=await r.save_used('sg',[P('importer','FR Co','1 Rue de Paris, Paris','FR')]);assert.equal(sg.created,0);assert.equal(sg.skipped.length,1);
 assert.equal(db.label_local_parties.length,1);
 const direct=await c.rpc('label_party_use',{p_owner_id:'staff-a',p_label_country:'SG',p_country_code:'FR',p_role:'importer',p_name:'N',p_address:'A'});assert.equal(direct.error.code,'23514','DB도 같은 규칙으로 거절');
 assert.ok(party_save_message(res,'db').includes('기업 공용'));
});
test('저장 실패는 성공으로 표시하지 않고 입력은 그대로(브라우저 저장으로 대신하지 않음), 일부만 실패해도 사유를 센다',async()=>{
 const {db,repo}=setup(),r=repo('staff-a').repo;
 globalThis.localStorage={getItem(){throw new Error('쓰지 않음');},setItem(){throw new Error('쓰지 않음');}};
 try{
  const input=[fr_imp];const before=structuredClone(input);
  db.inject=async(op)=>op.kind==='rpc'?{code:'',message:'Failed to fetch'}:null;
  const res=await r.save_used('fr',input);assert.equal(res.ok,false);assert.equal(res.failed,1);assert.equal(res.created,0);assert.deepEqual(input,before,'입력 보존');
  assert.ok(party_save_message(res,'db').length>0);
  db.inject=null;let n=0;db.inject=async(op)=>op.kind==='rpc'&&++n===2?{code:'XX000',message:'x'}:null;
  const part=await r.save_used('sg',[sg_imp,P('importer','B Pte','3 Rd, Singapore 1','SG')]);assert.equal(part.created,1);assert.equal(part.failed,1);assert.equal(part.ok,false);
  db.inject=async(op)=>op.kind==='from'?{code:'',message:'timeout'}:null;await assert.rejects(()=>r.list('fr'));
 }finally{delete globalThis.localStorage;db.inject=null;}
});
test('계정·기업 전환: 로그아웃/전환 뒤 이전 저장소의 목록·저장 결과는 버려지고(AccountChangedError) 다른 계정으로 기록되지 않는다. 늦게 온 응답도 막힌다',async()=>{
 const {db,repo}=setup(),{c,repo:r}=repo('staff-a');
 await r.save_used('fr',[fr_imp]);
 // 목록 요청이 나간 사이 계정이 Y로 바뀜 → 응답 버림
 db.inject=async(op)=>{if(op.kind==='from'){c.sign_in('staff-y');}return null;};
 await assert.rejects(()=>r.list('fr'),AccountChangedError);db.inject=null;
 c.sign_in('staff-a');
 db.inject=async(op)=>{if(op.kind==='rpc'){c.sign_in('staff-y');}return null;};   // 저장 중 전환
 await assert.rejects(()=>r.save_used('fr',[P('importer','Late SARL','5 Rue, Lyon','FR')]),AccountChangedError);db.inject=null;
 assert.ok(!db.label_local_parties.some(p=>p.name==='Late SARL'&&p.org_id===ORG_Y),'다른 기업 목록에 기록되지 않음');
 c.sign_out();await assert.rejects(()=>r.list('fr'),AccountChangedError);await assert.rejects(()=>r.save_used('fr',[fr_imp]),AccountChangedError);
});
test('공용 사업자는 이 앱에서 수정·삭제되지 않고(remove=false·DB 삭제 권한 없음), 영구 200건 한도가 없으며, 기존 localStorage 사업자는 DB로 자동 이전되지 않는다',async()=>{
 const {db,repo}=setup(),{c,repo:r}=repo('staff-a');
 await r.save_used('fr',[fr_imp]);const id=db.label_local_parties[0].id;
 assert.equal(await r.remove(id),false);assert.equal(db.label_local_parties.length,1);
 assert.equal((await c.from('label_local_parties').delete().eq('id',id)).error.code,'42501');
 const many=Array.from({length:230},(_,i)=>P('importer',`Société ${i}`,`${i+1} rue de Paris, 75001 Paris`,'FR'));
 const res=await r.save_used('fr',many);assert.equal(res.created,230);assert.equal(res.limit_reached,false);assert.equal((await r.list('fr')).length,231,'200건을 넘어도 저장·조회');
 assert.ok(shared_party_read_limit>=2000);
 // 모의(localStorage) 저장소는 별개: DB 로그인과 무관하게 그대로, 서로 자동 이전 없음
 const backend={m:new Map(),getItem(k){return this.m.get(k)??null;},setItem(k,v){this.m.set(k,v);}};
 const local=local_party_repository(create_party_store(backend,(()=>{let n=0;return()=>`m${n++}`;})()));
 await local.save_used('fr',[P('importer','Local Only SAS','1 rue X, Paris','FR')]);assert.equal(local.mode,'mock');assert.equal(r.mode,'db');
 assert.ok(!(await r.list('fr')).some(p=>p.name==='Local Only SAS'));assert.equal((await local.list('fr')).length,1);
 const code=src('services/supabase_party_repository.ts').replace(/\/\/.*$/gm,'');assert.ok(!/localStorage|sessionStorage/.test(code));
});
test('저장된 라벨 작업의 사업자는 공용 목록과 별개의 스냅샷이라 공용 목록 사용으로 바뀌지 않는다',async()=>{
 const {db,repo}=setup(),r=repo('staff-a').repo;
 const snapshot=structuredClone({local_parties:[fr_imp]});
 await r.save_used('fr',[{...fr_imp,address:{value:'9 rue Y, Paris',confirmed:true}}]);await r.save_used('fr',[fr_imp]);
 assert.deepEqual(snapshot.local_parties[0],fr_imp,'저장본 스냅샷 불변');assert.equal(db.label_local_parties.length,2,'주소가 다르면 새 사업자');
});
test('SQL 초안(v2 기업 공용): 구성원 확인·RLS·지문 DB 생성·동시성 유일 제약이 있고, 실행되지 않은 초안이다(supabase/migrations에 없음)',()=>{
 const sql=src('db_draft/label_local_parties.sql');
 for(const t of ['[실행하지 않은 초안','owner mismatch','organization_members','enable row level security','label_is_org_member','label_party_fingerprint','unique','on conflict','security definer','set search_path'])assert.ok(sql.includes(t),t);
 assert.ok(!/service_role/i.test(sql)&&!/grant[^;]*to (anon|public)/i.test(sql)&&!/create policy [^;]* for (update|delete)/.test(sql),'수정·삭제 정책과 익명 권한을 열지 않음');
 assert.ok(!readdirSync(new URL('../../../../supabase/migrations/',import.meta.url)).some(f=>/label_local_part/.test(f)));
});
