// 12/10 유정현 최종 확정 반영(12/9 "타인 결과 저장본 수정·삭제 차단"을 대체): 라벨 작업 저장 권한.
//  - 자동·임시저장: 작성자만 조회·불러오기·수정·삭제.
//  - 결과 저장본(final): 같은 혜윰 팀원 모두 조회·불러오기·원본 수정·삭제. 대표·직원 구분 없음.
//  - 결과 저장본 수정은 기존 행을 갱신하되 최초 작성자 보존, 수정자·수정 시각 기록, revision 충돌 방지.
//  - 비팀원·타인의 임시저장 접근은 계속 차단.
// 시연 계정 2개(대표·직원)로 시험한다. ★ 모의 Supabase(JS로 옮긴 RLS·함수 규칙)와 SQL 텍스트 검사만 사용 — 실제 PostgreSQL·eyum_dev에서의 RLS·함수 동작은 검증하지 못했다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supabase_work_repository,classify_work_error} from '../services/supabase_work_repository.ts';
import {WorkConflictError} from '../services/work_repository.ts';
import {run_save,run_delete,shared_link_of} from '../services/save_session.ts';
import {edit_draft} from '../services/label_generator.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const sql=readFileSync(new URL('../../../../supabase/migrations/20261209000200_label_works_team_share.sql',import.meta.url),'utf8');
const CEO='user-ceo',STAFF='user-staff',OUTSIDER='user-outsider';
const t0=new Date('2026-12-10T01:00:00Z');
const world=()=>{const db=create_fake_db();db.set_email(CEO,'ceo@example.test');db.set_email(STAFF,'staff@example.test');db.set_non_member(OUTSIDER);
 const repo=u=>supabase_work_repository(db.client(u),u);
 return {db,ceo:repo(CEO),staff:repo(STAFF),outsider:repo(OUTSIDER),user:{[CEO]:repo(CEO),[STAFF]:repo(STAFF)}};};
const fin=(r)=>({reviewer:'확인자',...info,...r});
const sample=(c='sg',k='unit',text='Keep dry')=>{const a=ctx(demo_product(),c,k);return {a,out:a.output(edit_draft(a.original,'precaution',text))};};
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];

for(const [c,k] of COMBOS)test(`${c} ${k}: 임시저장은 작성자만 — 다른 팀원은 목록·열기·키 조회·삭제·수정 모두 할 수 없다`,async()=>{
 const {db,ceo,staff}=world(),{a,out}=sample(c,k);
 const saved=await ceo.save('temp',info,a.original,out,t0,undefined,null);assert.equal(saved.ok,true);
 assert.equal((await staff.list()).length,0);assert.equal((await staff.list_in_progress()).length,0);
 await assert.rejects(staff.open(saved.work.id),/찾을 수 없습니다/);
 assert.equal(await staff.open_temp_by_key(a.original.key),null);
 assert.equal(await staff.remove(saved.work.id,{key:saved.work.saved.key,state:'temp',revision:1}),false,'삭제 불가(보이지 않음)');
 assert.equal(db.label_works.length,1);
 // 수정: 직원의 저장 함수는 대표의 임시저장을 건드리지 못한다(같은 키라도 직원 본인 임시저장이 따로 생김)
 const own=await staff.save('temp',info,a.original,a.output(edit_draft(a.original,'precaution','Other')),t0,undefined,null);
 assert.equal(own.ok,true);assert.notEqual(own.work.id,saved.work.id);assert.equal(db.label_works.find(w=>w.id===saved.work.id).revision,1);
 // 대표 본인은 모두 가능
 assert.equal((await ceo.list()).filter(w=>w.state==='temp').length,1);assert.equal((await ceo.open(saved.work.id)).id,saved.work.id);
 assert.equal(await ceo.remove(saved.work.id,{key:saved.work.saved.key,state:'temp',revision:1}),true);
});
for(const [c,k] of COMBOS)for(const [author,editor] of [[CEO,STAFF],[STAFF,CEO]])test(`${c} ${k}: 결과 저장본은 팀원 누구나 조회·불러오기·원본 수정·삭제(대표·직원 차등 없음: ${author} 저장 → ${editor} 처리) — 최초 작성자 보존·수정자·시각 기록`,async()=>{
 const {db,user}=world(),{a,out}=sample(c,k),first=user[author],second=user[editor];
 const f=await first.save('final',fin(),a.original,out,t0,undefined,null);assert.equal(f.ok,true);
 // 조회·불러오기
 const list=await second.list();assert.equal(list.length,1);assert.equal(list[0].state,'final');assert.equal(list[0].mine,false);
 assert.equal(list[0].owner_label,db.emails[author]);assert.equal(list[0].edited_at,null);
 const opened=await second.open(f.work.id);assert.equal(opened.saved.key,a.original.key);assert.equal(opened.revision,1);
 // 원본 수정: 새 행이 아니라 기존 행 갱신
 const out2=a.output(edit_draft(a.original,'precaution','Fresh text'));
 const u=await second.save('final',fin({reviewer:'수정 확인자'}),a.original,out2,new Date('2026-12-10T02:00:00Z'),undefined,null,shared_link_of(opened));
 assert.equal(u.ok,true,JSON.stringify(u));assert.equal(u.work.id,f.work.id,'같은 행');assert.equal(u.work.revision,2);assert.equal(db.label_works.length,1,'새 행 없음');
 const row=db.label_works[0];
 assert.equal(row.owner_id,author,'최초 작성자 보존');assert.equal(row.owner_label,db.emails[author]);
 assert.equal(row.edited_by,editor);assert.equal(row.edited_by_label,db.emails[editor]);assert.ok(row.edited_at);assert.equal(row.reviewer,'수정 확인자');
 assert.equal(row.saved.current.draft.rows.find(r=>r.key==='precaution').text,'Fresh text','저장 내용이 갱신됨');
 const seen=await first.list();assert.equal(seen[0].mine,true,'작성자에게는 내 것');assert.equal(seen[0].edited_by_label,db.emails[editor]);assert.equal(seen[0].revision,2);
 // revision 충돌 방지: 처음 본 revision 1로 다시 수정하면 거절, 행은 그대로
 const stale=await first.save('final',fin(),a.original,a.output(edit_draft(a.original,'precaution','Stale')),t0,undefined,null,shared_link_of(opened));
 assert.deepEqual(stale,{ok:false,reason:'conflict'});assert.equal(db.label_works[0].revision,2);
 assert.equal(db.label_works[0].saved.current.draft.rows.find(r=>r.key==='precaution').text,'Fresh text');
 // 최신을 다시 불러와 수정하면 성공(+1)
 const again=await first.open(f.work.id);
 const u2=await first.save('final',fin(),a.original,a.output(edit_draft(a.original,'precaution','Third')),t0,undefined,null,shared_link_of(again));
 assert.equal(u2.ok,true);assert.equal(u2.work.revision,3);assert.equal(db.label_works[0].owner_id,author,'작성자는 끝까지 최초 작성자');assert.equal(db.label_works[0].edited_by,author);
 // 삭제: 팀원 누구나. 오래된 revision으로는 지우지 못하고(충돌), 최신을 본 뒤 지운다
 await assert.rejects(second.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:2}),e=>e instanceof WorkConflictError);
 assert.equal(db.label_works.length,1);
 assert.equal(await second.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:3}),true);assert.equal(db.label_works.length,0);
});
test('결과 저장본 수정 규칙: 이미 지워졌거나 다른 작업 키의 내용이면 거절, 수정은 본인 임시저장을 지우지 않고, 새 행 저장은 기존처럼 임시저장을 정리하며 이력으로 남는다',async()=>{
 const {db,ceo,staff}=world(),{a,out}=sample('sg','unit'),b=sample('fr','unit');
 const f=await ceo.save('final',fin(),a.original,out,t0,undefined,null);
 // 다른 작업 키(다른 수출국·포장)의 저장본으로 덮으려 하면 잘못된 요청
 const wrong=await staff.save('final',fin(),b.a.original,b.out,t0,undefined,null,shared_link_of(f.work));
 assert.deepEqual(wrong,{ok:false,reason:'invalid'});assert.equal(db.label_works[0].revision,1);
 // 12/10: 직원의 같은 키 임시저장(작성 중인 내용)은 결과 저장본을 수정해도 지워지지 않는다(조용한 유실 방지) · 그 임시저장은 계속 이어서 저장할 수 있다(revision 연결 유지)
 const tmp=await staff.save('temp',info,a.original,out,t0,undefined,null);assert.equal(tmp.ok,true);assert.equal(db.label_works.length,2);
 const upd=await staff.save('final',fin(),a.original,out,t0,undefined,null,shared_link_of(f.work));assert.equal(upd.ok,true);
 assert.equal(db.label_works.filter(w=>w.state==='temp').length,1,'임시저장 보존');assert.equal(db.label_works.length,2);
 const tmp2=await staff.save('temp',info,a.original,out,t0,undefined,{id:tmp.work.id,revision:tmp.work.revision});assert.equal(tmp2.ok,true,'기존 임시저장 연결로 이어서 저장 가능');assert.equal(tmp2.work.revision,2);
 // 확인 담당자 없는 수정은 거절
 assert.deepEqual(await staff.save('final',{...info,reviewer:' '},a.original,out,t0,undefined,null,shared_link_of(upd.work)),{ok:false,reason:'invalid'});
 // shared_base 없이 결과 저장하면 새 행(이력 보존, 기존 동작)
 const fresh=await staff.save('final',fin(),a.original,out,t0,undefined,{id:tmp.work.id,revision:tmp2.work.revision});assert.equal(fresh.ok,true);   // 새 결과 저장은 기존 규칙대로 본인 임시저장을 정리(연결된 임시저장 기준 전달)assert.equal(db.label_works.filter(w=>w.state==='final').length,2);
 // 지워진 결과 저장본을 고치려 하면 충돌
 await ceo.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:2});
 assert.deepEqual(await ceo.save('final',fin(),a.original,out,t0,undefined,null,shared_link_of(upd.work)),{ok:false,reason:'conflict'});
});
test('화면 흐름(run_save): 불러온 결과 저장본을 고쳐 저장하면 같은 행이 갱신되고 응답의 임시저장 연결은 비어 있으며, 연결이 없으면 새 결과 저장이다',async()=>{
 const {db,ceo,staff}=world(),{a,out}=sample();
 const f=await ceo.save('final',fin(),a.original,out,t0,undefined,null);
 const args=over=>({repo:staff,in_flight:new Set(),versions:{},loads:{},key:a.original.key,state:'final',info:fin(),base:a.original,output:out,now:t0,area_input:undefined,base_link:null,...over});
 const run=await run_save(args({shared_link:shared_link_of(f.work)}));
 assert.equal(run.kind,'saved');assert.equal(run.work.id,f.work.id);assert.equal(run.link,null);assert.equal(shared_link_of(run.work).revision,2);
 const run2=await run_save(args({}));assert.equal(run2.kind,'saved');assert.notEqual(run2.work.id,f.work.id);assert.equal(db.label_works.filter(w=>w.state==='final').length,2);
 // 임시저장 저장에는 shared_link를 쓰지 않는다
 const t=await run_save(args({state:'temp',shared_link:shared_link_of(f.work)}));assert.equal(t.kind,'saved');assert.equal(t.work.state,'temp');
 // 화면 삭제 흐름: 팀원 누구나 지운다(run_delete)
 const target=(await staff.list()).find(w=>w.id===f.work.id);
 const del=await run_delete(staff,f.work.id,target);assert.equal(del.ok,true);assert.equal(db.label_works.some(w=>w.id===f.work.id),false);
});
test('팀원이 아닌 계정은 결과 저장본도 보지 못하고 저장·수정·삭제 모두 권한 오류/없음으로 거절된다(성공으로 표시하지 않음)',async()=>{
 const {db,ceo,outsider}=world(),{a,out}=sample();
 const f=await ceo.save('final',fin(),a.original,out,t0,undefined,null);
 assert.equal((await outsider.list()).length,0);await assert.rejects(outsider.open(f.work.id),/찾을 수 없습니다/);
 assert.deepEqual(await outsider.save('temp',info,a.original,out,t0,undefined,null),{ok:false,reason:'permission'});
 assert.deepEqual(await outsider.save('final',fin(),a.original,out,t0,undefined,null,shared_link_of(f.work)),{ok:false,reason:'permission'},'수정도 권한 오류');
 assert.equal(await outsider.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:1}),false,'삭제 불가(보이지 않음)');
 assert.equal(db.label_works.length,1);assert.equal(db.label_works[0].revision,1);
 assert.equal(classify_work_error({code:'42501',message:'team member required'}),'permission');
 assert.equal(classify_work_error({code:'42501',message:'login required'}),'not_signed_in');
});
test('로그아웃 상태는 아무것도 보지 못하고 쓰지 못한다(저장·수정 함수 모두)',async()=>{
 const {db,ceo}=world(),{a,out}=sample();
 await ceo.save('final',fin(),a.original,out,t0,undefined,null);
 const anon=db.client(null);const r=await anon.from('label_works').select('id');assert.equal(r.error?.code,'42501');
 assert.equal((await anon.rpc('label_work_save',{p_owner_id:CEO,p_state:'temp'})).error?.code,'42501');
 assert.equal((await anon.rpc('label_work_update_final',{p_work_id:db.label_works[0].id,p_base_revision:1,p_reviewer:'x',p_saved:{}})).error?.code,'42501');
});
test('SQL(정식 마이그레이션) 권한 규칙: 임시저장 본인만, 결과 저장본은 팀원이 조회·삭제·함수로 수정, 직접 수정·추가 권한 없음, 최초 작성자 보존·수정자 기록·revision 충돌, 공용 사업자는 건드리지 않음',()=>{
 for(const t of ['create or replace function public.is_eyum_member()',
  "create policy label_works_own_select on public.label_works for select to authenticated using (owner_id = auth.uid() and state = 'temp');",
  "create policy label_works_team_final_select on public.label_works for select to authenticated using (state = 'final' and (select public.is_eyum_member()));",
  "create policy label_works_own_delete on public.label_works for delete to authenticated using (owner_id = auth.uid() and state = 'temp');",
  "create policy label_works_team_final_delete on public.label_works for delete to authenticated using (state = 'final' and (select public.is_eyum_member()));",
  'grant select, delete on public.label_works to authenticated;','revoke all on public.label_works from anon, authenticated;',
  "if not public.is_eyum_member() then raise exception 'team member required' using errcode = '42501'; end if;",
  'create or replace function public.label_work_update_final(p_work_id uuid, p_base_revision integer, p_reviewer text, p_saved jsonb)',
  "select * into v_row from public.label_works w where w.id = p_work_id and w.state = 'final' for update;",
  "if v_row.revision is distinct from p_base_revision then raise exception 'revision conflict' using errcode = '40001'; end if;",
  'edited_by = auth.uid()','edited_at = now()','revision = w.revision + 1',
  'add column if not exists edited_by uuid','add column if not exists edited_by_label text','add column if not exists edited_at timestamptz',
  'grant execute on function public.label_work_update_final(uuid, integer, text, jsonb) to authenticated;',
  "p_owner_id is distinct from auth.uid()",'where w.owner_id = auth.uid() and w.label_key = p_label_key and w.state = \'temp\' for update'])assert.ok(sql.includes(t),t);
 assert.ok(!/create policy [^;]* for (insert|update|all)/i.test(sql)&&!/grant\s+[^;]*(insert|update|all)[^;]*on\s+(table\s+)?public\.label_works/i.test(sql),'직접 수정·추가 권한 없음(표에 대한 insert·update grant 없음)');
 assert.ok(!/service_role/i.test(sql)&&!/grant[^;]*to (anon|public)/i.test(sql));
 assert.ok(!/label_local_parties|organization_members|label_is_org_member/.test(sql.split('\n').map(l=>l.replace(/--.*$/,'')).join('\n')),'공용 사업자 권한은 이 마이그레이션에서 바꾸지 않음(별도 협의)');
 // 결과 저장본 수정 함수: 최초 작성자(owner_id·owner_label)와 생성 시각은 SET 절에 없다
 const upd=sql.slice(sql.indexOf('create or replace function public.label_work_update_final'));
 const set_clause=/update public\.label_works w set([\s\S]*?)where w\.id = v_row\.id/.exec(upd)[1];
 assert.ok(!/owner_id|owner_label|created_at/.test(set_clause),'최초 작성자·생성 시각 보존: '+set_clause);
 // 저장 함수(label_work_save)는 본인 임시저장 외의 행을 고치거나 지우지 않는다
 const save_fn=sql.slice(sql.indexOf('create or replace function public.label_work_save'),sql.indexOf('revoke all on function public.label_work_save'));
 for(const m of save_fn.matchAll(/(update public\.label_works[\s\S]*?where [^;]*;|delete from public\.label_works[\s\S]*?;)/g))assert.ok(m[0].includes('v_temp.id'),m[0]);
 // 12/10: 수정 함수는 어떤 행도 지우지 않는다(본인 임시저장 유실 방지)
 assert.ok(!/delete from/i.test(upd.split('\n').map(l=>l.replace(/--.*$/,'')).join('\n')),'수정 함수에 delete 없음');
});
test('화면 연결(소스): 결과 저장본 삭제 확인 문구, 모든 결과 저장본에 [지우기], 수정 기준(shared_links) 유지, 작성자·수정자 표시, 임시저장 목록은 본인 행만',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('삭제하면 모든 팀원의 목록에서 사라집니다. 삭제하시겠습니까?'));
 assert.ok(ws.includes("target?.state==='final'?'삭제하면 모든 팀원의 목록에서 사라집니다. 삭제하시겠습니까?':'이 저장 기록을 계정에서 지울까요?'"),'결과 저장본에만 새 문구, 임시저장은 기존 문구');
 assert.ok(!ws.includes('w.mine!==false&&<button')&&ws.includes('onClick={()=>delete_work(w.id)}>지우기</button>'),'모든 목록 행에 지우기');
 assert.ok(ws.includes('shared_link:shared_links[k]??null')&&ws.includes('shared_link_of(work)')&&ws.includes("if(state==='final')set_shared_links("));
 assert.ok(ws.includes('if(!updates_shared)set_links('),'결과 저장본 수정 때 임시저장 연결 유지');
 assert.ok(ws.includes('최초 저장')&&ws.includes('수정 ')&&ws.includes('edited_by_label'));
 const repo=src('services/supabase_work_repository.ts');
 assert.ok(repo.includes(".eq('owner_id', user_id)")&&repo.includes("'label_work_update_final'"),'임시저장 조회는 본인 조건 · 수정은 전용 함수');
 assert.ok(!repo.includes('WorkNotOwnerError'),'12/9의 "타인 결과 저장본 삭제 차단" 코드 제거');
});
