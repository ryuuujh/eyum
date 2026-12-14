import test from 'node:test';
import assert from 'node:assert/strict';
import { ai_issues, allergen_summary, apply_ai_result, saved_ai_issues, validate_ai_response, with_edited_emphasis } from '../services/ai_translation.ts';
import { ingredient_substitution } from '../services/ingredient_translation.ts';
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
    assert.equal(ai_issues(ai,edit(wrong+(country==='fr'?' (crevette)':' (shrimp)'))).length,1);
    assert.equal(ai_issues(ai,edit(country==='fr'?'crevette':'shrimp')).length,1);
    const fixed=edit(good);
    assert.deepEqual(ai_issues(ai,fixed),[]);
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
