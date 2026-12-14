import { test } from 'node:test';
import assert from 'node:assert/strict';
import { review_nutrition } from '../services/nutrition_review.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { nutrition_claims } from '../services/nutrition_claims.ts';
import { sg_claim_problems } from '../services/sg_nutrients.ts';

const rows = text => [{key:'product_name', text}];
const omitted = {sg_nip_duty_none:true,sg_nip_not_required:true};
const facts = {type:'standard'};

// 5 g 포장. 제품 관리 API는 0.025 g을 합계 0.03 g으로 보낸 후 다시 100 g당으로 환산한다.
function sachet(sugar_g=0.5, liquid=false) {
  const values={kcal:37,carb_g:7.52,sugar_g,protein_g:0.5,fat_g:0.5,sat_fat_g:0.2,trans_fat_g:0,fiber_g:0,sodium_mg:25.95,cholesterol_mg:0};
  const total={kcal:1.85,carb_g:0.38,sugar_g:Math.round(sugar_g*0.05*100)/100,protein_g:0.03,fat_g:0.03,sat_fat_g:0.01,trans_fat_g:0,fiber_g:0,sodium_mg:1.3,cholesterol_mg:0};
  const per100g=Object.fromEntries(Object.entries(total).map(([k,x])=>[k,x*20]));
  const unit=liquid?'mL':'g';
  return {
    components:[{name:'가상 소스',ingredients:[],amount:5,quantity:1,unit,nutrition_source_confirmed:true,nutrition:{basis:'100'+unit,values}}],
    net_content:{confirmed:{value:5,unit}},
    source:{nutrition:{total,per100g:liquid?null:per100g,totalWeightG:liquid?null:5,heldReasons:[],eu:liquid?null:{salt_g:0.07}}}
  };
}

for (const liquid of [false,true]) test('소포장 '+(liquid?'5 mL':'5 g')+' 영양표와 강조 검사는 동일한 반올림 전 기준값을 사용한다',()=>{
  const n=review_nutrition(sachet(0.5,liquid));
  assert.deepEqual(n.differences,[]);
  assert.equal(n.per100g.sugar_g,0.6,'제품 관리 연동값은 그대로 대조');
  assert.equal(n.unrounded.sugar_g,0.5);
  for (const country of ['sg','fr']){
    const fr=country==='fr';
    const panel=review_nutrition_label(n,country,'unit',['sugar_g']);
    const read=key=>panel.rows.find(r=>r.key===key).value;
    assert.deepEqual(panel.label_held_reasons,[]);
    assert.equal(read('sugar_g'),fr?'<0,5 g':'0.5 g');
    assert.equal(read('carb_g'),fr?'7,5 g':'7.5 g');
    assert.equal(read('energy'),fr?'155 kJ / 37 kcal':'37 kcal (155 kJ)');
    if(fr)assert.equal(read('salt_g'),'0,06 g');
    const name=fr?'Sauce sans sucres':'Sugar-free sauce';
    const review=nutrition_claims(country,rows(name),n,facts);
    assert.deepEqual(review.errors,[]);
    assert.match(review.comparisons[0],/0\.5 g/);
    const above=review_nutrition(sachet(0.504,liquid));
    assert.match(nutrition_claims(country,rows(name),above,facts).errors.join(),/0\.504/);
  }
});
test('제품 관리 쪽 불일치는 표시 수치가 일치해도 보류한다',()=>{
  const p=sachet();
  p.source.nutrition.eu.salt_g=0.06;
  p.source.nutrition.per100g.sugar_g=0.5;
  const n=review_nutrition(p);
  assert.deepEqual(n.differences,['per100g.sugar_g','eu.salt_g']);
  assert.ok(review_nutrition_label(n,'fr','unit').label_held_reasons.length);
  assert.ok(nutrition_claims('fr',rows('Sans sucres'),n,facts).errors.length);
});
test('무당류 표기 변형에도 수치와 싱가포르 영양 패널을 모두 확인한다',()=>{
  const n=review_nutrition(sachet(2));
  for(const text of ['Sugarfree','Sugar\nFree rice cakes','0 sugar','0g sugar','0% sugars','Zero sugar',
    'Sugar-free sauce (not suitable for infants)','Sugar free sauce – do not freeze','Do not freeze\nSugar-free',
    'Sugar-free · serve with low-fat milk','Sugar-free (do not microwave)','SUGAR\u00adFREE','Sugar\u200bfree',
    '0.0 g of sugar','0g of sugars','Free from sugar','Sauce without sugar']){
    assert.match(nutrition_claims('sg',rows(text),n,facts).errors.join(),/당류 2/,text);
    assert.match(sg_claim_problems(omitted,rows(text)).join(),/당류/,text);
  }
  for(const text of ['0 sucre','0 % de sucres','0,0 g de sucre','Sans\nsucres','Zéro sucre (ne pas congeler)'])
    assert.match(nutrition_claims('fr',rows(text),n,facts).errors.join(),/당류 2/,text);
});
test('부정·조리 대상·무첨가·소수 표기는 완제품 무당류와 구분한다',()=>{
  const n=review_nutrition(sachet(2));
  for(const text of ['Not sugarfree','Serve with sugar-free syrup','Serve without sugar','Servir sans sucre','Servir avec du lait sans sucre','Ce produit n’est pas sans sucre']){
    const review=nutrition_claims('sg',rows(text),n,facts);
    assert.deepEqual(review.errors,[],text);
    assert.ok(review.checks.some(c=>c.id==='claim_context'),text);
    assert.deepEqual(sg_claim_problems(omitted,rows(text)),[],text);
  }
  for(const text of ['No sugar\nadded','0 added sugars','0 sucre ajouté','0 % de sucres ajoutés','Sans sucres\najoutés']){
    const review=nutrition_claims('sg',rows(text),n,facts);
    assert.deepEqual(review.errors,[],text);
    assert.ok(review.checks.some(c=>c.id==='added_sugar'),text);
  }
  for(const text of ['2.0 g sugar','20 sugar cubes','2,0 g de sucre','Sugarfreedom','2.0 g of sugar','0.4 g of sugar']){
    assert.deepEqual(sg_claim_problems(omitted,rows(text)),[],text);
  }
});
