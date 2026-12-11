// Project root, Node 24: node --import ./tests/ts_resolve_hook.mjs --test ./qa_origin_lanes_followup.mts
import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';
registerHooks({resolve(specifier, context, next) {
  if (specifier.endsWith('/account_session')) return {shortCircuit:true, url:'data:text/javascript,export async function account_access_token(){return undefined}'};
  return next(specifier, context);
}});
const {fresh_doc}=await import('@/features/export_documents/defaults');
const {to_source_product}=await import('@/features/export_documents/source');
const {form_data,product_lines,cipl_blockers}=await import('@/features/export_documents/calc');
const {build_declaration,lane_fields}=await import('@/features/export_declaration/rules');
const {download_cipl_xlsx,load_exceljs}=await import('@/features/export_documents/excel_export');

async function workbook_origins(data) {
  const original={doc:globalThis.document,time:globalThis.setTimeout,url:URL.createObjectURL};
  let xlsx;
  try {
    globalThis.document={body:{appendChild(){}},createElement:()=>({style:{},click(){},remove(){}})};
    globalThis.setTimeout=(fn,ms,...args)=>ms===60000?0:original.time(fn,ms,...args);
    URL.createObjectURL=b=>{xlsx=b;return 'blob:sample'};
    await download_cipl_xlsx(data);
    const excel=await load_exceljs(), wb=new excel.Workbook();
    await wb.xlsx.load(await xlsx.arrayBuffer());
    return [['CI','D8'],['PL','H9']].map(([sheet,cell])=>wb.getWorksheet(sheet).getCell(cell).text.split('COUNTRY OF ORIGIN: ')[1].split('\n')[0]);
  } finally {
    globalThis.document=original.doc; globalThis.setTimeout=original.time; URL.createObjectURL=original.url;
  }
}

function product(code,hs,origin,usable=true) {
  const field=(field,raw,approved=true)=>({doc_key:field,field,raw,usable:approved,status_label:approved?'확인됨':'확인 필요'});
  return to_source_product({code,name_ko:code,fields:[field('name_en',code),field('hs6',hs.slice(0,6)),field('hsk10',hs),field('origin_country',origin,usable),field('units_per_ctn',10),field('ctn_net_kg',1),field('ctn_gross_kg',2)],packs:{unit:{net_content:100,net_unit:'g'},outer:{units_per_ctn:10,net_kg:1,gross_kg:2,size_cm:null}}});
}
function draft(products) {
  const doc=fresh_doc();
  doc.dest_country='fr';
  doc.shipper={name:'Sample Exporter',reg:'TEST',addr:'Sample address',attn:'Sample worker',tel:'000000000',email:'sample@example.invalid'};
  doc.items=Object.fromEntries(products.map(p=>[p.code,{ctn:1,price:2}]));
  const lines=product_lines(products,doc);
  const blockers=cipl_blockers(doc,lines,[],{failed_products:[],accessories_available:true,products,accessories:[],country:'fr'});
  const table=build_declaration({doc,country:'fr',lines,acc:[],cipl_blocked:blockers.length>0});
  const cells=table.lanes.map((lane,i)=>lane_fields(lane,i+1,table.lanes.length,doc,blockers.length>0).flatMap(section=>section.fields).find(f=>f.label==='원산지국가').cell);
  const data=form_data(doc,'fr',lines,[]);
  return {ci:data.origin,cells,blockers,gaps:table.gaps.lan.filter(s=>s.includes('원산지')),data};
}
const china=product('China item','1905909090','China');
const second=(hs,origin,usable)=>product('Second item',hs,origin,usable);
test('같은 HS에서 두 개의 확정 원산지는 복사할 단일 국가를 제시하지 않는다',()=>{
  const actual=draft([china,second('1905909090','Vietnam',true)]);
  assert.deepEqual(actual.cells.map(x=>x.kind),['fix']); assert.match(actual.ci,/CHINA/);
});
test('다른 HS의 두 확정 원산지는 CN, VN으로 구분한다',()=>{
  const actual=draft([china,second('2103909090','Vietnam',true)]);
  assert.deepEqual(actual.cells.map(x=>x.code),['CN','VN']);
});
test('다른 HS의 베트남산 확인 전 란에 대한민국을 제시하지 않는다',()=>{
  const actual=draft([china,second('2103909090','Vietnam',false)]);
  assert.equal(actual.ci,'CHINA');
  assert.ok(actual.blockers.some(s=>s.includes('원산지')));
  assert.equal(actual.cells[0].code,'CN');
  assert.equal(actual.cells[1].kind,'fix',JSON.stringify({ci:actual.ci,cells:actual.cells,blockers:actual.blockers,gaps:actual.gaps}));
});
test('원산지 미입력인 별도 란에도 CI에 없는 대한민국을 제시하지 않는다',async()=>{
  const actual=draft([china,second('2103909090','',true)]);
  assert.equal(actual.ci,'CHINA');
  assert.equal(actual.cells[0].code,'CN');
  assert.deepEqual(actual.blockers,[]);
  const xlsx=await workbook_origins(actual.data);
  assert.deepEqual(xlsx,['CHINA','CHINA']);
  assert.equal(actual.cells[1].kind,'fix',JSON.stringify({xlsx,cells:actual.cells,gaps:actual.gaps}));
});
