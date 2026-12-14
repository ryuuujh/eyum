import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks, output_check_problems, pick_output_check, shared_checks } from '../services/output_checks.ts';
import { check_exact_fit } from '../services/label_exact_pdf.ts';
import { print_content_key } from '../services/actual_print_gate.ts';

test('SG 기한 높이는 포장별로 대상 여부를 택하고, 양쪽 선택이나 미선택은 보류', () => {
  const checks = output_checks('sg','unit',{sg_nutrition_held:false}).filter(c => c.group==='sg_date_size');
  assert.deepEqual(checks.map(c=>c.id), ['sg_date_mark','sg_date_standard']);
  const selected = pick_output_check(checks,{sg_date_standard:true},'sg_date_mark',true);
  assert.equal(selected.sg_date_standard,false);
  assert.deepEqual(shared_checks(selected),{});
  assert.equal(output_check_problems(checks,selected).length,0);
  for (const state of [{},{sg_date_mark:true,sg_date_standard:true}]) assert.equal(output_check_problems(checks,state).length,1);
});

test('본문 x 높이가 정상이어도 대상 숫자·날짜를 못 재거나 작으면 차단', () => {
  const m={area:{width_mm:90,height_mm:90},fonts_ready:true,box_px:{w:340,h:340},
   content_px:{scroll_w:337,scroll_h:332,right:320,bottom:315},text:[{font_px:9.33,x_height_mm:1.309}],watermark_fits:true};
  for (const key of ['net_weight','expiry_date']) {
    const special={key,required_mm:3,measured_mm:1.75};
    for (const measured_mm of [1.75,2.99,NaN,0,null,Infinity]) {
      const fit=check_exact_fit({...m,special:{...special,measured_mm}});
      assert.equal(fit.ok,false);assert.match(fit.reasons.join(),/3\s*mm/);
    }
    assert.equal(check_exact_fit({...m,special:{...special,measured_mm:3}}).ok,true);
    assert.equal(check_exact_fit({...m,content_px:{...m.content_px,bottom:351},special:{...special,measured_mm:3}}).ok,false);
  }
});

test('글자 높이 선택 변경 후 이전 출력 확인 재사용 금지',()=>{
  const k={country:'sg',pack:'unit',part:'info',rows:[{key:'expiry_date',text:'BEST BEFORE 15/12/2026'}]};
  assert.notEqual(print_content_key({...k,mark_mm:3}),print_content_key({...k,mark_mm:0}));
});

test('프랑스 순내용량 g·kg·mL·L 경계와 적용할 부분',async()=>{
  const {print_mark}=await import('../services/print_mark.ts');
  const fr=(text,pack='unit',part='all')=>print_mark('fr',pack,part,[{key:'net_weight',text}]);
  for (const [text,mm] of [['4 g',0],['5 g',2],['50 mL',2],['50,01 g',3],['0,2 kg',3],['0.201 L',4],['1 kg',4],['1001 mL',6],['2 L',6]]) {
    assert.equal(fr(text)?.mm??0,mm,text);
  }
  for(const text of ['','0 g','-20 g','50','10 mg','10 x 5 g']) assert.ok(fr(text).error);
  assert.equal(fr('200 g','unit','nutrition'),null);
  assert.equal(fr('1 kg','outer'),null);
  assert.equal(fr('200 g','unit','info').mm,3);
  const sg=(checks,part='all')=>print_mark('sg','unit',part,[{key:'expiry_date',text:'USE BY 15/12/2026'}],checks);
  assert.equal(sg({sg_date_mark:true}).mm,3);
  assert.equal(sg({sg_date_standard:true}),null);
  assert.equal(sg({sg_date_mark:true},'nutrition'),null);
  assert.ok(sg({}).error);
});
