// 12/7 E06: 제조일 [직접 입력] 체크(기본 체크). 끄면 제조일 입력·표시 안 함, 기한은 직접 입력. AI·공유 DB 접근 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,empty_local_party,product_date_type,required_missing,with_auto_expiry,refill_expiry} from '../services/workspace_state.ts';
import {review_production,apply_production} from '../services/label_output.ts';
import {generate_draft} from '../services/label_generator.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const entry=(value,confirmed=true)=>({value,confirmed});
const base=(over={})=>{const p=product();return {...empty_production(p,'fr','unit'),batch_id:'b',export_id:'e',date_type:product_date_type(p)??'use_by',lot:entry('L1'),
  local_parties:[{...empty_local_party('fr'),role:'importer',name:entry('Importer SARL'),address:entry('1 rue de Paris')}],...over};};

test('기본(체크 켜짐·예전 저장본처럼 값 없음)은 기존과 같다: 제조일 필수·자동 기한',()=>{
 const legacy=base({manufactured_at:entry(''),expiry_at:entry('')});
 assert.equal('manufactured_enabled' in legacy,false);
 assert.ok(required_missing(legacy,'12개월',true).includes('제조일'));
 assert.ok(!required_missing(legacy,'12개월',true).includes('기한'),'자동 계산 가능하면 기한은 요구 안 함');
 assert.deepEqual(required_missing({...legacy,manufactured_enabled:true},'12개월',true),required_missing(legacy,'12개월',true));
 const filled=base({manufactured_at:entry('2026-01-01')});
 assert.deepEqual(with_auto_expiry(filled,'12개월').expiry_at,{value:'2026-12-31',confirmed:true});
});
test('체크 끔: 제조일은 필수가 아니고 기한은 직접 입력이 필수(제조일 없이 기한만 가능)',()=>{
 const off=base({manufactured_enabled:false,manufactured_at:entry(''),expiry_at:entry('')});
 const miss=required_missing(off,'12개월',true);
 assert.ok(!miss.includes('제조일'));assert.ok(miss.includes('기한'));
 assert.deepEqual(required_missing({...off,expiry_at:entry('2027-06-30')},'12개월',true),[],'기한을 직접 넣으면 저장 가능');
 // 기간을 못 읽는 제품도 같은 규칙
 assert.deepEqual(required_missing({...off,expiry_at:entry('2027-06-30')},'미정',true),[]);
});
test('체크 끔: 직접 입력한 기한을 자동 계산·다시 채우기가 덮지 않고, 입력해 둔 제조일은 남아 있다',()=>{
 const off=base({manufactured_enabled:false,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')});
 assert.equal(with_auto_expiry(off,'12개월'),off);
 const r=refill_expiry(off,'6개월');
 assert.equal(r.input,off);assert.equal(r.note,null);
 assert.equal(off.manufactured_at.value,'2026-01-01');
 // 다시 체크하면 자동 계산으로 돌아간다
 assert.deepEqual(with_auto_expiry({...off,manufactured_enabled:true},'12개월').expiry_at,{value:'2026-12-31',confirmed:true});
});
test('출력 검토: 끄면 제조일 값·사유가 없고(입력해 둔 값도 쓰지 않음), 기한은 정상 표시. 켜져 있고 비면 기존 사유',()=>{
 const p=product();
 const off=review_production(p,'fr','unit',base({manufactured_enabled:false,manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')}));
 assert.equal(off.values.production_date,'');
 assert.ok(!off.reasons.some(r=>r.includes('제조일')),off.reasons.join());
 assert.ok(off.values.expiry_date.endsWith('15/03/2027'),off.values.expiry_date);
 const on_empty=review_production(p,'fr','unit',base({manufactured_at:entry(''),expiry_at:entry('2027-03-15')}));
 assert.ok(on_empty.reasons.some(r=>r.includes('제조일')));
 const on=review_production(p,'fr','unit',base({manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')}));
 assert.equal(on.values.production_date,'2026-01-01');
 // 제조일을 껐을 때는 제조일 > 기한 순서 오류도 만들지 않는다
 const off_order=review_production(p,'fr','unit',base({manufactured_enabled:false,manufactured_at:entry('2030-01-01'),expiry_at:entry('2027-03-15')}));
 assert.ok(off_order.values.expiry_date);
});
test('초안 적용: 끄면 제조일 줄 문구가 비고(화면이 줄을 숨김), 켜면 제조일이 들어간다',()=>{
 const p=product();
 const draft=generate_draft(p,'fr','unit');
 const off=apply_production(draft,review_production(p,'fr','unit',base({manufactured_enabled:false,expiry_at:entry('2027-03-15')})));
 assert.equal(off.rows.find(r=>r.key==='production_date').text,'');
 const on=apply_production(draft,review_production(p,'fr','unit',base({manufactured_at:entry('2026-01-01'),expiry_at:entry('2027-03-15')})));
 assert.equal(on.rows.find(r=>r.key==='production_date').text,'2026-01-01');
});
test('화면 연결: 제조일 옆 [직접 입력] 체크(기본 체크), 끄면 제조일 입력 잠금·기한 직접 입력, 미리보기·엑셀·PDF 행에서 제조일 제외',()=>{
 const form=src('components/production_form.tsx');
 // 12/7: 제조일·기한·로트가 공통 CheckedField(제목 옆 [직접 입력] 체크, 끄면 칸 잠금)를 쓴다.
 assert.ok(form.includes('<CheckedField title="제조일"')&&form.includes('직접 입력</label>')&&form.includes('manufactured_enabled!==false'),'기본 체크');
 assert.ok(form.includes('disabled={!checked}')&&form.includes('const expiry_forced=!auto')&&form.includes('set({manufactured_enabled:on})'));
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("context?.manufactured_enabled===false")&&ws.includes("without_date((output?.draft??live_draft??draft).rows)")&&ws.includes('const export_rows=without_date('));
 const out=src('services/label_output.ts');
 assert.ok(/manufactured_enabled\?: boolean/.test(out));
});
