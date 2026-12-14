import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {empty_production,empty_party,change_entry,change_batch,draft_stale,edit_review} from '../services/workspace_state.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 생산분 입력 초기값 격리`,()=>{const p=product(),v=empty_production(p,c,k);assert.equal(v.country,c);assert.equal(v.pack,k);assert.equal(v.product_id,p.source.item_id);assert.equal(v.batch_id,'');assert.equal(v.export_id,'');assert.equal(v.expiry_at.confirmed,false);assert.equal(v.operator,null);assert.equal(v.manufacturer,null);});
test('직접 입력 변경 시 기존 확인 상태 무효화',()=>{const a={value:'old',confirmed:true};assert.deepEqual(change_entry(a,'new'),{value:'new',confirmed:false});assert.equal(change_entry(a,'old'),a);assert.equal(a.confirmed,true);});
test('사업자 초기화 값은 독립적이고 확인되지 않음',()=>{const a=empty_party(),b=empty_party();a.name.value='demo';assert.equal(b.name.value,'');assert.equal(a.address.value,'');assert.equal(a.name.confirmed,false);});
test('제품 및 생산분 변경 시 이전 출력 모델 차단',()=>{const d=generate_draft(product(),'fr','unit');assert.equal(draft_stale(d,d.source_signature),false);assert.equal(draft_stale(d,'different'),true);assert.equal(draft_stale(d,d.source_signature,'different'),true);});
test('기초 재검사에서 빈 문구와 수정 문구를 분리하고 승인하지 않음',()=>{const d=edit_draft(generate_draft(product(),'sg','unit'),'lot','  '),r=edit_review(d);assert.ok(r.empty.includes('LOT'));assert.ok(r.edited.includes('LOT'));assert.equal(r.legal_approval,false);});

for(const country of ['fr','sg'])for(const pack of ['unit','outer'])test(`${country} ${pack} A→B→A 생산분 확인값 재사용 금지`,()=>{const p=product();const a={...empty_production(p,country,pack),batch_id:'A',export_id:'EX',lot:{value:'LOT-A',confirmed:true},manufactured_at:{value:'2026-01-01',confirmed:true},expiry_at:{value:'2026-12-31',confirmed:true},date_type:'best_before'};const b=change_batch(a,'B');for(const v of [b,change_batch(b,'A')]){for(const k of ['lot','manufactured_at','expiry_at'])assert.deepEqual(v[k],{value:'',confirmed:false});assert.equal(v.date_type,null);assert.equal(v.export_id,'EX');}assert.equal(a.lot.value,'LOT-A');assert.equal(change_batch(a,'A'),a);});
