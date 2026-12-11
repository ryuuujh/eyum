// 12/8 번역·한국어 뜻 2차 개선: 저장본 선택 번역, 현지어 문구 한국어 역번역(요청·응답 검증·적용·승인·호출 관리), 원재료 조각별 한국어 뜻, 1차 개선 추가 검증.
// 모의 제품 응답·모의 AI 응답·모의 모델 호출만 사용한다. 실제 AI·승인 목록·호출 장부(private_data)는 쓰지 않고, 장부 시험은 임시 폴더에서만 한다.
// ★ 실제 브라우저·React 렌더링·실제 PDF·실제 AI 품질은 검증하지 않았다. 소스 문자열 검사는 화면 연결 확인용(기능 검증 아님).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request,apply_ai_result} from '../services/ai_translation.ts';
import {edit_note_typed} from '../services/precaution_note.ts';
import {row_tip,row_untranslated,row_parts,row_meaning_plain,back_ok} from '../services/meaning_display.ts';
import {untranslated_row_keys,make_guard,apply_selective_translation} from '../services/saved_translation.ts';
import {rows_needing_meaning,build_meaning_request,prepare_meaning_request,validate_meaning_response,apply_meaning_results,meaning_max_items} from '../services/meaning_request.ts';
import {create_meaning_core} from '../server/meaning_core.ts';
import {check_meaning_access,reserve_ai_call,ai_request_hash} from '../server/ai_access.ts';
import {status_name,label_sheet_rows} from '../services/label_export.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const setf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:v,status:'confirmed',status_label:'확인됨',usable:true});};
const product=mut=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});setf(r,'product.storage_text','서늘한 곳에 보관');setf(r,'product.cooking_en','Add hot water.');mut?.(r);return map_product(validate_product(resummary(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ai_for=(p,c,tweak)=>{const q=build_ai_request(p,c);const ai={country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],
 texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:`T-${t.id}`,back_ko:t.source_lang==='ko'?t.source:`뜻-${t.id}`,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:`Comp-${x.ref}`,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:`AI-${i.path}`,origin_text:i.origin?`O${i.path}`:null,back_ko:`역-${i.name}`,groups:[],uncertain:false,conflict:false,note:''}))}))};tweak?.(ai);return ai;};
const fresh=(p,c)=>fill_from_product(p,generate_draft(p,c,'unit'));
const full=(p,c,tweak)=>apply_ai_result(p,fresh(p,c),ai_for(p,c,tweak));
const ko_of=req=>validate_meaning_response(req,{items:req.items.map(i=>({id:i.id,ko:'뜻 '+i.id.replace(/[a-z_]/g,'가'),uncertain:false,note:''}))});

// ───── 1. 저장본 선택 번역 ─────
test('1 저장본 선택 번역: 요청 시점에 미번역이던 번역 대상 줄만 바뀌고, 직접 수정 줄·생산분·번역 완료 줄·다른 줄은 그대로다(FR·SG)',()=>{
 for(const c of ['fr','sg']){
  const p=product(),base=fresh(p,c);
  let saved=apply_ai_result(p,base,ai_for(p,c));
  saved={...saved,rows:saved.rows.map(r=>r.key==='ingredients'||r.key==='storage'?{...base.rows.find(b=>b.key===r.key)}:r)};
  saved=edit_note_typed(saved,c==='sg'?'Do not consume if the package is damaged.':'Ne pas consommer si l’emballage est endommagé.');
  saved={...saved,rows:saved.rows.map(r=>r.key==='lot'?{...r,text:'LOT-1',status:'candidate'}:r.key==='expiry_date'?{...r,text:'2027-12-06',status:'candidate'}:r)};
  const keys=untranslated_row_keys(saved);assert.deepEqual([...keys].sort(),c==='sg'?['allergens','ingredients','storage']:['ingredients','storage'],`${c}: 미번역 번역 대상만(SG는 표시 목록 밖 알레르기 한국어 등록값 포함)`);
  const guard=make_guard(p,saved,keys),out=apply_selective_translation(p,saved,ai_for(p,c),guard);
  assert.deepEqual([...out.applied].sort(),['ingredients','storage'],`${c}: SG 알레르기는 번역 결과가 없어(목록 밖) 그대로`);
  for(const r of saved.rows.filter(x=>!keys.includes(x.key)))assert.ok(same(r,row(out.draft,r.key)),`${c}: ${r.key} 그대로`);
  assert.ok(!row_untranslated(row(out.draft,'storage'),c)&&!row_untranslated(row(out.draft,'ingredients'),c),'번역됨');
  assert.equal(row(out.draft,'precaution').text,row(saved,'precaution').text,'직접 입력 주의 문구 보존');assert.equal(row(out.draft,'lot').text,'LOT-1');assert.equal(row(out.draft,'expiry_date').text,'2027-12-06');
  assert.equal(out.draft.source_signature,saved.source_signature);assert.equal(out.draft.edited,saved.edited);
 }
});
test('1 선택 번역 가드: 요청 뒤 문구가 바뀌었거나, 직접 수정됐거나, 원자료·국가가 다르거나(늦은 응답·다른 작업본) 결과가 없으면 적용하지 않고 초안은 같은 객체로 남는다',()=>{
 const p=product(),saved=fresh(p,'sg'),keys=untranslated_row_keys(saved),guard=make_guard(p,saved,keys),ai=ai_for(p,'sg');
 assert.ok(keys.includes('ingredients')&&keys.includes('storage'));
 const edited=edit_draft(saved,'storage','Keep dry.');const o1=apply_selective_translation(p,edited,ai,guard);
 assert.ok(o1.skipped.some(s=>s.key==='storage'&&s.reason==='edited'));assert.equal(row(o1.draft,'storage').text,'Keep dry.');assert.ok(o1.applied.includes('ingredients'),'다른 줄은 적용');
 const moved={...saved,rows:saved.rows.map(r=>r.key==='storage'?{...r,text:'다른 보관 문구'}:r)};assert.ok(apply_selective_translation(p,moved,ai,guard).skipped.some(s=>s.key==='storage'&&s.reason==='text_changed'));
 const other=product(r=>setf(r,'product.storage_text','다른 보관'));const o2=apply_selective_translation(other,saved,ai,guard);assert.strictEqual(o2.draft,saved);assert.ok(o2.skipped.every(s=>s.reason==='source_changed'));
 const o2b=apply_selective_translation(p,{...saved,source_signature:'x'},ai,guard);assert.ok(o2b.skipped.every(s=>s.reason==='source_changed'));
 assert.strictEqual(apply_selective_translation(p,saved,ai_for(p,'fr'),guard).draft,saved);assert.strictEqual(apply_selective_translation(p,saved,null,guard).draft,saved);
 const done=full(p,'sg');assert.ok(untranslated_row_keys(done).every(k=>k==='allergens'),'번역 완료 초안의 대상은 (SG 목록 밖 알레르기 한국어 등록값) 외 없음');
});
test('1 선택 번역: AI가 불확실로 응답해도 원문(한국어)을 보존하고 확인 필요로 남기며, 직접 확정한 현지어 문구는 대상이 아니다. 고정 보호는 해제하지 않는다(화면 연결 소스 검사)',()=>{
 const p=product(),saved=fresh(p,'fr'),keys=untranslated_row_keys(saved),guard=make_guard(p,saved,keys);
 const out=apply_selective_translation(p,saved,ai_for(p,'fr',a=>{const t=a.texts.find(x=>x.id==='storage');t.uncertain=true;t.note='의미 불확실';}),guard);
 const s=row(out.draft,'storage');assert.equal(s.text,'서늘한 곳에 보관','불확실 → 원문 보존');assert.ok(s.ai.uncertain);assert.equal(row_untranslated(s,'fr'),true);
 assert.ok(!untranslated_row_keys(edit_draft(saved,'storage','Conserver au frais.')).includes('storage'));
 const ws=src('components/label_workspace.tsx'),fn=ws.slice(ws.indexOf('async function translate_saved'),ws.indexOf('async function confirm_meaning'));
 assert.ok(fn.includes('!pinned[key]')&&!/set_pinned/.test(fn),'고정 상태 확인만 하고 해제하지 않음');assert.ok(!fn.includes('.save(')&&!fn.includes('save_work('),'자동 저장 없음');
 assert.ok(fn.includes('old[k]===stored?')&&fn.includes('mark_dirty(k)')&&fn.includes("'/api/labels/translate'"),'늦은 응답 가드·미저장 표시·기존 번역 경로');
});

// ───── 2. 현지어 문구의 한국어 역번역 ─────
test('2 역번역 대상: 이미 목표 언어인 문구(SG 영어 제품명·보관·조리·직접 입력 주의 문구)만, 한국어·미번역·식별 정보·수치·제조원·이미 뜻이 있는 줄은 제외',()=>{
 const p=product(r=>setf(r,'product.storage_text','Keep refrigerated.'));
 let d=fresh(p,'sg');d=edit_note_typed(d,'Do not consume if the package is damaged.');
 d={...d,rows:d.rows.map(r=>r.key==='lot'?{...r,text:'LOT-1'}:r.key==='manufacturer'?{...r,text:'Demo Foods',status:'edited'}:r)};
 const keys=rows_needing_meaning(d).map(r=>r.key).sort();assert.deepEqual(keys,['instructions','precaution','storage'],'영어로 쓰인 줄(제품명·제조국은 제품 관리 등록 한국어를 뜻으로 써서 요청하지 않음)');
 const req=build_meaning_request(d);assert.equal(req.country,'sg');assert.ok(req.items.every(i=>i.lang==='en'&&!/[가-힣]/.test(i.text)));assert.ok(!req.items.some(i=>['lot','manufacturer','ingredients','allergens','nutrition'].includes(i.id)));
 assert.equal(build_meaning_request(fresh(p,'fr')).items.every(i=>i.lang==='fr'),true);
 const done=apply_meaning_results(d,req,ko_of(req),'m').draft;
 assert.equal(rows_needing_meaning(done).length,0,'뜻이 있는 줄은 재요청 없음');
 assert.ok(rows_needing_meaning(edit_draft(done,'storage','Keep cool.')).some(r=>r.key==='storage'),'문구를 고치면 뜻이 무효가 되어 다시 대상');
 assert.ok(rows_needing_meaning({...d,rows:Array.from({length:30},(_,i)=>({...row(d,'storage'),key:`k${i}`}))}).length<=meaning_max_items);
});
test('2 요청 정리(서버): 형식·개수·길이·한국어 포함·중복·식별 키를 거절하고 문구를 정규화한다',()=>{
 const ok=prepare_meaning_request({code:' p-1 ',country:'sg',items:[{id:'storage',text:' Keep   dry. '}]});assert.equal(ok.ok,true);assert.equal(ok.code,'p-1');assert.deepEqual(ok.req,{country:'sg',items:[{id:'storage',text:'Keep   dry.',lang:'en'}]});
 assert.equal(prepare_meaning_request({code:'p',country:'fr',items:[{id:'storage',text:'Au frais'}]}).req.items[0].lang,'fr');
 const bad=b=>prepare_meaning_request(b).ok;
 assert.equal(bad(null),false);assert.equal(bad({code:'p',country:'kr',items:[]}),false);assert.equal(bad({code:'p',country:'sg',items:[]}),false);
 assert.equal(bad({code:'p',country:'sg',items:[{id:'lot',text:'ABC'}]}),false,'식별 정보 줄');assert.equal(bad({code:'p',country:'sg',items:[{id:'storage',text:'냉장 보관'}]}),false,'한국어');
 assert.equal(bad({code:'p',country:'sg',items:[{id:'storage',text:'a'},{id:'storage',text:'b'}]}),false,'중복 id');assert.equal(prepare_meaning_request({code:'p',country:'sg',items:[{id:'storage',text:'x'.repeat(700)}]}).status,'too_large');
 assert.equal(prepare_meaning_request({code:'p',country:'sg',items:Array.from({length:meaning_max_items+1},(_,i)=>({id:`k${i}`,text:'a'}))}).status,'too_large');
});
test('2 응답 검증: id가 요청과 정확히 일치해야 하고, 한국어 아님·숫자·부정·알레르기 분류가 어긋나면 불확실로 표시한다(번역문은 바꾸지 않음)',()=>{
 const req={country:'sg',items:[{id:'storage',text:'Store below 25°C.',lang:'en'},{id:'precaution',text:'Do not consume if the package is damaged.',lang:'en'},{id:'allergens',text:'Contains: fish.',lang:'en'}]};
 const good=validate_meaning_response(req,{items:[{id:'storage',ko:'25°C 이하에서 보관하세요.',uncertain:false,note:''},{id:'precaution',ko:'포장이 손상되었다면 섭취하지 마세요.',uncertain:false,note:''},{id:'allergens',ko:'함유: 어류.',uncertain:false,note:''}]});
 assert.ok(good.every(g=>!g.uncertain),JSON.stringify(good));
 const bad=validate_meaning_response(req,{items:[{id:'storage',ko:'30°C 이하에서 보관하세요.',uncertain:false,note:''},{id:'precaution',ko:'포장이 손상되었다면 섭취해도 됩니다.',uncertain:false,note:''},{id:'allergens',ko:'함유: 우유.',uncertain:false,note:''}]});
 assert.ok(bad[0].uncertain&&bad[0].note.includes('숫자'));assert.ok(bad[1].uncertain&&bad[1].note.includes('부정'));assert.ok(bad[2].uncertain&&bad[2].note.includes('알레르기'));
 assert.ok(validate_meaning_response(req,{items:[{id:'storage',ko:'Keep it',uncertain:false,note:''},{id:'precaution',ko:'x',uncertain:false,note:''},{id:'allergens',ko:'y',uncertain:false,note:''}]}).every(x=>x.uncertain),'한국어가 아니면 불확실');
 assert.throws(()=>validate_meaning_response(req,{items:good.slice(0,2)}),'누락');assert.throws(()=>validate_meaning_response(req,{items:[...good,{id:'x',ko:'한',uncertain:false,note:''}]}),'초과');assert.throws(()=>validate_meaning_response(req,{items:[good[0],good[0],good[2]]}),'중복');assert.throws(()=>validate_meaning_response(req,{nope:1}),'형식');
});
test('2 역번역 적용: 현재 문구에 정확히 대응할 때만 붙고(for_text), 번역문·상태·사유·등록 뜻은 그대로이며, 오래된 응답·문구 수정 뒤에는 무효. 직접 수정 줄은 한국어 뜻만 추가된다',()=>{
 const p=product(r=>setf(r,'product.storage_text','Keep refrigerated.'));let d=fresh(p,'sg');d=edit_note_typed(d,'Do not consume if the package is damaged.');
 const req=build_meaning_request(d),results=ko_of(req);
 const before=JSON.stringify(d.rows.map(r=>({...r,back:undefined})));
 const out=apply_meaning_results(d,req,results,'mock');assert.deepEqual([...out.applied].sort(),req.items.map(i=>i.id).sort());
 assert.equal(JSON.stringify(out.draft.rows.map(r=>({...r,back:undefined}))),before,'번역문·상태·사유·뜻 그대로(back만 추가)');
 const st=row(out.draft,'storage');assert.equal(st.back.for_text,'Keep refrigerated.');assert.ok(back_ok(st));assert.equal(row_tip(st),st.back.ko,'자연스러운 한국어 뜻만');assert.equal(row_meaning_plain(st),st.back.ko);
 const pr=row(out.draft,'precaution');assert.equal(pr.status,'edited');assert.ok(row_tip(pr).startsWith(pr.back.ko),'직접 수정 줄에도 뜻만 추가(모의 응답이 부정 의미를 담지 않아 불확실 표시가 뒤에 붙음)');assert.equal(pr.text,'Do not consume if the package is damaged.');
 const changed=edit_draft(d,'storage','Keep cool.');const o2=apply_meaning_results(changed,req,results,'m');assert.ok(o2.skipped.some(s=>s.id==='storage'&&s.reason==='text_changed'));assert.equal(row(o2.draft,'storage').back,undefined);
 assert.ok(apply_meaning_results(out.draft,req,results,'m').skipped.every(s=>s.reason==='already'));assert.ok(apply_meaning_results({...d,country:'fr'},req,results,'m').skipped.length>0);
 const after=edit_draft(out.draft,'storage','Keep cool.');assert.equal(back_ok(row(after,'storage')),false);assert.ok(!row_tip(row(after,'storage')).includes(st.back.ko));
 const stale={...st,text:'Keep cool.'};assert.equal(back_ok(stale),false,'for_text와 다르면 무효');assert.equal(row_meaning_plain(stale),null);
 const u=row(apply_meaning_results(d,req,results.map(r=>({...r,uncertain:true,note:'의미 불확실'})),'m').draft,'storage');assert.ok(row_tip(u).includes('확인 필요'));
});
test('2 저장·복원 호환: back·조각 뜻은 선택 필드라 저장본(assert_pair)을 깨지 않고 복원 뒤에도 현재 문구에 대응하며, 이전 형식 저장본(back 없음)도 그대로 열린다',async()=>{
 const p=product(r=>setf(r,'product.storage_text','Keep refrigerated.')),a=ctx(p,'sg','unit');
 let d=edit_note_typed(a.original,'Do not consume if the package is damaged.');const req=build_meaning_request(d);d=apply_meaning_results(d,req,ko_of(req),'m').draft;
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const saved=await repo.save('temp',info,a.original,a.output(d),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(saved.ok,true,JSON.stringify(saved));
 const back=(await repo.open(saved.work.id)).saved.current.draft;for(const r of d.rows)assert.ok(same(row(back,r.key).back,r.back),r.key);assert.ok(back_ok(row(back,'precaution')));
 const s2=await repo.save('temp',{...info,product_code:'x'},a.original,a.output(a.original),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(s2.ok,true);
});

// ───── 승인·호출 관리(모의) ─────
test('2 승인: 한국어 뜻 요청은 정확한 요청 내용 해시가 승인 목록 meanings에 있어야 하고(자동 승인 없음), 공용 DB·미승인 제품·제품명 불일치·해시 불일치를 막는다. 기존 번역 요청 해시와 별개다',()=>{
 const req={country:'sg',items:[{id:'storage',text:'Keep dry.',lang:'en'}]},h=ai_request_hash(req),prod={code:'p-1',name_ko:'시연'};
 const ok=[{code:'p-1',name_ko:'시연',meanings:{sg:[h]}}];
 assert.equal(check_meaning_access(prod,ok,false,req).ok,true);
 assert.equal(check_meaning_access(prod,ok,true,req).ok,false,'공용 DB');assert.equal(check_meaning_access(prod,[],false,req).ok,false,'미승인 제품');assert.equal(check_meaning_access({...prod,name_ko:'다름'},ok,false,req).ok,false);
 assert.equal(check_meaning_access(prod,[{code:'p-1',name_ko:'시연',meanings:{sg:['0'.repeat(64)]}}],false,req).ok,false,'해시 불일치');assert.equal(check_meaning_access(prod,[{code:'p-1',name_ko:'시연',requests:{sg:h}}],false,req).ok,false,'번역 승인으로는 역번역 불가');
 assert.equal(check_meaning_access(prod,ok,false,{...req,items:[{...req.items[0],text:'Keep dry!'}]}).ok,false,'문구 한 글자 차이');assert.equal(check_meaning_access(prod,ok,false,{...req,country:'fr'}).ok,false,'다른 국가');
 assert.notEqual(ai_request_hash(build_ai_request(product(),'sg')),h);
});
test('2 호출 장부(임시 폴더에서만 시험): 승인 호출 횟수(meaning_max_calls)가 없으면 막고, 있으면 호출 직전 kind meaning으로 기록하며 번역·주의 문구 호출 횟수와 따로 센다',()=>{
 const root=mkdtempSync(join(tmpdir(),'labels_ledger_test_'));mkdirSync(join(root,'private_data'));
 try{
  const approvals=extra=>[{code:'p-1',name_ko:'시연',max_calls:{sg:5},note_max_calls:{sg:5},...extra}];
  assert.equal(reserve_ai_call('p-1','sg',approvals(),root,()=>'t','meaning').ok,false,'승인 횟수 없음');
  assert.equal(reserve_ai_call('p-1','sg',approvals({meaning_max_calls:{sg:1}}),root,()=>'t1','meaning').ok,true);
  assert.equal(reserve_ai_call('p-1','sg',approvals({meaning_max_calls:{sg:1}}),root,()=>'t2','meaning').ok,false,'상한 초과');
  assert.equal(reserve_ai_call('p-1','sg',approvals(),root,()=>'t3').ok,true,'번역 호출은 따로 센다');assert.equal(reserve_ai_call('p-1','sg',approvals(),root,()=>'t4','note').ok,true);
  const ledger=JSON.parse(readFileSync(join(root,'private_data','labels_ai_call_ledger.json'),'utf8')).calls;
  assert.deepEqual(ledger.map(c=>c.kind??''),['meaning','','note']);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('2 호출 관리(모의 모델): 꺼짐·빈 요청·민감정보·호출 제한·미승인은 모델을 부르지 않고, 정상 응답은 검증해 돌려주며, 형식 오류·실패는 쓰지 않는다. 실제 AI는 호출하지 않는다',async()=>{
 const req={country:'sg',items:[{id:'storage',text:'Keep dry.',lang:'en'}]};let calls=0;
 const good=async()=>{calls++;return {items:[{id:'storage',ko:'건조하게 보관하세요.',uncertain:false,note:''}]};};
 assert.equal((await create_meaning_core({model:null,call_model:good}).meaning(req,'c')).status,'disabled');
 const core=create_meaning_core({model:'m',call_model:good,check_safe:t=>/secret/.test(t)?['비밀']:[]});
 assert.equal((await core.meaning({country:'sg',items:[]},'c')).status,'empty');assert.equal((await core.meaning({country:'sg',items:[{id:'storage',text:'secret',lang:'en'}]},'c')).status,'unsafe');
 assert.equal((await core.meaning(req,'c',{reserve:()=>({ok:false,reason:'승인 없음'})})).status,'not_approved');assert.equal(calls,0,'모델 호출 없음');
 const ok=await core.meaning(req,'c',{reserve:()=>({ok:true})});assert.equal(ok.status,'ok');assert.equal(ok.results[0].ko,'건조하게 보관하세요.');assert.equal(calls,1);
 assert.equal((await create_meaning_core({model:'m',call_model:async()=>({items:[]})}).meaning(req,'c')).status,'invalid');assert.equal((await create_meaning_core({model:'m',call_model:async()=>{throw new Error('boom');}}).meaning(req,'c')).status,'failed');
 const lim=create_meaning_core({model:'m',call_model:good,limits:{per_client_per_min:1}});await lim.meaning(req,'c');assert.equal((await lim.meaning(req,'c')).status,'rate_limited');
 const route=src('../../app/api/labels/meaning/route.ts');assert.ok(route.indexOf('check_meaning_access(')<route.indexOf('meaning_core.meaning(')&&route.includes("'meaning')")&&route.includes('is_same_origin')&&route.includes('shared_db_configured'),'승인 확인 뒤 호출, 호출 직전 예약');
});

// ───── 3. 원재료 조각별 한국어 뜻 ─────
test('3 원재료 조각별 뜻: 구성품명·원재료·원산지 조각이 줄 문구의 정확한 위치에 대응하고 순서·굵게 표시를 보존하며, SG 등록 영문명은 "한국어 등록명과의 일치 미확인"을 밝힌다',()=>{
 for(const c of ['fr','sg']){
  const p=product(),d=full(p,c),r=row(d,'ingredients'),parts=row_parts(r);assert.ok(parts,`${c}: 조각 뜻`);
  let at=0;for(const x of parts){assert.ok(x.start>=at&&x.end>x.start);at=x.end;}
  const pieces=parts.map(x=>r.text.slice(x.start,x.end));
  assert.ok(pieces.some(t=>t.startsWith('Comp-')),'구성품명 조각');
  if(c==='fr'){assert.ok(pieces.includes('AI-1'),'FR: AI 번역 이름');assert.ok(parts.some(x=>x.ko==='역-쌀가루'),'FR: 원재료별 한국어 뜻(AI 역번역)');}
  else {assert.ok(pieces.includes('Rice flour'));assert.ok(parts.some(x=>x.ko==='쌀가루'+'\n'+'(제품 관리 등록 한국어명)'),'SG: 등록 영문명은 등록 한국어명으로 표시');}
  assert.ok(parts.some(x=>x.ko==='태국산'),'원산지 조각');
  assert.ok(r.text.indexOf(pieces.find(t=>/Rice flour|AI-1$/.test(t)))<r.text.indexOf(pieces.find(t=>/Millet flour|AI-2$/.test(t))),'순서 보존');
 }
 const fr=row(full(product(),'fr'),'ingredients');assert.ok(fr.emphasis.length>0,'FR 알레르기 굵게 표시 유지');assert.ok(fr.emphasis.map(e=>fr.text.slice(e.start,e.end)).some(t=>t.length>0));
});
test('3 조각 뜻 무효화·중첩: 줄을 직접 고치거나 문구가 바뀌면 조각 뜻은 쓰지 않고, 하위 원재료 조각도 겹치지 않는 순서로 나온다. 저장·복원 뒤에도 현재 문구에 대응한다',async()=>{
 const p=product(r=>{r.components[0].ingredients[0].children=[{name:'쌀 전분',name_en:'Rice starch',origin:null,is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens:[],labeled_pct:null,pct_basis:null,children:[]}];});
 const d=full(p,'sg'),r=row(d,'ingredients'),parts=row_parts(r);assert.ok(parts);assert.ok(r.text.includes('Rice flour (O1) [Rice starch]'),r.text);
 assert.ok(parts.some(x=>r.text.slice(x.start,x.end)==='Rice starch'&&x.ko.includes('쌀 전분')));
 const edited=row(edit_draft(d,'ingredients','Rice, water'),'ingredients');assert.equal(row_parts(edited),null);assert.equal(edited.parts,undefined);
 assert.equal(row_parts({...r,text:r.text+'!'}),null,'문구가 다르면 무효');assert.equal(row_parts({...r,parts:[{start:5,end:3,ko:'x'}]}),null,'비정상 범위');assert.equal(row_parts({...r,parts:[{start:0,end:4,ko:'a'},{start:2,end:6,ko:'b'}],parts_for:r.text}),null,'겹침');
 const a=ctx(p,'sg','unit'),m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const saved=await repo.save('temp',info,d,a.output(d),new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(saved.ok,true,JSON.stringify(saved));
 const back=row((await repo.open(saved.work.id)).saved.current.draft,'ingredients');assert.ok(same(back.parts,r.parts)&&row_parts(back));
 assert.equal(row_parts({...r,parts:undefined}),null,'조각 정보가 없는 이전 저장본은 줄 전체 툴팁으로 폴백');assert.ok(row_tip(r).length>0&&!row_tip(r).includes('검토 필요'),'폴백 줄 툴팁도 유지(AI 한국어 뜻)');
 const sheet=src('components/label_sheet.tsx'),css=src('../../app/labels/labels.module.css');
 assert.ok(sheet.includes('function PartsText')&&sheet.includes('row_parts(row) ? <PartsText')&&sheet.includes('role="tooltip" lang="ko"'),'화면 연결(소스 검사)');assert.ok(css.includes('.part:hover > .tip'),'조각 툴팁은 조각에만');
 assert.ok(src('services/label_exact_pdf.ts').includes('[role="tooltip"], [lang="ko"]')&&src('services/label_export.ts').includes('[role="tooltip"]'),'PDF 복사본에서 조각 툴팁 제거');
});

// ───── 4. 1차 개선 추가 검증 ─────
test('4 직접 수정 문구의 미번역 판정과 상태 이름이 같다 / 목표 언어가 아닌 정상처럼 보이는 문구 / AI 결과에 한국어가 남은 줄 / 엑셀의 실제 한국어 뜻',()=>{
 const p=product(),fr=fresh(p,'fr'),sg=fresh(p,'sg');
 const wrong=[['fr',edit_draft(fr,'storage','Keep refrigerated.'),'storage',true],['fr',edit_draft(fr,'storage','Conserver au frais.'),'storage',false],['sg',edit_draft(sg,'storage','À conserver au frais.'),'storage',true],['sg',edit_draft(sg,'storage','Keep refrigerated.'),'storage',false],['fr',edit_draft(fr,'instructions','Add the rice cakes to water.'),'instructions',true]];
 for(const [c,d,k,expected] of wrong){const r=row(d,k);assert.equal(row_untranslated(r,c),expected,`${c} ${k} ${r.text}`);}
 for(const r of [...fr.rows,...sg.rows,row(edit_note_typed(sg,'Keep out'),'precaution'),row(edit_draft(sg,'precaution','어린이'),'precaution')])if(row_untranslated(r))assert.equal(status_name(r),'번역 필요',`${r.key}: 판정·상태 이름 일치`);
 const leftover=full(p,'sg',a=>{a.texts.find(t=>t.id==='storage').text='서늘한 곳 Store dry.';});const ls=row(leftover,'storage');assert.equal(row_untranslated(ls,'sg'),true,'AI 줄이어도 한국어 잔존은 미번역');assert.equal(status_name(ls),'번역 필요');
 const names=final_save_blockers({missing_inputs:[],result:label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]}),untranslated_rows:['보관 방법']});assert.ok(names.some(b=>b.id==='untranslated'&&b.lines.includes('보관 방법')),'최종 저장 차단');
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes('filter(r=>row_untranslated(r,country_code))')&&ws.includes('allergen_omissions,untranslated_rows,allergen_suspicions,source_conflicts})'),'차단 조건이 미리보기와 같은 판정');
 const meta={product_name:'x',country:'sg',pack:'unit',area:null,now:new Date('2026-12-08T01:00:00Z')};
 const lines=label_sheet_rows(sg.rows,null,meta).lines,pd=lines.find(l=>l[2]==='Product name')??lines[0];assert.ok(String(pd[4]).includes('등록 한국어 · 표시 문구와 같은 뜻인지는 확인되지 않음'),String(pd));
 const withback=sg.rows.map(r=>r.key==='instructions'?{...r,back:{for_text:r.text,ko:'뜨거운 물을 넣으세요.',model:'m',uncertain:false,note:''}}:r);
 assert.equal(label_sheet_rows(withback,null,meta).lines.find(l=>l[2]==='Directions')[4],'뜨거운 물을 넣으세요.');
 assert.equal(label_sheet_rows(sg.rows.map(r=>r.key==='instructions'?{...r,meaning:null}:r),null,meta).lines.find(l=>l[2]==='Directions')[4],'');
});
test('4 승인 해시 영향: 기존 번역 요청(build_ai_request)의 구조는 그대로이고, 신규 역번역 요청만 별도 승인 대상이다',()=>{
 const p=product(),req=build_ai_request(p,'sg');assert.deepEqual(Object.keys(req).sort(),['components','country','target_lang','texts']);assert.ok(!JSON.stringify(req).includes('meaning'));
 const m=build_meaning_request(edit_draft(fresh(p,'sg'),'storage','Keep dry.'));assert.notEqual(ai_request_hash(m),ai_request_hash(req));
});
