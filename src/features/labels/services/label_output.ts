import type { MappedProduct } from '../adapters/product_api';
import type { LabelDraft, LabelCountry, LabelPack } from './label_generator';
import type { DraftReview } from './draft_review';
import type { review_nutrition_label } from './nutrition_label';
import type { regulatory_evidence } from './regulatory_evidence';
// 실제 출력과 검토용 출력은 동일한 스냅샷을 이용한다. 이 단계에서는 인쇄 승인하지 않는다.
export type OutputModel = {
  schema_version: 1; draft: LabelDraft; review: DraftReview;
  nutrition: ReturnType<typeof review_nutrition_label>;
  evidence: ReturnType<typeof regulatory_evidence>; evidence_revision: string;
  dimensions: { width_mm: number; height_mm: number } | null;
  production?: ProductionReview;
  dimension_state: 'confirmed' | 'unconfirmed'; legal_approval: false; print_ready: false;
};
export type LabelArea = { width_mm: number; height_mm: number };
const positive_mm=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=5080;
// 제품 관리에서 확인된 부착 면적(가로·세로 mm). 확인 상태·단위·두 값이 모두 맞을 때만 쓴다.
export function product_label_area(product: MappedProduct, pack: LabelPack): LabelArea | null {
 const area=product.packs[pack].label_area_mm;
 const size=area && typeof area==='object' && 'w' in area && 'h' in area ? area : null;
 const field=product.fields.find(f=>f.key===`product.${pack==='unit'?'label_size':'outer_label_size'}`);
 const raw=field?.raw;
 return size && positive_mm(size.w) && positive_mm(size.h) && field?.status==='confirmed' && field.usable && raw && typeof raw==='object' && 'w' in raw && 'h' in raw && 'unit' in raw && raw.w===size.w && raw.h===size.h && raw.unit==='mm' ? {width_mm:size.w,height_mm:size.h}:null;
}
// 12/3 PM 결정: 부착 면적은 라벨에만 필요하므로 라벨 탭에서 입력한다. label_area(라벨 탭 입력값)가 올바르면 먼저 쓰고, 없으면 제품 관리 확인값을 쓴다.
export function build_output(product: MappedProduct, draft: LabelDraft, review: DraftReview,
 nutrition: OutputModel['nutrition'], evidence: OutputModel['evidence'], production?: ProductionReview, label_area?: LabelArea | null): OutputModel {
 const signature=JSON.stringify(product.source);
 const key=JSON.stringify([product.source.item_id,product.source.code,draft.country,draft.pack]);
 if (draft.key!==key || draft.source_signature!==signature || review.source_signature!==signature || draft.country!==review.country || draft.pack!==review.pack) throw new Error('출력 원자료·국가·포장 불일치');
 if ([nutrition,evidence].some(v=>v.country!==draft.country || v.pack!==draft.pack || v.source_signature!==signature)) throw new Error('영양표·근거 원자료 불일치');
 if(draft.production_signature!==production?.signature || (production && (production.source_signature!==signature || production.input.country!==draft.country || production.input.pack!==draft.pack || production.input.product_id!==product.source.item_id))) throw new Error('생산분 출력 정보 불일치');
 if(production) {
  const checked=review_production(product,draft.country,draft.pack,production.input);
  if(JSON.stringify(checked)!==JSON.stringify(production)) throw new Error('생산분 검토 결과 불일치');
  // 12/3: 제품 관리 값으로 미리 채운 줄(source_fill, 예: 제조원 이름)은 생산분 값이 비어 있을 때 그대로 둔다(apply_production과 같은 규칙).
 for(const row of draft.rows) if(Object.hasOwn(checked.values,row.key) && row.status!=='edited' && row.text!==checked.values[row.key] && !(row.source_fill && !checked.values[row.key])) throw new Error('생산분 표시 문구 불일치');
 }
 // 제품 API 기반 검토와 생산분 입력 검토를 동일 출력 스냅샷에 연결한다.
 const output_review=structuredClone(review), output_evidence=structuredClone(evidence);
 if(production) {
  const {values,reasons}=production;
  const updates:Record<string,{status:'review'|'input_needed';reason:string}>={
   A06:{status:values.operator?'review':'input_needed',reason:values.operator?'책임사업자 정보 입력됨 · 실제 소재지 및 법적 역할 확인 필요':'대상 시장 책임사업자 정보 확인 필요'},
   A09:{status:values.lot?'review':'input_needed',reason:values.lot?'실제 로트 입력됨 · 생산분 식별 및 포장별 표시 조건 확인 필요':'실제 로트 및 생산분 정보 확인 필요'},
   A10:{status:values.expiry_date?'review':'input_needed',reason:values.expiry_date?'실제 기한 입력됨 · 날짜 형식·품목별 의무 및 예외 검토':'실제 기한·유형·날짜 순서 확인 필요'},
  };
  for(const check of output_evidence.checks){
   const update=updates[check.id];if(!update)continue;
   const before=`${check.topic}: ${check.reason} (${check.reference})`;
   Object.assign(check,update);
   for(const group of output_review.groups)group.reasons=group.reasons.map(r=>r===before?`${check.topic}: ${check.reason} (${check.reference})`:r);
  }
  output_review.groups.push({id:'production',title:'생산분·책임사업자',rows:['production_date','expiry_date','lot','manufacturer','exporter','importer','operator'],reasons:[...reasons,'실제 표시 의무·현지어·사업자 역할은 별도 검토 필요']});
 }
 const evidence_revision=evidence.revision;
 if (!evidence_revision.trim()) throw new Error('근거 버전 누락');
 const entered=label_area && positive_mm(label_area.width_mm) && positive_mm(label_area.height_mm) ? {width_mm:label_area.width_mm,height_mm:label_area.height_mm} : null;
 const dimensions=entered ?? product_label_area(product,draft.pack);
 return structuredClone({schema_version:1,draft,review:output_review,nutrition,evidence:output_evidence,evidence_revision,...(production?{production}:{}),dimensions,dimension_state:dimensions?'confirmed':'unconfirmed',legal_approval:false,print_ready:false});
}

// 제품 마스터와 생산분/수출 건은 분리한다. 확인된 입력도 법적 승인으로 승격하지 않는다.
export type Entry = { value: string; confirmed: boolean };
export type Party = { name: Entry; address: Entry; country: string };
export type LocalParty = Party & { role: string };
export type ProductionInput = {
 batch_id: string; product_id: string; export_id: string; country: LabelCountry; pack: LabelPack;
 manufactured_at: Entry; expiry_at: Entry; date_type: 'best_before'|'use_by'|'other'|null;
 lot: Entry; manufacturer: Party|null; exporter: Party|null; importer: Party|null;
 operator: (Party & {role:string})|null;
 // S2-B: 화면에서는 현지 사업자를 한 목록으로 입력한다. 사업자마다 역할을 구분하며 여러 명을 허용한다.
 // 목록이 비어 있으면 기존 importer/operator 단일 입력 방식으로 처리한다.
 local_parties?: LocalParty[];
};
export const operator_roles = {fr:['importer','food_business_operator'],sg:['importer','distributor','agent']} as const;
const eu = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
const text = (e: Entry|undefined): string => e?.confirmed === true && typeof e.value === 'string' ? e.value.trim() : '';
function valid_date(v:string) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000'))return false;
 const d=new Date(`${v}T00:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
const party_text=(p:Party|null)=>p&&text(p.name)&&text(p.address)&&/^[A-Z]{2}$/.test(p.country)?`${text(p.name)}\n${text(p.address)}`:'';
export function review_production(product:MappedProduct, country:LabelCountry, pack:LabelPack, input:ProductionInput) {
 if(input.product_id!==product.source.item_id || input.country!==country || input.pack!==pack || !input.batch_id.trim() || !input.export_id.trim())throw new Error('생산분·제품·수출국·포장 불일치');
 const snapshot=structuredClone(input);
 const reasons:string[]=[];
 const values:Record<string,string>={};
 const put=(key:string,value:string,reason:string)=>{values[key]=value;if(!value)reasons.push(reason);};
 const m=text(snapshot.manufactured_at),e=text(snapshot.expiry_at);
 const order_ok=!(valid_date(m)&&valid_date(e)&&e<m);
 const type_ok= snapshot.date_type==='best_before'||snapshot.date_type==='use_by';
 const expected=product.date_type==='소비기한'?'use_by':product.date_type==='품질유지기한'?'best_before':null;
 const type_matches=!expected||expected===snapshot.date_type;
 put('production_date',valid_date(m)&&order_ok?m:'','실제 제조일 확인 필요 또는 날짜 순서 오류');
 // 기간에서 날짜를 계산하거나 미확정 기한 유형을 추정하지 않는다.
 const format=(v:string)=>v.split('-').reverse().join('/');
 const prefix=country==='fr'?(snapshot.date_type==='use_by'?'À consommer jusqu’au : ':'À consommer de préférence avant le : '):(snapshot.date_type==='use_by'?'Use by: ':'Best before: ');
 put('expiry_date',valid_date(e)&&order_ok&&type_ok&&type_matches?prefix+format(e):'','실제 기한·유형·날짜 순서 확인 필요');
 put('lot',text(snapshot.lot),'실제 로트 번호 확인 필요');
 // S2-B: 제조원 이름은 제품 관리 확인값만 사용한다. 제품 관리에서 확인되지 않았으면 라벨에서 대신 확정하지 않는다.
 const master=product.fields.find(f=>f.key==='product.manufacturer_name');
 const master_name=master?.status==='confirmed'&&master.usable&&typeof master.raw==='string'?master.raw.trim():null;
 const mf=snapshot.manufacturer;
 put('manufacturer',mf&&master_name&&text(mf.name)===master_name?party_text(mf):'',master_name?'제조원 주소·소재국 확인 필요 (이름은 제품 관리 확인값)':'제품 관리의 완제품 제조원 확인 필요');
 put('exporter',party_text(snapshot.exporter),'수출자 이름·주소 확인 필요');
 const eligible=(p:Party|null)=>p&&(country==='fr'?eu.has(p.country):p.country==='SG')&&!/대한민국|서울|\b(?:south korea|republic of korea|korea|seoul)\b/i.test(text(p.address));
 const roles=operator_roles[country] as readonly string[];
 const locals=snapshot.local_parties??[];
 if(locals.length){
  // 한 목록 방식과 기존 단일 입력을 동시에 쓰면 어느 쪽이 맞는지 알 수 없으므로 거부한다.
  if(snapshot.importer||snapshot.operator)throw new Error('현지 사업자 입력 방식 중복');
  // 하나라도 역할·소재지·주소가 확인되지 않으면 일부만 표시하지 않고 전체를 보류한다.
  const valid=locals.every(p=>eligible(p)&&roles.includes(p.role)&&party_text(p));
  const unique=(list:LocalParty[])=>[...new Set(list.map(p=>party_text(p)))].join('\n\n');
  if(!valid)reasons.push('현지 사업자 중 역할·소재지·주소 확인이 필요한 항목 있음');
  put('importer',valid?unique(locals.filter(p=>p.role==='importer')):'','대상 시장 수입자 정보 확인 필요');
  put('operator',valid?unique(locals):'','대상 시장 책임사업자 역할·소재지·주소 확인 필요');
 } else {
  put('importer',eligible(snapshot.importer)?party_text(snapshot.importer):'','대상 시장 수입자 정보 확인 필요');
  const op=snapshot.operator;
  put('operator',op&&eligible(op)&&roles.includes(op.role)?party_text(op):'','대상 시장 책임사업자 역할·소재지·주소 확인 필요');
  if(snapshot.operator?.role==='importer'&&values.importer&&values.operator&&values.importer!==values.operator){values.importer='';values.operator='';reasons.push('수입자와 책임사업자 수입자 정보 불일치');}
 }
 return {input:snapshot,source_signature:JSON.stringify(product.source),signature:JSON.stringify(snapshot),values,reasons,legal_approval:false as const};
}
export type ProductionReview=ReturnType<typeof review_production>;
// 12/3 PM 결정: 라벨 필수 사항(생산분·사업자) 입력을 초안 재생성 없이 미리보기에 바로 반영한다.
// 직접 수정한 줄은 건드리지 않는다. 생산분 값이 비어 있고 제품 관리 값으로 미리 채운 줄(source_fill)은 그대로 둔다.
// 입력이 없으면(production 없음) 해당 줄을 비운다.
export const production_row_keys=['production_date','expiry_date','lot','manufacturer','exporter','importer','operator'] as const;
export function apply_production(draft:LabelDraft, production?:ProductionReview):LabelDraft {
 if(production&&(draft.source_signature!==production.source_signature||draft.country!==production.input.country||draft.pack!==production.input.pack||JSON.parse(draft.key)[0]!==production.input.product_id))throw new Error('생산분 초안 불일치');
 const keys=new Set<string>(production_row_keys);
 const rows=draft.rows.map(row=>{
  if(!keys.has(row.key)||row.status==='edited')return row;
  const value=production?.values[row.key]??'';
  if(!value&&row.source_fill)return row;
  return {...row,text:value,meaning:null,status:value?'candidate' as const:'pending' as const,reason:production?'생산분·사업자 입력 기반 검토 후보 · 현지 표시 형식 및 법적 책임 확인 필요':'라벨 필수 사항 입력 필요'};
 });
 const next:LabelDraft={...draft,rows};
 if(production)next.production_signature=production.signature;else delete next.production_signature;
 return next;
}
export function attach_production(draft:LabelDraft, production:ProductionReview):LabelDraft {
 if(draft.edited||draft.source_signature!==production.source_signature||draft.country!==production.input.country||draft.pack!==production.input.pack||JSON.parse(draft.key)[0]!==production.input.product_id)throw new Error('생산분 초안 불일치 또는 수정본 덮어쓰기 금지');
 return {...draft,production_signature:production.signature,rows:draft.rows.map(row=>Object.hasOwn(production.values,row.key)?{...row,text:production.values[row.key],meaning:null,status:production.values[row.key]?'candidate':'pending',reason:'생산분·사업자 입력 기반 검토 후보 · 현지 표시 형식 및 법적 책임 확인 필요'}:row)};
}
