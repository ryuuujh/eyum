// 12/4 박진혁(PR #26 추가 수정 J~P): 저장본 제조일·복원·AI 응답 검증(온도·교차접촉·원산지)·주의 문구 원문·한글 제품명. 모의 응답만 사용(실제 OpenAI 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {build_ai_request,validate_ai_response,apply_ai_result,allergen_summary,meaning_problems} from '../services/ai_translation.ts';
import {label_review_result} from '../services/review_display.ts';

const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const ing=(name,origin=null,extra={})=>({name,name_en:null,origin,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens:[],labeled_pct:null,pct_basis:null,children:[],...extra});
// README 가상 시연 제품(데모 컵떡볶이) 구조. 모두 가상 값.
function demo({ids=false,same_name=false,confirmed=true,cross=['해당 없음','밀을 사용한 시설에서 제조'],storage_text='영하 18도 이하 보관, 해동 후 재냉동 금지',registered=[]}={}){
 const d=base();const tpl=d.components[0];
 const comps=[{...tpl,name:'데모 쌀떡',amount:100,quantity:1,ingredients:[ing('쌀','국산'),ing('정제소금'),ing('주정')]},
  {...tpl,name:same_name?'데모 쌀떡':'데모 분말소스',amount:20,quantity:1,ingredients:[ing('토마토분말','이탈리아산'),ing('설탕'),ing('대두추출분말','국산',{allergens:registered})]}];
 if(ids)comps.forEach((c,i)=>{c.id=`c-${i+1}`;});
 const ftpl=d.fields.find(f=>f.scope==='component');
 d.fields=d.fields.filter(f=>f.scope!=='component');
 comps.forEach((c,i)=>{for(const [field,raw,status] of [['ingredients',c.ingredients.map(x=>x.name).join(', '),confirmed?'confirmed':'needs_check'],['cross_contact',cross[i],'confirmed']]){
  const usable=status==='confirmed';
  d.fields.push({...ftpl,key:`component.${c.id??c.name}.${field}`,component:c.name,...(c.id?{component_id:c.id}:{}),field,label:field,value:raw,raw,status,status_label:usable?'확인됨':'확인 필요',usable});
 }});
 d.components=comps;
 const set=(key,raw)=>{const f=d.fields.find(x=>x.key===key);Object.assign(f,{raw,value:typeof raw==='string'?raw:f.value,status:'confirmed',status_label:'확인됨',usable:true});};
 set('product.name_en','DEMO CUP TTEOKBOKKI');set('product.cooking_en','Add 60 ml of hot water, stir, and microwave for 90 seconds at 700W. Do not reuse the cup.');
 if(storage_text)set('product.storage_text',storage_text);
 set('product.manufacturer_name','(주)가상떡공방');
 const s={total:0,usable:0,needs_check:0,missing:0};for(const f of d.fields){s.total++;if(f.usable)s.usable++;if(f.status==='needs_check')s.needs_check++;if(f.status==='missing'||f.status==='on_hold')s.missing++;}
 d.summary={...d.summary,...s};
 return map_product(validate_product(d));
}
// 요청을 그대로 받아 만든 모의 응답(번역 사전). opts로 문제를 주입한다.
const dict={fr:{'쌀':'riz','정제소금':'sel raffiné','주정':'alcool éthylique','토마토분말':'tomate en poudre','설탕':'sucre','대두추출분말':'extrait de soja en poudre','국산':'Corée','이탈리아산':'Italie','데모 쌀떡':'gâteau de riz coréen démo','데모 분말소스':'sauce en poudre démo'},
 en:{'쌀':'rice','정제소금':'refined salt','주정':'ethanol','토마토분말':'tomato powder','설탕':'sugar','대두추출분말':'soybean extract powder','국산':'Korea','이탈리아산':'Italy','데모 쌀떡':'demo rice cake','데모 분말소스':'demo sauce powder'}};
function mock(req,o={}){
 const L=req.target_lang,D=dict[L];
 const text={product_name:L==='fr'?'TTEOKBOKKI EN GOBELET DÉMO':'DEMO CUP TTEOKBOKKI',storage:L==='fr'?'Conserver à -18 °C maximum. Ne pas recongeler après décongélation.':'Store at -18 °C or below. Do not refreeze after thawing.',instructions:'Ajouter 60 ml d’eau chaude, mélanger et chauffer 90 secondes à 700 W. Ne pas réutiliser le gobelet.'};
 return {texts:req.texts.map(t=>({id:t.id,text:o.text?.[t.id]??text[t.id],back_ko:'역번역',uncertain:false,note:''})),
  components:req.components.filter(c=>!(o.drop_ref===c.ref)).map(c=>({ref:o.wrong_ref&&c.ref===req.components[0].ref?'id:zzz':c.ref,name_text:D[c.name],name_back_ko:c.name,
   ingredients:c.ingredients.filter(i=>i.path!==o.drop_path).map(i=>({path:i.path,name_text:o.markup&&i.name==='설탕'?'**sucre**':D[i.name],origin_text:i.origin?D[i.origin]:null,back_ko:i.name,allergens:i.name==='대두추출분말'?[{group:'soy',basis:'soybean'}]:[],uncertain:false})).concat(o.extra_path&&c===req.components[0]?[{path:'9',name_text:'x',origin_text:null,back_ko:'x',allergens:[],uncertain:false}]:[]),
   cross_contact:c.cross_contact?{text:c.cross_contact.includes('해당')?(L==='fr'?'Aucun':'None'):(L==='fr'?'Fabriqué dans un atelier utilisant du blé.':'Manufactured in a facility that also processes wheat.'),back_ko:c.cross_contact,kind:c.cross_contact.includes('해당')?'none':'facility',groups:c.cross_contact.includes('밀')?['gluten']:[]}:null}))};
}
const row=(d,k)=>d.rows.find(r=>r.key===k);

import {restored_entry} from '../services/label_generator.ts';
import {expiry_on_date_change} from '../services/workspace_state.ts';
import {temperature_problems,cross_problems,origin_problems,countries_in} from '../services/ai_checks.ts';
import {create_work_store} from '../services/label_storage.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output,review_production,apply_production} from '../services/label_output.ts';

const countries=['fr','sg'],packs=['unit','outer'];
const entry=(value,confirmed=true)=>({value,confirmed});
const party=(country,name='Demo business',address='Demo address')=>({country,name:entry(name),address:entry(address)});
const input=(p,c,k,m='2026-11-01',e='2027-10-31')=>({output_checks:{fr_date_ddm:true},batch_id:'demo-batch',product_id:p.source.item_id,export_id:'demo-export',country:c,pack:k,manufactured_at:entry(m),expiry_at:entry(e),date_type:'use_by',lot:entry('DEMO-001'),manufacturer:party('TH','Demo manufacturer'),exporter:party('KR','Demo exporter'),importer:party(c.toUpperCase()),operator:{...party(c.toUpperCase()),role:'importer'},local_parties:[]});
const build=(p,i,draft)=>{const c=i.country,k=i.pack,pr=review_production(p,c,k,i),d=apply_production(draft,pr),reg=review_regulations(p,c,k),nut=review_nutrition_label(review_nutrition(p),c,k),ev=regulatory_evidence(c,reg),rev=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition:nut,regulations:reg});return {pr,d,out:build_output(p,d,rev,nut,ev,pr)};};
const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v)};};
let seq=0;const ids=()=>`w${++seq}`;const info={product_code:'P1',product_name:'데모 컵떡볶이'};
// 응답을 만든 뒤 일부만 바꿔 오류 응답을 만든다.
const run_with=(p,c,k,mutate,o)=>{const req=build_ai_request(p,c),raw=mock(req,o);mutate?.(raw);const ai=validate_ai_response(req,raw,'test-model');return {req,raw,ai,draft:apply_ai_result(p,fill_from_product(p,generate_draft(p,c,k)),ai)};};
const ing_of=(raw,ref,path)=>raw.components.find(x=>x.ref===ref).ingredients.find(x=>x.path===path);

// ───── J: 저장본 제조일 변경 시 기한 갱신 ─────
for(const c of countries)for(const k of packs)test(`J ${c} ${k}: 저장 → 불러오기(그대로) → 제조일 변경 → 재저장 → 재불러오기`,()=>{
 const p=demo();p.date_period='12개월';p.date_type='소비기한';
 const store=create_work_store(memory(),ids);
 const a=build(p,input(p,c,k),generate_draft(p,c,k));
 assert.match(a.pr.values.expiry_date,/31\/10\/2027/);
 store.save_temp(info,a.d,a.out,new Date('2026-12-04T01:00:00Z'));
 const first=store.open(store.list()[0].id).saved.current.production.input;
 // 불러오기만 하면 기존 제조일·기한 유지(제조일 변경이 아니면 기한을 건드리지 않음)
 const same=expiry_on_date_change(first,{...first,lot:entry('DEMO-002')},p.date_period,true);
 assert.equal(same.input.expiry_at.value,'2027-10-31');assert.equal(same.note,null);
 // 제조일 변경 → 기간(12개월)으로 다시 계산
 const changed=expiry_on_date_change(first,{...first,manufactured_at:entry('2026-12-01')},p.date_period,true);
 assert.equal(changed.input.expiry_at.value,'2027-11-30');assert.equal(changed.input.expiry_at.confirmed,true);
 const b=build(p,changed.input,generate_draft(p,c,k));
 assert.match(b.pr.values.expiry_date,/30\/11\/2027/,'미리보기 값');assert.match(b.out.production.values.expiry_date,/30\/11\/2027/,'출력 모델 값');
 assert.match(b.out.draft.rows.find(r=>r.key==='expiry_date').text,/30\/11\/2027/);
 store.save_temp(info,b.d,b.out,new Date('2026-12-04T02:00:00Z'));
 assert.equal(store.list().length,1,'같은 제품·수출국·포장 임시저장은 덮어씀');
 const again=store.open(store.list()[0].id).saved.current;
 assert.equal(again.production.input.manufactured_at.value,'2026-12-01');assert.equal(again.production.input.expiry_at.value,'2027-11-30');
 assert.match(again.production.values.expiry_date,/30\/11\/2027/);
 for(const key of ['batch_id','export_id'])assert.equal(again.production.input[key],first[key],'다른 생산분 식별자가 섞이지 않음');
 assert.equal(again.production.input.lot.value,'DEMO-001');
 assert.equal(again.legal_approval,false);assert.equal(again.print_ready,false);
});
test('J: 불러오지 않은 화면(loaded=false)은 기존 자동 계산 흐름 그대로, 계산 불가 기간은 이전 기한을 확정하지 않음',()=>{
 const p=demo(),i=input(p,'fr','unit'),next={...i,manufactured_at:entry('2026-12-01')};
 assert.equal(expiry_on_date_change(i,next,'12개월',false).input,next);
 for(const period of ['1.5년','6~12개월','1년 6개월','개봉 후 3개월',null,'']){
  const r=expiry_on_date_change(i,next,period,true);
  assert.equal(r.input.expiry_at.value,'',`${period}: 이전 기한(2027-10-31)을 조용히 유지하지 않음`);assert.equal(r.input.expiry_at.confirmed,false);
  assert.match(r.note,/직접 입력/);
  assert.equal(r.input.manufactured_at.value,'2026-12-01');
  assert.equal(build(p,r.input,generate_draft(p,'fr','unit')).pr.values.expiry_date,'','기한 보류');
 }
 // 제조일을 비우면 기한도 비움(자동 계산 가능 기간)
 assert.equal(expiry_on_date_change(i,{...i,manufactured_at:entry('',false)},'12개월',true).input.expiry_at.value,'');
});

// ───── K: 개별 문구 복원 시 다른 번역값 유지 ─────
for(const c of countries)test(`K ${c}: 한 줄 복원은 그 줄만 되돌리고(불러온 저장본 포함) 다른 줄 번역·강조·역번역은 유지`,()=>{
 const p=demo(),i=input(p,c,'unit');p.date_period='12개월';
 const {draft:ai_draft}=run_with(p,c,"unit");
 const edited=edit_draft(ai_draft,'storage','Ma conservation');
 // 화면 상태: 고친 줄이 하나도 남지 않아도 불러온 저장본은 그 초안을 유지(null이면 자동 초안으로 초기화 = 번역 소실)
 assert.equal(restored_entry(edited,ai_draft,'storage',{pinned:false,carry_edited:false}),null,'불러오지 않은 화면: 자동 초안으로 돌아가도 AI 결과가 다시 적용됨');
 const kept=restored_entry(edited,ai_draft,'storage',{pinned:true,carry_edited:false});
 assert.ok(kept,'불러온 저장본은 초안을 버리지 않음');
 assert.deepEqual(kept.rows,ai_draft.rows,'복원 줄과 다른 줄 모두 AI 적용 상태 그대로');assert.equal(kept.edited,false);
 assert.ok(row(kept,'ingredients').ai&&row(kept,'allergens').ai);if(c==='fr')assert.ok(row(kept,'ingredients').emphasis.length>0);
 // 여러 줄을 고친 뒤 한 줄만 복원
 const two=edit_draft(edit_draft(ai_draft,'storage','A'),'precaution','Attention');
 const r2=restored_entry(two,ai_draft,'storage',{pinned:false,carry_edited:false});
 assert.equal(row(r2,'storage').text,row(ai_draft,'storage').text);assert.equal(row(r2,'precaution').text,'Attention');assert.equal(row(r2,'precaution').status,'edited');assert.equal(r2.edited,true);
 assert.deepEqual(row(r2,'ingredients'),row(ai_draft,'ingredients'));assert.deepEqual(row(r2,'product_name'),row(ai_draft,'product_name'));
 // 저장 → 불러오기 → 복원 → 재저장 → 재불러오기
 const store=create_work_store(memory(),ids),original=build(p,i,ai_draft),current=build(p,i,edited);
 store.save_temp(info,original.d,current.out,new Date('2026-12-04T03:00:00Z'));
 const w=store.open(store.list()[0].id);
 assert.equal(row(w.saved.current.draft,'storage').text,'Ma conservation');
 const back=restored_entry(w.saved.current.draft,w.saved.original,'storage',{pinned:true,carry_edited:false});
 assert.deepEqual(back.rows,w.saved.original.rows);assert.equal(back.edited,false);
 const out2=build_output(p,back,summarize_review(p,c,'unit',{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition:review_nutrition_label(review_nutrition(p),c,'unit'),regulations:review_regulations(p,c,'unit')}),review_nutrition_label(review_nutrition(p),c,'unit'),regulatory_evidence(c,review_regulations(p,c,'unit')),original.pr);
 store.save_temp(info,w.saved.original,out2,new Date('2026-12-04T04:00:00Z'));
 const reload=store.open(store.list()[0].id).saved.current.draft;
 assert.equal(row(reload,'storage').text,row(ai_draft,'storage').text);assert.deepEqual(row(reload,'ingredients').ai,row(ai_draft,'ingredients').ai);assert.deepEqual(row(reload,'allergens').ai,row(ai_draft,'allergens').ai);
});

// ───── L: 온도 ─────
test('L: 온도 검사 — 정상 번역은 통과, 영하↔영상·단위·이상/이하 변경은 확인 필요',()=>{
 const ok=[['영하 18도 이하 보관','Conserver à -18 °C ou moins'],['영하 18도 이하','Store at −18 °C or below'],['-18℃ 이하 보관','Conserver à -18 °C maximum'],['냉장 0~4℃','Conserver entre 0 et 4 °C'],['영상 18도','18 °C'],['5℃ 이상','at least 5 °C'],['영하 18도','minus 18 degrees']];
 for(const [s,t] of ok)assert.deepEqual(temperature_problems(s,t),[],`${s} → ${t}`);
 for(const [s,t,re] of [['영하 18도','18 °C',/부호/],['영하 18도 이하','Store at 18 °C or below',/부호/],['영상 18도','-18 °C',/부호/],['마이너스 18℃','18 °C',/부호/],['-18℃ 이하','-18 °C ou plus',/이상·이하 의미 변경/],['-18℃ 이하','-18 °C',/누락/],['-18℃','-18 °C or below',/추가/],['-18℃','-0.4 °F',/단위|부호/]])
  assert.match(temperature_problems(s,t).join(),re,`${s} → ${t}`);
 assert.equal(meaning_problems('영하 18도 이하 보관','Conserver à 18 °C maximum','fr').some(x=>x.includes('부호')),true,'meaning_problems 경유');
});
for(const c of countries)for(const k of packs)test(`L ${c} ${k}: 영하→영상 오류 응답은 보관 문구를 확정하지 않고 확인 필요 사유 표시, 정상 응답은 통과`,()=>{
 const p=demo(),bad=c==='fr'?'Conserver à 18 °C maximum. Ne pas recongeler après décongélation.':'Store at 18 °C or below. Do not refreeze after thawing.';
 const good=run_with(p,c,k),wrong=run_with(p,c,k,null,{text:{storage:bad}});
 assert.deepEqual(good.ai.problems,[],'정상 번역은 문제 없음');
 if(k==='unit'){
  assert.equal(row(good.draft,'storage').status,'candidate');assert.ok(!/[가-힣]/.test(row(good.draft,'storage').text));
  const s=row(wrong.draft,'storage');
  assert.equal(s.status,'pending');assert.equal(s.text,'영하 18도 이하 보관, 해동 후 재냉동 금지','원문 보존(영상 18도 문구를 라벨에 적용하지 않음)');
  assert.match(s.reason,/부호/);assert.equal(s.ai.uncertain,true);assert.equal(s.source_fill.translate,true);
  assert.ok(wrong.ai.problems.some(x=>x.startsWith('storage')&&x.includes('부호')));
  const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:wrong.draft.rows,all_rows:wrong.draft.rows,held_reasons:[],ai_issues:wrong.ai.problems});
  // 2026-12-11: 같은 사유의 내부 키 줄("storage: …")은 줄 단위 안내와 중복이라 빼고, 한국어 이름 줄(보관 방법 …)에 사유가 보인다.
  const ai_lines=r.action.find(a=>a.id==='ai_check').lines;
  assert.ok(ai_lines.some(l=>l.startsWith(row(wrong.draft,'storage').label_ko)&&l.includes('부호')),'화면에 사유 표시');
  assert.ok(!ai_lines.some(l=>l.startsWith('storage:')),'내부 키 이름 중복 줄 없음');
 } else assert.equal(row(wrong.draft,'storage').text,'','외박스는 보관 문구를 AI로 채우지 않음');
 // 정상 항목은 유지: 원재료·알레르기 줄은 그대로 적용
 assert.equal(row(wrong.draft,'ingredients').text,row(good.draft,'ingredients').text);
});

// ───── M: 교차접촉 ─────
const cross_of=(raw,i)=>raw.components[i].cross_contact;
const wheat_case=(c,mutate)=>run_with(demo(),c,'unit',raw=>mutate(cross_of(raw,1),raw));
for(const c of countries)test(`M ${c}: 밀 사용 시설 문구 누락·해당 없음 변경·알레르기 임의 추가·직접 함유 변경은 확인 필요, 원문 보존`,()=>{
 const good=run_with(demo(),c,'unit');assert.deepEqual(good.ai.problems,[]);assert.equal(good.ai.components[1].cross.conflict,false);
 const miss=c==='fr'?'Fabriqué dans un atelier.':'Manufactured in a facility.';
 const cases=[
  ['밀 누락',x=>{x.text=miss;x.groups=[];},/교차접촉 알레르기 누락/],
  ['표기만 누락',x=>{x.text=miss;},/표기 없음|곡물 표기/],
  ['해당 없음 변경',x=>{x.kind='none';x.text=c==='fr'?'Aucun':'None';x.groups=[];},/해당 없음/],
  ['다른 알레르기 추가',x=>{x.groups=['gluten','milk'];x.text+=c==='fr'?' Contient du lait.':' Milk.';},/추가/],
  ['직접 함유로 변경',x=>{x.text=c==='fr'?'Contient du blé.':'Contains wheat.';},/직접 함유/],
 ];
 for(const [name,m,re] of cases){
  const w=wheat_case(c,(x)=>m(x));
  const cross=w.ai.components[1].cross;assert.equal(cross.conflict,true,name);assert.match(cross.note,re,name);
  assert.ok(w.ai.problems.some(x=>x.includes('교차접촉')),name);
  const sum=allergen_summary(demo(),c,w.ai);assert.ok(sum.issues.some(x=>x.includes('교차접촉')&&x.includes('원문 "밀을 사용한 시설에서 제조"')),`${name}: 화면 사유`);
  assert.equal(sum.cross[1].text,null,'AI 문구 미사용');assert.equal(sum.cross[1].source,'밀을 사용한 시설에서 제조','원문 보존');
  const a=row(apply_ai_result(demo(),fill_from_product(demo(),generate_draft(demo(),c,'unit')),w.ai),'allergens');
  assert.equal(a.status,'pending',name);assert.ok(a.text.includes('밀을 사용한 시설에서 제조'),`${name}: 원문 보존`);assert.ok(!/Contient du blé\.|Contains wheat\./.test(a.text),name);
 }
 // 해당 없음 원문이 시설 사용으로 바뀐 경우, 정상(해당 없음 → Aucun/None)은 통과
 const w2=run_with(demo(),c,'unit',raw=>{const x=cross_of(raw,0);x.kind='facility';x.text=c==='fr'?'Fabriqué avec du lait.':'Made with milk.';x.groups=['milk'];});
 assert.equal(w2.ai.components[0].cross.conflict,true);
});
test('M: 교차접촉 검사 단위 — 한글 원문 알레르기 인식과 직접/교차 구분',()=>{
 const lab=g=>g,ok=(t,kind='facility',groups=['gluten'])=>({text:t,kind,groups});
 assert.deepEqual(cross_problems('밀을 사용한 시설에서 제조',ok('Fabriqué dans un atelier utilisant du blé.'),lab),[]);
 assert.deepEqual(cross_problems('같은 시설에서 우유, 대두 사용',ok('Produced in a facility that also uses milk and soy.','facility',['milk','soy']),lab),[]);
 assert.deepEqual(cross_problems('해당 없음',ok('None','none',[]),lab),[]);
 assert.ok(cross_problems('메밀을 사용한 시설에서 제조',ok('wheat','facility',['gluten']),lab).length>0,'메밀은 밀이 아님 → 밀 추가로 충돌');
});

// ───── N: 원재료 원산지 ─────
test('N: 국가명 동의 표현(한국어·프랑스어·영어)은 같은 나라, 다른 나라는 구분',()=>{
 const same=[['국산','Corée'],['국산','Corée du Sud'],['국산','Republic of Korea'],['국산','Korea'],['이탈리아산','Italie'],['이탈리아산','Italy'],['미국산','États-Unis'],['미국산','USA'],['중국산','Chine'],['튀르키예산','Turquie']];
 for(const [s,t] of same)assert.deepEqual(origin_problems('x',s,{name_text:'y',origin_text:t}),[],`${s} → ${t}`);
 for(const [s,t,re] of [['국산','Italie',/변경/],['이탈리아산','Corée',/변경/],['국산',null,/누락/],['국산','',/누락/],['국산','Atlantis',/대조할 수 없음/]])assert.match(origin_problems('x',s,{name_text:'y',origin_text:t}).join(),re,`${s} → ${t}`);
 assert.match(origin_problems('설탕',null,{name_text:'sucre',origin_text:'Brésil'}).join(),/등록되지 않은 원산지 추가/);
 assert.match(origin_problems('설탕',null,{name_text:'sucre du Brésil',origin_text:null}).join(),/원재료명에/);
 assert.deepEqual(origin_problems('설탕',null,{name_text:'sucre',origin_text:null}),[],'미등록 원산지를 추정해 요구하지 않음');
 assert.equal(countries_in('인도네시아산').has('ID'),true);assert.equal(countries_in('인도네시아산').has('IN'),false);
});
for(const c of countries)for(const k of packs)test(`N ${c} ${k}: 원산지 누락·임의 추가·다른 국가·원재료 간 교환은 원재료 줄 확정 안 함(원문 보존·확인 필요), 정상은 통과`,()=>{
 const p=demo(),good=run_with(p,c,k);assert.deepEqual(good.ai.problems,[]);
 const text=row(good.draft,'ingredients').text;assert.ok(text.length&&!/[가-힣]/.test(text));
 const cases=[
  ['누락',raw=>{ing_of(raw,'idx:0','1').origin_text=null;},/등록 원산지 누락/,'idx:0','1'],
  ['임의 추가',raw=>{ing_of(raw,'idx:0','2').origin_text=c==='fr'?'Chine':'China';},/등록되지 않은 원산지 추가/,'idx:0','2'],
  ['다른 국가',raw=>{ing_of(raw,'idx:1','1').origin_text=c==='fr'?'Chine':'China';},/원산지 변경/,'idx:1','1'],
  ['교환',raw=>{const a=ing_of(raw,'idx:0','1'),b=ing_of(raw,'idx:1','1');[a.origin_text,b.origin_text]=[b.origin_text,a.origin_text];},/원산지 변경/,'idx:0','1'],
  ['제조국으로 혼동',raw=>{ing_of(raw,'idx:1','1').origin_text=c==='fr'?'Corée du Sud':'Republic of Korea';},/원산지 변경/,'idx:1','1'],
 ];
 for(const [name,m,re,ref,path] of cases){
  const w=run_with(p,c,k,m);
  const hit=w.ai.components.find(x=>x.ref===ref).ingredients.find(x=>x.path===path);
  assert.equal(hit.conflict,true,name);assert.match(hit.note,re,name);assert.ok(w.ai.problems.some(x=>x.includes(`원재료 ${path}`)&&re.test(x)),name);
  const r=row(w.draft,'ingredients');
  assert.equal(r.status,'pending',name);assert.match(r.reason,/원문 보존/,name);assert.equal(r.text,row(fill_from_product(p,generate_draft(p,c,k)),'ingredients').text,`${name}: 한국어 원문 그대로`);
  assert.equal(r.emphasis,undefined);assert.equal(r.ai.uncertain,true);
  const res=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:w.draft.rows,all_rows:w.draft.rows,held_reasons:[],ai_issues:w.ai.problems});
  assert.ok(res.action.find(a=>a.id==='ai_check').lines.some(l=>re.test(l)),`${name}: 화면 사유`);
 }
});

// ───── O: 주의 문구 수정 후 한국어 원문 ─────
for(const c of countries)for(const k of packs)test(`O ${c} ${k}: 주의 문구를 직접 고쳐도 원재료·알레르기 한국어 원문이 현지어로 바뀌지 않음`,()=>{
 const p=demo(),{ai,draft}=run_with(p,c,k);
 const ko=row(draft,'ingredients').ai.source_text,al=row(draft,'allergens').ai.source_text;
 assert.match(ko,/쌀/);assert.match(al,/[가-힣]/);
 // 화면은 직접 고친 초안에도 AI 결과를 "고치지 않은 줄"에 다시 적용한다(with_ai) — 이 재적용이 원문을 덮던 오류
 const edited=edit_draft(draft,'precaution',c==='fr'?'Tenir à l’écart des enfants.':'Keep away from children.');
 const again=apply_ai_result(p,edited,ai);
 assert.equal(row(again,'ingredients').ai.source_text,ko);assert.equal(row(again,'allergens').ai.source_text,al);
 assert.equal(row(again,'ingredients').meaning,ko);
 assert.equal(row(again,'precaution').text.length>0,true);assert.equal(row(again,'precaution').meaning,null,'원문 없는 줄은 한국어 원문을 만들지 않음');assert.equal(row(again,'precaution').ai,undefined);
 assert.deepEqual(row(apply_ai_result(p,draft,ai),'ingredients'),row(draft,'ingredients'),'재적용은 결과를 바꾸지 않음(멱등)');
 // 복원·저장·재불러오기 뒤에도 유지
 const back=restored_entry(edited,draft,'precaution',{pinned:true,carry_edited:false});
 assert.equal(row(back,'ingredients').ai.source_text,ko);
 const i=input(p,c,k),store=create_work_store(memory(),ids),o=build(p,i,draft);
 store.save_temp(info,o.d,build(p,i,edited).out,new Date('2026-12-04T05:00:00Z'));
 const w=store.open(store.list()[0].id);
 assert.equal(row(w.saved.current.draft,'ingredients').ai.source_text,ko);assert.equal(row(w.saved.original,'allergens').ai.source_text,al);
});

// ───── P: 한글 제품명만 등록 ─────
function korean_only(){const p=demo();const f=p.source.fields.find(x=>x.key==='product.name_en');Object.assign(f,{raw:null,value:null,status:'missing',status_label:'미확인',usable:false});p.product_name={...p.product_name,en:null};return p;}
for(const c of countries)for(const k of packs)test(`P ${c} ${k}: 한글 제품명만 있을 때 AI 정상·꺼짐·빈 응답·실패 처리`,()=>{
 const p=korean_only(),ko=p.source.name_ko;assert.ok(ko&&/[가-힣]/.test(ko));
 const req=build_ai_request(p,c);assert.deepEqual(req.texts.find(t=>t.id==='product_name'),{id:'product_name',source:ko,source_lang:'ko'},'FR·SG 모두 한글 제품명을 요청에 포함');
 // AI 꺼짐: 빈칸이 아니라 한글 원문 보존 + 번역 필요
 const plain=fill_from_product(p,generate_draft(p,c,k)),r0=row(plain,'product_name');
 assert.equal(r0.text,ko);assert.equal(r0.status,'pending');assert.equal(r0.source_fill.translate,true);assert.match(r0.reason,/번역 필요/);
 // 정상 응답
 const ok=run_with(p,c,k),r1=row(ok.draft,'product_name');
 assert.equal(r1.text,c==='fr'?'TTEOKBOKKI EN GOBELET DÉMO':'DEMO CUP TTEOKBOKKI');assert.equal(r1.status,'candidate');assert.equal(r1.ai.source_text,ko);assert.equal(r1.ai.source_lang,'ko');
 // 빈 응답·응답 누락·불확실 응답: 원문 보존 + 번역 필요, 제품명을 지어내지 않음
 for(const [name,w] of [['빈 번역',run_with(p,c,k,null,{text:{product_name:''}})],['응답 누락',run_with(p,c,k,raw=>{raw.texts=raw.texts.filter(x=>x.id!=='product_name');})],['불확실',run_with(p,c,k,raw=>{raw.texts.find(x=>x.id==='product_name').uncertain=true;})]]){
  const r=row(w.draft,'product_name');assert.notEqual(r.status,'candidate',name);assert.ok(r.text===ko||name==='불확실',name);assert.ok(r.text.trim(),`${name}: 빈칸 아님`);
  assert.ok(r.source_fill.translate||r.ai?.uncertain,name);
 }
 // 요청 실패(응답 형식 오류)는 서버 핵심에서 invalid로 막혀 적용 자체가 없음 = AI 꺼짐과 같은 결과
 assert.throws(()=>validate_ai_response(req,{texts:'x'},'m'));
 // 등록 영문명 우선 정책 유지: 영문명이 있으면 한글 제품명으로 대체하지 않는다
 const en=demo();assert.equal(row(fill_from_product(en,generate_draft(en,c,k)),'product_name').text,'DEMO CUP TTEOKBOKKI');
 if(c==='sg')assert.ok(!build_ai_request(en,'sg').texts.some(t=>t.id==='product_name'));
});

// ───── 공통: 승인 상태 유지 ─────
for(const c of countries)for(const k of packs)test(`공통 ${c} ${k}: legal_approval=false, print_ready=false 유지`,()=>{
 const p=demo(),w=run_with(p,c,k,raw=>{ing_of(raw,'idx:0','1').origin_text=null;}),i=input(p,c,k),o=build(p,i,w.draft).out;
 assert.equal(o.legal_approval,false);assert.equal(o.print_ready,false);
 for(const r of w.draft.rows)assert.notEqual(r.status==='candidate'&&r.ai?.uncertain,true,'불확실 문구가 후보로 표시되지 않음');
});

// ───── 교차검증 보완 ─────
import {saved_ai_issues} from '../services/ai_translation.ts';
for(const c of countries)test(`M ${c}: 교차접촉 응답 null·구성품 응답 누락이어도 원문 보존·확인 필요(직접 함유만 정상 처리 금지)`,()=>{
 for(const [name,m] of [['cross null',raw=>{raw.components[1].cross_contact=null;}],['구성품 누락',raw=>{raw.components.splice(1,1);}]]){
  const p=demo(),w=run_with(p,c,'unit',m),a=row(w.draft,'allergens');
  assert.equal(a.status,'pending',name);assert.ok(a.text.includes('밀을 사용한 시설에서 제조'),`${name}: 원문 보존`);
  assert.ok(allergen_summary(p,c,w.ai).issues.some(x=>x.includes('교차접촉 번역 누락')),name);
 }
});
test('M: 밀 원문을 보리·호밀 등 다른 글루텐 곡물로 번역하면 확인 필요, 총칭 원문은 곡물명 허용',()=>{
 const lab=g=>g,mk=t=>({text:t,kind:'facility',groups:['gluten']});
 assert.match(cross_problems('밀을 사용한 시설에서 제조',mk('Fabriqué dans un atelier utilisant de l’orge.'),lab).join(),/곡물 표기/);
 assert.match(cross_problems('밀을 사용한 시설에서 제조',mk('Made in a facility using barley and wheat.'),lab).join(),/곡물 표기/);
 assert.match(cross_problems('밀을 사용한 시설에서 제조',mk('Fabriqué dans un atelier utilisant des céréales contenant du gluten.'),lab).join(),/곡물 표기/);
 assert.deepEqual(cross_problems('밀을 사용한 시설에서 제조',mk('Made in a facility using wheat.'),lab),[]);
 assert.deepEqual(cross_problems('글루텐 함유 곡류를 사용한 시설에서 제조',mk('Made in a facility using barley.'),lab),[]);
 assert.deepEqual(cross_problems('호밀을 사용한 시설에서 제조',mk('Fabriqué dans un atelier utilisant du seigle.'),lab),[]);
});
test('N: 원산지를 원재료명 안에 임의 삽입하거나 등록 원산지를 이름에 섞어도 확인 필요',()=>{
 assert.match(origin_problems('쌀','국산',{name_text:'riz de Chine',origin_text:'Corée'}).join(),/삽입/);
 assert.match(origin_problems('쌀','국산',{name_text:'riz coréen',origin_text:null}).join(),/누락/);
 assert.deepEqual(origin_problems('쌀','국산',{name_text:'riz',origin_text:'Corée'}),[]);
});
for(const c of countries)test(`P ${c}: AI uncertain=true 텍스트는 확정하지 않고 원문 보존(제품명·보관)`,()=>{
 const p=korean_only(),w=run_with(p,c,'unit',raw=>{for(const t of raw.texts)t.uncertain=true;});
 const r=row(w.draft,'product_name');assert.equal(r.text,p.source.name_ko);assert.equal(r.status,'pending');assert.equal(r.ai.uncertain,true);
 assert.equal(row(w.draft,'storage').text,'영하 18도 이하 보관, 해동 후 재냉동 금지');assert.equal(row(w.draft,'storage').status,'pending');
});
test('저장본에 남은 예전 AI 결과: 지우지 않고 현재 기준 재확인 필요로 알림',()=>{
 const p=demo(),w=run_with(p,'fr','unit');
 assert.deepEqual(saved_ai_issues(w.draft),[],'현재 검증을 통과한 결과는 알림 없음');
 const old=structuredClone(w.draft);
 old.rows.find(r=>r.key==='storage').text='Conserver à 18 °C maximum.';
 for(const r of old.rows)if(r.ai&&r.ai.checks)delete r.ai.checks;
 const issues=saved_ai_issues(old).join('\n');
 assert.match(issues,/보관 방법: 저장본 AI 번역.*부호/);assert.match(issues,/원재료: 저장본 AI 결과는/);assert.match(issues,/알레르기: 저장본 AI 결과는/);
 assert.equal(old.rows.find(r=>r.key==='storage').text,'Conserver à 18 °C maximum.','저장본은 바꾸지 않음');
});
