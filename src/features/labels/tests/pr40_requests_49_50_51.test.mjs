// 12/9 PR #40 수정 요청(채주현 12/8 21:38) 3건: 49(원재료 알레르기 의심 시 최종 저장 차단) · 50(AI 없이 SG 영문 원재료 후보) · 51(액상 100 mL 영양표).
// 모의 제품 응답·모의 AI 응답·모의 저장소만 사용한다. ★ 실제 AI·실제 DB·브라우저·PDF·실제 제품 API는 검증하지 않았다. 소스 문자열 검사는 화면 연결 확인용이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product,english_ingredient_candidate} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request,apply_ai_result} from '../services/ai_translation.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
import {row_untranslated,row_parts,row_tip} from '../services/meaning_display.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {run_save} from '../services/save_session.ts';
import {work_status} from '../home_work_items.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const conf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:typeof v==='string'?v:JSON.stringify(v),status:'confirmed',status_label:'확인됨',usable:true});};
const ing=(name,en,allergens=[],children=[],origin='국산')=>({name,name_en:en,origin,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children});
const mk=mut=>{const r=base();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resum(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const NOW=new Date('2026-12-09T01:00:00Z');
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];
const fresh=(p,c,k='unit')=>fill_from_product(p,generate_draft(p,c,k));

// ───── 49: 원재료 알레르기 의심 → 최종 저장 차단 ─────
const suspect_product=(mut)=>mk(r=>{r.components[0].ingredients=[ing('건어묵','Dried fish cake'),ing('건새우','Dried shrimp'),{...ing('간장','Soy sauce',['대두','밀']),allergen_status:'confirmed'}];r.components.slice(1).forEach(c=>{c.ingredients=[];});mut?.(r);});
// 12/9 합의 반영: 의심은 원재료의 allergen_status가 confirmed·not_applicable일 때만 풀린다(등록 allergens만으로는 풀리지 않음). 간장은 confirmed, 다른 구성품은 비워 구성품 1개만 본다.
const gate=(p,c,text='Contains soybean and wheat. May contain shrimp.',ai=null)=>{
 const s=allergen_summary(p,c,ai);const rows=fresh(p,c).rows.map(r=>r.key==='allergens'?{...r,text,status:'edited',source_fill:undefined,ai:undefined}:r.key==='precaution'?{...r,text:'',status:'pending',source_fill:undefined}:{...r,text:r.text||'x',status:'edited',source_fill:undefined,ai:undefined});
 const rr=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],allergen_issues:[...s.issues,...s.suspicions],pack:'unit'});
 return {s,blockers:final_save_blockers({missing_inputs:[],result:rr,allergen_suspicions:s.unresolved})};
};
test('49 채주현 씨 사례(건어묵·건새우 + "Contains soybean and wheat. May contain shrimp.")는 수정 전에는 의심이 남아도 최종 저장되고, 이제는 차단된다(FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of COMBOS){
  const p=suspect_product(),{s,blockers}=gate(p,c);
  assert.equal(s.unresolved.length,2,`${c}/${k} 의심 2건`);assert.ok(s.unresolved.some(x=>x.includes('건어묵'))&&s.unresolved.some(x=>x.includes('건새우')));
  const b=blockers.find(x=>x.id==='allergen_suspected');assert.ok(b,`${c}/${k} 차단`);assert.ok(b.title.includes('제품 관리')&&b.title.includes('등록')&&b.title.includes('해당 없음'),'제품 관리에서 무엇을 확인해야 하는지 안내');assert.equal(b.lines.length,2);
  // 수정 전 동작(의심을 넘기지 않는 이전 호출)은 차단 사유가 없었다
  assert.deepEqual(gate(p,c).blockers.filter(x=>x.id!=='allergen_suspected'),[],'나머지는 문제 없음 → 의심이 유일한 차단 사유');
 }
});
test('49 라벨 문구·AI 후보·교차접촉 등록으로는 의심이 풀리지 않는다: 어떤 문구(Contains/May contain/직접 수정)여도 같고, 직접 함유와 교차접촉을 구분한다',()=>{
 const p=suspect_product();
 for(const text of ['Contains soybean and wheat. May contain shrimp.','Contains: fish, shrimp, soybean, wheat.','May contain fish and shrimp.','Contains shrimp.','No shrimp. No fish.','Sans crevettes.','']){
  const {blockers}=gate(p,'sg',text);assert.ok(blockers.some(x=>x.id==='allergen_suspected'),`문구: ${text}`);
 }
 // 교차접촉 등록(확인됨)은 직접 함유 확인의 대체가 아니다
 const cross=suspect_product(r=>conf(r,'component.'+r.components[0].name+'.cross_contact','같은 시설에서 새우 사용'));
 assert.equal(allergen_summary(cross,'sg',null).unresolved.length,2);
 // "해당 없음"으로 확인된 교차접촉은 직접 함유 의심을 풀지 않는다(교차접촉만의 표현)
 const na=suspect_product(r=>{const f=r.fields.find(x=>x.key==='component.'+r.components[0].name+'.cross_contact');Object.assign(f,{raw:null,value:null,status:'not_applicable',status_label:'해당 없음',usable:true});});
 assert.equal(allergen_summary(na,'sg',null).unresolved.length,2);
 // AI 후보(확인된 응답)는 화면의 중복 경고는 없애도 "확정된 알레르기 사실"이 아니므로 최종 저장 차단은 풀지 않는다
 const q=build_ai_request(p,'sg'),ai={country:'sg',model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:[],components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:'C',name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:'n',origin_text:null,back_ko:i.name,groups:/어묵/.test(i.name)?['fish']:/새우/.test(i.name)?['crustacean']:[],uncertain:false,conflict:false,note:''}))}))};
 const s=allergen_summary(p,'sg',ai);assert.equal(s.suspicions.length,2,'12/9 변경: 화면 의심은 최종 저장 차단 사유를 항상 포함');assert.equal(s.unresolved.length,2,'최종 저장 차단은 유지');
});
test('49 제품 관리가 원재료 allergen_status를 confirmed·not_applicable로 줘야 풀린다(최신 원자료로 재평가): 해당 원재료만 해소하고, 등록 allergens만으로는 풀리지 않으며, 다른 구성품·미확인 값은 풀지 않는다',()=>{
 // 12/9 변경(채주현 합의): 이전에는 같은 원재료에 같은 분류 등록이 있으면 풀렸지만, 합의는 allergen_status가 confirmed·not_applicable일 때만 풀리는 것이다.
 const reg=suspect_product(r=>{r.components[0].ingredients[0].allergens=['어류'];r.components[0].ingredients[1].allergens=['갑각류'];});assert.equal(allergen_summary(reg,'sg',null).unresolved.length,2,'등록만으로는 의심 유지(상태 칸 없음)');
 const set=(st0,st1)=>suspect_product(r=>{r.components[0].ingredients[0].allergen_status=st0;r.components[0].ingredients[1].allergen_status=st1;});
 const one=set('confirmed','needs_check');assert.equal(allergen_summary(one,'sg',null).unresolved.length,1,'어묵만 confirmed → 새우 의심은 남음');assert.ok(allergen_summary(one,'sg',null).unresolved[0].includes('건새우'));
 const both=set('confirmed','not_applicable');
 for(const c of ['fr','sg']){const {s,blockers}=gate(both,c,'Contains: fish, crustacean, soy, wheat.');assert.equal(s.unresolved.length,0);assert.ok(!blockers.some(x=>x.id==='allergen_suspected'),`${c} 상태 확인 완료 → 의심 해소`);}
 // 다른 구성품의 상태는 이 구성품 의심을 풀지 않는다
 const other=suspect_product(r=>{r.components[1].ingredients=[{...ing('건어묵','Dried fish cake',['어류']),allergen_status:'confirmed'}];});assert.equal(allergen_summary(other,'sg',null).unresolved.length,2);
 // 구성품 원재료 미확인은 별도 원자료 검증이다(allergen_status 판정에 추가 조건을 두지 않음 — 합의에 없는 조건 제거)
 const unconfirmed=suspect_product(r=>{r.components[0].ingredients[0].allergen_status='confirmed';r.components[0].ingredients[1].allergen_status='confirmed';const f=r.fields.find(x=>x.key==='component.'+r.components[0].name+'.ingredients');Object.assign(f,{status:'needs_check',status_label:'확인 필요',usable:false});});
 assert.equal(allergen_summary(unconfirmed,'sg',null).unresolved.length,0,'allergen_status가 confirmed면 풀림');assert.ok(unconfirmed.review_reasons.includes(`${unconfirmed.components[0].name}: 원재료 확인 필요`),'구성품 미확인은 별도 검증으로 남음');
 const sesame=mk(r=>{r.components[0].ingredients=[ing('참기름','Sesame oil')];r.components.slice(1).forEach(c=>{c.ingredients=[];});});assert.equal(allergen_summary(sesame,'sg',null).unresolved.length,0,'SG 표시 목록 밖(참깨)은 의심 아님');assert.equal(allergen_summary(sesame,'fr',null).unresolved.length,1,'FR은 의심');
});
test('49 임시저장은 유지되고 최종 저장만 막히며 저장소·HOME 완료 경로를 호출하지 않는다. 저장본 복원 뒤에도 같은 원자료로 다시 막힌다(모의 저장소)',async()=>{
 const p=suspect_product(),a=ctx(p,'sg','unit'),db=create_fake_db(),repo=supabase_work_repository(db.client('u1'),'u1');let calls=0;
 const args=over=>({repo,in_flight:new Set(),versions:{},loads:{},key:a.original.key,state:'temp',info:{...info,reviewer:'확인자'},base:a.original,output:a.output(),now:NOW,area_input:undefined,base_link:null,...over});
 const {s}=gate(p,'sg');const reasons=()=>final_save_blockers({missing_inputs:[],result:label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]}),allergen_suspicions:s.unresolved}).map(b=>b.title);
 const temp=await run_save(args({final_blockers:reasons}));assert.equal(temp.kind,'saved','임시저장 허용');assert.equal(db.label_works.filter(x=>x.state==='temp').length,1);
 db.inject=async()=>{calls++;return null;};const fin=await run_save(args({state:'final',base_link:temp.link,final_blockers:reasons}));
 assert.equal(fin.kind,'blocked');assert.equal(calls,0,'저장소 미호출');db.inject=null;assert.equal(db.label_works.filter(x=>x.state==='final').length,0,'최종 저장 행 없음 → HOME 완료 아님');
 assert.equal(work_status('temp'),'in_progress');assert.equal(work_status('final'),'completed','HOME 완료는 최종 저장 행에만 근거(기존 연동 경로)');
 const m=new Map(),local=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));const sv=await local.save('temp',info,a.original,a.output(),NOW,undefined,null);assert.equal(sv.ok,true);
 await local.open(sv.work.id);assert.equal(allergen_summary(p,'sg',null).unresolved.length,2,'복원 뒤에도 저장본이 아니라 최신 제품 원자료로 재평가');
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes('allergen_summary(selected,country_code,ai_result).unresolved')&&ws.includes('allergen_omissions,untranslated_rows,allergen_suspicions,source_conflicts,nutrition_required}'),'화면 연결(소스 검사)');
});
test('49 기존 정책 유지: 다른 알레르기 확인 필요(교차접촉 미확인 등)는 여전히 최종 저장을 막지 않고, 의심 후보가 없으면 차단 사유가 없다',()=>{
 const clean=mk(r=>{r.components[0].ingredients=[ing('쌀가루','Rice flour')];});const {s,blockers}=gate(clean,'sg','Contains: sesame.');assert.equal(s.unresolved.length,0);assert.ok(!blockers.some(x=>x.id==='allergen_suspected'));
 const rr=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],allergen_issues:['교차접촉 미확인']});assert.deepEqual(final_save_blockers({missing_inputs:[],result:rr,allergen_suspicions:[]}),[]);
});

// ───── 50: AI 없이 SG 영문 원재료 후보 ─────
const names=[['쌀가루','Rice flour'],['정제수','Water'],['소금','Salt'],['토마토 퓌레','Tomato puree'],['설탕','Sugar'],['양파 분말','Onion powder'],['마늘 분말','Garlic powder'],['고춧가루','Chili powder'],['간장','Soy sauce'],['참기름','Sesame oil'],['대파','Green onion']];
const eleven=(mut)=>mk(r=>{r.components[0].ingredients=names.slice(0,4).map(([a,b])=>ing(a,b));r.components[1].ingredients=names.slice(4,8).map(([a,b])=>ing(a,b));r.components[2].ingredients=names.slice(8).map(([a,b])=>ing(a,b));mut?.(r);});
test('50 SG: 원재료 11개 모두 유효한 등록 영문명이면 AI 없이도(공유 DB·AI 꺼짐 환경 모의) 영문명으로 원재료 후보를 만들고 순서·구성품·원산지를 보존하며, 번역 완료로 처리하지 않는다(개별포장·외박스)',()=>{
 for(const k of ['unit','outer']){
  const p=eleven(),d=fresh(p,'sg',k),r=row(d,'ingredients');
  // 12/9 규칙 변경(박진혁): 원재료 원산지 "(국산)"은 한국산이므로 영문 후보에는 "(Korea)"로 쓴다(canonical_origin). 등록 한국어 원산지 문구만 바뀌고 순서·구성품·영문명은 그대로.
  assert.equal(r.text,'조랭이떡: Rice flour (Korea), Water (Korea), Salt (Korea), Tomato puree (Korea) / 대파 참깨 고명: Sugar (Korea), Onion powder (Korea), Garlic powder (Korea), Chili powder (Korea) / 사과 고추 소스: Soy sauce (Korea), Sesame oil (Korea), Green onion (Korea)',k);
  assert.equal(r.status,'pending');assert.equal(r.source_fill.translate,true);assert.ok(r.reason.includes('AI 없이')&&r.reason.includes('번역 필요'));
  assert.equal(row_untranslated(r,'sg'),true,'구성품명·원산지가 한국어라 번역 필요(번역 완료 아님)');
  const parts=row_parts(r);assert.ok(parts,'조각 뜻');assert.equal(parts.length,3+11+11);
  assert.ok(parts.some(x=>r.text.slice(x.start,x.end)==='Rice flour'&&x.ko==='쌀가루'+String.fromCharCode(10)+'(제품 관리 등록 한국어명)'),'등록 영문명 ↔ 등록 한국어명(AI 검증 아님)');
  assert.ok(parts.filter(x=>x.ko.includes('AI')).length===0,'AI 검증 완료로 표시하지 않음');assert.ok(parts.some(x=>x.ko==='조랭이떡'&&r.text.slice(x.start,x.end)==='조랭이떡'),'구성품명 조각(번역 필요)');
  assert.ok(row_tip({...r,parts:undefined,parts_for:undefined}).includes('제품 관리 등록값'),'줄 전체 툴팁은 등록 한국어(참고)');
  // 요청·AI 결과 없이 만들어짐: 같은 초안에 AI 결과가 없어도 apply_ai_result(null)은 변화 없음
  assert.strictEqual(apply_ai_result(p,d,null),d);
  const gate_rows=final_save_blockers({missing_inputs:[],result:label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]}),untranslated_rows:['원재료']});assert.ok(gate_rows.some(b=>b.id==='untranslated'),'최종 저장은 번역 전까지 차단');
 }
});
test('50 후보를 만들지 않는 경우: 일부 영문명 누락·공란·한국어/프랑스어/악센트·너무 짧음·원재료 미확인·하위 원재료 누락. FR은 SG 영어 우선 규칙을 적용받지 않는다',()=>{
 const bad=(en)=>english_ingredient_candidate(mk(r=>{r.components[0].ingredients=names.slice(0,4).map(([a,b])=>ing(a,b));r.components[0].ingredients[1].name_en=en;}));
 for(const v of [null,'','   ','정제수','Eau de source','Café','x','12'])assert.equal(bad(v),null,JSON.stringify(v));
 assert.ok(bad('Water'),'유효하면 후보');
 assert.equal(english_ingredient_candidate(mk(r=>{r.components[0].ingredients=[ing('쌀가루','Rice flour',[],[ing('쌀 전분',null)])];})),null,'하위 원재료에 영문명이 없으면 후보 없음');
 const nested=english_ingredient_candidate(mk(r=>{r.components[0].ingredients=[ing('쌀가루','Rice flour',[],[ing('쌀 전분','Rice starch')])];}));assert.ok(nested&&nested.text.includes('Rice flour (Korea) [Rice starch (Korea)]'),'복합 원재료(하위까지 모두 유효)');
 // 원재료 미확인 구성품(사용 불가 상태) → 후보 없음, 기존 동작(빈 줄 유지)
 const un=eleven(r=>{const f=r.fields.find(x=>x.key==='component.'+r.components[2].name+'.ingredients');Object.assign(f,{status:'needs_check',status_label:'확인 필요',usable:false});});
 assert.equal(english_ingredient_candidate(un),null);assert.equal(row(fresh(un,'sg'),'ingredients').text,'');
 // 일부 누락: 기존 한국어 원문 + 번역 필요(전체를 영어 완성으로 보지 않음)
 const partial=eleven(r=>{r.components[1].ingredients[2].name_en=null;});const pr=row(fresh(partial,'sg'),'ingredients');assert.ok(pr.text.startsWith('조랭이떡: 쌀가루(국산)')&&!pr.text.includes('Rice flour')&&pr.source_fill.translate);
 // FR: SG 영어 우선 규칙 미적용(기존 한국어 원문 + 번역 필요)
 const fr=row(fresh(eleven(),'fr'),'ingredients');assert.ok(fr.text.startsWith('조랭이떡: 쌀가루(국산)')&&!/Rice|Water/.test(fr.text)&&fr.source_fill.language==='ko'&&fr.source_fill.translate);
 // 직접 수정·저장된 줄은 덮지 않는다
 const edited=edit_draft(generate_draft(eleven(),'sg','unit'),'ingredients','My list');assert.equal(row(fill_from_product(eleven(),edited),'ingredients').text,'My list');
});
test('50 다른 정보 보존·AI와의 관계: 알레르기 등록값은 영문 후보와 무관하게 그대로이고, 나중에 AI 결과가 오면 기존 AI 합성으로 대체되며(영문명 유지), 원산지·알레르기 원문은 지워지지 않는다',()=>{
 const p=eleven(r=>{r.components[2].ingredients[0].allergens=['대두','밀'];});const d=fresh(p,'sg');
 const q=build_ai_request(p,'sg'),ai={country:'sg',model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:'Store in a cool dry place.',back_ko:t.source,uncertain:false,conflict:false,note:''})),components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:'Comp-'+x.ref,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:'AI-'+i.path,origin_text:i.origin?'Domestic':null,back_ko:'역-'+i.name,groups:[],uncertain:false,conflict:false,note:''}))}))};
 const after=apply_ai_result(p,d,ai),r=row(after,'ingredients');/*2026-12-10(2단계): SG 원재료 목록에 등록 알레르기 이름(식품규정 5(4)(b)(vii)) — Soy sauce에 soy는 이미 있고 wheat만 덧붙음*/assert.ok(r.text.includes('Soy sauce (wheat) (Domestic)')&&r.text.includes('Comp-')&&!/[가-힣]/.test(r.text),'AI가 오면 구성품명·원산지까지 영어로, 원재료는 등록 영문명 유지');assert.equal(row_untranslated(r,'sg'),false);
 const same=fresh(eleven(),'sg');assert.equal(row(d,'allergens').text,'','2026-12-13: 직접 함유 알레르기는 원재료 줄 안에서 굵게·밑줄로만 표시하고 별도 Contains 줄은 두지 않음');const ing_row=row(d,'ingredients'),em=(ing_row.emphasis??[]).map(e=>ing_row.text.slice(e.start,e.end));assert.ok(ing_row.text.includes('Soy sauce (wheat)'),'등록 알레르기 이름이 영문명에 없으면 덧붙임(상태 칸 없음 = 알레르기 요약과 같은 기준)');assert.deepEqual(em,['Soy','wheat'],'원재료 줄 안의 알레르기 이름만 굵게·밑줄');assert.equal(row(same,'allergens').text,'','등록이 없으면 비어 있음(후보가 알레르기를 만들어 내지 않음)');
});

// ───── 51: 액상 100 mL 영양표 ─────
const V={kcal:120,sodium_mg:80,carb_g:20,sugar_g:10,fat_g:4,sat_fat_g:1.5,trans_fat_g:0,cholesterol_mg:0,protein_g:3,fiber_g:1};
const liquid=(mut)=>mk(r=>{
 conf(r,'product.net_content_value',{value:0.5,unit:'L'});r.packs.unit.net_content=0.5;r.packs.unit.net_unit='L';
 const amts=[200,200,100];r.components.forEach((c,i)=>{c.unit='mL';c.amount=amts[i];c.quantity=1;c.nutrition.basis='100mL';c.nutrition.values={...V};});
 const t={};for(const k of Object.keys(V))t[k]=Math.round(V[k]*5*100)/100;
 r.nutrition={total:t,perServing:t,per100g:null,totalWeightG:null,heldReasons:['시연용 소스 한 포 실중량이 없어 100g당 계산 보류.'],eu:null};
 for(const f of r.fields.filter(x=>x.key.endsWith('.nutrition_source')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);});
test('51 0.5 L 완제품 / 100 mL 영양정보: 수정 전에는 머리가 "100 g"이고 값이 전부 비었지만, 이제는 100 mL 기준으로 계산·표시한다(FR·SG, 미리보기·출력 모델·검토 PDF·엑셀·저장 복원)',async()=>{
 for(const c of ['fr','sg']){
  const p=liquid(),res=review_nutrition(p),n=review_nutrition_label(res,c,'unit');
  assert.equal(res.basis,'100mL');assert.equal(res.volume_ml,500);assert.equal(res.weight_g,null,'질량으로 환산하지 않음');assert.deepEqual(res.differences,[]);
  assert.equal(n.basis,'100 mL');
  // 2026-12-10: FR 에너지는 부속서 XIV로 다시 계산(37×4+17×(20−1)+17×3+8×1=530 kJ, 9×4+4×19+4×3+2×1=126 kcal). SG는 1회 제공량 자료가 없어 보류.
  const want=c==='fr'?'530 kJ / 126 kcal':'124 kcal (522 kJ)';   // 2026-12-13: SG Codex 재계산(FR과의 차이 = 식이섬유 1 g × 2 kcal·8 kJ)
    // 2026-12-12: SG도 100 mL 기준 표시(Twelfth Schedule, 1회 제공량 불필요)
  const energy=n.rows.find(r=>r.key==='energy').value;assert.equal(energy,want);
  assert.equal(n.rows.find(r=>r.key==='fat_g').value,c==='fr'?'4,0 g':'4.0 g');
  if(c==='fr')assert.equal(n.rows.find(r=>r.key==='carb_g').value,'19 g','Glucides = 탄수화물 − 식이섬유');else assert.ok(n.reasons.some(x=>x.includes('Nutri-Grade'))&&!n.display_ready,'100 mL(음료)는 Nutri-Grade 확인 사유로 검토용: '+n.reasons.join('|'));
  assert.ok(!n.reasons.some(x=>/질량 기준|총 질량|100g당 계산 보류/.test(x)),'보류 사유 없음: '+n.reasons.join('|'));
  const a=ctx(p,c,'unit'),out=a.output();assert.equal(out.nutrition.basis,'100 mL');assert.equal(out.nutrition.rows.find(r=>r.key==='energy').value,want);
  const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));
  const s=await repo.save('temp',info,a.original,out,NOW,undefined,null);assert.equal(s.ok,true);const back=(await repo.open(s.work.id)).saved.current.nutrition;assert.equal(back.basis,'100 mL');assert.equal(back.rows.find(r=>r.key==='energy').value,want,'저장 복원 뒤 기준 단위 유지');
 }
 // 제품 관리 영양 보류 사유("100g당 환산 보류")는 부피 기준에서 정상이라 라벨 보류 사유로 올리지 않는다
 assert.ok(!liquid().nutrition.held_reasons.some(x=>x.includes('100g당')),'매퍼 보류 사유');
 // 같은 값의 500 mL 표기(단위 mL)도 같은 결과
 const ml=liquid(r=>{conf(r,'product.net_content_value',{value:500,unit:'mL'});r.packs.unit.net_content=500;r.packs.unit.net_unit='mL';});assert.equal(review_nutrition_label(review_nutrition(ml),'fr','unit').rows.find(r=>r.key==='energy').value,'530 kJ / 126 kcal');
});
test('51 보류 사유를 정확히 표시한다: 단위와 영양 기준 불일치·질량/부피 혼합·밀도 없이 환산하지 않음·내용량 단위·영양정보 미등록·원자료 합계 불일치 — 값은 0이 아니라 비운다',()=>{
 const held=(p,c='sg')=>{const n=review_nutrition_label(review_nutrition(p),c,'unit');assert.ok(n.rows.every(r=>r.value===null),'확인되지 않은 값은 비움(0 아님)');return n;};
 const mismatch=held(liquid(r=>{r.components[0].nutrition.basis='100g';}));assert.ok(mismatch.reasons.some(x=>x.includes('단위(mL)와 영양 기준(100g)이 달라')&&x.includes('밀도')));
 const mixed=held(liquid(r=>{r.components[0].unit='g';r.components[0].nutrition.basis='100g';}));assert.ok(mixed.reasons.some(x=>x.includes('섞여 있어')&&x.includes('밀도')),mixed.reasons.join('|'));assert.equal(mixed.basis,'기준 확인 필요(질량·부피 혼합)');
 const dens=held(liquid(r=>{conf(r,'product.net_content_value',{value:500,unit:'g'});r.packs.unit.net_content=500;r.packs.unit.net_unit='g';}));assert.ok(dens.reasons.some(x=>x.includes('부피 기준 내용량 필요')),'g 내용량을 mL로 임의 환산하지 않음');assert.equal(dens.basis,'100 mL');
 const none=held(liquid(r=>{r.components[1].nutrition=null;}));assert.ok(none.reasons.some(x=>x.includes('영양자료 없음')));
 const diff=held(liquid(r=>{r.nutrition.total.kcal=1;}),'fr');assert.ok(diff.reasons.some(x=>x.includes('API 전달값')),'원자료 합계와 재계산 불일치');
 const total=held(liquid(r=>{r.components[2].amount=50;}));assert.ok(total.reasons.some(x=>x.includes('내용량 불일치')));
 const nul=review_nutrition_label(review_nutrition(liquid(r=>{r.components.forEach(c=>{c.nutrition.values.fiber_g=null;});r.nutrition.total.fiber_g=null;})),'sg','unit');
 assert.equal(nul.rows.find(r=>r.key==='fiber_g')?.value??null,null,'미확인 값은 0이 아니라 비움');assert.ok(!nul.rows.some(r=>r.value==='0 g'&&r.key==='fiber_g'));
 assert.ok(nul.reasons.some(x=>x.includes('미확인 영양성분')),'미확인 영양성분 사유 표시');
});
test('51 기존 고형 100 g 표시·FR kJ/kcal(2026-12-10: 부속서 XIV 재계산)(질량 기준 구성품 + g 내용량)',()=>{
 const mapped=()=>map_product(validate_product(base()));
 const complete=()=>{const p=mapped();p.components=p.components.slice(0,1);const c=p.components[0];c.amount=50;c.quantity=2;c.unit='g';c.nutrition.basis='100g';c.nutrition_source_confirmed=true;c.nutrition.values.kcal=200;c.nutrition.values.sodium_mg=400;c.nutrition.values.sugar_g=0;c.nutrition.values.fiber_g=0;p.net_content.confirmed={value:100,unit:'g'};p.source.nutrition.heldReasons=[];p.source.nutrition.total={...c.nutrition.values};p.source.nutrition.per100g={...c.nutrition.values};p.source.nutrition.totalWeightG=100;p.source.nutrition.eu={kj:837,salt_g:1};return p;};
 const r=review_nutrition(complete());assert.equal(r.basis,'100g');assert.equal(r.weight_g,100);assert.equal(r.volume_ml,null);
 assert.equal(review_nutrition_label(r,'fr','unit').basis,'100 g');// 원자료 kcal(200)·eu.kj(837=200×4.184)가 아니라 37×0.7+17×44.5+17×4.6=860.6 kJ, 9×0.7+4×44.5+4×4.6=202.7 kcal. SG는 제공량 자료가 없어 보류.
 assert.equal(review_nutrition_label(r,'fr','unit').rows.find(x=>x.key==='energy').value,'861 kJ / 203 kcal');assert.equal(review_nutrition_label(r,'sg','unit').rows.find(x=>x.key==='energy').value,'203 kcal (861 kJ)','2026-12-13: SG 열량은 Codex CXG 2-1985 3.3.1 계수로 재계산(식이섬유 계수 없음)');
 // 부피 기준에서 질량 값(totalWeightG 등) 대조는 적용하지 않지만 고형은 그대로 대조한다
 const bad=complete();bad.source.nutrition.totalWeightG=90;assert.ok(review_nutrition(bad).differences.includes('totalWeightG'));
});
