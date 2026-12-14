import test from 'node:test';
import assert from 'node:assert/strict';
import { nutrition_claims } from '../services/nutrition_claims.ts';
import { sg_claim_problems } from '../services/sg_nutrients.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
const base={sugar_g:0.5,carb_g:20,fat_g:0.1,trans_fat_g:0,sat_fat_g:0.05,fiber_g:1,protein_g:3,sodium_mg:5,cholesterol_mg:0};
const standard={type:'standard'};
const row=text=>[{key:'product_name',text}];
const run=(country,text,v={},facts=standard,basis='100g',more={})=>nutrition_claims(country,row(text),
 {basis,unrounded:{...base,...v},reasons:[],differences:[],energy_unknown:[],organic_acid_sources:[],...more},facts);
const pass=r=>assert.deepEqual(r.errors,[]);
const block=(r,re)=>assert.match(r.errors.join('|'),re);
test('SG Sugar-free 2g·미입력·0.504g 보류, 경계 0.5g과 0 허용',()=>{
  for(const sugar_g of [null,2,0.504])block(run('sg','Sugar-free sauce',{sugar_g}),/당류/);
  for(const sugar_g of [0,0.5])pass(run('sg','FREE OF SUGAR',{sugar_g}));
  block(run('sg','Sugar-free',{},{}),/식사|한 끼/);
});
test('FR sans sucres ajoutés와 sans sucres 구분 및 SG·FR 무첨가 검토',()=>{
  block(run('fr','SANS SUCRES',{sugar_g:2}),/당류/);
  for(const [country,text] of [['fr','Sans sucres ajoutés'],['sg','No added sugar'],['sg','No sugar added']]){
    const check=run(country,text,{sugar_g:5});
    pass(check);assert.ok(check.checks.some(t=>t.id==='added_sugar'));
  }
  block(nutrition_claims('sg',[...row('No added sugar'),{key:'ingredients',text:'Rice, sugar, salt'}],{basis:'100g',unrounded:base},standard),/설탕|첨가/);
});
test('SG 식사대용은 1회분, 저당은 별도 1회분 대안도 지원',()=>{
  const meal={type:'meal',serving:'50'};
  pass(run('sg','sugar free',{sugar_g:1},meal));
  block(run('sg','sugar free',{sugar_g:0.4},{...meal,serving:'150'}),/당류/);
  for(const serving of ['', '0','NaN','-30','1e3']) block(run('sg','Fat-free',{}, {...meal,serving}),/1회/);
  block(run('sg','low sugar',{sugar_g:7}),/1회/);
  pass(run('sg','low sugar',{sugar_g:7},{serving:'25'}));
  block(run('fr','faible teneur en sucres',{sugar_g:7},{serving:'25'}),/당류/);
});
test('고형식과 액상 저당·저지방 및 무지방 국가별 경계',()=>{
  for(const [c,s,f] of [['fr','Faible teneur en sucres','Faible teneur en matières grasses'],['sg','Low in sugar','Low fat']]){
    pass(run(c,s,{sugar_g:5}));pass(run(c,s,{sugar_g:2.5},standard,'100mL'));
    block(run(c,s,{sugar_g:2.51},standard,'100mL'),/당류|1회/);
    block(run(c,f,{fat_g:2},standard,'100mL'),/지방/);
    pass(run(c,f,{fat_g:3}));
  }
  pass(run('fr','Sans matières grasses',{fat_g:0.5}));
  block(run('sg','Fat free',{fat_g:0.151}),/지방/);
  pass(run('sg','Fat free',{fat_g:0.15}));
});
test('소금 강조에는 나트륨 mg 기준을 사용, 액상을 질량으로 추정하지 않음',()=>{
 for(const [country,free,low] of [['sg','Sodium free','Very low salt'],['fr','Sans sel','Très faible teneur en sodium']]){
   pass(run(country,free));block(run(country,free,{sodium_mg:5.01}),/나트륨/);
   block(run(country,free,{},standard,'100mL'),/100 ?g/);
   pass(run(country,low,{sodium_mg:40}));block(run(country,low,{sodium_mg:41}),/나트륨/);
 }
});
test('포화지방과 트랜스지방 합계 및 10% 열량비, SG 트랜스지방 미만 기준',()=>{
 block(run('fr','Sans acides gras saturés',{sat_fat_g:0.1,trans_fat_g:0.01}),/포화지방/);
 block(run('sg','low saturated fat',{sat_fat_g:1.3,trans_fat_g:0.3,fat_g:2}),/포화지방/);
 block(run('sg','low saturated fat',{sat_fat_g:1.4,trans_fat_g:0,fat_g:1.4}),/10%/);
 pass(run('sg','trans fat free',{trans_fat_g:0.499,fat_g:1}));
 block(run('sg','trans fat free',{trans_fat_g:0.5,fat_g:1}),/트랜스지방/);
});
test('SG 단백질과 에너지 강조에는 1일 섭취량 확인, FR 단백질은 열량비',()=>{
  pass(run('fr','Riche en protéines',{protein_g:20}));
  block(run('fr','Riche en protéines',{protein_g:1}),/단백질/);
  block(run('sg','High in protein',{protein_g:15},{daily:'60'}),/10 ?g/);
  const ok=run('sg','High in protein',{protein_g:15},{daily:'100'});
  pass(ok);assert.ok(ok.checks.some(c=>c.id==='daily_label'));
  block(run('sg','source of energy',{}, {daily:'100'}),/300/);
});
test('검사 대상과 영양 패널 생략은 최종 표시 및 문구에 따라 결정',()=>{
 for(const text of ['Free of Sugar','Good source of dietary fibre','High protein','Supports immunity','Low in sodium']){
   assert.ok(sg_claim_problems({sg_nip_duty_none:true},row(text)).length,text);
 }
 assert.deepEqual(sg_claim_problems({sg_nip_duty_yes:true,sg_claim_sugar:true},row('Free of sugar')),[]);
 assert.ok(run('fr','contribue à la digestion').checks.some(c=>c.id==='health'));
 block(run('sg','Cures diabetes'),/치료/);
 block(run('fr','Prévient le diabète'),/치료/);
 assert.equal(run('fr','Pâtes au riz').checks.length,0);
});
test('혼합 단위 및 미확인 자료로 숫자를 통과시키지 않음',()=>{
 block(run('sg','Sugar-free',{},standard,'mixed'),/기준/);
 block(run('fr','sans sucres',{},standard,'100g',{differences:['total.sugar_g']}),/불일치/);
});
test('제품 계산 합계 반올림 전 수치로 무당류 경계 검증',()=>{
 const v={...base,kcal:99,sugar_g:0.504};
 const total={...v,sugar_g:0.5};
 const product={components:[{name:'demo',ingredients:[],amount:100,quantity:1,unit:'g',nutrition_source_confirmed:true,nutrition:{basis:'100g',values:v}}],net_content:{confirmed:{value:100,unit:'g'}},source:{nutrition:{total,per100g:total,totalWeightG:100,heldReasons:[],eu:{salt_g:0.01}}}};
 const n=review_nutrition(product);
 assert.equal(n.per100g.sugar_g,0.5);assert.equal(n.unrounded.sugar_g,0.504);
 block(nutrition_claims('sg',row('sugar free'),n,standard),/당류/);
});
test('0 g·무첨가·부정문과 조리 예시의 오탐을 구분한다',()=>{
  for (const text of ['Zero added sugar','0 g added sugar','0% de sucres ajoutés']) {
    const r=run('sg',text,{sugar_g:5});
    pass(r);assert.ok(r.checks.some(c=>c.id==='added_sugar'));
  }
  for(const text of ['0g sugar','0 % de sucres','Sugar-free, do not refrigerate'])block(run('sg',text,{sugar_g:2}),/당류/);
  for(const text of ['Serve with low-fat milk','Not sugar-free']){
    const r=run('sg',text,{fat_g:10,sugar_g:2});
    pass(r);assert.deepEqual(r.checks.map(c=>c.id),['claim_context']);
  }
  assert.equal(run('sg','2.0g sugar').meal_question,false);
});
test('에너지 공급원은 SG 1회분과 하루 섭취량을 모두 확인하고 고열량은 식품 유형을 확인한다',()=>{
  const v={carb_g:20,fiber_g:1,protein_g:3,fat_g:8};
  const r=run('sg','Source of energy',v,{serving:'100',daily:'200'});
  pass(r);assert.ok(r.comparisons.some(c=>c.includes('kcal/1회')));
  assert.ok(r.comparisons.some(c=>c.includes('kcal/일')));
  block(run('sg','Source of energy',v,{serving:'10',daily:'200'}),/100 kcal/);
  block(run('sg','Source of energy',v,{serving:'100',daily:'180'}),/300 kcal/);
  block(run('sg','High in energy',v,{daily:'200'}),/300 kcal/);
  const high=run('sg','High energy',{...v,fat_g:25},{daily:'100'});
  pass(high);assert.ok(high.checks.some(c=>c.id==='high_energy'));
});
test('저열량 강조의 SG 식품 유형과 FR 액상·고형물 기준을 구분한다',()=>{
  const v={carb_g:10,fiber_g:0,protein_g:0,fat_g:0};
  pass(run('fr','Faible valeur énergétique',v));
  block(run('fr','Low calorie',{...v,carb_g:10.01}),/40 kcal/);
  block(run('fr','Low calorie',v,{},'100mL'),/20 kcal/);
  block(run('sg','Low energy',v),/유형/);
  pass(run('sg','Light in energy',v,{low_energy_type:'other'}));
  block(run('sg','Low calorie',v,{low_energy_type:'beverage'},'100mL'),/8 kcal/);
  pass(run('sg','Low calorie',{...v,carb_g:25},{low_energy_type:'spread'}));
  block(run('sg','Low energy',v,{low_energy_type:'spread'},'100mL'),/100 g/);
});
test('포장·제품명에 있는 한영불 저열량 문구와 약어를 양국의 기준과 대조한다',()=>{
  const omitted={sg_nip_duty_none:true,sg_nip_not_required:true};
  const facts={low_energy_type:'other'};
  const n={basis:'100g',unrounded:base};
  for(const text of ['LOW CAL','LOW-CAL','LOW‑CAL','Lo-Cal','lowcal','LOW\nCAL','LOW\u00adCAL','ＬＯＷ ＣＡＬ','Low Cal™',
    'Low Cals.','Low in kcal','Low calorie','저칼로리','저 칼로리','저열량','저열량식','낮은 열량','칼로리가 낮은 간식',
    'À faible valeur énergétique','Faible en calories','Faible teneur en énergie','Peu calorique','Hypocalorique']){
    const rows=[...row('Sample'),{key:'packaging_claims',text}];
    assert.match(sg_claim_problems(omitted,rows).join(),/저열량/,text);
    assert.deepEqual(sg_claim_problems({sg_nip_duty_yes:true,sg_claim_basic:true},rows),[],text);
    assert.equal(nutrition_claims('sg',rows,n).energy_question,true,text);
    block(nutrition_claims('sg',rows,n,facts),/50 kcal/);
    block(nutrition_claims('fr',rows,n),/40 kcal/);
    block(run('fr',text),/170 kJ/);
  }
});
test('일반 영양 수치·유사 단어·부정문·조리 예시와 완제품 저열량 표시를 구분한다',()=>{
  const omitted={sg_nip_duty_none:true};
  for(const text of ['LOCAL','Locally made','Low calcium','Low calibration','200 kcal','CAL','calories',
    '먼저 칼로리 확인','열량 90 kcal','LOW CALCIUM SOUP','Calories par portion']){
    assert.equal(run('sg',text).energy_question,false,text);
    assert.deepEqual(sg_claim_problems(omitted,row(text)),[],text);
  }
  for(const text of ['Not a low-calorie product','Serve with LOW CAL dressing','Ce produit n’est pas faible en calories',
    '저칼로리 제품이 아닙니다','저열량 아님']){
    const r=run('sg',text);
    assert.equal(r.energy_question,false,text);
    assert.ok(r.checks.some(c=>c.id==='claim_context'),text);
    assert.deepEqual(sg_claim_problems(omitted,row(text)),[],text);
  }
  assert.deepEqual(sg_claim_problems(omitted,[{key:'ingredients',text:'Low-calorie syrup'},
    {key:'nutrition',text:'LOW CAL'},{key:'importer',text:'LOW CAL'}]),[]);
  assert.deepEqual(sg_claim_problems(omitted,[...row('LOW'),{key:'packaging_claims',text:'CAL'}]),[]);
});
test('포장 원문에만 저열량이 있어도 근거 부족 시 통과시키지 않는다',()=>{
  const rows=[...row('Sample'),{key:'packaging_claims',text:'LOW-CAL'}];
  for(const country of ['sg','fr']){
    const n={basis:'100g',unrounded:base,energy_unknown:['미확인']};
    block(nutrition_claims(country,rows,n,{low_energy_type:'other'}),/열량.*원자료/);
    block(nutrition_claims(country,rows,{...n,reasons:['검토 필요']}),/원자료 불일치/);
  }
});
test('SG에서 무열량과 저열량을 함께 표기해도 저열량 수치와 영양표 의무를 별도로 확인한다',()=>{
  const text='Zero calories · LOW CAL';
  block(run('sg',text,{}, {serving:'1',low_energy_type:'other'}),/50 kcal/);
  assert.ok(sg_claim_problems({sg_nip_duty_none:true,sg_nip_duty_yes:true},row(text)).length);
  assert.ok(sg_claim_problems({sg_nip_duty_none:true},[{key:'packaging_claims',text:'LOW CAL'}]).length);
});
test('FR 액상 저열량은 kcal·kJ를 따로 계산하고 SG 강조에는 실제 표시 가능한 항목이 필요하다',()=>{
  const v={carb_g:5,protein_g:0,fat_g:0,fiber_g:0};
  const fr=run('fr','Low energy',v,{},'100mL');
  assert.ok(fr.comparisons.some(x=>x.includes('20 kcal')));
  block(fr,/85 kJ.*80 kJ/);
  block(run('sg','Source of calcium'),/별도 영양정보/);
  block(run('sg','99% sodium free'),/백분율/);
  block(run('fr','99% fat free'),/백분율/);
});
test('SG 단백질 저함량의 미만 기준, 탄수화물 공급원의 초과 기준과 저탄수화물 1회분 대안',()=>{
  block(run('sg','low protein',{protein_g:1,carb_g:20,fiber_g:1,fat_g:0}),/5 %/);
  pass(run('sg','low protein',{protein_g:0.9,carb_g:20,fiber_g:1,fat_g:0}));
  const v={carb_g:11,fiber_g:1};
  block(run('sg','Source of carbohydrate',v),/탄수화물/);
  pass(run('sg','Source of carbohydrates',{...v,carb_g:11.1}));
  pass(run('sg','Low carbohydrate',v));
  pass(run('sg','Low carb',{...v,carb_g:21},{serving:'10'}));
  block(run('sg','Low in carbohydrates',{...v,carb_g:21},{serving:'11'}),/2 g/);
});
