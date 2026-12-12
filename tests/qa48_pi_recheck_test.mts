import assert from 'node:assert/strict';
import test from 'node:test';
import {parse_pi, pi_same_value,match_product,pi_price_plan} from '@/features/export_documents/pi_import';
const buyerPI=(phone)=>[['Buyer','Sample Distributor'],['Phone',phone],[],['Description','Qty (PCS)','Price USD'],['Rice Cake','4','2']];
const read=(p)=>parse_pi(buyerPI(p),'fr').buyer.phone;
test('국가번호가 다른 바이어 전화는 수동으로 반영할 수 있어야 한다',()=>{
 const a='+1 917 555 0100',b=read('+91 91755 50100');
 console.log({current:a,parsed:b,same:pi_same_value('buyer.phone',a,b)});
 assert.equal(b,'+91 91755 50100');
 assert.equal(pi_same_value('buyer.phone',a,b),false);
});
test('정상 대조: 같은 프랑스 번호는 같게 본다',()=>{
 assert.equal(pi_same_value('buyer.phone','+33 1 23 45 67 89',read('+33 1 23 45 67 89')),true);
});
const header=['Description','Qty (PCS)','Unit Price (USD)'];
test('PI 밑의 포장명세 표를 같은 유상 품목에 다시 더하지 않는다',()=>{
 const grid=[header,['Rice Cake','10','2.00'],[],['Packing List'],['Description','Qty (PCS)','Cartons'],['Rice Cake','10','1']];
 const r=parse_pi(grid,'fr');
 console.log(r.items.map(i=>[i.name,i.qty,i.price]));
 const products=[{code:'Rice',name_ko:'가상 쌀떡',name_en:'Rice Cake',units_per_ctn:10}];
 const selected=r.items.map(i=>({...i,code:match_product(i.name,products),on:!!match_product(i.name,products)})).filter(i=>i.code);
 const totals=pi_price_plan(selected,products,null,'unit','USD',true,false);
 console.log('default selection', selected.map(i=>i.code),JSON.stringify(totals));
 assert.equal(totals.totals[0].pack,10);
});
test('정상 대조: 같은 표에서 생긴 공백 뒤에는 품목을 이어 읽는다',()=>{
 const r=parse_pi([header,['Rice Cake','10','2.00'],[],['Noodles','2','3.00']],'fr');
 assert.equal(r.items.length,2);
});


