import type { LabelDraft, LabelCountry, LabelPack } from './label_generator';
import type { ProductionInput, Entry, Party } from './label_output';
import type { MappedProduct } from '../adapters/product_api';
export const empty_entry = (): Entry => ({value:'',confirmed:false});
export const empty_party = (): Party => ({name:empty_entry(),address:empty_entry(),country:''});
// 가상 생산분 ID를 임의 발급하지 않고 담당자가 입력한다.
export function empty_production(product:MappedProduct,country:LabelCountry,pack:LabelPack):ProductionInput {
 return {product_id:product.source.item_id,country,pack,batch_id:'',export_id:'',manufactured_at:empty_entry(),expiry_at:empty_entry(),date_type:null,lot:empty_entry(),manufacturer:null,exporter:null,importer:null,operator:null};
}
export function change_entry(entry:Entry,value:string):Entry {return value===entry.value?entry:{value,confirmed:false};}
export function draft_stale(draft:LabelDraft,source:string,production?:string):boolean {return draft.source_signature!==source||draft.production_signature!==production;}
export function edit_review(draft:LabelDraft) {
 return {empty:draft.rows.filter(r=>!r.text.trim()).map(r=>r.label_ko),edited:draft.rows.filter(r=>r.status==='edited').map(r=>r.label_ko),legal_approval:false as const};
}

// 생산분 식별자가 달라지면 이전 생산분의 확인값을 재사용하지 않는다.
export function change_batch(input:ProductionInput,batch_id:string):ProductionInput {
 return batch_id===input.batch_id?input:{...input,batch_id,manufactured_at:empty_entry(),expiry_at:empty_entry(),lot:empty_entry(),date_type:null};
}
