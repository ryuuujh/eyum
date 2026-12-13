// 12/7: 기한 수동 정정 체크, 로트 번호 표시 선택 체크, 수출자 연락처(선택). 프랑스·싱가포르 모두 검증. AI·공유 DB 접근 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,required_missing,with_auto_expiry,refill_expiry,expiry_is_manual,expiry_on_date_change,exporter_entered,exporter_missing} from '../services/workspace_state.ts';
import {review_production,apply_production} from '../services/label_output.ts';
import {generate_draft} from '../services/label_generator.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const countries=['fr','sg'];
const base=(country,over={})=>{const p=product();return {...empty_production(p,country,'unit'),output_checks:{fr_date_ddm:true},batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',manufactured_at:entry('2026-01-01'),expiry_at:entry('2026-12-31'),lot:entry('L1'),
  local_parties:[{...empty_local_party(country),role:'importer',name:entry('Importer'),address:entry('1 Road, City')}],...over};};
const exporter=(over={})=>({name:entry('Hyeum'),address:entry('1 Seoul-ro, Korea'),country:'KR',...over});

// ───── 1. 소비기한 수동 정정 ─────
test('기한 수동 정정: 켜면 자동 계산·다시 채우기가 직접 정정한 기한을 덮지 않는다(FR·SG)',()=>{
 for(const c of countries){
  const manual=base(c,{expiry_manual:true,expiry_at:entry('2027-03-15')});
  assert.equal(with_auto_expiry(manual,'12개월'),manual,c);
  const r=refill_expiry(manual,'6개월');assert.equal(r.input,manual);assert.equal(r.note,null);
  // 끄면(기본) 자동 계산
  assert.deepEqual(with_auto_expiry({...manual,expiry_manual:false},'12개월').expiry_at,{value:'2026-12-31',confirmed:true},c);
  assert.deepEqual(with_auto_expiry(base(c,{expiry_at:entry('2000-01-01')}),'12개월').expiry_at,{value:'2026-12-31',confirmed:true},'기본은 자동');
 }
});
test('기한 직접 입력이 필요한 경우 판정: 수동 체크·제조일 미입력·기간 못 읽음',()=>{
 const i=base('fr');
 assert.equal(expiry_is_manual(i,'12개월'),false);
 assert.equal(expiry_is_manual({...i,expiry_manual:true},'12개월'),true);
 assert.equal(expiry_is_manual({...i,manufactured_enabled:false},'12개월'),true);
 assert.equal(expiry_is_manual(i,'6~12개월'),true);
});
test('기한 수동 정정: 필수 빈칸(비어 있으면 기한 요구)·체크를 끄는 순간 자동 계산 복귀(불러온 저장본 포함)',()=>{
 for(const c of countries){
  const m=base(c,{expiry_manual:true,expiry_at:entry('')});
  assert.ok(required_missing(m,'12개월',true).includes('기한'),c);
  assert.ok(!required_missing(base(c,{expiry_manual:true}),'12개월',true).includes('기한'));
  assert.ok(!required_missing(base(c,{expiry_at:entry('')}),'12개월',true).includes('기한'),'자동이면 요구 안 함');
  const prev=base(c,{expiry_manual:true,expiry_at:entry('2027-03-15')});
  const out=expiry_on_date_change(prev,{...prev,expiry_manual:false},'12개월',true);
  assert.deepEqual(out.input.expiry_at,{value:'2026-12-31',confirmed:true},'저장본에서도 끄면 자동 값');
  assert.equal(expiry_on_date_change(prev,{...prev,lot:entry('Z')},'12개월',true).input.expiry_at.value,'2027-03-15','다른 입력 변경은 수동 기한 유지');
 }
});
test('수동 정정한 기한이 라벨 문구가 된다: FR "À consommer jusqu’au", SG "USE BY"',()=>{
 const p=product();
 // 2026-12-10(레퍼런스 대조): FR 문구는 한국 기한 종류가 아니라 담당자가 고른 EU 기한 종류(DLC·DDM)로 정한다.
 const fr=review_production(p,'fr','unit',base('fr',{date_type:'use_by',expiry_manual:true,expiry_at:entry('2027-03-15'),output_checks:{fr_date_dlc:true}}));
 assert.equal(fr.values.expiry_date,'À consommer jusqu’au 15/03/2027');
 const fr_ddm=review_production(p,'fr','unit',base('fr',{date_type:'use_by',expiry_manual:true,expiry_at:entry('2027-03-15'),output_checks:{fr_date_ddm:true}}));
 assert.equal(fr_ddm.values.expiry_date,'À consommer de préférence avant le 15/03/2027','한국 소비기한이어도 DDM을 고르면 DDM');
 const fr_none=review_production(p,'fr','unit',base('fr',{date_type:'use_by',expiry_manual:true,expiry_at:entry('2027-03-15'),output_checks:{}}));
 assert.equal(fr_none.values.expiry_date,'');assert.ok(fr_none.reasons.some(r=>r.includes('프랑스 기한 종류(DDM·DLC) 선택 필요')));
 const sg=review_production(p,'sg','unit',base('sg',{date_type:'use_by',expiry_manual:true,expiry_at:entry('2027-03-15')}));
 assert.equal(sg.values.expiry_date,'USE BY 15/03/2027','2026-12-10(2단계): 싱가포르 식품규정 10(2) 문구 그대로');
});

// ───── 2. 로트 번호 표시 선택 ─────
test('로트 선택: 기본·예전 저장본은 필수, 끄면 필수 아님·값 없음·사유 없음(FR·SG)',()=>{
 const p=product();
 for(const c of countries){
  const legacy=base(c,{lot:entry('')});
  assert.equal('lot_enabled' in legacy,false);
  assert.ok(required_missing(legacy,'12개월',true).includes('로트 번호'),c);
  assert.ok(!required_missing({...legacy,lot_enabled:false},'12개월',true).includes('로트 번호'),c);
  const off=review_production(p,c,'unit',base(c,{lot_enabled:false,lot:entry('SHOULD-NOT-SHOW')}));
  assert.equal(off.values.lot,'');
  // 12/9 변경(발견 사항 59): LOT를 끄면 국가별 생략 조건을 본다 — FR은 일·월이 있는 기한이 있으면 사유 없음, SG는 대체 표시 확인이 없으면 생략 불가 사유.
  if(c==='fr')assert.ok(!off.reasons.some(r=>r.includes('로트')),off.reasons.join());
  else{assert.ok(off.reasons.some(r=>r.includes('LOT 번호 미입력')),off.reasons.join());
   const alt=review_production(p,c,'unit',base(c,{lot_enabled:false,output_checks:{sg_lot_printed:true},lot:entry('')}));assert.ok(!alt.reasons.some(r=>r.includes('로트')),alt.reasons.join());}
  const on=review_production(p,c,'unit',base(c));
  assert.equal(on.values.lot,'L1');
  const on_empty=review_production(p,c,'unit',base(c,{lot:entry('')}));
  assert.ok(on_empty.reasons.some(r=>r.includes('로트')));
 }
});
test('로트 선택: 초안 적용 시 줄 문구가 비고, 켜면 로트가 들어간다(FR·SG)',()=>{
 const p=product();
 for(const c of countries){
  const draft=generate_draft(p,c,'unit');
  assert.equal(apply_production(draft,review_production(p,c,'unit',base(c,{lot_enabled:false}))).rows.find(r=>r.key==='lot').text,'');
  assert.equal(apply_production(draft,review_production(p,c,'unit',base(c))).rows.find(r=>r.key==='lot').text,'L1');
 }
});

// ───── 3. 수출자 연락처 ─────
test('제조원 연락처(선택): 있으면 제조원 줄 아래에 Contact 한 줄(FR "Contact : ", SG "Contact: "), 없으면 기존 그대로',()=>{
 const p=product();
 const fr=review_production(p,'fr','unit',base('fr',{exporter:exporter({contact:' +82-2-0000-0000 '})}));
 assert.equal(fr.values.manufacturer,'Hyeum\n1 Seoul-ro, Korea\nContact : +82-2-0000-0000','2026-12-13(담당자 결정): 수출자 = 제조원 → [제조원 (선택)] 입력(저장 칸 exporter)을 제조원 줄로');assert.equal(fr.values.exporter,'','수출자 줄은 더 채우지 않음');
 const sg=review_production(p,'sg','unit',base('sg',{exporter:exporter({contact:'export@example.com'})}));
 assert.equal(sg.values.manufacturer,'Hyeum\n1 Seoul-ro, Korea\nContact: export@example.com');
 for(const c of countries){
  assert.equal(review_production(p,c,'unit',base(c,{exporter:exporter()})).values.manufacturer,'Hyeum\n1 Seoul-ro, Korea','연락처 없으면 기존과 같음');
  assert.equal(review_production(p,c,'unit',base(c,{exporter:exporter({contact:'   '})})).values.manufacturer,'Hyeum\n1 Seoul-ro, Korea','공백만이면 없음');
 }
});
test('수출자 연락처: 필수가 아니고, 연락처만으로 수출자 줄을 만들지 않으며, 한 칸이라도 쓰면 이름·주소를 요구',()=>{
 const p=product();
 assert.deepEqual(exporter_missing(exporter()),[],'연락처 없이도 완료');
 const only={name:entry(''),address:entry(''),country:'KR',contact:'010-0000-0000'};
 assert.equal(exporter_entered(only),true);
 assert.deepEqual(exporter_missing(only),['제조원 사업자명','제조원 주소']);
 for(const c of countries)assert.equal(review_production(p,c,'unit',base(c,{exporter:only})).values.manufacturer,'','이름·주소 없으면 연락처도 쓰지 않음');
 assert.equal(exporter_entered({name:entry(''),address:entry(''),country:'KR'}),false,'KR만 남은 것은 여전히 미입력');
});

// ───── 화면 연결 ─────
test('화면 연결: 제조일·기한·로트 공통 입력칸(2026-12-11 [직접 입력] 체크 삭제 — 값 유무로 표시), 수출자 연락처 칸, 숨김 줄(제조일·로트)',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(form.includes('function DateLotField')&&form.includes('<DateLotField title="제조일"')&&form.includes('<DateLotField title="로트 번호"')&&form.includes('<DateLotField title="기한"'));
 assert.ok(!form.includes('function CheckedField')&&!form.includes('직접 입력</label>')&&!form.includes('disabled={!checked}'),'체크·잠금(회색) 없음');
 assert.ok(form.includes("set({lot,lot_enabled:lot.value.trim()!==''})")&&form.includes("set({manufactured_at,manufactured_enabled:manufactured_at.value.trim()!==''})")&&form.includes("set({expiry_at,expiry_manual:auto&&expiry_at.value.trim()!==''})"),'값으로 표시 여부·직접 정정 판단');
 assert.ok(form.includes('info={lot_info}')&&form.includes('생략 조건(프랑스)')&&form.includes('생략 조건(싱가포르)'),'로트 번호 생략 조건은 제목 옆 ⓘ');
 assert.ok(form.includes('aria-label="제조원 연락처 (선택)"')&&form.includes('/>제조원 (선택)</label>')&&form.includes('maxLength={60}'),'수출자 연락처(선택) 칸 — 2026-12-12부터 체크하면 나오는 한 줄 안');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("context?.lot_enabled===false&&(country_code!=='sg'||!lot_problem)?['lot']:[]")&&ws.includes('hidden_rows.has(r.key)'));
});
test('UI(12/7): 기한 칸 제목은 기한 종류와 무관하게 항상 "기한", 세 칸 같은 폭·높이 클래스, 종류 확인 안내는 하단 문구로, 소비기한·품질유지기한 구분 로직은 그대로',()=>{
 const form=src('components/production_form.tsx');
 assert.ok(!form.includes('date_type_names')&&!form.includes('expiry_title'),'종류별 제목 제거');
 assert.equal((form.match(/<DateLotField /g)||[]).length,3);
 assert.ok(form.includes('{!value.date_type&&<p className={styles.expiry_hint}>기한 종류는 제품 관리에서 확인 필요</p>}'),'2026-12-11: 기한 자동 계산 불가 사유는 ⓘ로, 종류 확인 안내만 하단');
 const css=src('../../app/labels/labels.module.css');
 assert.ok(/\.checked_field\s*\{[^}]*flex:\s*1 1 8rem;\s*max-width:\s*calc\(\(32rem - 2 \* var\(--space_3\)\) \/ 3\)/.test(css)/*2026-12-13: 세 칸 같은 폭으로 줄을 나눠 로트 칸 끝 = 주소·주의 문구 칸 끝(32rem)*/&&css.includes('.row_fields > .area_group { flex-basis: 100%; }')&&css.includes('.workspace input:not([type=checkbox],[type=radio],[type=file]) { min-height: 38px;')/*2026-12-11: 세 칸 높이는 CI/PL과 같은 38px 공통 규칙*/&&/\.date_title\s*\{[^}]*nowrap/.test(css));
 // 구분 로직(기한 종류 검증)은 그대로: 종류가 제품 관리와 다르면 기한 문구를 만들지 않는다(FR·SG)
 const p=product();
 for(const c of countries){
  const wrong=base(c,{date_type:product_date_type(p)==='use_by'?'best_before':'use_by',expiry_manual:true,expiry_at:entry('2027-03-15')});
  if(product_date_type(p))assert.equal(review_production(p,c,'unit',wrong).values.expiry_date,'');
  assert.equal(review_production(p,c,'unit',base(c,{date_type:null,expiry_manual:true,expiry_at:entry('2027-03-15')})).values.expiry_date,'','종류 미확인이면 기한 문구 보류');
 }
});
