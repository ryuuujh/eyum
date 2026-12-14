// 2026-12-13: 원문 대조로 정한 줄 규칙 — 개별포장 보관 방법의 조건부 여부, FR 기한 문구(콜론 없음), SG 과민반응 식품 표시 확인, FR 주원료 원산지 확인.
// 원문: EU 1169/2011 제25조·제26조 제3항·부속서 X(영·불), 시행규칙 2018/775, SG 식품규정 5(4)(ea)·10·Second Schedule, SFA 라벨 가이드 Table 2.
import test from 'node:test';
import assert from 'node:assert/strict';
import {output_checks,output_check_problems,omitted_conditional_keys,split_output_checks,storage_is_conditional,fr_date_prefix} from '../services/output_checks.ts';
import {conditional_row_keys} from '../services/review_display.ts';

test('개별포장 보관 방법: FR은 상온·DDM일 때만 조건부, DLC·냉동·냉장·보관 조건 미확인이면 필수',()=>{
 assert.equal(storage_is_conditional('fr','unit',{fr_date_ddm:true},'상온'),true);
 assert.equal(storage_is_conditional('fr','unit',undefined,'상온'),true,'기한 종류 선택 전 상온');
 assert.equal(storage_is_conditional('fr','unit',{fr_date_dlc:true},'상온'),false,'DLC는 기한 뒤 보관 조건 필수(부속서 X 2(b))');
 for(const s of ['냉동','냉장',null,undefined,'모름'])assert.equal(storage_is_conditional('fr','unit',{fr_date_ddm:true},s),false,String(s));
 assert.equal(storage_is_conditional('fr','outer',{fr_date_dlc:true},'냉동'),true,'외박스는 기존대로 늘 조건부');
});

test('개별포장 보관 방법: SG는 냉장 식품(Second Schedule 8)이면 필수, 상온·냉동이면 조건부, 미확인이면 필수',()=>{
 assert.equal(storage_is_conditional('sg','unit',undefined,'냉장'),false);
 assert.equal(storage_is_conditional('sg','unit',undefined,'상온'),true);
 assert.equal(storage_is_conditional('sg','unit',undefined,'냉동'),true);
 assert.equal(storage_is_conditional('sg','unit',undefined,null),false);
});

test('조건부인 개별포장 보관 방법은 비어 있을 때 "해당 없음" 확인이 보이고, 체크하면 줄이 빠진다 · 필수면 확인도 없고 빠지지도 않는다',()=>{
 assert.deepEqual(conditional_row_keys('unit'),['instructions'],'기본은 기존과 같다');
 assert.deepEqual(conditional_row_keys('unit',true),['storage','instructions']);
 const rows=[{key:'storage',text:''},{key:'instructions',text:'Boil.'}];
 for(const c of ['fr','sg']){
  const on=output_checks(c,'unit',{sg_nutrition_held:false,empty_conditional:['storage'],storage_conditional:true});
  const na=on.find(x=>x.id==='na_storage');
  assert.ok(na&&na.required===false&&na.title==='보관 방법 표시 해당 없음',c);
  assert.deepEqual(omitted_conditional_keys(c,'unit',rows,{na_storage:true},true),['storage'],c);
  assert.ok(!output_checks(c,'unit',{sg_nutrition_held:false,empty_conditional:['storage'],storage_conditional:false}).some(x=>x.id==='na_storage'),`${c} 필수면 확인 없음`);
  assert.deepEqual(omitted_conditional_keys(c,'unit',rows,{na_storage:true},false),[],`${c} 필수면 예전 체크가 남아 있어도 빠지지 않음`);
 }
});

test('FR 기한 문구는 부속서 X 프랑스어판처럼 바로 뒤에 날짜(콜론 없음)',()=>{
 assert.equal(fr_date_prefix({fr_date_ddm:true}),'À consommer de préférence avant le ');
 assert.equal(fr_date_prefix({fr_date_dlc:true}),'À consommer jusqu’au ');
 const dlc=output_checks('fr','unit',{sg_nutrition_held:false}).find(x=>x.id==='fr_date_dlc');
 assert.ok(dlc.label.includes('보관 방법 줄 필수'));
});

// 2026-12-13(담당자 결정): Contains 줄 없이 원재료 줄 안 굵게·밑줄 → 확인 내용과 위치(원재료 줄)를 바꿨다.
test('SG 과민반응 식품 [확인]: 5(4)(ea) 8개 항목 해당 원재료의 이름·Contains 표시 확인 · 8개 항목 늘 보임 · 필수 · 알레르기 줄 옆',()=>{
 const checks=output_checks('sg','unit',{sg_nutrition_held:false});
 const c=checks.find(x=>x.id==='sg_allergen_list');
 assert.ok(c&&c.required,'필수 확인');
 assert.equal(c.title,'과민반응 식품 표시 확인');
 assert.ok(c.label.startsWith('원재료 중 아래 8개 항목'));
 // 8개 항목은 접힌 note가 아니라 본문(label)에 늘 보인다(2026-12-13 담당자 요청).
 for(const w of ['(i) 글루텐 함유 곡류','(ii) 갑각류','(iii) 알류','(iv) 어류','연체동물 포함','(v) 땅콩·대두','(vi) 우유·유제품(유당 포함)','(vii) 견과류','(viii) 아황산류','10 mg/kg'])assert.ok(c.label.includes(w),w);
 assert.equal(c.label.split(' · ').length,12,'설명 4줄 + 8개 항목');   // 2026-12-13: "모두 맞으면 체크" 줄을 뺐다(담당자 결정)
 assert.ok(c.basis.includes('5(4)(ea)'));
 assert.deepEqual(split_output_checks(checks,['product_name','ingredients','allergens']).rows.allergens.map(x=>x.id),['sg_allergen_list']);
 assert.ok(c.label.includes('Contains 줄')&&!c.label.includes('굵게·밑줄'),'2026-12-13 담당자 결정: SG는 별도 Contains 줄 유지(원재료 줄 강조는 FR만)');
 assert.ok(output_check_problems([c],undefined)[0].includes('과민반응 식품 표시 확인'),'체크 전에는 최종 저장 차단 사유');
 assert.ok(!output_checks('fr','unit',{sg_nutrition_held:false}).some(x=>x.id==='sg_allergen_list'),'FR에는 없음');
});

test('FR 원산지 줄 [확인]: 주원료 원산지가 한국과 다르면 함께 기재(제26조 제3항·2018/775) · 필수 · 원산지 줄 옆',()=>{
 const checks=output_checks('fr','unit',{sg_nutrition_held:false});
 const c=checks.find(x=>x.id==='fr_primary_origin');
 assert.ok(c&&c.required);
 assert.ok(c.label.includes('주원료')&&c.label.includes('75%')&&c.basis.includes('2018/775'));
 assert.deepEqual(split_output_checks(checks,['product_name','origin']).rows.origin.map(x=>x.id),['fr_primary_origin']);
 assert.ok(!output_checks('sg','unit',{sg_nutrition_held:false}).some(x=>x.id==='fr_primary_origin'),'SG에는 없음');
});

test('FR 원산지 줄은 미리보기에서 직접 고칠 수 있고(SG는 아님), 확인 안내는 표시 조건만 적는다',async()=>{
 const {readFileSync}=await import('node:fs');
 const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
 assert.ok(ws.includes("product_value_keys.includes(k)),...(country_code==='fr'?['origin']:[])]"),'FR만 원산지 줄 편집 허용(2026-12-13: 제조원은 입력 칸에서만)');
 const c=output_checks('fr','unit',{sg_nutrition_held:false}).find(x=>x.id==='fr_primary_origin');
 // 2026-12-13(담당자 결정): "원산지 줄을 눌러 직접 추가"·"… 체크" 같은 진행 안내는 뺐다.
 assert.ok(c.label.includes('서로 다르다는 문구')&&c.label.includes('같은 시야')&&c.label.includes('75% 이상')&&c.note.includes('50% 초과')&&!/직접 추가|체크/.test(c.label));
 assert.ok(c.note.includes('"Corée du Sud. Riz : États-Unis"'));
});
