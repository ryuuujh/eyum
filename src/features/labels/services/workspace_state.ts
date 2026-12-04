import type { LabelDraft, LabelCountry, LabelPack } from './label_generator';
import type { ProductionInput, Entry, Party } from './label_output';
import type { MappedProduct } from '../adapters/product_api';
export const empty_entry = (): Entry => ({value:'',confirmed:false});
export const empty_party = (): Party => ({name:empty_entry(),address:empty_entry(),country:''});
// 입력 전 초기값에는 식별자가 없다. 사용자가 생산분 정보를 처음 입력할 때 ensure_ids로 한 번만 발급한다.
export function empty_production(product:MappedProduct,country:LabelCountry,pack:LabelPack):ProductionInput {
 return {product_id:product.source.item_id,country,pack,batch_id:'',export_id:'',manufactured_at:empty_entry(),expiry_at:empty_entry(),date_type:null,lot:empty_entry(),manufacturer:null,exporter:null,importer:null,operator:null,local_parties:[]};
}

// S2-B: 내부 식별자는 화면에 입력받지 않고 자동 발급한다. 이미 있는 식별자는 절대 다시 만들지 않는다.
export function make_id(prefix:string):string {
 const random=typeof globalThis.crypto?.randomUUID==='function'?globalThis.crypto.randomUUID():`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,12)}`;
 return `${prefix}-${random}`;
}
export function ensure_ids(input:ProductionInput,next_id:(prefix:string)=>string=make_id):ProductionInput {
 const batch_id=input.batch_id.trim()?input.batch_id:next_id('batch');
 const export_id=input.export_id.trim()?input.export_id:next_id('export');
 if(!batch_id.trim()||!export_id.trim()||batch_id===export_id)throw new Error('내부 식별자 발급 실패');
 return batch_id===input.batch_id&&export_id===input.export_id?input:{...input,batch_id,export_id};
}

// S2-B: 기한 종류와 완제품 제조원 이름은 제품 관리가 원본이다. 라벨에서 다시 고르거나 입력하지 않는다.
export function product_date_type(product:MappedProduct):ProductionInput['date_type'] {
 return product.date_type==='소비기한'?'use_by':product.date_type==='품질유지기한'?'best_before':null;
}
export function product_manufacturer_name(product:MappedProduct):string|null {
 const field=product.fields.find(f=>f.key==='product.manufacturer_name');
 return field?.status==='confirmed'&&field.usable&&typeof field.raw==='string'&&field.raw.trim()?field.raw.trim():null;
}
// 화면에 보여 줄 생산분 입력값에 제품 관리 값을 덮어쓴다. 제품 관리 값이 미확인이면 비워 두어 보류되게 한다.
export function with_product_terms(input:ProductionInput,product:MappedProduct):ProductionInput {
 const date_type=product_date_type(product);
 const name=product_manufacturer_name(product);
 const manufacturer=input.manufacturer?{...input.manufacturer,name:name?{value:name,confirmed:true}:empty_entry()}:null;
 const same=date_type===input.date_type&&JSON.stringify(manufacturer)===JSON.stringify(input.manufacturer);
 return same?input:{...input,date_type,manufacturer};
}
// 12/3 PM 결정: 실제 기한은 제조일 + 제품 관리 기한(기간, 예: "12개월")으로 자동 계산한다.
// 계산 규칙(기업 확인 필요): 제조일을 첫날로 세어 제조일 + 기간 − 1일 (2026-11-01 + 12개월 → 2027-10-31). 더한 달에 같은 날이 없으면 그 달 말일 기준.
// 12/4(PR #26 의견 1): 기간 문구 전체가 "양의 정수 + 단위"(개월·달·년·일, month·year·day)일 때만 계산한다. 앞에 "제조일로부터"·뒤에 "간·이내" 정도만 허용.
// 부분 일치로 읽지 않는다 — "1.5년"을 "5년"으로, "6~12개월"을 "12개월"로, "개봉 후 3개월"을 "3개월"로 읽던 오류. 소수·범위·복합("1년 6개월")·개봉 후 등 기준이 모호하면 null(원문 보존, 직접 입력).
// 계산 정책(제조일 + 기간 − 1일)은 그대로이며 법령상 검증 완료가 아니다.
const period_pattern=/^\s*(?:제조일(?:로부터|부터)?\s*)?(\d+)\s*(개월|달|months?|년|years?|일|days?)\s*(?:간|이내)?\s*$/i;
export function parse_period(text:unknown):{n:number;unit:'day'|'month'|'year'}|null {
 if(typeof text!=='string')return null;
 const found=period_pattern.exec(text);
 if(!found)return null;
 const n=Number(found[1]);
 if(!Number.isInteger(n)||n<=0||n>3650)return null;
 const unit=found[2].toLowerCase();
 return {n,unit:/^(개월|달|month)/.test(unit)?'month':/^(년|year)/.test(unit)?'year':'day'};
}
export function auto_expiry(manufactured:string,period:unknown):string|null {
 const p=parse_period(period);
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(manufactured.trim());
 if(!p||!m)return null;
 const y=Number(m[1]),mo=Number(m[2])-1,d=Number(m[3]);
 const base=new Date(Date.UTC(y,mo,d));
 if(base.getUTCFullYear()!==y||base.getUTCMonth()!==mo||base.getUTCDate()!==d)return null;
 let end:Date;
 if(p.unit==='day')end=new Date(Date.UTC(y,mo,d+p.n));
 else{
  const months=mo+(p.unit==='year'?p.n*12:p.n);
  const ty=y+Math.floor(months/12),tm=months%12;
  const last=new Date(Date.UTC(ty,tm+1,0)).getUTCDate();
  end=new Date(Date.UTC(ty,tm,Math.min(d,last)));
 }
 end.setUTCDate(end.getUTCDate()-1);
 return end.toISOString().slice(0,10);
}
// 12/4: 저장본의 부착 면적을 입력칸 값으로 되돌린다. 저장 때 비어 있었으면(dimensions 없음) 빈칸 그대로 — 기본값으로 채우지 않는다.
// saved_input(저장 당시 입력칸 값)이 있으면 그대로(빈칸 포함). 예전 저장본처럼 없으면 출력 치수로만 복원하고, 그것도 없으면 빈칸.
export function restored_area(dim:{width_mm:number;height_mm:number}|null|undefined,saved_input?:{w:string;h:string}|null):{w:string;h:string} {
 if(saved_input)return {w:String(saved_input.w),h:String(saved_input.h)};
 return dim?{w:String(dim.width_mm),h:String(dim.height_mm)}:{w:'',h:''};
}
// 직접 기한 입력 안내: 제품 관리 기한을 자동 계산하지 못하는 이유(원문 보존). 계산할 수 있으면 null.
export function period_note(period:unknown):string|null {
 if(parse_period(period))return null;
 const text=typeof period==='string'?period.trim():'';
 if(!text)return '제품 관리에 기한(기간)이 없어 직접 입력해요.';
 return `제품 관리 기한 “${text.length>30?`${text.slice(0,30)}…`:text}”은 기준이 모호해 자동 계산하지 않아요. 날짜를 직접 입력하세요.`;
}
// 기간을 읽을 수 있으면 기한 입력값을 자동 계산값으로 맞춘다(제조일 미입력이면 비움). 못 읽으면 직접 입력값을 그대로 둔다.
export function with_auto_expiry(input:ProductionInput,period:unknown):ProductionInput {
 if(!parse_period(period))return input;
 const value=input.manufactured_at.confirmed?auto_expiry(input.manufactured_at.value,period):null;
 const expiry_at:Entry=value?{value,confirmed:true}:{value:'',confirmed:false};
 return input.expiry_at.value===expiry_at.value&&input.expiry_at.confirmed===expiry_at.confirmed?input:{...input,expiry_at};
}
// 12/4(PR #26 추가 수정 J): 불러온 저장본은 저장 당시 제조일·기한을 그대로 둔다(화면이 자동 재계산하지 않음).
// 사용자가 제조일을 바꾼 순간에만 기한을 맞춘다: 기간을 읽을 수 있으면 새 제조일 + 기간 − 1일로 다시 계산하고,
// 읽을 수 없으면(1.5년·범위·복합·미등록 등) 이전 기한을 그대로 확정하지 않고 비운 뒤 직접 입력을 안내한다. 제조일 외 입력(로트·사업자 등)만 바뀌면 기한은 건드리지 않는다.
export function expiry_on_date_change(prev:ProductionInput,next:ProductionInput,period:unknown,loaded:boolean):{input:ProductionInput;note:string|null} {
 if(!loaded||prev.manufactured_at.value===next.manufactured_at.value)return {input:next,note:null};
 if(parse_period(period)){const input=with_auto_expiry(next,period);return {input,note:input.expiry_at.value?'제조일이 바뀌어 기한을 다시 계산했어요.':null};}
 if(!next.expiry_at.value&&!prev.expiry_at.value)return {input:next,note:null};
 return {input:{...next,expiry_at:empty_entry()},note:'제조일이 바뀌었지만 제품 관리 기한을 자동 계산할 수 없어 이전 기한을 비웠어요. 기한을 직접 입력하세요.'};
}
// 12/3 PM 결정: 같은 제품·수출국에서 포장(개별포장↔외박스)을 바꾸면, 바꾼 포장에 아직 입력이 없을 때 다른 포장의 생산분 입력을 이어받는다.
// 외박스는 같은 생산분의 개별포장을 담으므로 제조일·기한·로트·현지 사업자·수출자를 그대로 쓴다. 바꾼 포장에서 고쳐 쓰면 그때부터 따로 저장된다.
export function carry_production(from:ProductionInput,pack:LabelPack):ProductionInput {
 return {...structuredClone(from),pack};
}
// 12/3 PM: 수출자는 선택 항목이지만, 한 칸이라도 입력하면 라벨에 쓰이도록 사업자명·주소·소재국을 모두 요구한다(라벨 표시 조건과 같음).
export function exporter_missing(p:Party|null):string[] {
 if(!p)return [];
 const filled={name:p.name.value.trim()!=='',address:p.address.value.trim()!=='',country:p.country.trim()!==''};
 if(!filled.name&&!filled.address&&!filled.country)return [];
 return [...(filled.name?[]:['수출자 사업자명']),...(filled.address?[]:['수출자 주소']),...(filled.country?[]:['수출자 소재국'])];
}
// 12/3 PM 결정: [저장]은 라벨 필수 사항의 빨간 칸(필수 입력 빈칸)이 없을 때만 누를 수 있다.
// 화면의 빨간 표시(production_form·부착 면적)와 같은 기준으로 빈 칸 이름 목록을 돌려준다. 기한은 자동 계산이면 제조일로 판단한다.
export function required_missing(input:ProductionInput|null,period:unknown,area_ok:boolean):string[] {
 const out:string[]=[];
 const empty=(e:Entry)=>!e.value.trim();
 if(!input||empty(input.manufactured_at))out.push('제조일');
 if(!parse_period(period)&&(!input||empty(input.expiry_at)))out.push('기한');
 if(!input||empty(input.lot))out.push('로트 번호');
 if(!area_ok)out.push('라벨 부착 면적');
 const parties=input?.local_parties??[];
 if(!parties.length)out.push('현지 사업자');
 parties.forEach((p,i)=>{
  const n=parties.length>1?` ${i+1}`:'';
  if(!p.role)out.push(`현지 사업자${n} 역할`);
  if(empty(p.name))out.push(`현지 사업자${n} 사업자명`);
  if(empty(p.address))out.push(`현지 사업자${n} 주소`);
  if(!p.country.trim())out.push(`현지 사업자${n} 소재국`);
 });
 out.push(...exporter_missing(input?.exporter??null));
 return out;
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
