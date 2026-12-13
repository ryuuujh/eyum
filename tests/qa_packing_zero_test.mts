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
async function calc(acc){accInput=acc;const so=await load_source();const doc=normalize_doc({items:{[product.code]:{pack:24,price:2}},accessories:{B:{qty:acc.packs.outer.units_per_ctn===100?1:4,price:0}},acc_boxes:2,shipper:{name:'TEST',reg:'000',addr:'TEST',attn:'TEST',tel:'0100',email:'test@example.com'}});const lp=product_lines(so.products,doc),la=accessory_lines(so.accessories,doc);return {doc,d:form_data(doc,'sg',lp,la),lp,la,issues:cipl_issues(doc,'sg',lp,la),block:cipl_blockers(doc,lp,la,{...so,country:'sg'})}}
// 2026-12-13(제품 관리 결정): 부속물품은 개당 순중량만 받는다. N.W = 개당 순중량 × 수량, 물품 G.W = N.W, 빈 박스 무게는 박스 칸 줄 G.W에.
// 그래서 부속물품 "총중량 < 순중량" 불일치는 더 생기지 않는다. 예전 CTN 값만 있고 개당 순중량이 없으면 저장을 막는다.
const reg=await calc(prepare({unit_weight_g:330}));
const no_unit=await calc(prepare());
// 이 송장은 예전 형식(acc_boxes 혼합 박스 수 2, 박스 번호 줄 없음)이라 0박스로 나가지 않게 번호를 다시 배정할 때까지 막는다 (PR #64 3차 ⑥)
assert.ok(reg.block.length===1&&reg.block[0].includes('Case No. 미입력')&&reg.block[0].includes('예전 저장본 박스 수 2개'),JSON.stringify(reg.block));
assert.ok(no_unit.block.some(s=>s.includes('개당 순중량 미등록')));
let xlsx;globalThis.URL.createObjectURL=b=>(xlsx=b,'blob:simulated');globalThis.document={createElement:()=>({style:{},click(){},remove(){}}),body:{appendChild(){}}};
const timeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...rest)=>{const t=timeout(fn,ms,...rest);if(ms===60000)t.unref();return t;};
const require=createRequire(pathToFileURL(process.cwd()+'/package.json'));const Excel=require('exceljs');
async function values(d){await download_cipl_xlsx(d);const book=new Excel.Workbook();await book.xlsx.load(await xlsx.arrayBuffer());const pl=book.getWorksheet('PL');return [23,24,25].map(i=>[pl.getCell('K'+i).value,pl.getCell('L'+i).value]);}
console.log('정상 예시 XLSX',JSON.stringify(await values(reg.d)));
const small=await calc(prepare({units_per_ctn:100,ctn_net_kg:0.6,ctn_gross_kg:0.8,unit_weight_g:4}));
assert.equal(small.la[0].qty,1);
console.log('얇은 가상 스티커 1개 혼합 박스',JSON.stringify({block:small.block,weight:small.d.pl.at(-1),sheet:small.block.length ? null : await values(small.d)}));
// 4g × 1개 = 0.004kg → 둘째 자리 반올림 0.00kg (이 시험의 송장은 부속물품 박스 번호를 넣지 않아 빈 박스 무게도 없음). G.W = N.W라 총중량 < 순중량은 생기지 않는다
const sp=small.d.pl.filter(x=>x.acc);
assert.ok(sp.length>0&&sp.every(x=>x.gw>=x.nw),'부속물품 PL G.W ≥ N.W');
assert.deepEqual(sp.map(x=>[x.nw,x.gw]),[[0,0]]);