// 12/9: 제조일·로트 번호는 기본이 "입력 안 함"(회색·입력 불가)이고 [직접 입력]을 체크하면 수동 입력. 소재국 입력칸 제거.
// 모의 제품만 사용(브라우저 화면은 검증하지 않음 — 소스 문자열 검사는 화면 연결 확인용).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demo_product} from './helpers/work_fixture.mjs';
import {initial_production,empty_production,required_missing,expiry_is_manual} from '../services/workspace_state.ts';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const css=readFileSync(new URL('../../../app/labels/labels.module.css',import.meta.url),'utf8');
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k}: 새 생산분은 제조일·로트가 입력 안 함(잠김)이며 필수가 아니고, 체크하면 다시 필수가 된다`,()=>{
 const p=demo_product(),init=initial_production(p,c,k);
 assert.equal(init.manufactured_enabled,false);assert.equal(init.lot_enabled,false);
 const none=required_missing(init,'12개월',true);
 assert.ok(!none.includes('제조일')&&!none.includes('로트 번호'),none.join(','));
 assert.ok(none.includes('기한'),'제조일이 없으면 기한은 직접 입력');assert.equal(expiry_is_manual(init,'12개월'),true);
 const on=required_missing({...init,manufactured_enabled:true,lot_enabled:true},'12개월',true);
 assert.ok(on.includes('제조일')&&on.includes('로트 번호'),on.join(','));
 // 예전 저장본 호환: empty_production(칸 없음 = 입력함) 의미는 그대로
 const legacy=empty_production(p,c,k);assert.equal(legacy.manufactured_enabled,undefined);assert.ok(required_missing(legacy,'12개월',true).includes('제조일'));
});
test('화면 연결: 새 생산분·입력 초기화는 initial_production, 2026-12-11 회색 잠금 없음, 소재국 입력칸은 없음(값은 기본값으로 내부 검증에만)',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('carried_context??initial_production(selected,country_code,pack)')&&ws.includes('ensure_ids(initial_production(selected,country_code,pack))'));
 assert.ok(!css.includes('.checked_field input:disabled'),'2026-12-11 담당자 요청: 회색으로 채우지 않음');
 const form=src('components/production_form.tsx');assert.ok(!form.includes('CountryInput')&&!form.includes('소재국<'));
});
