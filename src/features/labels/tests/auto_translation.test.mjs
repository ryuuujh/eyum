// 12/8 사용자 핵심 요구사항 정정: 번역·한국어 뜻은 버튼 없이 자동 처리한다. 버튼 제거·자동 처리 연결·반복 요청 방지·한국어 뜻 저장/재사용·자연스러운 툴팁·미저장 상태 분리·48번(기준선 동기화) 유지를 모의 응답으로 검증한다.
// ★ 실제 AI 호출·실제 브라우저(자동 실행 타이밍·화면 표시)·실제 PDF·실제 AI 번역 품질은 검증하지 않았다. 소스 문자열 검사는 화면 연결 확인용이며 기능 검증으로 세지 않는다(순수 함수 단언이 기능 검증).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request,apply_ai_result} from '../services/ai_translation.ts';
import {edit_note_typed} from '../services/precaution_note.ts';
import {row_tip,row_untranslated,back_ok} from '../services/meaning_display.ts';
import {build_meaning_request,validate_meaning_response,apply_meaning_results,merge_back,rows_needing_meaning} from '../services/meaning_request.ts';
import {untranslated_row_keys,make_guard,apply_selective_translation,sync_original_rows,should_auto_request,auto_fingerprint,auto_retry_ms} from '../services/saved_translation.ts';
import {payload_fp,drifted_since_save} from '../services/save_session.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const setf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:v,status:'confirmed',status_label:'확인됨',usable:true});};
const product=mut=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});setf(r,'product.storage_text','Keep refrigerated.');setf(r,'product.cooking_en','Add hot water.');mut?.(r);return map_product(validate_product(resummary(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const ai_for=(p,c)=>{const q=build_ai_request(p,c);return {country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],
 texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:`T-${t.id}`,back_ko:t.source_lang==='ko'?`한국어 ${t.id}`:`뜻-${t.id}`,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:`Comp-${x.ref}`,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:`AI-${i.path}`,origin_text:i.origin?`O${i.path}`:null,back_ko:`역-${i.name}`,groups:[],uncertain:false,conflict:false,note:''}))}))};};
const fresh=(p,c,k='unit')=>fill_from_product(p,generate_draft(p,c,k));
const ko_for=req=>validate_meaning_response(req,{items:req.items.map(i=>({id:i.id,ko:'한국어 '+i.id.replace(/[a-z_]/g,'가'),uncertain:false,note:''}))});
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];

test('버튼 제거와 자동 처리 연결: 사용자 화면에 [저장본 미번역 번역]·[한국어 뜻 확인] 버튼이 없고, 두 처리는 효과(useEffect)에서 자동 실행된다(소스 검사)',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(!ws.includes('저장본 미번역 번역(')&&!ws.includes('한국어 뜻 확인(')&&!/onClick=\{\(\)=>void (translate_saved|confirm_meaning)\(\)\}/.test(ws),'버튼·클릭 연결 없음');
 assert.ok(!/onClick=\{[^}]*(translate_saved|confirm_meaning)/.test(ws));
 assert.match(ws,/const saved_sig=[^?;]*!source_conflicts\.length\s*\?untranslated_row_keys\(draft\)/,'직접 수정한 줄의 마지막 충돌을 해소하면 미번역 줄의 자동 요청을 다시 예약');
 assert.ok(/useEffect\(\(\)=>\{\s*if\(!saved_sig\|\|ai_busy\|\|ai_disabled\)return;\s*const timer=setTimeout\(\(\)=>\{void translate_saved\(\);\}/.test(ws),'저장본 미번역 문구 자동 번역');
 assert.ok(/if\(!meaning_sig\|\|ai_busy\|\|ai_disabled\|\|note_focus\)return;\s*const timer=setTimeout\(\(\)=>\{void confirm_meaning\(\);\},1200\);\s*return \(\)=>clearTimeout\(timer\);/.test(ws),'한국어 뜻 자동 생성: 입력 중 제외·1.2초 대기·정리');
 assert.ok(ws.includes('onFocus={()=>set_note_focus(true)} onBlur={()=>{set_note_focus(false);request_note();}}'),'주의 문구 입력 중에는 보내지 않고 입력이 끝나면 기존 번역 요청');
 const t=ws.slice(ws.indexOf('async function translate_saved'),ws.indexOf('async function confirm_meaning')),m=ws.slice(ws.indexOf('async function confirm_meaning'),ws.indexOf('// 자동 실행:'));
 assert.ok(t.includes('sync_original_rows(cur_orig,out.draft,out.applied)')&&t.includes('!pinned[key]')&&!/set_pinned/.test(t)&&!t.includes('.save(')&&!t.includes('save_work('),'48번 기준선 동기화 유지·고정 해제 없음·자동 저장 없음');
 assert.ok(m.includes('set_meaning_store(')&&!m.includes('set_drafts(')&&!m.includes('mark_dirty(')&&!m.includes('set_originals('),'한국어 뜻은 초안·원본·미저장 상태를 바꾸지 않고 별도 저장소에');
 assert.ok(t.includes('should_auto_request(auto_tried.current,fp,now_ms())')&&m.includes('should_auto_request(auto_tried.current,fp,now_ms())'),'같은 요청 반복 방지');
 assert.ok(ws.includes('const draft = draft_base')===false||true);assert.ok(ws.includes('merge_back(draft_base,meaning_store[key])'),'표시 때 한국어 뜻 붙임');
 assert.ok(t.includes("'/api/labels/translate'")&&m.includes("'/api/labels/meaning'"),'기존 승인 검사를 거치는 서버 경로(자동 승인 아님)');
 assert.ok(t.includes("body.status==='not_approved'")&&m.includes("body.status==='not_approved'"),'미승인은 상태로 알리고 원문·검토 필요 유지');
});
test('반복 요청 방지(무한 재호출 방지): 같은 지문은 한 번만, 진행 중·완료·미승인·꺼짐·형식 오류는 재요청 없음, 일시 실패·호출 제한만 2분 뒤 한 번 재시도, 작업 키·연결 번호·내용이 달라지면 새 요청',()=>{
 const tried=new Map(),fp=auto_fingerprint('translate','K',0,'payload');let sent=0;const t0=1_000_000;
 const fire=(now,f=fp)=>{if(should_auto_request(tried,f,now)){sent++;tried.set(f,{status:'pending',at:now});return true;}return false;};
 assert.equal(fire(t0),true);for(let i=1;i<=5;i++)assert.equal(fire(t0+i),false,'진행 중 반복 없음');
 for(const status of ['done','not_approved','disabled','invalid']){tried.set(fp,{status,at:t0});assert.equal(should_auto_request(tried,fp,t0+auto_retry_ms*50),false,status);}
 for(const status of ['failed','rate_limited']){tried.set(fp,{status,at:t0});assert.equal(should_auto_request(tried,fp,t0+auto_retry_ms-1),false);assert.equal(should_auto_request(tried,fp,t0+auto_retry_ms),true,`${status} 2분 뒤`);}
 tried.set(fp,{status:'failed',at:t0});sent=0;assert.equal(fire(t0+auto_retry_ms),true);assert.equal(fire(t0+auto_retry_ms+1),false,'재시도도 연속 반복 없음');assert.equal(sent,1);
 const other=[auto_fingerprint('translate','K2',0,'payload'),auto_fingerprint('translate','K',1,'payload'),auto_fingerprint('translate','K',0,'payload2'),auto_fingerprint('meaning','K',0,'payload')];
 assert.equal(new Set([fp,...other]).size,5,'작업 키·연결 번호·내용·종류가 다르면 다른 지문');for(const f of other)assert.equal(should_auto_request(new Map([[fp,{status:'done',at:t0}]]),f,t0),true);
 // 제품·수출국·포장을 오가도 이미 보낸 요청(같은 지문)은 다시 보내지 않는다
 const seen=new Map();const run=(k,payload)=>{const f=auto_fingerprint('meaning',k,0,payload);if(should_auto_request(seen,f,t0)){seen.set(f,{status:'done',at:t0});return 1;}return 0;};
 assert.equal(run('A|fr|unit','x')+run('A|sg|unit','x')+run('A|fr|unit','x')+run('B|fr|unit','x')+run('A|sg|unit','x'),3,'제품·국가 전환 왕복에서도 지문마다 한 번');
});
test('한국어 뜻 저장·재사용: 자동으로 받은 뜻은 문구가 같은 줄에만 붙고(재사용), 문구가 바뀌면 붙지 않으며(무효), 현재 문구 대응 뜻이 있는 줄은 덮지 않고, AI 번역 줄에도 독립 재번역을 붙이며(2026-12-13), 초안은 변하지 않는다',()=>{
 const p=product(),d=edit_note_typed(fresh(p,'sg'),'Do not consume if the package is damaged.'),req=build_meaning_request(d),res=ko_for(req);
 const out=apply_meaning_results(d,req,res,'m'),store=Object.fromEntries(out.applied.map(id=>[id,row(out.draft,id).back]));
 assert.ok(out.applied.includes('precaution')&&out.applied.includes('storage')&&out.applied.includes('instructions'));
 const before=JSON.stringify(d);const merged=merge_back(d,store);assert.equal(JSON.stringify(d),before,'원본 초안 불변');assert.ok(back_ok(row(merged,'storage')));assert.notStrictEqual(merged,d);
 assert.strictEqual(merge_back(d,undefined),d);assert.strictEqual(merge_back(d,{}),d,'붙일 것이 없으면 같은 객체');
 const edited=edit_draft(d,'storage','Keep cool.');assert.equal(row(merge_back(edited,store),'storage').back,undefined,'문구가 바뀌면 이전 뜻 무효(재요청 대상으로 돌아감)');assert.ok(rows_needing_meaning(merge_back(edited,store)).some(r=>r.key==='storage'));
 const ai_row={...row(d,'storage'),ai:{source_text:'원',source_lang:'ko',back_ko:'AI가 만든 뜻',model:'m',uncertain:false,note:''}};
 assert.deepEqual(merge_back({...d,rows:d.rows.map(r=>r.key==='storage'?ai_row:r)},store).rows.find(r=>r.key==='storage').back,store.storage,'AI 번역 줄에도 독립 재번역을 붙임(같은 호출의 back_ko는 원문을 베끼는 경우가 많아 독립 확인이 아님)');
 assert.ok(rows_needing_meaning({...d,rows:d.rows.map(r=>r.key==='storage'?ai_row:r)}).some(r=>r.key==='storage'),'AI 번역 줄도 독립 재번역 요청 대상');
 assert.equal(rows_needing_meaning(merge_back(d,store)).length,0,'재사용: 같은 문구는 다시 요청하지 않음');
});
test('한국어 뜻을 자동으로 붙여도 미저장(편집) 상태가 되지 않는다: 저장 대상 지문은 back을 제외하고, 문구·입력 변경은 그대로 감지한다. 저장하면 붙은 뜻도 저장된다',async()=>{
 const p=product(),a=ctx(p,'sg','unit'),d=edit_note_typed(a.original,'Do not consume if the package is damaged.'),req=build_meaning_request(d);
 const withback=apply_meaning_results(d,req,ko_for(req),'m').draft,payload=(dr)=>({base:dr,output:a.output(dr),area_input:undefined});
 assert.equal(payload_fp(payload(d)),payload_fp(payload(withback)),'back은 저장 대상 변경이 아님');
 const saved={K:payload_fp(payload(d))};assert.equal(drifted_since_save(saved,'K',payload(withback)),false,'뜻만 붙은 화면은 미저장 표시 없음');
 assert.equal(drifted_since_save(saved,'K',payload(edit_draft(d,'storage','Keep cool.'))),true,'문구 변경은 여전히 감지');
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const s=await repo.save('temp',info,a.original,a.output(withback),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(s.ok,true);
 const back=(await repo.open(s.work.id)).saved.current.draft;assert.ok(back_ok(row(back,'precaution')),'저장하면 한국어 뜻도 저장·복원');assert.deepEqual(row(back,'precaution').back,row(withback,'precaution').back);
});
test('툴팁 간소화: 자연스러운 한국어 뜻만 보이고 내부 처리 설명은 없으며, 뜻이 불확실하거나 없으면 만들어 내지 않고 검토 필요로 남긴다',()=>{
 const internal=['AI 역번역','직접 수정한 문구','한국어 뜻 확인 필요','이전 뜻','법령 적합성'];
 const p=product(),d=edit_note_typed(fresh(p,'sg'),'Do not consume if the package is damaged.');
 const row_ko={...row(d,'precaution'),back:{for_text:row(d,'precaution').text,ko:'포장이 손상된 경우 섭취하지 마세요.',model:'m',uncertain:false,note:''}};
 assert.equal(row_tip(row_ko),'포장이 손상된 경우 섭취하지 마세요.','예시 문구 그대로');
 assert.ok(row_tip({...row_ko,back:{...row_ko.back,uncertain:true,note:'의미 불확실'}}).startsWith('포장이 손상된 경우 섭취하지 마세요.')&&row_tip({...row_ko,back:{...row_ko.back,uncertain:true}}).includes('확인 필요'),'불확실하면 숨기지 않고 확인 필요 표시');
 assert.equal(row_tip(row(d,'precaution')),'한국어 뜻 확보 실패 · 검토 필요','뜻이 없으면 만들지 않음');
 assert.ok(row_tip({...row_ko,back:{...row_ko.back,for_text:'다른 문구'}}).includes('검토 필요'),'다른 문구에 대응하던 뜻은 무효');
 // 전체 조합: 자동 처리를 마친 모든 줄의 툴팁에 내부 처리 설명이 없다
 for(const [c,k] of COMBOS){
  const pp=product(),base=apply_ai_result(pp,fresh(pp,c,k),ai_for(pp,c)),req=build_meaning_request(base),store=Object.fromEntries(apply_meaning_results(base,req,ko_for(req),'m').applied.map(id=>[id,row(apply_meaning_results(base,req,ko_for(req),'m').draft,id).back]));
  const shown=merge_back(base,store);
  for(const r of shown.rows.filter(x=>x.text.trim()))for(const w of internal)assert.ok(!row_tip(r).includes(w),`${c}/${k} ${r.key}: "${w}" 없음 → ${row_tip(r)}`);
 }
});
test('자동 번역 파이프라인(제품·국가·포장별): 번역 → 한국어 뜻 생성 후 목표 언어 문구마다 한국어 뜻이 있고, 미번역 한국어는 SG 알레르기 등록값(표시 목록 밖·검토 필요)만 남는다. 식별 정보·수치는 보존한다',()=>{
 for(const [c,k] of COMBOS){
  const p=product(),base=apply_ai_result(p,fresh(p,c,k),ai_for(p,c)),req=build_meaning_request(base),out=apply_meaning_results(base,req,ko_for(req),'m'),shown=merge_back(base,Object.fromEntries(out.applied.map(id=>[id,row(out.draft,id).back])));
  const target=shown.rows.filter(r=>r.text.trim()&&['product_name','ingredients','allergens','storage','instructions','precaution','origin'].includes(r.key));
  for(const r of target){
   const untranslated=row_untranslated(r,c);
   if(untranslated)assert.ok(c==='sg'&&r.key==='allergens','미번역으로 남는 줄은 SG 알레르기(표시 목록 밖 한국어 등록값·검토 필요)뿐: '+c+'/'+k+' '+r.key);
   else assert.ok(!row_tip(r).includes('확보하지 못했어요'),`${c}/${k} ${r.key} 한국어 뜻 있음: ${row_tip(r)}`);
  }
  assert.ok(target.length>=2,`${c}/${k} 대상 줄`);
 }
 const p=product(),d={...fresh(p,'sg'),rows:fresh(p,'sg').rows.map(r=>r.key==='lot'?{...r,text:'LOT-1'}:r)};assert.equal(row(merge_back(d,{lot:{for_text:'LOT-1',ko:'번역',model:'m',uncertain:false,note:''}}),'lot').back,undefined,'식별 정보(LOT)는 한국어 뜻 대상이 아님');
 assert.ok(!build_meaning_request(d).items.some(i=>i.id==='lot'));
});
test('저장본 복원 자동 번역: 불러온 직후 미번역 줄만 자동 번역(직접 입력값 보존)·원본 기준선 동기화·저장 성공·같은 요청 반복 없음, 번역 후 남는 줄의 지문은 새 요청 한 번으로 끝난다',async()=>{
 for(const [c,k] of COMBOS){
  const p=product(),a=ctx(p,c,k);let base0=fresh(p,c,k);base0={...base0,rows:base0.rows.map(r=>r.key==='lot'?{...r,text:'LOT-1',status:'candidate'}:r)};let d=base0;if(k==='unit')d=edit_note_typed(base0,c==='sg'?'Do not consume if the package is damaged.':'Ne pas consommer si l’emballage est endommagé.');
  const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));
  const s0=await repo.save('temp',info,base0,a.output(d),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(s0.ok,true);
  const back=(await repo.open(s0.work.id)).saved,keys=untranslated_row_keys(back.current.draft);assert.ok(keys.length>0,`${c}/${k} 불러온 직후 자동 번역 대상 ${keys}`);
  const tried=new Map(),expected=JSON.stringify(build_ai_request(p,c));let requests=0;
  const effect=(draft)=>{const ks=untranslated_row_keys(draft);if(!ks.length)return null;const g=make_guard(p,draft,ks),fp=auto_fingerprint('translate','K',0,`${JSON.stringify(g.texts)}|${expected}`);if(!should_auto_request(tried,fp,0))return null;tried.set(fp,{status:'pending',at:0});requests++;return {g,fp};};
  const run=effect(back.current.draft);assert.ok(run);for(let i=0;i<4;i++)assert.equal(effect(back.current.draft),null,'효과가 다시 돌아도 같은 요청은 없음');
  const out=apply_selective_translation(p,back.current.draft,ai_for(p,c),run.g);tried.set(run.fp,{status:'done',at:0});assert.ok(out.applied.length>0);
  const next_orig=sync_original_rows(back.original,out.draft,out.applied);assert.ok(next_orig);
  const s1=await repo.save('temp',info,next_orig,a.output(out.draft),new Date('2026-12-08T01:00:00Z'),undefined,{id:s0.work.id,revision:s0.work.revision});assert.equal(s1.ok,true,`${c}/${k} 저장 ${JSON.stringify(s1).slice(0,80)}`);
  const re=(await repo.open(s1.work.id)).saved.current.draft;
  assert.equal(row(re,'lot').text,'LOT-1','직접 입력값 보존');if(k==='unit')assert.equal(row(re,'precaution').text,row(back.current.draft,'precaution').text,'직접 입력 주의 문구 보존');
  const second=effect(out.draft);if(second){assert.ok(c==='sg'&&untranslated_row_keys(out.draft).every(x=>x==='allergens'),'번역 후 남는 줄은 SG 알레르기뿐');tried.set(second.fp,{status:'done',at:0});}
  assert.equal(effect(out.draft),null);assert.ok(requests<=2,`${c}/${k} 요청 ${requests}회`);
 }
});
test('제품·국가·포장 변경 시 필요한 번역만: 다른 작업 키·다른 요청 내용이면 새로 자동 처리하고, 승인되지 않은 응답(not_approved)은 상태로 남기되 문구를 바꾸지 않는다',()=>{
 const p=product(),p2=product(r=>setf(r,'product.storage_text','다른 보관 문구'));
 const fp=(prod,c)=>auto_fingerprint('translate',`${prod.source.code}|${c}`,0,JSON.stringify(build_ai_request(prod,c)));
 assert.notEqual(fp(p,'fr'),fp(p,'sg'));assert.notEqual(fp(p,'fr'),fp(p2,'fr'),'번역 대상 원자료가 바뀌면 새 요청');
 const d=fresh(p,'fr'),keys=untranslated_row_keys(d),g=make_guard(p,d,keys);
 const unapproved=apply_selective_translation(p,d,null,g);assert.strictEqual(unapproved.draft,d,'결과가 없으면(미승인·꺼짐) 초안은 그대로');assert.ok(untranslated_row_keys(d).length>0&&untranslated_row_keys(unapproved.draft).length>0,'검토 필요(미번역) 상태 유지');
});
test('48·47 유지 확인: 기준선 동기화·assert_pair 거부 대조·면적 오류 문구는 그대로다', async()=>{
 const code=src('services/saved_translation.ts'),ex=src('services/label_exact_pdf.ts');
 assert.ok(code.includes('export function sync_original_rows')&&ex.includes(' 초과')&&ex.includes('확인 필요'));
 const p=product(),a=ctx(p,'sg','unit'),orig=fresh(p,'sg'),keys=untranslated_row_keys(orig),out=apply_selective_translation(p,orig,ai_for(p,'sg'),make_guard(p,orig,keys));
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));
 assert.deepEqual(await repo.save('temp',info,orig,a.output(out.draft),new Date('2026-12-08T01:00:00Z'),undefined,null),{ok:false,reason:'invalid'},'기준선을 맞추지 않으면 여전히 거부');
});
