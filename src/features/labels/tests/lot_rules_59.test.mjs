// 12/9 발견 사항 59: 제조일·LOT 표시 선택을 국가별 규정에 맞춰 검토한다(FR·SG).
//  - 제조일: 두 나라 모두 일반 가공식품 기준 선택 표시 → 끄면 경고·차단 없음.
//  - 프랑스 LOT: Directive 2011/91/EU 제5조(R412-4) — 일·월이 명확한 기한이 있으면 생략 가능.
//  - 싱가포르 LOT: 식품규정 제5조 제4항(da), 2026-01-30부터 의무 — 제조 공장·생산 로트 식별 대체 표시가 있을 때만 생략 가능.
// 모의 제품·입력만 사용. ★ 공식 법령 원문(R412-4 현행 조문·SG 규정 본문)과 포장별 예외(10 cm² 미만 등)는 확인·반영하지 못했다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,required_missing,expiry_is_manual} from '../services/workspace_state.ts';
import {review_production,sg_lot_mandatory_from} from '../services/label_output.ts';
import {production_input_errors} from '../services/review_display.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const base=(c,over={})=>{const p=product();return {...empty_production(p,c,'unit'),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',manufactured_at:entry('2026-01-01'),expiry_at:entry('2026-12-31'),lot:entry('L1'),
 local_parties:[{...empty_local_party(c),role:'importer',name:entry('Importer'),address:entry('1 Road, City')}],...over};};
const lot_reasons=(c,over,today)=>review_production(product(),c,'unit',base(c,over),today).reasons.filter(r=>r.includes('로트'));
const TODAY='2026-12-09';

test('제조일: FR·SG 모두 선택 표시 — 끄면 값·사유·필수 빈칸이 없다(LOT·기한과 별개)',()=>{
 for(const c of ['fr','sg']){
  const off=review_production(product(),c,'unit',base(c,{manufactured_enabled:false,manufactured_at:entry('')}),TODAY);
  assert.equal(off.values.production_date,'');assert.ok(!off.reasons.some(r=>r.includes('제조일')),off.reasons.join());
  assert.ok(!required_missing(base(c,{manufactured_enabled:false,manufactured_at:entry('')}),'12개월',true).includes('제조일'));
  // 제조일 미표시여도 기한은 계속 필수·직접 입력(자동 계산 불가 — 제조일이 없으므로)이고, 입력한 기한은 정상 표시된다
  const no_expiry=base(c,{manufactured_enabled:false,expiry_at:entry('')});
  assert.equal(expiry_is_manual(no_expiry,'12개월'),true);assert.ok(required_missing(no_expiry,'12개월',true).includes('기한'));
  assert.ok(off.values.expiry_date.includes('31/12/2026'),off.values.expiry_date);
 }
});
test('프랑스 LOT: 끄면 일·월이 있는 유효한 기한일 때만 생략 가능, 기한이 비었거나 형식·순서가 틀리면 생략 불가 사유',()=>{
 assert.deepEqual(lot_reasons('fr',{lot_enabled:false},TODAY),[],'유효 기한 → 생략 가능');
 assert.equal(review_production(product(),'fr','unit',base('fr',{lot_enabled:false}),TODAY).lot_rule_ok,true);
 for(const over of [{expiry_at:entry('')},{expiry_at:entry('2026-12')},{expiry_at:entry('2025-12-31')},{date_type:null}]){
  const r=lot_reasons('fr',{lot_enabled:false,...over},TODAY);
  assert.ok(r.some(x=>x.includes('LOT 번호 미입력')&&x.includes('Directive 2011/91/EU')),JSON.stringify(over)+r.join());
 }
});
test('싱가포르 LOT: 2026-01-30부터 의무 — 끄면 대체 표시 확인이 있을 때만 생략 가능, 시행일 전에는 의무 사유 없음',()=>{
 assert.equal(sg_lot_mandatory_from,'2026-01-30');
 assert.ok(lot_reasons('sg',{lot_enabled:false},TODAY).some(x=>x.includes('LOT 번호 미입력')&&x.includes('제4항(da)')&&!x.includes('부터')&&x.includes('LOT 식별 표시')));
 assert.deepEqual(lot_reasons('sg',{lot_enabled:false,output_checks:{sg_lot_printed:true}},TODAY),[],'대체 표시 확인 → 생략 가능');
 assert.ok(lot_reasons('sg',{lot_enabled:false,output_checks:{sg_lot_printed:false}},TODAY).length>0);
 assert.deepEqual(lot_reasons('sg',{lot_enabled:false},'2026-01-29'),[],'시행일 전');
 // SG는 일·월이 있는 기한이 있어도 그것만으로 생략 불가(프랑스 규칙과 다름)
 assert.ok(lot_reasons('sg',{lot_enabled:false,expiry_at:entry('2026-12-31')},TODAY).length>0);
});
test('LOT를 표시하는 경우: 생략 사유 없음, 비면 기존 필수 빈칸(빨간 칸)',()=>{
 for(const c of ['fr','sg']){
  assert.deepEqual(lot_reasons(c,{},TODAY),[]);
  assert.ok(required_missing(base(c,{lot:entry('')}),'12개월',true).includes('로트 번호'));
  assert.ok(!required_missing(base(c,{lot_enabled:false,lot:entry('')}),'12개월',true).includes('로트 번호'),'끈 경우 빈칸 요구 없음(조건은 사유로 알림)');
 }
});
test('조건 미충족은 "라벨 필수 사항 확인 필요" 입력 오류로 나와 최종 저장을 막고, 충족하면 막지 않는다. 임시저장은 이 사유로 막지 않는다(화면 소스)',()=>{
 for(const [c,ok_over] of [['fr',{}],['sg',{output_checks:{sg_lot_printed:true}}]]){
  const bad=review_production(product(),c,'unit',base(c,{lot_enabled:false,...(c==='fr'?{expiry_at:entry('')}:{})}),TODAY);
  const errors=production_input_errors([],bad.reasons,false);
  assert.ok(errors.some(x=>x.includes('LOT 번호 미입력')),c+errors.join());
  const result=label_review_result({evidence:null,review:{groups:[{id:'production',reasons:bad.reasons}]},missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
  assert.ok(result.action.some(a=>a.id==='input_errors'));
  assert.ok(final_save_blockers({missing_inputs:[],result}).some(b=>b.id==='input_errors'),'최종 저장 차단');
  const good=review_production(product(),c,'unit',base(c,{lot_enabled:false,...ok_over}),TODAY);
  assert.deepEqual(production_input_errors([],good.reasons,false).filter(x=>x.includes('로트')),[]);
 }
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("if(state==='final'&&(save_blocked||!who))return;"),'최종 저장만 입력 오류로 막음');   // 2026-12-14(31차): 확인 담당자 이름은 who(내보내기 때 받은 이름 또는 확인 창 이름)
 assert.ok(/disabled=\{!can_save\|\|!output\|\|blocked\|\|stale\|\|source_conflicts\.length>0\}/.test(ws),'임시저장 버튼은 입력 오류와 무관');
});
// 2026-12-13(담당자 결정): SG 대체 표시 확인은 입력 화면 체크박스에서 라벨 LOT 줄 [확인](sg_lot_printed)으로 옮겼다. SG는 확인 전까지 빈 LOT 줄을 라벨에 남긴다.
test('표시하지 않는 항목은 미리보기·PDF에서 제외된다(소스 검사) · SG 대체 표시 확인은 라벨 LOT 줄 [확인]',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const hidden_rows=new Set<string>(['production_date',")&&ws.includes("context?.lot_enabled===false&&(country_code!=='sg'||!lot_problem)?['lot']"));
 const form=src('components/production_form.tsx');
 assert.ok(!form.includes('lot_alternative')&&form.includes('Directive 2011/91/EU'),'입력 화면 체크박스 없음');
 assert.ok(!form.includes('<input type="checkbox" checked={value.lot_alternative'));
 const oc=src('services/output_checks.ts');
 assert.ok(oc.includes('제품 포장에 LOT 식별 표시가 이미 인쇄되어 있음')&&oc.includes('예) 배치 번호, 생산 코드, 제조 공장과 생산 로트를 추적할 수 있는 날짜 표시')&&oc.includes("sg_lot_printed: 'lot'"));
});
