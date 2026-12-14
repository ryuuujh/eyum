// 12/8 STEP 1: HOME '이어서 할 작업' 연동(주상준 요청) — list_incomplete_work(): WorkItem[] 계약, 중복·최종 저장 처리, resume_url, 운영 모드의 안전한 동작.
// 모의 저장소·메모리 값만 사용한다(실제 DB·AI 접근 없음). 프랑스·싱가포르, 개별포장·외박스.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {create_work_store,works_key} from '../services/label_storage.ts';
import {summary_of} from '../services/work_repository.ts';
import {is_work_key,to_work_item,incomplete_work_items,work_status,resume_url_of,list_incomplete_work,set_db_work_cache,db_work_cache_user} from '../home_work_items.ts';
import {draft_key} from '../services/label_generator.ts';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),m};};
let n=0;const ids=()=>`w${++n}`;
const countries=['fr','sg'],packs=['unit','outer'];

test('작업 키 검사: [item_id, 제품코드, 수출국, 포장] JSON 배열만 인정(그 밖은 HOME에 보내지 않음)',()=>{
 const p=demo_product();
 for(const c of countries)for(const k of packs)assert.equal(is_work_key(draft_key(p,c,k)),true,`${c} ${k}`);
 for(const bad of ['','abc','[]','["a","b","fr"]','["a","b","kr","unit"]','["a","b","fr","box"]','["a","","fr","unit"]','{"a":1}',null,undefined,123,'x'.repeat(601),'["a","b","fr",1]'])assert.equal(is_work_key(bad),false,String(bad));
});
for(const c of countries)for(const k of packs)test(`${c} ${k}: WorkItem 계약 — work_id=key·labeling·title null·대문자 국가·in_progress·last_saved_at·안전한 resume_url(키 인코딩)`,()=>{
 const a=ctx(demo_product(),c,k),store=create_work_store(memory(),ids);
 const temp=store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:00:00Z')).work,fin=store.save_final({...info,reviewer:'확인자'},a.original,a.output(),new Date('2026-12-08T02:00:00Z')).work;
 const item=to_work_item(summary_of(temp));
 assert.deepEqual(Object.keys(item).sort(),['country_code','last_action','last_saved_at','product_name','resume_url','status','title','work_id','work_type']);
 assert.equal(item.work_id,temp.saved.key);assert.equal(item.work_type,'labeling');assert.equal(item.title,null);assert.equal(item.last_action,null);
 assert.equal(item.product_name,info.product_name);assert.equal(item.country_code,c.toUpperCase());assert.match(item.country_code,/^[A-Z]{2}$/);
 assert.equal(item.status,'in_progress');assert.equal(item.last_saved_at,temp.saved.saved_at);
 assert.equal(to_work_item(summary_of(fin)).status,'completed');assert.equal(work_status('temp'),'in_progress');assert.equal(work_status('final'),'completed');
 assert.ok(item.resume_url.startsWith('/')&&!item.resume_url.startsWith('//'));
 const url=new URL(item.resume_url,'http://localhost');assert.equal(url.pathname,'/labels');assert.equal(url.searchParams.get('country'),c.toUpperCase());assert.equal(url.searchParams.get('work'),temp.saved.key,'키가 안전하게 인코딩돼 되돌아옴');
 assert.ok(!/["\[\]\s]/.test(item.resume_url.split('work=')[1]),'따옴표·대괄호·공백이 그대로 들어가지 않음');
 assert.equal(item.resume_url,resume_url_of(c,temp.saved.key));
});
test('작성 중 목록: 같은 키는 최근 임시저장 1건, 최종 저장하면 빠지고, 과거 최종 저장이 있어도 나중에 새로 쓴 임시저장은 보이며, 최근 저장순',()=>{
 const store=create_work_store(memory(),ids),all=[];
 const a=ctx(demo_product(),'sg','unit'),b=ctx(demo_product(),'fr','outer'),c=ctx(demo_product(),'sg','outer');
 // a: 임시저장 두 번(같은 키 1건) → 그 뒤 최종 저장(임시저장 정리) → 이후 새 임시저장(보임)
 store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:00:00Z'));store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:10:00Z'));
 assert.equal(incomplete_work_items(store.list().map(summary_of)).length,1,'같은 키 임시저장은 1건');
 store.save_final({...info,reviewer:'확인자'},a.original,a.output(),new Date('2026-12-08T02:00:00Z'));
 assert.equal(incomplete_work_items(store.list().map(summary_of)).length,0,'최종 저장하면 작성 중에서 빠짐');
 store.save_temp(info,a.original,a.output(),new Date('2026-12-08T03:00:00Z'));
 const after_new_temp=incomplete_work_items(store.list().map(summary_of));assert.equal(after_new_temp.length,1,'과거 최종 저장 때문에 새 임시저장이 사라지지 않음');assert.equal(after_new_temp[0].last_saved_at,'2026-12-08T03:00:00.000Z');
 // 다른 키들 + 정렬
 store.save_temp(info,b.original,b.output(),new Date('2026-12-08T04:00:00Z'));store.save_temp(info,c.original,c.output(),new Date('2026-12-08T02:30:00Z'));
 const items=incomplete_work_items(store.list().map(summary_of));
 assert.deepEqual(items.map(i=>`${i.country_code}`),['FR','SG','SG']);assert.deepEqual(items.map(i=>i.last_saved_at),['2026-12-08T04:00:00.000Z','2026-12-08T03:00:00.000Z','2026-12-08T02:30:00.000Z']);
 assert.equal(new Set(items.map(i=>i.work_id)).size,3);assert.ok(items.every(i=>i.status==='in_progress'));
 // 기록이 중복돼 들어와도(예: 다른 PC의 같은 키) 같은 키는 1건, 더 늦은 최종 저장이 있으면 임시저장은 제외
 const dup=store.list().map(summary_of);const twin={...dup.find(w=>w.state==='temp'&&w.key===c.original.key),id:'dup',saved_at:'2026-12-08T05:00:00.000Z'};
 assert.equal(incomplete_work_items([...dup,twin]).filter(i=>i.work_id===c.original.key).length,1);
 const newer_final={...twin,id:'fin',state:'final',reviewer:'x',saved_at:'2026-12-08T06:00:00.000Z'};
 assert.equal(incomplete_work_items([...dup,twin,newer_final]).some(i=>i.work_id===c.original.key),false,'더 늦은 최종 저장이 있으면 작성 중에서 제외');
 assert.equal(incomplete_work_items([{...newer_final,saved_at:'2026-12-08T04:00:00.000Z'},twin]).some(i=>i.work_id===c.original.key),true,'최종 저장이 임시저장보다 오래되면 임시저장 유지');
 void all;
});
test('잘못된 기록은 HOME에 보내지 않는다: 키 모양이 틀리거나 국가가 없는 요약·손상된 저장소',()=>{
 const good={id:'1',state:'temp',reviewer:null,product_code:'p',product_name:'이름',key:'["i","p","sg","unit"]',country:'sg',pack:'unit',saved_at:'2026-12-08T01:00:00Z'};
 assert.equal(incomplete_work_items([good]).length,1);
 for(const bad of [{...good,key:'nope'},{...good,country:'kr'},{...good,saved_at:''},{...good,key:'["i","p","kr","unit"]'}])assert.equal(incomplete_work_items([bad]).length,0);
 assert.equal(to_work_item({...good,product_name:''}).product_name,null);
 const b=memory();b.setItem(works_key,'{not json');assert.deepEqual(create_work_store(b).list(),[]);
});
test('list_incomplete_work(): 동기 함수·모의 모드에서는 라벨 탭이 쓰는 같은 localStorage 저장 목록을 그대로 읽고, 최종 저장·재저장이 반영된다(FR·SG)',()=>{
 const backend=memory();const store=create_work_store(backend,ids);
 const saved_env=process.env.NEXT_PUBLIC_SUPABASE_URL;delete process.env.NEXT_PUBLIC_SUPABASE_URL;
 globalThis.window={localStorage:backend};
 try{
  const a=ctx(demo_product(),'sg','unit'),b=ctx(demo_product(),'fr','unit');
  assert.deepEqual(list_incomplete_work(),[]);
  store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:00:00Z'));store.save_temp(info,b.original,b.output(),new Date('2026-12-08T02:00:00Z'));
  const r=list_incomplete_work();assert.ok(Array.isArray(r)&&typeof r.then!=='function','Promise가 아니라 배열');
  assert.deepEqual(r.map(i=>i.country_code),['FR','SG']);
  store.save_final({...info,reviewer:'확인자'},b.original,b.output(),new Date('2026-12-08T03:00:00Z'));
  assert.deepEqual(list_incomplete_work().map(i=>i.country_code),['SG'],'최종 저장한 작업은 빠짐');
  store.save_temp(info,b.original,b.output(),new Date('2026-12-08T04:00:00Z'));
  assert.deepEqual(list_incomplete_work().map(i=>i.country_code),['FR','SG'],'최종 저장 뒤 새 임시저장은 다시 보임');
  globalThis.window={localStorage:{getItem(){throw new Error('denied');},setItem(){}}};assert.deepEqual(list_incomplete_work(),[],'저장소 접근 오류에도 던지지 않음');
 }finally{delete globalThis.window;if(saved_env!==undefined)process.env.NEXT_PUBLIC_SUPABASE_URL=saved_env;}
 assert.deepEqual(list_incomplete_work(),[],'브라우저가 아니면 빈 배열');
});
test('운영(DB 연결) 모드: 동기 계약을 유지하고(Promise·타입 변경 없음) 메모리 목록만 돌려주며 localStorage 작업을 읽지 않고 계정이 바뀌면 비운다',()=>{
 const backend=memory();const store=create_work_store(backend,ids);
 const a=ctx(demo_product(),'sg','unit');store.save_temp(info,a.original,a.output(),new Date('2026-12-08T01:00:00Z'));   // 다른 계정이 남긴 브라우저 모의 작업
 const env={url:process.env.NEXT_PUBLIC_SUPABASE_URL,key:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY};
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.invalid';process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY='public-test-key';
 globalThis.window={localStorage:backend};
 try{
  assert.deepEqual(list_incomplete_work(),[],'새로 고침 전·로그인 전에는 비어 있음(브라우저 localStorage 작업을 보여 주지 않음)');
  const item=to_work_item(summary_of(store.list()[0]));
  set_db_work_cache('user-a',[item]);assert.equal(db_work_cache_user(),'user-a');
  const r=list_incomplete_work();assert.equal(r.length,1);assert.ok(Array.isArray(r)&&typeof r.then!=='function');
  r[0].product_name='바꿔도';assert.equal(list_incomplete_work()[0].product_name,item.product_name,'복사본을 돌려줘 내부 목록은 바뀌지 않음');
  set_db_work_cache(null,[]);assert.deepEqual(list_incomplete_work(),[],'계정이 바뀌거나 로그아웃하면 비움');assert.equal(db_work_cache_user(),null);
 }finally{delete globalThis.window;if(env.url===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=env.url;if(env.key===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=env.key;}
});
test('파일·함수·타입 계약과 안전: 요청된 경로·이름·WorkItem 타입 import, 동기 시그니처, 브라우저에 DB 목록을 영구 저장하지 않음, HOME 코드 변경 없음',()=>{
 const code=src('home_work_items.ts');
 assert.ok(code.includes('export function list_incomplete_work(): WorkItem[]')&&!/export async function list_incomplete_work/.test(code));
 assert.ok(code.includes('import type { WorkItem } from "@/features/home/work_items_card"'));
 assert.ok(code.includes('export async function refresh_incomplete_work')&&code.includes('(주상준 전달 사항)'));
 const dbpart=code.slice(code.indexOf('let db_cache'));assert.ok(!/localStorage\.setItem|sessionStorage|indexedDB/.test(dbpart),'DB 목록을 브라우저에 영구 복제하지 않음');
 assert.ok(!code.includes('service_role'));
});
