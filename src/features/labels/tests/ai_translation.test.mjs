// 12/4 박진혁: AI 번역·알레르기 후보 추출·강조 — 모의 응답으로만 검증한다(실제 OpenAI 호출 없음, 실제 응답 품질 검증 아님).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,restore_row} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {build_ai_request,ai_request_text,validate_ai_response,apply_ai_result,allergen_summary,meaning_problems,ai_result_for,ai_request_has_work} from '../services/ai_translation.ts';
import {create_translate_core} from '../server/ai_translate_core.ts';
import {text_segments} from '../services/text_segments.ts';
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
const run=(p,c,k,o)=>{const req=build_ai_request(p,c);const ai=validate_ai_response(req,mock(req,o),'test-model');return {req,ai,draft:apply_ai_result(p,fill_from_product(p,generate_draft(p,c,k)),ai)};};

test('요청: 허용된 최소 원문만(제조원·주소·수치·사업자 없음), 원재료는 구성품 ref·경로로, 국가별로 필요한 것만',()=>{
 const p=demo();const fr=build_ai_request(p,'fr'),sg=build_ai_request(p,'sg');
 assert.deepEqual(fr.texts.map(t=>t.id),['product_name','storage','instructions']);
 assert.deepEqual(sg.texts.map(t=>t.id),['storage'],'SG는 영문 제품명·조리법이 이미 있어 번역 불필요');
 assert.deepEqual(fr.components.map(c=>c.ref),['idx:0','idx:1']);assert.deepEqual(fr.components[1].ingredients.map(i=>i.path),['1','2','3']);
 const all=JSON.stringify(fr)+ai_request_text(fr);
 for(const bad of ['가상떡공방','manufacturer','address','166','net_content','lot','batch'])assert.ok(!all.includes(bad),bad);
 assert.ok(ai_request_has_work(fr));
});
test('FR 개별포장: 번역 적용, 원재료 구조·순서 보존, 대두추출분말 굵게(위치), 상세 보관 문구 번역, 수치·생산분·제조원 줄 불변',()=>{
 const p=demo(),plain=fill_from_product(p,generate_draft(p,'fr','unit'));const {draft:d}=run(p,'fr','unit');
 assert.equal(row(d,'product_name').text,'TTEOKBOKKI EN GOBELET DÉMO');assert.equal(row(d,'product_name').status,'candidate');assert.equal(row(d,'product_name').ai.source_text,'DEMO CUP TTEOKBOKKI');
 const i=row(d,'ingredients');
 assert.equal(i.text,'gâteau de riz coréen démo: riz (Corée), sel raffiné, alcool éthylique / sauce en poudre démo: tomate en poudre (Italie), sucre, extrait de soja en poudre (Corée)');
 // 2026-12-10: 원재료 이름 전체가 아니라 알레르기 물질 이름(soja)만 굵게(EU 제21조).
 assert.deepEqual(text_segments(i.text,i.emphasis).filter(s=>s.bold).map(s=>s.text),['soja']);
 assert.equal(row(d,'storage').text,'Conserver à -18 °C maximum. Ne pas recongeler après décongélation.');assert.equal(row(d,'storage').ai.source_text,'영하 18도 이하 보관, 해동 후 재냉동 금지');
 // 2026-12-10: FR은 "Contient :" 줄 없음(원재료 목록 강조로 표시) · 혼입 가능 문구만 남음.
 assert.equal(row(d,'allergens').text,'Fabriqué dans un atelier utilisant du blé.');
 for(const k of ['net_weight','production_date','expiry_date','lot','origin','manufacturer','exporter','importer','operator','nutrition'])assert.deepEqual(row(d,k),row(plain,k),k);
 assert.ok(d.rows.every(r=>!/\*\*|<|>/.test(r.text)),'HTML·Markdown 없음');
});
// 2026-12-13(담당자 결정): 원재료 줄 안 강조·알레르기 줄 합치기는 FR만. SG는 예전처럼 별도 Contains 줄.
test('SG: Contains 문구(시연용)와 교차접촉 분리, 원재료는 굵게 없음, 해당 없음은 교차접촉 문장에 없음',()=>{
 const {draft:d}=run(demo(),'sg','unit');
 assert.equal(row(d,'allergens').text,['Contains: soybean.','Manufactured in a facility that also processes wheat.'].join('\n'));
 assert.equal(row(d,'ingredients').emphasis.length,0);
 assert.equal(row(d,'instructions').text.startsWith('Add 60 ml'),true,'SG 조리법은 영문 원문 그대로(번역 대상 아님)');
});
test('외박스: 보관 줄은 AI로 채우지 않고, 조리 방법·원재료·알레르기는 개별포장과 같은 결과(2026-12-12 조리 방법 외박스 적용)',()=>{
 const {draft:d}=run(demo(),'fr','outer'),{draft:u}=run(demo(),'fr','unit');
 assert.equal(row(d,'storage').text,'');assert.ok(row(d,'instructions').text);assert.equal(row(d,'instructions').text,row(u,'instructions').text);
 assert.ok(row(d,'ingredients').text.startsWith('gâteau de riz coréen démo'));assert.equal(row(d,'allergens').text,'Fabriqué dans un atelier utilisant du blé.');
});
test('알레르기(기존 오류): "해당 없음" 전체 원문만 해당 없음, "밀을 사용한 시설에서 제조"는 밀 교차접촉, 다른 부정문은 그대로 미분류',()=>{
 const a=review_allergens(demo(),'fr').components;
 assert.equal(a[0].cross_state,'not_applicable');assert.equal(a[0].cross.length,0);
 assert.deepEqual(a[1].cross.map(x=>[x.raw,x.group,x.category]),[['밀','gluten','listed_candidate']]);
 const b=review_allergens(demo({cross:['해당 없음 (단, 같은 시설에서 땅콩 사용)','같은 시설에서 대두·우유 사용']}),'sg').components;
 assert.equal(b[0].cross_state,'reported');assert.equal(b[0].cross[0].category,'unknown','복합 문장은 해당 없음으로 보지 않음');
 assert.deepEqual(b[1].cross.map(x=>x.group),['soy','milk']);
});
test('미확인 원재료: 후보를 확정 함유로 쓰지 않고 알레르기 줄 보류 + 확인 필요, 원재료 줄도 채우지 않음',()=>{
 const p=demo({confirmed:false});const {draft:d}=run(p,'fr','unit');
 assert.equal(row(d,'allergens').status,'pending');assert.ok(!row(d,'allergens').text.includes('Contient'));
 assert.ok(allergen_summary(p,'fr',run(p,'fr','unit').ai).issues.some(x=>x.includes('원재료 미확인')));
 assert.notEqual(row(d,'ingredients').status,'candidate');
});
test('AI 없음·꺼짐: 초안 그대로, 원재료별 알레르기 정보 없음은 확인 필요(없음으로 보지 않음)',()=>{
 const p=demo();const plain=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.deepEqual(apply_ai_result(p,plain,null),plain);
 assert.ok(allergen_summary(p,'sg',null).issues.some(x=>x.includes('원재료별 알레르기 정보 없음')));
 const reg=allergen_summary(demo({registered:['대두']}),'sg',null);assert.ok(!reg.issues.some(x=>x.includes('정보 없음')));assert.equal(reg.direct[0].sources[0].via,'registered');
});
test('같은 이름 구성품(id 있음): ref로 연결해 번역·알레르기가 섞이지 않음, 화면 이름은 순번으로 구분',()=>{
 const p=demo({ids:true,same_name:true});const req=build_ai_request(p,'sg');
 assert.deepEqual(req.components.map(c=>c.ref),['id:c-1','id:c-2']);
 const res=mock(req);res.components[0].name_text='rice cake A';res.components[1].name_text='rice cake B';
 const ai=validate_ai_response(req,res,'m');const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'sg','unit')),ai);
 assert.ok(row(d,'ingredients').text.startsWith('rice cake A: rice (Korea)'));assert.ok(row(d,'ingredients').text.includes('/ rice cake B: tomato powder (Italy)'));
 assert.deepEqual(allergen_summary(p,'sg',ai).direct[0].sources.map(s=>[s.ref,s.component,s.path]),[['id:c-2','데모 쌀떡 (2)','3']]);
 assert.deepEqual(review_allergens(p,'sg').components.map(c=>c.name),['데모 쌀떡 (1)','데모 쌀떡 (2)']);
});
test('응답 검증: 잘못된 ref·누락 경로·추가 경로·중복·HTML/Markdown·숫자·부정 의미 변경은 적용하지 않거나 불확실',()=>{
 const p=demo(),req=build_ai_request(p,'fr');
 const wrong=validate_ai_response(req,mock(req,{wrong_ref:true}),'m');assert.ok(wrong.problems.some(x=>x.includes('누락')));assert.ok(wrong.problems.some(x=>x.includes('요청하지 않은 구성품')));
 const d1=apply_ai_result(p,fill_from_product(p,generate_draft(p,'fr','unit')),wrong);assert.equal(row(d1,'ingredients').source_fill.translate,true,'구성품 누락이면 원재료 줄은 번역 필요 유지');
 const miss=validate_ai_response(req,mock(req,{drop_path:'2'}),'m');assert.equal(miss.components[0].complete,false);
 const extra=validate_ai_response(req,mock(req,{extra_path:true}),'m');assert.equal(extra.components[0].complete,false);
 const md=validate_ai_response(req,mock(req,{markup:true}),'m');assert.ok(md.components[1].ingredients.find(i=>i.source==='설탕').uncertain);
 const num=validate_ai_response(req,mock(req,{text:{storage:'Conserver à -20 °C. Ne pas recongeler.'}}),'m');assert.ok(num.texts.find(t=>t.id==='storage').uncertain);
 const neg=validate_ai_response(req,mock(req,{text:{storage:'Conserver à -18 °C maximum. Recongeler après décongélation.'}}),'m');assert.ok(neg.texts.find(t=>t.id==='storage').note.includes('부정 의미 누락'));
 const d2=apply_ai_result(p,fill_from_product(p,generate_draft(p,'fr','unit')),neg);assert.equal(row(d2,'storage').status,'pending');
 const dup=mock(req);dup.texts.push(dup.texts[0]);assert.ok(validate_ai_response(req,dup,'m').problems.some(x=>x.includes('중복')));
 assert.throws(()=>validate_ai_response(req,{texts:'x'},'m'),/형식/);
 const bad=mock(req);bad.components[1].ingredients[2].allergens=[{group:'pollen',basis:'x'}];assert.throws(()=>validate_ai_response(req,bad,'m'),/형식/,'목록 밖 분류는 형식 오류');
 assert.deepEqual(meaning_problems('0,5 g 설탕','0.5 g sugar','en'),[],'정상 현지화(소수점) 허용');
 assert.ok(meaning_problems('60 ml','60 l','fr').includes('단위 변경'));
});
test('직접 수정 보호: 고친 줄은 AI 결과로 덮지 않고, 고치면 굵게 위치가 사라지며, 복원하면 다시 생김',()=>{
 const p=demo();const {ai,draft:d}=run(p,'fr','unit');
 const edited=edit_draft(fill_from_product(p,generate_draft(p,'fr','unit')),'storage','Mon texte');
 assert.equal(row(apply_ai_result(p,edited,ai),'storage').text,'Mon texte');
 const e2=edit_draft(d,'ingredients','riz, sel');assert.equal(row(e2,'ingredients').emphasis,undefined);assert.equal(row(e2,'ingredients').ai,undefined);
 assert.ok(row(restore_row(e2,d,'ingredients'),'ingredients').emphasis.length>0);
});
test('늦은 응답·다른 제품/국가 응답은 적용하지 않음(요청 원문·번역 원문·국가 모두 같을 때만)',()=>{
 const p=demo(),req=build_ai_request(p,'fr'),json=JSON.stringify(req),ai=validate_ai_response(req,mock(req),'m');
 assert.equal(ai_result_for({status:'ok',result:ai,asked:json,got:json},json,'fr'),ai);
 assert.equal(ai_result_for({status:'ok',result:ai,asked:json,got:json},json,'sg'),null);
 assert.equal(ai_result_for({status:'ok',result:ai,asked:'old',got:'old'},json,'fr'),null,'원문이 바뀐 뒤 도착');
 assert.equal(ai_result_for({status:'ok',result:ai,asked:json,got:'server-different'},json,'fr'),null);
 assert.equal(ai_result_for({status:'failed',asked:json,got:null},json,'fr'),null);
 assert.equal(apply_ai_result(p,generate_draft(p,'sg','unit'),ai).rows.every((r,i)=>r===generate_draft(p,'sg','unit').rows[i]||r.text===generate_draft(p,'sg','unit').rows[i].text),true,'국가가 다르면 적용 안 함');
});
test('서버 핵심: 꺼짐·빈 요청·길이·민감정보는 호출 안 함, 같은 원문은 캐시, 동시 요청은 1회, 실패는 잠시 기억, 호출량 제한, 시간 초과',async()=>{
 const p=demo(),req=build_ai_request(p,'fr');let calls=0;
 const call=async(r)=>{calls++;await new Promise(x=>setTimeout(x,5));return mock(r);};
 assert.equal((await create_translate_core({model:null,call_model:call}).translate(req,'a')).status,'disabled');
 const core=create_translate_core({model:'m',call_model:call,check_safe:()=>[]});
 const [a,b]=await Promise.all([core.translate(req,'a'),core.translate(req,'a')]);assert.equal(calls,1,'동시 요청 1회');assert.equal(a.status,'ok');assert.equal(b.status,'ok');
 const c=await core.translate(req,'a');assert.equal(c.cached,true);assert.equal(calls,1,'캐시 재사용');
 assert.equal((await core.translate({...req,texts:[],components:[]},'a')).status,'empty');
 assert.equal((await core.translate({...req,texts:[{id:'storage',source:'x'.repeat(9000),source_lang:'ko'}]},'a')).status,'too_large');
 assert.equal((await create_translate_core({model:'m',call_model:call,check_safe:()=>['전화번호']}).translate(req,'a')).status,'unsafe');assert.equal(calls,1);
 let fails=0;const failing=create_translate_core({model:'m',call_model:async()=>{fails++;throw new Error('boom');},check_safe:()=>[]});
 assert.equal((await failing.translate(req,'a')).status,'failed');assert.equal((await failing.translate(req,'a')).status,'failed');assert.equal(fails,1,'실패 직후 재호출 안 함');
 const invalid=create_translate_core({model:'m',call_model:async()=>({nope:1}),check_safe:()=>[]});assert.equal((await invalid.translate(req,'a')).status,'invalid');
 let n=0;const limited=create_translate_core({model:'m',call_model:async(r)=>mock(r),check_safe:()=>[],limits:{per_client_per_min:2}});
 for(const c of ['fr','sg','fr'])void c;
 const variants=[build_ai_request(p,'fr'),build_ai_request(p,'sg'),build_ai_request(demo({storage_text:'서늘한 곳에 보관'}),'sg')];
 const out=[];for(const v of variants)out.push((await limited.translate(v,'x')).status);n=out.filter(s=>s==='rate_limited').length;assert.equal(n,1,'요청자별 분당 제한');
 const slow=create_translate_core({model:'m',call_model:(r,m,signal)=>new Promise((_,rej)=>signal.addEventListener('abort',()=>rej(new Error('aborted')))),check_safe:()=>[],limits:{timeout_ms:20}});
 const t=await slow.translate(req,'a');assert.equal(t.status,'failed');assert.match(t.message,/시간/);
});
test('검토 결과·출력: 번역 필요 목록에 한글 제조국(제조원은 입력 칸만), AI 불확실·알레르기 확인 필요 표시, Excel 상태·법적 승인 제한 유지',()=>{
 const p=demo();const plain=fill_from_product(p,generate_draft(p,'fr','unit'));
 const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:plain.rows,all_rows:plain.rows,held_reasons:[],allergen_issues:allergen_summary(p,'fr',null).issues});
 const tr=r.action.find(a=>a.id==='translate').lines.join(' ');assert.ok(!tr.includes('제조원'),'2026-12-13: 제조원은 [제조원 (선택)] 입력만 써서 번역 대상이 아님');
 assert.ok(r.action.find(a=>a.id==='allergen_check'));
 const req=build_ai_request(p,'fr');const ai=validate_ai_response(req,mock(req,{text:{storage:'Conserver à -18 °C maximum. Recongeler après décongélation.'}}),'m');
 const d=apply_ai_result(p,plain,ai);const r2=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:d.rows,all_rows:d.rows,held_reasons:[],ai_issues:ai.problems});
 assert.ok(r2.action.find(a=>a.id==='ai_check').lines.some(l=>l.includes('보관')));
 assert.ok(!(r2.action.find(a=>a.id==='translate')?.lines??[]).some(l=>l.startsWith('보관')),'AI가 시도한 줄은 번역 필요와 중복 표시 안 함');
});
test('굵게 조각: 범위 밖·겹침 위치는 버림',()=>{
 assert.deepEqual(text_segments('abcdef',[{start:1,end:3},{start:2,end:4},{start:5,end:99}]),[{text:'a',bold:false},{text:'bc',bold:true},{text:'def',bold:false}]);
 assert.deepEqual(text_segments('abc'),[{text:'abc',bold:false}]);
});

// 12/4 실제 호출 전 보완: 외부 전송 허용(기본 차단)·요청 결정·늦은 응답 저장 위치
import {check_ai_access,load_ai_allowlist,reserve_ai_call,ai_request_hash,is_same_origin} from '../server/ai_access.ts';
import {ai_entry_key,ai_should_request} from '../services/ai_translation.ts';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('외부 전송 허용: 승인 목록이 없으면 모두 차단, 코드·서버 제품명·요청 원자료 해시가 모두 맞을 때만 허용, 공용 DB 연결 시 차단',()=>{
 const demo_p={code:'p-demo',name_ko:'데모 컵떡볶이'},req=build_ai_request(demo(),'fr'),h=ai_request_hash(req);
 const ok_entry={code:'p-demo',name_ko:'데모 컵떡볶이',requests:{fr:h}};
 assert.equal(check_ai_access(demo_p,[],false,req).ok,false);
 assert.equal(check_ai_access(demo_p,[{...ok_entry,name_ko:'다른 이름'}],false,req).ok,false,'코드만 맞으면 차단');
 assert.equal(check_ai_access({code:'demo-tteokbokki',name_ko:'테스트 떡볶이'},[ok_entry],false,req).ok,false,'다른 기본 등록 제품 차단');
 assert.equal(check_ai_access(demo_p,[ok_entry],true,req).ok,false,'공용 DB 연결 환경 차단');
 assert.equal(check_ai_access(demo_p,[{code:'p-demo',name_ko:'데모 컵떡볶이'}],false,req).ok,false,'해시 미등록 차단');
 assert.equal(check_ai_access(demo_p,[ok_entry],false,build_ai_request(demo(),'sg')).ok,false,'다른 수출국 해시 없음 차단');
 const changed=build_ai_request(demo({storage_text:'서늘한 곳에 보관'}),'fr');
 assert.match(check_ai_access(demo_p,[ok_entry],false,changed).reason,/원자료가 바뀌어/,'승인 뒤 원자료 변경 차단');
 assert.equal(check_ai_access(demo_p,[ok_entry],false,req).ok,true);
 const root=mkdtempSync(join(tmpdir(),'labels-ai-allow-'));
 assert.deepEqual(load_ai_allowlist(root),[],'파일 없음 = 빈 목록');
 mkdirSync(join(root,'private_data'));writeFileSync(join(root,'private_data','labels_ai_allowlist.json'),'{깨짐');assert.deepEqual(load_ai_allowlist(root),[]);
 writeFileSync(join(root,'private_data','labels_ai_allowlist.json'),JSON.stringify([{code:'p-demo',name_ko:'데모 컵떡볶이'},{code:1}]));assert.deepEqual(load_ai_allowlist(root),[{code:'p-demo',name_ko:'데모 컵떡볶이'}]);
});
test('승인 호출 횟수 장부: 국가별 상한, 호출 직전 기록, 다시 읽어도(재시작) 유지, 상한 미설정·장부 손상은 차단',()=>{
 const root=mkdtempSync(join(tmpdir(),'labels-ai-ledger-'));mkdirSync(join(root,'private_data'));
 const appr=[{code:'p-demo',name_ko:'데모 컵떡볶이',max_calls:{fr:1,sg:1}}];
 assert.equal(reserve_ai_call('p-demo','fr',appr,root).ok,true);
 assert.equal(reserve_ai_call('p-demo','fr',appr,root).ok,false,'FR 두 번째 차단');
 assert.equal(reserve_ai_call('p-demo','sg',appr,root).ok,true);
 assert.equal(reserve_ai_call('p-demo','sg',appr,root).ok,false,'SG 두 번째 차단');
 const ledger=JSON.parse(readFileSync(join(root,'private_data','labels_ai_call_ledger.json'),'utf8'));
 assert.deepEqual(ledger.calls.map(c=>c.country),['fr','sg'],'총 2회만 기록');
 assert.equal(reserve_ai_call('p-demo','fr',[{code:'p-demo',name_ko:'데모 컵떡볶이'}],root).ok,false,'상한 미설정 차단');
 assert.equal(reserve_ai_call('p-other','fr',appr,root).ok,false,'다른 제품 차단');
 const root2=mkdtempSync(join(tmpdir(),'labels-ai-ledger-'));mkdirSync(join(root2,'private_data'));writeFileSync(join(root2,'private_data','labels_ai_call_ledger.json'),'{깨짐');
 assert.equal(reserve_ai_call('p-demo','fr',appr,root2).ok,false,'장부 손상 차단');
});
test('서버 핵심: 예약은 실제 호출 직전에만 — 캐시 재사용은 예약·호출 없음, 예약 거부 시 호출 없음',async()=>{
 let calls=0,reserves=0;const req=build_ai_request(demo(),'sg');
 const core=create_translate_core({model:'m',call_model:async(r)=>{calls++;return mock(r);}});
 const reserve=()=>{reserves++;return reserves>1?{ok:false,reason:'상한'}:{ok:true};};
 assert.equal((await core.translate(req,'a',{reserve})).status,'ok');
 const again=await core.translate(req,'a',{reserve});
 assert.equal(again.status,'ok');assert.equal(again.cached,true);
 assert.equal(calls,1);assert.equal(reserves,1,'캐시 재사용은 예약 안 함');
 const other=build_ai_request(demo({storage_text:'서늘한 곳에 보관'}),'sg');
 const blocked=await core.translate(other,'a',{reserve});
 assert.equal(blocked.status,'not_approved');assert.equal(calls,1,'예약 거부 시 호출 없음');
});
test('자동 요청 결정: 원문별 저장이라 늦게 온 이전 원문 응답이 최신 결과를 덮지 않고 재요청도 없음, 불러온 초안·꺼짐·진행 중이면 요청 안 함',()=>{
 const p=demo(),old_req=JSON.stringify(build_ai_request(p,'fr')),new_req=JSON.stringify(build_ai_request(demo({storage_text:'서늘한 곳에 보관'}),'fr'));
 const k='p|fr',store={};
 store[ai_entry_key(k,new_req)]={status:'ok',asked:new_req,got:new_req,result:null};
 store[ai_entry_key(k,old_req)]={status:'ok',asked:old_req,got:old_req,result:null}; // 늦게 온 이전 응답
 assert.notEqual(ai_entry_key(k,old_req),ai_entry_key(k,new_req));
 assert.equal(store[ai_entry_key(k,new_req)].asked,new_req,'최신 결과 유지');
 const base_o={has_work:true,disabled:false,pinned:false,inflight:false};
 assert.equal(ai_should_request({...base_o,entry:store[ai_entry_key(k,new_req)]}),false,'이미 받은 원문은 재요청 없음');
 assert.equal(ai_should_request({...base_o,entry:undefined}),true);
 for(const o of [{pinned:true},{disabled:true},{inflight:true},{has_work:false}])assert.equal(ai_should_request({...base_o,...o,entry:undefined}),false,JSON.stringify(o));
});
test('같은 사이트 확인: Origin 호스트와 요청 Host 비교(127.0.0.1·localhost 각각 허용, 다른 사이트·누락 차단)',()=>{
 assert.equal(is_same_origin('http://127.0.0.1:3100','127.0.0.1:3100'),true);
 assert.equal(is_same_origin('http://localhost:3000','localhost:3000'),true);
 assert.equal(is_same_origin('http://evil.example','127.0.0.1:3100'),false);
 assert.equal(is_same_origin('http://127.0.0.1:3101','127.0.0.1:3100'),false);
 assert.equal(is_same_origin(null,'127.0.0.1:3100'),false);
 assert.equal(is_same_origin('null','127.0.0.1:3100'),false);
});

// 2026-12-11(최유진, 담당자 요청): 모의 응답으로만 검증(실제 OpenAI 호출 없음).
test('자동 재번역: 확인 필요 사항이 있으면 그 내용을 붙여 1회 다시 번역하고, 줄었을 때만 쓴다',async()=>{
 const {ai_findings,ai_retranslate_max}=await import('../server/ai_translate_core.ts');
 const p=demo(),req=build_ai_request(p,'fr');
 const bad={text:{storage:'Conserver à -18 °C maximum.'}};   // 재냉동 금지(부정) 누락 → 검사 문제
 assert.ok(ai_findings(validate_ai_response(req,mock(req,bad),'m')).length>0,'문제 있는 응답');
 assert.deepEqual(ai_findings(validate_ai_response(req,mock(req),'m')),[],'정상 응답은 확인 필요 없음');
 assert.equal(ai_retranslate_max,1);
 // ① 첫 응답 문제 → findings를 붙여 재번역 → 고쳐진 결과 사용
 const seen=[];const fixed=create_translate_core({model:'m',check_safe:()=>[],call_model:async(r,m,s,findings)=>{seen.push(findings??null);return findings?mock(r):mock(r,bad);}});
 const a=await fixed.translate(req,'a');
 assert.equal(a.status,'ok');assert.equal(seen.length,2);assert.equal(seen[0],null);
 assert.ok(seen[1].some(f=>f.startsWith('storage:')),'재번역 요청에 확인 필요 사항(storage) 포함');
 assert.deepEqual(ai_findings(a.result),[],'고쳐진 재번역 결과 사용');
 assert.equal((await fixed.translate(req,'a')).cached,true);assert.equal(seen.length,2,'캐시는 재번역 결과');
 // ② 재번역이 나아지지 않으면 첫 결과 유지, 재번역은 1회뿐
 let n=0;const same=create_translate_core({model:'m',check_safe:()=>[],call_model:async(r)=>{n++;return mock(r,bad);}});
 const b=await same.translate(req,'a');assert.equal(n,2,'재번역 1회만');assert.ok(ai_findings(b.result).length>0,'남은 확인 필요는 그대로(화면 AI 번역 확인 필요)');
 // ③ 재번역 실패(예외)여도 첫 결과로 ok
 let k=0;const flaky=create_translate_core({model:'m',check_safe:()=>[],call_model:async(r,m,s,f)=>{k++;if(f)throw new Error('boom');return mock(r,bad);}});
 const c=await flaky.translate(req,'a');assert.equal(c.status,'ok');assert.equal(k,2);
 // ④ 호출량 제한·승인 장부가 막으면 재번역하지 않는다
 let q=0;const limited=create_translate_core({model:'m',check_safe:()=>[],limits:{per_client_per_min:1},call_model:async(r)=>{q++;return mock(r,bad);}});
 assert.equal((await limited.translate(req,'a')).status,'ok');assert.equal(q,1,'분당 제한이면 재번역 안 함');
 let r2=0,res=0;const ledger=create_translate_core({model:'m',check_safe:()=>[],call_model:async(r)=>{r2++;return mock(r,bad);}});
 await ledger.translate(req,'a',{reserve:()=>(++res===1?{ok:true}:{ok:false,reason:'한도'})});assert.equal(r2,1,'승인 장부가 막으면 재번역 안 함');assert.equal(res,2);
 // ⑤ 정상 응답이면 재번역 없음
 let z=0;const clean=create_translate_core({model:'m',check_safe:()=>[],call_model:async(r)=>{z++;return mock(r);}});
 await clean.translate(req,'a');assert.equal(z,1);
});
test('자동 재번역 연결(소스 검사): 서버는 review_findings로만 넘기고 지시문에 고치는 규칙, 지시 버전 v4',()=>{
 const server=readFileSync(new URL('../server/ai_translate_server.ts',import.meta.url),'utf8');
 assert.ok(server.includes("...(findings?.length ? { review_findings: findings } : {})"));
 assert.ok(server.includes('If the input has review_findings')&&server.includes('Never add content to satisfy a finding.'));
 assert.ok(readFileSync(new URL('../services/ai_translation.ts',import.meta.url),'utf8').includes("ai_prompt_version = 'labels-ai-prompt-v14'"));
});

// 2026-12-12(담당자 지적): 구성품 이름이 그 구성품의 원재료 이름으로 바뀌면 잡아서 원문 보존·확인 필요·자동 재번역 사유로 남긴다.
test('구성품 이름을 원재료 이름으로 바꾼 AI 번역은 쓰지 않는다',()=>{
 const p=demo(),req=build_ai_request(p,'sg');
 const res=mock(req);const sauce=res.components.find(c=>c.ingredients.some(i=>i.name_text==='tomato powder'));
 sauce.name_text='Tomato Powder';
 const ai=validate_ai_response(req,res,'test-model');
 const comp=ai.components.find(c=>c.name_text==='Tomato Powder');
 assert.match(comp.name_conflict,/원재료 이름\(tomato powder\)으로 바뀜/);
 assert.ok(ai.problems.some(x=>x.includes('원재료 이름(tomato powder)으로 바뀜')),'자동 재번역 사유(problems)에 포함');
 const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'sg','unit')),ai);
 const r=row(d,'ingredients');assert.equal(r.status,'pending');assert.ok(!r.text.includes('Tomato Powder:'),r.text);assert.match(r.reason,/원재료 이름/);
 // 정상(구성품 이름 번역) 응답은 문제 없음
 assert.ok(validate_ai_response(req,mock(req),'test-model').components.every(c=>!c.name_conflict));
 assert.ok(readFileSync(new URL('../server/ai_translate_server.ts',import.meta.url),'utf8').includes('Never replace a component name with one of its ingredients'));
});
