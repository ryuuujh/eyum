import type { LabelDraft, LabelCountry, LabelPack } from './label_generator';
import type { ProductionInput, Entry, Party, LocalParty } from './label_output';
import type { MappedProduct } from '../adapters/product_api';
// @ts-expect-error -- Node 직접 실행용 확장자
import { recheck_country_inputs } from './source_refresh.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { is_iso_country } from './country_codes.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { shared_checks } from './output_checks.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { party_field_problem, valid_expiry_reason } from './production_safety.ts';
export const empty_entry = (): Entry => ({value:'',confirmed:false});
export const empty_party = (): Party => ({name:empty_entry(),address:empty_entry(),country:''});
// 12/6 개발 묶음 A(E12·E13): 새로 추가하는 사업자의 소재국 기본값. 수입자·책임사업자는 수출국(FR·SG), 수출자는 한국(KR).
// 기본값은 "새 입력칸"에만 채운다. 이미 있는 사업자·저장본·직접 고친 값은 바꾸지 않고, 수출국을 바꿔도 다른 국가의 입력을 건드리지 않는다.
export const local_party_default_country:Record<LabelCountry,string>={fr:'FR',sg:'SG'};
export const exporter_default_country='KR';
export const empty_local_party=(country:LabelCountry):LocalParty=>({...empty_party(),country:local_party_default_country[country],role:''});
export const empty_exporter=():Party=>({...empty_party(),country:exporter_default_country});
// 입력 전 초기값에는 식별자가 없다. 사용자가 생산분 정보를 처음 입력할 때 ensure_ids로 한 번만 발급한다.
export function empty_production(product:MappedProduct,country:LabelCountry,pack:LabelPack):ProductionInput {
 return {product_id:product.source.item_id,country,pack,batch_id:'',export_id:'',manufactured_at:empty_entry(),expiry_at:empty_entry(),date_type:null,lot:empty_entry(),manufacturer:null,exporter:null,importer:null,operator:null,local_parties:[]};
}

// 12/9: 화면이 새 생산분을 만들 때의 기본값 — 제조일·로트 번호는 "입력 안 함"(회색·입력 불가)이고, 체크하면 수동으로 입력한다. 기한은 제조일이 없으므로 직접 입력한다.
// empty_production 자체는 예전 저장본과 같은 의미(값 없음 = 입력함)를 유지한다(기존 저장본·검토 로직 호환).
export function initial_production(product:MappedProduct,country:LabelCountry,pack:LabelPack):ProductionInput {
 return {...empty_production(product,country,pack),manufactured_enabled:false,lot_enabled:false};
}

// 2026-12-11(최유진, 담당자 요청): [직접 입력] 체크를 없앴다.
// 표시 여부(manufactured_enabled·lot_enabled)는 값으로 정한다 — 값이 있으면 라벨에 표시, 비워 두면 표시하지 않음(로트는 생략 조건 확인, label_output.lot_omission_problem).
// 예전 저장본의 "체크 켬 + 빈 값"·"체크 끔 + 값 남음"도 화면에 보이는 값 기준으로 맞춘다(화면에 없는 값이 인쇄되거나, 끌 수 없는 빈 필수 칸이 남지 않게).
// 2026-12-13(PR #59 리뷰 ③): SG "포장에 LOT 식별 표시가 이미 인쇄되어 있음" 확인(output_checks.sg_lot_printed)은 그 생산분의 포장에 대한 확인이다.
//  확인한 뒤 로트 번호를 넣었거나(넣었다 지운 경우 포함) 제조일·기한을 바꾸면 다른 생산분일 수 있으므로 확인을 푼다 —
//  예전에는 확인이 남아, 새 LOT 입력 → 제조일 변경 → LOT 삭제 뒤에 다시 묻지 않고 LOT 줄 없이 출력됐다.
//  방금 체크한 경우(앞 상태에서 체크가 꺼져 있었음)는 그대로 둔다.
export function reset_lot_omission(prev:ProductionInput,next:ProductionInput):ProductionInput {
 if(next.output_checks?.sg_lot_printed!==true||prev.output_checks?.sg_lot_printed!==true)return next;
 const lot_touched=prev.lot.value.trim()!==''||next.lot.value.trim()!=='';
 const dates_changed=prev.manufactured_at.value!==next.manufactured_at.value||prev.expiry_at.value!==next.expiry_at.value;
 return lot_touched||dates_changed?{...next,output_checks:{...next.output_checks,sg_lot_printed:false}}:next;
}
export function with_entry_flags(input:ProductionInput):ProductionInput {
 const manufactured_enabled=input.manufactured_at.value.trim()!=='',lot_enabled=input.lot.value.trim()!=='';
 return input.manufactured_enabled===manufactured_enabled&&input.lot_enabled===lot_enabled?input:{...input,manufactured_enabled,lot_enabled};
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
 if (input.expiry_override && input.expiry_override_source !== JSON.stringify(product.source)) {
   input=without_expiry_override(input);
   // 변경된 기간을 계산할 수 없을 때도 전 제품 자료로 정정한 날짜를 그대로 쓰지 않는다.
   input={...input,expiry_manual:false,expiry_at:empty_entry()};
 }
 if (input.check_context && input.check_context.source !== JSON.stringify(product.source)) {
   input={...input};
   delete input.output_checks;
   delete input.check_context;
 }
 if(input.country_answers)input=recheck_country_inputs(input,JSON.stringify(product.source));
 // 제품 관리 값이 달라진 저장본에서는 과거 분석 수치를 새 배합에 적용하지 않는다.
 if (input.organic_acid_g !== undefined && input.organic_acid_source !== JSON.stringify(product.source)) {
   input={...input};
   delete input.organic_acid_g;
   delete input.organic_acid_source;
 }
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
// 12/8(46): 실제 달력에 있는 YYYY-MM-DD인지(직접 입력 기한을 보존할 만큼 유효한지) 판정한다. 새 정책 없음.
export function valid_iso_date(value:string):boolean {
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
 if(!m)return false;
 const y=Number(m[1]),mo=Number(m[2])-1,d=Number(m[3]),t=new Date(Date.UTC(y,mo,d));
 return t.getUTCFullYear()===y&&t.getUTCMonth()===mo&&t.getUTCDate()===d;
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
 return end.getUTCFullYear()>9999 ? null : end.toISOString().slice(0,10);
}

// 표시 기한과 계산값을 독립적으로 비교한다. 저장본의 expiry_manual 플래그는 근거로 쓰지 않는다.
// 제품 원자료는 저장 시 production.source_signature 한 곳에만 남기고 불러올 때 다시 연결한다.
function expiry_basis(input:ProductionInput,period:unknown) {
 return JSON.stringify([input.product_id,input.batch_id,input.export_id,input.country,input.pack,
  input.manufactured_enabled!==false,input.manufactured_at.value,input.expiry_at.value,period,
  input.lot.value,input.date_type,input.output_checks?.fr_date_ddm===true,input.output_checks?.fr_date_dlc===true]);
}
export function expiry_discrepancy(input:ProductionInput,period:unknown) {
 const actual=input.expiry_at.value.trim();
 const made=input.manufactured_at.value.trim();
 if(input.manufactured_enabled===false||!input.manufactured_at.confirmed||!input.expiry_at.confirmed||!valid_iso_date(actual)||actual<made)return null;
 const expected=auto_expiry(made,period);
 if(!expected||expected===actual)return null;
 const reason=typeof input.expiry_override?.reason==='string'?input.expiry_override.reason:'';
 const confirmation=valid_expiry_reason(reason)?JSON.stringify([expiry_basis(input,period),expected,reason]):null;
 const confirmed=confirmation!==null&&input.expiry_override?.confirmation===confirmation;
 return {expected,actual,reason,confirmation,confirmed};
}
function without_expiry_override(input:ProductionInput):ProductionInput {
 if(!input.expiry_override&&input.expiry_override_source===undefined)return input;
 const next={...input};
 delete next.expiry_override;
 delete next.expiry_override_source;
 return next;
}
// 12/4: 저장본의 부착 면적을 입력칸 값으로 되돌린다. 저장 때 비어 있었으면(dimensions 없음) 빈칸 그대로 — 기본값으로 채우지 않는다.
// saved_input(저장 당시 입력칸 값)이 있으면 그대로(빈칸 포함). 예전 저장본처럼 없으면 출력 치수로만 복원하고, 그것도 없으면 빈칸.
// 12/8(STEP 4): 부착 면적 입력(합본 A+B·A·B)은 제품·수출국·포장별로 독립 관리한다. 이전에는 키에 수출국이 없어 한 화면에서 프랑스↔싱가포르를 바꾸면 같은 제품·포장의 면적이 서로 따라 보였다.
export const area_key_of=(product_code:string,country:string,pack:string):string=>JSON.stringify([product_code,country.toLowerCase(),pack]);
export type AreaParts={info:{w:string;h:string};nutrition:{w:string;h:string}};
export function restored_area(dim:{width_mm:number;height_mm:number}|null|undefined,saved_input?:{w:string;h:string;compact?:boolean;parts?:AreaParts}|null):{w:string;h:string;compact?:boolean;parts?:AreaParts} {
 // 12/7: A·B 분리 출력 면적(parts)이 저장돼 있으면 저장 당시 입력칸 값 그대로 복원한다(없으면 빈 칸).
 if(saved_input)return {w:String(saved_input.w),h:String(saved_input.h),...(saved_input.compact===true?{compact:true}:{}),...(saved_input.parts?{parts:{info:{w:String(saved_input.parts.info.w),h:String(saved_input.parts.info.h)},nutrition:{w:String(saved_input.parts.nutrition.w),h:String(saved_input.parts.nutrition.h)}}}:{})};
 return dim?{w:String(dim.width_mm),h:String(dim.height_mm)}:{w:'',h:''};
}
// 직접 기한 입력 안내: 제품 관리 기한을 자동 계산하지 못하는 이유(원문 보존). 계산할 수 있으면 null.
export function period_note(period:unknown):string|null {
 if(parse_period(period))return null;
 const text=typeof period==='string'?period.trim():'';
 if(!text)return '제품 관리 기한(기간) 없음 · 직접 입력 필요';
 return `제품 관리 기한 “${text.length>30?`${text.slice(0,30)}…`:text}”은 기준이 모호해 자동 계산 안 함 · 날짜 직접 입력 필요`;
}
// 기간을 읽을 수 있으면 기한 입력값을 자동 계산값으로 맞춘다(제조일 미입력이면 비움). 못 읽으면 직접 입력값을 그대로 둔다.
// 12/7: 기한을 사용자가 직접 입력해야 하는 경우. 수동 정정을 켰거나, 제조일을 입력하지 않거나, 제품 관리 기간을 읽을 수 없을 때.
export function expiry_is_manual(input:ProductionInput,period:unknown):boolean {
 return input.expiry_manual===true||input.manufactured_enabled===false||!parse_period(period);
}
export function with_auto_expiry(input:ProductionInput,period:unknown):ProductionInput {
 if(!parse_period(period)||input.manufactured_enabled===false||input.expiry_manual===true)return input; // 직접 입력(수동 정정·제조일 미입력)한 기한은 자동 계산이 덮지 않는다. // 제조일을 입력하지 않기로 했으면 자동 계산하지 않고 직접 입력한 기한을 둔다(12/7 E06).
 const value=input.manufactured_at.confirmed?auto_expiry(input.manufactured_at.value,period):null;
 const expiry_at:Entry=value?{value,confirmed:true}:{value:'',confirmed:false};
 return input.expiry_at.value===expiry_at.value&&input.expiry_at.confirmed===expiry_at.confirmed?input:{...input,expiry_at};
}
// 12/4(PR #26 추가 수정 J): 불러온 저장본은 저장 당시 제조일·기한을 그대로 둔다(화면이 자동 재계산하지 않음).
// 사용자가 제조일을 바꾼 순간에만 기한을 맞춘다: 기간을 읽을 수 있으면 새 제조일 + 기간 − 1일로 다시 계산하고,
// 읽을 수 없으면(1.5년·범위·복합·미등록 등) 이전 기한을 그대로 확정하지 않고 비운 뒤 직접 입력을 안내한다. 제조일 외 입력(로트·사업자 등)만 바뀌면 기한은 건드리지 않는다.
export function expiry_on_date_change(prev:ProductionInput,next:ProductionInput,period:unknown,loaded:boolean):{input:ProductionInput;note:string|null} {
 if(next.expiry_override&&expiry_basis(prev,period)!==expiry_basis(next,period))next=without_expiry_override(next);
 // 유효한 제조일을 고치거나 지우면 이전 생산분의 직접 정정 날짜를 승계하지 않는다.
 // 저장본을 열기만 한 경우에는 원래 값을 보여 주고 검토 단계에서 차이를 확인한다.
 if(prev.manufactured_enabled!==false&&prev.manufactured_at.value&&prev.manufactured_at.value!==next.manufactured_at.value&&
    (next.manufactured_enabled!==false||!next.manufactured_at.value.trim())){
  if(!next.manufactured_at.value.trim()||!parse_period(period)){
   return {input:{...next,expiry_manual:false,expiry_at:empty_entry()},note:'제조일 변경 · 기한 직접 입력 필요'};
  }
  if(next.expiry_manual===true){
   return {input:with_auto_expiry({...next,expiry_manual:false},period),note:'제조일 변경 · 기한 재계산'};
  }
 }
 // 12/8(발견 사항 24): 제조일 체크를 끈 뒤 다시 켠 순간(명시적 조작)에만 기한을 자동 계산으로 되돌린다. 저장본(loaded)이어도 이 조작에는 적용하고, 단순히 열거나 다른 입력을 바꿀 때는 건드리지 않는다.
 //  - 제조일이 유효하고 제품 관리 기간을 읽을 수 있으면: 수동 정정 체크를 끄고 기존 공식(제조일 + 기간 − 1일)으로 계산한 기한을 쓴다.
 //  - 근거가 없으면(기간 없음·해석 불가·제조일 비어 있음·무효): 날짜를 만들지 않고 직접 입력한 기한·제조일 값을 그대로 둔다(직접 입력 상태 유지, 안내만).
 if(prev.manufactured_enabled===false&&next.manufactured_enabled!==false){
  const value=parse_period(period)&&next.manufactured_at.confirmed?auto_expiry(next.manufactured_at.value,period):null;
  if(value)return {input:{...next,expiry_manual:false,expiry_at:{value,confirmed:true}},note:'제조일 재사용 · 기한을 제품 관리 기간으로 재계산'};
 // 12/8(발견 사항 46): 계산 근거가 없을 때 사용자가 입력해 둔 유효한 날짜 기한은 지우지 않는다. 제조일을 끈 채 직접 입력한 기한은 "수동 정정" 표시가 없어 그냥 두면 켜자마자 자동 계산(빈 제조일 → 빈 기한)으로 지워지므로 직접 입력 상태(expiry_manual)로 고정한다.
  // 제조일을 입력한 뒤 기한 [직접 입력] 체크를 끄면 자동 계산으로 돌아간다. 날짜 형식이 아닌 값은 새로 고정하지 않는다.
  const keep=valid_iso_date(next.expiry_at.value)&&next.expiry_manual!==true;
  return {input:keep?{...next,expiry_manual:true}:next,note:!parse_period(period)?'제품 관리 기한 기간 확인 불가 · 직접 입력한 기한 유지 · 기한 확인 필요':keep?'제조일 미입력 · 기한 자동 계산 안 함 · 직접 입력한 기한 유지 · 제조일 입력 후 기한 [직접 입력] 체크 해제 시 자동 계산':'제조일 확인 불가 · 직접 입력한 기한 유지 · 제조일 입력 필요'};
 }
 // 수동 정정 체크를 끈 순간에도 제조일이 바뀐 때와 같이 자동 계산으로 되돌린다.
 const unlocked=prev.expiry_manual===true&&next.expiry_manual!==true;
 if(!loaded||(prev.manufactured_at.value===next.manufactured_at.value&&!unlocked))return {input:next,note:null};
 if(parse_period(period)){const input=with_auto_expiry(next,period);return {input,note:input.expiry_at.value?'제조일 변경 · 기한 재계산':null};}
 if(!next.expiry_at.value&&!prev.expiry_at.value)return {input:next,note:null};
 return {input:{...next,expiry_at:empty_entry()},note:'제조일 변경 · 제품 관리 기한 자동 계산 불가 · 이전 기한 삭제 · 기한 직접 입력 필요'};
}
// 12/6 개발 묶음 A(Q): [새 값으로 다시 채우기]를 명시적으로 눌렀을 때의 기한 처리. 제품 관리의 최신 기간을 읽을 수 있으면 제조일 + 기간 − 1일로 다시 계산한다.
// 읽을 수 없으면(소수·범위·개봉 후 등) 새 기한을 만들지 않고 입력값을 그대로 두며, 직접 입력·확인이 필요하다고 안내한다. 제조일·로트·사업자 등 다른 입력은 건드리지 않는다.
// (불러온 저장본을 그냥 열 때는 이 함수를 쓰지 않는다 — 저장 당시 기한 유지.)
export function refill_expiry(input:ProductionInput,period:unknown):{input:ProductionInput;note:string|null} {
 if(input.manufactured_enabled===false||input.expiry_manual===true)return {input,note:null};
 if(!parse_period(period))return {input,note:`${period_note(period)} 저장된 기한 유지 · 확인 필요`};
 const next=with_auto_expiry(input,period);
 if(next.expiry_at.value===input.expiry_at.value)return {input:next,note:null};
 return {input:next,note:next.expiry_at.value?'제품 관리 새 기한(기간)으로 기한 재계산':'제조일 없음 · 기한 계산 불가 · 제조일 입력 필요'};
}
// 12/3 PM 결정: 같은 제품·수출국에서 포장(개별포장↔외박스)을 바꾸면, 바꾼 포장에 아직 입력이 없을 때 다른 포장의 생산분 입력을 이어받는다.
// 외박스는 같은 생산분의 개별포장을 담으므로 제조일·기한·로트·현지 사업자·수출자를 그대로 쓴다. 바꾼 포장에서 고쳐 쓰면 그때부터 따로 저장된다.
export function carry_production(from:ProductionInput,pack:LabelPack):ProductionInput {
 const copy=structuredClone(without_expiry_override(from));
 // 국가별 추가 확인에는 1회 제공량·식사 대용 구분·포장 표시의 실제 문구가 포함된다.
 delete copy.country_answers;
 delete copy.source_recheck;
 delete copy.previous_source_notes;
 delete copy.country_answers_source;
 // 12/10(검토 4): 제품의 생산분·날짜는 이어받아도 "제품 포장에 LOT 식별 표시가 인쇄되어 있음" 확인은 포장마다 실물이 달라 이어받지 않는다(새 포장에서 새로 확인).
 delete copy.lot_alternative;
 // 2026-12-10(최유진): 출력 전 확인(복합 원재료 등)도 포장마다 실물이 달라 이어받지 않는다.
 // 2026-12-13(담당자 결정): 개별포장과 외박스는 입수·총중량 말고 내용이 같아 공통 [확인]은 이어받는다. 포장마다 다른 확인(output_checks.pack_specific_checks)만 뺀다.
 const shared=shared_checks(copy.output_checks);
 if(Object.keys(shared).length)copy.output_checks=shared;else delete copy.output_checks;
 return {...copy,pack};
}
// 12/7(채주현 피드백 7·8, 기업·PM 최종 확인 대상): 포장(개별포장↔외박스)을 처음 바꿀 때 한 번만 지금 포장의 생산분·현지 사업자를 새 포장으로 복사한다(최초 이어받기).
// 이후에는 포장별로 따로 관리한다: 한 포장에서 추가·수정·삭제해도 다른 포장은 바뀌지 않는다. 새 포장에 이미 입력이나 저장본(pinned)이 있으면 절대 덮어쓰지 않는다.
// 복사는 깊은 복사(structuredClone)라 복수 사업자의 역할·사업자명·주소·소재국 코드가 그대로 옮겨지고 서로 참조를 공유하지 않는다. 식별자가 아직 없는 불완전한 입력은 복사하지 않는다.
export function snapshot_on_switch(contexts:Record<string,ProductionInput>,pinned:Record<string,boolean>,from_key:string|null,to_key:string|null,to_pack:LabelPack):Record<string,ProductionInput> {
 if(!from_key||!to_key||from_key===to_key||contexts[to_key]||pinned[to_key])return contexts;
 const from=contexts[from_key];
 if(!from||!from.batch_id.trim()||!from.export_id.trim())return contexts;
 return {...contexts,[to_key]:carry_production(from,to_pack)};
}
// 12/3 PM: 수출자는 선택 항목이지만, 한 칸이라도 입력하면 라벨에 쓰이도록 사업자명·주소·소재국을 모두 요구한다(라벨 표시 조건과 같음).
// 12/6(E12): 소재국 기본값 KR만 남아 있는 것은 "입력한 것"으로 보지 않는다(기본값만으로 수출자가 등록된 것이 아님). 사업자명·주소를 쓰거나 소재국을 KR 아닌 값으로 고치면 입력으로 본다.
export function exporter_entered(p:Party|null):boolean {
 if(!p)return false;
 const country=p.country.trim();
 return p.name.value.trim()!==''||p.address.value.trim()!==''||(p.contact??'').trim()!==''||(country!==''&&country!==exporter_default_country);
}
export function exporter_missing(p:Party|null):string[] {
 if(!p||!exporter_entered(p))return [];
 const filled={name:!party_field_problem('name',p.name.value),address:!party_field_problem('address',p.address.value),country:p.country.trim()!==''};
 return [...(filled.name?[]:['제조원 사업자명']),...(filled.address?[]:['제조원 주소']),...(filled.country?(is_iso_country(p.country.trim())?[]:['제조원 소재국 코드 확인']):['제조원 소재국'])];   // 2026-12-13: 입력 칸 이름이 [제조원 (선택)]
}
// 12/3 PM 결정: [저장]은 라벨 필수 사항의 빨간 칸(필수 입력 빈칸)이 없을 때만 누를 수 있다.
// 화면의 빨간 표시(production_form·부착 면적)와 같은 기준으로 빈 칸 이름 목록을 돌려준다. 기한은 자동 계산이면 제조일로 판단한다.
export function required_missing(input:ProductionInput|null,period:unknown,area_ok:boolean):string[] {
 const out:string[]=[];
 const empty=(e:Entry)=>!e.value.trim();
 const date_on=!input||input.manufactured_enabled!==false; // 12/7(E06): 제조일을 입력하지 않기로 했으면 제조일은 필수가 아니고, 기한은 직접 입력해야 한다.
 if(date_on&&(!input||empty(input.manufactured_at)))out.push('제조일');
 if((input?expiry_is_manual(input,period):!parse_period(period))&&(!input||empty(input.expiry_at)))out.push('기한');
 if((!input||input.lot_enabled!==false)&&(!input||empty(input.lot)))out.push('로트 번호'); // 12/7: 로트를 넣지 않기로 했으면 필수가 아니다.
 if(!area_ok)out.push('라벨 부착 면적');
 // 2026-12-11(담당자 결정): 현지 사업자는 한 곳만(첫 번째) 검사한다 — 화면에 한 줄만 있고 라벨에도 첫 한 곳만 나온다(label_output).
 const parties=(input?.local_parties??[]).slice(0,1);
 if(!parties.length)out.push('현지 사업자');
 parties.forEach(p=>{
  // 2026-12-11: 역할 선택 삭제(label_output 참고) → 역할은 빈칸이 아니다.
  if(party_field_problem('name',p.name.value))out.push(`현지 사업자 사업자명`);
  if(party_field_problem('address',p.address.value,input?.country))out.push(`현지 사업자 주소`);
  if(!p.country.trim())out.push(`현지 사업자 소재국`);
  else if(!is_iso_country(p.country.trim()))out.push(`현지 사업자 소재국 코드 확인`); // 12/6(E14): 목록에 없는 코드는 정상값으로 보지 않는다.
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
 return batch_id===input.batch_id?input:{...without_expiry_override(input),batch_id,manufactured_at:empty_entry(),expiry_at:empty_entry(),expiry_manual:false,lot:empty_entry(),date_type:null,
   country_answers:undefined,country_answers_source:undefined,source_recheck:undefined,previous_source_notes:undefined};
}
