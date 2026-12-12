import assert from 'node:assert/strict';
import test from 'node:test';
import {fresh_store} from '@/features/export_documents/defaults';
import {load_store,save_store,STORE_KEY,owner_store_key} from '@/features/export_documents/storage';

function storage() {
  const data = new Map();
  return { getItem(key) {return data.get(key) ?? null;}, setItem(key,value) {data.set(key,String(value));}, removeItem(key) {data.delete(key);} };
}
function env(){
  const local = storage(), session = storage();
  globalThis.window={localStorage:local,sessionStorage:session};
  session.setItem('eyum_export_documents_session_v1','1');
  return local;
}
test('fresh normal A → B → A',()=>{
  env();
  const a=load_store('owner-a');a.doc.buyer.company='Buyer A';a.doc.shipper.name='Exporter A';assert.equal(save_store(a,'owner-a'),true);
  const b=load_store('owner-b');assert.equal(b.doc.buyer.company,'');assert.equal(b.doc.shipper.name,'Exporter A');b.doc.shipper.name='Exporter B';b.doc.buyer.company='Buyer B';save_store(b,'owner-b');
  const again=load_store('owner-a');assert.equal(again.doc.buyer.company,'Buyer A');assert.equal(again.doc.shipper.name,'Exporter B');
});
test('previous app autosave survives first new-app edit by B',()=>{
  const local=env();
  const a=fresh_store();a.doc.buyer.company='Buyer A';
  // 415ee43 wrote STORE_KEY only, including owner and the active doc.
  local.setItem(STORE_KEY,JSON.stringify({...a,owner:'owner-a'}));
  assert.equal(load_store('owner-a').doc.buyer.company,'Buyer A');
  const b=load_store('owner-b');assert.equal(b.doc.buyer.company,'');
  b.doc.buyer.company='Buyer B';assert.equal(save_store(b,'owner-b'),true);
  assert.equal(load_store('owner-a').doc.buyer.company,'Buyer A');
});
test('failure to persist per-account autosave is reported',()=>{
  const local=env();
  const a=load_store('owner-a');a.doc.buyer.company='old A'; save_store(a,'owner-a');
  const write=local.setItem;
  local.setItem = (key,value)=>{if(key===owner_store_key('owner-a')) throw new DOMException('quota full','QuotaExceededError');write(key,value);};
  a.doc.buyer.company='new A';
  const reported=save_store(a,'owner-a');
  const b=load_store('owner-b');b.doc.buyer.company='B';save_store(b,'owner-b');
  // (#48 11ad282 이후 점검) A 자리 쓰기가 계속 막혀 있으면 B 저장도 실패로 알리고 공통 자리(A의 최신 'new A')를 덮지 않는다 → A는 마지막에 입력한 값으로 돌아온다. 검토자 원본의 기대값 'old A'를 'new A'로 바꿈
  assert.deepEqual({reported,recovered:load_store('owner-a').doc.buyer.company},{reported:false,recovered:'new A'});
});
