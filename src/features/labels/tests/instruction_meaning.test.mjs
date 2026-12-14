import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ai_issues, saved_ai_issues, validate_ai_response } from '../services/ai_translation.ts';
import { edited_safety_errors } from '../services/edited_safety.ts';
import { make_saved_draft, restore_draft } from '../services/draft_storage.ts';
import { edit_draft } from '../services/label_generator.ts';

const source = {
  instructions: '1. 끓는 물 135 mL를 붓고 잘 섞으세요.\n2. 뚜껑을 덮고 3분간 가열하세요.\n3. 수프 분말을 넣고 저어 주세요.\n4. 뚜껑을 닫고 40초 더 가열하세요.',
  storage: '직사광선을 피해 서늘한 곳에 보관하세요.',
};
function sample(country) {
  const fr = country === 'fr';
  const text = {
    instructions: fr
      ? 'Versez 135 ml d’eau bouillante et mélangez. Couvrez et chauffez 3 minutes. Ajoutez la poudre et remuez. Remettez le couvercle et chauffez 40 secondes.'
      : 'Pour in 135 mL of boiling water and stir. Cover and heat for 3 minutes. Add the powder and mix well. Replace the lid and heat for 40 seconds.',
    storage: fr ? 'Conservez au frais, à l’abri du soleil.' : 'Keep in a cool place away from direct sunlight.',
  };
  const fields = Object.entries(source).map(([key,raw]) => ({
    key: key === 'storage' ? 'product.storage_text' : 'product.cooking_en', raw, usable: true, status: 'confirmed',
  }));
  const product = { source: { fields } };
  const rows = Object.keys(text).map(key => ({ key, label_ko:key, text:text[key], status:'candidate', ai:{source_text:source[key]} }));
  const draft = { key:'demo', pack:'unit', country, source_signature:JSON.stringify(product.source), rows };
  const ai = (id, value) => validate_ai_response(
    {country, target_lang:fr?'fr':'en', texts:[{id, source:source[id], source_lang:'ko'}], components:[]},
    {texts:[{id, text:value, uncertain:false, back_ko:source[id], note:''}], components:[]}, 'mock');
  return { text, product, draft, ai };
}

function after_edit(draft, key, text) {
  const current = {draft:edit_draft(draft,key,text), evidence_revision:'demo', schema_version:1, legal_approval:false, print_ready:false};
  const saved = JSON.parse(JSON.stringify(make_saved_draft(draft,current,new Date())));
  return restore_draft(saved,draft.key,draft.source_signature,'demo').saved.current.draft;
}

for (const country of ['fr','sg']) {
  const fr = country === 'fr';
  test(country+' 조리 지시와 보관 조건 변조를 AI 응답·저장본·직접 수정에서 각각 감지한다', () => {
    const {text:t, product, draft, ai} = sample(country);
    assert.deepEqual(edited_safety_errors(country,'unit',product,draft.rows),[]);
    assert.deepEqual(saved_ai_issues(draft),[]);
    for (const key of Object.keys(t)) assert.deepEqual(ai(key,t[key]).problems,[]);
    const step = fr ? 'Ajoutez la poudre et remuez.' : 'Add the powder and mix well.';
    for (const [key,wrong,issue] of [
      ['instructions',t.instructions.replace(fr?'bouillante':'boiling',fr?'froide':'cold'),/끓는 물/],
      ['instructions',t.instructions.replace(fr?'bouillante':'boiling water',fr?'bouillante et de lait':'boiling water and milk'),/우유/],
      ['instructions',t.instructions.replace(fr?'chauffez':'heat',fr?'attendez':'wait'),/대기/],
      ['instructions',t.instructions.replace(fr?'Couvrez et chauffez 3 minutes':'Cover and heat for 3 minutes',
        fr?'Chauffez 3 minutes puis couvrez':'Heat for 3 minutes and then cover'),/뚜껑/],
      ['instructions',t.instructions.replace(fr?'Ajoutez':'Add',fr?'Jetez':'Discard'),/분말/],
      ['instructions',t.instructions.replace(fr?'Couvrez':'Cover',fr?'Retirez le couvercle':'Remove the lid'),/뚜껑/],
      ['instructions',t.instructions.replace(fr?'Remettez le couvercle':'Replace the lid',fr?'Sans couvercle':'Without the lid'),/뚜껑/],
      ['instructions',t.instructions.replace(step,''),/분말 투입/],
      ['instructions',t.instructions.replace(step,fr?'Ajoutez la poudre.':'Add the powder.'),/섞는 단계/],
      ['instructions',t.instructions.replace(step,fr?'Mélangez.':'Stir.'),/분말 투입/],
      ['instructions',t.instructions.replace(step,fr?'Ne pas ajouter la poudre. Remuez.':'Do not add the powder. Mix well.'),/부정/],
      ['instructions',step+' '+t.instructions.replace(step,''),/분말 투입/],
      ['storage',t.storage.replace(fr?'à l’abri du soleil':'away from direct sunlight',fr?'au soleil':'in direct sunlight'),/직사광선/],
      ['storage',t.storage.replace(fr?'au frais':'cool',fr?'au chaud':'hot'),/서늘한 곳/],
    ]) {
      assert.notEqual(wrong,t[key]);
      const response = ai(key,wrong);
      assert.ok(response.texts[0].conflict);
      assert.match(response.problems.join(),issue);
      const loaded = {...draft,rows:draft.rows.map(r=>r.key===key?{...r,text:wrong}:r)};
      assert.match(saved_ai_issues(loaded).join(),issue);
      const changed = after_edit(draft,key,wrong);
      assert.match(edited_safety_errors(country,'unit',product,changed.rows).join(),issue);
      assert.match(ai_issues(response,changed,product).join(),issue);
      assert.deepEqual(ai_issues(response,after_edit(loaded,key,t[key]),product),[]);
      const other = {...response,problems:[...response.problems,'별도 문제']};
      assert.deepEqual(ai_issues(other,after_edit(loaded,key,t[key]),product),['별도 문제']);
    }
  });

  test(country+' 전자레인지 조리를 대기나 다른 기기로 바꾸지 않는다',()=>{
    const src='전자레인지로 2분간 가열하세요.';
    const field={key:'product.cooking_en',raw:src,usable:true,status:'confirmed'};
    const inspect=text=>edited_safety_errors(country,'unit',{fields:[field]},[{key:'instructions',text}]).join();
    assert.equal(inspect(fr?'Faites chauffer au four à micro-ondes pendant 2 minutes.':'Microwave for 2 minutes.'),'');
    for(const wrong of fr?['Attendez pendant 2 minutes.','Faites chauffer au four traditionnel pendant 2 minutes.']:
      ['Wait for 2 minutes.','Place in an oven for 2 minutes.'])assert.match(inspect(wrong),/기기/);
    field.raw='우유를 넣고 섞으세요.';
    assert.equal(inspect(fr?'Ajoutez le lait et mélangez.':'Add milk and stir.'),'');
  });

  test(country+' 영어 보관 원문의 상하 방향과 경계 포함 여부를 편집·재개 및 번역 시 확인',()=>{
    const src='Store at 4 °C or below.';
    const f={key:'product.storage_text',raw:src,usable:true,status:'confirmed'};
    const {draft}=sample(country);
    const test=text=>{
      const rows=after_edit(draft,'storage',text).rows;
      const edit=edited_safety_errors(country,'unit',{fields:[f]},rows);
      const resp=validate_ai_response({country,target_lang:fr?'fr':'en',texts:[{id:'storage',source:src,source_lang:'en'}],components:[]},
        {texts:[{id:'storage',text,uncertain:false,back_ko:'4도 이하',note:''}],components:[]},'mock');
      return [edit.join(),resp.problems.join()];
    };
    assert.deepEqual(test(fr?'Conserver à 4 °C ou moins.':'Store at or below 4 °C.'),['','']);
    for(const issue of test(fr?'Conserver à 4 °C ou plus.':'Store at 4 °C or above.'))assert.match(issue,/이상·이하/);
    for(const issue of test(fr?'Conserver en dessous de 4 °C.':'Store below 4 °C.'))assert.match(issue,/경계값/);
  });

  test(country+' 정상적인 어순·직사광선 회피 표현·단계 번호 차이와 실제 수치 변경을 구분한다', () => {
    const {text:t, product, draft, ai} = sample(country);
    const storage = fr ? 'Évitez la lumière directe du soleil. Conservez dans un endroit frais.' : 'Avoid direct sunlight. Keep cool.';
    assert.deepEqual(ai('storage',storage).problems,[]);
    assert.deepEqual(edited_safety_errors(country,'unit',product,after_edit(draft,'storage',storage).rows),[]);
    const alt = fr
      ? '1) Ajoutez 135 mL d’eau bouillante, puis remuez. 2) Couvrir et chauffer 3 min. 3) Incorporer l’assaisonnement. 4) Fermer le couvercle et chauffer 40 s.'
      : '1) Add 135 mL of boiling water and mix well. 2) Put the lid on and heat for 3 min. 3) Stir in the seasoning. 4) Close the lid and heat 40 s.';
    const changed = after_edit(draft,'instructions',alt);
    assert.deepEqual(edited_safety_errors(country,'unit',product,changed.rows),[]);
    assert.match(ai('instructions',t.instructions.replace('135','13.5')).problems.join(),/숫자/);
    assert.match(edited_safety_errors(country,'unit',product,after_edit(draft,'instructions',alt.replace('40 s','40 min')).rows).join(),/시간/);
  });

  test(country+' 뜨거운 용기 경고만으로 끓는 물 취급 주의를 대체할 수 없다', () => {
    const raw = '가열한 그릇은 뜨거우니 주의하세요. 끓는 물을 부을 때 조심하세요.';
    const product = {fields:[{key:'product.caution_en',raw,usable:true,status:'confirmed'}]};
    const check = text => edited_safety_errors(country,'unit',product,[{key:'precaution',text}]).join();
    const caution = fr ? 'Attention au bol chaud.' : 'Caution, the bowl is hot.';
    assert.match(check(caution),/끓는 물/);
    assert.equal(check(caution+(fr?' Attention en versant l’eau bouillante.':' Take care when pouring boiling water.')),'');
  });
}

test('영문 조리 지시를 불어로 옮길 때도 물의 상태와 보관 장소를 구분한다', () => {
  const product = {fields:[
    {key:'product.cooking_en',raw:'Mix with boiling water.',usable:true,status:'confirmed'},
    {key:'product.storage_text',raw:'Store in a cool place away from sunlight.',usable:true,status:'confirmed'},
  ]};
  const check = (instructions,storage) => edited_safety_errors('fr','unit',product,[{key:'instructions',text:instructions},{key:'storage',text:storage}]);
  assert.deepEqual(check("Mélanger avec de l'eau portée à ébullition.",'Garder au frais et à l’écart du soleil.'),[]);
  assert.match(check("Mélanger avec de l'eau froide.",'Garder au frais au soleil.').join(),/끓는 물.*직사광선/);
});
