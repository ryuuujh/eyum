import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { build_ai_request } from '../services/ai_translation.ts';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { packaging_evidence } from '../services/packaging_evidence.ts';
import { claim_parts, find_claims } from '../services/claim_terms.ts';
import { sg_claim_problems } from '../services/sg_nutrients.ts';

// 제품 공유 함수의 입출력만 검증한다. 애플리케이션 DB와 AI는 호출하지 않는다.
const hook=registerHooks({resolve(name,context,next){
  if(name==='server-only')return {shortCircuit:true,url:'data:text/javascript,'};
  if(name==='./data'&&context.parentURL?.endsWith('/products/share.ts'))return {shortCircuit:true,url:'data:text/javascript,export const get_product_detail=null,get_products=null;'};
  return next(name,context);
}});
const {to_shared}=await import('../../products/share.ts');
hook.deregister();

function fixture(claims='VEGAN',flag='없음',status='confirmed'){
  const component={id:'main',name:'소스',animal_ingredient:flag,animal_ingredient_detail:flag==='있음'?'제품관리 대조 문구':null};
  const ingredients=['대두','설탕'].map((name,i)=>({
    id:'a'+i,component_id:'main',name,name_en:null,seq:i+1,parent_id:null,origin:null,
    allergens:i===0?['대두']:[],labeled_pct:null,pct_basis:null,is_organic:false,is_additive:false,ins_no:null,additive_function:null,
  }));
  const confirmed=(entity_id,field_key,status,entity_type='component')=>({entity_id,entity_type,field_key,status});
  return {
    product:{id:'demo',code:'test',name_ko:'가상 소스',claims,net_content_value:100,net_content_unit:'g'},
    components:[{component,amount:100,quantity:1,unit:'g',nutrition:null}],
    ingredients,packaging:[],labelTexts:[],statuses:[
      confirmed('main','animal_ingredient',status),confirmed('main','ingredients','confirmed'),
      confirmed('a0','allergens','confirmed','ingredient'),confirmed('a1','allergens','not_applicable','ingredient'),
    ],
  };
}
const product=(...args)=>map_product(validate_product(to_shared(fixture(...args),{for:'라벨'})));
const packing=text=>[{key:'packaging_claims',text}];
const review=(country,product,manual='',packaging_review={})=>({
  country,product,pack:'unit',rows:[{key:'product_name',text:'Sample'}],
  nutrients:{basis:'100g',unrounded:{sugar_g:10,protein_g:2,fat_g:1,carb_g:40,fiber_g:1},reasons:[],differences:[]},
  input:{output_checks:{sg_nip_duty_none:true},country_answers:{packaging_claims:manual,packaging_review,facts:{type:'standard',low_energy_type:'other'}}},
});
function confirm_all(x) {
  for(const c of country_review(x).checks)x.input.country_answers=confirm_country_check(country_review(x),c.id,true);
  return country_review(x);
}

test('강조 표시와 동물성 원료 상세는 내부 라벨 응답으로만 넘기며 AI 요청에서 제외한다',()=>{
  const raw=fixture('검토용 마크','있음');
  for(const options of [{},{for:'규제'},{for:'서류'},{for:'라벨',external:true}]){
    const api=to_shared(raw,options);
    assert.equal(api.claims,undefined);
    assert.equal(api.components[0].animal_ingredient,undefined);
    assert.equal(api.components[0].animal_ingredient_detail,undefined);
    assert.doesNotMatch(JSON.stringify(api),/검토용 마크|제품관리 대조 문구/);
  }
  const input=to_shared(raw,{for:'라벨'});
  assert.equal(input.claims,'검토용 마크');
  const p=map_product(validate_product(input));
  assert.equal(p.components[0].animal_ingredient_detail,'제품관리 대조 문구');
  assert.equal(p.components[0].animal_ingredient_status,'confirmed');
  for(const country of ['fr','sg'])assert.doesNotMatch(JSON.stringify(build_ai_request(p,country)),/검토용 마크|제품관리 대조 문구/);
  assert.throws(()=>validate_product({...input,external:true}),/외부 응답/);
  assert.throws(()=>validate_product({...input,claims:['invalid']}),/claims/);
  input.components[0].animal_ingredient='부정확';
  assert.throws(()=>validate_product(input),/animal_ingredient/);
});

for(const country of ['sg','fr']){
  test(country+' 비건 로고와 동물성 원료 충돌·미확인은 근거를 입력하거나 확인을 체크해도 보류한다',()=>{
    const x=review(country,product('VEGAN','있음'),'',{reference:'검토표 v1'});
    const blocked=confirm_all(x);
    assert.match(blocked.errors.join(),/비건.*충돌/);
    assert.match(blocked.packaging.animal_notes.join(),/제품관리 대조 문구/);
    assert.match(country_review(review(country,product('Végétalien','있음'))).errors.join(),/비건.*충돌/);
    assert.match(country_review(review(country,product('비건','없음','needs_check'))).errors.join(),/비건 표시 확인 필요/);
    const valid=review(country,product('Végane'),'',{reference:'검토표 v2'});
    assert.deepEqual(confirm_all(valid).problems,[]);
    assert.ok(country_review(valid).checked.includes('vegan_source'));
    valid.product.components[0].animal_ingredient='있음';
    assert.deepEqual(country_review(valid).checked,[]);
    const nested=product();
    nested.components[0].ingredients[0].children.push({name:'꿀',allergens:[],children:[]});
    assert.match(packaging_evidence(country,nested,[],'').errors.join(),/비건.*꿀/);
    assert.deepEqual(packaging_evidence(country,product('Non-vegan','있음'),[],'').errors,[]);
    assert.deepEqual(packaging_evidence(country,product('Non-organic'),[],'').errors,[]);
  });
  test(country+' 포장 가림은 근거와 실물 재확인을 요구하고 수기 문구를 생략하지 않는다',()=>{
    const x=review(country,product('VEGAN','있음'),'',{registered_removed:true});
    assert.match(country_review(x).errors.join(),/대조 근거/);
    x.input.country_answers.packaging_review.reference='확인 중';
    assert.match(country_review(x).errors.join(),/대조 근거/);
    x.input.country_answers.packaging_review.reference='가상 포장 v2';
    assert.ok(country_review(x).problems.some(v=>v.includes('삭제·가림')));
    assert.deepEqual(confirm_all(x).problems,[]);
    const restored=JSON.parse(JSON.stringify(x));
    assert.equal(country_review(restored).packaging.value.registered_removed,true);
    restored.input.country_answers.packaging_claims='VEGAN';
    assert.match(country_review(restored).errors.join(),/비건.*충돌/);
    assert.deepEqual(country_review(restored).checked,[]);
    restored.input.country_answers.packaging_claims='';
    restored.input.country_answers.packaging_review.reference='가상 포장 v3';
    assert.deepEqual(country_review(restored).checked,[]);
    const no_source=packaging_evidence(country,product(null),[],'LOW CAL',{registered_removed:true});
    assert.equal(no_source.value.registered_removed,false);
    assert.equal(no_source.visible,'LOW CAL');
  });
  test(country+' 대두 무함유·무첨가와 당류 강조를 원자료에 대조하고 숫자 일부·반대 의미는 제외한다',()=>{
    const source=product(null);
    for(const claim of ['0% SOY','ZERO SOJA','zéro de soja','대두 무함유','대두 무첨가','무대두','대두 0%','0% 대두','Soy 0%','0.0% soy']){
      const r=country_review(review(country,source,claim));
      assert.match(r.errors.join(),/알레르기 표시 모순/,claim);
    }
    for(const claim of ['10% SOY','100% SOJA','0.10% soy','대두 무함유 아님','Not zero soy','땅콩 무첨가']){
      const r=country_review(review(country,source,claim));
      assert.doesNotMatch(r.errors.join(),/알레르기 표시 모순/,claim);
    }
    for(const claim of ['설탕 무첨가','무가당','무설탕','당류 무첨가']){
      const r=country_review(review(country,source,claim));
      assert.match(r.errors.join(),/당류/,claim);
      if(country==='sg')assert.match(r.errors.join(),/강조 문구와 영양정보 선택 불일치/,claim);
    }
  });
  test(country+' 직접 함유와 다국어 포장 부정·무첨가 표현은 근거를 입력해도 모순을 보류',()=>{
    const src=product(null);
    for(const t of ['대두를 함유하지 않습니다','대두가 들어있지 않습니다','대두 불포함','대두가 없습니다','Soy is not present',
      'Ne contient aucun soja','Aucun soja','No added soy','Sans ajout de soja','Allergen free','Sans allergènes',
      '대두가 함유되어 있지 않습니다','Soy not included','Soy-free™']){
      const r=confirm_all(review(country,src,t,{reference:'검토표 7'}));
      assert.match(r.errors.join(),/알레르기 표시 모순/,t);
    }
    for(const t of ['대두를 함유하고 있습니다','Soy is present','Contient du soja','Not soy free','Not allergen free']){
      assert.doesNotMatch(country_review(review(country,src,t)).errors.join(),/알레르기 표시 모순/,t);
    }
  });
  test(country+' 상표 기호가 비건·유기농 문구를 가리지 않는다',()=>{
    assert.match(country_review(review(country,product('VEGAN™','있음'))).errors.join(),/비건.*충돌/);
    assert.ok(country_review(review(country,product('ORGANIC™'))).checks.some(c=>c.id==='organic_source'));
    assert.equal(packaging_evidence(country,product('NON-VEGAN™','있음'),[],'').needs_reference,false);
  });
  test(country+' 남아 있는 유기농 표현은 인증 근거와 대조하고 유기산은 제외한다',()=>{
    const x=review(country,product(null),'Organic');
    assert.match(country_review(x).errors.join(),/대조 근거/);
    x.input.country_answers.packaging_review.reference='가상 인증서 v1';
    assert.deepEqual(confirm_all(x).problems,[]);
    assert.ok(country_review(x).checked.includes('organic_source'));
    x.input.country_answers.packaging_claims='Organic acid';
    assert.equal(country_review(x).packaging.needs_reference,false);
    const ingredients=[{key:'ingredients',text:'Sucre biologique'}];
    assert.ok(packaging_evidence(country,x.product,ingredients,'').needs_reference);
  });
}

test('포장 여러 줄에 조리법·영양 강조가 함께 있어도 강조 조건을 각각 검사한다',()=>{
  for(const [term,id] of [['저당','low_sugar'],['고단백','high_protein'],['고단백질','high_protein']]){
    assert.ok(find_claims(claim_parts(packing(term)).direct).has(id));
    assert.equal(find_claims(claim_parts(packing(term+' 제품이 아닙니다')).direct).has(id),false);
  }
  for(const claim of ['LOW·CAL','LOW • CAL','Mix with hot water\nLOW CAL','Mix with hot water\nLOW\nCAL','Servir avec du lait\nLOW CAL']){
    const r=claim_parts(packing(claim));
    assert.ok(find_claims(r.direct).has('low_energy'),claim);
    assert.match(sg_claim_problems({sg_nip_duty_none:true},packing(claim)).join(),/저열량/,claim);
  }
  for(const claim of ['0 kcal','0.00 kcal','0 Cal','제로칼로리'])assert.ok(find_claims(claim_parts(packing(claim)).direct).has('free_energy'));
  for(const claim of ['20 kcal','1.0 kcal','Mix with LOW CAL dressing','Not\nLOW CAL','무설탕 제품이 아닙니다','무가당이 아님'])
    assert.equal(find_claims(claim_parts(packing(claim)).direct).size,0,claim);
});
