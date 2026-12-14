// 2026-12-10 최유진: 라벨 정확도 1단계 — 알레르기 구체 이름·FR 원재료 목록 강조(Contient 줄 없음)·AI 단독 알레르기 차단·한국어 이름 보완.
// 근거: EU 1169/2011 제21조·부속서 II, 집행위 알레르기 고시 2017/C 428/01, SFA 표시 가이드. 모의 제품·모의 AI 응답만 사용(실제 AI·브라우저 미검증).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request,apply_ai_result,deterministic_allergen_row,with_edited_emphasis} from '../services/ai_translation.ts';
import {fr_ingredient_emphasis_lines} from '../services/final_save_gate.ts';
import {find_term,local_name,allergen_term} from '../services/allergen_terms.ts';
import {allergen_group_of,allergen_listed} from '../services/allergen_review.ts';
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const ing=(name,en,allergens=[],status='confirmed')=>({name,name_en:en,origin:'국산',is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children:[],allergen_status:status});
// 구성품 1개, 원재료·교차접촉(해당 없음) 확인
const one=(ings)=>{const r=base();r.components=[r.components[0]];r.fields=r.fields.filter(f=>!f.component||f.component===r.components[0].name);r.components[0].ingredients=ings;
 for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});
 const cc=r.fields.find(x=>x.key.endsWith('.cross_contact'));Object.assign(cc,{status:'not_applicable',status_label:'해당 없음',usable:true,raw:null,value:null});
 return map_product(validate_product(resum(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
// 모의 AI: 원재료 이름을 주어진 번역으로, groups는 지정한 경로만
const ai_for=(p,c,names,groups={})=>{const q=build_ai_request(p,c);return {country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:'X',back_ko:t.source,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:'Comp',name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:names[i.path]??i.name,origin_text:null,back_ko:i.name,groups:groups[i.path]??[],uncertain:false,conflict:false,note:''}))}))};};
const bold=r=>(r.emphasis??[]).map(e=>r.text.slice(e.start,e.end));

test('한국어 등록 이름 → 분류·나라별 구체 이름(곡류·견과는 분류 이름만으로는 불가)',()=>{
 assert.equal(local_name('밀','fr'),'blé');assert.equal(local_name('밀','sg'),'wheat');assert.equal(local_name('호두','fr'),'noix');assert.equal(local_name('호두','sg'),'walnut');
 assert.equal(local_name('글루텐','fr'),null);assert.equal(local_name('견과류','sg'),null,'분류 이름만으로는 라벨 불가');
 assert.equal(local_name('알류','fr'),'œufs','알류는 부속서 II 이름으로 충분');
 for(const [ko,g] of [['오징어','mollusc'],['굴','mollusc'],['전복','mollusc'],['홍합','mollusc'],['조개류','mollusc'],['고등어','fish'],['아황산류','sulphite'],['메추리알','egg']])assert.equal(allergen_group_of(ko),g,ko);
 assert.equal(allergen_listed('mollusc','fr'),true);assert.equal(allergen_listed('mollusc','sg'),true,'2026-12-13 정정: SFA 안내서 Table 2가 SG (iv) 어류에 연체동물을 포함(SG에서는 어류로 묶음)');
 assert.equal(allergen_term('잣'),null,'잣은 EU 견과 8종 아님(비의무 처리는 기존 규칙)');
});
test('find_term: 대소문자·악센트·œ/oe·복수 s 무시, 낱말 경계',()=>{
 assert.deepEqual(find_term('Farine de BLE','blé'),[10,13]);assert.deepEqual(find_term('jaune d’oeufs','œufs'),[8,13]);assert.deepEqual(find_term('sauce soja','soja'),[6,10]);
 assert.equal(find_term('sojasauce','soja'),null,'낱말 경계');assert.equal(find_term('gochujang','blé'),null);
});
test('FR: 원재료 이름에 물질명이 있으면 그 낱말만 굵게, 없으면 "(blé, soja)"를 덧붙여 굵게 · 알레르기 줄에 Contient 없음',()=>{
 const p=one([ing('쌀가루','Rice flour'),ing('밀가루','Wheat flour',['밀']),ing('고추장','Gochujang',['밀','대두'])]);
 const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'fr','unit')),ai_for(p,'fr',{'1':'farine de riz','2':'farine de blé','3':'gochujang'}));
 const i=row(d,'ingredients');assert.equal(i.text,'Comp: farine de riz, farine de blé, gochujang (blé, soja)');
 assert.deepEqual(bold(i),['blé','blé','soja']);
 const a=row(d,'allergens');assert.equal(a.text,'');assert.ok(!/Contient/.test(a.text));
 assert.deepEqual(fr_ingredient_emphasis_lines(allergen_summary(p,'fr',null).direct,i,g=>g),[],'강조가 있으면 통과');
});
test('FR: 원재료 줄을 직접 고친 뒤에는 현 문구에 맞춰 등록명을 다시 강조하고 누락은 차단',()=>{
 const p=one([ing('밀가루','Wheat flour',['밀'])]);
 const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'fr','unit')),ai_for(p,'fr',{'1':'farine de blé'}));
 const edited=text=>row(with_edited_emphasis(p,edit_draft(d,'ingredients',text)),'ingredients');
 const lines=i=>fr_ingredient_emphasis_lines(allergen_summary(p,'fr',null).direct,i,g=>g);
 const good=edited('Comp: farine de blé tendre, amidon de BLÉ');
 assert.deepEqual(bold(good),['blé','BLÉ']);assert.deepEqual(lines(good),[]);
 const missing=edited('Comp: farine de riz');
 assert.deepEqual(bold(missing),[]);assert.match(lines(missing).join(),/blé/);
});
// 2026-12-13(담당자 결정): 원재료 줄 안 강조는 FR만, SG는 예전처럼 별도 Contains 줄.
test('SG: Contains 문구는 구체 이름(wheat, walnut) · 원재료 강조 없음',()=>{
 const p=one([ing('밀가루','Wheat flour',['밀']),ing('호두','Walnut',['호두'])]);
 const r=deterministic_allergen_row(p,'sg',{key:'allergens',title:'a',label_ko:'알레르기',text:'',meaning:null,status:'pending',reason:''});
 assert.equal(r.text,'Contains: wheat, walnut.');
});
test('글루텐·견과를 분류 이름으로만 등록하면 알레르기 확인 필요(구체 이름 요청)',()=>{
 for(const c of ['fr','sg']){
  const s=allergen_summary(one([ing('믹스넛','Mixed nuts',['견과류']),ing('밀가루','Flour',['글루텐'])]),c,null);
  assert.ok(s.issues.some(x=>x.includes('"견과류"')&&x.includes('구체 이름')),s.issues.join('|'));assert.ok(s.issues.some(x=>x.includes('"글루텐"')),c);
 }
 assert.ok(!allergen_summary(one([ing('밀가루','Flour',['밀'])]),'fr',null).issues.some(x=>x.includes('구체 이름')));
});
test('AI만 찾은 알레르기(제품 관리 미등록)는 알레르기 확인 필요 → 줄 보류',()=>{
 const p=one([ing('간장','Soy sauce',['대두'])]);
 const ai=ai_for(p,'fr',{'1':'sauce soja'},{'1':[{group:'gluten'}].map(x=>x.group)});
 ai.components[0].ingredients[0].groups=['soy','gluten'];
 const s=allergen_summary(p,'fr',ai);assert.ok(s.issues.some(x=>x.includes('AI가 찾은')&&x.includes('미등록')),s.issues.join('|'));
 assert.ok(!s.issues.some(x=>x.includes('AI가 찾은 대두')),'등록된 분류는 문제 아님');
 const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'fr','unit')),ai);assert.equal(row(d,'allergens').status,'pending');
});
