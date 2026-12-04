// 12/3 PM 결정: 실제 기한 = 제조일 + 제품 관리 기한(기간) − 1일 자동 계산. 기간을 못 읽으면 직접 입력값 유지.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,parse_period,auto_expiry,with_auto_expiry,period_note,restored_area} from '../services/workspace_state.ts';
import {review_production} from '../services/label_output.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});

test('기간 문구 읽기',()=>{
 assert.deepEqual(parse_period('12개월'),{n:12,unit:'month'});
 assert.deepEqual(parse_period('제조일로부터 18개월'),{n:18,unit:'month'});
 assert.deepEqual(parse_period('1년'),{n:1,unit:'year'});
 assert.deepEqual(parse_period('365일'),{n:365,unit:'day'});
 assert.deepEqual(parse_period('24 months'),{n:24,unit:'month'});
 for(const bad of [null,undefined,'',12,'냉동 보관','12개월 또는 18개월','0개월','12'])assert.equal(parse_period(bad),null,String(bad));
});
test('제조일 + 기간 − 1일',()=>{
 assert.equal(auto_expiry('2026-11-01','12개월'),'2027-10-31');
 assert.equal(auto_expiry('2026-01-31','1개월'),'2026-02-27');
 assert.equal(auto_expiry('2024-02-29','1년'),'2025-02-27');
 assert.equal(auto_expiry('2026-11-01','30일'),'2026-11-30');
 assert.equal(auto_expiry('2026-02-30','12개월'),null);
 assert.equal(auto_expiry('','12개월'),null);
 assert.equal(auto_expiry('2026-11-01','미정'),null);
});
test('기간을 읽으면 기한 입력값을 자동 계산값으로 맞춤',()=>{
 const p=product();
 const base={...empty_production(p,'fr','unit'),manufactured_at:entry('2026-11-01'),expiry_at:entry('2030-01-01')};
 assert.deepEqual(with_auto_expiry(base,'12개월').expiry_at,{value:'2027-10-31',confirmed:true});
 const no_date={...base,manufactured_at:entry('',false)};
 assert.deepEqual(with_auto_expiry(no_date,'12개월').expiry_at,{value:'',confirmed:false});
 const same=with_auto_expiry(base,'12개월');
 assert.equal(with_auto_expiry(same,'12개월'),same);
});
test('기간을 못 읽으면 직접 입력값 유지',()=>{
 const p=product();
 const base={...empty_production(p,'sg','unit'),manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01')};
 assert.equal(with_auto_expiry(base,null),base);
 assert.equal(with_auto_expiry(base,'12개월 또는 18개월'),base);
});
test('자동 계산값도 기존 생산분 검토(날짜 형식·순서·기한 유형)를 그대로 거침',()=>{
 const p=product();p.date_type='품질유지기한';
 const input=with_auto_expiry({...empty_production(p,'sg','unit'),batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),date_type:'best_before',lot:entry('L-1')},'12개월');
 assert.match(review_production(p,'sg','unit',input).values.expiry_date,/31\/10\/2027/);
});

// ───── 12/4 PR #26 의견 1: 부분 일치 금지, 모호한 기한은 직접 입력 ─────
test('기한 기간: 명확한 양의 정수+단위만 인식, 소수·범위·복합·개봉 후는 인식 안 함(부분 일치 금지)',()=>{
 for(const ok of ['12개월','12개월간','제조일로부터 18개월','제조일부터 2년 이내','365일','24 months','1 year'])assert.ok(parse_period(ok),ok);
 for(const bad of ['1.5년','0.5년','1.5 years','2.5개월','6~12개월','6-12개월','6개월~1년','1년 6개월','12개월 또는 18개월','개봉 후 3개월','개봉 후 12개월','제조일로부터 12개월 (개봉 후 3개월)','약 12개월','12개월 이상','3650일 초과','-12개월','1,5년'])assert.equal(parse_period(bad),null,bad);
 assert.deepEqual(parse_period('1.5년'),null);
});
test('제조일 2026-12-01 + 1.5년은 2031-11-30으로 계산하지 않고 null, 5년은 그대로 2031-11-30',()=>{
 assert.equal(auto_expiry('2026-12-01','1.5년'),null);
 assert.equal(auto_expiry('2026-12-01','5년'),'2031-11-30');
 assert.equal(auto_expiry('2026-12-01','개봉 후 5년'),null);
});
test('기한 계산 경계: 월말·윤년·연도 전환·잘못된 날짜',()=>{
 assert.equal(auto_expiry('2026-12-31','1개월'),'2027-01-30');
 assert.equal(auto_expiry('2026-08-31','6개월'),'2027-02-27');
 assert.equal(auto_expiry('2024-02-29','12개월'),'2025-02-27');
 assert.equal(auto_expiry('2023-02-28','12개월'),'2024-02-27');
 assert.equal(auto_expiry('2026-12-31','1일'),'2026-12-31');
 for(const bad of ['2026-13-01','2026-02-29','2026-00-10','20261201','2026-12-1','abc'])assert.equal(auto_expiry(bad,'12개월'),null,bad);
});
test('모호한 기한은 자동 계산하지 않고 직접 입력값을 그대로 둠 + 사유 안내에 원문 보존',()=>{
 const base={...empty_production(product(),'fr','unit'),manufactured_at:{value:'2026-12-01',confirmed:true},expiry_at:{value:'2030-01-01',confirmed:true}};
 for(const bad of ['1.5년','개봉 후 3개월','6~12개월'])assert.equal(with_auto_expiry(base,bad),base,bad);
 assert.equal(period_note('12개월'),null);
 assert.match(period_note('1.5년'),/“1\.5년”.*모호.*직접/);
 assert.match(period_note(null),/기한\(기간\)이 없어/);
 assert.ok(period_note('가'.repeat(60)).includes('…'),'긴 원문은 잘라 보여 줌');
});
test('저장본 부착 면적 복원: 저장 때 값이 있으면 그 값, 비어 있었으면 빈칸(기본값으로 채우지 않음)',()=>{
 assert.deepEqual(restored_area({width_mm:90,height_mm:60}),{w:'90',h:'60'});
 assert.deepEqual(restored_area(null),{w:'',h:''});
 assert.deepEqual(restored_area(undefined),{w:'',h:''});
});
test('저장본 부착 면적: 저장 당시 입력칸 값(빈칸 포함)이 출력 치수보다 우선, 예전 저장본은 출력 치수만',()=>{
 assert.deepEqual(restored_area({width_mm:90,height_mm:60},{w:'',h:''}),{w:'',h:''},'저장 때 빈칸이면 제품 기본 치수로 채우지 않음');
 assert.deepEqual(restored_area({width_mm:90,height_mm:60},{w:'95',h:'61'}),{w:'95',h:'61'});
 assert.deepEqual(restored_area({width_mm:90,height_mm:60},undefined),{w:'90',h:'60'},'area_input 없는 예전 저장본');
});
