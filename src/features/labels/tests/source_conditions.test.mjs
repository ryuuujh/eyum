import test from 'node:test';
import assert from 'node:assert/strict';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { invalidate_edit } from '../services/check_context.ts';
import { evidence_revision } from '../services/regulatory_evidence.ts';
import { change_batch } from '../services/workspace_state.ts';

const item=(name,children=[])=>({name,children,allergens:[],allergen_status:'not_applicable'});
function sample(country,name,ingredients=[],type='',storage='상온'){
  const fields=Object.entries({storage_condition:storage,food_type_kr:type}).map(([key,raw])=>({key:'product.'+key,raw,status:'confirmed',usable:true}));
  return {country,pack:'unit',product:{source:{item_id:'demo'},fields,components:[{
    name:'샘플',ingredients_confirmed:true,ingredients,cross_contact:{usable:true,status:'not_applicable',raw:null}
  }]},rows:[{key:'product_name',text:name}],
  nutrients:{basis:'100g',unrounded:{sugar_g:0.4,sodium_mg:10},reasons:[],differences:[]},
  input:{output_checks:{sg_nip_duty_yes:true,sg_claim_sugar:true,sg_claim_sodium:true}}};
}
function approve(x){
  for(const c of country_review(x).checks)x.input.country_answers=confirm_country_check(country_review(x),c.id,true);
  return country_review(x);
}
const errors=x=>approve(x).errors.join(' ');
for(const [country,sugar,salt] of [['fr','Sauce sans sucres ajoutés','Sauce sans sel ajouté'],['sg','No added sugar sauce','Unsalted sauce']]){
  test(country+' 무첨가 표시와 수정 전 배합 대조 · 복합원료 포함',()=>{
    const x=sample(country,sugar,[item('쌀'),item('소스',[item('설탕')])]);
    x.rows.push({key:'ingredients',text:country==='fr'?'riz, sauce':'rice, sauce'});
    assert.match(errors(x),/당류 무첨가.*설탕/);
    assert.match(errors(sample(country,salt,[item('간장',[item('정제소금')])])),/무첨가.*정제소금/);
    assert.match(errors(sample(country,salt,[item('소금')])),/무첨가.*소금/);
    assert.doesNotMatch(errors(sample(country,sugar,[item('설탕무'),item('쌀')])),/무첨가/);
    assert.doesNotMatch(errors(sample(country,'Sauce',[item('설탕')])),/무첨가/);
  });
  test(country+' 미개봉 보관 조건과 개봉 후 안내 구별',()=>{
    const x=sample(country,'Sauce',[],'소스','냉장');
    x.rows.push({key:'storage',text:country==='sg'?'Keep frozen.':'À conserver congelé.'});
    assert.match(errors(x),/냉장.*냉동/);
    x.rows[1].text=country==='sg'?'Keep refrigerated. Do not freeze.':'À conserver au réfrigérateur. Ne pas congeler.';
    assert.doesNotMatch(errors(x),/냉장.*냉동/);
    x.product.fields[0].raw='상온';
    x.rows[1].text=country==='sg'?'Keep at room temperature. Refrigerate after opening.':'À température ambiante. Après ouverture, conserver au frais.';
    assert.doesNotMatch(errors(x),/상온.*냉장/);
  });
}
test('SG 무첨가당과 무가당은 감미료 적용 조건이 다르다',()=>{
  assert.match(errors(sample('sg','No added sugar drink',[item('벌꿀')])),/무첨가.*벌꿀/);
  assert.match(errors(sample('sg','Unsweetened drink',[item('수크랄로스')])),/무가당.*수크랄로스/);
  assert.doesNotMatch(errors(sample('sg','No added sugar drink',[item('수크랄로스')])),/무가당/);
});
test('SG 냉장 가공품은 3 mm 선택 대조, 냉동·미확정 보관조건으로 적용 추정 금지',()=>{
  const x=sample('sg','Sauce',[],'소스','냉장');
  x.input.output_checks.sg_date_standard=true;
  assert.match(errors(x),/3 mm/);
  x.product.fields[0].raw='냉동';
  assert.doesNotMatch(errors(x),/3 mm/);
  x.product.fields[0].raw='냉장';
  x.product.fields[0].usable=false;
  assert.doesNotMatch(errors(x),/3 mm/);
});
test('SG 등록 완제품 식용유는 패널 및 트랜스지방 확인, 원료의 식용유와 구별',()=>{
  const x=sample('sg','Cooking oil',[],'콩기름(대두유)');
  x.input.output_checks={sg_nip_duty_none:true,sg_nip_not_required:true};
  assert.match(errors(x),/식용 유지.*영양정보/);
  x.input.output_checks={sg_nip_duty_yes:true,sg_claim_basic:true};
  assert.match(errors(x),/트랜스지방/);
  x.input.output_checks={sg_nip_duty_yes:true,sg_claim_trans_fat:true};
  assert.deepEqual(approve(x).problems,[]);
  const y=sample('sg','Sauce',[item('식용유')],'소스');
  y.input.output_checks={sg_nip_duty_none:true};
  assert.doesNotMatch(errors(y),/식용 유지/);
});
test('SG 음료는 Nutri-Grade 대상 여부와 제외 근거를 구분한다',()=>{
  const x=sample('sg','Fruit drink',[],'과채음료');
  x.input.output_checks={sg_nip_duty_none:true};
  assert.match(errors(x),/Nutri-Grade/);
  x.input.country_answers={beverage:'covered'};
  assert.match(errors(x),/당류.*포화지방/);
  x.input.output_checks={sg_nip_duty_yes:true,sg_claim_beverage:true};
  assert.deepEqual(approve(x).problems,[]);
  x.input.country_answers={beverage:'excluded'};
  x.input.output_checks={sg_nip_duty_none:true};
  assert.ok(country_review(x).checks.some(c=>c.id==='sg_beverage_exception'));
  assert.ok(country_review(x).problems.length);
});
test('FR 해동 판매는 명칭과 예외를 확인하고 냉동 유통만으로 해동 판매를 추정하지 않는다',()=>{
  const x=sample('fr','Sauce',[],'소스','냉동');
  x.rows.push({key:'storage',text:'À conserver congelé.'});
  assert.ok(!country_review(x).checks.some(c=>c.id==='fr_defrosted'));
  x.rows[0].text='Sauce décongelée';
  assert.ok(country_review(x).checks.some(c=>c.id==='fr_defrosted'));
});
test('시험성적서 수치가 다르거나 누락된 값을 0으로 입력하면 추가 확인 후에도 보류한다',()=>{
  const x=sample('sg','Rice');
  x.input.country_answers={assay:{sugar_g:'2',protein_g:'0'}};
  assert.match(errors(x),/시험성적서.*당류.*2.*0\.4/);
  assert.match(errors(x),/시험성적서.*단백질/);
  x.input.country_answers.assay={sugar_g:'0.4'};
  const r=approve(x);
  assert.deepEqual(r.problems,[]);
  assert.ok(r.checked.includes('assay_basis'));
  assert.ok(r.scope.includes(evidence_revision));
  const saved=JSON.parse(JSON.stringify(x));
  assert.deepEqual(country_review(saved).problems,[]);
  const revised=invalidate_edit(saved.input,'product_name');
  assert.deepEqual(revised.country_answers.assay,{sugar_g:'0.4'});
  assert.deepEqual(country_review({...x,input:revised}).checked,[]);
  x.input.country_answers.assay.sugar_g='0.404';
  assert.match(errors(x),/시험성적서/);
  x.input.country_answers.assay.sugar_g='-1';
  assert.match(errors(x),/시험성적서/);
});
test('제조일 미입력 시 기한을 직접 대조하고 LOT·기한이 바뀌면 다시 확인한다',()=>{
  for(const country of ['fr','sg']){
    const x=sample(country,'Sauce');
    x.input.expiry_at={confirmed:true,value:'2027-12-15'};
    x.input.lot={confirmed:true,value:'L01'};
    assert.ok(country_review(x).checks.some(c=>c.id==='manual_date'));
    assert.deepEqual(approve(x).problems,[]);
    x.input.lot.value='L02';
    assert.ok(country_review(x).problems.length);
    approve(x);
    x.input.expiry_at.value='2027-12-16';
    assert.ok(country_review(x).problems.length);
    x.input.manufactured_at={confirmed:true,value:'2026-12-17'};
    x.product.date_period='12개월';
    assert.ok(!country_review(x).checks.some(c=>c.id==='manual_date'));
  }
});
test('분석 대조와 표시 적용 범위를 이전 생산분과 판본에서 승계하지 않는다',()=>{
  const x=sample('sg','Demo');
  x.input.country_answers={assay:{sugar_g:'0.4'}};
  x.input.batch_id='LOT-A';
  approve(x);
  const approved=structuredClone(x.input);
  assert.ok(approved.country_answers.checked.includes('assay_basis'));
  const old=structuredClone(x);
  old.input.country_answers.scope=old.input.country_answers.scope.replace(evidence_revision,'labels-evidence-20261214-r1');
  assert.deepEqual(country_review(old).checked,[]);
  assert.equal(change_batch(approved,'LOT-B').country_answers,undefined);
  x.input.output_checks.sg_date_standard=true;
  assert.ok(!country_review(x).checked.includes('assay_basis'));
  approve(x);
  x.input.lot={value:'L03',confirmed:true};
  assert.ok(!country_review(x).checked.includes('assay_basis'));
});
