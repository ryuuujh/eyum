// 복사한 PR 루트에서 실행합니다. node --import ./tests/ts_resolve_hook.mjs --test <이 파일>
import assert from 'node:assert/strict';
import test from 'node:test';
import {fresh_doc} from '@/features/export_documents/defaults';
import {normalize_doc} from '@/features/export_documents/storage';
import {fta_decision} from '@/features/export_documents/fta_origin';
import {product_lines, origin_unknown, origin_all_foreign, form_data, cipl_blockers} from '@/features/export_documents/calc';

const product=(code, origin) => ({code,name_ko:code,name_en:code,net_content:100,net_unit:'g',hs6:'190590',hsk10:'1905909090',hs_pending:null,units_per_ctn:10,ctn_net_kg:2,ctn_gross_kg:3,ctn_size_cm:null,unit_gross_g:null,origin_country:origin,origin_pending:null});
const e={ctn:1,price:10};
function generate(doc,products,country='fr'){
  doc.shipper={name:'Example Foods',reg:'TEST REG',addr:'Example address',attn:'Example exporter',tel:'000000000',email:'example@example.invalid'};
  const lines=product_lines(products,doc);
  assert.deepEqual(cipl_blockers(doc,lines,[],{failed_products:[],accessories_available:true,products,accessories:[],country}),[]);
  const pick=fta_decision(country,lines.reduce((a,l)=>a+l.amt,0),'EUR',null,origin_unknown(lines,[]),{on_for:doc.fta_decl_for,all_foreign:origin_all_foreign(lines,[])});
  return {data:form_data(doc,country,lines,[],pick),pick};
}
test('저장한 유럽연합 문안 동의가 스위스에서 풀리고 독일에서 유지된다',()=>{
  const doc=normalize_doc({...fresh_doc(),items:{A:e},fta_decl_for:'한-EU FTA'}); const source=[product('A','대한민국')];
  assert.equal(generate(doc,source,'de').pick?.add,true);assert.equal(generate(doc,source,'ch').pick?.add,false);
  const old=normalize_doc({...fresh_doc(),fta_decl_on:true,items:{A:e}});
  assert.equal(generate(old,source).pick?.add,false);
});
test('기존 품목 A만 확인한 후 같은 송장에 신규 품목 B를 넣으면 다시 확인하기 전까지 B의 특혜 원산지를 선언하지 않는다',()=>{
  const doc=fresh_doc();doc.items={A:e};doc.fta_decl_for='한-EU FTA';const A=product('A','대한민국');
  assert.equal(generate(doc,[A]).pick?.add,true);
  const reopened=normalize_doc(structuredClone(doc));reopened.items.B={ctn:2,price:5};
  const {data}=generate(reopened,[A,product('B','대한민국')]);
  assert.equal(data.ci.length,2);
  assert.equal(data.origin_decl,undefined, '신규 B의 제조국만 확인됐는데 다시 동의하기 전에도 CI에 두 품목을 포함하는 특혜 원산지 문안이 남음');
});
test('전 품목의 확인된 제조국이 China라면 CI 및 PL에 전체 원산지가 KOREA라고 기재되지 않는다',()=>{
  const doc=fresh_doc(); doc.items={A:e};doc.fta_decl_for='한-EU FTA';const {pick,data}=generate(doc,[product('A','China')]);
  assert.equal(pick?.add,false);
  assert.equal(data.origin_decl,undefined);
  assert.equal(/COUNTRY OF ORIGIN: KOREA/i.test(data.remark)||/COUNTRY OF ORIGIN: KOREA/i.test(data.pl_remark),false,'서류에 고정값 KOREA가 나옴');
});
