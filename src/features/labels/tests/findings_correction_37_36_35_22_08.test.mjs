// 12/8 저녁 정정·보완: 37(SG 영문 원재료명 — 원래 정의), 36(알레르기 의심 분류·구성품별 덮음), 35(차단 정책·작업 키 일치), 22(FR kJ), 08·09(실규격 PDF 부착 면적 오류 표시·복구).
// 모의 제품 응답·모의 AI 결과·모의 Supabase만 사용한다(실제 DB·AI·제품 API·법령 API·PDF 출력 없음). 소스 문자열 검사는 화면 연결 확인용이며 실제 UI 동작 검증이 아니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request,apply_ai_result,registered_english_name} from '../services/ai_translation.ts';
import {suspect_groups_in} from '../services/allergen_review.ts';
import {label_review_result} from '../services/review_display.ts';
import {final_save_blockers,final_reasons_for,registered_allergen_omissions} from '../services/final_save_gate.ts';
import {run_save} from '../services/save_session.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {check_exact_fit,validate_exact_area} from '../services/label_exact_pdf.ts';
import {is_area_reason,with_failure,without_failure,failure_view,part_failure_text} from '../services/exact_pdf_errors.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const confirm_all_ingredients=r=>{for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});};
// sample: 모든 구성품 원재료 확인됨 / unconfirmed: 데모 그대로(한 구성품 원재료 미확인)
const sample=mut=>{const r=raw();confirm_all_ingredients(r);mut?.(r);return map_product(validate_product(resummary(r)));};
const unconfirmed=mut=>{const r=raw();mut?.(r);return map_product(validate_product(resummary(r)));};
const ing=(name,name_en=null,allergens=[],children=[])=>({name,name_en,origin:null,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children});
const row=(d,k)=>d.rows.find(r=>r.key===k);
const base_draft=(p,c)=>fill_from_product(p,generate_draft(p,c,'unit'));
// 모의 AI 결과: 요청의 구성품 ref·경로를 그대로 쓰고 이름은 "AI-경로"로 표시해 어느 쪽 이름이 쓰였는지 구분한다.
const ai_for=(p,country,tweak)=>{const req=build_ai_request(p,country);
 const ai={country,model:'mock',prompt_version:'v',schema_version:'v',texts:[],problems:[],components:req.components.map(c=>({ref:c.ref,source_name:c.name,name_text:`C:${c.name}`,name_back_ko:c.name,complete:true,cross:null,
  ingredients:c.ingredients.map(i=>({path:i.path,source:i.name,name_text:`AI-${i.path}`,origin_text:i.origin?`Org${i.path}`:null,back_ko:i.name,groups:[],uncertain:false,conflict:false,note:''}))}))};tweak?.(ai);return ai;};
const applied=(p,c,tweak)=>apply_ai_result(p,base_draft(p,c),ai_for(p,c,tweak));

// ───── 37(원래 정의): SG 영문 원재료명 ─────
test('37 SG: 제품 관리에 등록된 영문 원재료명(ingredients[].name_en)을 원재료 이름으로 쓴다 — 순서·원산지·구성품 구분 보존, AI가 다른 이름으로 바꾸지 못함, 구성품명·원산지는 AI 번역 유지',()=>{
 const p=sample(),d=applied(p,'sg'),r=row(d,'ingredients');
 assert.equal(r.text,'C:조랭이떡: Rice flour (Org1), Millet flour (Org2) / C:대파 참깨 고명: Dried green onion (Org1), Roasted sesame seeds (Org2) / C:사과 고추 소스: Apple puree (Org1), Water (Org2), Chili powder (Org3)');
 assert.ok(!/AI-\d/.test(r.text),'AI의 원재료 이름 대신 등록 영문명');assert.ok(/C:조랭이떡/.test(r.text)&&/Org1/.test(r.text),'구성품명·원산지는 여전히 AI 번역에 의존(영어 목록이 완성됐다고 보지 않음)');
 assert.equal(r.status,'candidate');assert.ok(r.reason.includes('등록 영문 원재료명 7개 사용(법정 표시명 확인 필요)'),'영문명이 있어도 법정 표시명 검증으로 보지 않음');
 assert.ok(r.text.indexOf('Rice flour')<r.text.indexOf('Millet flour')&&r.text.indexOf('Millet flour')<r.text.indexOf('Dried green onion'),'순서 보존');
 // AI 결과의 검증 대상(back_ko·checks)은 그대로 남는다
 assert.ok(r.ai&&r.ai.checks===4&&r.ai.model==='mock');
});
test('37 일부 원재료에만 영문명이 있으면 있는 것만 쓰고 나머지는 AI 번역을 그대로 쓴다(전체가 영어로 완성됐다고 보지 않음)',()=>{
 const p=sample(r=>{r.components[0].ingredients[1].name_en=null;r.components[2].ingredients[1].name_en='';});
 const r=row(applied(p,'sg'),'ingredients');
 assert.ok(r.text.includes('Rice flour (Org1), AI-2 (Org2)')&&r.text.includes('Apple puree (Org1), AI-2 (Org2), Chili powder (Org3)'));
 assert.ok(r.reason.includes('등록 영문 원재료명 5개 사용'));
});
test('37 영어로 보이지 않는 영문명(한글·프랑스어·악센트·너무 짧음)은 쓰지 않고, FR은 정책을 바꾸지 않는다',()=>{
 for(const bad of [null,undefined,'','   ','쌀가루','Rice flour (쌀)','Farine de riz','Café au lait','x','12'])assert.equal(registered_english_name(ing('쌀가루',bad),'sg'),null,JSON.stringify(bad));
 assert.equal(registered_english_name(ing('쌀가루','  Rice   flour '),'sg'),'Rice   flour');assert.equal(registered_english_name(ing('쌀가루','Rice flour'),'fr'),null,'FR은 사용하지 않음');
 const p=sample(r=>{r.components[0].ingredients[0].name_en='Farine de riz';});assert.ok(row(applied(p,'sg'),'ingredients').text.includes('AI-1 (Org1)'),'프랑스어로 보이면 AI 결과 사용');
 const fr=row(applied(sample(),'fr'),'ingredients');assert.ok(fr.text.includes('AI-1')&&!fr.text.includes('Rice flour'),'FR 라벨은 AI 번역(프랑스어)을 그대로 사용');assert.ok(!fr.reason.includes('등록 영문 원재료명'));
});
test('37 미확인 원재료는 자동 확인 완료로 처리하지 않고(줄 그대로), 하위 원재료도 같은 규칙으로 영문명을 쓴다',()=>{
 const un=unconfirmed(),d0=base_draft(un,'sg'),d1=apply_ai_result(un,d0,ai_for(un,'sg'));
 assert.deepEqual(row(d1,'ingredients'),row(d0,'ingredients'),'원재료 미확인 구성품이 있으면 AI·영문명 모두 적용하지 않음');assert.equal(row(d1,'ingredients').status,'pending');
 const p=sample(r=>{r.components[0].ingredients[0].children=[ing('쌀 전분','Rice starch')];});
 const r=row(applied(p,'sg'),'ingredients');assert.ok(r.text.includes('Rice flour (Org1) [Rice starch]'),r.text);
});
test('37 AI가 불확실·충돌로 응답하면 영문명이 있어도 줄은 확인 필요(기존 검증 유지). 등록 영문명과 한글명이 다른 알레르기 단서를 가리키면 확인 필요로 원문 보존',()=>{
 const p=sample();
 const un=row(applied(p,'sg',ai=>{ai.components[0].ingredients[0].uncertain=true;ai.components[0].ingredients[0].note='의미 불확실';}),'ingredients');
 assert.equal(un.status,'pending');assert.ok(un.reason.includes('AI 원재료 번역이 원문과 달라 원문 보존'));assert.equal(un.text,row(base_draft(p,'sg'),'ingredients').text,'원문 보존');
 const mis=sample(r=>{r.components[0].ingredients[0].name_en='Wheat flour';});const m=row(applied(mis,'sg'),'ingredients');
 assert.equal(m.status,'pending');assert.ok(m.reason.includes('등록 영문 원재료명 확인 필요(원문 보존)')&&m.reason.includes('쌀가루'));assert.equal(m.text,row(base_draft(mis,'sg'),'ingredients').text);assert.equal(m.source_fill.translate,true);
 // 같은 단서면 일치(불일치 아님)
 assert.equal(row(applied(sample(r=>{r.components[0].ingredients[0].name='밀가루';r.components[0].ingredients[0].name_en='Wheat flour';}),'sg'),'ingredients').status,'candidate');
});
test('37 사용자가 직접 고친 원재료 줄은 건드리지 않고, 알레르기 줄·교차접촉은 영문명 사용과 무관하다. AI 요청(승인 해시·캐시 대상)은 영문명이 있든 없든 달라지지 않는다',()=>{
 const p=sample(),edited=edit_draft(base_draft(p,'sg'),'ingredients','My own ingredients');
 assert.equal(row(apply_ai_result(p,edited,ai_for(p,'sg')),'ingredients').text,'My own ingredients');
 const no_en=sample(r=>{for(const c of r.components)for(const i of c.ingredients)i.name_en=null;});
 for(const c of ['sg','fr'])assert.deepEqual(build_ai_request(p,c),build_ai_request(no_en,c),`${c}: 요청 내용 동일 → 승인 해시·캐시 영향 없음`);
 assert.equal(row(applied(p,'sg'),'allergens').text,row(applied(no_en,'sg'),'allergens').text,'알레르기 줄 동일');
 assert.deepEqual(allergen_summary(p,'sg',null).direct.map(g=>g.group),allergen_summary(no_en,'sg',null).direct.map(g=>g.group));
 const ws=src('services/ai_translation.ts');assert.ok(ws.includes('text += registered ?? r.name_text'),'등록 영문명 우선 · AI 결과 검증(conflict/uncertain)은 위쪽 분기에서 그대로');
});

// ───── 36: 분류별 검증·덮음 규칙 ─────
test('36 분류별 확인: 메밀≠밀가루, 코코넛밀크≠우유, 땅콩버터=땅콩(유제품 아님), eggplant≠egg, 건어묵=어류',()=>{
 const groups=(ko,en,c='fr')=>suspect_groups_in(ko,en,c).map(s=>s.group).sort();
 assert.deepEqual(groups('메밀가루','Buckwheat flour'),[],'메밀은 밀과 구분');assert.deepEqual(groups('메밀과 밀가루',null),['gluten'],'밀가루가 따로 있으면 후보');
 assert.deepEqual(groups('코코넛밀크','Coconut milk'),[],'코코넛밀크는 우유 아님');assert.deepEqual(groups('우유',null),['milk']);assert.deepEqual(groups(null?'':'탈지분유',null),['milk']);
 assert.deepEqual(groups('땅콩버터','Peanut butter'),['peanut'],'땅콩 후보 유지, 유제품 오분류 없음');assert.deepEqual(groups('버터',null),['milk'],'2026-12-13 변경: 버터는 우유 제품이라 확인 필요 후보(함유 단정은 아님 · SG 5(4)(ea)(vi))');
 assert.deepEqual(groups('가지','Eggplant'),[],'eggplant는 egg 아님');assert.deepEqual(groups('계란','Egg'),['egg']);
 assert.deepEqual(groups('건어묵',null),['fish']);assert.deepEqual(groups('쌀가루','Rice flour'),[]);
});
const fish_comp=(r,i)=>{r.components[i].ingredients.push(ing('건어묵'));};
test('36 구성품별 판단: 다른 구성품에 어류가 등록돼도 이 구성품의 건어묵 의심은 남고, 같은 구성품에 등록돼 있으면 중복 경고하지 않는다(FR·SG)',()=>{
 for(const c of ['fr','sg']){
  const p=sample(r=>{r.components[0].ingredients[0].allergens=['어류'];fish_comp(r,0);fish_comp(r,2);});
  const s=allergen_summary(p,c,null).suspicions;
  assert.equal(s.filter(x=>x.includes('사과 고추 소스')).length,1,`${c}: 다른 구성품은 덮지 않음`);assert.equal(s.filter(x=>x.includes('조랭이떡')).length,1,`${c}: 12/9 변경: 같은 구성품의 다른 원재료 등록은 이 원재료의 의심을 풀지 않으므로(49) 화면에도 보인다`);
 }
});
test('36 덮지 않는 경우: 원재료 미확인 구성품의 등록값, AI가 불확실로 응답한 후보. 덮는 경우: 확인된 AI 후보. 하위 원재료도 구성품 단위로 판단',()=>{
 const un=unconfirmed(r=>{r.components[1].ingredients.push(ing('건어묵',null,['어류']));});          // 대파 참깨 고명: 원재료 미확인
 assert.equal(allergen_summary(un,'sg',null).suspicions.filter(x=>x.includes('건어묵')).length,1,'미확인 등록값은 라벨 문구에 오르지 않으므로 의심을 덮지 않음');
 const p=sample(r=>fish_comp(r,0));
 const ai_with=(uncertain)=>ai_for(p,'sg',ai=>{const x=ai.components[0].ingredients.find(i=>i.source==='건어묵');x.groups=['fish'];x.uncertain=uncertain;});
 assert.equal(allergen_summary(p,'sg',ai_with(true)).suspicions.length,1,'불확실한 AI 후보는 의심을 지우지 않음(AI 불확실 이슈는 따로 남음)');assert.ok(allergen_summary(p,'sg',ai_with(true)).issues.some(x=>x.includes('불확실')));
 assert.equal(allergen_summary(p,'sg',ai_with(false)).suspicions.length,allergen_summary(p,'sg',ai_with(false)).unresolved.length,'12/9 변경: 확인된 AI 후보는 알레르기 줄에 오르지만 의심은 최종 저장 차단과 같은 목록으로 화면에도 보인다');
 const child=sample(r=>{r.components[2].ingredients[0].children=[ing('멸치액젓')];});assert.equal(allergen_summary(child,'sg',null).suspicions.length,1,'하위 원재료');
 // 교차접촉 등록은 함유 확인의 대체 근거가 아니다(이미 별도 테스트) — 의심 문구가 함유로 단정하지 않는다
 assert.ok(allergen_summary(child,'sg',null).suspicions[0].includes('단정 불가'));
});
test('36 의심 후보는 알레르기 줄을 "보류"로 바꾸지 않고(issues와 분리), 알레르기 줄 문구를 자동 생성하지 않으며, 화면 연결은 조치 필요로만 보인다',()=>{
 const p=sample(r=>fish_comp(r,0)),ai=ai_for(p,'sg');
 const s=allergen_summary(p,'sg',ai);assert.equal(s.suspicions.length,1);assert.ok(!s.issues.some(x=>x.includes('알레르기 표시가 필요한지')));
 const d=apply_ai_result(p,base_draft(p,'sg'),ai),a=row(d,'allergens');assert.ok(!/fish|어류|어묵/i.test(a.text),'의심만으로 알레르기 문구를 만들지 않음');
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes('allergen_issues:allergens?[...allergens.issues,...allergens.suspicions]:[]'));
});
test('36 등록 알레르기와 실제 라벨 알레르기 문구의 차이: 명시 등록·확인·표시 목록 분류가 문구에 없으면 누락, 있으면(한국어·영어·프랑스어) 통과, 미확인 등록·SG 목록 밖·AI 후보·빈 문구는 대상 아님',()=>{
 const label=g=>g;
 const reg=sample(r=>{r.components[0].ingredients[0].allergens=['어류'];});
 const direct=allergen_summary(reg,'sg',null).direct;
 assert.deepEqual(registered_allergen_omissions(direct,'Contains: milk.',label),['fish']);
 for(const t of ['Contains: fish.','Contains: Fish, milk.','함유: 어류','Contains: fish, sesame.'])assert.deepEqual(registered_allergen_omissions(direct,t,label),[],t);
 const fr=allergen_summary(reg,'fr',null).direct;assert.deepEqual(registered_allergen_omissions(fr,'Contient : poisson, sésame.',label),[],'프랑스어 문구');assert.deepEqual(registered_allergen_omissions(fr,'Contient : poisson.',label),['sesame'],'FR은 데모의 등록 참깨도 대상');assert.deepEqual(registered_allergen_omissions(fr,'Contient : lait.',label),['fish','sesame']);
 assert.deepEqual(registered_allergen_omissions(direct,'',label),[],'빈 문구는 이미 보류로 차단됨');assert.deepEqual(registered_allergen_omissions(direct,null,label),[]);
 // 데모의 참깨 등록: FR 목록 분류라 FR에서는 누락, SG는 목록 밖이라 대상 아님
 const demo=sample();assert.deepEqual(registered_allergen_omissions(allergen_summary(demo,'fr',null).direct,'Contient : lait.',label),['sesame']);assert.deepEqual(registered_allergen_omissions(allergen_summary(demo,'sg',null).direct,'Contains: milk.',label),[]);
 // 원재료가 확인되지 않은 구성품의 등록값은 라벨에 오르지 않으므로 누락으로 보지 않는다
 const un=unconfirmed(r=>{r.components[1].ingredients[0].allergens=['어류'];});assert.deepEqual(registered_allergen_omissions(allergen_summary(un,'sg',null).direct,'Contains: milk.',label),[]);
 // AI 후보만 있는 분류는 "명시 등록"이 아니다
 const p=sample(r=>fish_comp(r,0)),ai=ai_for(p,'sg',a=>{a.components[0].ingredients.find(i=>i.source==='건어묵').groups=['fish'];});
 assert.deepEqual(registered_allergen_omissions(allergen_summary(p,'sg',ai).direct,'Contains: milk.',label),[]);
});

// ───── 35: 차단 정책 보완 ─────
const rows_of=(p,c,k)=>fill_from_product(p,generate_draft(p,c,k)).rows;
const result_of=(rows,over={})=>label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],...over});
test('35 명시 등록 알레르기가 라벨 문구에 없으면 차단(allergen_omitted)하고, 단순 의심 후보·제품 관리 미확인만으로는 차단하지 않는다',()=>{
 const rows=rows_of(sample(),'sg','unit').map(r=>({...r,text:r.text||'x',status:'edited',source_fill:undefined,ai:undefined,reason:'사용자 수정'})).map(r=>r.key==='precaution'?{...r,text:'',status:'pending'}:r);
 const base={missing_inputs:[],result:result_of(rows,{pack:'unit'})};
 assert.deepEqual(final_save_blockers(base),[]);
 const b=final_save_blockers({...base,allergen_omissions:['어류']});assert.deepEqual(b.map(x=>x.id),['allergen_omitted']);assert.deepEqual(b[0].lines,['어류']);
 const soft=result_of(rows,{pack:'unit',allergen_issues:['건어묵 의심 후보'],missing_fields:[{key:'product.gtin',label:'바코드',status_label:'미확인'}]});
 assert.deepEqual(final_save_blockers({missing_inputs:[],result:soft}),[],'의심 후보·라벨과 무관한 제품 관리 미확인은 차단하지 않음');
 // 필수 문구와 연결된 원자료 미확인(원재료 미확인 → 원재료 줄이 비어 보류)은 줄 상태로 차단된다
 const blocked=final_save_blockers({missing_inputs:[],result:result_of(rows_of(unconfirmed(),'sg','unit'),{pack:'unit'})});assert.ok(blocked.some(x=>x.id==='pending')||blocked.some(x=>x.id==='translate'),'미확인 원재료로 비어 있는 필수 문구 줄');
});
test('35 최종 저장 판단과 저장 대상의 작업 키 일치: 저장 세션은 저장하려는 작업 키를 차단 함수에 넘기고, 다른 작업 키 화면의 사유 참조는 쓰지 않고 막는다. 차단 중이면 저장소·HOME 갱신 경로는 호출되지 않는다',async()=>{
 assert.deepEqual(final_reasons_for({key:'A',reasons:['번역 필요']},'A',['필수 입력']),['필수 입력','번역 필요'],'같은 작업 키: 닫힌 시점 사유와 최신 참조의 합집합');
 const other=final_reasons_for({key:'B',reasons:['B의 사유']},'A',[]);assert.ok(!other.includes('B의 사유')&&other.some(x=>x.includes('확인 불가')),'다른 작업 키의 사유는 읽지 않고 확인 불가로 막음');
 assert.ok(final_reasons_for({key:null,reasons:[]},'A',[]).length>0,'참조가 아직 없으면 막음');
 const db=create_fake_db(),repo=supabase_work_repository(db.client('u1'),'u1'),a=ctx(undefined,'sg','unit');let calls=0;db.inject=async()=>{calls++;return null;};
 const seen=[];const args=over=>({repo,in_flight:new Set(),versions:{},loads:{},key:a.original.key,state:'final',info:{...info,reviewer:'확인자'},base:a.original,output:a.output(),now:new Date('2026-12-08T01:00:00Z'),area_input:undefined,base_link:null,...over});
 const r=await run_save(args({final_blockers:k=>{seen.push(k);return final_reasons_for({key:'다른-작업',reasons:[]},k,[]);}}));
 assert.equal(r.kind,'blocked');assert.deepEqual(seen,[a.original.key],'저장 대상 작업 키로 판단');assert.equal(calls,0);assert.equal(db.label_works.length,0);
 const ws=src('components/label_workspace.tsx'),save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('// 12/3 PM: 내보내기'));
 assert.ok(save.includes('final_reasons_for({key:latest.current.final_key,reasons:latest.current.final_reasons},kk,final_gate.map(b=>b.title))'),'닫힌 시점(저장 스냅샷과 같은 렌더)의 사유와 최신 참조를 함께 사용');
 assert.ok(save.indexOf("run.kind==='blocked'")<save.indexOf('home_work_saved'));
});

// ───── 22: FR 영양표 kJ ─────
const mapped=()=>map_product(validate_product(raw()));
function complete(){const p=mapped();p.components=p.components.slice(0,1);const c=p.components[0];c.amount=50;c.quantity=2;c.unit='g';c.nutrition.basis='100g';c.nutrition_source_confirmed=true;c.nutrition.values.kcal=200;c.nutrition.values.sodium_mg=400;c.nutrition.values.sugar_g=0;c.nutrition.values.fiber_g=0;p.net_content.confirmed={value:100,unit:'g'};p.source.nutrition.heldReasons=[];p.source.nutrition.total={...c.nutrition.values};p.source.nutrition.per100g={...c.nutrition.values};p.source.nutrition.totalWeightG=100;p.source.nutrition.eu={kj:837,salt_g:1};return p;}
const energy=(p,c,k='unit')=>review_nutrition_label(review_nutrition(p),c,k).rows.find(r=>r.key==='energy').value;
test('22 FR 영양표 에너지: 원자료에 확인된 kJ가 있으면 "kJ / kcal"로 함께 표시하고, 없거나 어긋나면 kJ를 만들어 내지 않으며 미확인은 0으로 표시하지 않는다. SG·소수점 표시는 그대로',()=>{
 // 2026-12-10: FR 에너지는 원자료 kJ(837 = 200 kcal×4.184)가 아니라 부속서 XIV 재계산 37×0.7+17×44.5+17×4.6=860.6→861 kJ, 9×0.7+4×44.5+4×4.6=202.7→203 kcal. SG는 제공량 자료가 없어 보류.
 assert.equal(energy(complete(),'fr'),'861 kJ / 203 kcal');assert.equal(energy(complete(),'sg'),'203 kcal (861 kJ)','2026-12-13: SG 열량은 Codex CXG 2-1985 3.3.1 계수로 재계산(식이섬유 계수 없음): 4×44.5+4×4.6+9×0.7=202.7 kcal, 17×44.5+17×4.6+37×0.7=860.6 kJ');
 const fr=review_nutrition_label(review_nutrition(complete()),'fr','unit');assert.deepEqual(fr.rows.map(r=>r.name),['Énergie','Matières grasses','dont acides gras saturés','Glucides','dont sucres','Fibres alimentaires','Protéines','Sel']);
 assert.equal(fr.rows.find(r=>r.key==='sugar_g').value,'0 g','확인된 0은 0으로');assert.equal(fr.rows.find(r=>r.key==='fat_g').value!==null,true);
 // 원자료 kJ는 라벨에 쓰지 않는다: 없거나 어긋나도 부속서 XIV 계산값을 쓴다. 원자료 kcal이 없어도 지방·탄수화물·단백질·식이섬유로 계산한다.
 const missing_kj=complete();missing_kj.source.nutrition.eu={kj:null,salt_g:1};assert.equal(energy(missing_kj,'fr'),'861 kJ / 203 kcal');
 const wrong=complete();wrong.source.nutrition.eu={kj:900,salt_g:1};assert.equal(energy(wrong,'fr'),'861 kJ / 203 kcal','원자료 kJ 무시');
 const no_kcal=complete();no_kcal.components[0].nutrition.values.kcal=null;no_kcal.source.nutrition.total.kcal=null;no_kcal.source.nutrition.per100g.kcal=null;
 assert.equal(energy(no_kcal,'fr'),'861 kJ / 203 kcal','원자료 kcal 없이도 계산');
 const no_fat=complete();no_fat.components[0].nutrition.values.fat_g=null;no_fat.source.nutrition.total.fat_g=null;no_fat.source.nutrition.per100g.fat_g=null;
 assert.equal(energy(no_fat,'fr'),null,'계산에 필요한 값이 없으면 0이 아니라 비움');
 assert.equal(energy(complete(),'fr','outer'),energy(complete(),'fr','unit'),'외박스는 같은 완제품의 확인된 수치만 개별포장과 동일하게 표시(12/10 실제 팀 제품 검증 반영 · 적용 범위는 확인 필요로 유지)');
 const r=review_nutrition(complete());assert.equal(r.energy_kj_supplied,837);assert.equal(r.energy_kj_estimate,836.8000000000001,'환산 추정은 참고값으로만 남음');
});
test('22 화면 미리보기·저장본이 같은 영양 값을 쓴다(A+B/A/B는 같은 영양 줄을 나눌 뿐, 4단계: A4 검토 PDF·엑셀 검사는 코드 삭제로 뺌). 기존(kcal만) 저장본도 그대로 열린다',async()=>{
 const p=complete(),a=ctx(p,'fr','unit'),out=a.output();
 const e=out.nutrition.rows.find(r=>r.key==='energy');assert.equal(e.value,'861 kJ / 203 kcal');
 const ws=src('components/label_sheet.tsx');assert.ok(ws.includes('<td>{n.value ?? <span data-label-pending="">{placeholder}</span>}</td>'),'미리보기는 같은 줄 값을 그대로 표시(별도 변환 없음) · 2026-12-10(3단계): 빈 수치 자리표시에 실제 부착용 차단 표식만 붙임');
 // 저장·복원(모의 브라우저 저장소): 값 보존
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const saved=await repo.save('temp',info,a.original,out,new Date('2026-12-08T01:00:00Z'),undefined,null);const back=await repo.open(saved.work.id);
 assert.equal(back.saved.current.nutrition.rows.find(r=>r.key==='energy').value,'861 kJ / 203 kcal');
 // 이전 형식(kcal만)으로 저장된 출력도 같은 구조라 열린다
 const old=structuredClone(out);old.nutrition.rows.find(r=>r.key==='energy').value='200 kcal';const m2=new Map(),repo2=local_work_repository(create_work_store({getItem:k=>m2.get(k)??null,setItem:(k,v)=>m2.set(k,v)},()=>'w2'));
 const s2=await repo2.save('temp',info,a.original,old,new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal((await repo2.open(s2.work.id)).saved.current.nutrition.rows.find(r=>r.key==='energy').value,'200 kcal','저장본 값은 임의로 바꾸지 않음');
 // SG 회귀
 const sg=ctx(complete(),'sg','unit').output();assert.equal(sg.nutrition.rows.find(r=>r.key==='energy').value,'203 kcal (861 kJ)','2026-12-13: SG 열량은 Codex CXG 2-1985 3.3.1 계수로 재계산(식이섬유 계수 없음)');assert.ok(sg.nutrition.rows.length>=4&&sg.nutrition.rows.every(r=>r.value!==null),'값 없는 선택 항목은 줄 없음');
});

// ───── 08·09: 실규격 PDF 부착 면적 오류 ─────
const AK=JSON.stringify(['item','code','fr','unit']),AK2=JSON.stringify(['item','code','sg','unit']),AK3=JSON.stringify(['item','code','fr','outer']);
test('08·09 면적 부족 오류는 출력 대상(제품·수출국·포장 × A+B/A/B)별로 기록·표시되고, 면적을 바꾸면 이전 면적 기준 오류로 낮춰 보이며(성공 아님) 면적과 무관한 오류는 남는다',()=>{
 const over=['내용이 가로로 부착 면적(50mm)을 넘습니다.','내용이 세로로 부착 면적(30mm)을 넘습니다. 부착 면적과 표시 구성(포장·항목)을 확인해 주세요.'],other=['글자 높이(x-height) 0.50mm가 기술적 가독성 하한 0.9mm 미만입니다(법령 기준 아님).'];
 let s=with_failure({},AK,'all',{w:'50',h:'30'},[...over,...other]);
 let v=failure_view(s,AK,'all',{w:'50',h:'30'});assert.equal(v.errors.length,3);assert.equal(v.stale,null);assert.ok(part_failure_text('A+B(합본)',v.errors).startsWith('실규격 PDF 출력 차단 · A+B(합본):'));
 // 면적을 충분히 키움 → 면적 오류는 현재 조건 오류가 아님(이전 면적 기준 안내), 가독성 오류는 그대로
 v=failure_view(s,AK,'all',{w:'120',h:'80'});assert.deepEqual(v.errors,other,'다른 종류의 오류는 일괄 제거하지 않음');assert.ok(v.stale&&v.stale.includes('50×30')&&v.stale.includes('120×80')&&v.stale.includes('다시 출력해 확인'),'면적 오류는 이전 조건으로 표시(현재 조건 성공으로 오인하지 않음)');
 // 면적을 다시 원래 값으로 돌리면 같은 오류가 그대로
 assert.equal(failure_view(s,AK,'all',{w:'50',h:'30'}).errors.length,3);
 // 면적 오류만 있던 경우: 면적 수정 후 오류 없음 + stale 안내(다시 확인 필요), 성공 표시는 없음
 const only=with_failure({},AK,'all',{w:'10',h:'10'},over);v=failure_view(only,AK,'all',{w:'200',h:'200'});assert.deepEqual(v.errors,[]);assert.ok(v.stale);
 // 성공하면 그 출력 대상의 기록만 지운다
 s=with_failure(s,AK,'info',{w:'40',h:'40'},over);s=with_failure(s,AK2,'all',{w:'5',h:'5'},over);s=with_failure(s,AK3,'all',{w:'5',h:'5'},over);
 s=without_failure(s,AK,'all');assert.equal(failure_view(s,AK,'all',{w:'50',h:'30'}).errors.length,0);
 for(const [k,p] of [[AK,'info'],[AK2,'all'],[AK3,'all']])assert.ok(failure_view(s,k,p,{w:k===AK?'40':'5',h:k===AK?'40':'5'}).errors.length>0,'다른 제품·국가·포장·부분의 오류는 그대로');
 assert.equal(without_failure(s,'없는','all'),s,'없는 기록 삭제는 변화 없음');
 // 부분(A/B)별 독립: 같은 대상의 B는 영향 없음
 assert.equal(failure_view(s,AK,'nutrition',{w:'1',h:'1'}).errors.length,0);
});
test('08·09 사유 분류: 면적 입력 오류·가로/세로 초과·워터마크 미수용은 면적 관련, 글꼴·글자 높이·영양정보 없음은 아니다. 실제 check_exact_fit 사유 문장 사용',()=>{
 const m={area:{width_mm:10,height_mm:10},fonts_ready:false,box_px:{w:100,h:100},content_px:{scroll_w:500,scroll_h:500,right:500,bottom:500},text:[{font_px:10,x_height_mm:0.3}],watermark_fits:false};
 const r=check_exact_fit(m).reasons,area=r.filter(is_area_reason),non=r.filter(x=>!is_area_reason(x));
 assert.equal(area.length,3,'가로·세로·워터마크');assert.equal(non.length,2,'글꼴·글자 높이');assert.ok(non.some(x=>x.includes('글꼴'))&&non.some(x=>x.includes('x-height')));
 assert.equal(is_area_reason(validate_exact_area('','10').reason),true);assert.equal(is_area_reason(validate_exact_area('abc','10').reason),true);
 assert.equal(is_area_reason('영양정보 줄이 없어 영양 정보 라벨을 만들 수 없어요.'),false);assert.equal(is_area_reason('출력 준비 중 오류가 발생했습니다.'),false);
});
test('08·09 화면 연결(소스 검사 — 실제 UI·브라우저 측정 검증 아님): 실패 안내는 대상별 기록에 저장해 부착 면적 입력 옆(합본·A·B)에 보이고, 성공 때만 그 대상 기록을 지우며, 성공 메시지는 "준비"일 뿐 측정·부착 검증으로 쓰지 않는다',()=>{
 const ws=src('components/label_workspace.tsx'),fn=ws.slice(ws.indexOf('async function export_pdf_exact'),ws.indexOf('// 12/8(34)'));
 assert.ok(fn.includes('const ak=area_key;')&&fn.includes('with_failure(old,ak!,part,input,[checked.reason])')&&fn.includes('result.reasons??['));
 assert.ok(fn.includes('if(result.ok)set_exact_failures(old=>without_failure(old,ak!,part))'),'성공한 대상만 지움');
 assert.ok(/set_exact_failures\(old=>with_failure\(old,ak!,part,input,\['출력 준비 중 오류 발생'\]\)\)/.test(fn));
 assert.ok(!fn.includes('print_label(')&&!fn.includes('format:'),'A4 임의 전환 없음');
 assert.ok(ws.includes("{exact_notice(area_input,'all')}")&&ws.includes('{exact_notice(v,part)}'),'합본·A·B 각각 면적 입력 옆');
 assert.ok(ws.includes('const v=failure_view(exact_failures,area_key,part,cur)'),'지금 입력된 면적과 비교해 표시');
 assert.ok(fn.includes('실제 측정·부착 검증이 아니다')||fn.includes('성공은 "준비"일 뿐'),'성공을 검증 완료로 표시하지 않음');
});

// ═════ 35 알레르기 의미 검증 보강(12/8 최종): 직접 함유 vs 혼입 가능성·미함유·교차접촉 ═════
// 키워드·표지어 방식의 모의 검사다(완전한 자연어 의미 검증·법령 적합성 검증 아님). 실제 AI·DB·브라우저 없음.
import {allergen_omission_details,allergen_omission_lines,allergen_clause_groups} from '../services/final_save_gate.ts';
const D=(...gs)=>gs.map(g=>({group:g,listed:true,sources:[{via:'registered',confirmed:true}]}));
const od=(gs,t)=>allergen_omission_details(D(...gs),t,x=>x).map(o=>`${o.group}:${o.reason}`);
test('35 알레르기 의미: 등록·확인된 직접 함유가 "직접 함유"로 표시된 정상 문구는 통과(영어·프랑스어·한국어·복수·교차접촉 병기)',()=>{
 for(const t of ['Contains: fish.','Contains fish.','Contient : poisson.','Contient du poisson.','함유: 어류'])assert.deepEqual(od(['fish'],t),[],t);
 for(const t of ['Contains: milk.','Contains milk.','Contient du lait.','Contient : lait.'])assert.deepEqual(od(['milk'],t),[],t);
 assert.deepEqual(od(['fish','milk'],'Contains: fish, milk.'),[]);assert.deepEqual(od(['fish','milk'],'Contient : poisson, lait.'),[]);
 assert.deepEqual(od(['fish'],'Contains: fish, sesame.\nMay contain milk.'),[],'직접 함유 + 다른 알레르기의 혼입 가능성');
 assert.deepEqual(od(['fish'],'Contains: fish. May contain milk.'),[]);assert.deepEqual(od(['fish'],'함유: 어류\n교차접촉: 우유'),[]);
});
test('35 알레르기 의미: 혼입 가능성·미함유·교차접촉에만 표시되거나 모순·불확실하면 차단(영어·프랑스어·한국어, 분류별 구간 판단)',()=>{
 const fish=['May contain fish.','No fish','Fish-free','Sans poisson.','Ne contient pas de poisson.','Peut contenir du poisson.','Peut contenir des traces de poisson.','Contient des traces de poisson.','어류 없음','교차접촉: 어류','Does not contain fish','Contains no fish','Contains milk. May contain fish.','Contains milk, may contain fish.'];
 for(const t of fish)assert.deepEqual(od(['fish'],t),['fish:not_direct'],t);
 for(const t of ['Does not contain milk','Milk-free','Does not contain milk.','Sans lait.','Peut contenir des traces de lait.','May contain milk.'])assert.deepEqual(od(['milk'],t),['milk:not_direct'],t);
 assert.deepEqual(od(['milk'],'Contains fish, may contain milk.'),['milk:not_direct'],'우유가 직접 함유로 등록된 경우 — 한 문장 안에서도 분류별로 구분');
 assert.deepEqual(od(['milk'],'May contain milk. Contains fish.'),['milk:not_direct']);
 assert.deepEqual(od(['fish','milk'],'Contient du poisson, peut contenir du lait.'),['milk:not_direct']);
 assert.deepEqual(od(['fish'],'Contains: fish. No fish.'),['fish:contradiction'],'직접 함유와 미함유 주장 모순');
 assert.deepEqual(od(['fish'],'Contient : poisson. Sans poisson.'),['fish:contradiction']);
 assert.deepEqual(od(['fish'],'Fish.'),['fish:unclear'],'함유 여부가 확실하지 않으면 확인 필요');assert.deepEqual(od(['fish'],'Contains: milk.'),['fish:omitted']);
 assert.deepEqual(od(['fish'],''),[],'빈 문구는 이미 보류로 차단');assert.deepEqual(allergen_omission_details(D('fish'),null,x=>x),[]);
 const f=allergen_omission_lines(D('fish'),'May contain fish.',()=>'어류');assert.deepEqual(f,['어류: 직접 함유가 아니라 혼입 가능성·교차접촉·미함유 표현으로만 표시됨']);
 // 문장 전체의 부정어가 아니라 분류별 구간으로 판단: 다른 분류의 미함유 표현이 정상 직접 함유를 막지 않는다
 assert.deepEqual(od(['fish'],'Contains: fish. Peanut-free.'),[]);assert.deepEqual(od(['fish'],'Contains fish, no peanuts.'),[]);
 const g=allergen_clause_groups('Contains: fish, milk; may contain egg. No soy.');assert.deepEqual([...g.direct].sort(),['fish','milk']);assert.deepEqual([...g.cross],['egg']);assert.deepEqual([...g.negative],['soy']);
});
test('35 알레르기 의미: 자동 생성 정상 줄(FR·SG × 개별포장·외박스)은 그대로 통과하고, 단순 의심 후보는 직접 함유로 확정·차단되지 않는다',()=>{
 for(const c of ['fr','sg'])for(const k of ['unit','outer']){
  const p=sample(r=>{r.components[0].ingredients[0].allergens=['어류'];}),ai=ai_for(p,c);
  const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,c,k)),ai),text=d.rows.find(r=>r.key==='allergens').text,direct=allergen_summary(p,c,ai).direct;
  assert.deepEqual(allergen_omission_lines(direct,text,x=>x),[],`${c}/${k} 자동 생성 줄: ${JSON.stringify(text)}`);
  const sus=sample(r=>{r.components[0].ingredients.push(ing('건어묵'));}),sa=ai_for(sus,c),sd=apply_ai_result(sus,fill_from_product(sus,generate_draft(sus,c,k)),sa);
  assert.ok(!allergen_summary(sus,c,sa).direct.some(g=>g.group==='fish'),'의심은 직접 함유가 아님');assert.deepEqual(allergen_omission_lines(allergen_summary(sus,c,sa).direct,sd.rows.find(r=>r.key==='allergens').text,x=>x),[],'의심 후보만으로는 차단하지 않음');
 }
});
test('35 알레르기 의미: 사용자 직접 편집·저장본 복원 후에도 같은 검사가 적용되고, 차단되면 저장소·HOME 갱신 경로를 호출하지 않는다',async()=>{
 const p=sample(r=>{r.components[0].ingredients[0].allergens=['어류'];}),direct=allergen_summary(p,'sg',null).direct;
 const a=ctx(p,'sg','unit'),edited=edit_draft(a.original,'allergens','May contain fish.');assert.equal(edited.rows.find(r=>r.key==='allergens').status,'edited');
 // 저장본 복원(모의 브라우저 저장소): 편집된 문구가 그대로 복원돼도 검사에 걸림(저장본 자체는 바꾸지 않음)
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const saved=await repo.save('temp',info,a.original,a.output(edited),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(saved.ok,true,'임시저장은 허용');
 const back=await repo.open(saved.work.id),text=back.saved.current.draft.rows.find(r=>r.key==='allergens').text;assert.equal(text,'May contain fish.','저장본은 임의로 바꾸지 않음');
 const lines=allergen_omission_lines(direct,text,()=>'어류');assert.equal(lines.length,1);
 const blockers=final_save_blockers({missing_inputs:[],result:result_of(back.saved.current.draft.rows.map(r=>({...r,text:r.text||'x',status:'edited',source_fill:undefined,ai:undefined})).map(r=>r.key==='precaution'?{...r,text:'',status:'pending'}:r),{pack:'unit'}),allergen_omissions:lines});
 assert.deepEqual(blockers.map(b=>b.id),['allergen_omitted']);assert.ok(blockers[0].title.includes('직접 함유로 표시되지 않음')&&blockers[0].lines[0].startsWith('어류:'));
 const db=create_fake_db(),sb=supabase_work_repository(db.client('u1'),'u1');let calls=0;db.inject=async()=>{calls++;return null;};
 const r=await run_save({repo:sb,in_flight:new Set(),versions:{},loads:{},key:a.original.key,state:'final',info:{...info,reviewer:'확인자'},base:a.original,output:a.output(edited),now:new Date('2026-12-08T01:00:00Z'),area_input:undefined,base_link:null,final_blockers:()=>blockers.map(b=>b.title)});
 assert.equal(r.kind,'blocked');assert.equal(calls,0,'저장소 미호출');assert.equal(db.label_works.length,0);
 const ws=src('components/label_workspace.tsx'),save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('// 12/3 PM: 내보내기'));assert.ok(save.indexOf("run.kind==='blocked'")<save.indexOf('home_work_saved'),'HOME 완료 갱신 이전에 반환');
 assert.ok(ws.includes("allergy_text=gate_rows?.find(r=>r.key==='allergens')?.text")&&ws.includes('allergen_line_conflicts(allergens.direct,allergy_text')&&ws.includes('cross_contact_omission_lines(allergens,allergy_text,country_code)'),'직접 함유 모순 및 혼입 문구 누락을 같은 출력 줄에서 검사');
});
