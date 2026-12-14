import {test} from 'node:test';
import assert from 'node:assert/strict';
import {edited_safety_errors} from '../services/edited_safety.ts';
import {precaution_problems} from '../services/ai_checks.ts';
import {country_review,confirm_country_check} from '../services/country_review.ts';
import {edit_draft} from '../services/label_generator.ts';
import {edit_note_final} from '../services/precaution_note.ts';
import {make_saved_draft,restore_draft} from '../services/draft_storage.ts';
import {label_review_result} from '../services/review_display.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {actual_print_gate} from '../services/actual_print_gate.ts';

const field=(key,raw)=>({key:'product.'+key,raw,usable:true,status:'confirmed'});
const cook='물 95mL를 붓고 850W에서 2분 가열하세요. 저은 후 850W로 45초 더 가열하세요.';
const caution='탈산소제는 먹지 마시고 반드시 제거 후 조리하세요. 용기가 뜨거우니 화상에 주의하세요.';
function demo(country){
  const fields=[field('cooking_en',cook),field('caution_en',caution),field('storage_text','영하 21℃ 이하 보관')];
  const product={source:{fields,item_id:'example'},fields,components:[]};
  const fr=country==='fr';
  const values={
    instructions:fr?'Versez 95 ml d’eau. Chauffez pendant 2 minutes à 850 W. Mélangez puis chauffez 45 secondes à 850 W.':
      'Add 95 ml of water. Heat at 850 W for 2 minutes. Stir and heat at 850 W for 45 seconds.',
    precaution:fr?'N’ingérez en aucun cas l’absorbeur d’oxygène et retirez-le avant la cuisson. Attention au récipient chaud.':
      'Never eat the oxygen absorber. Remove it before cooking. Caution, the container is hot.',
    storage:fr?'À conserver à -21 °C ou moins.':'Store at -21°C or below.',
  };
  const rows=Object.entries(values).map(([key,text])=>({key,text,status:'candidate',ai:{source_text:'example'}}));
  const draft={key:'example',source_signature:JSON.stringify(product.source),country,pack:'unit',rows,edited:false};
  return {product,draft,values};
}
const inspect=(country,product,rows,pack='unit')=>edited_safety_errors(country,pack,product,rows).join(' ');
function after_save(original,edit) {
  const current={draft:edit,evidence_revision:'test',schema_version:1,legal_approval:false,print_ready:false};
  const persisted=JSON.parse(JSON.stringify(make_saved_draft(original,current,new Date())));
  return restore_draft(persisted,original.key,original.source_signature,current.evidence_revision).saved.current.draft;
}

for(const country of ['sg','fr']){
  test(country+' 수정한 조리량·출력·가열 시간·온도와 안전 문구를 저장 후에도 차단',()=>{
    const {product,draft,values:v}=demo(country);
    assert.equal(inspect(country,product,draft.rows),'');
    for(const [key,text,pattern] of [
      ['instructions',v.instructions.replace('95','950'),/조리 방법.*물·액체량/],
      ['instructions',v.instructions.replace('850','85'),/조리 방법.*출력/],
      ['instructions',v.instructions.replace('45','4'),/조리 방법.*시간/],
      ['instructions',v.instructions.replace('minutes','seconds'),/조리 방법.*시간/],
      ['instructions',v.instructions.replace('45','2').replace('2 minutes','45 minutes'),/조리 방법.*시간/],
      ['storage',v.storage.replace('-21','+21'),/보관 방법.*온도/],
      ['precaution',v.precaution.split('. ').at(-1),/주의 문구.*탈산소제/],
      ['precaution','',/주의 문구.*탈산소제/],
    ]){
      const edit=key==='precaution'?edit_note_final(draft,text):edit_draft(draft,key,text);
      const restored=after_save(draft,edit);
      assert.equal(restored.rows.find(r=>r.key===key).ai,undefined);
      assert.match(inspect(country,product,restored.rows),pattern);
      const data={country,pack:'unit',product,rows:restored.rows,input:{},nutrients:{basis:'100g',unrounded:{},reasons:[],differences:[]}};
      for(const c of country_review(data).checks)data.input.country_answers=confirm_country_check(country_review(data),c.id,true);
      const r=country_review(data);
      const reason=r.errors.find(e=>pattern.test(e));
      assert.ok(reason,r.errors.join());
      // 다른 보류 사유를 제외해 이 오류만으로 차단하는지 확인한다.
      const result=label_review_result({missing_inputs:[],missing_fields:[],held_reasons:[],rows:[],pack:'unit',extra_input_errors:[reason]});
      const gate=final_save_blockers({missing_inputs:[],result});
      assert.ok(gate.some(x=>x.id==='input_errors'));
      const decision=actual_print_gate({country,signed_in:true,content_blockers:gate.map(b=>b.title),dimensions_confirmed:true,
        fit_ok:true,min_x_height_mm:2,largest_surface_cm2:null,part:'all',split:null,reviewer:'test',legal_check_confirmed:true});
      assert.equal(decision.allowed,false);
    }
  });
  test(country+' 생략한 줄, 원문 복원, 운송용 외박스',()=>{
    const {product,draft}=demo(country);
    assert.match(inspect(country,product,[]),/조리 방법.*주의 문구.*탈산소제/);
    const warnings=draft.rows.filter(r=>r.key==='precaution');
    assert.equal(inspect(country,product,warnings,'outer'),'');
    assert.match(inspect(country,product,[...warnings,{key:'instructions',text:'10 min'}],'outer'),/조리 방법/);
    assert.equal(inspect(country,product,draft.rows),'');
    assert.equal(inspect(country,{source:{}},[]),'');
  });
  test(country+' 탈산소제 섭취금지·제거·시점은 서로 대체할 수 없음',()=>{
    const fr=country==='fr';
    const source='산소흡수제는 먹지 말고 조리 전에 빼세요.';
    const no_eat=fr?'Ne pas manger l’absorbeur d’oxygène.':'Do not eat the oxygen absorber.';
    const remove=fr?'Retirez l’absorbeur d’oxygène avant la cuisson.':'Remove the oxygen absorber before cooking.';
    const check=text=>precaution_problems(source,text,g=>g,fr?'fr':'en').join();
    assert.match(check(no_eat),/제거 지시/);
    assert.match(check(remove),/섭취 금지/);
    assert.match(check(fr?'Attention à la chaleur.':'Use caution.'),/탈산소제 주의 문구 누락/);
    assert.match(check(no_eat+(fr?' Retirez-le après la cuisson.':' Remove it after cooking.')),/제거 시점/);
    assert.match(check(no_eat+(fr?' Ne le retirez pas avant la cuisson.':' Do not remove it before cooking.')),/제거 지시/);
    assert.match(check(fr?'Mangez l’absorbeur d’oxygène et ne le retirez pas.':'Eat the oxygen absorber and do not remove it.'),/섭취 금지/);
    assert.equal(check(remove+(fr?' Ne pas le manger.':' Do not eat it.')),'');
    assert.equal(check(no_eat+(fr?' Retirer avant cuisson.':' Remove before cooking.')),'');
  });
}
test('영어로 등록된 주의 문구와 조리법도 원문 수치로 검사하고 소수점 쉼표와 단위 띄어쓰기 허용',()=>{
  const fields=[field('cooking_en','Heat for 3.5 min at 920W.'),field('caution_en','Do not eat the oxygen absorber. Remove it before cooking.')];
  const rows=[{key:'instructions',text:'Chauffez à 920 W pendant 3,5 minutes.'},{key:'precaution',text:'Ne mangez pas l’absorbeur d’oxygène. Retirez-le avant la cuisson.'}];
  assert.equal(inspect('fr',{source:{fields}},rows),'');
  fields[0].value_ko='920W로 5분 가열하세요.';
  rows[0].text=rows[0].text.replace('3,5','5');
  assert.match(inspect('fr',{fields},rows),/시간/);
  rows[1].text='Ne pas manger.';
  assert.match(inspect('fr',{fields},rows),/탈산소제/);
  assert.equal(inspect('fr',{fields:fields.map(f=>({...f,usable:false}))},rows),'');
});
test('조리 순서를 바꾸거나 보관 범위의 첫 숫자를 지워도 감지한다',()=>{
  const fields=[field('cooking_en','15초간 가열 후 25초간 더 가열하세요.'),field('storage_text','2~7℃ 보관')];
  const rows=[{key:'instructions',text:'Heat for 15 s then 25 seconds.'},{key:'storage',text:'Store at 2 - 7°C.'}];
  assert.equal(inspect('sg',{fields},rows),'');
  rows[0].text='Heat for 25 s then 15 seconds.';
  rows[1].text='Store at 7°C.';
  assert.match(inspect('sg',{fields},rows),/조리 방법.*시간.*보관 방법.*숫자/);
});
