// 2026-12-12 PR #59 리뷰 ①(유정현): 묶음(라디오) 확인이 둘 다 켜진 저장 데이터 → 정확히 하나만 통과, 다시 고를 때까지 최종 저장·출력 차단, 모순 상태에서는 라벨 문구를 정하지 않음.
//  - SG 영양정보 패널: "표시 의무 있음"과 "없음"이 함께 켜지면 [빼기]가 체크돼 있어도 패널 유지.
//  - 같은 구멍이 FR 기한 종류(DDM·DLC)에도 있어 함께 막음: 둘 다 켜지면 기한 줄 보류(고르기 전과 같음), LOT 생략 근거로 쓰지 않음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {output_checks,output_check_problems,fr_date_prefix,sg_nip_duty_none_only,sg_nip_omit,pick_output_check} from '../services/output_checks.ts';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type} from '../services/workspace_state.ts';
import {review_production} from '../services/label_output.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const base=(c,checks)=>{const p=product();return {...empty_production(p,c,'unit'),output_checks:checks,batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',manufactured_at:entry('2026-01-01'),expiry_at:entry('2026-12-31'),lot:entry('L1'),
 local_parties:[{...empty_local_party(c),role:'importer',name:entry('Importer'),address:entry('1 Road, City')}]};};
const both={sg_nip_duty_none:true,sg_nip_duty_yes:true,sg_nip_not_required:true};
const sg=(state)=>output_checks('sg','unit',{sg_nutrition_held:false,sg_nip_duty_none:sg_nip_duty_none_only(state)});
const nip_problems=(state)=>output_check_problems(sg(state),state).filter(p=>p.includes('영양정보 패널'));

test('SG: 표시 의무 있음·없음 동시 선택 + 빼기 → 필수 확인 통과 못 함(다시 선택) · 패널 유지 · 빼기 확인 안 보임',()=>{
  const p=nip_problems(both);
  assert.equal(p.length,1);
  assert.match(p[0],/^미리보기 \[확인\] 다시 선택 필요: 영양정보 패널 표시 의무 · 하나만 골라야 하는데 2개가 선택됨 · 근거: /);
  assert.equal(sg_nip_omit(both),false,'모순 상태에서는 패널을 빼지 않는다');
  assert.equal(sg_nip_duty_none_only(both),false);
  assert.ok(!sg(both).some(c=>c.id==='sg_nip_not_required'),'모순 상태에서는 빼기 확인을 보이지 않는다');
});

test('SG: 정확히 하나만 통과 · 없음만 + 빼기일 때만 패널 제외 · 있음 + 빼기(예전 값)는 패널 유지',()=>{
  assert.deepEqual(nip_problems({sg_nip_duty_none:true}),[]);
  assert.deepEqual(nip_problems({sg_nip_duty_yes:true}),[]);
  assert.match(nip_problems({})[0],/^미리보기 \[확인\] 필요: 영양정보 패널 표시 의무/);
  assert.equal(sg_nip_omit({sg_nip_duty_none:true,sg_nip_not_required:true}),true);
  assert.equal(sg_nip_omit({sg_nip_duty_none:true}),false,'의무 없음만 고르면 패널 유지');
  assert.equal(sg_nip_omit({sg_nip_duty_yes:true,sg_nip_not_required:true}),false);
  assert.equal(sg_nip_omit({sg_nip_not_required:true}),false,'의무 여부를 안 고른 예전 저장본');
  assert.deepEqual(nip_problems({sg_nip_duty_none:true,sg_nip_duty_yes:false,sg_nip_not_required:true}),[],'false로 꺼진 값은 선택 아님');
});

test('FR: 기한 종류 DDM·DLC 동시 선택 → 다시 선택(차단) · 기한 문구 보류 · LOT 생략 근거 아님',()=>{
  const fr=output_checks('fr','unit',{sg_nutrition_held:false});
  const p=output_check_problems(fr,{fr_date_ddm:true,fr_date_dlc:true}).filter(x=>x.includes('기한 종류'));
  assert.equal(p.length,1); assert.match(p[0],/다시 선택 필요: 프랑스 기한 종류\(DDM·DLC\) 선택 · 하나만 골라야 하는데 2개가 선택됨/);
  assert.deepEqual(output_check_problems(fr,{fr_date_dlc:true}).filter(x=>x.includes('기한 종류')),[]);
  assert.equal(fr_date_prefix({fr_date_ddm:true,fr_date_dlc:true}),null);
  const r=review_production(product(),'fr','unit',base('fr',{fr_date_ddm:true,fr_date_dlc:true}),'2026-12-09');
  assert.equal(r.values.expiry_date,'','모순 상태에서는 기한 줄을 만들지 않음');
  assert.ok(r.reasons.some(x=>x.includes('프랑스 기한 종류(DDM·DLC) 선택 필요')),r.reasons.join('|'));
  const one=review_production(product(),'fr','unit',base('fr',{fr_date_dlc:true}),'2026-12-09');
  assert.match(one.values.expiry_date,/^À consommer jusqu’au 31\/12\/2026/);
});

test('화면 연결: 패널 제외·빼기 확인 표시는 sg_nip_omit·sg_nip_duty_none_only를 쓴다(저장값을 직접 읽지 않음)',()=>{
  const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
  assert.match(ws,/const sg_nip_omitted=country_code==='sg'&&sg_nip_omit\(context\?\.output_checks\)/);
  assert.match(ws,/sg_nip_duty_none:sg_nip_duty_none_only\(context\?\.output_checks\)/);
  assert.ok(!/output_checks\?\.sg_nip_(duty_none|duty_yes|not_required)===true/.test(ws));
});

// 2026-12-12 PR #59 재검토 ①(유정현): 표시 의무 없음 → 빼기 → 있음 → 다시 없음으로 바꾸면 예전 빼기가 남아 패널이 저절로 사라짐 → 표시 의무가 바뀌면 빼기를 지운다.
const sg_checks=(state)=>output_checks('sg','unit',{sg_nutrition_held:false,sg_nip_duty_none:sg_nip_duty_none_only(state)});
const pick=(state,id,on=true)=>pick_output_check(sg_checks(state),state,id,on);

test('SG: 표시 의무 없음 → 빼기 → 있음 → 다시 없음 → 빼기 풀림 · 패널 유지(빼기 다시 체크해야 제외)',()=>{
  let s={};
  s=pick(s,'sg_nip_duty_none');
  s=pick(s,'sg_nip_not_required');
  assert.equal(sg_nip_omit(s),true,'없음 + 빼기 → 패널 제외');
  s=pick(s,'sg_nip_duty_yes');
  assert.equal(s.sg_nip_not_required,false,'의무 있음으로 바꾸면 빼기 지움');
  assert.equal(sg_nip_omit(s),false);
  s=pick(s,'sg_nip_duty_none');
  assert.equal(s.sg_nip_duty_none,true);
  assert.equal(s.sg_nip_duty_yes,false);
  assert.equal(s.sg_nip_not_required,false,'다시 의무 없음을 골라도 예전 빼기는 되살아나지 않음');
  assert.equal(sg_nip_omit(s),false,'빼기를 새로 체크하기 전에는 패널 유지');
  s=pick(s,'sg_nip_not_required');
  assert.equal(sg_nip_omit(s),true,'빼기를 다시 체크하면 제외');
});

test('SG: 같은 표시 의무를 다시 눌러도 빼기 유지 · 빼기 체크는 의무 선택을 바꾸지 않음 · FR 기한 종류 선택은 다른 확인을 건드리지 않음',()=>{
  const s={sg_nip_duty_none:true,sg_nip_not_required:true};
  assert.equal(pick(s,'sg_nip_duty_none').sg_nip_not_required,true,'선택이 그대로면 빼기 유지');
  assert.deepEqual(pick({sg_nip_duty_none:true},'sg_nip_not_required'),{sg_nip_duty_none:true,sg_nip_not_required:true});
  const fr=output_checks('fr','unit',{});
  const st={fr_date_ddm:true,sg_nip_not_required:true};
  const n=pick_output_check(fr,st,'fr_date_dlc',true);
  assert.equal(n.fr_date_dlc,true); assert.equal(n.fr_date_ddm,false);
  assert.equal(n.sg_nip_not_required,true,'딸린 확인이 없는 묶음은 다른 값 그대로');
});

test('화면 확인 체크는 pick_output_check 한 곳으로만 바뀜(표시 의무 변경 시 빼기 초기화가 빠지지 않음)',()=>{
  const src=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
  assert.match(src,/const state=pick_output_check\(out_checks,context.output_checks,id,on\)/);
  assert.match(src,/change_production\(bind_check\(context,state,id,source,draft.rows\)\)/);
  assert.equal((src.match(/output_checks:\s*\{/g)??[]).length,0,'확인 상태를 직접 덮어쓰는 곳 없음');
});
