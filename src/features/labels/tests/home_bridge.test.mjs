// 12/8 HOME 연동 안정성: refresh_incomplete_work()의 실제 동작을 독립된 모의 클라이언트·제어 가능한 비동기 응답으로 검증한다. 실제 공유 DB·인증 계정 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {create_home_bridge,HomeWorkError,list_incomplete_work,refresh_incomplete_work,resume_url_of,incomplete_work_items} from '../home_work_items.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {summary_of} from '../services/work_repository.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const deferred=()=>{let res,rej;const p=new Promise((a,b)=>{res=a;rej=b;});return {p,res,rej};};
const tick=()=>new Promise(r=>setImmediate(r));
const key=(code,c='sg',pack='unit')=>JSON.stringify([`item-${code}`,code,c,pack]);
const sum=(code,{state='temp',c='sg',pack='unit',at='2026-12-08T01:00:00.000Z',id}={})=>({id:id??`${code}-${c}-${pack}-${state}`,state,reviewer:state==='final'?'확인자':null,product_code:code,product_name:`제품 ${code}`,key:key(code,c,pack),country:c,pack,saved_at:at});
function auth(initial=null){let user=initial;const listeners=[];
 return {client:{auth:{getSession:async()=>({data:{session:user?{user:{id:user}}:null}}),onAuthStateChange:cb=>{listeners.push(cb);}}},
  switch_to(u){user=u;for(const cb of listeners)cb(u?'SIGNED_IN':'SIGNED_OUT',u?{user:{id:u}}:null);},quiet(u){user=u;}};}
function make(over={}){const a=over.auth??auth('user-a');
 const calls={get_client:0,list:[],local:0};
 const bridge=create_home_bridge({is_browser:()=>over.browser!==false,db_configured:()=>over.configured!==false,
  local_items:()=>{calls.local+=1;if(over.local)return over.local();throw new Error('DB 모드에서 localStorage를 읽으면 안 됨');},
  get_client:async()=>{calls.get_client+=1;if(over.get_client)return over.get_client(a.client);return a.client;},
  list_in_progress:(client,user)=>{calls.list.push(user);return over.list_in_progress?over.list_in_progress(client,user,calls.list.length):Promise.resolve([]);}});
 return {bridge,a,calls};}

test('1·16 DB refresh 성공 뒤 list가 최신 결과를 돌려주고(복사본) 필드 계약을 지킨다',async()=>{
 const {bridge}=make({list_in_progress:async()=>[sum('c1'),sum('c2',{at:'2026-12-08T02:00:00.000Z'})]});
 assert.deepEqual(bridge.list(),[],'refresh 전에는 비어 있음');
 const r=await bridge.refresh();assert.deepEqual(r.map(i=>i.product_name),['제품 c2','제품 c1']);
 const l=bridge.list();assert.equal(l.length,2);assert.deepEqual(Object.keys(l[0]).sort(),['country_code','last_action','last_saved_at','product_name','resume_url','status','title','work_id','work_type']);
 assert.equal(l[0].work_type,'labeling');assert.equal(l[0].status,'in_progress');assert.equal(l[0].country_code,'SG');assert.equal(l[0].title,null);assert.equal(l[0].last_action,null);
 l[0].product_name='바꿔도';assert.equal(bridge.list()[0].product_name,'제품 c2');
});
test('2 DB 조회 실패는 빈 목록이 아니라 오류로 전달되고(계정·내용 없는 메시지), 이전 정상 캐시는 유지되며 localStorage로 대체하지 않는다',async()=>{
 let fail=false;const {bridge}=make({list_in_progress:async()=>{if(fail)throw Object.assign(new Error('secret token abc user-a'),{code:'XX'});return [sum('c1')];}});
 await bridge.refresh();fail=true;
 await assert.rejects(()=>bridge.refresh(),e=>e instanceof HomeWorkError&&e.code==='query_failed'&&!/secret|token|user-a|abc/.test(e.message)&&e.cause===undefined);
 assert.equal(bridge.list().length,1,'실패가 정상 캐시를 지우지 않음');
 const fresh=make({list_in_progress:async()=>{throw new Error('x');}});
 await assert.rejects(()=>fresh.bridge.refresh(),HomeWorkError);assert.deepEqual(fresh.bridge.list(),[],'처음부터 실패하면 목록 없음(오류로 구분)');assert.equal(fresh.calls.local,0);
});
test('3 정상 비로그인은 오류 없이 빈 배열(캐시도 비움)',async()=>{
 const {bridge,a}=make({list_in_progress:async()=>[sum('c1')]});await bridge.refresh();assert.equal(bridge.list().length,1);
 a.quiet(null);assert.deepEqual(await bridge.refresh(),[]);assert.deepEqual(bridge.list(),[]);
});
test('4 인증 연결·세션 확인 실패는 비로그인과 구분되어 오류(auth_unavailable)',async()=>{
 for(const over of [{get_client:async()=>null},{get_client:async()=>{throw new Error('boom');}},{get_client:async()=>({auth:{getSession:async()=>{throw new Error('x');},onAuthStateChange(){}}})},{get_client:async()=>({auth:{getSession:async()=>({data:{session:null},error:{message:'x'}}),onAuthStateChange(){}}})}]){
  const {bridge}=make(over);await assert.rejects(()=>bridge.refresh(),e=>e instanceof HomeWorkError&&e.code==='auth_unavailable');assert.deepEqual(bridge.list(),[]);
 }
});
test('5 로그아웃·계정 변경 시 이전 계정 캐시가 즉시 제거된다',async()=>{
 const {bridge,a}=make({list_in_progress:async()=>[sum('c1')]});await bridge.refresh();assert.equal(bridge.cache_user(),'user-a');
 a.switch_to(null);assert.deepEqual(bridge.list(),[]);assert.equal(bridge.cache_user(),null);
 await bridge.refresh().catch(()=>{});a.quiet('user-a');await bridge.refresh();a.switch_to('user-b');assert.equal(bridge.cache_user(),null,'다른 계정으로 바뀌면 이전 계정 목록 없음');
});
test('6 같은 계정의 연속 refresh: 늦게 시작한 요청이 우선하고 역순으로 도착한 오래된 응답은 버려진다',async()=>{
 const d=[deferred(),deferred()];const {bridge}=make({list_in_progress:(c,u,n)=>d[n-1].p});
 const first=bridge.refresh();await tick();const second=bridge.refresh();await tick();
 d[1].res([sum('new')]);const r2=await second;assert.equal(r2[0].product_name,'제품 new');
 d[0].res([sum('old')]);await first;
 assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 new'],'오래된 응답이 최신 캐시를 덮지 못함');
 const d2=[deferred(),deferred()];const b2=make({list_in_progress:(c,u,n)=>d2[n-1].p}).bridge;const p1=b2.refresh();await tick();const p2=b2.refresh();await tick();
 d2[0].res([sum('old')]);await p1;assert.deepEqual(b2.list(),[],'먼저 도착한 오래된 응답도 최신 요청이 끝나기 전에는 반영하지 않음');
 d2[1].res([sum('new')]);await p2;assert.deepEqual(b2.list().map(i=>i.product_name),['제품 new']);
});
test('7·8·9 A 조회 중 B로 전환: A의 늦은 성공·실패 응답은 폐기되고 B의 캐시를 덮거나 지우지 않는다',async()=>{
 for(const mode of ['before_b_done','after_b_done_success','after_b_done_failure']){
  const dA=deferred();const {bridge,a}=make({list_in_progress:(c,u)=>u==='user-a'?dA.p:Promise.resolve([sum('b-item')])});
  const pa=bridge.refresh();await tick();a.switch_to('user-b');
  if(mode==='before_b_done'){dA.res([sum('a-item')]);await pa;assert.deepEqual(bridge.list(),[]);}
  const rb=await bridge.refresh();assert.equal(rb[0].product_name,'제품 b-item');
  if(mode==='after_b_done_success')dA.res([sum('a-item')]);
  if(mode==='after_b_done_failure')dA.rej(new Error('late failure'));
  if(mode!=='before_b_done'){const late=await pa;assert.ok(late.every(i=>i.product_name==='제품 b-item'),'A 데이터가 반환되지 않음');}
  assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 b-item'],mode);assert.equal(bridge.cache_user(),'user-b');
 }
});
test('10 A → B → A: 처음 A 요청의 오래된 응답은 적용되지 않는다',async()=>{
 const d=[deferred(),deferred()];const seq=[];const {bridge,a}=make({list_in_progress:(c,u,n)=>{seq.push(u);return d[n-1].p;}});
 const first=bridge.refresh();await tick();a.switch_to('user-b');a.switch_to('user-a');
 const second=bridge.refresh();await tick();d[1].res([sum('fresh')]);await second;
 d[0].res([sum('stale')]);await first;
 assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 fresh']);
 const d3=deferred();const x=make({list_in_progress:()=>d3.p});const p=x.bridge.refresh();await tick();x.a.switch_to('user-b');x.a.switch_to('user-a');d3.res([sum('stale')]);await p;assert.deepEqual(x.bridge.list(),[],'다시 돌아온 A에서도 새 refresh 전 오래된 응답 미적용');
});
test('11 조회 도중 로그아웃: 늦게 도착한 응답이 캐시를 복구하지 않는다',async()=>{
 const d=deferred();const {bridge,a}=make({list_in_progress:()=>d.p});
 const p=bridge.refresh();await tick();a.switch_to(null);d.res([sum('c1')]);await p;
 assert.deepEqual(bridge.list(),[]);assert.equal(bridge.cache_user(),null);
});
test('12·13·14 저장·삭제 성공 뒤 같은 계정 목록 갱신: 임시저장 추가, 최종 저장 시 작성 중에서 제외, 이후 새 임시저장은 다시 표시, 삭제 반영',async()=>{
 const {bridge}=make({list_in_progress:async()=>[sum('old',{at:'2026-12-08T01:00:00.000Z'})]});await bridge.refresh();
 bridge.saved('user-a',sum('new',{at:'2026-12-08T02:00:00.000Z'}));assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 new','제품 old'],'새 임시저장 추가·최근순');
 bridge.saved('user-a',sum('new',{at:'2026-12-08T03:00:00.000Z'}));assert.equal(bridge.list().filter(i=>i.product_name==='제품 new').length,1,'같은 작업은 한 건');
 bridge.saved('user-a',sum('new',{state:'final',at:'2026-12-08T04:00:00.000Z'}));assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 old'],'최종 저장하면 작성 중에서 제외');
 bridge.saved('user-a',sum('new',{at:'2026-12-08T05:00:00.000Z'}));assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 new','제품 old'],'최종 저장 뒤 새 임시저장은 다시 작성 중');
 bridge.removed('user-a',sum('new'));assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 old'],'임시저장 삭제 반영');
 bridge.removed('user-a',sum('old',{state:'final'}));assert.equal(bridge.list().length,1,'최종 저장본 삭제는 작성 중 목록을 바꾸지 않음');
});
test('15·16 다른 계정·미확인 계정의 갱신은 캐시를 건드리지 않고, 저장 실패 때는 갱신 호출 자체가 없다(화면 코드 순서)',async()=>{
 const {bridge}=make({list_in_progress:async()=>[sum('old')]});await bridge.refresh();
 bridge.saved('user-b',sum('intruder'));bridge.removed('user-b',sum('old'));assert.deepEqual(bridge.list().map(i=>i.product_name),['제품 old'],'다른 계정 변경은 혼입되지 않음');
 const ws=src('../components/label_workspace.tsx');
 const save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('function delete_work'));
 assert.ok(save.indexOf("if(run.kind==='failed'){report(failure_messages[run.reason]);return;}")<save.indexOf('home_work_saved('),'저장 성공 확인 뒤에만 목록 갱신');
 assert.ok(/account\.mode==='db'(?:&&!updates_shared)?\)\{try\{home_work_saved\(account\.user_id,/.test(save)&&/catch\{/.test(save.slice(save.indexOf('home_work_saved('))),'계정 확인 + 갱신 실패가 저장 결과에 영향 없음(12/10: 결과 저장본 수정 저장은 임시저장 목록을 건드리지 않음)');
 const del=ws.slice(ws.indexOf('function delete_work'),ws.indexOf('// 직접 고친 문구'));
 assert.ok(del.indexOf("if(!ok){report('저장 기록을 지우지 못했습니다.');return;}")<del.indexOf('home_work_removed('));
 // 저장하는 동안 이 창에서 목록 조회가 겹쳐도 최신 저장이 반영된다(조회 도중 갱신 → 다시 읽기)
 const d=deferred();let n=0;const x=make({list_in_progress:()=>{n+=1;return n===1?d.p:Promise.resolve([sum('old'),sum('saved-during')]);}});
 const p=x.bridge.refresh();await tick();x.bridge.saved('user-a',sum('saved-during'));d.res([sum('old')]);await p;
 assert.deepEqual(x.bridge.list().map(i=>i.product_name).sort(),['제품 old','제품 saved-during']);
});
test('17·18 개별포장·외박스는 다른 work_id, resume_url은 제품·국가·포장 키를 그대로 담아 해당 작업만 복원한다(FR·SG)',()=>{
 const items=incomplete_work_items(['fr','sg'].flatMap(c=>['unit','outer'].map(p=>sum('tomato',{c,pack:p}))));
 assert.equal(new Set(items.map(i=>i.work_id)).size,4);assert.equal(new Set(items.map(i=>i.resume_url)).size,4);
 for(const i of items){const q=new URL(i.resume_url,'http://x');const k=q.searchParams.get('work');assert.equal(k,i.work_id);const [,code,c,pack]=JSON.parse(k);
  assert.equal(code,'tomato');assert.equal(q.searchParams.get('country'),c.toUpperCase());assert.equal(i.country_code,c.toUpperCase());assert.ok(['unit','outer'].includes(pack));assert.equal(i.resume_url,resume_url_of(c,k));}
});
test('19 최종 저장 이력이 200건을 넘어도(그리고 임시저장이 500건을 넘어도) 오래된 임시저장이 HOME에서 누락되지 않는다',async()=>{
 const db=create_fake_db();const user='user-a';const client=db.client(user);
 const row=(i,state,at)=>({id:`id-${state}-${i}`,owner_id:user,label_key:key(`p${i}`,'sg','unit'),product_code:`p${i}`,product_name:`제품 ${i}`,country_code:'SG',pack:'unit',state,reviewer:state==='final'?'확인자':null,saved:{},revision:1,saved_at:at});
 for(let i=0;i<3;i++)db.label_works.push(row(`old${i}`,'temp',`2026-01-0${i+1}T00:00:00.000Z`));
 for(let i=0;i<250;i++)db.label_works.push(row(`f${i}`,'final',new Date(Date.UTC(2026,5,1,0,0,i)).toISOString()));
 const repo=supabase_work_repository(client,user);
 const recent=await repo.list();assert.equal(recent.length,200);assert.equal(recent.filter(w=>w.state==='temp').length,0,'기존 200건 조회는 오래된 임시저장을 놓침(이 한도가 문제였음)');
 const make_real=()=>create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>{throw new Error('no');},get_client:async()=>client,list_in_progress:(c,u)=>supabase_work_repository(c,u).list_in_progress()});
 const b=make_real();const items=await b.refresh();assert.equal(items.length,3);assert.deepEqual(items.map(i=>i.product_name).sort(),['제품 old0','제품 old1','제품 old2']);
 assert.equal(db.label_works.length,253,'조회가 기존 이력을 바꾸지 않음');
 for(let i=0;i<1100;i++)db.label_works.push(row(`m${i}`,'temp',new Date(Date.UTC(2026,6,1,0,0,i%50)).toISOString()));
 assert.equal((await make_real().refresh()).length,1103,'쪽 나누어 모두 읽음(중복·누락 없음)');
 for(let i=0;i<9000;i++)db.label_works.push(row(`x${i}`,'temp','2026-08-01T00:00:00.000Z'));
 await assert.rejects(()=>make_real().refresh(),e=>e instanceof HomeWorkError&&e.code==='query_failed','상한을 넘으면 일부만 보여 주지 않고 오류');
 // 다른 계정 임시저장은 보이지 않음(RLS 모의)
 const other=create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>[],get_client:async()=>db.client('user-b'),list_in_progress:(c,u)=>supabase_work_repository(c,u).list_in_progress()});
 assert.deepEqual(await other.refresh(),[]);
});
test('20 서버(브라우저 아님) 환경: list·refresh는 오류 없이 빈 배열이고 클라이언트·저장소에 접근하지 않는다. 기본 내보내기도 안전',async()=>{
 const {bridge,calls}=make({browser:false});assert.deepEqual(bridge.list(),[]);assert.deepEqual(await bridge.refresh(),[]);assert.equal(calls.get_client,0);assert.equal(calls.local,0);
 assert.equal(typeof window,'undefined');assert.deepEqual(list_incomplete_work(),[]);assert.deepEqual(await refresh_incomplete_work(),[]);
 assert.ok(!/^[^/\n]*\bwindow\./m.test(src('../home_work_items.ts').split('\n').filter(l=>!l.trim().startsWith('//')).slice(0,60).join('\n')),'모듈 최상단에서 window에 접근하지 않음');
});
test('21·22 모의 저장소(연결 설정 없음): 로그인 없이 기존 임시저장을 조회하고, 다른 창의 저장 내용도 다시 호출하면 보인다. refresh는 클라이언트를 만들지 않는다',async()=>{
 const m=new Map(),backend={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)};let n=0;const store=create_work_store(backend,()=>`w${++n}`);   // 같은 저장소를 쓰는 "다른 창"
 const {bridge,calls}=make({configured:false,local:()=>incomplete_work_items(create_work_store(backend).list().map(summary_of))});
 assert.deepEqual(bridge.list(),[]);
 const a=ctx(demo_product(),'sg','unit'),b=ctx(demo_product(),'fr','outer');
 store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:00:00Z'));assert.equal(bridge.list().length,1,'다른 창 저장이 list 재호출만으로 보임');
 store.save_temp(info,b.original,b.output(),new Date('2026-12-08T02:00:00Z'));assert.deepEqual(bridge.list().map(i=>i.country_code),['FR','SG']);
 assert.equal((await bridge.refresh()).length,2);assert.equal(calls.get_client,0,'모의 모드는 로그인 클라이언트를 만들지 않음');
 store.save_final({...info,reviewer:'확인자'},b.original,b.output(),new Date('2026-12-08T03:00:00Z'));assert.deepEqual(bridge.list().map(i=>i.country_code),['SG']);
 assert.equal(bridge.cache_user(),null,'모의 모드에는 계정 캐시가 없음');
});
test('연결 점검: 라벨 화면은 DB 모드에서만 HOME 목록을 갱신하고, HOME 코드는 변경하지 않았으며, DB 목록을 브라우저에 영구 저장하지 않는다',()=>{
 const code=src('../home_work_items.ts').split('\n').filter(l=>!l.trim().startsWith('//')).join('\n');
 assert.ok(!/localStorage\.setItem|sessionStorage|indexedDB|BroadcastChannel|storage'/.test(code.slice(code.indexOf('create_home_bridge'))));
 assert.ok(code.includes('export function list_incomplete_work(): WorkItem[]')&&code.includes('export async function refresh_incomplete_work(): Promise<WorkItem[]>'));
});
