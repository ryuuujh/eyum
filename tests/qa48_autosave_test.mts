import assert from 'node:assert/strict';
import {load_store,save_store} from '@/features/export_documents/storage';
function memory(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};}
globalThis.window={localStorage:memory(),sessionStorage:memory()};
const a=load_store('qa-a');a.doc.inv_no='QA-ALPHA';a.doc.buyer.company='ALPHA';assert.ok(save_store(a,'qa-a'));
assert.equal(load_store('qa-a').doc.buyer.company,'ALPHA');
const b=load_store('qa-b');assert.equal(b.doc.buyer.company,'');
b.doc.inv_no='QA-BETA';b.doc.buyer.company='BETA';assert.ok(save_store(b,'qa-b'));
assert.equal(load_store('qa-b').doc.buyer.company,'BETA');
const again=load_store('qa-a');console.log({expected:'ALPHA',afterSwitchBack:again.doc.buyer.company});
assert.equal(again.doc.buyer.company,'ALPHA','같은 탭에서 본인 계정으로 돌아오면 내 자동 저장 복원');
