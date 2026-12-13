// Reviewed with Node 24 from app root. No shared DB or network.
import assert from 'node:assert/strict';
import {registerHooks,createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY','PRODUCT_WRITE_SERVICE_KEY','OPENAI_API_KEY']) delete process.env[key];
process.env.PRODUCT_SAMPLE_MODE='1';
registerHooks({resolve(name,c,next){
 if (name.endsWith('/account_session')) return {shortCircuit:true,url:'data:text/javascript,export async function account_access_token(){return undefined}'};
 return next(name,c);
}});
const {build_document_option}=await import('@/features/accessories/document_fields');
const {to_shared}=await import('@/features/products/share');
const {get_product_detail}=await import('@/features/products/data');
const {load_source}=await import('@/features/export_documents/source');
const {accessory_lines,product_lines,form_data,cipl_issues,cipl_blockers}=await import('@/features/export_documents/calc');
const {normalize_doc}=await import('@/features/export_documents/storage');
const {download_cipl_xlsx}=await import('@/features/export_documents/excel_export');
const detail=structuredClone(await get_product_detail('demo-tteokbokki'));
const keys=['units_per_ctn','ctn_net_kg','ctn_gross_kg','unit_gross_g'];
detail.exportInfo={...detail.exportInfo,product_id:detail.product.id,units_per_ctn:16,ctn_net_kg:2.4,ctn_gross_kg:3.58,unit_gross_g:180};
detail.statuses=detail.statuses.filter(s=>!keys.includes(s.field_key));
for(const key of keys)detail.statuses.push({entity_type:'product',entity_id:detail.product.id,field_key:key,status:'confirmed'});
const product=to_shared(detail,{for:'서류'});
const option={accessory_id:'A',option_id:'B',item_name:'가상 컵',item_name_en:'Virtual cup',hs6:'392490',units_per_ctn:10,ctn_net_kg:3.125,ctn_gross_kg:3.75,unit_weight_g:null};
let accInput;
const prepare=(vars={},statuses={})=>{const o={...option,...vars}; const flags=Object.keys(o).map(field=>({field_key:field,entity_type:['item_name','item_name_en'].includes(field)?'accessory':'accessory_option',entity_id:['item_name','item_name_en'].includes(field)?'A':'B',status:statuses[field]??'confirmed'}));return build_document_option(o,flags,false)};
globalThis.fetch=async url=> new Response(JSON.stringify(url.toString().includes('accessories')?[accInput]:url.toString().includes('selected=1')?[{code:product.code,name_ko:'가상 제품'}]:product));
async function calc(acc){accInput=acc;const so=await load_source();const doc=normalize_doc({items:{[product.code]:{pack:24,price:2}},accessories:{B:{qty:4,price:0}},acc_cartons:[{ctn:'1-2',id:'B',qty:4}],shipper:{name:'TEST',reg:'000',addr:'TEST',attn:'TEST',tel:'0100',email:'test@example.com'}});const lp=product_lines(so.products,doc),la=accessory_lines(so.accessories,doc);return {doc,d:form_data(doc,'sg',lp,la),lp,la,issues:cipl_issues(doc,'sg',lp,la),block:cipl_blockers(doc,lp,la,{...so,country:'sg'})}}
// 2026-12-13(제품 관리 결정): 부속물품은 CTN 입수·중량을 받지 않고 개당 순중량(unit_weight_g → packs.unit.gross_g)만 받는다.
// CI/PL: N.W = 개당 순중량 × 수량, 물품 G.W = N.W, 빈 박스 1.2kg × 박스 수는 PL 박스 칸 줄 G.W에. 예전 CTN 값이 통로에 남아 있어도 쓰지 않는다.
const reg=await calc(prepare());
assert.deepEqual([reg.la[0].nw,reg.la[0].gw,reg.la[0].ctn],[0,0,2],'개당 순중량이 없으면 CTN 값이 있어도 계산하지 않음');
assert.ok(reg.block.some(x=>x.includes('개당 순중량 미등록')),'개당 순중량 없으면 저장 막힘');
assert.deepEqual([reg.lp[0].full,reg.lp[0].part,reg.lp[0].part_gw],[1,8,2.14]);
assert.deepEqual(reg.d.pl[0].parts.map(p=>p.gw),[3.58,2.14]);
const good=await calc(prepare({unit_weight_g:330}));
assert.deepEqual(good.la.map(l=>[l.nw,l.gw]),[[1.32,1.32]],'330g × 4개');
assert.equal(good.block.some(x=>x.includes('순중량')),false);
const unconfirmed=await calc(prepare({unit_weight_g:330},{unit_weight_g:'needs_check'}));
assert.deepEqual(unconfirmed.la.map(l=>[l.nw,l.gw]),[[0,0]],'확인 전 값은 쓰지 않음');
assert.ok(unconfirmed.block.some(x=>x.includes('개당 순중량 미등록')));
assert.ok(unconfirmed.issues.some(x=>x.includes('제품 관리 확인 필요 · 개당 순중량')));
// PL 박스 칸 줄 G.W = 내용물 1.32kg + 빈 박스 1.2kg × 2박스
const acc_pl=good.d.pl.filter(x=>x.acc);
assert.deepEqual(acc_pl.map(x=>[x.nw,x.gw]),[[1.32,3.72]]);
assert.ok(acc_pl.every(x=>x.gw>=x.nw));
// 엑셀 PL에도 같은 N.W·G.W가 나간다 (부속물품 줄: N.W 1.32, G.W 3.72)
let xlsx;globalThis.URL.createObjectURL=b=>(xlsx=b,'blob:simulated');globalThis.document={createElement:()=>({style:{},click(){},remove(){}}),body:{appendChild(){}}};
const timeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...rest)=>{const t=timeout(fn,ms,...rest);if(ms===60000)t.unref();return t;};
await download_cipl_xlsx(good.d);const require=createRequire(pathToFileURL(process.cwd()+'/package.json')); const Excel=require('exceljs'); const book=new Excel.Workbook();await book.xlsx.load(await xlsx.arrayBuffer());
const pl=book.getWorksheet('PL');const rows=[];pl.eachRow((row)=>{const k=row.getCell(11).value,l=row.getCell(12).value;if(k===1.32)rows.push([k,l]);});
assert.deepEqual(rows,[[1.32,3.72]],'엑셀 PL 부속물품 줄');
