import test from 'node:test';
import assert from 'node:assert/strict';
import {layout_targets,required_height,mm_to_px,exact_box_rules,exact_print_css} from '../services/label_exact_pdf.ts';
import {make_saved_draft} from '../services/draft_storage.ts';
import {restored_area} from '../services/workspace_state.ts';
import {export_identity} from '../services/label_export.ts';
import {with_failure,failure_view} from '../services/exact_pdf_errors.ts';

const area={w:'97',h:'75'};
test('배치를 바꾸면 이전 면적 오류만 구분하고 글꼴 오류는 유지한다',()=>{
  for(const part of ['all','info','nutrition']){
    const store=with_failure({},'a',part,area,['부착 면적 초과','글꼴 오류']);
    const view=failure_view(store,'a',part,{...area,compact:true});
    assert.deepEqual(view.errors,['글꼴 오류']);
    assert.match(view.stale,/이전 배치/);
    assert.equal(failure_view(store,'a',part,area).errors.length,2);
  }
});
const mark={key:'net_weight',text:'175 g',mm:3};
test('분리 영역이 없을 때만 합본 크기로 예상하고 일부 입력이나 잘못된 값으로 실측 통과를 만들지 않는다',()=>{
  const {targets,missing}=layout_targets(area,true,mark);
  assert.deepEqual(missing,[]);
  assert.deepEqual(targets.map(x=>[x.part,x.estimate,x.area.compact]),[
    ['all',false,false],['all',false,true],['info',true,false],['nutrition',true,false]]);
  assert.equal(targets.at(-1).mark,null);
  assert.deepEqual(targets[2].mark,mark);
  const bad=layout_targets({...area,parts:{info:{w:'30',h:''},nutrition:{w:'x',h:'30'}}},true,null);
  assert.deepEqual(bad.missing,['info','nutrition']);
  assert.deepEqual(layout_targets({w:'',h:''},true,null).targets,[]);
  assert.deepEqual(layout_targets(area,false,null).targets.map(t=>t.part),['all','all']);
});
test('분리 면적은 각각 독립적이고 높이는 인쇄 여유를 더한 뒤 0.1 mm 단위로 올린다',()=>{
  const parts={info:{w:'95',h:'61'},nutrition:{w:'43',h:'45'}};
  const {targets}=layout_targets({...area,parts,compact:true},true,mark);
  const [info,nutrition]=targets.slice(-2);
  assert.deepEqual(info.area,{width_mm:95,height_mm:61,compact:true});
  assert.deepEqual(nutrition.area,{width_mm:43,height_mm:45,compact:true});
  assert.equal(info.estimate,false);
  assert.deepEqual(required_height(mm_to_px(60.7),info.area),{height:61,excess:0});
  assert.deepEqual(required_height(mm_to_px(60.71),info.area),{height:61.1,excess:.1});
  assert.deepEqual(required_height(0,info.area),{height:null,excess:0});
});
test('간격 선택을 저장·복원하며 기본판과 출력 식별번호를 구분한다',()=>{
  const draft={key:'a',rows:[]}, output={draft,schema_version:1,legal_approval:false,print_ready:false};
  const input={lot_enabled:false,manufactured_at:{value:''},expiry_at:{value:''}};
  const version=a=>export_identity(input,[],null,a).version;
  const save=a=>make_saved_draft(draft,output,new Date(),a).area_input;
  const restored=restored_area(null,save({...area,compact:true}));
  assert.equal(restored.compact,true);
  assert.notEqual(version(restored),version(area));
  assert.deepEqual(save({...area,compact:'false'}),area);
  assert.deepEqual(restored_area(null,save(area)),area);
});
test('간격 변경은 본문·제목 글자 크기와 인쇄 가능한 면적을 유지하고 인쇄와 계측에 동일하게 반영된다',()=>{
  const base={width_mm:95,height_mm:61},compact={...base,compact:true};
  const fonts=css=>css.match(/font-size:[^;}]+/g);
  for(const rules of [a=>exact_box_rules('#x',a,12),a=>exact_print_css(a,12)]){
    assert.deepEqual(fonts(rules(base)),fonts(rules(compact)));
    assert.match(rules(compact),/gap:\.25mm/);
    assert.doesNotMatch(rules(compact),/scale\(|overflow:hidden/);
    assert.doesNotMatch(rules(base),/gap:\.25mm/);
  }
});
