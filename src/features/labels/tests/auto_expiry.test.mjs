// 12/3 PM 결정: 실제 기한 = 제조일 + 제품 관리 기한(기간) − 1일 자동 계산. 기간을 못 읽으면 직접 입력값 유지.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {empty_production,parse_period,auto_expiry,with_auto_expiry} from '../services/workspace_state.ts';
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
