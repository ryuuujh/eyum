// Node 24. From a PR checkout: node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test <this file> (react-server 없이도 됨)
// Uses only artificial product rows. Serializes the real CI/PL workbook in memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
// 저장소 공통 명령(--conditions=react-server)에서는 source.ts가 부르는 account_session(react 클라이언트)을 못 읽어, 다른 검토자 시험처럼 가짜 모듈로 바꾼다
registerHooks({resolve(name,c,next){
 if (name.endsWith('/account_session')) return {shortCircuit:true,url:'data:text/javascript,export async function account_access_token(){return undefined}'};
 return next(name,c);
}});
const {fresh_doc}=await import('@/features/export_documents/defaults');
const {normalize_doc}=await import('@/features/export_documents/storage');
const {to_source_product}=await import('@/features/export_documents/source');
const {fta_decision}=await import('@/features/export_documents/fta_origin');
const {fta_scope, fta_scope_changed, fta_on_for, product_lines, origin_unknown, origin_all_foreign, form_data, cipl_blockers}=await import('@/features/export_documents/calc');
const {download_cipl_xlsx,load_exceljs}=await import('@/features/export_documents/excel_export');
const {build_lanes,lane_fields}=await import('@/features/export_declaration/rules');
const prod=(code,origin,usable=true)=>{
 const f=(field,raw,ok=true)=>({doc_key:field,field,raw,usable:ok,status_label:ok?'확인됨':'확인 필요'});
 return to_source_product({code,name_ko:code,fields:[f('name_en',code),f('hs6','190590'),f('hsk10','1905909090'),f('units_per_ctn',10),f('ctn_net_kg',2),f('ctn_gross_kg',3),f('origin_country',origin,usable)],packs:{unit:{net_content:100,net_unit:'g'},outer:{units_per_ctn:10,net_kg:2,gross_kg:3,size_cm:null}}});
};
function setup(products){
 const d=fresh_doc(); d.items=Object.fromEntries(products.map(p=>[p.code,{ctn:1,price:5}])); d.currency='EUR';
 d.shipper={name:'Example Foods',reg:'TEST REG',addr:'Test address',attn:'Test exporter',tel:'000000000',email:'example@example.invalid'};
 return d;
}
function render(d,products,country='fr'){
 const l=product_lines(products,d);const gaps=cipl_blockers(d,l,[],{failed_products:[],accessories_available:true,products,accessories:[],country});
 const pick=fta_decision(country, l.reduce((a,x)=>a+x.amt,0),'EUR',null,origin_unknown(l,[]),{on_for:fta_on_for(d,l,[]),scope_changed:fta_scope_changed(d,l,[]),all_foreign:origin_all_foreign(l,[])});
 return {l,gaps,pick,D:form_data(d,country,l,[],pick)};
}
async function workbook(data){
 const original={doc:globalThis.document, time:globalThis.setTimeout,url:URL.createObjectURL};
 let file;
 try{
  globalThis.document={body:{appendChild(){}},createElement:()=>({style:{},click(){},remove(){}})};
  URL.createObjectURL=b=>{file=b;return 'blob:test'};
  globalThis.setTimeout=(fn,ms,...args)=>ms===60000?0:original.time(fn,ms,...args);
  await download_cipl_xlsx(data);const excel=await load_exceljs();const wb=new excel.Workbook();await wb.xlsx.load(await file.arrayBuffer());
  const extract = text=>text.split('COUNTRY OF ORIGIN: ')[1].split('\n')[0];
  return [extract(wb.getWorksheet('CI').getCell('D8').text),extract(wb.getWorksheet('PL').getCell('H9').text)];
 }finally{globalThis.document=original.doc;globalThis.setTimeout=original.time;URL.createObjectURL=original.url;}
}
test('FTA 화면의 새 동의와 저장본에 대해 국가·품목 변경을 구분한다',()=>{
 const A=prod('A','대한민국'),B=prod('B','대한민국');
 const d=setup([A]); d.fta_decl_for='한-EU FTA'; d.fta_decl_scope=fta_scope(product_lines([A],d),[]);
 const restored=normalize_doc(structuredClone(d));
 assert.ok(render(restored,[A],'de').D.origin_decl);assert.equal(render(restored,[A],'ch').D.origin_decl,undefined);
 restored.items.B={ctn:1,price:10};assert.equal(render(restored,[A,B]).D.origin_decl,undefined);
 restored.fta_decl_scope=fta_scope(product_lines([A,B],restored),[]);assert.ok(render(restored,[A,B]).D.origin_decl);
});
test('확정된 중국산 단독, 한국·중국산 혼합, CI·PL 실제 XLSX',async()=>{
 for(const [ps,want] of [[[prod('A','중국')],'CHINA'],[[prod('A','대한민국'),prod('B','중국')],'KOREA, CHINA']]){
   const {D,gaps}=render(setup(ps),ps);assert.deepEqual(gaps,[]);assert.deepEqual(await workbook(D),[want,want]);
 }
});
test('확정 중국산 한 품목의 CI·PL과 수출신고 원산지국가가 일치한다',async()=>{
 const p=[prod('A','China')],d=setup(p),{l,D,gaps}=render(d,p);assert.deepEqual(gaps,[]);
 assert.deepEqual(await workbook(D),['CHINA','CHINA']);
 const lanes=build_lanes(l,[]);const cell=lane_fields(lanes[0],1,lanes.length,d,false).flatMap(x=>x.fields).find(x=>x.label==='원산지국가').cell;
 assert.equal(JSON.stringify(cell).includes('"KR"'),false,'수출신고 란사항에 KR이 제시됨: '+JSON.stringify(cell));
});
test('확정 중국산과 확인 전 베트남산을 같이 실어도 한국산으로 출력하지 않는다',async()=>{
 const p=[prod('A','China'),prod('B','Vietnam',false)],d=setup(p),{gaps,pick,D}=render(d,p);
 assert.equal(pick.add,false);
 if(gaps.length)return;
 const [ci,pl]=await workbook(D);assert.equal((ci+' '+pl).includes('KOREA'),false,'CI·PL '+JSON.stringify([ci,pl])+' 출력 가능');
});
