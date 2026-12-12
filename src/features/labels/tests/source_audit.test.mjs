// 2026-12-10 최유진: 출처 재검토(공식 원문 대조)로 고친 문구·근거가 되돌아가지 않게 확인한다.
// 원문: EUR-Lex 1169/2011 부속서 II·III·VII Part E(영·불), 1333/2008 부속서 V(불), 집행위 고시 2017/C 428/01 9항,
//       SSO 식품규정 10(3)·10A·79(2)·151A(2), SFA 라벨 가이드 (C)5(2025-11판).
import test from 'node:test';
import assert from 'node:assert/strict';
import {output_checks} from '../services/output_checks.ts';
import {local_name} from '../services/allergen_terms.ts';

const find=(country,pack,id,ctx={sg_nutrition_held:true,empty_conditional:['storage','instructions']})=>output_checks(country,pack,ctx).find(c=>c.id===id);

test('FR 복합 원재료: 2% 생략은 부속서 VII Part E 2 (a)·(b)·(c)일 때만', ()=>{
  const c=find('fr','unit','compound_ingredients');
  // 2026-12-12(개조식 정리): 생략 조건 (a)~(c)는 note(근거 아래 작은 글씨)로
  assert.doesNotMatch(c.label+c.note,/2% 미만인 복합 원재료는 첨가물·알레르기 외 생략 가능/);
  assert.match(c.note,/\(a\) EU 법령이 구성을 정한/);
  assert.match(c.note,/\(b\) 향신료·허브 혼합물/);
  assert.match(c.note,/\(c\) 원재료 목록이 필요 없는 식품/);
  assert.match(c.note,/첨가물·알레르기는 생략 불가/);
  // 2026-12-13(담당자 결정): 예시와 겹치는 "고추장·간장 등은 생략 대상 아님"·"제품 관리에 등록해"를 뺐다.
  assert.equal(c.label,'복합 원재료(고추장·간장 등 2가지 이상으로 만든 원재료)의 하위 원재료를 원재료 줄에 표시');
});

test('FR 첨가물 문구: 부속서 III·1333/2008 부속서 V 불어 원문 그대로', ()=>{
  const l=find('fr','unit','additive_statements').label;
  for(const w of ['"avec édulcorant(s)"','"avec sucre(s) et édulcorant(s)"','"Contient de l’aspartame (source de phénylalanine)"','"Contient une source de phénylalanine"',
    '"Une consommation excessive peut avoir des effets laxatifs."','"conditionné sous atmosphère protectrice"','(색소 이름 또는 E번호): peut avoir des effets indésirables sur l’activité et l’attention chez les enfants','réglisse'])
    assert.ok(l.includes(w),w);
});

test('SG 로열젤리: 151A(2) 문구와 위치(제품명 바로 뒤)', ()=>{
  const l=find('sg','unit','additive_statements').label;
  assert.ok(l.includes('제품명 바로 뒤에 "WARNING — THIS PRODUCT MAY NOT BE SUITABLE FOR ASTHMA AND ALLERGY SUFFERERS."'));
});

test('알레르기 이름: 스펠트·호라산은 밀(blé·wheat)을 앞에 밝힘(고시 9항·부속서 II 불어)', ()=>{
  assert.equal(local_name('스펠트밀','fr'),'blé (épeautre)');
  assert.equal(local_name('스펠트밀','sg'),'wheat (spelt)');
  assert.equal(local_name('카무트','fr'),'blé de Khorasan');
  assert.equal(local_name('kamut','sg'),'khorasan wheat');
});

test('근거 표기: SG 외박스 보관 10(3)·10A(c), SG 영양정보 패널 79(2)·SFA (C)5', ()=>{
  const s=find('sg','outer','na_storage');
  assert.match(s.basis,/5\(4\)\(fa\) · 10\(3\) · 10A\(c\)/);
  assert.match(s.label,/기한이 특정 보관 조건에 좌우되지 않음/);   // 2026-12-13: "체크 대신 직접 입력" 안내는 뺐다
  assert.match(find('sg','unit','sg_nip_duty_none').basis,/8A · 79\(2\) · 184C · SFA 라벨 가이드 \(C\)5/);
});

// SFA 개정 브리핑(Amendments to Labelling Requirements for Prepacked Food, 41쪽)·SSO 5(4)(b)(iv) 대조.
test('SG 넣은 물: 개별포장·외박스 모두 필수 확인, 예외는 5(4)(b)(iv) (A)~(D)뿐 · FR에는 없음', async ()=>{
  const {output_check_problems}=await import('../services/output_checks.ts');
  for(const pack of ['unit','outer']){
    const c=find('sg',pack,'sg_added_water');
    assert.ok(c&&c.required,pack);
    assert.match(c.basis,/5\(4\)\(b\)·\(b\)\(iv\)/);
    // 2026-12-12: 설명은 한 줄, 생략 예외 (A)~(D)는 note(근거 아래 작은 글씨)로
    for(const w of ['(A) 물이 소금물·시럽·육수','(B) 제조 중 물 증발','(C) 물이 완제품의 5% 미만','(D) 건조 원재료']) assert.ok(c.note.includes(w)&&!c.label.includes(w),w);
    assert.ok(c.label.includes('제조 중 넣은 물')&&!c.label.includes('확인 후 체크'));   // 2026-12-13: 진행 안내 없음
    assert.ok(output_check_problems([c],{}).some(x=>x.includes('넣은 물')),'체크 전에는 출력 전 확인 필요');
  }
  assert.equal(find('fr','unit','sg_added_water'),undefined);
});

test('법령 확인 패널 SG 출처에 SFA 개정 브리핑 자료', async ()=>{
  const {law_confirm_sources}=await import('../services/law_confirm.ts');
  const s=law_confirm_sources.sg.find(x=>x.label.startsWith('SFA 표시 개정 브리핑 자료'));
  assert.ok(s);
  // 2026-12-12: 예전 안내 페이지가 404 → SFA 표시 요건 페이지에 걸린 브리핑 PDF 주소.
  assert.match(s.url,/^https:\/\/www\.sfa\.gov\.sg\/api\/assets\/6a989757-2d83-4ba9-8fac-9e0e543beffe$/);
});
