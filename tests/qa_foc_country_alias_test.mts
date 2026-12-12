// Node 24, PR 사본에서 node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test <파일 경로> (react-server 없이도 됨)
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
// 저장소 공통 명령(--conditions=react-server)에서는 source.ts가 부르는 account_session(react 클라이언트)을 못 읽어, 다른 검토자 시험처럼 가짜 모듈로 바꾼다
registerHooks({ resolve(name, c, next) {
  if (name.endsWith('/account_session')) return { shortCircuit: true, url: 'data:text/javascript,export async function account_access_token(){return undefined}' };
  return next(name, c);
} });
const { fresh_doc } = await import('@/features/export_documents/defaults');
const { to_source_product } = await import('@/features/export_documents/source');
const { normalize_doc } = await import('@/features/export_documents/storage');
const { fta_decision } = await import('@/features/export_documents/fta_origin');
const { product_lines, fta_scope, fta_on_for, fta_scope_changed, free_origin_items, origin_unknown, origin_all_foreign, cipl_blockers, form_data } = await import('@/features/export_documents/calc');
const { download_cipl_xlsx, load_exceljs } = await import('@/features/export_documents/excel_export');

const product=(code, origin)=>{
  const f=(doc_key,raw)=>({doc_key,field:doc_key,raw,usable:true,status_label:'확인됨'});
  return to_source_product({code,name_ko:code,fields:[f('name_en',code),f('hs6','190590'),f('hsk10','1905909090'),f('origin_country',origin),f('units_per_ctn',1),f('ctn_net_kg',0.1),f('ctn_gross_kg',0.2)],packs:{unit:{net_content:100,net_unit:'g'},outer:{units_per_ctn:1,net_kg:0.1,gross_kg:0.2,size_cm:null}}});
};
async function inspect(sampleOrigin){
  const doc=fresh_doc();
  doc.currency='EUR';
  doc.shipper={name:'Test Foods',reg:'TEST',addr:'Test address',attn:'Test exporter',tel:'00000000',email:'test@example.invalid'};
  doc.items={PAID:{ctn:1,price:5900},SAMPLE:{ctn:1,price:0}};
  const products=[product('PAID','대한민국'),product('SAMPLE',sampleOrigin)];
  doc.fta_decl_for='한-EU FTA'; doc.fta_decl_scope=fta_scope(product_lines(products,doc),[]);
  const restored=normalize_doc(JSON.parse(JSON.stringify(doc)));
  const lines=product_lines(products,restored), acc=[];
  const blockers=cipl_blockers(restored,lines,acc,{failed_products:[],accessories_available:true,products,accessories:[],country:'fr'});
  if(blockers.length) return {allowed:false,decl:false,desc:'',blockers};
  const pick=fta_decision('fr',lines.reduce((sum,l)=>sum+l.amt,0),'EUR',null,origin_unknown(lines,acc),{on_for:fta_on_for(restored,lines,acc),scope_changed:fta_scope_changed(restored,lines,acc),all_foreign:origin_all_foreign(lines,acc),free_origin:free_origin_items(lines,acc)});
  const D=form_data(restored,'fr',lines,acc,pick);
  let blob;
  const before={doc:globalThis.document,url:URL.createObjectURL,tm:globalThis.setTimeout};
  try {
    globalThis.document={body:{appendChild(){}},createElement:()=>({style:{},click(){},remove(){}})};
    URL.createObjectURL=b=>{blob=b;return 'blob:fixture';};
    globalThis.setTimeout=(fn,ms,...args)=>ms===60000?0:before.tm(fn,ms,...args);
    await download_cipl_xlsx(D);
    const Excel=await load_exceljs(),wb=new Excel.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const ci=wb.getWorksheet('CI');
    const texts=ci.getSheetValues().flat(2).filter(v=>typeof v==='string');
    return {allowed:pick.can_on,decl:texts.some(t=>t.includes('preferential origin')),desc:D.ci[1].desc};
  } finally {globalThis.document=before.doc;URL.createObjectURL=before.url;globalThis.setTimeout=before.tm;}
}
test('프랑스행 무상 샘플의 확인된 제조국 표기에 따라 특혜 문안 허용이 달라지지 않는다', async()=>{
  const standard=await inspect('대한민국'),alias=await inspect('Korea (KR)');
  console.log({standard,alias});
  assert.equal(standard.allowed,false);
  assert.equal(standard.decl,false);
  assert.equal(alias.decl,false);
  assert.equal(alias.allowed,false);
});

