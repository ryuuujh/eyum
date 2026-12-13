// 2026-12-13: 싱가포르 식품규정 5(4)(ea) 원문 대조 — 표시 대상 과민반응 식품 8개 항목(코드 9개 그룹)이 라벨에 알레르기로 표시되는지 확인하는 검사.
// 모의 제품 응답만 사용한다(실제 DB·AI·제품 API 접근 없음). 아황산류 10 mg/kg 기준은 처리 방식 보류라 이 시험에서 다루지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {allergen_summary} from '../services/ai_translation.ts';
import {allergen_groups,allergen_listed,country_group,sg_hypersensitivity_groups,suspect_groups_in} from '../services/allergen_review.ts';
import {group_name} from '../services/allergen_terms.ts';
import {allergen_omission_details,final_save_blockers} from '../services/final_save_gate.ts';
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const ing=(name,name_en=null,allergens=[],children=[])=>({name,name_en,origin:null,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children});
const with_ing=(...items)=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});r.components[0].ingredients.push(...items);return map_product(validate_product(resummary(r)));};
const groups=(ko,en=null)=>suspect_groups_in(ko,en,'sg').map(s=>s.group).sort();
// 처리 방식 보류인 아황산류를 뺀 원문 항목 (i)~(vii)의 코드 그룹.
const checked=sg_hypersensitivity_groups.filter(g=>g!=='sulphite');

test('SG 표시 대상 그룹은 원문 5(4)(ea) 8개 항목((v)를 땅콩·대두로 나눈 9개 그룹)과 같고, 셀러리·겨자·참깨·루핀은 빠지며, 연체동물은 (iv) 어류로 묶인다',()=>{
 assert.deepEqual([...sg_hypersensitivity_groups].sort(),['crustacean','egg','fish','gluten','milk','peanut','soy','sulphite','tree_nut']);
 assert.deepEqual(allergen_groups.filter(g=>g!=='mollusc'&&allergen_listed(g,'sg')).sort(),[...sg_hypersensitivity_groups].sort(),'allergen_listed의 SG 판정과 원문 목록이 같다');
 for(const g of ['celery','mustard','sesame','lupin'])assert.equal(allergen_listed(g,'sg'),false,g);
 assert.equal(country_group('mollusc','sg'),'fish');assert.equal(country_group('mollusc','fr'),'mollusc');
});

test('SG Contains 검사: 등록·확인된 원문 목록 알레르기는 Contains 줄에 있어야 하고, 없거나 May contain으로만 적히면 사유가 나온다(그룹마다)',()=>{
 const label=g=>g;
 for(const g of checked){
  const direct=[{group:g,listed:true,sources:[{via:'registered',confirmed:true}]}];
  const name=group_name.sg[g];
  assert.deepEqual(allergen_omission_details(direct,`Contains: ${name}.`,label),[],`${g} 표시됨`);
  assert.deepEqual(allergen_omission_details(direct,'Contains: rice.',label).map(o=>o.reason),['omitted'],`${g} 누락`);
  assert.deepEqual(allergen_omission_details(direct,`May contain: ${name}.`,label).map(o=>o.reason),['not_direct'],`${g} 혼입 가능으로만 표시`);
 }
});

test('원재료 이름 검사(SG): 원문 (i)의 귀리·oats·밀, (vi)의 유당·lactose·버터·크림을 알레르기 확인 필요 후보로 잡는다',()=>{
 for(const [ko,en] of [['귀리',null],['볶은 귀리',null],['곡물 혼합','Oats'],['밀',null],['스펠트가루',null]])assert.deepEqual(groups(ko,en),['gluten'],`${ko}/${en}`);
 for(const [ko,en] of [['유당',null],['원료','Lactose'],['버터',null],['생크림',null],['원료','Butter'],['원료','Cream']])assert.deepEqual(groups(ko,en),['milk'],`${ko}/${en}`);
 assert.deepEqual(groups('귀리우유','Oat milk'),['gluten'],'귀리우유는 우유가 아니지만 귀리 후보');
});

test('원재료 이름 검사(SG): 우유가 아닌 크림·버터와 한 글자 "밀"이 들어간 다른 낱말은 후보로 잡지 않는다',()=>{
 for(const [ko,en] of [['식물성크림','Vegetable cream'],['코코넛크림','Coconut cream'],['코코아버터','Cocoa butter'],['시어버터',null],['주석영','Cream of tartar']])assert.deepEqual(groups(ko,en),[],`${ko}/${en}`);
 assert.deepEqual(groups('땅콩버터','Peanut butter'),['peanut'],'땅콩버터는 땅콩만');
 for(const ko of ['메밀','밀봉 포장재','정밀 여과수'])assert.deepEqual(groups(ko),[],ko);
});

test('원재료 이름에만 원문 목록 식품이 있고 등록이 없으면 SG 최종 저장이 막힌다(귀리·유당)',()=>{
 for(const name of ['귀리','유당']){
  const lines=allergen_summary(with_ing(ing(name)),'sg',null).suspicions.filter(x=>x.includes(` · ${name}:`));
  assert.equal(lines.length,1,name);
  const blockers=final_save_blockers({missing_inputs:[],result:{action:[],allergen_held:false},allergen_suspicions:lines});
  assert.ok(blockers.some(b=>b.id==='allergen_suspected'),`${name} 최종 저장 차단`);
 }
});

test('SFA 안내서 Table 2: SG에서 연체동물(오징어·굴·바지락)은 어류로 표시 대상이고, 알류·우유·견과 설명의 메추리알·산양유·브라질너트도 후보로 잡는다',()=>{
 for(const [ko,g] of [['오징어','fish'],['굴','fish'],['바지락','fish'],['메추리알','egg'],['오리알','egg'],['산양유','milk'],['브라질너트','tree_nut']])assert.deepEqual(groups(ko),[g],ko);
 assert.deepEqual(groups('고등어 오징어 볶음'),['fish'],'어류·연체동물이 함께 있어도 어류 한 번');
 const summary=allergen_summary(with_ing(ing('오징어',null,['오징어'])),'sg',null);
 const fish=summary.direct.filter(g=>g.group==='fish'&&g.sources.some(s=>s.raw==='오징어'));
 assert.equal(fish.length,1,'등록된 오징어는 SG에서 어류 분류');assert.ok(!summary.direct.some(g=>g.group==='mollusc'),'SG에 연체동물 분류 없음');
 const direct=[{group:'fish',listed:true,sources:[{via:'registered',confirmed:true}]}];
 assert.deepEqual(allergen_omission_details(direct,'Contains: squid.',g=>g,'sg'),[],'SG: Contains: squid는 어류 표시로 인정');
 assert.deepEqual(allergen_omission_details(direct,'Contains: soybean.',g=>g,'sg').map(o=>o.reason),['omitted'],'등록된 오징어가 Contains에 없으면 사유');
 const lines=allergen_summary(with_ing(ing('오징어')),'sg',null).suspicions.filter(x=>x.includes(' · 오징어:'));
 assert.equal(lines.length,1,'원재료 이름에만 오징어가 있으면 SG에서도 확인 필요');assert.ok(lines[0].includes('어류'),'안내는 어류');
});

test('Contains 검사는 생성기가 쓰는 구체 이름(mackerel·oyster·lobster·Brazil nut)도 그 분류의 직접 함유로 본다',()=>{
 for(const [g,name] of [['fish','mackerel'],['mollusc','oyster'],['mollusc','squid'],['crustacean','lobster'],['tree_nut','Brazil nut'],['egg','quail egg']]){
  const direct=[{group:g,listed:true,sources:[{via:'registered',confirmed:true}]}];
  assert.deepEqual(allergen_omission_details(direct,`Contains: ${name}.`,x=>x),[],`${g}: ${name}`);
 }
});
