import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { generate_draft } from '../services/label_generator.ts';
import { fill_from_product } from '../services/source_fill.ts';
import { food_law } from '../services/food_law.ts';

const rows = o => Object.entries(o).map(([key, text]) => ({key,text}));
const product = {manufacturing_country:'대한민국'};
const evaluate = (country, values, pack='unit') => food_law(country, product, rows(values), pack);
const ids = result => result.checks.map(c=>c.id);

test('SG 원산지는 제목과 값을 합쳐서 검사하며 제조국의 자동입력은 법적 원산지의 증빙이 아니다',()=>{
  const p = map_product(validate_product(JSON.parse(readFileSync(new URL('demo_product_response.json', import.meta.url),'utf8'))));
  const draft = fill_from_product(p,generate_draft(p,'sg','unit'));
  const o = draft.rows.find(r=>r.key==='origin');
  assert.equal(o.title,'Country of origin');
  const result = food_law('sg',p,[o],'unit');
  assert.ok(o.text);
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(ids(result),['sg_origin_evidence']);
  assert.match(result.checks[0].label,/최종 취급/);
  assert.ok(food_law('sg',p,[{...o,title:'Country'}],'unit').errors.length);
  assert.deepEqual(food_law('sg',p,[{...o,title:'Country',text:'Product of Thailand'}],'unit').errors,[]);
  assert.deepEqual(food_law('sg',p,[{...o,title:'Manufactured in'}],'unit').errors,[]);
});
test('SG 미상·포장지·지역만 적은 값은 제조국 확인으로 우회할 수 없다',()=>{
  for(const origin of ['','TBD','N/A','Imported','Packed in Korea','Asia','EU','Country of origin: Unknown']){
    assert.match(evaluate('sg',{origin}).errors.join(),/원산지/,origin);
  }
  for(const origin of ['Singapore','Made in South Korea','Product of Thailand. Packed in Singapore','New Zealand']){
    assert.deepEqual(evaluate('sg',{origin}).errors,[],origin);
  }
});
test('완제품 제조국과 다른 원산지는 담당자가 근거로 판정하며, 완제품과 주원료의 나라를 섞지 않는다',()=>{
  const sg=evaluate('sg',{origin:'Japan'});
  assert.deepEqual(sg.errors,[]);
  assert.match(sg.checks[0].label,/제조국.*다/);
  const fr=evaluate('fr',{origin:'Corée du Sud. Riz : Japon'});
  assert.deepEqual(ids(fr),[]);
  assert.deepEqual(ids(evaluate('fr',{origin:'Thaïlande'})),['fr_origin_evidence']);
  assert.deepEqual(ids(evaluate('fr',{origin:'Corée du Sud. Le riz ne provient pas de Corée du Sud'})),[]);
});
test('SG 우편함이나 우편번호만 입력한 주소는 보류하고 실제 주소 병기는 허용한다',()=>{
  for(const s of ['P.O. Box 012','PO Box 322, Singapore 123456','Post Office Box 15','Singapore 123456','123456','P O Box 9\nSingapore']){
    assert.match(evaluate('sg',{importer:'Demo Pte Ltd\n'+s}).errors.join(),/주소/,s);
  }
  for(const s of ['8 Example Road, Singapore 123456','PO Box 5, 20 Market Street, Singapore 123456','20 Market Street\nPO Box 5']){
    assert.deepEqual(evaluate('sg',{importer:'Demo Company\n'+s}).errors,[],s);
  }
  const same='Sample Ltd\nP.O. Box 19';
  assert.equal(evaluate('sg',{importer:same,operator:same}).errors.length,1);
  assert.match(evaluate('sg',{importer:'P.O. Box 111'}).errors.join(),/주소/);
});
test('사업자 주소가 현지와 명백하게 어긋나면 확인하며, 제조원 주소는 수입자 소재지로 보지 않는다',()=>{
  assert.match(evaluate('fr',{operator:'Test\n10 Demo Road, Japan'}).errors.join(),/EU/);
  assert.match(evaluate('sg',{importer:'Test\n10 Demo Road, France'}).errors.join(),/싱가포르/);
  assert.deepEqual(evaluate('fr',{operator:'Import\n10 Demo Street, Allemagne',manufacturer:'Demo\n10 Demo Street, Japan'}).errors,[]);
  assert.deepEqual(evaluate('sg',{importer:'Korea Ltd\n5 Test Road, Singapore',manufacturer:'Demo\n10 Demo Street, Japan'}).errors,[]);
});
test('SG 이메일·인터넷 주소·전화번호만 쓴 경우도 주소 대용으로 판정하지 않는다',()=>{
  for(const address of ['test@example.org','https://example.org/contact','www.example.org','+65 6000 1000','Tel: 6000 1000','Singapore 123456']){
    assert.match(evaluate('sg',{operator:'Demo\n'+address}).errors.join(),/주소/,address);
  }
  assert.deepEqual(evaluate('sg',{operator:'Demo\n8 Demo Road Singapore 123456\ntest@example.org'}).errors,[]);
});
test('SG 포장 장소가 앞에 와도 별도 원산지 명시를 읽고 FR 무표시는 표시 의무를 일괄 단정하지 않는다',()=>{
  const r=evaluate('sg',{origin:'Packed in Singapore. Product of Korea.'});
  assert.deepEqual(r.errors,[]);
  assert.deepEqual(ids(r),['sg_origin_evidence']);
  assert.deepEqual(evaluate('fr',{origin:''}).errors,[]);
});
test('제품명이 빈 약식 표기나 코드면 보류하며 고유 이름만 있는 경우 식품명 자료를 확인한다',()=>{
  for(const country of ['fr','sg']){
    for(const product_name of ['TBD','12345','---','N/A']) assert.match(evaluate(country,{product_name}).errors.join(),/식품명/);
    assert.ok(ids(evaluate(country,{product_name:'Tteokbokki'})).includes(country+'_name_description'));
    assert.deepEqual(ids(evaluate(country,{product_name:country==='fr'?'Tteokbokki – Gâteaux de riz 70 %':'Tteokbokki – Rice cakes'})),[]);
  }
});
test('FR 이름에 명시된 원료의 함량이 식품명·원재료 모두에 없을 때만 추가 근거 확인',()=>{
  const name='Gâteaux de riz au fromage';
  const r=evaluate('fr',{product_name:name, ingredients:'riz 70 %, fromage, sel 3 %'});
  assert.deepEqual(ids(r),['fr_named_ingredient_quantity']);
  assert.match(r.checks[0].label,/fromage/);
  assert.doesNotMatch(r.checks[0].label,/riz/);
  assert.deepEqual(ids(evaluate('fr',{product_name:name+' 10 %',ingredients:'riz 70 %, fromage'})),[]);
  assert.deepEqual(ids(evaluate('fr',{product_name:name,ingredients:'riz (70 %), fromage 10,5 %'})),[]);
  assert.deepEqual(ids(evaluate('fr',{product_name:'Galette de maïs',ingredients:'65 % de maïs'})),[]);
  assert.match(evaluate('fr',{product_name:'Galette de maïs',ingredients:'farine de maïs'}).checks[0].label,/maïs/);
  assert.match(evaluate('fr',{product_name:'Galette au fromage',ingredients:'20 % de lait, fromage'}).checks[0].label,/fromage/);
  assert.deepEqual(ids(evaluate('fr',{product_name:name},'outer')),[]);
  assert.deepEqual(ids(evaluate('sg',{product_name:name})),[]);
});
test('FR 고형물 중량의 조건 확인과 포장 면적 추정 차단',()=>{
  const r=evaluate('fr',{product_name:'Pêches au sirop',net_weight:'500 g'});
  assert.ok(ids(r).includes('fr_drained_weight'));
  assert.ok(!ids(evaluate('fr',{product_name:'Pêches au sirop',net_weight:'500 g',precaution:'Poids net égoutté 300 g'})).includes('fr_drained_weight'));
  for(const country of ['fr','sg']){
    const fixture=rows({product_name:'Tteokbokki',origin:'Japan',importer:'Food\nP.O. Box 1'});
    const with_area=food_law(country,{...product,packs:{unit:{label_area_mm:{w:10,h:20}}}},fixture,'unit');
    assert.deepEqual(with_area,food_law(country,product,fixture,'unit'));
    assert.equal(new Set(ids(with_area)).size,with_area.checks.length);
    for(const c of with_area.checks){assert.match(c.id,/^[a-z][a-z_]+$/);assert.match(c.url,/^https:\/\//);assert.ok(c.basis&&c.title&&c.row&&c.label);}
  }
});
