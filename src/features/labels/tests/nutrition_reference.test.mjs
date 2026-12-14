import { test } from 'node:test';
import assert from 'node:assert/strict';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { nutrition_assay } from '../services/nutrition_assay.ts';
import { reference_rounding_checks } from '../services/nutrition_reference.ts';
import { nutrition_claims } from '../services/nutrition_claims.ts';
import { country_review, confirm_country_check } from '../services/country_review.ts';

// 제품 관리의 실제 공유·계산 함수를 쓴다. DB 모듈은 연결 자체를 차단한다.
import {registerHooks} from 'node:module';
const hook = registerHooks({
  resolve(name, context, next) {
    if (name==='server-only') return {shortCircuit:true,url:'data:text/javascript,'};
    if (name==='./data' && context.parentURL?.endsWith('/products/share.ts')) return {shortCircuit:true,url:'data:text/javascript,export const get_product_detail=null,get_products=null;'};
    if (name.startsWith('@/')) name=new URL('../../../'+name.slice(2),import.meta.url).href;
    if (context.parentURL?.includes('/products/') && (name.startsWith('.')||name.startsWith('file:')) && !name.endsWith('.ts')) name+='.ts';
    return next(name,context);
  }
});
const { to_shared } = await import('../../products/share.ts');
hook.deregister();

function product({amount=100, unit='g', sugar_g=.4, servings=1, serving_desc=null, basis='100g당', values={sugar_g}, status=values?'confirmed':'missing'}={}) {
  const detail={
    product:{id:'p',code:'demo',name_ko:'가상 제품',net_content_value:amount,net_content_unit:unit,
      servings_per_pack:servings,serving_desc,label_nutrition:values?{basis,values}:null},
    components:[{component:{id:'c',name:'가상 소스',nutrition_source:'가상 성적서',nutrition_basis:'100'+unit},
      amount, unit, quantity:1, nutrition:{kcal:150,protein_g:13,carb_g:20,sugar_g,sodium_mg:100,fat_g:2,sat_fat_g:0,trans_fat_g:0,fiber_g:0,cholesterol_mg:0}}],
    statuses:[
      {entity_type:'product',entity_id:'p',field_key:'label_nutrition',status},
      {entity_type:'product',entity_id:'p',field_key:'net_content_value',status:'confirmed'},
      {entity_type:'component',entity_id:'c',field_key:'nutrition_source',status:'confirmed'},
    ],ingredients:[],packaging:[],labelTexts:[],
  };
  return detail;
}

const response=options=>to_shared(product(options),{for:'라벨'});
const review=data=>review_nutrition(map_product(validate_product(data)));

// 등록 kcal·포장·시험성적서가 같더라도 실제 라벨 산식과 거리가 큰 경우를 재현한다.
function verify_energy(country,kcal=80,override={},instructions='',facts={},name=''){
  const detail=product({values:{kcal}});
  Object.assign(detail.components[0].nutrition,{kcal,carb_g:20,protein_g:0,fat_g:0,...override});
  const p=map_product(validate_product(to_shared(detail,{for:'라벨'})));
  const n=review_nutrition(p);
  const rows=[{key:'product_name',text:name||'Sample'}];
  if(instructions)rows.push({key:'instructions',text:instructions});
  const data={country,product:p,pack:'unit',rows,nutrients:n,input:{
    output_checks:{sg_nip_duty_yes:true,sg_claim_basic:true},
    country_answers:{assay:{kcal:String(kcal)},facts:{low_energy_type:'other',...facts}}}};
  const initial=country_review(data);
  for(const c of initial.checks)data.input.country_answers=confirm_country_check(country_review(data),c.id,true);
  return {initial,data,final:country_review(JSON.parse(JSON.stringify(data))),panel:review_nutrition_label(n,country,'unit')};
}
for(const c of ['sg','fr']){
  test(c+' 표시·성적서가 같아도 잘못된 열량과 물리적으로 모순된 영양소는 보류',()=>{
    const bad=verify_energy(c,250,{carb_g:4,protein_g:2,fat_g:1},'',{energy_document:'가상 근거'},'Low cal');
    assert.equal(bad.panel.display_ready,false);
    assert.equal(bad.panel.rows[0].value,null);
    assert.match(bad.panel.label_held_reasons.join(),/250.*33/);
    assert.match(bad.final.errors.join(),/250.*33/);
    assert.deepEqual(bad.final.nutrition.comparisons,[]);
    assert.match(verify_energy(c,0).final.errors.join(),/등록 열량/);
    assert.match(verify_energy(c,80,{carb_g:95,protein_g:13,fat_g:2}).final.errors.join(),/110 g/);
    assert.match(verify_energy(c,80,{fat_g:2,sat_fat_g:1.9,trans_fat_g:1.9}).final.errors.join(),/포화지방·트랜스지방/);
  });
  test(c+' 같은 표시 반올림에도 강조 판정이 바뀌면 차단하고 작은 산식 차이는 자료 대조',()=>{
    const limit=c==='fr'?40:50;
    assert.match(verify_energy(c,limit+0.1,{carb_g:limit/4},'',{},'LOW CAL').final.errors.join(),/판정이 달라/);
    assert.deepEqual(verify_energy(c,80.3).final.problems,[]);
    assert.match(verify_energy(c,83).final.errors.join(),/산식을 입력/);
    const ok=verify_energy(c,83,{},'',{energy_document:'산식 대조서 A'});
    assert.deepEqual(ok.final.problems,[]);
    ok.data.input.country_answers.facts.energy_document='산식 대조서 B';
    assert.deepEqual(country_review(ok.data).checked,[]);
  });
}
test('조리 후 물만 추가한 고형식의 강조값은 실측과 근거가 있어야 변하며 영양표는 판매 상태 유지',()=>{
  const directions='Mélanger avec 150 ml d’eau.';
  const water={state:'water',prepared_g:'250',instructions:directions,document:'가상 실측서 B'};
  const check=(preparation,c='fr',text=directions)=>verify_energy(c,80,{},text,{preparation},'Low cal');
  for(const p of [undefined,{...water,prepared_g:'90'},{...water,prepared_g:''},{...water,document:'미확인'},{...water,instructions:''},{...water,state:'unchanged'}]){
    const r=check(p).final;
    assert.ok(r.nutrition.prep.errors.length);
    assert.deepEqual(r.nutrition.comparisons,[]);
  }
  const ok=check(water);
  const excessive=check({...water,prepared_g:'2500'}).final;
  assert.match(excessive.nutrition.prep.errors.join(),/용기 무게/);
  assert.deepEqual(excessive.nutrition.comparisons,[]);
  assert.deepEqual(ok.final.problems,[]);
  assert.match(ok.final.nutrition.comparisons.join(),/32 kcal.*136 kJ/);
  assert.match(ok.panel.rows[0].value,/340 kJ.*80 kcal/);
  ok.data.input.country_answers.facts.preparation.prepared_g='240';
  assert.deepEqual(country_review(ok.data).checked,[]);
  assert.ok(check(water,'fr',directions+' Égoutter.').final.nutrition.prep.errors.length);
  assert.ok(check(water,'fr',directions+' Ajouter du lait.').final.nutrition.prep.errors.length);
  assert.ok(check(water,'sg').final.nutrition.prep.errors.length);
  assert.match(check({...water,state:'sold'},'sg').final.errors.join(),/80 kcal.*50 kcal/);
});
const claim=(n,name,facts,instructions='')=>nutrition_claims('sg',[
  {key:'product_name',text:name},{key:'instructions',text:instructions},
],n,facts);

test('조립된 완제품 당류와 구성품 합산값이 다르면 SG·FR 영양표와 강조 판정 보류',()=>{
  const data=response({values:{sugar_g:2}});
  const field=data.fields.find(f=>f.key==='product.label_nutrition');
  assert.deepEqual(field.raw,{basis:'100g당',values:{sugar_g:2}});
  assert.ok(field.usable);
  const n=review(data);
  assert.match(n.reference_errors.join(),/당류.*2.*0\.4/);
  for(const [country,name] of [['fr','Sans sucres'],['sg','Sugar-free']]){
    const panel=review_nutrition_label(n,country,'unit');
    assert.match(panel.label_held_reasons.join(),/완제품/);
    assert.ok(panel.rows.every(r=>r.value===null));
    const check=nutrition_claims(country,[{key:'product_name',text:name}],n,{type:'standard'});
    assert.ok(check.errors.length);
    assert.deepEqual(check.comparisons,[]);
  }
});

test('완제품의 총량·한 컵·1회·부피·0과 선택 자료가 없는 경우를 구별한다',()=>{
  for(const [basis,value] of [['100g당',.4],['Per 100 g',.4],['총 내용량당',.8],['총 내용량 (200 g)당',.8],
    ['1컵(100g)당',.4],['1회 제공량당',.4],['1회 제공량(100g)당',.4],['per serving (100 g)',.4]]){
    const n=review(response({amount:200,servings:2,basis,values:{sugar_g:value,trans_fat_g:0}}));
    assert.deepEqual(n.reasons,[],basis);
    assert.deepEqual(n.differences,[],basis);
    assert.equal(n.serving_size,100);
  }
  assert.deepEqual(review(response({basis:'100 mL당',unit:'mL'})).reasons,[]);
  assert.deepEqual(review(response({values:null})).reasons,[]);
  assert.deepEqual(review(response({sugar_g:0})).reasons,[]);
});

test('잘못된 단위·중복 기준·조제상태·미확인 원본·0 불일치·누락을 자동 승인하지 않는다',()=>{
  for(const options of [{basis:'100mL당'},{basis:'100g당, 1회 50g'},{basis:'조리 후 100g당'},
    {basis:'총 내용량(150g)당'},{basis:'1회 제공량(25g)당'},{basis:'1회 제공량당',servings:null},
    {status:'needs_check'},{values:{sugar_g:0}},{sugar_g:null,values:{sugar_g:0}},{values:{sugar_g:.401}}]){
    assert.match(review(response(options)).reference_errors.join(),/제품 관리/,JSON.stringify(options));
  }
});

test('포장당 횟수는 내부 라벨 조회만 사용하고 1회 영양정보를 계산 순서대로 검증한다',()=>{
  for(const options of [{},{for:'라벨',external:true},{for:'서류'},{for:'규제'}])
    assert.equal(to_shared(product(),options).servings_per_pack,undefined);
  const data=response({amount:50,servings:2,sugar_g:.51});
  assert.equal(data.servings_per_pack,2);
  assert.equal(data.nutrition.perServing.sugar_g,.13);
  assert.deepEqual(review(data).reference_errors,[]);
  data.nutrition.perServing.sugar_g=.12;
  assert.match(review(data).reference_errors.join(),/1회.*당류/);
  data.servings_per_pack='2';
  assert.throws(()=>validate_product(data),/servings_per_pack/);
});

test('한 끼 대용 제품의 임의 축소한 1회분은 현재 및 이전 제품 API 모두에서 차단',()=>{
  const data=response({sugar_g:2});
  for(const legacy of [false,true]){
    if(legacy)delete data.servings_per_pack;
    const check=claim(review(data),'Sugar-free',{type:'meal',serving:'25'});
    assert.match(check.errors.join(),/1회.*제품 관리|제품 관리.*1회/);
    assert.deepEqual(check.comparisons,[]);
  }
  const n=review(response({sugar_g:2,servings:4}));
  const check=claim(n,'Sugar-free',{type:'meal',serving:'25'},'One serving is 25 g.');
  assert.equal(check.registered_serving,25);
  assert.deepEqual(check.errors,[]);
  assert.match(check.comparisons.join(),/0\.5 g\/1회/);
});

test('표시 문구의 제공량·권장섭취량과 수기 입력을 대조하며 다른 단위와 중복 충돌도 막는다',()=>{
  const n=review(response({sugar_g:2,servings:null,values:null}));
  const meal={type:'meal',serving:'25'};
  for(const text of ['One serving is 100 g.','Serving size: 100g','Serving size: 25 mL',
    'Per serving (25 g). Serving size: 100 g.','Serving size: 25-50 g.','Serving size: 25 g to 50 g.']){
    const r=claim(n,'Sugar-free',meal,text);
    assert.match(r.errors.join(),/1회/,text);
    assert.deepEqual(r.comparisons,[]);
  }
  for(const text of ['Recommended daily intake: 20 g.','Daily serving: 20 g','Consume 20 g per day.','20 mL per day','20g/day']){
    const r=claim(n,'High in protein',{daily:'100'},text);
    assert.match(r.errors.join(),/1일/,text);
    assert.ok(!r.comparisons.some(c=>c.includes('g/일')));
  }
  assert.deepEqual(claim(n,'High in protein',{daily:'100'},'Recommended daily intake: 100 g.').errors,[]);
  const prep='Serving size: 25 g. Mix with 100 mL of water.';
  assert.match(claim(n,'Sugar-free',meal,prep).errors.join(),/조제 상태/);
  assert.deepEqual(claim(n,'Sugar-free',{...meal,preparation:{state:'sold',instructions:prep,document:'가상 판매 기준서'}},prep).errors,[]);
});

test('포장당 횟수와 1회 제공량을 대조하고 비정형 원문은 외부로 넘기지 않는다',()=>{
  const serving_desc='1컵 (25 g)';
  const data=response({servings:null,serving_desc,sugar_g:2});
  assert.deepEqual(data.serving_measure,{value:25,unit:'g'});
  assert.equal(data.servings_per_pack,undefined);
  assert.equal(data.serving_desc,undefined);
  assert.equal(to_shared(product({serving_desc}),{for:'라벨',external:true}).serving_measure,undefined);
  assert.equal(to_shared(product({serving_desc}),{for:'서류'}).serving_measure,undefined);
  for(const desc of ['1인분','25~30 g','100 g (조리 후)','1 20 g','1봉 25g × 2개']){
    assert.equal(response({serving_desc:desc}).serving_measure,undefined);
  }
  const meals=review(data);
  assert.equal(meals.serving_size,25);
  assert.match(claim(meals,'Sugar-free',{type:'meal',serving:'20'}).errors.join(),/1회/);
  for(const desc of [serving_desc,'100 mL'])assert.match(review(response({serving_desc:desc})).reasons.join(),/1회/);
  assert.deepEqual(review(response({servings:4,serving_desc})).reasons,[]);
  assert.deepEqual(review(response({serving_desc:'0.1 kg'})).reasons,[]);
});

test('순환소수인 1회 제공량은 안내값으로 입력할 수 있고 판정은 나눗셈 원값으로 유지',()=>{
  const n=review(response({servings:3,sugar_g:1.5}));
  const r=claim(n,'Sugar-free',{type:'meal',serving:'33.3333333333'});
  assert.equal(r.registered_serving,33.3333333333);
  assert.deepEqual(r.errors,[]);
  assert.match(r.comparisons.join(),/0\.5 g\/1회/);
});

test('개별·외박스 내용량 행에 적은 1회 기준과 수기 제공량도 대조한다',()=>{
  const n=review(response({servings:4,sugar_g:2}));
  for(const key of ['net_weight','unit_quantity']){
    const r=nutrition_claims('sg',[{key:'product_name',text:'Sugar-free'},{key,text:'100 g. Serving size: 100 g.'}],n,{type:'meal',serving:'25'});
    assert.match(r.errors.join(),/1회/);
    assert.match(nutrition_claims('sg',[{key,text:'100 g. Serving size: 100 g.'}],n).errors.join(),/1회/);
    assert.deepEqual(nutrition_claims('sg',[{key,text:'Serving size: 25 g. Per serving: 1 g protein.'}],n).errors,[]);
  }
});

test('싱가포르 패널 생략이나 수동 확인을 선택해도 원본 충돌이 남는다',()=>{
  const product=map_product(validate_product(response({values:{sugar_g:2}})));
  const nutrients=review_nutrition(product);
  const x={country:'sg',pack:'unit',product,nutrients,rows:[{key:'product_name',text:'Sauce'}],
    input:{output_checks:{sg_nip_duty_none:true,sg_nip_not_required:true}}};
  const check=()=>country_review(x);
  for(const item of check().checks)x.input.country_answers=confirm_country_check(check(),item.id,true);
  assert.match(check().problems.join(),/완제품.*당류.*2.*0\.4/);
});

test('완제품 표시에 한해 반올림으로 재현되는 차이는 구분하고 초안은 원값으로 계산한다',()=>{
  for(const [sugar_g,displayed] of [[3.49,3],[3.5,4],[2.65,2.7],[1.005,1.01],[.6749,.67]]){
    const n=review(response({sugar_g,values:{sugar_g:displayed}}));
    assert.deepEqual(n.reference_errors,[]);
    assert.deepEqual(n.reasons,[]);
    assert.equal(n.reference_rounding.length,1);
    assert.match(n.reference_rounding[0],/100 g당 당류 표시값 .*구성품 합산/);
    const exact=review(response({sugar_g}));
    assert.deepEqual(exact.reference_rounding,[]);
    for(const country of ['sg','fr']){
      const panel=review_nutrition_label(n,country,'unit');
      assert.deepEqual(panel.label_held_reasons,[]);
      assert.deepEqual(panel.rows,review_nutrition_label(exact,country,'unit').rows);
      const [check]=reference_rounding_checks(country,n.reference_rounding);
      assert.match(check.label,/포장 원본/);
      assert.deepEqual(reference_rounding_checks(country),[]);
    }
  }
});

test('반올림 경계 밖, 0 불일치, 수치 누락과 단위 충돌은 대조 확인으로 해제할 수 없다',()=>{
  for(const [sugar_g,displayed] of [[3.5,3],[2.6499,2.7],[1.015,1.01],[.0001,0],[0,.01],[null,.2]]){
    const n=review(response({sugar_g,values:{sugar_g:displayed}}));
    assert.deepEqual(n.reference_rounding,[]);
    assert.match(n.reference_errors.join(),sugar_g===null?/자료 없음/:/당류/);
    assert.ok(review_nutrition_label(n,'fr','unit').rows.every(r=>r.value===null));
  }
  const n=review(response({basis:'100 mL당',sugar_g:1.005,values:{sugar_g:1.01}}));
  assert.deepEqual(n.reference_rounding,[]);
  assert.match(n.reference_errors.join(),/단위/);
});

test('완제품 부피 환산 후 반올림, 불일치, 확인된 0을 개별 구분한다',()=>{
  const n=review(response({amount:250,unit:'mL',basis:'총 내용량당',sugar_g:.19,
    values:{sugar_g:.48,protein_g:30,trans_fat_g:0}}));
  assert.equal(n.reference_rounding.length,1);
  assert.match(n.reference_rounding[0],/250 mL당 당류.*0\.48.*0\.475/);
  assert.equal(n.reference_errors.length,1);
  assert.match(n.reference_errors[0],/단백질.*30.*32\.5/);
  assert.ok(review_nutrition_label(n,'sg','unit').rows.every(r=>r.value===null));
});

test('완제품 표시의 반올림을 영양 강조 경계나 시험성적서 대조에 적용하지 않는다',()=>{
  const n=review(response({sugar_g:.54,values:{sugar_g:.5}}));
  assert.equal(n.reference_rounding.length,1);
  for(const [country,text] of [['sg','Sugar-free'],['fr','Sans sucres']]){
    const result=nutrition_claims(country,[{key:'product_name',text}],n,{type:'standard'});
    assert.match(result.errors.join(),/당류.*0\.54/);
    assert.match(nutrition_assay(country,n,{sugar_g:'0.5'}).errors.join(),/시험성적서.*당류/);
    assert.deepEqual(nutrition_assay(country,n,{sugar_g:'0.54'}).errors,[]);
  }
});

test('국가별 반올림 대조는 패널 생략에도 남고 기존 확인은 원수치가 달라지면 무효다',()=>{
  for(const country of ['sg','fr']){
    const inspect=(sugar_g,country_answers)=>{
      const p=map_product(validate_product(response({sugar_g,values:{sugar_g:.4}})));
      return country_review({country,product:p,pack:'unit',nutrients:review_nutrition(p),
        rows:[{key:'product_name',text:country==='sg'?'Tomato sauce':'Sauce tomate'}],
        input:{country_answers,output_checks:country==='sg'?{sg_nip_duty_none:true,sg_nip_not_required:true}:{}}});
    };
    const first=inspect(.42);
    assert.match(first.problems.join(),/완제품 표시값 반올림 대조/);
    const saved=confirm_country_check(first,'reference_rounding',true);
    assert.ok(inspect(.42,saved).checked.includes('reference_rounding'));
    const changed=inspect(.43,saved);
    assert.ok(!changed.checked.includes('reference_rounding'));
    assert.match(changed.problems.join(),/완제품 표시값 반올림 대조/);
    assert.match(inspect(.46,saved).errors.join(),/완제품.*당류.*0\.46/);
  }
});

test('원본 반올림 단위만 기록하고 적용 전후의 수출국 표시값과 미반올림 계산값을 유지한다',()=>{
  const detail=product({values:{kcal:160,sodium_mg:120}});
  Object.assign(detail.components[0].nutrition,{kcal:161.3,sodium_mg:119.2});
  const p=map_product(validate_product(to_shared(detail,{for:'라벨'})));
  const steps={kcal:'5',sodium_mg:'10'};
  const proof={steps,edition:'포장 시안 B',document:'가상 근거 1호'};
  const read=value=>review_nutrition(p,{},null,value);
  const baseline=read(),resolved=read(proof);
  assert.equal(baseline.reference_errors.length,2);
  for (const invalid of [{steps},{steps,edition:'개정안'},{...proof,document:'미확인'},{...proof,edition:'확인 중'},
    {...proof,document:'ＴＢＤ'},{...proof,steps:{kcal:'100',sodium_mg:10}}]){
    assert.equal(read(invalid).reference_errors.length,2);
  }
  assert.deepEqual(resolved.reference_errors,[]);
  assert.equal(resolved.reference_rounding.length,2);
  assert.deepEqual(resolved.unrounded,baseline.unrounded);
  assert.equal(resolved.unrounded.kcal,161.3);
  assert.equal(resolved.unrounded.sodium_mg,119.2);
  const control=structuredClone(detail);
  control.product.label_nutrition.values={kcal:161.3,sodium_mg:119.2};
  const matching=review(to_shared(control,{for:'라벨'}));
  for(const country of ['fr','sg']){
    assert.deepEqual(review_nutrition_label(resolved,country,'unit').rows,review_nutrition_label(matching,country,'unit').rows);
    assert.equal(nutrition_assay(country,resolved,{kcal:'160',sodium_mg:'120'}).errors.length,2);
    const inspect=(answers,batch_id='lot-a')=>country_review({country,product:p,pack:'unit',rows:[],
      nutrients:read(answers.nutrition_evidence),input:{batch_id,country_answers:answers}});
    const draft=inspect({nutrition_evidence:proof});
    assert.ok(draft.checks.some(c=>c.id==='reference_rounding'));
    assert.match(draft.problems.join(),/완제품 표시값 반올림 대조/);
    const saved=JSON.parse(JSON.stringify(confirm_country_check(draft,'reference_rounding',true)));
    assert.ok(inspect(saved).checked.includes('reference_rounding'));
    assert.ok(!inspect(saved,'lot-b').checked.includes('reference_rounding'));
    saved.nutrition_evidence.edition='시안 C';
    assert.ok(!inspect(saved).checked.includes('reference_rounding'));
    saved.nutrition_evidence.document='';
    assert.equal(inspect(saved).errors.filter(e=>e.includes('포장 판본')).length,2);
  }
});

test('포장 판본과 근거를 적어도 실제 불일치·0·다른 영양소·누락을 허용하지 않는다',()=>{
  const detail=product({values:{kcal:170,sodium_mg:0,protein_g:10,fiber_g:1}});
  Object.assign(detail.components[0].nutrition,{kcal:151,sodium_mg:1,protein_g:9,fiber_g:null});
  const p=map_product(validate_product(to_shared(detail,{for:'라벨'})));
  const n=review_nutrition(p,{},null,{edition:'판본 B',document:'가상 기준서',steps:{kcal:'10',sodium_mg:'10',protein_g:'10'}});
  assert.equal(n.reference_errors.length,4);
  assert.ok(n.reference_rows.every(r=>r.selected===''&&r.candidates.length===0));
  assert.equal(n.reference_rounding.length,0);
});
