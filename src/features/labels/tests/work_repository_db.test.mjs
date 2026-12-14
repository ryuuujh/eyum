// 12/8 STEP 3: 계정별 라벨 작업 저장소(Supabase) — 모의 DB(tests/helpers/fake_supabase.mjs)로만 검증한다. 실제 공유 DB가 아니며 실제 계정 간·PC 간 동작은 DB 적용 이후 검증 대상이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {supabase_work_repository,classify_work_error} from '../services/supabase_work_repository.ts';
import {local_work_repository,AccountChangedError,failure_messages} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {make_saved_draft} from '../services/draft_storage.ts';
import {edit_draft} from '../services/label_generator.ts';
import {restored_area} from '../services/workspace_state.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const countries=['fr','sg'],packs=['unit','outer'];
const USER_A='user-a',USER_B='user-b';
const setup=()=>{const db=create_fake_db();const pc1=db.client(USER_A),pc2=db.client(USER_A),other=db.client(USER_B);
 return {db,pc1,pc2,other,repo1:supabase_work_repository(pc1,USER_A),repo2:supabase_work_repository(pc2,USER_A),repo_b:supabase_work_repository(other,USER_B)};};
const t0=new Date('2026-12-08T01:00:00Z');
const lk=r=>({id:r.work.id,revision:r.work.revision});   // 12/8(39): 저장 결과의 임시저장 ID·revision(다음 저장의 기준)
const parts_area={w:'130',h:'190',parts:{info:{w:'130',h:'150'},nutrition:{w:'90',h:'70'}}};

test('DB 버전 미적용·옛 제품 응답은 임시저장만 허용하고 저장된 임시본을 보존한다',async()=>{
  for (const version of [null,undefined]) {
    const {db,repo1}=setup(),product=demo_product();
    product.source.label_source_revision=version;
    const a=ctx(product);
    const temp=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);
    assert.ok(temp.ok);
    const final=await repo1.save('final',{...info,reviewer:'검토자'},a.original,a.output(),t0,undefined,lk(temp));
    assert.deepEqual(final,{ok:false,reason:'source_unavailable'});
    assert.deepEqual(db.label_works.map(w=>w.state),['temp']);
  }
});

test('최신 조회 이후 원자료 충돌은 신규·수정 저장에서 기존 저장본 충돌과 구별한다',async()=>{
  const {db,repo1}=setup(),a=ctx(demo_product()),review={...info,reviewer:'검토자'};
  const saved=await repo1.save('final',review,a.original,a.output(),t0,undefined,null);
  assert.ok(saved.ok);
  const calls=[];
  db.inject=async op=>{
    if(op.kind!=='rpc')return null;
    calls.push([op.name,JSON.parse(op.args.p_saved.current.draft.source_signature).label_source_revision]);
    return {code:'P0001',message:'label_source_changed'};
  };
  for(const base of [null,lk(saved)]){
    const result=await repo1.save('final',review,a.original,a.output(),t0,undefined,null,base);
    assert.deepEqual(result,{ok:false,reason:'source_changed'});
    assert.match(failure_messages[result.reason],/원자료/);
  }
  assert.deepEqual(calls,[['label_work_save','a'.repeat(32)],['label_work_update_final','a'.repeat(32)]]);
  assert.deepEqual(db.label_works.map(w=>w.revision),[1]);
});

for(const c of countries)for(const k of packs)test(`${c} ${k}: 임시저장 → 같은 작업 갱신(revision) → 목록·열기, 저장본의 모든 정보(원본·수정본·면적 A·B·A+B)가 그대로 복원된다`,async()=>{
 const {repo1,repo2}=setup(),a=ctx(demo_product(),c,k);
 const edited=a.output(edit_draft(a.original,'precaution','Tenir au sec'));
 const r1=await repo1.save('temp',info,a.original,edited,t0,parts_area,null);
 assert.equal(r1.ok,true);assert.equal(r1.work.revision,1);assert.equal(r1.work.state,'temp');
 const r2=await repo1.save('temp',info,a.original,edited,new Date('2026-12-08T02:00:00Z'),parts_area,lk(r1));
 assert.equal(r2.ok,true);assert.equal(r2.work.revision,2);assert.equal(r2.work.id,r1.work.id,'같은 키는 같은 임시저장 행을 갱신');
 const list=await repo1.list();assert.equal(list.length,1,'같은 작업 임시저장은 하나');
 assert.deepEqual(Object.keys(list[0]).sort(),['country','edited_at','edited_by_label','id','key','mine','owner_label','pack','product_code','product_name','reviewer','revision','saved_at','state']);   // 12/9: 팀 공유 결과 저장 — 내 행 여부(mine)·작성자 표시(owner_label) 추가
 assert.equal(list[0].country,c);assert.equal(list[0].pack,k);assert.equal(list[0].key,a.original.key);
 // 같은 계정의 다른 PC에서 열기: 로컬 저장소(make_saved_draft)와 똑같은 저장본(모든 필드)
 const opened=await repo2.open(list[0].id);
 const expected=make_saved_draft(a.original,edited,t0,parts_area);
 assert.deepEqual({...opened.saved,saved_at:'x'},{...expected,saved_at:'x'},'원본·수정본·출력 모델·면적 입력 보존');
 assert.equal(opened.saved.current.legal_approval,false);assert.equal(opened.saved.current.print_ready,false);
 assert.deepEqual(restored_area(opened.saved.current.dimensions,opened.saved.area_input),parts_area,'A·B·A+B 면적 복원');
 assert.equal(opened.saved.current.draft.rows.find(r=>r.key==='precaution').text,'Tenir au sec','사용자 수정 보존');
 assert.equal(opened.product_code,info.product_code);assert.equal(opened.product_name,info.product_name);
 const by_key=await repo2.open_temp_by_key(a.original.key);assert.equal(by_key.id,opened.id);
 assert.equal(await repo2.open_temp_by_key('["x","y","fr","unit"]'),null);
});
test('최종 저장: 그 키의 임시저장만 정리하고 최종 저장 이력은 남기며, 이후 새 임시저장이 가능하다(FR·SG, 개별포장·외박스는 서로 영향 없음)',async()=>{
 const {repo1,db}=setup();
 const made={};for(const c of countries)for(const k of packs){const a=ctx(demo_product(),c,k);made[`${c}${k}`]=a;const r=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);assert.equal(r.ok,true);}
 assert.equal((await repo1.list()).length,4);
 const target=made.frunit;const temp=(await repo1.list()).find(w=>w.key===target.original.key);
 const missing=await repo1.save('final',{...info,reviewer:'  '},target.original,target.output(),t0,undefined,{id:temp.id,revision:temp.revision});assert.equal(missing.ok,false,'확인 담당자 필수');
 const fin=await repo1.save('final',{...info,reviewer:' 확인자 '},target.original,target.output(),new Date('2026-12-08T03:00:00Z'),undefined,{id:temp.id,revision:temp.revision});
 assert.equal(fin.ok,true);assert.equal(fin.work.reviewer,'확인자');
 const list=await repo1.list();assert.equal(list.filter(w=>w.key===target.original.key&&w.state==='temp').length,0,'그 키 임시저장 정리');assert.equal(list.filter(w=>w.key===target.original.key&&w.state==='final').length,1);
 assert.equal(list.filter(w=>w.state==='temp').length,3,'다른 국가·포장 임시저장은 그대로');
 const again=await repo1.save('temp',info,target.original,target.output(),new Date('2026-12-08T04:00:00Z'),undefined,null);assert.equal(again.ok,true,'최종 저장 뒤 새 임시저장');
 const fin2=await repo1.save('final',{...info,reviewer:'다른 확인자'},target.original,target.output(),new Date('2026-12-08T05:00:00Z'),undefined,lk(again));assert.equal(fin2.ok,true);
 assert.equal((await repo1.list()).filter(w=>w.key===target.original.key&&w.state==='final').length,2,'최종 저장 이력 보존');
 assert.equal(db.label_works.filter(w=>w.state==='final').every(w=>w.revision===1),true);
});
test('동시 수정: 같은 계정 두 PC에서 오래된 임시저장이 최신 저장본을 덮지 못하고(conflict), 오래된 base로의 최종 저장도 거절한다',async()=>{
 const {repo1,repo2,db}=setup(),a=ctx(demo_product(),'fr','unit');
 const first=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);
 const on_pc2=await repo2.open(first.work.id);
 const newer=a.output(edit_draft(a.original,'precaution','PC2 최신'));
 const r2=await repo2.save('temp',info,a.original,newer,new Date('2026-12-08T02:00:00Z'),undefined,{id:on_pc2.id,revision:on_pc2.revision});assert.equal(r2.ok,true);assert.equal(r2.work.revision,2);
 const stale=await repo1.save('temp',info,a.original,a.output(edit_draft(a.original,'precaution','PC1 오래된')),new Date('2026-12-08T03:00:00Z'),undefined,lk(first));
 assert.deepEqual(stale,{ok:false,reason:'conflict'});
 assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'PC2 최신','최신 저장본이 그대로');assert.equal(db.label_works[0].revision,2);
 const stale_final=await repo1.save('final',{...info,reviewer:'확인자'},a.original,a.output(),new Date('2026-12-08T03:30:00Z'),undefined,lk(first));assert.deepEqual(stale_final,{ok:false,reason:'conflict'});
 assert.equal(db.label_works.some(w=>w.state==='final'),false,'충돌한 최종 저장은 임시저장을 지우지 않음');
 // base 없이(이 PC가 불러온 적 없이) 이미 있는 임시저장에 저장 → conflict, 다른 PC가 최종 저장·삭제한 뒤 base로 저장 → conflict
 assert.deepEqual(await repo1.save('temp',info,a.original,a.output(),t0,undefined,null),{ok:false,reason:'conflict'});
 await repo2.save('final',{...info,reviewer:'확인자'},a.original,a.output(),t0,undefined,{id:first.work.id,revision:2});
 assert.deepEqual(await repo1.save('temp',info,a.original,a.output(),t0,undefined,{id:first.work.id,revision:2}),{ok:false,reason:'conflict'},'이미 최종 저장돼 사라진 임시저장에 base로 저장하지 않음');
 assert.ok(failure_messages.conflict.includes('다른 PC'));
});
test('계정 분리: 다른 계정은 목록·열기·키로 열기·삭제·저장 어느 것도 할 수 없고, 로그아웃·계정 전환 후에는 이전 계정의 저장소가 결과를 버린다',async()=>{
 const {repo1,repo_b,pc1,other,db}=setup(),a=ctx(demo_product(),'sg','outer');
 const mine=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);
 assert.deepEqual(await repo_b.list(),[],'다른 계정 목록은 비어 있음');
 await assert.rejects(()=>repo_b.open(mine.work.id),/찾을 수 없습니다/);
 assert.equal(await repo_b.open_temp_by_key(a.original.key),null);
 assert.equal(await repo_b.remove(mine.work.id,{key:a.original.key,state:'temp',revision:1}),false,'다른 계정의 작업은 지워지지 않음(거짓 성공 없음)');assert.equal(db.label_works.length,1);
 const b_save=await repo_b.save('temp',info,a.original,a.output(),t0,undefined,null);assert.equal(b_save.ok,true,'다른 계정은 자기 작업만 만든다');
 assert.equal(db.label_works.length,2);assert.deepEqual(new Set(db.label_works.map(w=>w.owner_id)),new Set([USER_A,USER_B]));
 assert.equal((await repo1.list()).length,1,'A 목록에 B 작업이 없음');
 // 로그아웃: A 저장소는 아무것도 읽거나 쓰지 않고 AccountChangedError
 pc1.sign_out();
 for(const op of [()=>repo1.list(),()=>repo1.open(mine.work.id),()=>repo1.open_temp_by_key(a.original.key),()=>repo1.remove(mine.work.id,{key:a.original.key,state:'temp',revision:1}),()=>repo1.save('temp',info,a.original,a.output(),t0,undefined,{id:'x',revision:1})])await assert.rejects(op,AccountChangedError);
 // 계정 전환: 같은 PC가 B로 바뀌면 A의 저장소는 B 세션으로 쓰지 않는다
 pc1.sign_in(USER_B);const before=db.label_works.length;
 await assert.rejects(()=>repo1.save('temp',info,a.original,a.output(),t0,undefined,{id:'x',revision:1}),AccountChangedError);assert.equal(db.label_works.length,before);
 void other;
});
test('저장 도중 계정이 바뀌면 DB가 소유자 불일치로 거절하고 결과를 버린다(다른 계정 소유로 기록되지 않음)',async()=>{
 const {db,pc1}=setup(),repo=supabase_work_repository(pc1,USER_A),a=ctx(demo_product(),'sg','unit');
 db.inject=async(op)=>{if(op.name==='label_work_save'){pc1.sign_in(USER_B);}return null;};   // 요청이 나가는 사이 계정 전환
 await assert.rejects(()=>repo.save('temp',info,a.original,a.output(),t0,undefined,null),AccountChangedError);
 assert.equal(db.label_works.length,0,'B 소유로도 기록되지 않음');
 db.inject=null;
});
test('저장 실패·연결 오류는 성공으로 표시하지 않고 사유를 구분한다(브라우저 저장으로 대신하지도 않는다)',async()=>{
 const {db,repo1}=setup(),a=ctx(demo_product(),'fr','unit');
 globalThis.localStorage={getItem(){throw new Error('localStorage는 쓰지 않음');},setItem(){throw new Error('localStorage는 쓰지 않음');}};
 try{
  for(const [injected,reason] of [[{code:'',message:'TypeError: Failed to fetch'},'network'],[{code:'XX000',message:'internal'},'storage'],[{code:'42501',message:'x'},'not_signed_in'],[{code:'23514',message:'x'},'invalid'],[{code:'40001',message:'x'},'conflict']]){
   db.inject=async(op)=>op.name==='label_work_save'?injected:null;
   const r=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);assert.equal(r.ok,false);assert.equal(r.reason,reason);assert.ok(failure_messages[reason].length>10);
  }
  db.inject=async(op)=>op.kind==='from'?{code:'',message:'network timeout'}:null;
  await assert.rejects(()=>repo1.list());   // 목록 조회 실패는 던진다(화면이 안내, 빈 목록을 성공처럼 보여 주지 않음)
  db.inject=null;assert.equal(db.label_works.length,0,'실패한 저장은 아무것도 남기지 않음');
  assert.equal(classify_work_error(new TypeError('x')),'network');
 }finally{delete globalThis.localStorage;}
});
test('손상·위조·예전 형식: 목록은 잘못된 행을 빼고, 열기는 저장본 짝 검사로 거절하며, 키·국가·포장·법적 승인 값이 맞지 않는 저장은 DB 함수가 거절한다',async()=>{
 const {db,repo1,pc1}=setup(),a=ctx(demo_product(),'sg','unit');
 const r=await repo1.save('temp',info,a.original,a.output(),t0,undefined,null);
 db.label_works.push({...db.label_works[0],id:'bad-state',state:'weird'},{...db.label_works[0],id:'bad-country',country_code:'KR',label_key:'["x","y","kr","unit"]'});
 assert.deepEqual((await repo1.list()).map(w=>w.id),[r.work.id],'요약 검사를 통과한 행만');
 db.label_works[0].saved.current.draft.rows[0].text='위조';   // 수정본이 바뀌었는데 status가 edited가 아닌 손상
 await assert.rejects(()=>repo1.open(r.work.id),/수정 행 상태 불일치|불일치/);
 const bad=(over)=>pc1.rpc('label_work_save',{p_owner_id:USER_A,p_state:'temp',p_label_key:a.original.key,p_product_code:'demo-tteokbokki',p_product_name:'x',p_country_code:'SG',p_pack:'unit',p_reviewer:null,p_saved:{key:a.original.key,schema_version:1,current:{legal_approval:false,print_ready:false}},p_base_revision:null,...over});
 assert.equal((await bad({p_country_code:'FR'})).error.code,'22023');assert.equal((await bad({p_pack:'outer'})).error.code,'22023');assert.equal((await bad({p_product_code:'다른'})).error.code,'22023');
 assert.equal((await bad({p_saved:{key:a.original.key,schema_version:1,current:{legal_approval:false,print_ready:true}}})).error.code,'22023','print_ready true 저장 거절');
 assert.equal((await bad({p_state:'final',p_reviewer:' '})).error.code,'23514');
 assert.equal((await bad({p_owner_id:USER_B})).error.code,'42501','owner 불일치 거절');
 // 예전 브라우저 저장본 형식(area_input 없음)을 직접 넣어도 열린다(호환)
 const legacy=create_work_store({getItem:()=>null,setItem(){}},()=>'legacy').save_temp(info,a.original,a.output(),t0).work;
 db.label_works.length=0;db.label_works.push({id:'legacy-row',owner_id:USER_A,label_key:legacy.saved.key,product_code:legacy.product_code,product_name:legacy.product_name,country_code:'SG',pack:'unit',state:'temp',reviewer:null,saved:legacy.saved,revision:1,saved_at:t0.toISOString()});
 const opened=await repo1.open('legacy-row');assert.equal(opened.saved.area_input,undefined);assert.deepEqual(restored_area(null,opened.saved.area_input),{w:'',h:''});
});
test('기존 브라우저(localStorage) 작업은 DB로 자동 이전되지 않고 DB 저장소는 localStorage를 읽지도 쓰지도 않는다. 모의 저장소와 같은 인터페이스(FR·SG)',async()=>{
 const backend={m:new Map(),getItem(k){return this.m.get(k)??null;},setItem(k,v){this.m.set(k,v);}};
 const local=local_work_repository(create_work_store(backend,(()=>{let n=0;return()=>`l${++n}`;})()));
 const a=ctx(demo_product(),'fr','unit');
 const saved=await local.save('temp',info,a.original,a.output(),t0,undefined,null);assert.equal(saved.ok,true);assert.equal(local.mode,'mock');
 const {repo1,db}=setup();
 assert.equal(repo1.mode,'db');assert.deepEqual(await repo1.list(),[],'DB 목록은 브라우저 작업과 무관');assert.equal(db.label_works.length,0);
 assert.equal((await local.list()).length,1,'브라우저 작업은 그대로(삭제·변경 없음)');
 const repo_src=src('services/supabase_work_repository.ts');assert.ok(!/localStorage|sessionStorage/.test(repo_src.replace(/\/\/.*$/gm,'')));
 const bad=await local.save('final',info,a.original,a.output(),t0,undefined,null);assert.equal(bad.ok,false,'확인 담당자 없는 모의 최종 저장도 거절');
 assert.deepEqual(Object.keys(await local.open(saved.work.id)).includes('revision'),false,'모의 저장소에는 revision 없음');
});
test('연결·SQL 초안: 훅이 모드를 나누고 scope별로 화면을 새로 만들며, 저장 실패를 성공으로 표시하지 않고, SQL은 실행되지 않는 초안(RLS·충돌·소유자 확인)',()=>{
 const hook=src('components/use_label_account.ts'),ws=src('components/label_workspace.tsx');
 for(const t of ['status === "unconfigured"','mode: "mock"','mode: "db"','"checking" | "signed_out" | "error"','works: null; laws: null'])assert.ok(hook.includes(t),t);
 assert.ok(ws.includes('<LabelWorkspaceBody key={account.scope}'),'계정 범위가 바뀌면 화면 상태를 모두 새로 만든다');
 assert.ok(!/localStorage/.test(ws.replace(/\/\/.*$/gm,'')),'워크스페이스는 localStorage를 직접 쓰지 않는다(저장소 인터페이스만)');
 assert.ok(ws.includes("if(run.kind==='failed'){report(failure_messages[run.reason]);return;}")&&ws.includes('disabled={!can_save||!output'),'실패는 실패로 안내·저장소 없으면 저장 비활성');
 assert.ok(ws.includes('base_link:links[k]??null'),'저장할 때 연결된 임시저장의 ID·revision을 함께 보냄');
 const sql=readFileSync(new URL('../../../../supabase/migrations/20261209000300_label_works_team_share.sql',import.meta.url),'utf8');   // 12/9: 예전 초안(db_draft)은 정식 마이그레이션으로 대체됨
 for(const t of ['작성만 했고 어떤 환경에도 적용하지 않았다','enable row level security','owner_id = auth.uid()',"errcode = '40001'","errcode = '42501'",'label_works_one_temp','jsonb_typeof(saved)'])assert.ok(sql.includes(t),t);
 assert.ok(!/create policy [^;]* for (insert|update)/.test(sql)&&!/service_role/i.test(sql)&&!/grant[^;]*to (anon|public)/i.test(sql));
 assert.ok(readdirSync(new URL('../../../../supabase/migrations/',import.meta.url)).some(f=>/label_works_team_share/.test(f)),'정식 마이그레이션 파일');
 assert.ok(!existsSync(new URL('../db_draft/label_works.sql',import.meta.url)),'예전 초안 포인터 파일은 4단계에서 삭제(정식 마이그레이션만 남김)');
});
