import test from 'node:test';
import assert from 'node:assert/strict';
import { ai_issues, allergen_summary, apply_ai_result, build_ai_request, saved_ai_issues, validate_ai_response, with_edited_emphasis } from '../services/ai_translation.ts';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { ingredient_review, ingredient_substitution } from '../services/ingredient_translation.ts';
import { edit_draft } from '../services/label_generator.ts';
import { fr_ingredient_emphasis_lines } from '../services/final_save_gate.ts';

const make_product = (...raw) => ({components:[{
  name:'소스',ingredients_confirmed:true,
  ingredients:raw.map(name=>({name,allergens:[name],allergen_status:'confirmed',children:[]})),
  cross_contact:{raw:'호두',status:'confirmed',usable:true},
}]});
function sample(country,name_text,back_ko='새우분말'){
  const product=make_product('새우');
  product.components[0].ingredients[0].name='새우분말';
  const req={country,target_lang:country==='fr'?'fr':'en',texts:[],components:[
    {ref:'idx:0', name:'소스', ingredients:[{path:'1',name:'새우분말',origin:null}],cross_contact:null},
  ]};
  const ai=validate_ai_response(req,{texts:[],components:[
    {ref:'idx:0',name_text:'Sauce',name_back_ko:'소스',cross_contact:null,
      ingredients:[{path:'1',name_text,back_ko,origin_text:null,allergens:[{group:'crustacean',basis:'test'}],uncertain:false}]},
  ]},'mock');
  const draft={country,rows:[{key:'ingredients',label_ko:'원재료',text:'새우분말'},{key:'allergens',text:''}]};
  const apply=()=>apply_ai_result(product,draft,ai);
  return {product,ai,ingredient:ai.components[0].ingredients[0],apply};
}
for(const [country,wrong,good] of [['fr','poudre de crabe','poudre de crevette'],['sg','crab powder','shrimp powder']]){
  test(country+' 새우분말의 번역·역번역·미검사 후보 대조',()=>{
    for(const [target,back] of [[wrong,'게분말'],[wrong,'새우분말'],[good,'게 가루'],[good,'우유분말'],[good,'새우소스']]){
      const {ingredient,apply}=sample(country,target,back);
      assert.equal(ingredient.conflict,true);
      const row=apply().rows[0];
      assert.equal(row.status,'pending');
      assert.equal(row.text,'새우분말');
    }
    const ok=sample(country,good);
    assert.equal(ok.ingredient.conflict,false);
    assert.equal(ok.apply().rows[0].status,'candidate');
    ok.ingredient.name_text=wrong;
    assert.equal(ok.apply().rows[0].status,'pending');
    ok.ingredient.name_text=good;
    ok.ingredient.back_ko='게 분말';
    assert.equal(ok.apply().rows[0].status,'pending');
  });
  test(country+' 모의 AI 오역을 올바른 원료와 가공 형태로 직접 고쳐야 기존 오류 해제',()=>{
    const {product,ai,apply}=sample(country,wrong,'게분말');
    const d=apply();
    const edit=t=>with_edited_emphasis(product,edit_draft(d,'ingredients','Sauce: '+t));
    assert.equal(ai_issues(ai,d).length,1);
    assert.equal(ai_issues(ai,edit(wrong)).length,1);
    assert.equal(ai_issues(ai,edit(wrong+', '+good)).length,1);
    assert.equal(ai_issues(ai,edit(good+', '+wrong),product).length,1);
    const false_title=edit_draft(d,'ingredients',wrong+': '+good);
    assert.equal(ai_issues(ai,false_title,product).length,1);
    assert.match(ingredient_review(country,product,false_title.rows).errors.join(),/구성품명.*알레르기/);
    assert.deepEqual(inspect(country,product,good+': '+good).errors,[]);
    assert.ok(ingredient_review(country,product,edit(wrong+', '+good).rows).errors.length);
    assert.equal(ai_issues(ai,edit(wrong+(country==='fr'?' (crevette)':' (shrimp)'))).length,1);
    assert.equal(ai_issues(ai,edit(country==='fr'?'crevette':'shrimp')).length,1);
    const fixed=edit(good);
    assert.deepEqual(ai_issues(ai,fixed),[]);
    assert.deepEqual(ingredient_review(country,product,fixed.rows),{errors:[],checks:[]});
    assert.equal(apply_ai_result(product,fixed,ai).rows[0].text,'Sauce: '+good);
    assert.equal(d.rows[1].status,'candidate');
    assert.deepEqual(saved_ai_issues(fixed),[]);
    const row=fixed.rows[0];
    if(country==='fr'){
      assert.deepEqual(row.emphasis.map(e=>row.text.slice(e.start,e.end)),['crevette']);
      assert.deepEqual(fr_ingredient_emphasis_lines(allergen_summary(product,'fr',ai).direct,row,g=>g),[]);
    } else assert.equal(row.emphasis,undefined);
    ai.problems.push('다른 확인 필요');
    assert.deepEqual(ai_issues(ai,fixed),['다른 확인 필요']);
  });
}

const food=(name,children=[],other={})=>({name,children,allergens:[],allergen_status:'not_applicable',...other});
const recipe=(...ingredients)=>({components:[{name:'테스트',ingredients,ingredients_confirmed:true}]});
const inspect=(country,product,text)=>ingredient_review(country,product,[{key:'ingredients',text}]);
for(const [country,source,wrong,back,good] of [
  ['sg','쌀가루','corn flour','옥수수가루','rice flour'],
  ['sg','설탕','salt','소금','sugar'],
  ['sg','고춧가루','garlic powder','마늘분말','chili powder'],
  ['sg','소금','sugar','설탕','salt'],
  ['sg','마늘분말','onion powder','양파분말','garlic powder'],
  ['fr','쌀가루','farine de maïs','옥수수가루','farine de riz'],
  ['fr','고춧가루','poudre d’ail','마늘가루','piment en poudre'],
  ['fr','설탕','sel','소금','sucre'],
]){
  test(country+' '+source+'의 오역·역번역 오류를 거절하고 해당 위치의 수정만 인정',()=>{
    const product=recipe(food(source));
    const req={country,target_lang:country==='sg'?'en':'fr',texts:[],components:[{
      name:'테스트',ref:'idx:0',ingredients:[{name:source,path:'1',origin:null}],cross_contact:null,
    }]};
    const response=(name_text,back_ko)=>validate_ai_response(req,{texts:[],components:[{
      ref:'idx:0',name_text:'Test',name_back_ko:'테스트',cross_contact:null,
      ingredients:[{path:'1',name_text,back_ko,origin_text:null,allergens:[],uncertain:false}],
    }]},'mock');
    const draft={country,rows:[{key:'ingredients',label_ko:'원재료',text:source}]};
    for(const [t,b] of [[wrong,back],[wrong,source],[good,back]]){
      const ai=response(t,b);
      const d=apply_ai_result(product,draft,ai);
      assert.equal(d.rows[0].status,'pending',t);
      assert.equal(d.rows[0].text,source);
      assert.ok(ai_issues(ai,edit_draft(d,'ingredients',wrong+', '+good),product).length);
      assert.deepEqual(ai_issues(ai,edit_draft(d,'ingredients',good),product),[]);
    }
    assert.equal(apply_ai_result(product,draft,response(good,source)).rows[0].status,'candidate');
    assert.deepEqual(inspect(country,product,good),{errors:[],checks:[]});
    assert.ok(inspect(country,product,wrong).errors.length);
  });
}
test('원료 경로·순서·추가·누락과 여러 구성품의 중첩 재검증',()=>{
  const p=recipe(food('설탕'),food('간장',[food('물'),food('소금')],{allergens:['밀','대두'],allergen_status:'confirmed'}));
  Object.assign(p.components[0],{amount:20,unit:'g',quantity:1});
  p.components.push({name:'본품',amount:90,unit:'g',quantity:1,ingredients:[food('쌀가루')]});
  const good='Cake: Rice flour / Sauce: Sugar, Soy sauce (wheat) [water, salt]';
  assert.deepEqual(inspect('sg',p,good),{errors:[],checks:[]});
  for(const bad of [
    good.replace('Sugar, ',''),good.replace('water, salt','water'),good.replace('water, salt','salt, water'),
    good.replace('water, salt','water, salt, oil'),good.replace('[water, salt]','[water], salt'),
    good.replace('(wheat)','(wheat, crab)'),good.replace('Sugar','sugar and salt'),good.replace('Sugar','Sugar (shrimp)'),
    good.replace('Sugar','Sugar, sugar'),good.replace(' / Sauce',' / Extra: Salt / Sauce'),
    good.replace('salt]','salt'),good.replace('salt]','salt] crab'),good.replace('Rice flour','Rice'),
  ]) assert.ok(inspect('sg',p,bad).errors.length,bad);
});
test('미등록 사전 단어는 원료 경로와 표시명을 함께 확인하고 직접 함유 두 원료는 각각 허용',()=>{
  const manual=inspect('sg',recipe(food('가상복합물')),'Demo blend');
  assert.equal(manual.errors.length,0);
  assert.match(manual.checks[0].label,/가상복합물.*Demo blend/);
  assert.deepEqual(inspect('sg',recipe(food('새우분말'),food('게분말')),'shrimp powder, crab powder'),{errors:[],checks:[]});
  assert.match(inspect('sg',recipe(food('쌀')),'Crab: Rice').errors.join(),/구성품명.*crab/);
  assert.deepEqual(inspect('sg',recipe(food('쌀')),'Milk-free rice cake: Rice').errors,[]);
  assert.deepEqual(inspect('sg',recipe(food('쌀')),'Coconut milk: Rice').errors,[]);
  assert.deepEqual(inspect('sg',recipe(food('혼합물',[food('게분말')])),'Crab: Blend [Crab powder]').errors,[]);
});

for(const country of ['sg','fr'])test(country+' 생성 → 복합 원료·알레르기·원산지·첨가물 확인 → 저장본 재조회 → 부분 수정',()=>{
  const fr=country==='fr';
  const unit={quantity:1,unit:'g',ingredients_confirmed:true,cross_contact:{raw:null,status:'not_applicable',usable:true}};
  const product={
    source:{item_id:'demo',fields:[],name_ko:'가상식품'},fields:[],manufacturing_country:'KR',
    components:[
      {...unit,id:'a',amount:20,name:'조미액',ingredients:[
        food('고추장',[
          food('간장',[food('물'),food('소금')],{allergens:['밀','대두'],allergen_status:'confirmed'}),
          food('고춧가루',[],{origin:'튀르키예산',name_en:'Chili powder'}),
        ],{origin:'국산',allergens:['밀','대두'],allergen_status:'confirmed'}),
        food('구연산',[],{is_additive:true,additive_function:'산도조절제',ins_no:'330'}),
      ]},
      {...unit,id:'b',amount:100,name:'본품',ingredients:[
        food('쌀가루',[],{origin:'태국산'}),food('소금'),
      ]},
    ]
  };
  const req=build_ai_request(product,country);
  req.texts=[];
  const words=fr?{조미액:'Sauce',본품:'Base',쌀가루:'Farine de riz',고추장:'Gochujang',간장:'Sauce soja',
    물:'Eau',소금:'Sel',고춧가루:'Poudre de piment',구연산:'Acidifiant : acide citrique',국산:'Corée',태국산:'Thaïlande',튀르키예산:'Turquie'}
    :{조미액:'Sauce',본품:'Base',쌀가루:'Rice flour',고추장:'Gochujang',간장:'Soy sauce',
    물:'Water',소금:'Salt',고춧가루:'Chili powder',구연산:'Acidifier: citric acid',국산:'Korea',태국산:'Thailand',튀르키예산:'Turkey'};
  const raw={texts:[],components:req.components.map(c=>({
    ref:c.ref,name_text:words[c.name],name_back_ko:c.name,cross_contact:null,ingredients:c.ingredients.map(i=>({
      path:i.path,name_text:words[i.name],origin_text:words[i.origin]??null,back_ko:i.name,allergens:[],uncertain:false,
    })),
  }))};
  const ai=validate_ai_response(req,raw,'mock');
  assert.deepEqual(ai.problems,[]);
  const d=apply_ai_result(product,{country,rows:[{key:'ingredients',text:''}]},ai);
  assert.equal(d.rows[0].status,'candidate',d.rows[0].reason);
  assert.match(d.rows[0].text,/^Base: .* \/ Sauce: Gochujang \((wheat, soybean|blé, soja)\)/);
  const data={country,pack:'unit',product,rows:d.rows,input:{output_checks:{sg_nip_duty_yes:true}},
    nutrients:{basis:'100g',unrounded:{sugar_g:1},reasons:[],differences:[]}};
  const review=()=>country_review(data);
  assert.deepEqual(review().errors,[]);
  const checks=review().checks.filter(c=>c.id.startsWith('ingredient_name_'));
  assert.equal(checks.length,1);
  assert.match(checks[0].label,/구연산/);
  for(const c of review().checks)data.input.country_answers=confirm_country_check(review(),c.id,true);
  assert.deepEqual(country_review(JSON.parse(JSON.stringify(data))).problems,[]);
  const old=JSON.parse(JSON.stringify(data));
  old.rows[0].ai.checks=3;
  assert.deepEqual(saved_ai_issues({country,rows:old.rows}),[]);
  assert.ok(country_review(old).problems.some(p=>p.includes('역번역')));
  for(const c of country_review(old).checks)old.input.country_answers=confirm_country_check(country_review(old),c.id,true);
  assert.deepEqual(country_review(old).problems,[]);
  for(const [from,to] of [[words.태국산,words.국산],[words.국산,words.국산+', '+words.소금],[words.물,words.소금],[words.고춧가루,words.소금],[words.간장,'Salt']]){
    data.rows=edit_draft(d,'ingredients',d.rows[0].text.replace(from,to)).rows;
    const result=review();
    assert.ok(result.errors.length,from);
    assert.deepEqual(result.checked,[]);
  }
  raw.components[0].ingredients.find(i=>i.path==='1.1.2').name_text=fr?'Sucre':'Sugar';
  const bad=validate_ai_response(req,raw,'mock');
  const held=apply_ai_result(product,{country,rows:[{key:'ingredients',text:''}]},bad);
  const edit=t=>edit_draft(held,'ingredients',t);
  assert.equal(ai_issues(bad,edit(d.rows[0].text.replace(words.물+', '+words.소금,words.물+', '+(fr?'Sucre':'Sugar'))),product).length,1);
  assert.deepEqual(ai_issues(bad,edit(d.rows[0].text),product),[]);
});
test('원료 분류가 달라도 오역을 차단하고 사전에 있는 별칭은 인정한다',()=>{
  for(const [source,target,c] of [
    ['우유','peanut','sg'],['우유','peanut (milk)','sg'],['우유','arachide','fr'],['우유분말','farine de blé','fr'],
    ['아몬드가루','peanut flour','sg'],['땅콩분말','poudre de noix','fr'],['대두유','walnut oil','sg'],
    ['게추출물','shrimp extract','sg'],['건새우 분말','crab powder','sg'],['새우분말','shrimp oil','sg'],
    ['우유','peanut butter','sg'],['메추리알','œufs','fr'],['호두','noix de cajou','fr'],
    ['새우분말','rice powder','sg'],['탈지분유','peanut powder','sg'],
  ]) assert.ok(ingredient_substitution(source,target,c),source+' / '+target);
  for (const [source,target,c] of [
    ['새우분말','prawn powder','sg'],['호두가루','ground walnuts','sg'],['카무트','khorasan wheat','sg'],
    ['게 분말','poudre de crabe','fr'],['메밀가루','buckwheat flour','sg'],['대두추출분말','soy extract powder','sg'],
    ['밀가루','farine de blé','fr'],['밀봉','packaged','sg'],['메추리알','œufs de caille','fr'],
    ['땅콩버터','peanut butter','sg'],['새우와 게 혼합분말','shrimp and crab powder','sg'],['전지분유','whole milk powder','sg'],
  ]) assert.equal(ingredient_substitution(source,target,c),null,source+' / '+target);
});
test('FR 저장본 재검토 시 직접 함유 알레르기만 강조하고 혼입·미확정은 제외한다',()=>{
  const product=make_product('우유','계란','아몬드');
  product.components[0].ingredients[2].allergen_status='needs_check';
  const row={key:'ingredients',status:'edited',text:'lait, œuf, AMANDE, LAIT, noix',emphasis:[{start:25,end:29}]};
  const d={country:'fr',rows:[row]};
  const fixed=with_edited_emphasis(product,d);
  assert.deepEqual(fixed.rows[0].emphasis.map(e=>row.text.slice(e.start,e.end)),['lait','œuf','LAIT']);
  assert.deepEqual(row.emphasis,[{start:25,end:29}]);
  assert.equal(with_edited_emphasis(product,fixed),fixed);
  const mixed='lait de coco, poudre de lait. Peut contenir du lait.';
  const updated=with_edited_emphasis(product,{country:'fr',rows:[{...row,text:mixed}]});
  const start=mixed.indexOf('lait.');
  assert.deepEqual(updated.rows[0].emphasis,[{start,end:start+4}]);
  const old=sample('sg','shrimp powder').apply();
  assert.deepEqual(saved_ai_issues(old),[]);
  old.rows[0].ai.checks=2;
  assert.match(saved_ai_issues(old).join(),/복합 원료명/);
});
