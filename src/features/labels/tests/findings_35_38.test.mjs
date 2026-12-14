// 12/8 발견 사항 35~38: 최종 저장 차단·원재료 기반 알레르기 누락 의심·SG 영문 제품명·SG 영문 보관 방법.
// 모의 제품 응답·모의 Supabase만 사용한다(실제 DB·AI·제품 API·법령 API 접근 없음). ★ 소스 문자열 검사는 화면 연결 확인용이며 실제 UI 동작 검증이 아니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request} from '../services/ai_translation.ts';
import {review_allergens,suspect_groups_in} from '../services/allergen_review.ts';
import {english_storage_text,language_guess} from '../services/ai_checks.ts';
import {label_review_result,conditional_row_keys} from '../services/review_display.ts';
import {final_save_blockers,final_blocker_message,final_blocking_action_ids,final_nonblocking_action_ids} from '../services/final_save_gate.ts';
import {run_save} from '../services/save_session.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};   // 필드 상태를 바꾼 뒤 요약 건수를 다시 맞춘다(검증기가 요구)
const confirm=(r,key,value)=>{let f=r.fields.find(x=>x.key===key);if(!f){f={...r.fields.find(x=>x.key==='product.cooking_en'),key,field:key.split('.')[1]};r.fields.push(f);}Object.assign(f,{raw:value,value,status:'confirmed',status_label:'확인됨',usable:true});return resummary(r);};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];
// 구성품 하나에 원재료를 덧붙인 가상 제품(원재료 필드는 확인됨으로).
const product=(mutate)=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mutate?.(r);return map_product(validate_product(resummary(r)));};
const ing=(name,name_en=null,allergens=[],children=[])=>({name,name_en,origin:null,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children});
const with_ing=(...items)=>product(r=>{r.components[0].ingredients.push(...items);});
const issues_of=(p,c,ai=null)=>allergen_summary(p,c,ai).issues;
const suspect_lines=(p,c,ai=null)=>allergen_summary(p,c,ai).suspicions;
// 12/9: 데모 제품의 다른 원재료(예: FR 참깨)도 allergen_status가 없으면 의심으로 남으므로, 대상 원재료 이름이 든 줄만 센다.
const lines_for=(p,c,name,ai=null)=>suspect_lines(p,c,ai).filter(x=>x.includes(` · ${name}:`));   // 12/8 추가 보완: 의심 후보는 issues와 분리된 suspicions로 제공(알레르기 줄 보류 판단과 섞지 않음)

// ───── 36: 원재료명 기반 알레르기 누락 의심 ─────
test('36 건어묵 등 원재료에 어류 단서가 있는데 등록 알레르기에 어류가 없으면 "확인 필요"로만 알리고 함유로 단정하지 않는다(FR·SG, 하위 원재료·영문명 포함)',()=>{
 for(const c of ['fr','sg']){
  const direct=lines_for(with_ing(ing('건어묵')),c,'건어묵');
  assert.equal(direct.length,1,`${c}`);assert.ok(direct[0].includes('건어묵')&&direct[0].includes('어류')&&direct[0].includes('표시 필요 여부 확인')&&direct[0].includes('함유 단정 불가'));
  assert.ok(!/포함되어 있습니다|함유합니다/.test(direct[0]),'확정 문구 아님');
  assert.equal(lines_for(with_ing(ing('특제 소스',null,[],[ing('멸치액젓')])),c,'멸치액젓').length,1,'하위 원재료');
  assert.equal(lines_for(with_ing(ing('특제 육수','Anchovy stock')),c,'특제 육수').length,1,'영문명');
 }
 const p=with_ing(ing('건어묵'));
 // 라벨 알레르기 줄(등록 알레르기 기반)은 후보로 바뀌지 않는다
 const d=fill_from_product(p,generate_draft(p,'sg','unit'));assert.ok(!/어류|어묵/.test(row(d,'allergens').text),'의심 후보를 알레르기 줄에 넣지 않음');
 assert.equal(review_allergens(p,'sg').direct_count,review_allergens(product(),'sg').direct_count,'직접 함유 등록 건수 불변');
});
test('36 (12/9 변경) 등록 allergens·AI 후보·교차접촉 등록으로는 의심이 풀리지 않고, 원재료의 allergen_status가 confirmed·not_applicable일 때만 풀린다',()=>{
 // 변경 이유: 채주현 합의(2026-12-09)가 "의심 해제 조건은 allergen_status가 confirmed 또는 not_applicable, 칸이 없거나 그 밖의 값이면 의심 유지"라서
 // 예전의 "등록된 어류면 중복 경고하지 않음" 기대값을 바꿨다. 등록 알레르기 사실 자체는 삭제하지 않는다(직접 함유·누락 차단은 그대로).
 const with_status=(v,al=['어류'])=>{const i=ing('건어묵',null,al);if(v!==undefined)i.allergen_status=v;return with_ing(i);};
 for(const c of ['fr','sg']){
  assert.equal(lines_for(with_ing(ing('건어묵',null,['어류'])),c,'건어묵').length,1,'등록된 어류여도 상태 칸이 없으면 유지');
  assert.equal(lines_for(with_ing(ing('건어묵',null,['생선'])),c,'건어묵').length,1,'별칭 등록도 유지');
  assert.equal(lines_for(with_ing(ing('건어묵',null,['우유'])),c,'건어묵').length,1,'다른 분류만 등록');
  for(const v of ['needs_check','missing',null,'weird'])assert.equal(lines_for(with_status(v),c,'건어묵').length,1,`상태 ${v}`);
  for(const v of ['confirmed','not_applicable'])assert.equal(lines_for(with_status(v,[]),c,'건어묵').length,0,`상태 ${v}`);
  const q=product(r=>{r.components[0].ingredients.push(ing('건어묵'));confirm(r,`component.${r.components[0].name}.cross_contact`,'같은 시설에서 어류 사용');});
  assert.equal(lines_for(q,c,'건어묵').length,1,'교차접촉 등록은 함유를 대신하지 않음');
 }
});
test('36 AI 알레르기 후보에 이미 어류가 있으면 같은 의심 경고를 만들지 않는다',()=>{
 const p=with_ing(ing('건어묵'));
 const refs=allergen_summary(p,'sg',null);void refs;
 // 구성품 ref는 component_ref.ts가 정한다 — 요청에서 실제 ref를 얻어 AI 결과를 만든다.
 const req=build_ai_request(p,'sg'),comp=req.components[0],path=comp.ingredients.find(i=>i.name==='건어묵').path;
 const ai={country:'sg',model:'mock',prompt_version:'v',schema_version:'v',texts:[],problems:[],components:req.components.map(c=>({ref:c.ref,source_name:c.name,name_text:c.name,name_back_ko:c.name,complete:true,cross:null,
  ingredients:c.ingredients.map(i=>({path:i.path,source:i.name,name_text:i.name,origin_text:null,back_ko:i.name,groups:i.name==='건어묵'?['fish']:[],uncertain:false,conflict:false,note:''}))}))};
 assert.ok(path);assert.equal(lines_for(p,'sg','건어묵',ai).length,1,'12/9 변경: AI 후보만으로는 최종 저장 차단이 풀리지 않으므로(49) 화면에도 같은 의심을 보인다');assert.equal(lines_for(p,'sg','건어묵').length,1,'AI 없이도 의심 경고');
});
test('36 오탐 방지: 비슷한 글자·다른 의미의 낱말(메밀·코코넛밀크·땅콩버터·eggplant·rice flour 등)과 SG 목록 밖 분류는 경고하지 않는다',()=>{
 const none=['쌀가루','Rice flour','메밀가루','Buckwheat','코코넛밀크','Coconut milk','가지','Eggplant','대구 사과','어른용 간식','오이','Codex','Selfish','숙주','게임','마늘','Mushroom','쇠고기','돼지고기'];
 for(const n of none)assert.deepEqual(suspect_groups_in(n,n,'fr'),[],`오탐: ${n}`);
 assert.equal(suspect_groups_in('아몬드우유',null,'sg')[0]?.group,'tree_nut','아몬드는 견과류로만(우유 아님)');
 assert.ok(!suspect_groups_in('아몬드우유',null,'sg').some(s=>s.group==='milk'));
 assert.equal(suspect_groups_in('땅콩버터','Peanut butter','sg').some(s=>s.group==='milk'),false,'땅콩버터는 유제품 아님');
 assert.equal(suspect_groups_in('땅콩버터',null,'sg').some(s=>s.group==='peanut'),true);
 assert.deepEqual(suspect_groups_in('게',null,'sg').map(s=>s.group),['crustacean'],'한 글자 "게"는 이름 전체일 때만');assert.deepEqual(suspect_groups_in('게시판',null,'sg'),[]);
 // SG에서 목록 밖인 분류(참깨·셀러리·겨자)는 후보를 만들지 않고 FR은 만든다. 2026-12-13 정정: 연체동물은 SFA 안내서 Table 2에 따라 SG에서 어류 후보다.
 assert.equal(suspect_groups_in('오징어',null,'sg')[0]?.group,'fish','SG: 오징어는 어류');assert.equal(suspect_groups_in('오징어',null,'fr')[0]?.group,'mollusc','FR: 오징어는 연체동물');
 for(const [name,group] of [['참기름','sesame'],['셀러리','celery'],['겨자','mustard']]){assert.deepEqual(suspect_groups_in(name,null,'sg'),[],`SG: ${name}`);assert.equal(suspect_groups_in(name,null,'fr')[0]?.group,group,`FR: ${name}`);}
 assert.equal(suspect_groups_in('건어묵',null,'sg')[0].group,'fish');assert.equal(suspect_groups_in('Tuna','Tuna','sg')[0].group,'fish');assert.equal(suspect_groups_in('밀가루',null,'sg')[0].group,'gluten');
 // 데모 제품(쌀가루·기장가루·참깨 등 기존 사례)은 새 경고를 만들지 않는다
 assert.equal(suspect_lines(product(),'sg').length,0,'기존 데모 제품 sg');
 // 12/9 변경: FR 데모의 참깨는 allergen_status가 없으므로(합의: 칸이 없으면 의심 유지) 1건으로 남는다 — 상태가 confirmed가 되면 사라진다.
 assert.equal(suspect_lines(product(),'fr').length,1,'기존 데모 제품 fr(참깨, 상태 칸 없음)');assert.ok(suspect_lines(product(),'fr')[0].includes('참깨'));
});
test('36 의심 경고는 최종 저장 차단 항목이 아니다(조치 필요로 보이되 막지 않음). 같은 원재료의 여러 분류는 한 줄, 같은 구성품 반복은 중복 없음',()=>{
 const p=with_ing(ing('건어묵 우유 소스'));
 const lines=suspect_lines(p,'sg');assert.equal(lines.length,1);assert.ok(lines[0].includes('어류')&&lines[0].includes('우유'));
 const result=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],allergen_issues:lines});
 assert.ok(result.action.some(a=>a.id==='allergen_check'),'조치 필요에는 보임');
 assert.deepEqual(final_save_blockers({missing_inputs:[],result}),[],'최종 저장은 막지 않음');
 assert.ok(final_nonblocking_action_ids.includes('allergen_check')&&!final_blocking_action_ids.includes('allergen_check'));
 assert.equal(issues_of(p,'sg').filter(x=>x===lines[0]).length,0,'issues(알레르기 줄 보류 판단)에는 들어가지 않음');
});

// ───── 35: 최종 저장 차단 ─────
// 문구 줄이 모두 확인된(직접 수정) 상태에서 시작해 한 가지씩 해제한다.
// 선택 항목인 주의 문구는 비워 둔다(직접 입력한 주의 문구는 번역 승인까지 마쳐야 하는 별도 흐름).
const complete_rows=(c,k)=>fill_from_product(product(),generate_draft(product(),c,k)).rows.map(r=>r.key==='precaution'?{...r,text:'',status:'pending',source_fill:undefined}:({...r,text:r.text||'x',status:'edited',source_fill:undefined,ai:undefined,reason:'사용자 수정'}));
const result_of=(rows,over={})=>label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],pack:over.pack,...over});
const ids=blockers=>blockers.map(b=>b.id);
test('35 필수 문구가 모두 확인되면 차단하지 않고, 번역 필요·미확인 줄·번역 불확실·필수 입력 누락은 각각 차단한다(FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of COMBOS){
  const rows=complete_rows(c,k),at=(over)=>final_save_blockers({missing_inputs:over.missing??[],result:result_of(over.rows??rows,{pack:k,...over.extra})});
  assert.deepEqual(at({}),[],`${c}/${k} 전부 확인 → 차단 없음`);
  // 번역 필요(한국어 원문이 남음)
  const translate=rows.map(r=>r.key==='ingredients'?{...r,status:'pending',text:'조랭이떡: 쌀가루',source_fill:{field:'components.ingredients',language:'ko',translate:true}}:r);
  assert.deepEqual(ids(at({rows:translate})),['translate'],`${c}/${k} 번역 필요`);
  // 필수 문구 보류·미입력 → 라벨 문구 확인 필요
  const empty=rows.map(r=>r.key==='allergens'?{...r,status:'pending',text:''}:r);assert.deepEqual(ids(at({rows:empty})),['pending'],`${c}/${k} 알레르기 줄 미입력`);
  // 제품 수치 줄 미입력(연동 대기 사유는 제외)
  const vkey=k==='unit'?'net_weight':'unit_quantity',value_empty=rows.map(r=>r.key===vkey?{...r,status:'pending',text:'',reason:'총 내용량 미확정'}:r);
  assert.deepEqual(ids(at({rows:value_empty})),['product_values'],`${c}/${k} 수치 미입력`);
  const waiting=rows.map(r=>r.key===vkey?{...r,status:'pending',text:'',reason:'제품 관리 반영 대기'}:r);assert.deepEqual(at({rows:waiting}),[],'연동 대기는 사용자 미입력이 아니라 막지 않음');
  // AI 번역 불확실·의미 어긋남
  const uncertain=rows.map(r=>r.key==='product_name'?{...r,status:'candidate',ai:{source_text:'a',source_lang:'ko',back_ko:'b',model:'m',uncertain:true,note:'의미 불확실'}}:r);
  assert.deepEqual(ids(at({rows:uncertain})),['ai_check'],`${c}/${k} AI 불확실`);
  assert.deepEqual(ids(at({extra:{ai_issues:['제품명: 부정 의미 누락']}})),['ai_check'],'의미 검증 문제');
  assert.deepEqual(ids(at({missing:['제조일','로트 번호']})),['required_inputs'],`${c}/${k} 라벨 필수 사항 미입력`);
  // 직접 입력한 주의 문구 번역 미완료
  const note=rows.map(r=>r.key==='precaution'?{...r,status:'edited',text:'어린이 손이 닿지 않는 곳에 두세요'}:r);
  assert.deepEqual(ids(at({rows:note,extra:{note_issue:'번역 필요'}})),['translate'],`${c}/${k} 주의 문구 미번역`);
 }
});
test('35 막지 않는 항목: 조건부(조리 방법·외박스 보관)·선택(주의 문구) 미입력, 직접 수정 재확인 권고, 제품 관리 미확인·영양 보류·알레르기 확인 필요(정책 결정 전), 참고 안내',()=>{
 for(const [c,k] of COMBOS){
  const rows=complete_rows(c,k);
  const blank=rows.map(r=>[...conditional_row_keys(k),'precaution'].includes(r.key)?{...r,status:'pending',text:'',source_fill:undefined}:r);
  assert.deepEqual(final_save_blockers({missing_inputs:[],result:result_of(blank,{pack:k})}),[],`${c}/${k} 조건부·선택 미입력`);
  const soft=result_of(rows,{pack:k,missing_fields:[{key:'product.gtin',label:'GTIN',status_label:'미확인'}],held_reasons:['영양 계산 보류'],allergen_issues:['교차접촉 미확인','원재료별 알레르기 정보 없음'],caution_unconfirmed:'확인 필요'});
  assert.ok(['product_fields','nutrition_held','allergen_check'].every(id=>soft.action.some(a=>a.id===id)),'조치 필요로는 계속 보임');
  assert.deepEqual(final_save_blockers({missing_inputs:[],result:soft}),[],`${c}/${k} 정책 결정 전 항목은 막지 않음`);
 }
 assert.ok(final_save_blockers({missing_inputs:[],result:null}).some(b=>b.id==='not_ready'),'검토 결과가 없으면 막음');
 assert.ok(final_blocker_message([{id:'translate',title:'현지어 번역 필요 1개',lines:['원재료']}]).includes('임시저장 가능'));
});
const gate_rig=()=>{const db=create_fake_db();const cl=db.client('user-a');const repo=supabase_work_repository(cl,'user-a');const a=ctx(undefined,'sg','unit');const out=a.output();
 return {db,repo,a,out,args:(over)=>({repo,in_flight:new Set(),versions:{},loads:{},key:a.original.key,state:'final',info:{...info,reviewer:'확인자'},base:a.original,output:out,now:new Date('2026-12-08T01:00:00Z'),area_input:undefined,base_link:null,...over})};};
test('35 실제 저장 세션(run_save)도 최종 저장 직전에 차단 사유를 다시 확인한다: 차단 중이면 저장소를 부르지 않고 임시저장은 영향이 없으며, 확인 창이 열린 뒤 상태가 바뀌어도 통과하지 못한다',async()=>{
 const g=gate_rig();let calls=0;g.db.inject=async()=>{calls++;return null;};
 let reasons=[];const r=await run_save(g.args({final_blockers:()=>reasons}));assert.equal(r.kind,'saved');assert.equal(g.db.label_works.filter(x=>x.state==='final').length,1,'차단 사유 없음 → 최종 저장');
 reasons=['현지어 번역 필요 1개'];calls=0;const blocked=await run_save(g.args({final_blockers:()=>reasons,key:g.a.original.key}));
 assert.deepEqual(blocked,{kind:'blocked',reasons:['현지어 번역 필요 1개']});assert.equal(calls,0,'저장소 호출 없음');
 assert.equal(g.db.label_works.filter(x=>x.state==='final').length,1,'과거 최종 저장 이력은 그대로(추가·삭제 없음)');
 // 확인 창이 열린 뒤 사유가 생긴 경우: 같은 함수가 호출 시점 값을 읽는다
 let late=false;const f=()=>late?['번역 의미 불확실']:[];late=true;assert.equal((await run_save(g.args({final_blockers:f}))).kind,'blocked');
 // 임시저장은 차단 사유와 무관
 const temp=await run_save(g.args({state:'temp',final_blockers:()=>['아무 사유']}));assert.equal(temp.kind,'saved');assert.equal(g.db.label_works.filter(x=>x.state==='temp').length,1);
 // 사유 함수가 없으면(기존 호출·테스트) 동작이 이전과 같다
 assert.equal((await run_save(g.args({state:'final',base_link:temp.link}))).kind,'saved');
});
test('35 검토용 출력 정책은 그대로: 미완성 라벨도 출력 모델·PDF 차단 사유가 기존대로 계산되고 임시저장은 가능하다(DRAFT·실규격 차단 정책 불변)',async()=>{
 const g=gate_rig();   // 2026-12-10(4단계): A4 검토 PDF 사유 함수(pdf_review.print_blockers)는 화면에서 끊긴 코드라 삭제 — 출력 모델 값만 본다
 assert.equal(g.out.legal_approval,false);assert.equal(g.out.print_ready,false);
 assert.equal((await run_save(g.args({state:'temp',final_blockers:()=>['x']}))).kind,'saved','미완성 라벨도 임시저장');
 const exact=src('services/label_exact_pdf.ts');assert.ok(!exact.includes('final_save_gate'),'실규격 PDF 차단 코드는 이번에 바꾸지 않음');
});
test('35 화면 연결(소스 검사): 최종 저장 버튼·확인 창·저장 함수·저장 세션이 모두 같은 차단 사유를 쓰고, 임시저장 버튼에는 쓰지 않으며, 차단되면 HOME 완료 목록을 갱신하지 않는다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('const final_gate=final_save_blockers({missing_inputs:missing,result:review_result,allergen_omissions,untranslated_rows,allergen_suspicions,source_conflicts,nutrition_required,nutrition_required_basis:country_code===\'sg\'?sg_nutrition_required_basis:undefined})')/*2026-12-10(2단계): FR 영양성분표 필수 사유 추가*/&&ws.includes('const final_blocked=save_blocked||final_gate.length>0'));
 assert.ok(ws.includes('disabled={!can_save||!output||blocked||stale||source_conflicts.length>0||final_blocked}'),'[저장] 버튼');
 assert.ok(ws.includes("{reviewer_open&&output&&!stale&&!final_blocked&&<ReviewerDialog value={reviewer} on_change={set_reviewer} on_submit={()=>void save_work('final')}"),'확인 담당자 입력 창(2026-12-11 모달 창)');
 const save=ws.slice(ws.indexOf('async function save_work'),ws.indexOf('// 12/3 PM: 내보내기'));
 assert.ok(save.indexOf("state==='final'&&final_gate.length")>=0&&save.indexOf("state==='final'&&final_gate.length")<save.indexOf('await run_save'),'저장 함수 안에서 다시 확인');
 assert.ok(save.includes('final_blockers:kk=>final_reasons_for(')&&save.indexOf("run.kind==='blocked'")>save.indexOf('await run_save')&&save.indexOf("run.kind==='blocked'")<save.indexOf('home_work_saved'),'차단되면 HOME 목록 갱신 전에 반환');
 assert.ok(!/disabled=\{[^}]*final_blocked[^}]*\}[^>]*save_work\('temp'\)/.test(ws),'임시저장 버튼은 차단 사유와 무관');
 const eff=ws.indexOf('latest.current.final_reasons=final_gate.map');assert.ok(eff>ws.indexOf('const final_gate'),'렌더마다 최신 차단 사유 갱신');
 const gate=src('services/final_save_gate.ts');assert.ok(/클라이언트\(화면·저장 세션\)에서만/.test(gate)&&/서버 검증이 없어/.test(gate),'서버 검증 부재 한계 명시');
});

// ───── 37: SG 영문 제품명 ─────
const sample=(over)=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});over?.(r);return map_product(validate_product(resummary(r)));};
test('37 확인된 영문 제품명(name_en)은 SG 라벨 제품명으로 쓰고 번역 요청에 보내지 않는다. 확인 전·빈 값이면 기존 번역 절차를 유지한다(FR 정책 불변, 개별포장·외박스 모두)',()=>{
 for(const k of ['unit','outer']){
  const p=sample(r=>confirm(r,'product.name_en','Cup Tteokbokki'));
  const d=fill_from_product(p,generate_draft(p,'sg',k));
  assert.equal(row(d,'product_name').text,'Cup Tteokbokki',`SG/${k}`);assert.equal(row(d,'product_name').status,'candidate');assert.ok(!row(d,'product_name').source_fill?.translate);
  assert.ok(!build_ai_request(p,'sg').texts.some(t=>t.id==='product_name'),'SG는 확인된 영문명을 번역 요청에 보내지 않음');
  // FR: SG 영문명을 그대로 라벨에 쓰지 않고 프랑스어 번역 필요(영어 원문으로 요청)
  const fr=fill_from_product(p,generate_draft(p,'fr',k));assert.equal(row(fr,'product_name').status,'pending');assert.equal(row(fr,'product_name').source_fill?.translate,true);
  assert.deepEqual(build_ai_request(p,'fr').texts.find(t=>t.id==='product_name'),{id:'product_name',source:'Cup Tteokbokki',source_lang:'en'});
 }
 for(const bad of [null,'','   ']){
  const p=sample(r=>{const f=r.fields.find(x=>x.key==='product.name_en');Object.assign(f,{raw:bad,value:bad,status:'needs_check',status_label:'확인 필요',usable:false});});
  const d=fill_from_product(p,generate_draft(p,'sg','unit'));assert.equal(row(d,'product_name').status,'pending',`name_en=${JSON.stringify(bad)}`);assert.equal(row(d,'product_name').source_fill?.language,'ko');assert.equal(row(d,'product_name').source_fill?.translate,true);
  assert.deepEqual(build_ai_request(p,'sg').texts.find(t=>t.id==='product_name'),{id:'product_name',source:p.source.name_ko,source_lang:'ko'},'기존 번역 절차 유지');
 }
});
test('37 사용자가 고친 제품명·불러온 저장본의 제품명은 제품 관리의 영문명으로 덮어쓰지 않는다. 영문명이 있어도 법정 식품명 확인 필요 사유는 그대로다',()=>{
 const p=sample(r=>confirm(r,'product.name_en','Cup Tteokbokki'));
 const base=generate_draft(p,'sg','unit'),edited=edit_draft(base,'product_name','My Custom Name');
 assert.equal(row(fill_from_product(p,edited),'product_name').text,'My Custom Name');assert.equal(row(fill_from_product(p,edited),'product_name').status,'edited');
 const saved={...base,rows:base.rows.map(r=>r.key==='product_name'?{...r,text:'Saved Name',status:'candidate'}:r)};assert.equal(row(fill_from_product(p,saved),'product_name').text,'Saved Name','이미 문구가 있는 줄은 그대로');
 assert.ok(row(fill_from_product(p,base),'product_name').reason.includes('법정 식품명 확인 필요'),'영문명이 있어도 식품명 요건을 충족했다고 하지 않음');
 const src_fill=src('services/source_fill.ts');assert.ok(src_fill.includes('row.text.trim() || row.status !== \'pending\'')||src_fill.includes("row.status !== 'pending'"));
});

// ───── 38: SG 영문 보관 방법 ─────
test('38 짧은 영어 보관 문구를 영어로 판별하고, 한글 혼합·프랑스어·보관과 무관한 문구·빈 값은 영어로 보지 않는다(공통 판별 함수는 바꾸지 않음)',()=>{
 for(const t of ['Keep refrigerated.','Store in a cool, dry place.','Keep frozen.','Store below 25°C.','Store at -18°C or below.','Refrigerate after opening.','Keep in a cool and dry place away from direct sunlight.','Store at room temperature.'])assert.equal(english_storage_text(t),true,t);
 for(const t of ['','   ','서늘한 곳에 보관','Keep refrigerated 냉장 보관','냉장 Keep refrigerated','À conserver au réfrigérateur.','Conserver au frais','Hello world','Keep away from fire','Store in a cool place pour 3 jours','Almacenar en un lugar fresco'])assert.equal(english_storage_text(t),false,JSON.stringify(t));
 assert.equal(language_guess('Keep frozen.'),'en');assert.equal(language_guess('Hello'),'unknown','공통 판별 함수 동작 불변');
});
test('38 SG 개별포장: 확인된 영문 보관 문구는 원문 그대로(온도·수치·단위 보존) 자동 생성, 번역 요청에서 제외. FR은 프랑스어 번역 필요로 유지(영어 원문 표시)',()=>{
 for(const text of ['Keep refrigerated.','Store below 25°C.','Keep frozen.','Store in a cool, dry place.']){
  const p=sample(r=>confirm(r,'product.storage_text',text));
  const sg=fill_from_product(p,generate_draft(p,'sg','unit')),s=row(sg,'storage');
  assert.equal(s.text,text,'원문 그대로');assert.equal(s.status,'candidate');assert.equal(s.source_fill.translate,false);assert.equal(s.source_fill.language,'en');
  assert.ok(!build_ai_request(p,'sg').texts.some(t=>t.id==='storage'),'불필요한 번역 요청 없음');
  const fr=fill_from_product(p,generate_draft(p,'fr','unit')),f=row(fr,'storage');
  assert.equal(f.status,'pending');assert.equal(f.source_fill.translate,true);assert.equal(f.source_fill.language,'en');assert.ok(f.reason.includes('프랑스어 번역 필요')&&f.reason.includes('영어 원문'));
  assert.deepEqual(build_ai_request(p,'fr').texts.find(t=>t.id==='storage'),{id:'storage',source:text,source_lang:'en'},'FR 요청은 영어 원문으로 표시');
 }
});
test('38 한국어·혼합·미확인 보관 방법은 기존대로 번역 필요/미사용이고, 외박스에는 개별포장 보관 방법을 채우지 않는다. 사용자 수정값·저장본은 덮어쓰지 않는다',()=>{
 for(const text of ['서늘한 곳에 보관','Keep refrigerated 냉장 보관']){
  const p=sample(r=>confirm(r,'product.storage_text',text));
  for(const c of ['fr','sg']){const s=row(fill_from_product(p,generate_draft(p,c,'unit')),'storage');assert.equal(s.status,'pending');assert.equal(s.source_fill.translate,true);assert.equal(s.source_fill.language,'ko',`${c}: ${text}`);}
  assert.deepEqual(build_ai_request(p,'sg').texts.find(t=>t.id==='storage'),{id:'storage',source:text,source_lang:'ko'});
 }
 const unconfirmed=sample(r=>{const f=r.fields.find(x=>x.key==='product.storage_text');Object.assign(f,{raw:'Keep refrigerated.',value:'Keep refrigerated.',status:'needs_check',status_label:'확인 필요',usable:false});});
 const u=row(fill_from_product(unconfirmed,generate_draft(unconfirmed,'sg','unit')),'storage');assert.notEqual(u.text,'Keep refrigerated.','미확인 영문 값은 쓰지 않음');assert.ok(!u.source_fill,'미확인 값은 제품 관리 확인값으로 쓰지 않음(기존 보관 조건 정형 문구 규칙은 그대로)');
 assert.ok(!build_ai_request(unconfirmed,'sg').texts.some(t=>t.id==='storage'));
 const p=sample(r=>confirm(r,'product.storage_text','Keep refrigerated.'));
 assert.equal(row(fill_from_product(p,generate_draft(p,'sg','outer')),'storage').text,'','외박스에는 채우지 않음');
 const edited=edit_draft(generate_draft(p,'sg','unit'),'storage','Keep chilled at 2-5°C.');assert.equal(row(fill_from_product(p,edited),'storage').text,'Keep chilled at 2-5°C.');
 const saved=generate_draft(p,'sg','unit');saved.rows=saved.rows.map(r=>r.key==='storage'?{...r,text:'Saved storage',status:'candidate'}:r);assert.equal(row(fill_from_product(p,saved),'storage').text,'Saved storage');
});
test('38 cooking_en: 영어면 SG에 그대로(요청 없음)·FR은 번역 요청, 한글이 섞이면 한국어 원문으로 번역 필요. caution_en 기존 판별과 충돌하지 않는다',()=>{
 const en=sample(r=>confirm(r,'product.cooking_en','Add hot water and stir.'));
 const sg=row(fill_from_product(en,generate_draft(en,'sg','unit')),'instructions');assert.equal(sg.status,'candidate');assert.equal(sg.source_fill.translate,false);
 assert.ok(!build_ai_request(en,'sg').texts.some(t=>t.id==='instructions'));assert.deepEqual(build_ai_request(en,'fr').texts.find(t=>t.id==='instructions'),{id:'instructions',source:'Add hot water and stir.',source_lang:'en'});
 const mixed=sample(r=>confirm(r,'product.cooking_en','뜨거운 물 Add hot water'));
 for(const c of ['fr','sg']){const i=row(fill_from_product(mixed,generate_draft(mixed,c,'unit')),'instructions');assert.equal(i.status,'pending');assert.equal(i.source_fill.language,'ko');assert.equal(i.source_fill.translate,true);
  assert.deepEqual(build_ai_request(mixed,c).texts.find(t=>t.id==='instructions'),{id:'instructions',source:'뜨거운 물 Add hot water',source_lang:'ko'},`${c} 한국어 원문으로 요청`);}
 // caution_en은 기존 규칙 그대로: SG 영어는 요청 없음, 한글은 ko로 요청
 const c1=sample(r=>confirm(r,'product.caution_en','Do not use if the package is damaged.'));assert.ok(!build_ai_request(c1,'sg').texts.some(t=>t.id==='precaution'));
 const c2=sample(r=>confirm(r,'product.caution_en','포장이 훼손되면 사용하지 마세요.'));assert.equal(build_ai_request(c2,'sg').texts.find(t=>t.id==='precaution').source_lang,'ko');
});
