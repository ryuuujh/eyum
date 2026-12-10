// 12/7 HOME 후속 안정성(발견 사항 17~19): 조회 종료 시 인증 오류 · 마지막 재조회 중 변경 경쟁 · 정확히 1만 건 경계. 독립된 모의 클라이언트·가상 데이터만 사용(실제 DB·계정 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import {create_home_bridge,HomeWorkError} from '../home_work_items.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
const deferred=()=>{let res,rej;const p=new Promise((a,b)=>{res=a;rej=b;});return {p,res,rej};};
const tick=()=>new Promise(r=>setImmediate(r));
const key=(code,c='sg',pack='unit')=>JSON.stringify([`item-${code}`,code,c,pack]);
const sum=(code,{state='temp',at='2026-12-07T01:00:00.000Z'}={})=>({id:`${code}-${state}`,state,reviewer:state==='final'?'확인자':null,product_code:code,product_name:`제품 ${code}`,key:key(code),country:'sg',pack:'unit',saved_at:at});
const names=b=>b.list().map(i=>i.product_name);
// getSession을 호출 순서대로 제어하는 클라이언트: script[n]이 n번째 호출의 결과(값·함수·Promise)
function client_with(script,user='user-a'){let n=0;const listeners=[];let current=user;
 return {client:{auth:{getSession:()=>{const s=script[n++];if(typeof s==='function')return s();return Promise.resolve(s??{data:{session:current?{user:{id:current}}:null}}); },onAuthStateChange:cb=>{listeners.push(cb);}}},
  switch_to(u){current=u;for(const cb of listeners)cb(u?'SIGNED_IN':'SIGNED_OUT',u?{user:{id:u}}:null);},calls:()=>n};}
const ok=u=>({data:{session:u?{user:{id:u}}:null}});
function bridge_of(client,list_in_progress){return create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>{throw new Error('localStorage 대체 금지');},get_client:async()=>client,list_in_progress});}

test('17-1·2 조회 종료 시점 getSession의 반환 error·예외는 비로그인이 아니라 인증 조회 실패(auth_unavailable)이며 정상 캐시를 지우지 않는다',async()=>{
 for(const second of [{data:{session:null},error:{message:'jwt secret xyz'}},()=>Promise.reject(new Error('token abc'))]){
  const c=client_with([ok('user-a'),ok('user-a'),ok('user-a'),second]);   // 1차 refresh: 정상 → 2차 refresh의 두 번째 getSession(4번째 호출)이 실패
  const b=bridge_of(c.client,async()=>[sum('c1')]);await b.refresh();assert.deepEqual(names(b),['제품 c1']);
  await assert.rejects(()=>b.refresh(),e=>e instanceof HomeWorkError&&e.code==='auth_unavailable'&&!/secret|xyz|token|abc|user-a/.test(e.message));
  assert.deepEqual(names(b),['제품 c1'],'인증 오류가 같은 계정의 정상 캐시를 지우거나 빈 목록으로 확정하지 않음');
 }
});
test('17-3 정상 비로그인·로그아웃과 인증 실패의 구분: error 없는 null 세션은 빈 배열(캐시 제거), error 있는 null 세션은 오류',async()=>{
 const c1=client_with([ok(null)]);const b1=bridge_of(c1.client,async()=>[sum('c1')]);assert.deepEqual(await b1.refresh(),[]);
 const c2=client_with([ok('user-a'),ok(null)]);const b2=bridge_of(c2.client,async()=>[sum('c1')]);   // 조회 중 오류 없이 로그아웃(이벤트 없이 세션만 null)
 assert.deepEqual(await b2.refresh(),[]);assert.deepEqual(b2.list(),[]);assert.equal(b2.cache_user(),null);
 const c3=client_with([ok('user-a'),{data:{session:null},error:{message:'x'}}]);const b3=bridge_of(c3.client,async()=>[sum('c1')]);
 await assert.rejects(()=>b3.refresh(),e=>e.code==='auth_unavailable');
 // 정상적인 동일 계정 유지
 const c4=client_with([]);const b4=bridge_of(c4.client,async()=>[sum('c1')]);assert.equal((await b4.refresh()).length,1);assert.equal(b4.cache_user(),'user-a');
});
test('17-4·5 오래된 요청·계정 전환 중 발생한 인증 오류는 버려지고 현재 계정의 캐시·상태에 영향이 없다',async()=>{
 // 오래된 요청: 첫 refresh의 두 번째 getSession이 지연 → 두 번째 refresh가 먼저 끝난 뒤 첫 요청이 오류로 끝남
 const slow=deferred();const c=client_with([ok('user-a'),()=>slow.p,ok('user-a'),ok('user-a')]);
 let n=0;const b=bridge_of(c.client,async()=>{n+=1;return [sum(n===1?'old':'new')];});
 const first=b.refresh();await tick();const second=b.refresh();await second;slow.rej(new Error('late auth failure'));
 await assert.doesNotReject(first);assert.deepEqual(names(b),['제품 new'],'오래된 요청의 인증 오류가 현재 상태에 영향 없음');
 // 계정 전환: A 요청의 두 번째 getSession이 지연되는 동안 B로 전환·B 조회 완료 → A의 늦은 오류는 폐기
 const slowA=deferred();const c2=client_with([ok('user-a'),()=>slowA.p]);
 const b2=bridge_of(c2.client,async(_c,u)=>[sum(u==='user-a'?'a-item':'b-item')]);
 const pa=b2.refresh();await tick();c2.switch_to('user-b');await b2.refresh();assert.deepEqual(names(b2),['제품 b-item']);
 slowA.res({data:{session:null},error:{message:'x'}});await assert.doesNotReject(pa);
 assert.deepEqual(names(b2),['제품 b-item']);assert.equal(b2.cache_user(),'user-b','B 캐시가 지워지거나 A 데이터가 섞이지 않음');
 // 현재 요청의 인증 오류는 전달(위 17-1·2), 오래된 요청의 응답은 값이 와도 무시
 const slowOk=deferred();const c3=client_with([ok('user-a'),()=>slowOk.p]);const b3=bridge_of(c3.client,async()=>[sum('stale')]);
 const p3=b3.refresh();await tick();c3.switch_to(null);slowOk.res(ok('user-a'));await p3;assert.deepEqual(b3.list(),[],'로그아웃 중 도착한 응답이 캐시를 복구하지 않음');
});
// 18: 조회가 진행되는 동안(list_in_progress 안에서) 이 창의 저장·삭제가 일어나는 상황을 만든다.
function racing({initial,fetched,hooks}){const c=client_with([]);let n=0,armed=false;const calls=[];
 const b=bridge_of(c.client,async()=>{n+=1;calls.push(n);if(armed)hooks[n-1]?.(b);return fetched(n);});
 return {b,calls:()=>calls.length,c,arm:()=>{armed=true;},seed:async()=>{const save=fetched;fetched=()=>initial;await b.refresh();fetched=save;n=0;calls.length=0;armed=true;}};}
test('18-1 마지막 재조회 중 임시저장: 오래된 조회 결과가 새 작업을 누락시키지 않는다(재조회는 최대 3회, 한도 도달 시 최신 캐시를 돌려줌)',async()=>{
 const r=racing({initial:[sum('old')],fetched:()=>[sum('old')],hooks:[b=>b.saved('user-a',sum('new1')),b=>b.saved('user-a',sum('new2')),b=>b.saved('user-a',sum('new3'))]});await r.seed();
 const out=await r.b.refresh();assert.equal(r.calls(),3,'무한 재시도 없음');
 assert.deepEqual(out.map(i=>i.product_name).sort(),['제품 new1','제품 new2','제품 new3','제품 old'],'반환값도 최신');assert.deepEqual(names(r.b).sort(),['제품 new1','제품 new2','제품 new3','제품 old']);
});
test('18-2 마지막 재조회 중 삭제: 오래된 조회 결과가 삭제된 작업을 되살리지 않는다',async()=>{
 const r=racing({initial:[sum('old'),sum('gone')],fetched:()=>[sum('old'),sum('gone')],hooks:[b=>b.removed('user-a',sum('gone')),b=>b.saved('user-a',sum('extra1')),b=>b.saved('user-a',sum('extra2'))]});await r.seed();
 const out=await r.b.refresh();assert.ok(!out.some(i=>i.product_name==='제품 gone')&&!names(r.b).includes('제품 gone'));assert.ok(names(r.b).includes('제품 extra1')&&names(r.b).includes('제품 extra2'));assert.equal(r.calls(),3);
});
test('18-3·9 마지막 재조회 중 최종 저장·연속 임시저장→최종 저장: 기존 임시 작업이 다시 표시되지 않고 최종 상태가 보호된다',async()=>{
 const r=racing({initial:[sum('x')],fetched:()=>[sum('x')],hooks:[b=>b.saved('user-a',sum('x',{at:'2026-12-07T02:00:00.000Z'})),b=>b.saved('user-a',sum('x',{at:'2026-12-07T03:00:00.000Z'})),b=>b.saved('user-a',sum('x',{state:'final',at:'2026-12-07T04:00:00.000Z'}))]});await r.seed();
 const out=await r.b.refresh();assert.deepEqual(out,[],'최종 저장한 작업은 작성 중이 아님');assert.deepEqual(b_names(r.b),[]);
 r.b.saved('user-a',sum('x',{at:'2026-12-07T05:00:00.000Z'}));assert.deepEqual(b_names(r.b),['제품 x'],'최종 저장 뒤 새 임시저장은 다시 표시');
});
const b_names=names;
test('18-4 한도 도달 시 정책: 같은 계정 캐시가 없으면 오래된 목록을 확정하지 않고 query_failed로 알리며 캐시를 만들지 않는다. 한 번만 변경이 있으면 다음 조회 결과를 반영한다',async()=>{
 const r=racing({initial:[],fetched:()=>[sum('stale')],hooks:[b=>b.saved('user-a',sum('s1')),b=>b.saved('user-a',sum('s2')),b=>b.saved('user-a',sum('s3'))]});r.arm();
 await assert.rejects(()=>r.b.refresh(),e=>e instanceof HomeWorkError&&e.code==='query_failed');assert.equal(r.calls(),3);assert.deepEqual(r.b.list(),[],'오래된 결과 미반영');assert.equal(r.b.cache_user(),null);
 const one=racing({initial:[],fetched:n=>n===1?[sum('stale')]:[sum('fresh')],hooks:[b=>b.saved('user-a',sum('s1'))]});await one.seed();
 const out=await one.b.refresh();assert.equal(one.calls(),2);assert.deepEqual(out.map(i=>i.product_name),['제품 fresh']);
});
test('18-5 계정 전환과 변경이 겹쳐도 다른 계정 작업이 섞이지 않는다',async()=>{
 const c=client_with([]);let n=0;
 const b=bridge_of(c.client,async()=>{n+=1;if(n===1){b.saved('user-a',sum('a-new'));c.switch_to('user-b');b.saved('user-a',sum('a-late'));b.saved('user-b',sum('b-new'));return [sum('a-old')];}return [sum('b-old')];});
 await b.refresh();assert.deepEqual(b.list(),[],'전환 직후 A의 늦은 결과·변경은 어디에도 반영되지 않음');
 const rb=await b.refresh();assert.deepEqual(rb.map(i=>i.product_name),['제품 b-old']);assert.equal(b.cache_user(),'user-b');
 b.saved('user-a',sum('intruder'));assert.deepEqual(names(b),['제품 b-old'],'다른 계정 변경은 B 캐시에 섞이지 않음');
});
test('19 정확히 1만 건 경계: 0·499·500·501·9999·10000건은 모두 정상 완료, 10001건부터는 일부만 확정하지 않고 오류(중복·누락 없음)',async()=>{
 const user='user-a';
 const row=(i,at)=>({id:`id-${String(i).padStart(6,'0')}`,owner_id:user,label_key:key(`p${i}`),product_code:`p${i}`,product_name:`제품 ${i}`,country_code:'SG',pack:'unit',state:'temp',reviewer:null,saved:{},revision:1,saved_at:at});
 for(const count of [0,499,500,501,9999,10000,10001,10050]){
  const db=create_fake_db();const same_time='2026-12-07T00:00:00.000Z';   // 모든 행의 저장 시각이 같아도 id로 순서가 고정되어 쪽 경계에서 중복·누락이 없어야 함
  for(let i=0;i<count;i++)db.label_works.push(row(i,same_time));
  const repo=supabase_work_repository(db.client(user),user);
  if(count>10000){await assert.rejects(()=>repo.list_in_progress(),/상한/,`${count}건`);continue;}
  const got=await repo.list_in_progress();assert.equal(got.length,count,`${count}건`);assert.equal(new Set(got.map(w=>w.id)).size,count,`${count}건 중복 없음`);
 }
 // 브리지: 1만 건 초과는 query_failed(빈 목록·일부 목록으로 확정하지 않음), 이전 정상 캐시 유지
 const db=create_fake_db();for(let i=0;i<10001;i++)db.label_works.push(row(i,'2026-12-07T00:00:00.000Z'));
 const client=db.client(user);const b=create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>[],get_client:async()=>client,list_in_progress:(c,u)=>supabase_work_repository(c,u).list_in_progress()});
 await assert.rejects(()=>b.refresh(),e=>e instanceof HomeWorkError&&e.code==='query_failed');assert.deepEqual(b.list(),[]);
});
test('12 기존 계약 유지: 공개 함수·WorkItem 필드·모의/DB 구분은 그대로(시그니처 문자열 + 기존 테스트가 통과)',async()=>{
 const {readFileSync}=await import('node:fs');const code=readFileSync(new URL('../home_work_items.ts',import.meta.url),'utf8');
 assert.ok(code.includes('export function list_incomplete_work(): WorkItem[]')&&code.includes('export async function refresh_incomplete_work(): Promise<WorkItem[]>'));
});
