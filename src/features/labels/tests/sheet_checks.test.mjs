// 2026-12-11 최유진: 출력 전 확인을 미리보기 줄 옆 [확인] 표시로 옮김(담당자 요청).
// 줄 문구를 보고 판단하는 확인은 그 줄로, 포장 실물·해당 없음·영양정보 패널 생략은 왼쪽 목록에 남는다. 대상 줄이 없으면 왼쪽으로 돌아간다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {output_checks,split_output_checks,output_check_problems} from '../services/output_checks.ts';

const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const ids=list=>list.map(c=>c.id);
const all_keys=['product_name','ingredients','allergens','expiry_date','storage','origin','nutrition'];   // 2026-12-13: 원산지 줄 [확인](FR 주원료 원산지)

test('FR 개별포장: 제품명·원재료·기한 줄 확인은 미리보기로, 왼쪽에 남는 확인 없음(2026-12-11 Triman·80 cm²·스티커 확인 뺌)', ()=>{
  const checks=output_checks('fr','unit',{sg_nutrition_held:false,frozen:true});
  const {rows,panel}=split_output_checks(checks,all_keys);
  assert.deepEqual(ids(rows.product_name),['food_name','fr_prohibited_claims','fr_quick_frozen']);
  assert.deepEqual(ids(rows.ingredients).sort(),['additive_statements','compound_ingredients','fr_allergen_emphasis','fr_ingredient_names','fr_quid'],'2026-12-13: 알레르기 확인도 원재료 줄');
  assert.deepEqual(ids(rows.expiry_date),['fr_date_ddm','fr_date_dlc']);
  assert.deepEqual(ids(panel),[]);
  assert.equal(ids(Object.values(rows).flat()).length+panel.length,checks.length,'빠지거나 겹치는 항목 없음');
});

test('SG: 넣은 물은 원재료 줄, 기한 표시는 기한 줄, 영양정보 패널 생략은 영양정보 패널 옆(2026-12-11 왼쪽 목록 없앰)', ()=>{
  const checks=output_checks('sg','unit',{sg_nutrition_held:true});
  const {rows,panel}=split_output_checks(checks,all_keys);
  assert.ok(ids(rows.ingredients).includes('sg_added_water'));
  assert.deepEqual(ids(rows.expiry_date),['sg_date_mark','sg_date_standard']);
  // 2026-12-12: 표시 의무 묶음(없음/있음)이 패널 옆, 빼기는 "의무 없음"을 고른 뒤에만 같은 자리에 붙는다.
  assert.deepEqual(ids(rows.nutrition),['sg_nip_duty_none','sg_nip_duty_yes']);
  assert.deepEqual(ids(split_output_checks(output_checks('sg','unit',{sg_nutrition_held:true,sg_nip_duty_none:true}),all_keys).rows.nutrition),['sg_nip_duty_none','sg_nip_duty_yes','sg_nip_not_required']);
  assert.deepEqual(panel,[]);
});

test('대상 줄이 미리보기에 없으면(줄이 빠졌거나 아직 없음) 제품명 줄 [확인]으로 · 미리보기를 쓸 수 없을 때만 panel', ()=>{
  const checks=output_checks('fr','unit',{sg_nutrition_held:false});
  const no_date=split_output_checks(checks,['product_name','ingredients']);
  assert.ok(!no_date.rows.expiry_date&&ids(no_date.rows.product_name).includes('fr_date_ddm')&&ids(no_date.rows.product_name).includes('fr_date_dlc')&&!no_date.panel.length,'기한 줄이 없으면 기한 종류는 제품명 줄');
  // "해당 없음"을 체크해 줄이 빠져도 제품명 줄에서 다시 끌 수 있다.
  const na=output_checks('fr','outer',{sg_nutrition_held:false,empty_conditional:['instructions','storage']});
  const shown=split_output_checks(na,[...all_keys,'instructions']);
  assert.deepEqual(ids(shown.rows.instructions),['na_instructions']);assert.deepEqual(ids(shown.rows.storage),['na_storage']);
  const hidden=split_output_checks(na,all_keys.filter(k=>k!=='storage'));
  assert.ok(ids(hidden.rows.product_name).includes('na_instructions')&&ids(hidden.rows.product_name).includes('na_storage'));
  const no_name=split_output_checks(checks,['ingredients']);
  assert.ok(ids(no_name.rows.ingredients).includes('food_name'),'제품명 줄도 없으면 첫 줄');
  const none=split_output_checks(checks,null);
  assert.deepEqual(none.rows,{});assert.equal(none.panel.length,checks.length);
});

test('차단 사유는 나눠도 그대로(줄 쪽 남은 수 + 왼쪽 남은 수 = 전체)', ()=>{
  const checks=output_checks('fr','unit',{sg_nutrition_held:false});
  const {rows,panel}=split_output_checks(checks,all_keys);
  const state={food_name:true,fr_date_ddm:true};
  assert.equal(output_check_problems(Object.values(rows).flat(),state).length+output_check_problems(panel,state).length,output_check_problems(checks,state).length);
});

test('화면 연결: 줄 옆 표시는 인쇄·PDF 복사본에서 지워지는 button, 팝업은 시트 밖, 왼쪽 출력 전 확인 상자 없음', ()=>{
  const sheet=src('components/label_sheet.tsx');
  assert.ok(sheet.includes('<button type="button" lang="ko" data-check-trigger=""'),'표시는 lang=ko button');
  assert.ok(src('services/label_exact_pdf.ts').includes("copy.querySelectorAll('[role=\"tooltip\"], [lang=\"ko\"], button, input, textarea, select').forEach(el => el.remove());"),'복사본은 button·lang=ko를 지움');
  assert.ok(sheet.indexOf('<CheckPopup')>sheet.lastIndexOf('</div>\n    {check &&')&&sheet.lastIndexOf('</div>\n    {check &&')>0,'팝업은 data-label-sheet 밖');
  const ws=src('components/label_workspace.tsx');
  assert.ok(!ws.includes('checks={split_checks.panel}')&&ws.includes('checks={{rows:split_checks.rows,state:context?.output_checks,on_pick:pick_sheet_check}}'));
  const form=src('components/production_form.tsx');
  assert.ok(!form.includes('<legend>출력 전 확인</legend>')&&!form.includes('sheet_checks'),'2026-12-11: 왼쪽 출력 전 확인 상자 삭제');
  assert.ok(sheet.includes("{badges('nutrition')}"),'영양정보 패널 옆 [확인](SG 패널 생략)');
  assert.ok(ws.includes('pick_output_check(out_checks,context.output_checks,id,on)'),'묶음(라디오) 처리는 전체 확인 목록 기준');
  assert.ok(ws.includes('const check_problems=output_check_problems(out_checks,context?.output_checks)'),'최종 저장 차단은 전체 확인 기준 그대로');
});

// 2026-12-11(담당자 요청): LOT·출력 전 확인 사유는 입력칸·미리보기에 빨갛게 보이고, 라벨 검토 결과에는 "어디에 몇 건"만.
test('라벨 검토 결과: 입력칸에 보이는 사유는 요약 한 줄, 다른 입력 오류는 그대로, 최종 저장 차단 사유는 바뀌지 않음', async ()=>{
  const {label_review_result}=await import('../services/review_display.ts');
  const {final_save_blockers}=await import('../services/final_save_gate.ts');
  const lot='LOT 번호 미입력: 일·월 포함 기한 입력 또는 로트 번호 직접 입력 · 근거: 프랑스 Directive 2011/91/EU 제5조 · 소비자법 R412-4';
  const checks=output_check_problems(output_checks('fr','unit',{sg_nutrition_held:false}),{});
  const other='기한이 제조일보다 빠름';
  const base={evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]};
  const inline=[{text:lot,place:'로트 번호'},{text:checks[0],place:'출력 전 확인'},...checks.slice(1).map(text=>({text,place:'미리보기 [확인]'}))];
  const r=label_review_result({...base,extra_input_errors:[lot,...checks,other],inline_input_errors:inline});
  const item=r.action.find(a=>a.id==='input_errors');
  assert.equal(item.title,`라벨 필수 사항 확인 필요 ${checks.length+2}건`);
  assert.deepEqual(item.lines,[lot,...checks,other],'차단 사유 원문 그대로');
  assert.deepEqual(item.display,[other,`로트 번호 1건 · 출력 전 확인 1건 · 미리보기 [확인] ${checks.length-1}건 — 해당 입력칸에 표시`]);
  assert.ok(final_save_blockers({missing_inputs:[],result:r}).some(b=>b.id==='input_errors'&&b.lines.length===checks.length+2),'최종 저장은 전체 사유로 막음');
  const plain=label_review_result({...base,extra_input_errors:[other]}).action.find(a=>a.id==='input_errors');
  assert.equal(plain.display,undefined,'입력칸 사유가 없으면 기존 표시');
});

test('화면 연결: LOT 사유는 로트 번호 ⓘ·빨간 테두리로(칸 아래 문장 없음), 검토 결과는 display를 먼저 씀, 미체크 필수 항목은 빨강', ()=>{
  const form=src('components/production_form.tsx'),ws=src('components/label_workspace.tsx');
  assert.ok(!form.includes('{lot_problem&&<p')&&form.includes('missing={lot_empty&&Boolean(lot_problem)}'),'2026-12-11: LOT 사유 문장은 칸 아래에서 빼고 ⓘ·빨간 테두리로만');
  assert.ok(ws.includes('lot_problem={lot_problem}')&&ws.includes('inline_input_errors:inline_errors')&&ws.includes('extra_input_errors:extra_errors'));
  // 2026-12-13: 검토 결과 상자를 지웠다. 입력 오류는 저장 버튼 비활성 사유로 보인다.
  assert.ok(ws.includes('input_errors.length?`입력 오류: ${input_errors.join'));
});

// 2026-12-11(담당자): 수입자·책임사업자가 둘 다 비어 있으면 자리표시 두 줄 대신 한 줄. 필수 항목이라 숨기지는 않는다.
test('수입자·책임사업자 한 줄: 같은 사업자이거나 둘 다 비어 있으면 합치고, 다르면 두 줄', async ()=>{
  const {local_rows_merged,optional_row_keys}=await import('../services/review_display.ts');
  assert.equal(local_rows_merged({text:''},{text:''}),true,'둘 다 빈칸 → 한 줄');
  assert.equal(local_rows_merged({text:'A SAS\n1 rue X'},{text:'A SAS\n1 rue X'}),true,'같은 사업자 → 한 줄');
  assert.equal(local_rows_merged({text:'A SAS'},{text:''}),false);
  assert.equal(local_rows_merged({text:'A SAS'},{text:'B SARL'}),false);
  assert.equal(local_rows_merged({text:''},undefined),false,'책임사업자 줄이 없으면 합치지 않음');
  assert.ok(!optional_row_keys.includes('importer')&&!optional_row_keys.includes('operator'),'필수 항목 — 비어 있어도 숨기지 않음');
  const sheet=src('components/label_sheet.tsx');
  assert.ok(sheet.includes('const merged = local_rows_merged(importer, operator);')&&sheet.includes("!(merged && row.key === 'operator')"));
});

// 2026-12-11(담당자): 역할 선택 삭제·상자 없는 입력칸.
test('현지 사업자 입력: 공통 제목, 역할 선택 없음, 상자(fieldset) 없음, 사업자명·주소 필수 표시', ()=>{
  const form=src('components/production_form.tsx');
  const block=form.slice(form.indexOf('function LocalPartiesInput'),form.indexOf('// 12/3 화면 정리(PM): 안내 문단'));
  assert.ok(block.includes('현지 사업자 (수입자·유통업자·대리인)'));
  assert.ok(!block.includes('<select')&&!block.includes('역할')&&!form.includes('operator_roles')&&!form.includes('role_names'),'역할 선택 없음');
  assert.ok(!block.includes('<fieldset'),'상자 없음');
  // 2026-12-11(담당자 결정): 한 줄 고정 — 사업자명·주소 입력칸 2개, 추가·빼기 버튼 없음.
  assert.ok(block.includes("empty?styles.missing_input:''")&&!block.includes('현지 사업자 추가')&&!block.includes('빼기')&&!block.includes('parties.map'));
  assert.equal((block.match(/input\('(name|address)'/g)||[]).length,2,'입력칸 2개');
});
