import test from 'node:test';
import assert from 'node:assert/strict';
import { demo_product, ctx, info } from './helpers/work_fixture.mjs';
import { create_work_store } from '../services/label_storage.ts';
import { apply_production, review_production } from '../services/label_output.ts';
import { label_review_result } from '../services/review_display.ts';
import { final_save_blockers } from '../services/final_save_gate.ts';
import { actual_print_gate } from '../services/actual_print_gate.ts';
import { export_file_name, export_identity } from '../services/label_export.ts';
import { empty_production, expiry_discrepancy, expiry_on_date_change, with_product_terms, carry_production, change_batch, required_missing } from '../services/workspace_state.ts';

const product={...demo_product(),date_period:'12개월',date_type:'소비기한'};
const entry=value=>({value,confirmed:!!value});
function sample(country='sg',pack='unit') {
  return {...empty_production(product,country,pack),batch_id:'batch-demo',export_id:'shipment-demo',
    date_type:'use_by',manufactured_enabled:true,manufactured_at:entry('2026-12-01'),
    expiry_at:entry('2027-11-29'),expiry_manual:true,lot:entry('T-01'),
    local_parties:[{name:entry('Demo Foods'),address:entry('12 Demo Road'),country:country.toUpperCase(),role:'importer'}],
    output_checks:country==='fr'?{fr_date_dlc:true}:{}};
}
function confirm(input,reason='품질 기록에 따른 단축') {
  const next={...input,expiry_override_source:JSON.stringify(product.source),expiry_override:{reason}};
  next.expiry_override.confirmation=expiry_discrepancy(next,product.date_period).confirmation;
  return next;
}
function check(input,edited_key) {
  const {country,pack}=input;
  const production=review_production(product,country,pack,input);
  const context=ctx(product,country,pack);
  const draft=apply_production(context.original,production);
  if(edited_key) Object.assign(draft.rows.find(r=>r.key===edited_key),{text:'different saved text',status:'edited'});
  const output=context.output(draft,production);
  const missing_inputs=required_missing(input,product.date_period,true);
  const result=label_review_result({review:output.review,evidence:output.evidence,missing_inputs,missing_fields:[],rows:[],held_reasons:[],pack});
  const errors=final_save_blockers({missing_inputs,result}).flatMap(item=>item.lines);
  const print=actual_print_gate({country,signed_in:true,content_blockers:errors,dimensions_confirmed:true,fit_ok:true,
    min_x_height_mm:1.5,largest_surface_cm2:null,part:'all',split:null,reviewer:'demo',legal_check_confirmed:true});
  return {draft,output,errors,print};
}
for(const country of ['sg','fr'])for(const pack of ['unit','outer']){
  test(`${country} ${pack} · 10년 오기와 정정 근거 누락은 최종 저장 및 부착용 출력 차단`,()=>{
    const input=sample(country,pack);
    for (const expiry_manual of [true,false]) {
      const bad=check({...input,expiry_manual,expiry_at:entry('2037-11-30')});
      assert.match(bad.errors.join(),/기한 계산값 2027-11-30.*2037-11-30/);
      assert.equal(bad.print.allowed,false);
    }
    for(const reason of ['','   ','미확인','TBD','-','2027-11-29','A'.repeat(241)]) {
      assert.equal(check(confirm(input,reason)).print.allowed,false,reason);
    }
    assert.equal(check({...input,expiry_override:{reason:'시험 근거'}}).print.allowed,false);
    assert.equal(check(confirm(input)).print.allowed,true);
    assert.equal(check({...input,expiry_at:entry('2027-11-30')}).print.allowed,true);
  });
}
test('저장한 정정 사유를 같은 원자료에서만 복원하고 토대가 달라지면 확인을 다시 받는다',()=>{
  const input=confirm(sample());
  const {draft,output}=check(input);
  const values=new Map();
  const repo=create_work_store({getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)},()=> 'demo-id');
  repo.save_temp(info,draft,output,new Date('2026-12-14T03:00:00Z'));
  const production=repo.open(repo.list()[0].id).saved.current.production;
  assert.equal(production.input.expiry_override_source,undefined);
  const saved=with_product_terms({...production.input,expiry_override_source:production.source_signature},product);
  assert.deepEqual(saved.expiry_override,input.expiry_override);
  assert.equal(check(saved).print.allowed,true);
  const changed=structuredClone(product);
  changed.source.components[0].amount+=1;
  assert.equal(with_product_terms(saved,changed).expiry_override,undefined);
  assert.equal(review_production(changed,'sg','unit',saved).values.expiry_date,'');
  assert.equal(expiry_discrepancy(saved,'1년').confirmed,false,'연산 결과가 같아도 기간 원문이 달라지면 재확인');
  assert.equal(check({...saved,expiry_override:{...saved.expiry_override,reason:'새로운 사유'}}).print.allowed,false);
  assert.equal(check({...saved,expiry_at:entry('2027-11-28')}).print.allowed,false);
  assert.equal(check({...saved,lot:entry('T-02')}).print.allowed,false);
  assert.equal(change_batch(saved,'new').expiry_override,undefined);
  assert.equal(carry_production(saved,'outer').expiry_override,undefined);
});
test('새 작업과 불러온 작업 모두 제조일 변경 시 이전 수동 기한을 자동 계산값으로 교체하고 계산 불가 시 비운다',()=>{
  const input=confirm(sample());
  for (const loaded of [true,false]) {
    const change=(patch,period='12개월')=>expiry_on_date_change(input,{...input,...patch},period,loaded).input;
    const revised=change({manufactured_at:entry('2026-11-01')});
    assert.deepEqual(revised.expiry_at,entry('2027-10-31'));
    assert.equal(revised.expiry_override,undefined);
    assert.deepEqual(change({manufactured_at:entry('2026-11-01')},'개봉 후 3개월').expiry_at,entry(''));
    assert.deepEqual(change({manufactured_at:entry(''),manufactured_enabled:false}).expiry_at,entry(''));
    assert.equal(change({lot:entry('NEW')}).expiry_override,undefined);
    assert.equal(change({expiry_at:entry('2027-11-28')}).expiry_override,undefined);
    assert.equal(change({}).expiry_override.confirmation,input.expiry_override.confirmation);
  }
  assert.equal(check({...input,manufactured_at:entry('2026-02-30')}).print.allowed,false);
});
test('이전 작업에서 직접 고친 기한·로트 줄은 생산분 값과 일치해야 한다',()=>{
  for(const key of ['lot','expiry_date'])assert.equal(check(confirm(sample()),key).print.allowed,false);
});
test('분리 PDF는 같은 출력본 번호와 LOT를 공유하며 금지문자 치환·LOT 생략·다른 내용도 구별한다',()=>{
  const input=confirm(sample()), {draft,output}=check(input);
  const area={w:'90',h:'60',parts:{info:{w:'80',h:'40'},nutrition:{w:'60',h:'35'}}};
  const identity=(patch={},rows=draft.rows,nutrition=output.nutrition,dimensions=area)=>export_identity({...input,...patch},rows,nutrition,dimensions);
  const file=(part,id,actual=true)=>export_file_name({...info,country:'sg',pack:'unit',now:new Date(2026,11,14),part,identity:id,actual},'pdf');
  const id=identity();
  assert.match(id.version,/^V[A-Z0-9]{13}$/);
  const a=file('info',id),b=file('nutrition',identity());
  assert.ok(a.includes('_LOT-T-01_'+id.version+'_부착용_제품정보_'));
  assert.equal(a.replace('제품정보','영양정보'),b);
  assert.match(file('all',id,false),/_검토용_/);
  assert.notEqual(file('all',identity({lot:entry('T/01')})),file('all',identity({lot:entry('T:01')})));
  assert.doesNotMatch(file('info',identity({lot:entry('T/01')})),/[/]/);
  const omitted={lot_enabled:false,lot:entry('')};
  assert.notEqual(identity(omitted).version,identity({...omitted,batch_id:'next'}).version);
  const rows=structuredClone(draft.rows);
  rows[0].text+=' changed';
  assert.notEqual(identity({},rows).version,id.version);
  assert.notEqual(identity({output_checks:{sg_date_mark:true}}).version,id.version);
  const nutrition=structuredClone(output.nutrition);
  nutrition.rows[0].value='999 kcal';
  assert.notEqual(identity({},draft.rows,nutrition).version,id.version);
  area.parts.nutrition.w='61';
  assert.notEqual(identity().version,id.version);
});
