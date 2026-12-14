import test from 'node:test';
import assert from 'node:assert/strict';
import { allergen_summary } from '../services/ai_translation.ts';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { sg_ingredient_allergen_lines, fr_ingredient_emphasis_lines, final_save_blockers, allergen_omission_lines } from '../services/final_save_gate.ts';
import { label_review_result } from '../services/review_display.ts';

const product = (names, cross=null) => ({
  source:{item_id:'demo'},components:[{
    name:'가상 소스',ingredients_confirmed:true,
    ingredients:names.map(name=>typeof name==='string'?{name,allergens:[name],allergen_status:'confirmed',children:[]}:name),
    cross_contact:{raw:cross,usable:true,status:cross?'confirmed':'not_applicable'}
  }],
});
function review(country,names,rows,cross=null) {
  const data={country,pack:'unit',product:product(names,cross),rows,
    nutrients:{basis:'100g',unrounded:{sugar_g:0},reasons:[],differences:[]},
    input:{output_checks:{sg_nip_duty_yes:true,sg_claim_sugar:true},country_answers:{facts:{type:'standard'}}}};
  for(const check of country_review(data).checks)
    data.input.country_answers=confirm_country_check(country_review(data),check.id,true);
  return country_review(data);
}
const row=(text,key='product_name')=>({key,text});
const blocked=r=>assert.match(r.errors.join('|'),/알레르기/);
const clear=r=>assert.deepEqual(r.errors,[]);

test('제품명 미함유와 직접 함유 모순은 원재료·알레르기 줄이 맞아도 최종 저장을 막는다',()=>{
  for(const [country,text,ing,a] of [
    ['sg','Milk-free rice cakes','Rice, milk','Contains: milk.'],
    ['fr','Gâteaux sans lait','lait 20%, sucre',''],
    ['sg','Peanut-free sauce','Rice, peanut','Contains: peanut.'],
    ['fr','Sauce sans arachide','riz, arachide',''],
  ]){
    const r=review(country,[/milk|lait/i.test(text)?'우유':'땅콩'],[row(text),row(ing,'ingredients'),row(a,'allergens')]);
    blocked(r);
    const result=label_review_result({missing_inputs:[],missing_fields:[],held_reasons:[],rows:[],pack:'unit',extra_input_errors:r.problems});
    assert.ok(final_save_blockers({missing_inputs:[],result}).some(b=>b.id==='input_errors'));
  }
});

test('주의 문구·보관 문구·조리법의 명시적 미함유와 혼입 가능 문구를 구분한다',()=>{
  for(const key of ['precaution','storage','instructions']){
    for(const text of ['Dairy‑free','Free from milk','Contains no milk','May contain milk','No egg or milk','No milk, egg or soy'])
      blocked(review('sg',['우유'],[row(text,key)]));
    for(const text of ['Sans lait','Ne contient pas de lait','Peut contenir des traces de lait'])
      blocked(review('fr',['우유'],[row(text,key)]));
  }
  blocked(review('sg',['새우'],[row('No crustaceans')]));
  blocked(review('fr',['아몬드'],[row('Sans fruits à coque')]));
  blocked(review('sg',['새우'],[row('Prawn-free')]));
  blocked(review('fr',['땅콩'],[row('Sans cacahuètes')]));
});

test('미함유 대상이 다른 원료·조리 예시·부정문인 경우 직접 함유와 모순되지 않는다',()=>{
  for (const text of ['Lactose-free milk','Sugar-free milk','Preservative-free milk','Not milk-free','Milk with no added sugar','Serve with dairy-free milk'])
    clear(review('sg',['우유'],[row(text,'instructions')]));
  clear(review('fr',['우유'],[row('Lait sans lactose')]));
  clear(review('fr',['밀'],[row('Pâtes sans gluten')]));
  clear(review('sg',['새우'],[row('Crab-free shrimp')]));
  clear(review('fr',['호두'],[row('Sans noix de cajou')]));
  clear(review('sg',['우유'],[row('Milk-free','importer')]));
});

test('혼입 등록 성분을 미함유·직접 함유로 단정한 문구도 검출한다',()=>{
  for(const text of ['Milk-free','Contains milk']) blocked(review('sg',['새우'],[row(text,'precaution')],'우유'));
  blocked(review('fr',['새우'],[row('Sans crabe')],'게'));
  clear(review('sg',['새우'],[row('Contains shrimp. May contain crab.','precaution')],'게'));
  const ingredient=(name,...allergens)=>({name,children:[],allergens,allergen_status:allergens.length?'confirmed':'not_applicable'});
  clear(review('sg',[ingredient('새우분말','새우'),ingredient('쌀')],[row('Prawn powder, rice','ingredients')],'게'));
  clear(review('sg',[ingredient('두유','대두'),ingredient('설탕')],[row('Soy milk, sugar','ingredients')],'우유'));
});

test('SG 원재료에서 미함유·혼입 가능·다른 식품의 우유 명칭은 직접 함유의 근거가 될 수 없다',()=>{
  const direct=allergen_summary(product(['우유']),'sg',null).direct;
  const check=text=>sg_ingredient_allergen_lines(direct,{text,status:'edited'},g=>g);
  for (const text of ['Rice. May contain milk.','Rice, milk-free powder.','Rice, may contain wheat, milk','Traces of milk','Rice, no milk','Oat milk','Coconut milk']){
    assert.equal(check(text).length,1,text);
    blocked(review('sg',['우유'],[row(text,'ingredients')]));
  }
  for (const text of ['Rice, milk powder','Sugar-free milk','No sugar, milk','Preservative-free milk','Lactose-free milk','Rice, milk. May contain wheat.','Coconut milk, milk powder'])
    assert.deepEqual(check(text),[],text);
});

test('FR에서 강조가 있어도 미함유·혼입구에만 있는 이름은 직접 함유가 아니다',()=>{
  const direct=allergen_summary(product(['우유']),'fr',null).direct;
  const check=text=>{const start=text.lastIndexOf('lait');return fr_ingredient_emphasis_lines(direct,{text,emphasis:[{start,end:start+4}],status:'edited'},g=>g);};
  for(const text of ['riz, sans lait','Peut contenir du lait','traces de lait','lait de coco'])
    assert.equal(check(text).length,1,text);
  for(const text of ['poudre de lait','lait sans lactose','lait de coco, lait','sans sucre, lait'])assert.deepEqual(check(text),[],text);
});

test('미등록 원료라도 두 표시 문구의 모순은 검출하고 식품명 단서만으로 함유를 확정하지 않는다',()=>{
  blocked(review('sg',[],[row('Peanut-free cakes'),row('Contains: milk, peanuts.','allergens')]));
  blocked(review('fr',[],[row('Gâteaux sans lait'),row('poudre de lait, sucre','ingredients')]));
  blocked(review('fr',[],[row('Sans arachides'),row('Peut contenir des arachides.','allergens')]));
  clear(review('sg',[],[row('Milk-free cakes'),row('Coconut milk','ingredients')]));
  clear(review('sg',[],[row('Crab-free cakes'),row('May contain shrimp.','allergens')]));
  clear(review('fr',['우유'],[row('sans sucre, lait','ingredients')]));
  clear(review('sg',['아몬드'],[row('Brazil nut free biscuits'),row('Contains almonds.','allergens')]));
});

test('알레르기 줄과 식품명에서 free from과 무유당을 같은 방식으로 구분한다',()=>{
  const direct=allergen_summary(product(['우유']),'sg',null).direct;
  for(const [claim,n] of [['Lactose-free',0],['Milk‑free',1],['Free from milk',1]]){
    const text='Contains milk. '+claim+'.';
    assert.equal(allergen_omission_lines(direct,text,g=>g,'sg').length,n,claim);
    assert.equal(review('sg',['우유'],[row(text,'allergens')]).errors.length,n,claim);
  }
});
