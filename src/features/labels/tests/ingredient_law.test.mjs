import test from 'node:test';
import assert from 'node:assert/strict';
import { ingredient_law } from '../services/ingredient_law.ts';
import { allergen_group_of, country_group, suspect_groups_in } from '../services/allergen_review.ts';
import { local_name } from '../services/allergen_terms.ts';

const ing=(name,ins_no=null,props={})=>({name,ins_no,children:[],allergens:[],...props});
const run=(country,items=[],ingredients='',precaution='',product_name='Sauce')=>
  ingredient_law(country,{components:[{ingredients:items}]},Object.entries({ingredients,precaution,product_name}).map(([key,text])=>({key,text})));
const has=(r,id)=>r.checks.some(c=>c.id===id);
const child=items=>[ing('복합원료',null,{children:items})];

test('FR 아스파탐의 E번호 표시와 고유명 표시는 서로 다른 안내가 필요',()=>{
  const short='Contient une source de phénylalanine.';
  const long="Contient de l’aspartame (source de phénylalanine).";
  for(const [ingred,valid,wrong] of [['édulcorant : E 951',long,short],['Édulcorant (aspartame)',short,long],['édulcorant : E962',long,short]]){
    const check=warning=>run('fr',[],ingred,warning,'Sauce avec édulcorant');
    assert.match(check(wrong).errors.join(),/페닐알라닌/);
    assert.deepEqual(check(valid).errors,[]);
    assert.match(check('').errors.join(),/페닐알라닌/);
  }
  assert.match(run('fr',child([ing('첨가물','INS 951')]),'riz').errors.join(),/아스파탐/);
});
test('FR 감미료는 식품명에 표시하며 당류도 넣었으면 병기한다',()=>{
  const items=[ing('설탕'),ing('수크랄로스','955',{is_additive:true,additive_function:'감미료'})];
  const fr=name=>run('fr',items,'sucre, édulcorant : sucralose','avec sucre et édulcorant',name);
  assert.match(fr('Sauce').errors.join(),/식품명/);
  assert.match(fr('Sauce avec édulcorant').errors.join(),/당류/);
  assert.deepEqual(fr('Sauce avec sucres et édulcorants').errors,[]);
  assert.deepEqual(run('sg',items,'sugar, sucralose').errors,[]);
});
test('FR 여섯 색소별로 개별 경고 연결과 예외를 확인하며 한 문구가 다른 색소 누락을 덮지 않음',()=>{
  const warning='peut avoir des effets indésirables sur l’activité et l’attention chez les enfants.';
  for(const n of [102,104,110,122,124,129]){
    const r=run('fr',child([ing('착색료',String(n))]),'colorant E'+n);
    assert.ok(has(r,'fr_colour_warning'));
    assert.ok(!has(run('fr',[],'colorant E'+n,'E '+n+' : '+warning),'fr_colour_warning'));
  }
  assert.ok(has(run('fr',[],'colorants E102 et E129','E102 : '+warning),'fr_colour_warning'));
  assert.ok(!has(run('fr',[],'colorants E102 et E129','E102, E129 : '+warning),'fr_colour_warning'));
  assert.ok(!has(run('fr',[],'colorant E1103, eau 102 ml'),'fr_colour_warning'));
});
test('SG 타르트라진은 원재료 줄을 보고 아스파탐은 섭취 경고를 확인한다',()=>{
  const items=child([ing('착색료','102'),ing('아스파탐')]);
  const fail=run('sg',items,'colour, aspartame','tartrazine');
  assert.match(fail.errors.join(),/페닐알라닌/);
  assert.ok(has(fail,'sg_tartrazine'));
  for(const text of ['tartrazine','colour (102)','colour (FD Yellow #5)']){
    const ok=run('sg',items,text+', aspartame','Phenylketonurics: contains phenylalanine');
    assert.deepEqual(ok.errors,[]);assert.ok(!has(ok,'sg_tartrazine'));
  }
  assert.ok(has(run('sg',[],'aspartame','PKU patients should avoid phenylalanine'),'sg_aspartame'));
});
test('SG 로열젤리 경고는 식품명 바로 뒤인지 확인한다',()=>{
  const r=run('sg',[ing('로열젤리')],'royal jelly','Not suitable for asthma and allergy sufferers');
  assert.ok(has(r,'sg_royal_jelly'));
  assert.equal(r.checks.find(c=>c.id==='sg_royal_jelly').row,'product_name');
});
test('아황산 총량, 폴리올 합계와 첨가물 이월은 농도·역할을 추정하지 않는다',()=>{
  const items=child([ing('보존료','223'),ing('솔비톨','420'),ing('산도조절제','330',{is_additive:true})]);
  const fr=run('fr',items);
  assert.match(fr.checks.find(c=>c.id==='fr_sulphite').label,/10 mg\/kg.*mg\/L.*초과/);
  assert.ok(has(fr,'fr_polyols'));
  assert.ok(has(fr,'fr_additive_role'));
  const sg=run('sg',items);
  assert.match(sg.checks.find(c=>c.id==='sg_sulphite').label,/10 mg\/kg 이상/);
  assert.ok(has(sg,'sg_additive_role'));
  assert.ok(!has(sg,'fr_polyols'));
  assert.ok(has(run('fr',[ing('부재료',null,{allergens:['아황산류']})]),'fr_sulphite'));
  assert.ok(!has(run('sg',[],'sodium sulfate'),'sg_sulphite'));
});
test('FR 유래 원료 면제 조건은 SG에 적용하지 않으며 복수 원재료의 확인은 중복하지 않는다',()=>{
  const items=[ing('대두유'),ing('밀 유래 말토덱스트린'),ing('대두유')];
  const fr=run('fr',items);
  assert.ok(has(fr,'fr_allergen_derivatives'));
  assert.ok(!has(run('sg',items),'fr_allergen_derivatives'));
  assert.equal(new Set(fr.checks.map(c=>c.id)).size,fr.checks.length);
  assert.deepEqual(run('fr',[ing('쌀')],'riz'),{errors:[],checks:[]});
});
test('구체명과 분류를 보존한다. 루핀과 연체동물은 국가에 따라 다르게 처리한다',()=>{
  for(const [ko,en] of [['문어','octopus'],['가리비','scallop'],['조개','bivalve molluscs'],['바지락','Manila clam']]){
    assert.equal(local_name(ko,'sg'),en);
    assert.equal(country_group(allergen_group_of(ko),'fr'),'mollusc');
    assert.equal(country_group(allergen_group_of(ko),'sg'),'fish');
  }
  assert.deepEqual(suspect_groups_in('루핀가루','lupin flour','fr').map(g=>g.group),['lupin']);
  assert.deepEqual(suspect_groups_in('루핀가루','lupin flour','sg'),[]);
});

test('미함유 문구와 임의 수치만으로 첨가물 함유를 추정하지 않는다',()=>{
  for(const c of ['fr','sg']){
    for(const text of ['sauce sans aspartame','aspartame-free','no aspartame','E 9512','951','102 mg/kg','sucre 10 %']){
      assert.deepEqual(run(c,[],text),{errors:[],checks:[]},text);
    }
  }
});

test('복합 원재료나 저장 문구 단서만 있어도 국가별 확인과 근거를 표시한다',()=>{
  assert.ok(has(run('sg',[],'acesulfame K'),'sg_sweetener_advice'));
  assert.ok(has(run('fr',[],'sulfites'),'fr_sulphite'));
  assert.ok(has(run('sg',[],'sodium metabisulphite'),'sg_sulphite'));
  for(const c of ['fr','sg']){
    const items=child([ing('첨가물','223'),ing('색소','102'),ing('성분','950')]);
    const checks=run(c,items).checks;
    assert.ok(checks.length>=3);
    for(const check of checks){
      assert.ok(check.id.startsWith(c+'_'));
      assert.ok(['product_name','ingredients'].includes(check.row));
      assert.ok(check.basis&&check.label);
      assert.ok(new URL(check.url).hostname.endsWith(c==='fr'?'europa.eu':'gov.sg'));
    }
  }
});
