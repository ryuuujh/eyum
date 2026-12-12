// 12/7 주의 문구 자동 번역 + R·S 번역 오류 검증. 모의 응답·모의 호출 함수만 사용한다(실제 OpenAI 호출·외부 전송·공유 DB 접근 없음, 실제 번역 품질 검증 아님).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,carry_edits} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_note_request,prepare_note_request,validate_ai_response,meaning_problems,saved_ai_issues,note_max_chars} from '../services/ai_translation.ts';
import {cross_problems,temperature_problems,negation_added,precaution_problems,language_guess} from '../services/ai_checks.ts';
import {note_needs_translation,note_source_text,note_translated,edit_note_final,apply_note_translation,note_entry_key,note_issue_text} from '../services/precaution_note.ts';
import {label_review_result} from '../services/review_display.ts';
import {create_translate_core} from '../server/ai_translate_core.ts';
import {check_note_access,check_ai_access,reserve_ai_call,ai_request_hash} from '../server/ai_access.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src_file=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const countries=['fr','sg'],packs=['unit','outer'];
const SRC='개봉 후 즉시 섭취, 가열 시 화상 주의';
const GOOD={fr:'Consommer immédiatement après ouverture. Attention aux brûlures lors du chauffage.',sg:'Consume immediately after opening. Beware of burns when heating.'};
const raw=(text,over={})=>({texts:[{id:'precaution',text,back_ko:'개봉 후 즉시 섭취, 가열 시 화상 주의',uncertain:false,note:'',...over}],components:[]});
// 초안에 사용자가 입력한 원문(textarea 입력과 같은 edit_draft 경로)
const typed=(c,pack,text=SRC)=>edit_draft(fill_from_product(product(),generate_draft(product(),c,pack)),'precaution',text);
const row=d=>d.rows.find(r=>r.key==='precaution');
// 모의 호출 함수로 코어를 만들고 번역 결과(검증 포함)를 돌려준다.
// 2026-12-11: calls = 첫 번역 호출만(자동 재번역 = findings가 붙은 호출은 retries에 따로 기록).
function core_with(handler,opts={}){const calls=[],retries=[];const core=create_translate_core({model:'mock-model',call_model:async(req,model,signal,findings)=>{(findings?retries:calls).push(req);return handler(req,model,findings);},...opts});return {core,calls,retries};}
const text_result=out=>out.result.texts.find(t=>t.id==='precaution');

// ───── 요청 만들기·입력 검증 ─────
test('요청: 원문을 정규화하고 같은 글·국가면 같은 요청(캐시·승인 해시 일치), 한글 유무로 원문 언어를 추정만 한다',()=>{
 const a=build_note_request('fr','  개봉 후 즉시 섭취\r\n주의 '),b=build_note_request('fr','개봉 후 즉시 섭취\n주의');
 assert.deepEqual(a,b);assert.equal(a.texts[0].source_lang,'ko');assert.equal(a.target_lang,'fr');assert.deepEqual(a.components,[]);
 assert.equal(build_note_request('sg','Handle with care').texts[0].source_lang,'en');assert.equal(build_note_request('sg','x').target_lang,'en');
 assert.notEqual(ai_request_hash(build_note_request('fr',SRC)),ai_request_hash(build_note_request('sg',SRC)),'국가별 요청 해시 다름');
 assert.notEqual(ai_request_hash(build_note_request('fr',SRC)),ai_request_hash(build_note_request('fr',SRC+'.')),'한 글자만 달라도 다른 해시');
});
test('요청 검증: 빈 글·잘못된 국가·너무 긴 글은 호출 전에 거부(미입력이면 호출하지 않음)',()=>{
 for(const body of [{code:'p',country:'fr',text:'   '},{code:'p',country:'fr',text:''},{code:'p',country:'kr',text:SRC},{code:'',country:'fr',text:SRC},{code:'p',country:'fr'},{code:'p',country:'fr',text:12},null,'x'])assert.equal(prepare_note_request(body).ok,false,JSON.stringify(body));
 const long=prepare_note_request({code:'p',country:'sg',text:'가'.repeat(note_max_chars+1)});assert.equal(long.ok,false);assert.equal(long.status,'too_large');
 const ok=prepare_note_request({code:'p',country:'sg',text:` ${SRC} `});assert.equal(ok.ok,true);assert.equal(ok.req.texts[0].source,SRC);
});

// ───── 정상 번역 · 원문/번역/역번역 보존 · 캐시 ─────
for(const c of countries)for(const pack of packs)test(`${c} ${pack}: 정상 번역 — 입력창은 원문, 미리보기(줄)는 검증된 번역문, 원문·역번역 보존, 번역 후 번역 필요 해제`,async()=>{
 const draft=typed(c,pack);
 assert.equal(note_needs_translation(row(draft)),true,'입력 직후는 번역 전');
 assert.equal(note_translated(row(draft)),false);
 const {core,calls}=core_with(()=>raw(GOOD[c]));
 const out=await core.translate(build_note_request(c,SRC),'t');
 assert.equal(out.status,'ok');assert.equal(calls.length,1);
 const res=text_result(out);assert.equal(res.conflict,false);assert.equal(res.uncertain,false);assert.equal(res.source,SRC);
 const done=apply_note_translation(draft,res,out.result.model);
 const r=row(done);
 assert.equal(r.text,GOOD[c]);assert.equal(r.ai.source_text,SRC,'원문 보존');assert.equal(r.ai.back_ko,'개봉 후 즉시 섭취, 가열 시 화상 주의','역번역 보존');assert.equal(r.status,'edited');
 assert.equal(note_source_text(r),SRC,'입력창에는 원문');assert.equal(note_needs_translation(r),false);assert.equal(note_translated(r),true);
 assert.equal(done.edited,true,'직접 입력 표시 유지');
 assert.deepEqual(saved_ai_issues(done),[],'저장본 재검증 통과');
 const rr=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:done.rows,held_reasons:[],all_rows:done.rows,pack});
 assert.ok(!(rr.action.find(a=>a.id==='translate')?.lines??[]).some(l=>l.includes('주의 문구')),'번역되면 번역 필요 목록에서 빠짐');
});
test('캐시: 같은 원문·국가는 다시 호출하지 않고(서버 캐시) 원문이 다르면 새로 호출',async()=>{
 const {core,calls}=core_with(()=>raw(GOOD.fr));
 const a=await core.translate(build_note_request('fr',SRC),'t'),b=await core.translate(build_note_request('fr',SRC),'t');
 assert.equal(a.cached,false);assert.equal(b.cached,true);assert.equal(calls.length,1);
 await core.translate(build_note_request('fr',SRC+' 합니다'),'t');assert.equal(calls.length,2,'원문이 다르면 새 요청');
 await core.translate(build_note_request('sg',SRC),'t');assert.equal(calls.length,3,'국가가 다르면 새 요청');
});

// ───── 원문 변경 무효화 · 오래된 응답 차단 · 이어받기 ─────
test('원문 변경: 번역이 붙은 뒤 원문을 고치면 이전 번역은 무효(번역 전 상태로), 이전 응답을 새 원문에 적용하지 않는다',async()=>{
 const {core}=core_with(()=>raw(GOOD.fr));
 const out=await core.translate(build_note_request('fr',SRC),'t');const res=text_result(out);
 const done=apply_note_translation(typed('fr','unit'),res,'m');
 const changed=edit_draft(done,'precaution',note_source_text(row(done))+' 후 바로 드세요');
 assert.equal(row(changed).ai,undefined,'이전 번역 폐기');assert.equal(note_needs_translation(row(changed)),true);
 assert.equal(apply_note_translation(changed,res,'m'),changed,'이전 원문의 늦은 응답은 적용 안 함');
});
test('오래된 응답: 원문이 바뀐 줄·이미 번역된 줄·미리보기 팝업에서 확정한 줄·비운 줄에는 적용하지 않는다',async()=>{
 const {core}=core_with(()=>raw(GOOD.sg));
 const res=text_result(await core.translate(build_note_request('sg',SRC),'t'));
 const other=typed('sg','unit','Do not microwave');assert.equal(apply_note_translation(other,res,'m'),other);
 const translated=apply_note_translation(typed('sg','unit'),res,'m');assert.equal(apply_note_translation(translated,res,'m'),translated,'이미 번역된 줄은 다시 바꾸지 않음');
 const final=edit_note_final(typed('sg','unit'),'Direct final text');assert.equal(row(final).text,'Direct final text');assert.equal(note_needs_translation(row(final)),false,'직접 확정한 줄은 번역 대상 아님');
 assert.equal(apply_note_translation(final,res,'m'),final);
 const cleared=edit_draft(typed('sg','unit'),'precaution','');assert.equal(apply_note_translation(cleared,res,'m'),cleared);
 assert.equal(apply_note_translation(typed('sg','unit'),undefined,'m').rows.length,typed('sg','unit').rows.length);
 // 제품·국가·포장이 바뀐 초안 키는 따로 격리: 다른 초안에 적용해도 원문이 다르면 무변화
 assert.equal(note_entry_key('p1','fr','a')===note_entry_key('p1','sg','a'),false);assert.equal(note_entry_key('p1','fr','a')===note_entry_key('p2','fr','a'),false);
});
test('포장 이어받기: 번역 결과·확정 표시·미번역 원문이 개별포장→외박스로 그대로 이어받아지고 번역문이 원문처럼 바뀌지 않는다',async()=>{
 const {core}=core_with(()=>raw(GOOD.fr));
 const res=text_result(await core.translate(build_note_request('fr',SRC),'t'));
 const unit=apply_note_translation(typed('fr','unit'),res,'m'),outer_base=fill_from_product(product(),generate_draft(product(),'fr','outer'));
 const carried=carry_edits(unit,outer_base);
 assert.equal(row(carried).text,GOOD.fr);assert.equal(row(carried).ai.source_text,SRC);assert.equal(note_source_text(row(carried)),SRC);assert.equal(note_needs_translation(row(carried)),false);
 const raw_unit=typed('fr','unit'),carried_raw=carry_edits(raw_unit,outer_base);
 assert.equal(note_needs_translation(row(carried_raw)),true,'미번역 원문은 이어받아도 번역 필요');assert.equal(row(carried_raw).text,SRC,'원문 삭제 없음');
 const fin=carry_edits(edit_note_final(typed('fr','unit'),'Texte final'),outer_base);assert.equal(note_needs_translation(row(fin)),false);
});
test('저장·불러오기: 번역 결과와 원문이 저장본(JSON)에 그대로 남고, 미번역 원문은 불러온 뒤에도 번역 필요로 보이며, 저장본 번역은 지금 기준으로 다시 검증된다',async()=>{
 const {core}=core_with(()=>raw(GOOD.sg));
 const res=text_result(await core.translate(build_note_request('sg',SRC),'t'));
 const done=apply_note_translation(typed('sg','unit'),res,'m');
 const loaded=JSON.parse(JSON.stringify(done));
 assert.equal(row(loaded).text,GOOD.sg);assert.equal(note_source_text(row(loaded)),SRC);assert.deepEqual(saved_ai_issues(loaded),[]);
 const tampered=JSON.parse(JSON.stringify(done));row(tampered).text='Consume immediately after opening. Do not worry about burns.';
 assert.match(saved_ai_issues(tampered).join(),/저장본 AI 번역이 현재 검증을 통과하지 못함/);
 const untranslated=JSON.parse(JSON.stringify(typed('sg','unit')));assert.equal(note_needs_translation(row(untranslated)),true);
});

// ───── 실패·미승인·미검증 상태 표시(원문 삭제 없음) ─────
test('실패·꺼짐·민감정보·호출 제한: 번역 문구를 확정하지 않고 원문을 보존하며 라벨 검토 결과에 사유가 표시된다',async()=>{
 const draft=typed('fr','unit');
 const bad=core_with(()=>{throw new Error('boom');});
 const f=await bad.core.translate(build_note_request('fr',SRC),'t');assert.equal(f.status,'failed');
 const off=create_translate_core({model:null,call_model:async()=>raw('x')});const d=await off.translate(build_note_request('fr',SRC),'t');assert.equal(d.status,'disabled');
 const unsafe=core_with(()=>raw('x'),{check_safe:text=>/@/.test(text)?['email']:[]});
 const u=await unsafe.core.translate(build_note_request('fr','연락처 a@b.com 문의'),'t');assert.equal(u.status,'unsafe');assert.equal(unsafe.calls.length,0,'민감정보가 있으면 호출하지 않음');
 const limited=core_with(()=>raw(GOOD.fr),{limits:{per_client_per_min:1}});
 await limited.core.translate(build_note_request('fr','가'),'c');assert.equal((await limited.core.translate(build_note_request('fr','나'),'c')).status,'rate_limited');
 for(const [out,expect] of [[f,/미적용/],[d,/꺼져/]]){
  const issue=note_issue_text(row(draft),{status:out.status,message:out.message,asked:'a',got:null});assert.match(issue,expect);
  assert.equal(row(draft).text,SRC,'원문 보존');assert.equal(note_needs_translation(row(draft)),true,'정상 번역처럼 보이지 않음(번역 필요 유지)');
  const rr=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:draft.rows,held_reasons:[],all_rows:draft.rows,note_issue:issue,pack:'unit'});
  const line=rr.action.find(a=>a.id==='translate')?.lines.find(l=>l.includes('주의 문구'));assert.ok(line&&line.includes(issue),line);
 }
 assert.match(note_issue_text(row(draft),undefined),/입력창을 벗어나면/);assert.match(note_issue_text(row(draft),{status:'pending',asked:'a',got:null}),/번역 중/);
 assert.equal(note_issue_text(row(apply_note_translation(draft,{source:SRC,source_lang:'ko',text:'x',back_ko:'',uncertain:false,conflict:false,note:'',id:'precaution'},'m')),undefined),null,'번역되면 사유 없음');
});
test('미승인: 승인 목록에 정확한 전송 내용(문구 해시)이 있어야 하고, note_max_calls·제품 원자료 승인만으로는 허용되지 않는다',()=>{
 for(const c of countries){
  const req=build_note_request(c,SRC),hash=ai_request_hash(req),prod={code:'p-demo',name_ko:'데모'};
  const base={code:'p-demo',name_ko:'데모'};
  assert.equal(check_note_access(prod,[],false,req).ok,false,'목록에 제품 없음');
  assert.equal(check_note_access(prod,[{...base,name_ko:'다른 이름',notes:{[c]:[hash]}}],false,req).ok,false,'제품명 불일치');
  assert.equal(check_note_access(prod,[{...base}],false,req).ok,false,'notes 없음');
  assert.equal(check_note_access(prod,[{...base,note_max_calls:{[c]:5}}],false,req).ok,false,'호출 상한만으로는 승인 아님');
  assert.equal(check_note_access(prod,[{...base,requests:{[c]:ai_request_hash({...req,texts:[]})},max_calls:{[c]:5}}],false,req).ok,false,'제품 원자료 승인·max_calls는 주의 문구 승인이 아님');
  assert.equal(check_note_access(prod,[{...base,notes:{[c]:[ai_request_hash(build_note_request(c,SRC+'!'))]},note_max_calls:{[c]:5}}],false,req).ok,false,'다른 문구 해시');
  assert.equal(check_note_access(prod,[{...base,notes:{[c==='fr'?'sg':'fr']:[hash]}}],false,req).ok,false,'다른 국가 해시');
  assert.equal(check_note_access(prod,[{...base,notes:{[c]:[hash]}}],true,req).ok,false,'공유 DB 환경 차단');
  assert.equal(check_note_access(prod,[{...base,notes:{[c]:[hash]}}],false,req).ok,true,'정확한 문구 승인');
  assert.equal(check_note_access(prod,[{...base,notes:{[c]:'x'}}],false,req).ok,false,'형식이 틀린 목록은 차단');
 }
});
test('호출 장부: 주의 문구 호출은 따로 세어 note_max_calls로만 제한하고, 제품 원자료 호출 횟수와 기존 기록은 그대로',()=>{
 const root=mkdtempSync(join(tmpdir(),'labels-note-ledger-'));mkdirSync(join(root,'private_data'));
 writeFileSync(join(root,'private_data','labels_ai_call_ledger.json'),JSON.stringify({calls:[{code:'p-demo',country:'fr',at:'2026-12-04T00:00:00Z'}]}));
 const appr=[{code:'p-demo',name_ko:'데모',max_calls:{fr:1,sg:1},note_max_calls:{fr:2}}];
 assert.equal(reserve_ai_call('p-demo','fr',appr,root).ok,false,'기존 기록 1건으로 제품 호출은 이미 소진(주의 문구 호출과 섞이지 않음)');
 assert.equal(reserve_ai_call('p-demo','fr',appr,root,undefined,'note').ok,true);
 assert.equal(reserve_ai_call('p-demo','fr',appr,root,undefined,'note').ok,true);
 assert.equal(reserve_ai_call('p-demo','fr',appr,root,undefined,'note').ok,false,'note_max_calls(2) 초과 차단');
 assert.equal(reserve_ai_call('p-demo','sg',appr,root,undefined,'note').ok,false,'상한 미설정 국가는 차단');
 assert.equal(reserve_ai_call('p-demo','sg',appr,root).ok,true,'SG 제품 호출은 주의 문구 호출과 무관하게 가능');
 const calls=JSON.parse(readFileSync(join(root,'private_data','labels_ai_call_ledger.json'),'utf8')).calls;
 assert.equal(calls.filter(x=>x.kind==='note').length,2);assert.equal(calls.filter(x=>!x.kind).length,2,'기존 기록 유지');
 assert.equal(check_ai_access({code:'p-demo',name_ko:'데모'},[{code:'p-demo',name_ko:'데모'}],false,build_note_request('fr',SRC)).ok,false,'기존 제품 원자료 승인 경로는 그대로(요청 해시 필요)');
});

// ───── R·S·알레르기·부정·안전 표현 검증(주의 문구와 기존 번역 모두) ─────
const CHECKS=[
 ['R 시설 부정 추가(밀을 사용→사용하지 않음)','밀을 사용한 시설에서 제조',{fr:"Fabriqué dans un établissement n'utilisant pas de blé.",sg:'Manufactured in a facility that does not use wheat.'},{fr:'Fabriqué dans un établissement utilisant du blé.',sg:'Manufactured in a facility that uses wheat.'},/부정 의미 추가/],
 ['S 냉장·냉동 온도 대응 뒤바뀜','냉장 2°C, 냉동 -18°C 보관',{fr:'Congelé à 2 °C, réfrigéré à −18 °C.',sg:'Keep frozen at 2°C, refrigerated at -18°C.'},{fr:'Réfrigéré à 2 °C, congelé à −18 °C.',sg:'Keep refrigerated at 2°C, frozen at -18°C.'},/대응/],
 ['기존 부정 누락','사용 후 재냉동 금지',{fr:'Recongeler après usage.',sg:'Refreeze after use.'},{fr:'Ne pas recongeler après usage.',sg:'Do not refreeze after use.'},/부정 의미 누락/],
 ['온도 부호','영하 18도 이하 보관',{fr:'Conserver à 18 °C maximum.',sg:'Store at 18 °C or below.'},{fr:'Conserver à -18 °C maximum.',sg:'Store at -18 °C or below.'},/부호/],
 ['보관 조건 변경(냉동→냉장)','냉동 보관',{fr:'Conserver au réfrigérateur.',sg:'Keep refrigerated.'},{fr:'À conserver congelé.',sg:'Keep frozen.'},/보관 조건/],
 ['알레르기 직접 함유→교차접촉','대두 함유',{fr:'Peut contenir du soja.',sg:'May contain soy.'},{fr:'Contient du soja.',sg:'Contains soy.'},/교차접촉/],
 ['알레르기 임의 추가','대두 함유',{fr:'Contient du soja et du lait.',sg:'Contains soy and milk.'},{fr:'Contient du soja.',sg:'Contains soy.'},/알레르기 표기 추가/],
 ['알레르기 누락','대두, 우유 함유',{fr:'Contient du soja.',sg:'Contains soy.'},{fr:'Contient du soja et du lait.',sg:'Contains soy and milk.'},/알레르기 표기 누락/],
 ['교차접촉→직접 함유','밀을 사용한 시설에서 제조',{fr:'Contient du blé.',sg:'Contains wheat.'},{fr:'Fabriqué dans un établissement utilisant du blé.',sg:'Manufactured in a facility that uses wheat.'},/직접 함유|교차접촉/],
 ['숫자·단위 변경','전자레인지 700W로 90초 가열',{fr:'Chauffer 60 secondes au micro-ondes à 800 W.',sg:'Microwave for 60 seconds at 800W.'},{fr:'Chauffer 90 secondes au micro-ondes à 700 W.',sg:'Microwave for 90 seconds at 700W.'},/숫자/],
 ['안전 표현(화상) 누락','가열 후 뜨거우니 화상 주의',{fr:'Après chauffage, laisser reposer.',sg:'Let stand after heating.'},{fr:'Attention : très chaud après chauffage, risque de brûlure.',sg:'Caution: very hot after heating, risk of burns.'},/화상/],
];
for(const c of countries)test(`${c}: 주의 문구 검증 — 잘못된 번역은 충돌로 걸러 번역을 확정하지 않고, 정상 번역은 통과`,async()=>{
 for(const [name,source,wrong,right,re] of CHECKS){
  const req=build_note_request(c,source);
  const w=text_result({result:validate_ai_response(req,raw(wrong[c]),'m')}),o=text_result({result:validate_ai_response(req,raw(right[c]),'m')});
  assert.equal(w.conflict,true,`${name} 잘못된 번역이 충돌로 안 잡힘`);assert.match(w.note,re,name);
  assert.equal(o.conflict,false,`${name} 정상 번역이 충돌로 잡힘: ${o.note}`);
  const draft=typed(c,'unit',source);
  assert.equal(apply_note_translation(draft,w,'m'),draft,`${name}: 검증 실패 번역은 확정하지 않고 원문 보존`);
  assert.equal(row(apply_note_translation(draft,o,'m')).text,right[c],name);
 }
});
test('AI가 스스로 불확실이라고 한 번역도 확정하지 않는다(원문 보존)',()=>{
 const req=build_note_request('fr',SRC),res=text_result({result:validate_ai_response(req,raw(GOOD.fr,{uncertain:true,note:'뜻이 모호'}),'m')});
 assert.equal(res.uncertain,true);const d=typed('fr','unit');assert.equal(apply_note_translation(d,res,'m'),d);
 assert.match(note_issue_text(row(d),{status:'ok',text:res,asked:'a',got:'a'}),/검증을 통과하지 못해/);
});
test('한글이 없다는 이유만으로 대상 언어로 보지 않는다: SG는 영어 문구가 그대로 와도 영어임이 확실할 때만 확정, FR은 영어 문구가 그대로 반환되면 번역 성공이 아니라 확인 필요',async()=>{
 const text='Handle with care';
 // SG(영어 라벨): 영어로 쓴 문구를 AI가 그대로 돌려줌 → 대상 언어(영어)로 확실하므로 확정
 const sg=typed('sg','unit',text);
 assert.equal(note_needs_translation(row(sg)),true);assert.equal(build_note_request('sg',text).texts[0].source_lang,'en');
 const {core}=core_with(()=>raw(text,{note:'이미 대상 언어'}));
 const sgres=text_result(await core.translate(build_note_request('sg',text),'t'));assert.equal(sgres.conflict,false,sgres.note);
 const done=apply_note_translation(sg,sgres,'m');assert.equal(row(done).text,text);assert.equal(row(done).ai.source_text,text);assert.equal(note_needs_translation(row(done)),false);
 // FR(프랑스어 라벨): 영어 문구가 그대로 반환됨 → 번역 성공으로 확정하지 않고 확인 필요(원문 보존)
 const fr=typed('fr','unit',text),frres=text_result({result:validate_ai_response(build_note_request('fr',text),raw(text),'m')});
 assert.equal(frres.conflict,true);assert.match(frres.note,/프랑스어가 아니라 영어로 보임/);
 assert.equal(apply_note_translation(fr,frres,'m'),fr,'확정하지 않음');assert.equal(note_needs_translation(row(fr)),true,'번역 필요 유지');
 // 번역이 한글을 남기거나 다른 언어로 오면 SG도 확인 필요
 assert.equal(text_result({result:validate_ai_response(build_note_request('sg',SRC),raw(SRC),'m')}).conflict,true,'한글 원문이 그대로 돌아옴');
 assert.equal(text_result({result:validate_ai_response(build_note_request('sg',SRC),raw(GOOD.fr),'m')}).conflict,true,'프랑스어가 돌아옴(SG는 영어)');
 // 대상 언어 여부가 불확실(짧아서 판단 불가)한데 원문과 같으면 확인 필요, 원문과 다르면 통과
 assert.equal(text_result({result:validate_ai_response(build_note_request('fr','Hot'),raw('Hot'),'m')}).conflict,true,'불확실하면 확인 필요');
 assert.equal(text_result({result:validate_ai_response(build_note_request('fr','뜨거움'),raw('Chaud'),'m')}).conflict,false);
 assert.equal(language_guess('Consommer immédiatement après ouverture.'),'fr');assert.equal(language_guess('Keep frozen.'),'en');assert.equal(language_guess('Hot'),'unknown');
});
test('기존 번역(교차접촉·보관)에도 같은 규칙 적용: 교차접촉 부정 추가·보관 대응 바뀜은 충돌',()=>{
 const label=g=>g;
 assert.match(cross_problems('밀을 사용한 시설에서 제조',{text:"Fabriqué dans un établissement n'utilisant pas de blé",kind:'facility',groups:['gluten']},label).join(),/부정 의미 추가/);
 assert.equal(cross_problems('밀을 사용한 시설에서 제조',{text:'Fabriqué dans un établissement utilisant du blé',kind:'facility',groups:['gluten']},label).length,0);
 assert.match(meaning_problems('냉장 2°C, 냉동 -18°C','Frozen at 2°C, refrigerated at -18°C','en').join(),/대응/);
 assert.deepEqual(meaning_problems('냉장 2°C, 냉동 -18°C','Refrigerated at 2°C, frozen at -18°C','en'),[]);
 assert.equal(negation_added('밀을 사용하는 제조시설','facility free of wheat'),true);assert.equal(negation_added('해당 없음','None'),false);assert.equal(negation_added('사용 금지','Do not use'),false);
 assert.deepEqual(temperature_problems('2°C 이하 냉장, -18°C 이하 냉동','Refrigerated at 2°C or below; frozen at -18°C or below'),[]);
 assert.deepEqual(precaution_problems(SRC,GOOD.sg,g=>g,'en'),[]);
});

// ───── 화면·서버 연결(구조) ─────
test('연결: 입력창을 벗어날 때만 요청, 입력 중 호출 없음, 같은 원문 재요청 방지, 번역 필요 표시·승인 확인·민감정보 검사 경로',()=>{
 const ws=src_file('components/label_workspace.tsx');
 assert.ok(ws.includes('onBlur={()=>{set_note_focus(false);request_note();}}')&&!/onChange=\{[^}]*request_note/.test(ws),'onBlur에서만 요청');
 assert.ok(ws.includes('const known=note_store[entry_key]')&&ws.includes('if(known&&!note_can_retry(known,now_ms()))')&&ws.includes('if(note_inflight.current.has(entry_key))return;')&&ws.includes("'/api/labels/translate_note'"));
 assert.ok(ws.includes('value={note_text}')&&ws.includes('note_issue,caution_unconfirmed,pack'),'입력창은 원문, 검토 결과에 사유 전달');
 assert.ok(ws.includes('(k,v)=>apply_preview_edit(k,v,true)'),'미리보기 팝업 편집은 현지어 확정');
 const route=src_file('../../app/api/labels/translate_note/route.ts');
 for(const t of ['is_same_origin','prepare_note_request','check_note_access','shared_db_configured','reserve_ai_call(shared.code, country, approvals, undefined, undefined, \'note\')','translate_core.translate'])assert.ok(route.includes(t),t);
 assert.ok(route.indexOf('check_note_access')<route.indexOf('translate_core.translate'),'승인 확인 뒤에 번역 호출');
 const sheet=src_file('components/label_sheet.tsx');assert.ok(sheet.includes('untranslated={row_untranslated(row, country_code)}')&&sheet.includes("${untranslated ? styles.sheet_pending : ''}")&&src_file('services/meaning_display.ts').includes('note_untranslated(row)'),'번역 전 원문은 보류 색 표시(12/8: 모든 번역 대상 줄이 같은 판정 row_untranslated 사용, 주의 문구 규칙 note_untranslated 포함)');
 const server=src_file('server/ai_translate_server.ts');assert.ok(server.includes('Text id "precaution"')&&server.includes('store:false')||server.includes('store: false'));
 assert.ok(!/legal_approval\s*[:=]\s*true|print_ready\s*[:=]\s*true/.test(ws+route+src_file('services/precaution_note.ts')));
});
