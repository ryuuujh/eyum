import {test} from 'node:test';
import assert from 'node:assert/strict';
import {country_review,confirm_country_check} from '../services/country_review.ts';
import {ingredient_sources} from '../services/ingredient_sources.ts';
import {ingredient_review,ingredient_substitution} from '../services/ingredient_translation.ts';
import {food_description} from '../services/food_description.ts';
import {invalidate_edit} from '../services/check_context.ts';
import {allergen_summary} from '../services/ai_translation.ts';
import {fr_ingredient_emphasis_lines} from '../services/final_save_gate.ts';

const entry=(name,allergens=[],children=[])=>({name,allergens,children,allergen_status:allergens.length?'confirmed':'not_applicable'});
const component=(name,amount,ingredients)=>({
  name,amount,unit:'g',quantity:1,ingredients,ingredients_confirmed:true,
  cross_contact:{raw:null,status:'not_applicable',usable:true},
});
function fixture(country){
  const product={source:{item_id:'sample',fields:[]},components:[
    component('소스',25,[entry('혼합조미료',[],[entry('물'),entry('밀',['밀'])])]),
    component('가래떡',140,[entry('쌀')]),
  ]};
  const name=country==='sg'?'ALPHA CUP':'ALPHA en gobelet';
  const ingredients=country==='sg'?'Rice / Blend [Water, Wheat]':'Riz / Mélange [Eau, Blé]';
  return {country,pack:'unit',product,rows:[{key:'product_name',text:name},{key:'ingredients',text:ingredients}],
    nutrients:{basis:'100g',unrounded:{sugar_g:0,protein_g:5,carb_g:40,fat_g:3,fiber_g:0},differences:[],reasons:[]},
    input:{output_checks:{sg_nip_duty_none:true,sg_nip_not_required:true},country_answers:{}}};
}
function confirm_all(x){
  for(const c of country_review(x).checks)x.input.country_answers=confirm_country_check(country_review(x),c.id,true);
  return country_review(x);
}
for(const country of ['sg','fr']){
  test(country+' 설명 후보는 확인된 주원료·구성품을 사용하고 명칭 수정은 직접 적용해야 한다',()=>{
    const x=fixture(country);
    const review=country_review(x);
    const suggestion=country==='sg'?'ALPHA CUP — Rice cakes with sauce':'ALPHA en gobelet — Gâteaux de riz avec sauce';
    assert.equal(review.description.suggestion,suggestion);
    assert.notEqual(x.rows[0].text,suggestion);
    assert.ok(review.checks.some(c=>c.id==='food_description'));
    x.rows[0].text=suggestion;
    assert.equal(country_review(x).description.suggestion,'');
    x.rows[0].text=country==='sg'?'Wheat cakes':'Gâteaux de blé';
    assert.match(country_review(x).errors.join(),/곡물/);
    x.product.components[1].ingredients_confirmed=false;
    assert.equal(food_description(country,x.product,'ALPHA CUP').suggestion,'');
    x.product.components[1].ingredients_confirmed=true;
    x.product.components[1].ingredients=[entry('전분')];
    assert.equal(food_description(country,x.product,'ALPHA CUP').suggestion,'');
  });
  test(country+' 포장 문구는 인쇄 줄과 분리되어도 저장·복원한 강조 검사에서 빠지지 않는다',()=>{
    const x=fixture(country);
    const before=JSON.stringify(x.rows);
    const approved=confirm_all(x);
    assert.deepEqual(approved.problems,[]);
    x.input.country_answers.packaging_claims='LOW-CAL';
    x.input.country_answers.facts={type:'standard',low_energy_type:'other'};
    assert.deepEqual(country_review(x).checked,[]);
    const checked=confirm_all(x);
    assert.match(checked.errors.join(),/열량/);
    if(country==='sg')assert.match(checked.errors.join(),/표시 의무/);
    const restored=country_review(JSON.parse(JSON.stringify(x)));
    assert.deepEqual(restored.errors,checked.errors);
    assert.equal(restored.packaging_claims,'LOW-CAL');
    assert.equal(JSON.stringify(x.rows),before);
    x.input.country_answers.packaging_claims='Wheat-free';
    assert.match(country_review(x).errors.join(),/알레르기 표시 모순/);
  });
  test(country+' 외부 규격서에 기재한 원료·하위 알레르기 불일치는 확인란으로 해제 불가',()=>{
    const x=fixture(country);
    const info=ingredient_sources(country,x.product);
    assert.equal(info.fields[0].registered,'쌀');
    const parent=info.fields.find(f=>f.registered==='혼합조미료');
    assert.deepEqual(parent.registered_allergens,['밀']);
    const records={[parent.id]:{name:'혼합분말',allergens:'밀, 대두'}};
    x.input.country_answers.ingredient_references=records;
    const r=confirm_all(x);
    assert.match(r.errors.join(),/규격서 원료명/);
    assert.match(r.errors.join(),/규격서 알레르기/);
    assert.deepEqual(country_review(JSON.parse(JSON.stringify(x))).sources.values,records);
    x.input.country_answers.ingredient_references[parent.id]={name:'혼합 조미료',allergens:'밀'};
    assert.deepEqual(country_review(x).checked,[]);
    assert.deepEqual(confirm_all(x).problems,[]);
    x.product.components[0].ingredients[0].children[1].allergen_status='needs_check';
    assert.match(confirm_all(x).errors.join(),/하위 원료의 알레르기/);
  });
  test(country+' 같은 알레르기를 여러 경로에서 사용할 때 한 곳의 표기로 다른 경로 누락을 덮지 않는다',()=>{
    const p={components:[component('혼합',90,[entry('혼합조미료',[],[entry('조미액',['밀']),entry('조미액',['밀'])])])]};
    const grain=country==='sg'?'wheat':'blé';
    const line=(s)=>[{key:'ingredients',text:'Mix [A ('+grain+'), B'+s+']'}];
    assert.match(ingredient_review(country,p,line('')).errors.join(),/1\.2.*누락/);
    assert.match(ingredient_review(country,p,line(' (may contain '+grain+')')).errors.join(),/누락/);
    assert.deepEqual(ingredient_review(country,p,line(' ('+grain+')')).errors,[]);
    if(country==='fr'){
      const text=line(' (blé)')[0].text;
      const direct=allergen_summary(p,country,null).direct;
      const emphasis=[{start:text.indexOf('blé'),end:text.indexOf('blé')+3}];
      const blocked=()=>fr_ingredient_emphasis_lines(direct,{text,emphasis,status:'edited'},g=>g);
      assert.ok(blocked().length);
      emphasis.push({start:text.lastIndexOf('blé'),end:text.lastIndexOf('blé')+3});
      assert.deepEqual(blocked(),[]);
    }
  });
}

test('등록 영문명과 출력에서 간장 가공품과 대두 발효 추출물을 구분한다',()=>{
  const product={components:[component('가상분말',30,[{...entry('발효대두추출물',['대두']),name_en:'Soy sauce powder'}])]};
  assert.match(ingredient_sources('fr',product).errors.join(),/영문명/);
  assert.ok(ingredient_substitution('분말양조간장','Extrait de soja fermenté','fr'));
  assert.ok(ingredient_substitution('발효대두추출물','Brewed soy sauce powder','sg'));
  assert.equal(ingredient_substitution('발효대두추출물','Fermented soybean extract','sg'),null);
});
test('기존 포장에 새 강조를 넣으면 영양표 생략과 관련 확인만 해제한다',()=>{
  const prev={output_checks:{sg_date_standard:true,sg_lot_printed:true,sg_nip_duty_none:true,sg_nip_not_required:true,
    organic_terms:true,gluten_free_claim:true,sg_prohibited_claims:true},country_answers:{checked:['packaging_claims']}};
  const next=invalidate_edit(prev,'packaging_claims');
  assert.deepEqual(next.output_checks,{sg_date_standard:true,sg_lot_printed:true});
  assert.equal(next.country_answers.checked,undefined);
  assert.equal(prev.output_checks.sg_nip_not_required,true);
});
