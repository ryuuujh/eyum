import type { MappedProduct } from '../adapters/product_api';
import type { LabelDraft, LabelCountry, LabelPack } from './label_generator';
import type { DraftReview } from './draft_review';
import type { review_nutrition_label } from './nutrition_label';
import type { regulatory_evidence } from './regulatory_evidence';
import type { OutputCheckId } from './output_checks';
import type { CountryAnswers } from './country_review';
import type { CheckContext } from './check_context';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { is_iso_country } from './country_codes.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { party_field_problem } from './production_safety.ts';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { expiry_discrepancy } from './workspace_state.ts';
// @ts-expect-error -- Node 직접 실행용 확장자
import { recheck_country_inputs } from './source_refresh.ts';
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
  // 12/3: 제품 관리 값으로 미리 채운 줄(source_fill)은 생산분 값이 비어 있을 때 그대로 둔다(apply_production과 같은 규칙). 제조원 줄은 예외(생산분 입력만 씀, 2026-12-13).
 for(const row of draft.rows) if(Object.hasOwn(checked.values,row.key) && row.status!=='edited' && row.text!==checked.values[row.key] && !(row.key!=='manufacturer' && row.source_fill && !checked.values[row.key])) throw new Error('생산분 표시 문구 불일치');
 }
 // 제품 API 기반 검토와 생산분 입력 검토를 동일 출력 스냅샷에 연결한다.
 const output_review=structuredClone(review), output_evidence=structuredClone(evidence);
 if(production) {
  const {values,reasons}=production;
  const updates:Record<string,{status:'review'|'input_needed';reason:string}>={
   A06:{status:values.operator?'review':'input_needed',reason:values.operator?'현지 사업자 정보 입력됨 · 실제 소재지 확인 필요':'대상 시장 현지 사업자 정보 확인 필요'},
   A09:production.input.lot_enabled===false?(production.lot_rule_ok?{status:'review',reason:lot_omit_note(production.input.country)}:{status:'input_needed',reason:lot_omit_reason(production.input.country)}):{status:values.lot?'review':'input_needed',reason:values.lot?'실제 로트 입력됨 · 생산분 식별 및 포장별 표시 조건 확인 필요':'실제 로트 및 생산분 정보 확인 필요'},
   A10:{status:values.expiry_date?'review':'input_needed',reason:values.expiry_date?'실제 기한 입력됨 · 날짜 형식·품목별 의무 및 예외 검토':'실제 기한·유형·날짜 순서 확인 필요'},
  };
  for(const check of output_evidence.checks){
   const update=updates[check.id];if(!update)continue;
   const before=`${check.topic}: ${check.reason} (${check.reference})`;
   Object.assign(check,update);
   for(const group of output_review.groups)group.reasons=group.reasons.map(r=>r===before?`${check.topic}: ${check.reason} (${check.reference})`:r);
  }
  // 과거 저장본의 직접 수정 줄도 생산분 입력과 일치해야 최종 저장·부착용 출력이 가능하다.
  const conflicts=draft.rows.filter(row=>(row.key==='expiry_date'||row.key==='lot')&&row.text!==values[row.key])
   .map(row=>(row.key==='expiry_date'?'기한':'로트 번호')+' 문구가 생산분 입력과 다릅니다. 제품 정보로 다시 채우고 해당 값을 확인하세요.');
  output_review.groups.push({id:'production',title:'생산분·책임사업자',rows:['production_date','expiry_date','lot','manufacturer','exporter','importer','operator'],reasons:[...reasons,...conflicts,'실제 표시 의무·현지어는 별도 검토 필요']});
 }
 const evidence_revision=evidence.revision;
 if (!evidence_revision.trim()) throw new Error('근거 버전 누락');
 const entered=label_area && positive_mm(label_area.width_mm) && positive_mm(label_area.height_mm) ? {width_mm:label_area.width_mm,height_mm:label_area.height_mm} : null;
 const dimensions=entered ?? product_label_area(product,draft.pack);
 return structuredClone({schema_version:1,draft,review:output_review,nutrition,evidence:output_evidence,evidence_revision,...(production?{production}:{}),dimensions,dimension_state:dimensions?'confirmed':'unconfirmed',legal_approval:false,print_ready:false});
}

// 제품 마스터와 생산분/수출 건은 분리한다. 확인된 입력도 법적 승인으로 승격하지 않는다.
export type Entry = { value: string; confirmed: boolean };
// contact: 선택 연락처(전화·이메일 등 자유 입력). 지금은 [제조원 (선택)](저장 칸 exporter)에만 쓴다(12/7). 없으면 라벨에 넣지 않는다.
export type Party = { name: Entry; address: Entry; country: string; contact?: string };
// 2026-12-10(최유진, 담당자 결정): 저장된 사업자 목록(재사용)을 없애 saved_id·saved_fp·saved_role 표시도 뺐다. 예전 저장본에 남아 있어도 읽을 때 쓰지 않는다.
export type LocalParty = Party & { role: string };
export type ProductionInput = {
 batch_id: string; product_id: string; export_id: string; country: LabelCountry; pack: LabelPack;
 manufactured_at: Entry;
 // 12/7(E06): 제조일 표시 여부. 없거나 true면 지금처럼 제조일을 입력·표시(기본), false면 제조일을 입력하지 않고 라벨에도 넣지 않는다(입력해 둔 값은 남기되 쓰지 않음). 예전 저장본에는 이 값이 없어 기본(표시)으로 읽는다.
 manufactured_enabled?: boolean;
 expiry_at: Entry;
 // 12/7: 기한 수동 정정. true면 자동 계산(제조일 + 기간 − 1일) 대신 직접 입력한 기한을 쓴다. 없거나 false면 제품 관리 기간으로 자동 계산(기본). 기간을 못 읽거나 제조일을 입력하지 않으면 어차피 직접 입력이다.
 expiry_manual?: boolean; date_type: 'best_before'|'use_by'|'other'|null;
 expiry_override?: {reason:string;confirmation?:string};
 expiry_override_source?: string; // 화면 전용. 저장본은 생산분의 source_signature로 복원한다.
 lot: Entry;
 // 12/7: 로트 번호 표시 여부. 없거나 true면 입력·표시(기본), false면 입력하지 않고 라벨에도 넣지 않는다(국가·품목별 표시 의무 확인은 별도).
 lot_enabled?: boolean;
 // 12/9(발견 사항 59): 싱가포르에서 별도 LOT를 표시하지 않을 때, 제품 포장에 LOT 식별 표시(배치 번호·생산 코드·제조 공장과 생산 로트를 추적할 수 있는 날짜 표시 등)가 이미 인쇄되어 있다는 사용자 확인. 이 확인 없이는 LOT 생략 불가(2026-01-30부터).
 lot_alternative?: boolean;   // 2026-12-13부터 쓰지 않음(예전 저장본 호환용 필드, 읽지 않음) — output_checks.sg_lot_printed
 // 2026-12-10(최유진, 2단계): 출력 전 사람이 확인한 항목(services/output_checks.ts의 id → 체크 여부). 포장별로 저장하고 다른 포장으로 이어받지 않는다.
 // 2026-12-10(최유진, 4단계 후속): na_instructions·na_storage = 비어 있는 조건부 항목(조리 방법, 외박스 보관 방법)이 이 제품·포장에 해당 없음 → 라벨에서 줄을 뺀다.
 // 2026-12-10(최유진, 레퍼런스 대조): fr_date_ddm·fr_date_dlc = 담당자가 고른 프랑스 기한 종류(EU 제24조). 고르기 전에는 FR 기한 줄을 만들지 않는다.
 output_checks?: Partial<Record<OutputCheckId, boolean>>;
 check_context?: CheckContext; // 화면 전용. 복원할 때 저장 당시 원자료·문구에서 만든다.
 country_answers?: CountryAnswers;
 source_recheck?: boolean; // 제품 변경 전 수기로 입력한 표시와 근거가 남아 있는 상태
 previous_source_notes?: string[]; // 계산에 쓰지 않는 이전 조제 조건·분석값
 country_answers_source?: string; // 저장 시 원자료 중복을 피하고, 복원 시 생산분의 source_signature를 사용한다.
 // 분석자료에서 확인한 완제품 기준량당 총량. 생산분 저장 시 기존 source_signature를 함께 사용한다.
 organic_acid_g?: string;
 organic_acid_source?: string; // 화면 전용. 저장본에서는 생산분의 source_signature로 복원한다.
 manufacturer: Party|null; exporter: Party|null; importer: Party|null;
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
// 12/6(E14): 소재국은 ISO 3166-1 목록에 있는 코드만 정상값(형식만 맞는 XX·ZZ 등은 거부).
// 12/7: 현지 사업자로 쓸 수 있는 소재국·주소인지(프랑스=EU 국가, 싱가포르=SG, 한국 주소 제외). 검토(review_production)와 사업자 저장 목록이 같은 기준을 쓴다.
export function eligible_local_party(country:LabelCountry,p:Party|null):boolean {
 return Boolean(p&&!party_field_problem('address',text(p.address),country)&&(country==='fr'?eu.has(p.country):p.country==='SG')&&!/대한민국|서울|\b(?:south korea|republic of korea|korea|seoul)\b/i.test(text(p.address)));
}
const party_text=(p:Party|null)=>p&&!party_field_problem('name',text(p.name))&&!party_field_problem('address',text(p.address))&&is_iso_country(p.country)?`${text(p.name)}\n${text(p.address)}`:'';
// 12/9(발견 사항 59): 국가별 LOT 생략 조건. 제조일은 두 나라 모두 일반 가공식품 기준 선택 표시라 여기서 다루지 않는다.
//  - 프랑스: Directive 2011/91/EU 제5조(소비자법 R412-4)에 따라 일·월이 명확하게 표시된 기한이 라벨에 있으면 LOT 생략 가능.
//  - 싱가포르: 식품규정(Food Regulations) 제5조 제4항(da)에 따라 2026-01-30부터 LOT(제조 공장·생산 로트 식별 표시)가 의무. 그런 식별 표시가 포장에 따로 있을 때만 별도 LOT 생략 가능.
// 포장이 작은 경우(가장 큰 면 10 cm² 미만) 등 포장 유형별 예외는 포장 면적 자료가 필요해 아직 자동 적용하지 않는다(확인 필요).
export const sg_lot_mandatory_from = '2026-01-30';
const lot_omit_reason = (country: LabelCountry): string => country === 'fr'
  ? 'LOT 번호 미입력: 일·월 포함 기한 입력 또는 로트 번호 직접 입력 · 근거: 프랑스 Directive 2011/91/EU 제5조 · 소비자법 R412-4'
  : 'LOT 번호 미입력: 포장 인쇄 LOT 식별 표시 확인 또는 로트 번호 직접 입력 · 근거: 싱가포르 식품규정 제5조 제4항(da)';
const lot_omit_note = (country: LabelCountry): string => country === 'fr'
  ? '로트 번호 생략 · 일·월이 표시된 기한으로 생략 조건 충족(Directive 2011/91/EU 제5조) · 포장별 예외·표기 확인 필요'
  : '로트 번호 생략 · 제품 포장에 LOT 식별 표시가 인쇄되어 있다는 사용자 확인을 전제로 처리 · 실제 포장 표시의 유효성 확인 필요';
// 12/9(59 보완): 생산분 식별자(batch_id·export_id)는 사용자가 입력을 시작할 때 발급되므로 기본 상태에서는 review_production이 돌지 않는다.
// 그래서 LOT 생략 조건 판정만 입력값으로 따로 계산해 화면(라벨 검토 결과·저장 제한)이 기본 상태에서도 쓴다. 조건을 충족하거나 LOT를 표시하면 null.
export function lot_omission_problem(product:MappedProduct, country:LabelCountry, input:ProductionInput, today:string=new Date().toISOString().slice(0,10)):string|null {
 if(input.lot_enabled!==false)return null;
 const date_on=input.manufactured_enabled!==false;
 const m=date_on?text(input.manufactured_at):'',e=text(input.expiry_at);
 const order_ok=!(valid_date(m)&&valid_date(e)&&e<m);
 const type_ok=input.date_type==='best_before'||input.date_type==='use_by';
 const expected=product.date_type==='소비기한'?'use_by':product.date_type==='품질유지기한'?'best_before':null;
 const type_matches=!expected||expected===input.date_type;
 // 2026-12-10(레퍼런스 대조): FR 기한 줄은 EU 기한 종류를 고른 뒤에만 나오므로(review_production) LOT 생략도 그때만 허용한다(R412-4·2011/91/EU 제5조).
 const fr_kind=(input.output_checks?.fr_date_ddm===true)!==(input.output_checks?.fr_date_dlc===true);   // 2026-12-12(PR #59 리뷰 ①): 정확히 하나를 골랐을 때만
 const fr_ok=country==='fr'&&fr_kind&&valid_date(e)&&order_ok&&type_ok&&type_matches;
 // 2026-12-13(담당자 결정): SG 생략 조건 확인은 입력 화면 체크박스(lot_alternative)에서 라벨 LOT 줄 [확인](output_checks.sg_lot_printed)으로 옮겼다.
 //  예전 저장본의 lot_alternative는 읽지 않는다 — LOT 줄 [확인]에서 다시 확인해야 생략된다(확인 없이 생략되는 일 방지).
 const sg_ok=country==='sg'&&(today<sg_lot_mandatory_from||input.output_checks?.sg_lot_printed===true);
 return fr_ok||sg_ok?null:lot_omit_reason(country);
}
export function review_production(product:MappedProduct, country:LabelCountry, pack:LabelPack, input:ProductionInput, today:string=new Date().toISOString().slice(0,10)) {
 if(input.product_id!==product.source.item_id || input.country!==country || input.pack!==pack || !input.batch_id.trim() || !input.export_id.trim())throw new Error('생산분·제품·수출국·포장 불일치');
 const snapshot=structuredClone(input.country_answers_source===undefined?input:recheck_country_inputs(input,JSON.stringify(product.source)));
 if(snapshot.expiry_override_source!==undefined&&snapshot.expiry_override_source!==JSON.stringify(product.source)){
  delete snapshot.expiry_override;
  snapshot.expiry_at={value:'',confirmed:false};
  snapshot.expiry_manual=false;
 }
 delete snapshot.expiry_override_source;
 if(snapshot.check_context && snapshot.check_context.source!==JSON.stringify(product.source)) delete snapshot.output_checks;
 delete snapshot.check_context;
 delete snapshot.country_answers_source;
 if (snapshot.organic_acid_source !== undefined && snapshot.organic_acid_source !== JSON.stringify(product.source)) delete snapshot.organic_acid_g;
 delete snapshot.organic_acid_source;
 const reasons:string[]=[];
 const values:Record<string,string>={};
 const put=(key:string,value:string,reason:string)=>{values[key]=value;if(!value)reasons.push(reason);};
 const date_on=snapshot.manufactured_enabled!==false;
 const m=date_on?text(snapshot.manufactured_at):'',e=text(snapshot.expiry_at);
 const order_ok=!(valid_date(m)&&valid_date(e)&&e<m);
 const type_ok= snapshot.date_type==='best_before'||snapshot.date_type==='use_by';
 const expected=product.date_type==='소비기한'?'use_by':product.date_type==='품질유지기한'?'best_before':null;
 const type_matches=!expected||expected===snapshot.date_type;
 // 2026-12-12(담당자 결정): FR(EU 1169/2011 제9조)·SG(식품규정 5(4)) 모두 제조일은 표시 의무가 아니다.
 // 제조일은 자동 계산·날짜 순서·기한 정정 대조에 쓰되 완성 라벨에는 표시하지 않는다.
 values.production_date='';
 // 직접 입력값을 미리보기에서 바꾸지 않고, 불일치는 최종 저장·부착용 출력 차단 사유로 전달한다.
 if(date_on && snapshot.manufactured_at.value.trim() && !valid_date(m))reasons.push('제조일의 날짜와 확인 상태를 확인하세요.');
 const difference=expiry_discrepancy(snapshot,product.date_period);
 if(difference&&!difference.confirmed){
  reasons.push(`기한 계산값 ${difference.expected}과 입력값 ${difference.actual}이 다릅니다. 계산값을 적용하거나 정정 사유를 적고 기한을 재확인하세요.`);
 }
 const format=(v:string)=>v.split('-').reverse().join('/');
 // 2026-12-10(최유진, 2단계): SG는 식품규정 10(2)의 문구 그대로 "USE BY (일·월·년)"/"BEST BEFORE (일·월·년)"(대문자, 콜론 없음). 날짜는 일/월/년 숫자(10(7)(b): 일이 먼저면 월을 숫자로 쓸 수 있음).
 // FR은 부속서 X "À consommer de préférence avant le …"(일 포함)·"À consommer jusqu’au …".
 // 2026-12-10(최유진, 레퍼런스 대조): 한국 소비기한은 EU "use by"(DLC)와 같은 개념이 아니라 한국 기한 종류로 FR 문구를 정하지 않는다.
 // 담당자가 출력 전 확인에서 고른 EU 기한 종류(output_checks.fr_date_ddm·fr_date_dlc, EU 1169/2011 제24조 제1항)로 정하고, 고르기 전에는 기한 줄을 비워 보류한다.
 // 2026-12-12(PR #59 리뷰 ①): DDM·DLC가 둘 다 선택된 모순 상태(예전 저장본 등)는 고르기 전처럼 기한 줄을 보류한다(output_checks.fr_date_prefix와 같은 규칙).
 const fr_dlc=snapshot.output_checks?.fr_date_dlc===true, fr_ddm=snapshot.output_checks?.fr_date_ddm===true;
 // 2026-12-13: 부속서 X 프랑스어판 문구 바로 뒤에 날짜(콜론 없음).
 const fr_prefix=fr_dlc&&fr_ddm?null:fr_dlc?'À consommer jusqu’au ':fr_ddm?'À consommer de préférence avant le ':null;
 const prefix=country==='fr'?fr_prefix:(snapshot.date_type==='use_by'?'USE BY ':'BEST BEFORE ');
 put('expiry_date',prefix&&valid_date(e)&&order_ok&&type_ok&&type_matches?prefix+format(e):'',country==='fr'&&!prefix?'프랑스 기한 종류(DDM·DLC) 선택 필요(미리보기 기한 줄 [확인])':'실제 기한·유형·날짜 순서 확인 필요');
 let lot_rule_ok=true;
 if(snapshot.lot_enabled!==false)put('lot',text(snapshot.lot),'실제 로트 번호 확인 필요');
 else {
  values.lot='';
  // 12/9(59): LOT를 표시하지 않기로 했을 때 국가별 생략 조건. 미충족이면 검토 사유(= 라벨 필수 사항 확인 필요 · 최종 저장 차단, 임시저장은 가능)를 만든다.
  // 제조일 미표시·기한 자동 계산 여부와는 별개이며, 기한이 유효한 날짜(일·월 포함)로 입력돼 있어야 프랑스 생략 조건이 충족된다.
  const lot_problem=lot_omission_problem(product,country,snapshot,today);
  lot_rule_ok=!lot_problem;if(lot_problem)reasons.push(lot_problem);
 }
 // S2-B: 제조원 이름은 제품 관리 확인값만 사용한다. 제품 관리에서 확인되지 않았으면 라벨에서 대신 확정하지 않는다.
 // 2026-12-12(담당자 결정): 제조원은 두 나라 모두 법정 필수가 아니다
 // (SG 식품규정 5(4)(e) — 수입 식품은 현지 수입자·유통업자·대리인과 원산지, 제조원은 국내 생산 식품만 / FR EU 1169/2011 제9조 제1항 (h)·제8조 — 책임사업자).
 // 2026-12-13(담당자 결정): 혜윰은 수출자 = 제조원이다. 예전 [수출자 (선택)] 입력 칸을 [제조원 (선택)]으로 바꾸고(저장 칸은 exporter 그대로),
 //  그 값을 제조원 줄(Fabricant·Manufacturer, 원산지 아래)에 낸다. 수출자 줄은 더 채우지 않는다. 비어 있으면 줄을 뺀다(review_display.optional_row_keys).
 //  배포 설정(LABEL_MANUFACTURER)으로 4종에 자동으로 넣던 방식과 제품 관리 제조원 이름 미리 채우기는 없앴다.
 //  FR은 주소 끝의 영문 국가명만 원산지 줄과 같은 프랑스어로 바꾼다(", Republic of Korea" → ", Corée du Sud").
 // 12/7: 연락처(선택)는 이름·주소가 라벨에 쓰일 때만 한 줄 덧붙인다(연락처만으로 줄을 만들지 않음).
 const maker_raw=party_text(snapshot.exporter),maker_base=country==='fr'?maker_raw.replace(/,\s*Republic of Korea$/i,', Corée du Sud'):maker_raw,contact=snapshot.exporter?.contact?.trim()??'';
 values.manufacturer=maker_base&&contact?`${maker_base}\n${country==='fr'?'Contact : ':'Contact: '}${contact}`:maker_base;
 if(snapshot.exporter&&!values.manufacturer)reasons.push('제조원 이름·주소 확인 필요');   // 선택 항목: 체크하지 않았으면 사유 없음
 values.exporter='';
 const eligible=(p:Party|null)=>eligible_local_party(country,p);
 const roles=operator_roles[country] as readonly string[];
 // 2026-12-11(담당자 결정): 현지 사업자는 한 곳만 입력한다(production_form). 예전에 여러 명이 저장됐어도 화면에 보이는 첫 한 곳만 표시한다.
 const locals=(snapshot.local_parties??[]).slice(0,1);
 if(locals.length){
  // 한 목록 방식과 기존 단일 입력을 동시에 쓰면 어느 쪽이 맞는지 알 수 없으므로 거부한다.
  if(snapshot.importer||snapshot.operator)throw new Error('현지 사업자 입력 방식 중복');
  // 하나라도 소재지·주소가 확인되지 않으면 일부만 표시하지 않고 전체를 보류한다.
  // 2026-12-11(최유진, 담당자 결정): 역할 선택을 없앴다. 법정 표시는 현지 책임 사업자 한 곳의 이름·주소다
  //  (EU 1169/2011 제8조 제1항·제9조 제1항 (h) — EU 밖 제조면 EU 수입자 / SG 식품규정 5(4)(e) — 현지 수입자·유통업자·대리인). 역할 이름은 표시 의무가 없다.
  //  예전에는 FR에서 "식품사업자"를 고르면 수입자 줄이 비어 출력이 막혔다. 이제 수입자·책임사업자 두 줄에 같은 목록을 넣고 미리보기·출력에서 한 줄로 합친다(review_display.local_rows_merged).
  //  예전 저장본의 role 값은 읽지 않는다(지우지도 않음).
  const valid=locals.every(p=>eligible(p)&&party_text(p));
  const unique=(list:LocalParty[])=>[...new Set(list.map(p=>party_text(p)))].join('\n\n');
  if(!valid)reasons.push('현지 사업자 중 소재지·주소 확인이 필요한 항목 있음');
  const all=valid?unique(locals):'';
  put('importer',all,'대상 시장 현지 사업자 정보 확인 필요');
  put('operator',all,'대상 시장 현지 사업자 정보 확인 필요');
 } else {
  put('importer',eligible(snapshot.importer)?party_text(snapshot.importer):'','대상 시장 수입자 정보 확인 필요');
  const op=snapshot.operator;
  put('operator',op&&eligible(op)&&roles.includes(op.role)?party_text(op):'','대상 시장 책임사업자 역할·소재지·주소 확인 필요');
  if(snapshot.operator?.role==='importer'&&values.importer&&values.operator&&values.importer!==values.operator){values.importer='';values.operator='';reasons.push('수입자와 책임사업자 수입자 정보 불일치');}
 }
 return {input:snapshot,source_signature:JSON.stringify(product.source),signature:JSON.stringify(snapshot),values,reasons,lot_rule_ok,legal_approval:false as const};
}
export type ProductionReview=ReturnType<typeof review_production>;
// 12/3 PM 결정: 라벨 필수 사항(생산분·사업자) 입력을 초안 재생성 없이 미리보기에 바로 반영한다.
// 직접 수정한 줄은 건드리지 않는다. 생산분 값이 비어 있고 제품 관리 값으로 미리 채운 줄(source_fill)은 그대로 둔다.
// 입력이 없으면(production 없음) 해당 줄을 비운다.
export const production_row_keys=['production_date','expiry_date','lot','manufacturer','exporter','importer','operator'] as const;
// 2026-12-10(최유진, 담당자 결정): FR은 기한 바로 뒤에 보관 조건을 둔다 — EU 1169/2011 부속서 X 1(b)(DDM: 필요하면 기한 뒤에 보관 조건)·2(b)(DLC: 기한 뒤에 보관 조건).
// DDM·DLC 모두 같은 배치. 화면 표시 순서만 바꾸고 초안(rows) 순서·저장본은 그대로 둔다. 기한 줄이 없으면(숨김 등) 원래 순서.
export function storage_after_date<T extends {key:string}>(rows:T[], country?:string):T[] {
 if(country!=='fr')return rows;
 const storage=rows.find(r=>r.key==='storage');
 if(!storage||!rows.some(r=>r.key==='expiry_date'))return rows;
 const rest=rows.filter(r=>r!==storage);
 const at=rest.findIndex(r=>r.key==='expiry_date')+1;
 return [...rest.slice(0,at),storage,...rest.slice(at)];
}
export function apply_production(draft:LabelDraft, production?:ProductionReview):LabelDraft {
 if(production&&(draft.source_signature!==production.source_signature||draft.country!==production.input.country||draft.pack!==production.input.pack||JSON.parse(draft.key)[0]!==production.input.product_id))throw new Error('생산분 초안 불일치');
 const keys=new Set<string>(production_row_keys);
 const rows=draft.rows.map(row=>{
  if(!keys.has(row.key)||row.status==='edited')return row;
  const value=production?.values[row.key]??'';
  if(!value&&row.source_fill&&row.key!=='manufacturer')return row;   // 2026-12-13: 제조원은 생산분 입력([제조원 (선택)])만 쓴다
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
