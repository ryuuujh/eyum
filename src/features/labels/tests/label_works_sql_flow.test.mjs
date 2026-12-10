// 12/8 발견 사항 27·28: db_draft/label_works.sql의 label_work_save 제어 흐름 "구조" 검증.
// ★ 이것은 PostgreSQL 실행이 아니다. 이 환경에는 격리된 PostgreSQL/PGlite가 없어(설치·DB 구성은 하지 않음) SQL 텍스트를 읽어 if/return 흐름만 따라가 본 구조 검사다.
//   실제 PL/pgSQL 동작(제약조건·RLS·권한·반환값)은 유정현·채주현의 격리 DB 검증이 필요하다. 모의 Supabase(fake_supabase.mjs)도 JS로 옮긴 규칙이라 PL/pgSQL 제어 흐름을 검증하지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sql=readFileSync(new URL('../../../../supabase/migrations/20261209000200_label_works_team_share.sql',import.meta.url),'utf8');   // 12/9: 정식 마이그레이션(예전 db_draft/label_works.sql 대체)
function body_of(text){
 const start=text.indexOf('create or replace function public.label_work_save');
 const fn=text.slice(start,text.indexOf('revoke all on function public.label_work_save'));
 const from=fn.indexOf('\nbegin\n')+'\nbegin\n'.length,to=fn.lastIndexOf('end $$;');
 return fn.slice(from,to);
}
// 문장 조각 → if/elsif/end if 트리
function parse(body){
 const pieces=body.split('\n').map(l=>l.replace(/--.*$/,'')).join(' ').split(';').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
 const root={body:[]},stack=[root];
 const top=()=>stack[stack.length-1];
 // 한 조각 안에 "if A then if B then 문장"처럼 이어진 머리말이 있으면 차례로 푼다
 const feed=piece=>{
  let m;
  if(!piece)return;
  if((m=/^if (.*?) then ?(.*)$/.exec(piece))){const node={type:'if',branches:[{cond:m[1],body:[]}]};top().body.push(node);stack.push({node,body:node.branches[0].body});feed(m[2]);}
  else if((m=/^elsif (.*?) then ?(.*)$/.exec(piece))){const node=top().node,branch={cond:m[1],body:[]};node.branches.push(branch);top().body=branch.body;feed(m[2]);}
  else if(piece==='end if'){stack.pop();}
  else top().body.push({type:'stmt',text:piece});
 };
 pieces.forEach(feed);
 return root.body;
}
const holds=(cond,env)=>/p_state = 'temp'/.test(cond)?env.state==='temp':cond==='found'?env.found:cond.includes('(p_base_work_id is null) <> (p_base_revision is null)')?Boolean(env.half):cond.includes('p_base_work_id is distinct from v_temp.id')?Boolean(env.mismatch):cond.includes('p_base_work_id is not null or p_base_revision is not null')?Boolean(env.base_given):false;   // 그 밖의 조건(검증 거절)은 통과한 정상 입력으로 본다
function run(nodes,env,log){
 for(const n of nodes){
  if(n.type==='if'){const hit=n.branches.find(b=>holds(b.cond,env));if(hit&&run(hit.body,env,log))return true;continue;}
  const t=n.text;
  if(/^return query/.test(t)){log.push('return_query');}
  else if(t==='return'){log.push('return');return true;}
  else if(/^raise exception/.test(t)){log.push('raise');return true;}
  else if(/^update public\.label_works/.test(t))log.push('update');
  else if(/^delete from public\.label_works/.test(t))log.push('delete');
  else if(/^insert into public\.label_works/.test(t))log.push(/'final'/.test(t)?'insert_final':'insert_temp');
 }
 return false;
}
const flow=(text,state,found,extra={})=>{const log=[];run(parse(body_of(text)),{state,found,...extra},log);return log;};

test('수정 후 흐름: 신규 임시저장은 임시 행만 만들고 끝나며, 임시저장 덮어쓰기는 갱신만 하고 끝난다(최종 저장 분기·추가 INSERT로 내려가지 않음)',()=>{
 assert.deepEqual(flow(sql,'temp',false),['insert_temp','return_query','return'],'신규 임시저장');
 assert.deepEqual(flow(sql,'temp',true),['update','return_query','return'],'임시저장 덮어쓰기');
});
test('수정 후 흐름: 최종 저장은 기존 임시저장을 정리하고(있을 때) 최종 행을 새로 남긴 뒤 반환한다(기존 동작 유지)',()=>{
 assert.deepEqual(flow(sql,'final',true),['delete','insert_final','return_query']);
 assert.deepEqual(flow(sql,'final',false),['insert_final','return_query']);
});
test('수정 전(RETURN 두 줄 제거) 구조를 재현하면 유정현 씨 보고와 같은 오류 경로로 내려간다: 덮어쓰기 → 추가 임시 INSERT(23505), 신규 → 최종 INSERT(23514)',()=>{
 const before=sql.split('\n').filter(l=>!/^\s*return;\s*(--.*)?$/.test(l)).join('\n');
 const overwrite=flow(before,'temp',true);
 assert.ok(overwrite.indexOf('insert_temp')>overwrite.indexOf('update'),'덮어쓴 뒤 추가 임시저장 INSERT가 이어 실행됨(고유 제약 23505 경로): '+overwrite.join());
 const fresh=flow(before,'temp',false);
 assert.ok(fresh.includes('insert_final')&&fresh.indexOf('insert_final')>fresh.indexOf('insert_temp'),'신규 임시저장 뒤 최종 저장 INSERT(reviewer 필수, 23514 경로)가 이어 실행됨: '+fresh.join());
 assert.ok(!flow(sql,'temp',true).includes('insert_temp')&&!flow(sql,'temp',false).includes('insert_final'),'수정본에는 그 경로가 없음');
});
test('변경 범위: RETURN 두 줄만 추가했고 반환 컬럼·함수 인터페이스·권한·충돌·소유자·고유 제약·RLS는 그대로다(완화 없음)',()=>{
 assert.equal(sql.split('\n').filter(l=>/^\s*return;/.test(l)).length,2);
 for(const t of ['returns table (id uuid, revision integer)','p_owner_id uuid, p_state text, p_label_key text, p_product_code text, p_product_name text, p_country_code text, p_pack text, p_reviewer text, p_saved jsonb, p_base_work_id uuid, p_base_revision integer',
  'language plpgsql security definer set search_path = pg_catalog, public',"if p_owner_id is distinct from auth.uid() then raise exception 'owner mismatch' using errcode = '42501'","errcode = '40001'",
  'create unique index if not exists label_works_one_temp on public.label_works (owner_id, label_key) where state = \'temp\'','constraint label_works_final_reviewer check (state <> \'final\' or reviewer is not null)',
  'alter table public.label_works enable row level security','revoke all on public.label_works from anon, authenticated;','grant select, delete on public.label_works to authenticated;',
  'create policy label_works_own_select','create policy label_works_own_delete',
  'revoke all on function public.label_work_save(uuid, text, text, text, text, text, text, text, jsonb, uuid, integer) from public, anon;','to authenticated;','작성만 했고 어떤 환경에도 적용하지 않았다'])assert.ok(sql.includes(t),t);
 assert.ok(!/service_role/i.test(sql)&&!/create policy [^;]* for (insert|update)/.test(sql)&&!/grant[^;]*to (anon|public)/i.test(sql));
 const save_fn=sql.slice(sql.indexOf('create or replace function public.label_work_save'),sql.indexOf('revoke all on function public.label_work_save'));
 assert.equal((save_fn.match(/errcode = '40001'/g)??[]).length,2,'label_work_save의 충돌 검사 2곳 유지(결과 저장본 수정 함수는 별도 · 12/10)');
});
test('앱 쪽 RPC 호출 인터페이스는 그대로다(인자 이름·반환 형태): 저장소 코드와 함수 서명이 맞는다',()=>{
 const repo=readFileSync(new URL('../services/supabase_work_repository.ts',import.meta.url),'utf8');
 for(const a of ['p_owner_id','p_state','p_label_key','p_product_code','p_product_name','p_country_code','p_pack','p_reviewer','p_saved','p_base_work_id','p_base_revision'])assert.ok(repo.includes(a)&&sql.includes(a),a);
});

// ───── 12/8 발견 사항 39: 임시저장 ID + revision 동시 검증(구조 검사) ─────
test('39 SQL 흐름: 연결된 임시저장이 있는데 ID·revision이 다르면 아무 쓰기 없이 충돌(raise), 없는데 base가 있어도 충돌, ID만/revision만이면 잘못된 요청 — 어떤 경우에도 UPDATE·INSERT·DELETE가 실행되지 않는다',()=>{
 for(const state of ['temp','final']){
  assert.deepEqual(flow(sql,state,true,{mismatch:true}),['raise'],`${state}: 지금 임시저장과 ID·revision이 다름(오래된 화면·새 초안)`);
  assert.deepEqual(flow(sql,state,false,{base_given:true}),['raise'],`${state}: 임시저장이 없는데 base가 있음(이미 최종 저장·삭제됨)`);
  assert.deepEqual(flow(sql,state,true,{half:true}),['raise'],`${state}: ID와 revision 중 하나만 전달`);
  assert.deepEqual(flow(sql,state,false,{half:true}),['raise']);
 }
 // 정상 경로는 그대로(위 흐름 테스트와 같은 결과)
 assert.deepEqual(flow(sql,'temp',true),['update','return_query','return']);assert.deepEqual(flow(sql,'temp',false),['insert_temp','return_query','return']);
});
test('39 SQL 검증 조건(문자열): ID와 revision을 함께 비교하고, 하나만 오면 22023, 충돌은 40001, 임시저장 행은 FOR UPDATE로 잠그고 소유자·작업 키로만 찾는다',()=>{
 const body=body_of(sql);
 for(const t of ["if (p_base_work_id is null) <> (p_base_revision is null) then raise exception 'invalid base' using errcode = '22023'",
  "w.owner_id = auth.uid() and w.label_key = p_label_key and w.state = 'temp' for update",
  "if p_base_work_id is distinct from v_temp.id or p_base_revision is distinct from v_temp.revision then raise exception 'revision conflict' using errcode = '40001'",
  "elsif p_base_work_id is not null or p_base_revision is not null then"])assert.ok(body.includes(t),t);
 // 검증은 첫 쓰기(update·insert·delete)보다 앞에 있다
 const first_write=Math.min(...['update public.label_works','insert into public.label_works','delete from public.label_works'].map(w=>body.indexOf(w)));
 assert.ok(body.indexOf('p_base_work_id is distinct from v_temp.id')<first_write&&body.indexOf("'invalid base'")<body.indexOf('for update'));
 // 임시저장 ID를 어디서도 클라이언트 값으로 신뢰해 쓰지 않는다: 갱신·삭제 대상은 서버가 찾은 v_temp.id
 assert.ok(body.includes('where w.id = v_temp.id')&&!/where w\.id = p_base_work_id/.test(body));
});
test('39 RPC 서명 전환: 이전 10인자 함수를 먼저 지우고(오버로드로 남아 revision만 검사하는 옛 함수가 호출되는 것을 막음) 새 11인자 함수 하나만 만들며 REVOKE·GRANT 서명이 새 서명과 일치한다. 앱은 옛 서명으로 되돌아가 호출하지 않는다',()=>{
 const old_sig='uuid, text, text, text, text, text, text, text, jsonb, integer',new_sig='uuid, text, text, text, text, text, text, text, jsonb, uuid, integer';
 const drop='drop function if exists public.label_work_save('+old_sig+');';
 assert.ok(sql.includes(drop)&&sql.indexOf(drop)<sql.indexOf('create or replace function public.label_work_save('),'이전 서명 제거가 새 함수 생성보다 앞');
 assert.equal((sql.match(/create or replace function public\.label_work_save\(/g)??[]).length,1,'함수 정의는 하나');
 assert.ok(sql.includes('revoke all on function public.label_work_save('+new_sig+') from public, anon;')&&sql.includes('grant execute on function public.label_work_save('+new_sig+') to authenticated;'));
 assert.ok(!sql.includes('label_work_save('+old_sig+') from')&&!sql.includes('label_work_save('+old_sig+') to'),'이전 서명에 권한을 주지 않음');
 // 앱 호출 인자 = 함수 인자(이름·순서와 무관하게 이름으로 호출되므로 같은 이름 집합)
 const header=sql.slice(sql.indexOf('create or replace function public.label_work_save('),sql.indexOf('returns table'));
 const sql_args=[...header.matchAll(/(p_[a-z_]+) [a-z]+/g)].map(m=>m[1]).sort();
 const repo=readFileSync(new URL('../services/supabase_work_repository.ts',import.meta.url),'utf8');
 const call_start=repo.indexOf("client.rpc('label_work_save'"),call=repo.slice(call_start,repo.indexOf('if (error)',call_start));
 const app_args=[...call.matchAll(/(p_[a-z_]+):/g)].map(m=>m[1]).sort();
 assert.deepEqual(app_args,sql_args,'앱 RPC 인자와 SQL 함수 인자 일치');
 assert.ok(!/label_work_save_v1|p_base_revision: base_revision|fallback/i.test(repo),'옛 서명으로 재호출하는 호환 경로 없음');
});
test('39 기존 보호 유지: RETURN 두 줄·소유자 확인·고유 제약·RLS·정책·인증 확인이 그대로이고 이전 단계(27·28·29) 구조가 유지된다',()=>{
 assert.equal(sql.split('\n').filter(l=>/^\s*return;/.test(l)).length,2);
 for(const t of ["if auth.uid() is null then raise exception 'login required' using errcode = '42501'","if p_owner_id is distinct from auth.uid() then raise exception 'owner mismatch' using errcode = '42501'",
  'alter table public.label_works enable row level security','create policy label_works_own_select','create policy label_works_own_delete','label_works_one_temp','label_works_final_reviewer'])assert.ok(sql.includes(t),t);
});
