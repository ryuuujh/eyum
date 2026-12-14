import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingredient_review, ingredient_substitution } from '../services/ingredient_translation.ts';
import { food_description } from '../services/food_description.ts';
import { country_review, confirm_country_check } from '../services/country_review.ts';
import { edit_draft } from '../services/label_generator.ts';
import { make_saved_draft, restore_draft } from '../services/draft_storage.ts';

const raw = (name,detail={}) => ({name, origin:null, allergens:[], children:[], ...detail});
const comp = (name,amount,ingredients) => ({name,amount,unit:'g',quantity:1,ingredients_confirmed:true,ingredients});
const input = () => ({
  source:{item_id:'demo',fields:[]},
  manufacturing_country:'대한민국',
  components:[
    comp('소스',35,[raw('혼합물',{children:[raw('물'),raw('설탕',{labeled_pct:12.5,pct_basis:'구성품 기준'})]})]),
    comp('가래떡',125,[raw('쌀',{origin:'태국',labeled_pct:72,pct_basis:'완제품 기준'})]),
  ],
});
for(const country of ['sg','fr']){
  const fr=country==='fr';
  const rice=fr?'Riz':'Rice', cake=fr?'Gâteaux de riz':'Rice cakes', noodles=fr?'Nouilles':'Noodles';
  const water=fr?'Eau':'Water', sugar=fr?'Sucre':'Sugar', blend=fr?'Mélange':'Mix';
  const thai=fr?'Thaïlande':'Thailand', country_name=fr?'Corée du Sud':'Republic of Korea';
  const line=(name=cake,pct='72%',sub=fr?'12,5 %':'12.5%')=>
    name+': '+rice+' '+pct+' ('+thai+') / Sauce: '+blend+' ['+water+', '+sugar+' '+sub+']';
  const result=(product,ingredients=line(),origin=country_name,product_name=cake)=>
    ingredient_review(country,product,[{key:'product_name',text:product_name},{key:'ingredients',text:ingredients},{key:'origin',text:origin}]);
  const omissions=r=>r.checks.filter(c=>c.id.startsWith('ingredient_quantity_omitted_'));

  test(country+' 원료별 등록 함량이 없어지면 다른 수치와 분리해 경로·기준·생략 근거를 확인한다',()=>{
    const p=input();
    assert.deepEqual(omissions(result(p)),[]);
    const all=result(p,line(cake,'',''));
    assert.deepEqual(all.errors,[]);
    const missing=omissions(all);
    assert.equal(missing.length,2);
    assert.match(missing[0].title,/가래떡.*원재료 1.*누락/);
    assert.match(missing[0].label,/쌀.*72%.*완제품 기준.*생략 사유.*근거/);
    assert.match(missing[1].title,/소스.*원재료 1\.2.*누락/);
    assert.match(missing[1].label,/설탕.*12\.5%.*구성품 기준/);
    assert.match(missing[1].basis,fr?/제22조/:/싱가포르/);
    const partial=result(p,line(cake,''),country_name,rice+' 72%');
    assert.equal(omissions(partial).length,1,'다른 줄의 수치로 원재료 경로의 누락을 자동 해제하지 않음');
    assert.match(ingredient_review(country,p,[]).errors.join(),/원재료 목록/);
    p.components[1].ingredients[0].pct_basis=null;
    assert.match(result(p,line(cake,'')).errors.join(),/함량 기준/);
    p.components[1].ingredients[0].labeled_pct=null;
    assert.equal(omissions(result(p,line(cake,''))).length,0,'등록값이 없는 원료에는 표시를 요구하지 않음');
  });

  test(country+' 동명 구성품과 하위 원료는 경로별로 확인하고 다른 경로의 값으로 대체하지 않는다',()=>{
    const item=n=>raw('설탕',{labeled_pct:n,pct_basis:'구성품 기준'});
    const p=input();
    p.components=[comp('소스',10,[item(25)]),comp('소스',50,[raw('혼합물',{children:[item(25),item(5)]})])];
    const ingredients='Sauce: '+blend+' ['+sugar+' 25%, '+sugar+'] / Sauce: '+sugar;
    const r=result(p,ingredients,country_name,sugar+' 25%');
    assert.deepEqual(r.errors,[]);
    assert.equal(omissions(r).length,2);
    assert.match(omissions(r)[0].title,/소스 \(2\).*1\.2/);
    assert.match(omissions(r)[0].label,/5%/);
    assert.match(omissions(r)[1].title,/소스 \(1\).*원재료 1/);
    assert.equal(new Set(r.checks.map(c=>c.id)).size,r.checks.length);
    assert.ok(r.checks.some(c=>c.label.includes('여러 경로')));
    assert.match(result(p,ingredients,country_name,sugar+' 99%').errors.join(),/식품명.*함량/);
    assert.match(result(p,ingredients.replace('25%','5%')).errors.join(),/1\.1.*함량/);
  });

  test(country+' 수정·저장·재개 뒤 함량 누락은 재확인하고 틀린 수치는 확인으로 풀 수 없다',()=>{
    const product=input();
    const draft={country,pack:'unit',key:'demo',edited:false,source_signature:JSON.stringify(product),
      rows:[{key:'ingredients',status:'candidate',text:line()}]};
    const x={country,pack:draft.pack,product,rows:draft.rows,input:{},nutrients:{basis:'100g',unrounded:{},reasons:[],differences:[]}};
    const check=()=>country_review(x);
    const confirm=()=>{for(const c of check().checks)x.input.country_answers=confirm_country_check(check(),c.id,true);};
    const reopen=text=>{
      const current={draft:edit_draft(draft,'ingredients',text),evidence_revision:'test',schema_version:1,legal_approval:false,print_ready:false};
      const saved=JSON.parse(JSON.stringify(make_saved_draft(draft,current,new Date())));
      const restored=restore_draft(saved,draft.key,draft.source_signature,current.evidence_revision);
      x.rows=restored.saved.current.draft.rows;
      x.input=JSON.parse(JSON.stringify(x.input));
    };
    confirm();
    assert.deepEqual(check().problems,[]);
    reopen(line(cake,'',''));
    assert.deepEqual(check().checked,[]);
    assert.equal(omissions(check()).length,2);
    assert.match(check().problems.join(),/등록 표시 함량 누락/);
    const [first,second]=omissions(check());
    x.input.country_answers=confirm_country_check(check(),first.id,true);
    reopen(line(cake,'',''));
    assert.ok(check().checked.includes(first.id));
    assert.ok(!check().checked.includes(second.id));
    assert.ok(check().problems.some(p=>p.includes(second.title)));
    confirm();
    assert.deepEqual(check().problems,[]);
    product.components[0].ingredients[0].children[1].labeled_pct=10;
    assert.deepEqual(check().checked,[],'등록 근거 변경 시 이전 생략 확인 무효');
    reopen(line(cake,'75%','10%'));
    confirm();
    assert.match(check().errors.join(),/75%.*72%/);
    reopen(line(cake,'72%','10%'));
    confirm();
    assert.deepEqual(check().problems,[]);
  });

  test(country+' 함량은 구성품 순서와 하위 경로, 기준과 수치를 각각 비교한다',()=>{
    const p=input();
    assert.deepEqual(result(p).errors,[]);
    const r=result(p,line(cake,fr?'72 % du produit fini':'72 % of the product',fr?'12,5 % du composant':'12.5% of component'));
    assert.deepEqual(r.errors,[]);
    assert.equal(r.checks.some(c=>c.id.startsWith('ingredient_quantity_')),false);
    assert.match(result(p).checks.map(c=>c.label).join(),/설탕.*12.5%.*구성품 기준/);
    assert.match(result(p,line(cake,'73%')).errors.join(),/쌀.*73%.*72%/);
    assert.match(result(p,line(cake,'72%','1.25%')).errors.join(),/1\.2.*설탕.*1.25%/);
    assert.match(result(p,line(cake,fr?'72% du composant':'72% of the component')).errors.join(),/함량 기준/);
    p.components[1].ingredients[0].pct_basis=null;
    assert.match(result(p).errors.join(),/함량 기준/);
    p.components[1].ingredients[0].labeled_pct=null;
    assert.match(result(p).errors.join(),/근거/);
    assert.deepEqual(result(p,line(cake,'')).errors,[]);
  });

  test(country+' 불가능한 수치, 중복 함량, 등록 근거 없는 표시를 원료명 대조에서 지우지 않는다',()=>{
    const p=input();
    for(const pct of ['150%', '-72%', '−72%', '0%', '100.1 %', '72% (10%)', '72..0%', '72%%', '７２％  ９％']){
      assert.match(result(p,line(cake,pct)).errors.join(),/함량/,pct);
    }
    assert.match(result(p,line(cake+' 120%')).errors.join(),/구성품명.*함량/);
    assert.match(result(p,line().replace(water,water+' 50%')).errors.join(),/물.*등록 근거/);
    assert.match(result(p,line(),country_name,cake+' '+rice+' 90%').errors.join(),/식품명.*함량/);
    assert.match(result(p,line(),country_name,fr?'Avec 90 % de riz':'With 90% rice').errors.join(),/식품명.*함량/);
    assert.match(result(p,line(),country_name,rice+' 72% & '+sugar+' 16%').errors.join(),/식품명.*설탕.*함량/);
    assert.match(result(p,line(),country_name,rice+(fr?' 72 % du composant':' 72% of component')).errors.join(),/식품명.*함량 기준/);
    assert.deepEqual(result(p,line().replace(rice+' 72%',fr?'72 % de riz':'72% Rice')).errors,[]);
  });

  test(country+' 떡과 면은 식품명과 구성품명을 각각 검사하고 혼합 식품을 단정하지 않는다',()=>{
    const p=input();
    assert.match(result(p,line(noodles)).errors.join(),/구성품명.*면류/);
    assert.match(result(p,line().replace(cake+': ','')).errors.join(),/일부 구성품명/);
    assert.match(food_description(country,p,noodles).errors.join(),/식품명.*면류/);
    assert.deepEqual(food_description(country,p,cake+' with sauce').errors,[]);
    assert.equal(food_description(country,p,noodles).suggestion,'');
    p.components[1].name='국수';
    assert.match(food_description(country,p,cake).errors.join(),/떡/);
    p.components.push(comp('가래떡',25,[raw('쌀')]));
    assert.deepEqual(food_description(country,p,noodles+' / '+cake).errors,[]);
  });

  test(country+' 원산지 줄에서 개별 원료의 원산지를 제조국과 분리해 검증한다',()=>{
    const p=input();
    const with_origin=place=>country_name+'. '+rice+' : '+place;
    assert.deepEqual(result(p,line(),with_origin(thai)).errors,[]);
    assert.match(result(p,line(),with_origin(fr?'Japon':'Japan')).errors.join(),/원산지 줄.*쌀.*태국/);
    assert.match(result(p,line(),fr?'Fabriqué en France':'Made in France').errors.join(),/제조국/);
    assert.deepEqual(result(p,line(),fr?'Japon':'Japan').errors,[]);
    assert.deepEqual(result(p,line(),fr?'Corée. Le riz ne provient pas de Corée':'Packed in Singapore. Product of Korea').errors,[]);
    assert.match(result(p,line().replace(water,water+' (France)')).errors.join(),/등록되지 않은 원산지/);
    assert.match(result(p,line(),country_name+'. France').errors.join(),/완제품 원산지/);
  });

  test(country+' 유기 인증 수식어가 붙은 원료와 산도조절제의 대체를 검사한다',()=>{
    assert.equal(ingredient_substitution('구연산',fr?'Acidifiant : acide citrique':'Acidifier: citric acid',country),null);
    assert.equal(ingredient_substitution('구연산','E 330',country),null);
    assert.ok(ingredient_substitution('구연산',fr?'Acide lactique':'Lactic acid',country));
    assert.equal(ingredient_substitution('다시마분말',fr?'Poudre de kombu biologique':'Organic kelp powder',country),null);
    assert.ok(ingredient_substitution('다시마분말',fr?'Miel biologique':'Organic honey',country));
    assert.ok(ingredient_substitution('다시마분말',fr?'Poudre de cacao':'Cocoa powder',country));
  });

  test(country+' 저장한 근거 확인으로 바뀐 함량과 원산지 오류를 해제할 수 없다',()=>{
    const x={country,pack:'unit',product:input(),rows:[{key:'ingredients',text:line()},{key:'origin',text:country_name}],
      input:{country_answers:{}},nutrients:{basis:'100g',unrounded:{},reasons:[],differences:[]}};
    const check=()=>country_review(x);
    for(const c of check().checks)x.input.country_answers=confirm_country_check(check(),c.id,true);
    assert.deepEqual(check().problems,[]);
    x.rows[0].text=line(cake,'130%');
    x.rows[1].text=country_name+'. '+rice+' : France';
    assert.deepEqual(check().checked,[]);
    for(const c of check().checks)x.input.country_answers=confirm_country_check(check(),c.id,true);
    const reopened=country_review(JSON.parse(JSON.stringify(x)));
    assert.match(reopened.errors.join(),/함량/);
    assert.match(reopened.errors.join(),/원산지 줄/);
  });
  test(country+' 기존 포장과 수기 잔존 문구도 함량·제조국·원료 원산지를 비교한다',()=>{
    const p=input();
    const inspect=(registered,manual='',hidden=false)=>{
      p.source.claims=registered;
      const input={country_answers:{packaging_claims:manual,packaging_review:{registered_removed:hidden,reference:'가상 시안'} }};
      const x={country,pack:'unit',product:p,rows:[{key:'ingredients',text:line()}],input,
        nutrients:{basis:'100g',unrounded:{},reasons:[],differences:[]}};
      for(const c of country_review(x).checks)input.country_answers=confirm_country_check(country_review(x),c.id,true);
      return country_review(JSON.parse(JSON.stringify(x))).errors.join();
    };
    for(const [tag,issue] of [['Rice 95%',/함량/],['쌀 95%',/함량/],['150 % de riz',/함량/],['Rice: Japan',/원산지/],['Riz : Japon',/원산지/],
      ['Made in France',/제조국/],['Fabriqué en France',/제조국/]]){
      assert.match(inspect(tag),issue,tag);
      assert.match(inspect('',tag),issue,tag);
      assert.equal(inspect(tag,'',true),'');
      assert.match(inspect(tag,tag,true),issue);
    }
    assert.equal(inspect(rice+' 72%',rice+': '+thai),'');
  });
}
