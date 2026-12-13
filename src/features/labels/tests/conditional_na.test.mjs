// 2026-12-10 최유진(4단계 후속): 조건부 항목(조리 방법, 외박스 보관 방법) "해당 없음" 확인.
// 근거 원문(2026-12-10 대조): EU 1169/2011 제9조 제1항 (g)·(j), 제25·27조 / 싱가포르 식품규정 5(4)(fa).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {output_checks,output_check_problems,omitted_conditional_keys} from '../services/output_checks.ts';
import {placeholder_rows} from '../services/actual_print_gate.ts';

const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const row=(key,text='',label_ko=key)=>({key,text,label_ko,status:'pending'});
const ids=list=>list.map(c=>c.id);

test('해당 없음 확인은 비어 있는 조건부 항목에만 보이고, 선택 항목이라 최종 저장을 막지 않는다', ()=>{
  assert.ok(!ids(output_checks('fr','unit',{sg_nutrition_held:false})).includes('na_instructions'));
  const fr_unit=output_checks('fr','unit',{sg_nutrition_held:false,empty_conditional:['instructions']});
  assert.ok(ids(fr_unit).includes('na_instructions'));
  assert.ok(!ids(fr_unit).includes('na_storage'), '개별포장 보관 방법은 조건부가 아니다');
  const sg_outer=output_checks('sg','outer',{sg_nutrition_held:false,empty_conditional:['instructions','storage']});
  assert.ok(ids(sg_outer).includes('na_instructions')&&ids(sg_outer).includes('na_storage'));
  for(const c of [...fr_unit,...sg_outer].filter(c=>c.id.startsWith('na_'))) assert.equal(c.required,false);
  assert.ok(!output_check_problems(fr_unit,{}).some(x=>x.includes('해당 없음')), '해당 없음은 사유가 되지 않는다');
  assert.match(fr_unit.find(c=>c.id==='na_instructions').basis,/제9조 제1항 \(j\)/);
  assert.match(sg_outer.find(c=>c.id==='na_storage').basis,/5\(4\)\(fa\)/);
});

test('체크한 빈 조건부 줄만 뺀다 · 문구가 있으면 체크와 관계없이 다시 나온다', ()=>{
  const rows=[row('instructions'),row('storage')];
  assert.deepEqual(omitted_conditional_keys('fr','unit',rows,{na_instructions:true}),['instructions']);
  assert.deepEqual(omitted_conditional_keys('fr','unit',rows,{}),[]);
  assert.deepEqual(omitted_conditional_keys('fr','unit',[row('instructions','Faire chauffer 5 min.')],{na_instructions:true}),[]);
  assert.deepEqual(omitted_conditional_keys('sg','unit',rows,{na_storage:true}),[], '개별포장 보관 방법은 뺄 수 없다');
  assert.deepEqual(omitted_conditional_keys('sg','outer',rows,{na_storage:true,na_instructions:true}),['instructions','storage']);
});

test('뺀 줄은 실제 부착용 빈 줄 판정에서 사라진다(체크 전에는 막음)', ()=>{
  const rows=[row('instructions','','조리 방법'),row('lot','QA001','로트')];
  assert.deepEqual(placeholder_rows(rows,null),['조리 방법']);
  const hidden=omitted_conditional_keys('fr','unit',rows,{na_instructions:true});
  assert.deepEqual(placeholder_rows(rows.filter(r=>!hidden.includes(r.key)),null),[]);
});

test('화면 연결: 숨김 줄(hidden_rows)·검토 결과·출력 전 확인에 같은 값을 쓴다', ()=>{
  const ws=src('components/label_workspace.tsx');
  assert.match(ws,/omitted_conditional_keys\(country_code,pack,draft_rows,context\?\.output_checks,storage_conditional\)/);   // 2026-12-13: 개별포장 보관 방법 조건부 여부를 같이 넘김
  assert.match(ws,/\.\.\.conditional_omitted\]\);/);   // 2026-12-12: 제조원은 hidden_rows 앞부분에 항상 포함
  assert.match(ws,/!conditional_omitted\.includes\(r\.key\)/);
  assert.match(ws,/empty_conditional,storage_conditional,frozen:/);
});
