import assert from 'node:assert/strict';
import {load_store,save_store} from '@/features/export_documents/storage';
const data=new Map();
let budget=Infinity;
const used=()=>Array.from(data.entries()).reduce((n,[k,v])=>n+k.length+v.length,0);
const local={
 getItem(k){return data.get(k)??null;},
 setItem(k,v){const before=data.get(k);data.set(k,v);if(used()<=budget)return;if(before===undefined)data.delete(k);else data.set(k,before);throw new DOMException('storage full','QuotaExceededError');},
};
globalThis.window={localStorage:local,sessionStorage:{getItem(){return '1';},setItem(){}}};
const a=load_store('a');a.doc.buyer.company='old';save_store(a,'a');
const b=load_store('b');b.doc.buyer.company='B';save_store(b,'b');
const aAgain=load_store('a');aAgain.doc.buyer.company='old';save_store(aAgain,'a');
budget = used()+100;
aAgain.doc.buyer.company='a'.repeat(75);
const returned=save_store(aAgain,'a');
const bAgain=load_store('b');bAgain.doc.buyer.company='B2';const returnedB=save_store(bAgain,'b');
const after=load_store('a');
console.log({aReported:returned,bReported:returnedB,oldRecovered:after.doc.buyer.company,expectedSize:75});
assert.equal(after.doc.buyer.company.length,75);
