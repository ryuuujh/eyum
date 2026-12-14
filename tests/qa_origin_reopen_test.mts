// Node 24. Copy to tests/, run node --import ./tests/ts_resolve_hook.mjs --test tests/qa_origin_reopen_test.mts
// 실제 OriginStatementScreen의 저장본 로드와 클릭 핸들러를 사용합니다. 브라우저 API와 React 훅에만 작은 대체 구현을 씁니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {ISSUER_KEY, SAVED_KEY, rows_signature} from '@/features/export_documents/origin_statement';
let cursor=0, effectCursor=0, states=[], deps=[], waiting=[];
const useState=(initial)=>{const i=cursor++;if(!(i in states)) states[i]=initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v}]};
const useEffect=(fn,keys)=>{const i=effectCursor++;if(!deps[i]||!keys.every((k,j)=>Object.is(deps[i][j],k))){deps[i]=keys;waiting.push(fn)}};
globalThis.qaHooks={useState,useEffect};
registerHooks({resolve(s,c,n){
  if(c.parentURL?.endsWith('/origin_statement_screen.tsx') && s==='react') return {shortCircuit:true,url:'data:text/javascript,export const {useState,useEffect}=globalThis.qaHooks'};
  if(c.parentURL?.endsWith('/origin_statement_screen.tsx') && s==='react-dom') return {shortCircuit:true,url:'data:text/javascript,export const createPortal=v=>v'};
  return n(s,c);
}});
const {OriginStatementScreen}=await import('@/features/export_documents/components/origin_statement_screen');
const find=(t,predicate)=>{
  if(Array.isArray(t))return t.map(n=>find(n,predicate)).find(Boolean);
  if(!t || typeof t!=='object')return null;
  return predicate(t)?t:find(t.props?.children,predicate);
};
async function reopen(saved){
  const current={title:'가상 상품',food_type:'시험 식품',rows:[{id:'i1',name:'콩',origin:'한국산',pending:'확인 필요'}]};
  const prior={...current,rows:[{id:'i1',name:'콩',origin:'한국산'}]};
  const entries=new Map([[ISSUER_KEY,JSON.stringify({company:'가상',ceo:'가상',reg:'가상',addr:'가상',tel:'가상',email:'가상'})]]);
  if(saved) entries.set(SAVED_KEY,JSON.stringify({demo:{...prior,base:rows_signature(prior.rows)}}));
  let printed=0,confirmed=0;
  globalThis.window={localStorage:{getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v)},addEventListener(){},confirm(){confirmed++;return false},print(){printed++}};
  globalThis.document={body:{dataset:{}}};
  states=[];deps=[];waiting=[];
  const draw=()=>{cursor=0;effectCursor=0;const tree=OriginStatementScreen({code:'demo',base:current});const scheduled=waiting;waiting=[];scheduled.forEach(f=>f());return tree;};
  draw();await new Promise(ok=>queueMicrotask(ok));const tree=draw();
  const banner=!!find(tree,n=>n.props?.role==='status');
  const button=find(tree,n=>n.type==='button'&&n.props.children==='인쇄 · PDF 저장');assert.ok(button);
  button.props.onClick();return {printed,confirmed,banner};
}
test('새로 여는 확인 전 원재료는 확인을 취소하면 인쇄하지 않는다',async()=>{
  const got=await reopen(false);assert.equal(got.confirmed,1);assert.equal(got.printed,0);
});
test('저장한 뒤 제품 원재료가 확인됨에서 확인 필요로 바뀌면 다시 연 확인서도 인쇄 전에 확인한다',async()=>{
  const got=await reopen(true);
  assert.equal(got.banner,true,'제품 자체 변경 안내는 이미 있음');
  assert.deepEqual({confirmed:got.confirmed,printed:got.printed},{confirmed:1,printed:0},'제품 원산지 확인 상태 변경 후 확인 없이 인쇄됨');
});
