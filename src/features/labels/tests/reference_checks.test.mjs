// 2026-12-10 최유진: 국가별 레퍼런스(실제 프랑스 판매 라벨 3종, SFA 라벨 가이드 2025-11 개정판 등)와 원문 대조로 더한 출력 전 확인.
// 원문: EUR-Lex 1169/2011 제17·22·24조·부속서 III·VI·VIII·X, 지침 89/108/EEC 제8조, 규칙 1333/2008 부속서 V, 소비법 R412-4·R412-9, SSO 식품규정 5(4)·10A.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {output_checks,output_check_problems,pick_output_check,fr_date_prefix} from '../services/output_checks.ts';

const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const ids=list=>list.map(c=>c.id);

test('추가 항목: 두 나라 공통(제품명·첨가물 문구) + FR(기한 종류·QUID, 냉동이면 급속냉동)', ()=>{
  const fr=output_checks('fr','unit',{sg_nutrition_held:false});
  for(const id of ['food_name','fr_date_ddm','fr_date_dlc','fr_quid','additive_statements']) assert.ok(ids(fr).includes(id),id);
  for(const c of ['fr','sg']) assert.ok(!ids(output_checks(c,'unit',{sg_nutrition_held:false})).includes('sticker_no_cover'),'2026-12-11: 스티커 가림 확인 뺌');
  assert.ok(!ids(fr).includes('fr_quick_frozen'),'냉동 아니면 급속냉동 확인 없음');
  assert.ok(ids(output_checks('fr','outer',{sg_nutrition_held:false,frozen:true})).includes('fr_quick_frozen'));
  const sg=output_checks('sg','unit',{sg_nutrition_held:false,frozen:true});
  for(const id of ['food_name','additive_statements']) assert.ok(ids(sg).includes(id),id);
  assert.ok(!ids(sg).some(id=>id.startsWith('fr_')),'SG에는 FR 항목 없음');
  for(const c of [...fr,...sg].filter(c=>['food_name','fr_quid','additive_statements','fr_date_ddm'].includes(c.id))) assert.equal(c.required,true,c.id);
});

test('근거 표기: 원문 대조한 조항', ()=>{
  const by=(c,id,ctx={sg_nutrition_held:false,frozen:true})=>output_checks(c,'unit',ctx).find(x=>x.id===id).basis;
  assert.match(by('fr','food_name'),/제17조 제1·4항/);
  assert.match(by('fr','fr_date_ddm'),/제24조 제1항 · 부속서 X/);
  assert.match(by('fr','fr_quid'),/제22조 · 부속서 VIII/);
  assert.match(by('fr','fr_quick_frozen'),/89\/108\/EEC 제8조/);
  assert.match(by('fr','additive_statements'),/부속서 III · 규칙 1333\/2008 부속서 V/);
  assert.match(by('sg','food_name'),/5\(4\)\(a\)/);
});

test('FR 기한 종류는 하나만 고른다 · 고르기 전에는 사유 1건 · 고르면 문구가 정해진다', ()=>{
  const fr=output_checks('fr','unit',{sg_nutrition_held:false});
  const date_problems=s=>output_check_problems(fr,s).filter(x=>x.includes('기한 종류'));
  assert.equal(date_problems({}).length,1,'묶음은 사유 한 번만');
  assert.equal(date_problems({fr_date_ddm:true}).length,0);
  const s1=pick_output_check(fr,{},'fr_date_dlc',true);
  assert.deepEqual([s1.fr_date_dlc,s1.fr_date_ddm],[true,false]);
  const s2=pick_output_check(fr,s1,'fr_date_ddm',true);
  assert.deepEqual([s2.fr_date_dlc,s2.fr_date_ddm],[false,true],'다른 쪽을 고르면 앞의 선택은 꺼진다');
  assert.equal(fr_date_prefix({}),null);
  assert.equal(fr_date_prefix({fr_date_ddm:true}),'À consommer de préférence avant le ');
  assert.equal(fr_date_prefix({fr_date_dlc:true}),'À consommer jusqu’au ');
});

test('화면 연결: 묶음은 라디오, 냉동 여부는 제품 관리 보관 조건, FR 기한 문구는 담당자 선택', ()=>{
  // 2026-12-11: 왼쪽 "출력 전 확인" 상자를 없애 묶음 라디오는 미리보기 [확인] 팝업에만 있다.
  const sheet=src('components/label_sheet.tsx'),form=src('components/production_form.tsx');
  assert.ok(sheet.includes("type={c.group && c.group !== 'sg_nutrients' ? 'radio' : 'checkbox'}")&&!form.includes('pick_output_check'));
  const ws=src('components/label_workspace.tsx');
  assert.ok(ws.includes("frozen:selected?.fields.some(f=>f.key==='product.storage_condition'&&f.raw==='냉동')"));
  const out=src('services/label_output.ts');
  // 2026-12-12(PR #59 리뷰 ①): 둘 다 선택된 모순 상태는 보류(pr59_review_1212 시험).
  assert.ok(out.includes("const fr_prefix=fr_dlc&&fr_ddm?null:fr_dlc?'À consommer jusqu’au ':fr_ddm?'À consommer de préférence avant le ':null;"));
  assert.ok(!out.includes("country==='fr'?(snapshot.date_type==='use_by'"),'한국 기한 종류로 FR 문구를 정하지 않는다');
});

test('FR 기한 종류 미선택 사유는 출력 전 확인 사유와 겹쳐 한 번만 보인다', async ()=>{
  const {production_area,production_input_errors}=await import('../services/review_display.ts');
  const reason='프랑스 기한 종류(DDM·DLC) 선택 필요(미리보기 기한 줄 [확인])';
  assert.equal(production_area(reason),'other');
  assert.deepEqual(production_input_errors([],[reason]),[]);
});
