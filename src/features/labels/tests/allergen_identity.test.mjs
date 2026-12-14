import test from 'node:test';
import assert from 'node:assert/strict';
import { allergen_summary, allergen_meaning_ko, deterministic_allergen_row, apply_ai_result, validate_ai_response } from '../services/ai_translation.ts';
import * as gate from '../services/final_save_gate.ts';

const product = (direct, cross = null) => ({ components: [{
  name: '테스트 소스', ingredients_confirmed: true,
  ingredients: direct.map(name => ({ name, allergens: [name], allergen_status: 'confirmed', children: [] })),
  cross_contact: { raw: cross, usable: true, status: cross ? 'confirmed' : 'not_applicable' },
}] });
const label = group => group;
const row = (p, country) => deterministic_allergen_row(p, country, { key: 'allergens', text: '' });

for (const [a, b, sg_a, sg_b, fr_a, fr_b] of [
  ['새우', '게', 'shrimp', 'crab', 'crevette', 'crabe'],
  ['아몬드', '호두', 'almond', 'walnut', 'amande', 'noix'],
  ['밀', '보리', 'wheat', 'barley', 'blé', 'orge'],
  ['고등어', '오징어', 'mackerel', 'squid', 'maquereau', 'calmar'],
  ['호두', '캐슈넛', 'walnut', 'cashew', 'noix', 'noix de cajou'],
  ['계란', '메추리알', 'egg', 'quail egg', 'œufs', 'œufs de caille'],
  ['밀', '카무트', 'wheat', 'khorasan wheat', 'blé', 'blé de Khorasan'],
  ['밀', '스펠트밀', 'wheat', 'wheat (spelt)', 'blé', 'blé (épeautre)'],
  ['이산화황', '아황산류', 'sulphur dioxide', 'sulphite', 'anhydride sulfureux', 'sulfites'],
]) {
  test('직접 함유·혼입 가능 성분 구분 - ' + a + ' / ' + b, () => {
    const p = product([a], [a,b,'우유'].join(', '));
    const fr = allergen_summary(p, 'fr', null), sg = allergen_summary(p, 'sg', null);
    const fr_row = row(p, 'fr'), sg_row = row(p, 'sg');
    assert.equal(fr_row.text, 'Peut contenir : ' + fr_b + ', lait.');
    assert.equal(sg_row.text, 'Contains: ' + sg_a + '.\nMay contain: ' + sg_b + ', milk.');
    assert.equal(allergen_meaning_ko('fr', fr), '혼입 가능: ' + b + ', 우유');
    assert.equal(allergen_meaning_ko('sg', sg), '함유: ' + a + ' / 혼입 가능: ' + b + ', 우유');
    assert.deepEqual(gate.allergen_line_conflicts(fr.direct, fr_row.text, label, 'fr'), []);
    assert.equal(gate.allergen_line_conflicts(fr.direct, 'Peut contenir : ' + fr_a + '.', label, 'fr').length, 1);
    assert.deepEqual(gate.allergen_omission_lines(sg.direct, sg_row.text, label, 'sg'), []);
    assert.deepEqual(gate.cross_contact_omission_lines(sg, sg_row.text, 'sg'), []);
    assert.deepEqual(gate.cross_contact_omission_lines(fr, fr_row.text, 'fr'), []);
  });
  test('등록한 ' + a + ' + ' + b + ' 중 하나만 적은 원재료·함유 문구 차단', () => {
    const p = product([a,b]);
    const sg = allergen_summary(p, 'sg', null), fr = allergen_summary(p, 'fr', null);
    const sg_text = 'Contains: ' + sg_a + '.';
    assert.equal(gate.allergen_omission_lines(sg.direct, sg_text, label, 'sg').length, 1);
    assert.equal(gate.allergen_omission_details(sg.direct, sg_text + ' May contain: ' + sg_b + '.', label, 'sg')[0].reason, 'not_direct');
    assert.deepEqual(gate.allergen_omission_lines(sg.direct, row(p, 'sg').text, label, 'sg'), []);
    assert.equal(gate.sg_ingredient_allergen_lines(sg.direct, {text:'Rice, ' + sg_a, status:'edited'}, label).length, 1);
    assert.equal(gate.sg_ingredient_allergen_lines(sg.direct, {text:sg_b}, label).length, 1);
    assert.deepEqual(gate.sg_ingredient_allergen_lines(sg.direct, {text:sg_a + ', ' + sg_b}, label), []);
    const text = fr_a + ', ' + fr_b, emphasis = [{ start: 0, end: fr_a.length }];
    assert.equal(gate.fr_ingredient_emphasis_lines(fr.direct, {text, emphasis}, label).length, 1);
    emphasis.push({ start: fr_a.length+2, end: text.length });
    assert.deepEqual(gate.fr_ingredient_emphasis_lines(fr.direct, {text, emphasis}, label), []);
  });
}

test('이전 저장본의 혼입 가능 누락, 직접 함유로의 변경 및 부정문을 검출한다', () => {
  const p = product(['아몬드'], '호두');
  const fr = allergen_summary(p, 'fr', null), sg = allergen_summary(p, 'sg', null);
  assert.equal(gate.cross_contact_omission_lines(fr, '', 'fr').length, 1);
  for (const text of ['Contains: almond.', 'Contains: almond, walnut.', 'Contains: almond. No walnut.']) {
    const issues = gate.cross_contact_omission_lines(sg, text, 'sg');
    assert.match(issues.join(), /walnut/);
  }
  assert.deepEqual(gate.cross_contact_omission_lines(sg, 'Contains: almond. May contain walnuts.', 'sg'), []);
});

test('동일 물질의 한글·영문 별칭은 한 번만 표시한다', () => {
  const p = product(['대두', '꽃게'], 'soy, 게, 새우, shrimp');
  assert.equal(row(p,'sg').text, 'Contains: soybean, crab.\nMay contain: shrimp.');
  assert.equal(allergen_meaning_ko('sg',allergen_summary(p,'sg',null)), '함유: 대두, 꽃게 / 혼입 가능: 새우');
});

test('같은 분류의 다른 식품과 총칭으로 개별 성분 누락을 덮을 수 없다', () => {
  const sg = allergen_summary(product(['호두']), 'sg', null);
  for (const target of ['almond','tree nuts']) {
    assert.equal(gate.sg_ingredient_allergen_lines(sg.direct,{text:target},label).length,1);
    assert.equal(gate.allergen_omission_lines(sg.direct,'Contains: '+target+'.',label,'sg').length,1);
  }
  assert.equal(gate.allergen_omission_lines(sg.direct,'Contains: walnut. No tree nuts.',label,'sg').length,1);
  assert.equal(gate.allergen_omission_lines(sg.direct,'',label,'sg').length,1);
});

test('AI가 같은 분류로 응답해도 등록한 원재료 이름과 혼입 가능 이름이 각각 한 번씩 남는다', () => {
  const p = product(['밀'], '보리');
  const ai = { country:'fr', components:[{
    ref:'idx:0', complete:true, name_text:'Sauce', ingredients:[
      {path:'1', name_text:'farine de blé', groups:['gluten'], uncertain:false}
    ]
  }] };
  const draft = { country:'fr', rows:[{key:'ingredients',text:''},{key:'allergens',text:''}] };
  const [ingredients, warning] = apply_ai_result(p,draft,ai).rows;
  assert.equal(ingredients.text,'Sauce: farine de blé');
  assert.equal(warning.text,'Peut contenir : orge.');
  assert.equal(warning.ai.back_ko,'혼입 가능: 보리');
});

test('영문으로 등록한 개별 성분에도 한국어 뜻을 붙인다', () => {
  const sg = allergen_summary(product(['shrimp','새우'], 'crab, milk'), 'sg', null);
  assert.equal(allergen_meaning_ko('sg',sg),'함유: 새우 / 혼입 가능: 게, 우유');
});

test('같은 분류의 다른 성분만 부정하는 문구와 전체 분류를 부정하는 문구를 구별한다', () => {
  const p = product(['새우'], '우유');
  const sg = allergen_summary(p, 'sg', null), fr = allergen_summary(p, 'fr', null);
  const english = text => gate.allergen_omission_lines(sg.direct, 'Contains: shrimp. May contain: milk. ' + text, label, 'sg');
  const french = text => gate.allergen_line_conflicts(fr.direct, 'Peut contenir : lait. ' + text, label, 'fr');
  assert.deepEqual(english('No crab.'), []);
  assert.deepEqual(french('Sans crabe.'), []);
  for (const text of ['No shrimp.', 'No crustaceans.', 'No crab or crustaceans.']) assert.equal(english(text).length, 1);
  for (const text of ['Sans crevettes.', 'Sans crustacés.']) assert.equal(french(text).length, 1);
});

test('혼입 경고가 남아 있어도 해당 원료가 직접 함유·미함유로 함께 표시되면 차단한다', () => {
  const p = product(['새우'], '게');
  const sg = allergen_summary(p, 'sg', null), fr = allergen_summary(p, 'fr', null);
  for (const text of ['Contains: shrimp, crab.', 'Contains: shrimp. No crab.', 'No crustaceans.']) {
    assert.equal(gate.cross_contact_omission_lines(sg, text + ' May contain: crab.', 'sg').length, 1);
  }
  assert.equal(gate.cross_contact_omission_lines(fr, 'Peut contenir : crabe. Sans crabe.', 'fr').length, 1);
  assert.deepEqual(gate.cross_contact_omission_lines(fr, 'Peut contenir : crabe. Sans homard.', 'fr'), []);
});

test('AI가 단일 원료를 같은 분류의 다른 원료로 바꾼 경우 등록명을 덧붙여 통과시키지 않는다', () => {
  for (const [country, raw, group, wrong, correct] of [
    ['sg', '새우', 'crustacean', 'crab', 'shrimp'],
    ['fr', '새우', 'crustacean', 'crabe', 'crevette'],
    ['fr', '호두', 'tree_nut', 'noix de cajou', 'noix'],
    ['sg', '고등어', 'fish', 'squid', 'mackerel'],
  ]) {
    const p = product([raw]);
    const draft = {country, rows:[{key:'ingredients', text:raw}]};
    const translated = name_text => apply_ai_result(p, draft, {country, components:[{
      ref:'idx:0', complete:true, name_text:'Sauce', ingredients:[
        {path:'1', source:raw, name_text, groups:[group], uncertain:false}
      ]
    }]}).rows[0];
    assert.equal(translated(wrong).status, 'pending');
    assert.equal(translated(wrong).text, raw);
    assert.equal(translated(correct).status, 'candidate');
  }
});

test('모의 응답 검증에서 단일 원료 오치환을 표시하고 같은 원료의 다른 이름은 유지한다', () => {
  const req = {country:'sg', target_lang:'en', texts:[], components:[
    {ref:'idx:0', name:'소스', ingredients:[{path:'1', name:'새우', origin:null}], cross_contact:null},
  ]};
  const check = name_text => validate_ai_response(req, {texts:[], components:[
    {ref:'idx:0', name_text:'Sauce', name_back_ko:'소스', cross_contact:null,
      ingredients:[{path:'1', name_text, origin_text:null, back_ko:'새우', allergens:[{group:'crustacean', basis:'test'}], uncertain:false}]},
  ]}, 'mock').components[0].ingredients[0];
  assert.equal(check('crab').conflict, true);
  assert.equal(check('shrimp').conflict, false);
  assert.equal(check('prawn').conflict, false);
});
