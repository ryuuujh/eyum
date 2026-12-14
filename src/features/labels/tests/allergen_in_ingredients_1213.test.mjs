// 2026-12-13(담당자 결정): FR은 직접 함유 알레르기를 원재료 줄 안에서 굵게·밑줄로만 밝히고 별도 알레르기 줄을 두지 않는다(혼입 가능 문구는 원재료 문단 끝).
//  같은 날 담당자 결정: SG는 예전처럼 별도 알레르기 줄("Contains:")을 둔다.
// 유기농 표기가 있으면 인증서 확인을 원재료 줄에 붙이고, SG 열량은 FR과 같은 방식(영양성분 × 계수)으로 Codex CXG 2-1985 3.3.1 계수를 쓴다.
// 원문: EU 1169/2011 제21조, SG 식품규정 5(4)(ea)·9B(5), EU 2018/848 제30조 제2항·제5항, Codex CXG 2-1985 3.3.1(2024 개정본).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {has_organic,output_checks,check_row_keys} from '../services/output_checks.ts';
import {allergen_line_conflicts} from '../services/final_save_gate.ts';
import {codex_energy,sg_energy_factors} from '../services/nutrition_label.ts';

const item=(name,extra={})=>({name,name_en:null,origin:null,is_organic:false,children:[],...extra});

test('유기농 표기 찾기: 한국어·영어·프랑스어 표기와 유기 표시, 하위 원재료까지 · inorganic·유기산은 제외',()=>{
 assert.equal(has_organic([{ingredients:[item('유기농 쌀가루')]}]),true);
 assert.equal(has_organic([{ingredients:[item('쌀가루',{name_en:'Organic rice flour'})]}]),true);
 assert.equal(has_organic([{ingredients:[item('설탕',{name_en:'Sucre biologique'})]}]),true);
 assert.equal(has_organic([{ingredients:[item('설탕',{is_organic:true})]}]),true);
 assert.equal(has_organic([{ingredients:[item('소스',{children:[item('간장',{name_en:'Organic soy sauce'})]})]}]),true,'하위 원재료');
 assert.equal(has_organic([{ingredients:[item('구연산',{name_en:'Organic acid'})]}]),false,'유기산은 유기농 표기가 아님');
 assert.equal(has_organic([{ingredients:[item('정제소금',{name_en:'Inorganic salt'})]}]),false);
 assert.equal(has_organic([{ingredients:[item('쌀가루',{name_en:'Rice flour'})]}]),false);
});

test('유기농 표기 확인: 유기 표기가 있을 때만 필수 확인으로 보이고 원재료 줄에 붙는다 · 나라별 근거',()=>{
 for(const c of ['fr','sg']){
  assert.ok(!output_checks(c,'unit',{sg_nutrition_held:false}).some(x=>x.id==='organic_terms'),`${c} 유기 표기 없으면 확인 없음`);
  const o=output_checks(c,'unit',{sg_nutrition_held:false,organic:true}).find(x=>x.id==='organic_terms');
  assert.ok(o&&o.required===true&&o.label.includes('인증서')&&o.label.includes('뺀다'),c);
 }
 const fr=output_checks('fr','unit',{sg_nutrition_held:false,organic:true}).find(x=>x.id==='organic_terms');
 assert.match(fr.label,/biologique.*비율 총합/);assert.equal(fr.basis,'EU 2018/848 제30조 제2항·제5항');
 const sg=output_checks('sg','unit',{sg_nutrition_held:false,organic:true}).find(x=>x.id==='organic_terms');
 assert.match(sg.label,/Organic/);assert.equal(sg.basis,'싱가포르 식품규정 9B(5)');
 assert.equal(check_row_keys.organic_terms,'ingredients');
});

test('알레르기 줄 모순 검사: 혼입 가능 줄에 직접 함유 이름이 없는 것은 정상 · 직접 함유를 혼입 가능으로만 적으면 막는다',()=>{
 const direct=[{group:'gluten',listed:true,sources:[{via:'registered',confirmed:true}]}];
 const label=g=>g;
 for(const c of ['fr','sg'])assert.deepEqual(allergen_line_conflicts(direct,'',label,c),[],`${c} 빈 줄`);
 assert.deepEqual(allergen_line_conflicts(direct,'May contain: fish.',label,'sg'),[],'다른 알레르기의 혼입 가능 문구만 있으면 통과');
 assert.equal(allergen_line_conflicts(direct,'May contain: wheat.',label,'sg').length,1,'직접 함유인 밀을 혼입 가능으로만 적으면 차단');
 assert.equal(allergen_line_conflicts(direct,'Peut contenir : blé.',label,'fr').length,1);
});

test('Codex 열량 계수(CXG 2-1985 3.3.1): 탄수화물·단백질 4 kcal/17 kJ, 지방 9/37, 알코올 7/29, 유기산 3/13 · 식이섬유 계수 없음',()=>{
 assert.deepEqual(JSON.parse(JSON.stringify(sg_energy_factors)),{carb_g:[17,4],protein_g:[17,4],fat_g:[37,9],alcohol_g:[29,7],organic_acid_g:[13,3]});
 assert.ok(!('fiber_g' in sg_energy_factors));
 const e=codex_energy({fat_g:1,carb_g:1,protein_g:1,alcohol_g:1});
 assert.equal(e.kcal,4+4+9+7);assert.equal(e.kj,17+17+37+29);
 assert.deepEqual(codex_energy({fat_g:0,carb_g:10,protein_g:0}),{kj:170,kcal:40},'알코올 없으면 0');
});

test('미리보기: 알레르기 줄은 따로 그리지 않고 원재료 문단 끝에 붙이며, 강조 이름은 굵게·밑줄 클래스',()=>{
 const sheet=readFileSync(new URL('../components/label_sheet.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../../../app/labels/labels.module.css',import.meta.url),'utf8');
 assert.ok(sheet.includes("row.key === 'ingredients' && allergen_tail"),'원재료 문단 안에 혼입 가능 문구');
 assert.ok(sheet.includes("!(row.key === 'allergens' && (Boolean(ingredients_row)"),'원재료 줄이 있으면 알레르기 줄을 따로 그리지 않음');
 assert.ok((sheet.match(/className=\{styles\.allergen_em\}/g)??[]).length>=2,'원재료 강조 두 곳(번역 확인 조각·일반 문구)');
 assert.match(css,/\.allergen_em\s*\{[^}]*font-weight:\s*700[^}]*text-decoration:\s*underline/);
});

test('라벨 검토 결과 노란 상자 삭제(알레르기 상세 포함) · "알레르기 확인 필요" 판정·저장 차단은 그대로',async()=>{
 const {existsSync}=await import('node:fs');
 assert.equal(existsSync(new URL('../components/review_result.tsx',import.meta.url)),false,'상자 컴포넌트 없음');
 const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
 assert.ok(!ws.includes('<ReviewResult')&&ws.includes('final_blocker_message(final_gate)'),'저장 버튼 비활성 사유로 보임');
 const rd=readFileSync(new URL('../services/review_display.ts',import.meta.url),'utf8');
 assert.ok(rd.includes("allergen_check"),'알레르기 확인 필요 조치 항목 유지');
});
