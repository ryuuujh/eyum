// 테스트 전용 모의 Supabase(모의 DB). 실제 공유 DB가 아니다 — db_draft/*.sql이 실행되지 않은 상태에서 저장소 코드의 동작(계정별·기업별 분리, 충돌, 오류 처리)을 검증하기 위한 메모리 구현이다.
// 같은 `db`를 여러 client(= 여러 PC·브라우저)가 공유하고 client마다 로그인 세션이 따로 있다. SQL 초안의 규칙(RLS·검사·함수)을 JS로 옮겼으므로 SQL 자체의 실제 검증은 DB 적용 이후 남는다.
import {party_fingerprint} from '../../services/local_party_store.ts';
import {eligible_local_party} from '../../services/label_output.ts';
import {is_iso_country} from '../../services/country_codes.ts';

export function create_fake_db(){
 let seq=0;const uid=()=>`00000000-0000-4000-8000-${String(++seq).padStart(12,'0')}`;
 const db={label_works:[],label_local_parties:[],label_law_confirms:[],law_deployed:true,members:[],calls:[],now:()=>new Date().toISOString(),inject:null,seq:()=>uid()};
 // 구성원 표(DB 관리자만 채움)
 db.add_member=(org_id,user_id,status='active')=>db.members.push({org_id,user_id,status});
 // 12/9: 팀원 판별(is_eyum_member) 모의 — 기본은 모두 팀원이고, set_non_member로 비팀원을 만든다. 작성자 표시(owner_label)는 로그인 계정 이메일(set_email)로 서버가 채운다.
 db.non_members=new Set();db.emails={};
 db.set_non_member=(user_id,on=true)=>{if(on)db.non_members.add(user_id);else db.non_members.delete(user_id);};
 db.set_email=(user_id,email)=>{db.emails[user_id]=email;};
 const is_member=user_=>!db.non_members.has(user_);
 const orgs_of=uid_=>db.members.filter(m=>m.user_id===uid_&&m.status==='active').map(m=>m.org_id);
 const err=(code,message)=>({code,message});
 const project=(rows,cols)=>{const list=cols.split(',').map(s=>s.trim());return rows.map(r=>Object.fromEntries(list.map(c=>[c,structuredClone(r[c])])));};
 db.client=(initial_user=null)=>{
  const state={user:initial_user};
  const session=()=>state.user?{user:{id:state.user}}:null;
  const fail=async(op)=>{if(db.inject){const e=await db.inject(op,state.user);if(e)return e;}return null;};
  function rpc(name,args){return (async()=>{
   db.calls.push({name,args:structuredClone(args),user:state.user});
   const injected=await fail({kind:'rpc',name,args});if(injected)return {data:null,error:injected};
   const me=state.user;
   // 12/10 SQL(label_work_update_final) 모사: 팀원이면 누가 처음 저장한 결과 저장본이든 갱신(최초 작성자 보존·수정자·수정 시각 기록·revision 충돌 검사).
   // 2026-12-10 SQL(label_law_confirm_save) 모사: 로그인·팀원 확인, 나라·이름·기준 검사, 확인 시각·계정은 서버가 정한다. 표 미적용(law_deployed=false)이면 함수도 없다.
   if(name==='label_law_confirm_save'){
    if(!db.law_deployed)return {data:null,error:err('PGRST202','Could not find the function public.label_law_confirm_save(p_baseline, p_country_code, p_name) in the schema cache')};
    if(!me)return {data:null,error:err('42501','login required')};
    if(!is_member(me))return {data:null,error:err('42501','team member required')};
    const cc=String(args.p_country_code??'').toUpperCase(),nm=String(args.p_name??'').trim(),bl=String(args.p_baseline??'');
    if(!['SG','FR'].includes(cc))return {data:null,error:err('22023','invalid country')};
    if(nm.length<1||nm.length>100)return {data:null,error:err('22023','invalid name')};
    if(bl.length<1||bl.length>100)return {data:null,error:err('22023','invalid baseline')};
    const row={id:uid(),country_code:cc,confirmed_name:nm,baseline:bl,confirmed_by:me,confirmed_by_label:db.emails[me]??null,confirmed_at:db.now()};
    db.label_law_confirms.push(row);return {data:[{id:row.id,confirmed_at:row.confirmed_at}],error:null};
   }
   if(name==='label_work_update_final'){
    if(!me)return {data:null,error:err('42501','login required')};
    if(!is_member(me))return {data:null,error:err('42501','team member required')};
    if(args.p_work_id==null||args.p_base_revision==null)return {data:null,error:err('22023','invalid base')};
    if(!String(args.p_reviewer??'').trim()||String(args.p_reviewer).trim().length>100)return {data:null,error:err('22023','reviewer required')};
    const row=db.label_works.find(w=>w.id===args.p_work_id&&w.state==='final');
    if(!row)return {data:null,error:err('40001','revision conflict')};
    if(row.revision!==args.p_base_revision)return {data:null,error:err('40001','revision conflict')};
    const sv=args.p_saved;
    if(!sv||typeof sv!=='object'||sv.key!==row.label_key||String(sv.schema_version)!=='1'||sv.current?.legal_approval!==false||sv.current?.print_ready!==false)return {data:null,error:err('22023','key mismatch')};
    Object.assign(row,{saved:structuredClone(sv),reviewer:String(args.p_reviewer).trim(),edited_by:me,edited_by_label:db.emails[me]??null,edited_at:db.now(),revision:row.revision+1,saved_at:db.now()});
    // 12/10: 수정한 사람 본인의 임시저장은 지우지 않는다(SQL과 동일).
    return {data:[{id:row.id,revision:row.revision}],error:null};
   }
   if(name==='label_work_save'){
    if(!me)return {data:null,error:err('42501','login required')};
    if(!is_member(me))return {data:null,error:err('42501','team member required')};   // 12/9: SQL과 같은 팀원 기준
    if(args.p_owner_id!==me)return {data:null,error:err('42501','owner mismatch')};
    if(!['temp','final'].includes(args.p_state))return {data:null,error:err('22023','invalid state')};
    let key;try{key=JSON.parse(args.p_label_key);}catch{return {data:null,error:err('22023','invalid key')};}
    const saved=args.p_saved;
    if(!Array.isArray(key)||key.length!==4||key[1]!==args.p_product_code||String(key[2]).toLowerCase()!==String(args.p_country_code).toLowerCase()||key[3]!==args.p_pack||saved?.key!==args.p_label_key||String(saved?.schema_version)!=='1'||saved?.current?.legal_approval!==false||saved?.current?.print_ready!==false)return {data:null,error:err('22023','key mismatch')};
    if(args.p_state==='final'&&!String(args.p_reviewer??'').trim())return {data:null,error:err('23514','final needs reviewer')};
    // 12/8(발견 사항 39): SQL(label_work_save)과 같은 규칙 — 임시저장 ID와 revision을 함께 보내야 하고(둘 중 하나만 있으면 22023), 이 계정의 이 작업 키의 지금 임시저장과 둘 다 같을 때만 덮어쓴다. 없는 ID·최종 저장 이력 ID·다른 작업 키·다른 계정의 ID는 모두 같은 충돌(40001)이다. 이것은 JS로 옮긴 규칙이며 PL/pgSQL 실행이 아니다.
    const has_id=args.p_base_work_id!==null&&args.p_base_work_id!==undefined,has_rev=args.p_base_revision!==null&&args.p_base_revision!==undefined;
    if(has_id!==has_rev)return {data:null,error:err('22023','invalid base')};
    const temp=db.label_works.find(w=>w.owner_id===me&&w.label_key===args.p_label_key&&w.state==='temp');
    if(temp){if(args.p_base_work_id!==temp.id||args.p_base_revision!==temp.revision)return {data:null,error:err('40001','revision conflict')};}
    else if(has_id||has_rev)return {data:null,error:err('40001','revision conflict')};
    const common={owner_id:me,owner_label:db.emails[me]??null,label_key:args.p_label_key,product_code:args.p_product_code,product_name:args.p_product_name,country_code:args.p_country_code.toUpperCase(),pack:args.p_pack,saved:structuredClone(saved)};
    if(args.p_state==='temp'){
     // 임시저장 고유 제약(label_works_one_temp) 모의: 확인 뒤 INSERT 사이에 다른 창이 같은 키의 임시저장을 먼저 넣은 경쟁을 시험용 훅으로 재현한다(실제 PostgreSQL 동시 실행이 아님).
     if(!temp&&db.before_insert)db.before_insert(me,args.p_label_key);
     if(!temp&&db.label_works.some(w=>w.owner_id===me&&w.label_key===args.p_label_key&&w.state==='temp'))return {data:null,error:{code:'23505',message:'duplicate key value violates unique constraint "label_works_one_temp"',details:'Key (owner_id, label_key) already exists.'}};
     if(temp){Object.assign(temp,{saved:common.saved,product_name:args.p_product_name,reviewer:null,owner_label:common.owner_label,revision:temp.revision+1,saved_at:db.now()});return {data:[{id:temp.id,revision:temp.revision}],error:null};}
     const row={id:uid(),...common,state:'temp',reviewer:null,revision:1,saved_at:db.now()};db.label_works.push(row);return {data:[{id:row.id,revision:1}],error:null};
    }
    if(temp)db.label_works.splice(db.label_works.indexOf(temp),1);
    const row={id:uid(),...common,state:'final',reviewer:String(args.p_reviewer).trim(),revision:1,saved_at:db.now()};db.label_works.push(row);return {data:[{id:row.id,revision:1}],error:null};
   }
   if(name==='label_party_use'){
    if(!me)return {data:null,error:err('42501','login required')};
    if(args.p_owner_id!==me)return {data:null,error:err('42501','owner mismatch')};
    const orgs=orgs_of(me);if(orgs.length!==1)return {data:null,error:err('42501','organization membership required')};
    const lc=String(args.p_label_country).toLowerCase();
    const party={name:{value:String(args.p_name).trim(),confirmed:true},address:{value:String(args.p_address).trim(),confirmed:true},country:String(args.p_country_code).trim().toUpperCase()};
    if(!['fr','sg'].includes(lc)||!is_iso_country(party.country)||!eligible_local_party(lc,party)||!party.name.value||!party.address.value)return {data:null,error:err('23514','check violation')};
    const fp=party_fingerprint(lc,{name:party.name.value,address:party.address.value,country_code:party.country});   // 지문은 DB(서버)가 만든다 — 클라이언트가 보낸 값은 없다
    const org=orgs[0];const hit=db.label_local_parties.find(p=>p.org_id===org&&p.label_country===lc.toUpperCase()&&p.fingerprint===fp);
    if(hit){hit.last_used_at=db.now();hit.last_used_by=me;hit.use_count+=1;return {data:[{id:hit.id,created:false}],error:null};}
    const role=['importer','food_business_operator','distributor','agent'].includes(args.p_role)&&!(args.p_role==='food_business_operator'&&lc!=='fr')&&!(['distributor','agent'].includes(args.p_role)&&lc!=='sg')?args.p_role:'';
    const row={id:uid(),org_id:org,label_country:lc.toUpperCase(),country_code:party.country,default_role:role,name:party.name.value,address:party.address.value,fingerprint:fp,created_by:me,updated_by:me,last_used_by:me,use_count:1,created_at:db.now(),updated_at:db.now(),last_used_at:db.now()};
    db.label_local_parties.push(row);return {data:[{id:row.id,created:true}],error:null};
   }
   return {data:null,error:err('42883','function does not exist')};
  })();}
  function from(table){
   const q={cols:'*',filters:[],orders:[],range_:null,limit_n:null,op:'select',want_rows:false};
   const rows_visible=()=>{
    const me=state.user;
    if(!me)return null;
    // 12/9 RLS 모의: 본인 행(임시저장·결과 저장) + 팀원이 보는 모든 결과 저장본(state final). 임시저장은 본인만.
    if(table==='label_works')return db.label_works.filter(w=>(w.owner_id===me&&w.state==='temp')||(w.state==='final'&&is_member(me)));   // 12/10: 본인 임시저장 + 팀원이 보는 결과 저장본(작성자 본인도 현재 팀원일 때만)
    if(table==='label_local_parties'){const orgs=orgs_of(me);return db.label_local_parties.filter(p=>orgs.includes(p.org_id));}
    if(table==='label_law_confirms')return is_member(me)?db.label_law_confirms:[];   // 2026-12-10 RLS 모의: 현재 팀원만 조회(비팀원은 빈 목록)
    return [];
   };
   async function run(){
    const injected=await fail({kind:'from',table,op:q.op});if(injected)return {data:null,error:injected};
    if(table==='label_law_confirms'&&!db.law_deployed)return {data:null,error:err('PGRST205',"Could not find the table 'public.label_law_confirms' in the schema cache")};
    const visible=rows_visible();if(visible===null)return {data:null,error:err('42501','permission denied')};
    let rows=visible.filter(r=>q.filters.every(([c,v])=>r[c]===v));
    if(q.op==='delete'){
     if(table!=='label_works')return {data:null,error:err('42501','permission denied')};   // 공용 사업자는 삭제 권한 없음
     rows=rows.filter(r=>(r.owner_id===state.user&&r.state==='temp')||(r.state==='final'&&is_member(state.user)));   // 12/10 RLS 삭제 정책: 본인 행 + 팀원이 결과 저장본(타인의 임시저장은 보이지도 않음)
     for(const r of rows)db.label_works.splice(db.label_works.indexOf(r),1);
     return {data:q.want_rows?rows.map(r=>({id:r.id})):null,error:null};
    }
    if(q.orders.length)rows=[...rows].sort((a,b)=>{for(const o of q.orders){const d=(a[o.col]<b[o.col]?-1:a[o.col]>b[o.col]?1:0)*(o.ascending?1:-1);if(d)return d;}return 0;});
    if(q.range_)rows=rows.slice(q.range_[0],q.range_[1]+1);
    if(q.limit_n!==null)rows=rows.slice(0,q.limit_n);
    return {data:project(rows,q.cols==='*'?Object.keys(rows[0]??{}).join(','):q.cols),error:null};
   }
   const b={select(cols='*'){if(q.op==='delete'){q.want_rows=true;}else q.cols=cols;return b;},eq(c,v){q.filters.push([c,v]);return b;},order(col,o){q.orders.push({col,ascending:o?.ascending!==false});return b;},range(a,z){q.range_=[a,z];return b;},limit(n){q.limit_n=n;return b;},
    delete(){q.op='delete';return b;},
    async maybeSingle(){const r=await run();if(r.error)return r;if(r.data.length>1)return {data:null,error:err('PGRST116','multiple rows')};return {data:r.data[0]??null,error:null};},
    async single(){const r=await b.maybeSingle();if(!r.error&&!r.data)return {data:null,error:err('PGRST116','no rows')};return r;},
    then(resolve,reject){return run().then(resolve,reject);}};
   return b;
  }
  const listeners=[];const emit=(event)=>{for(const cb of [...listeners])cb(event,session());};
  return {auth:{getSession:async()=>({data:{session:session()}}),onAuthStateChange:(cb)=>{listeners.push(cb);return {data:{subscription:{unsubscribe(){listeners.splice(listeners.indexOf(cb),1);}}}};}},from,rpc,sign_in:id=>{state.user=id;emit('SIGNED_IN');},sign_out:()=>{state.user=null;emit('SIGNED_OUT');},current:()=>state.user};
 };
 return db;
}
