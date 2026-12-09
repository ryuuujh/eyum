// 12/7 보완: 대상 언어 확인·보관 조건 대응·절별 부정·재시도·오래된 응답·PDF 미번역 표시·제품 관리 주의 문구(product.caution_en, 모의 API 응답).
// 모의 응답·모의 제품 데이터만 사용한다(실제 OpenAI 호출·외부 전송·공유 DB 접근·팀원 코드 변경 없음). 프랑스·싱가포르·개별포장·외박스 모두 확인.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft,draft_key} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request,build_note_request,validate_ai_response,apply_ai_result,meaning_problems} from '../services/ai_translation.ts';
import {storage_condition_problems,negation_clause_problems,temperature_problems} from '../services/ai_checks.ts';
import {note_needs_translation,note_untranslated,note_can_retry,note_issue_text,note_retry_ms,apply_note_to_drafts,edit_note_final} from '../services/precaution_note.ts';
import {label_review_result} from '../services/review_display.ts';
import {print_label} from '../services/label_export.ts';
import {check_ai_access,ai_request_hash} from '../server/ai_access.ts';
const countries=['fr','sg'],packs=['unit','outer'];
const src_file=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
const demo_json=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
// 제품 관리 공유 API가 product.caution_en을 추가한 응답을 흉내 낸다(값·확인 상태 포함). status: confirmed | needs_check | missing | on_hold
function product_with(caution,status='confirmed'){
 const d=demo_json(),tpl=d.fields.find(f=>f.key==='product.storage_text');
 if(caution!==undefined){const ok=status==='confirmed';d.fields.push({...tpl,key:'product.caution_en',field:'caution_en',label:'주의 문구',value:caution,raw:caution,status,status_label:ok?'확인됨':status==='needs_check'?'확인 필요':'미확인',usable:ok});
  // 공유 API 응답의 summary는 필드 수·상태별 수와 일치해야 한다(validate_product가 확인).
  d.summary.total+=1;if(ok)d.summary.usable+=1;else if(status==='needs_check')d.summary.needs_check+=1;else d.summary.missing+=1;}
 return map_product(validate_product(d));
}
const row=d=>d.rows.find(r=>r.key==='precaution');
const draft_of=(p,c,pack)=>fill_from_product(p,generate_draft(p,c,pack));
const raw=(text,over={})=>({texts:[{id:'precaution',text,back_ko:'역번역',uncertain:false,note:'',...over}],components:[]});
const result_of=(p,c,r)=>validate_ai_response(build_ai_request(p,c),r,'mock-model');

// ───── 1. 보관 조건·이상 이하·절별 부정 ─────
test('보관 조건: 여러 조건이면 낱말 누락을 허용하지 않고, 조건 하나이고 온도가 어울릴 때만 낱말 없이 온도 값만 있어도 허용',()=>{
 assert.match(storage_condition_problems('냉장 2°C, 냉동 -18°C 보관','Conserver à 2 °C et à −18 °C.').join(),/낱말이 번역문에서 빠졌거나/,'조건 둘 이상 → 누락 불가');
 assert.match(storage_condition_problems('냉장 2°C, 냉동 -18°C 보관','Store at 2°C and at -18°C.').join(),/빠졌거나/);
 assert.deepEqual(storage_condition_problems('냉장 0~4℃','Conserver entre 0 et 4 °C'),[],'하나이고 냉장 범위에 어울림');
 assert.deepEqual(storage_condition_problems('냉동 -18°C 보관','Conserver à -18 °C.'),[]);
 assert.match(storage_condition_problems('냉동 2°C 보관','Conserver à 2 °C').join(),/빠졌거나/,'냉동에 어울리지 않는 온도는 낱말 누락 불가');
 assert.match(storage_condition_problems('냉동 보관','Store in a cool place.').join(),/빠졌거나/,'온도가 없으면 낱말 누락 불가');
 assert.match(storage_condition_problems('냉장 2°C 보관','Keep at 2°C and 5°C.').join(),/빠졌거나/,'온도 값이 달라도 불가');
});
test('보관 조건: 이상·이하와 낱말-온도 짝이 모두 같아야 통과(이하↔이상 바뀜·짝 바뀜은 충돌)',()=>{
 const src='2°C 이하 냉장, -18°C 이하 냉동';
 assert.deepEqual(temperature_problems(src,'Refrigerated at 2°C or below; frozen at -18°C or below'),[]);
 assert.deepEqual(temperature_problems(src,'Réfrigéré à 2 °C maximum, congelé à −18 °C ou moins'),[]);
 assert.match(temperature_problems(src,'Refrigerated at 2°C or above; frozen at -18°C or below').join(),/대응|이상·이하/,'냉장 이하→이상');
 assert.match(temperature_problems(src,'Frozen at 2°C or below; refrigerated at -18°C or below').join(),/대응/,'짝 바뀜');
 assert.match(temperature_problems('냉장 2°C 이상 보관','Refrigerated at 2°C or below').join(),/이상·이하|대응/);
 assert.deepEqual(temperature_problems('냉장 2°C 이상 보관','Keep refrigerated at 2°C or above.'),[]);
 assert.match(meaning_problems('2°C 이하 냉장, -18°C 이하 냉동','Refrigerated at 2°C or above; frozen at -18°C or below','en').join(),/이상·이하|대응/,'meaning_problems 경유');
});
test('절별 부정: 부정이 다른 절로 옮겨 가거나 한 절의 의미가 반전되면 충돌(절 수가 다르면 비교하지 않음)',()=>{
 assert.match(negation_clause_problems('열지 마세요. 가열하세요.','Ouvrir. Ne pas chauffer.').join(),/절별 부정/);
 assert.deepEqual(negation_clause_problems('열지 마세요. 가열하세요.','Ne pas ouvrir. Chauffer.'),[]);
 assert.match(negation_clause_problems('열지 마세요. 가열하세요.','Open it. Do not heat.').join(),/절별 부정/);
 assert.deepEqual(negation_clause_problems('열지 마세요. 가열하세요.','Do not open. Heat it.'),[]);
 assert.match(negation_clause_problems('냉동 보관, 해동 후 재냉동 금지','Do not freeze, refreeze after thawing.').join(),/절별 부정/,'두 절의 부정이 서로 바뀜');
 assert.deepEqual(negation_clause_problems('냉동 보관, 해동 후 재냉동 금지','Keep frozen, do not refreeze after thawing.'),[]);
 assert.deepEqual(negation_clause_problems('열지 마세요. 가열하세요.','Ne pas ouvrir et chauffer.'),[],'절 수가 달라지면 비교하지 않음(전체 부정 검사는 별도)');
 assert.match(meaning_problems('열지 마세요. 가열하세요.','Ouvrir. Ne pas chauffer.','fr').join(),/절별 부정/,'meaning_problems 경유');
});

// ───── 2. 재시도(자동 반복 없음) ─────
test('재시도: 일시적 실패는 시간이 지난 뒤 사용자가 다시 입력창을 벗어날 때만 가능, 꺼짐·미승인·민감정보·길이·정상은 다시 요청하지 않는다',()=>{
 const t0=1_000_000;
 for(const status of ['failed','invalid']){const e={status,asked:'a',got:null,at:t0};assert.equal(note_can_retry(e,t0+note_retry_ms[status]-1),false);assert.equal(note_can_retry(e,t0+note_retry_ms[status]),true);}
 assert.equal(note_can_retry({status:'rate_limited',asked:'a',got:null,at:t0},t0+60000),true);
 for(const status of ['ok','disabled','not_approved','unsafe','too_large','empty','pending'])assert.equal(note_can_retry({status,asked:'a',got:null,at:t0},t0+10**9),false,status);
 assert.equal(note_can_retry({status:'failed',asked:'a',got:null},t0+10**9),false,'시각 없는 기록은 재시도 없음');assert.equal(note_can_retry(undefined,t0),false);
 const draft=edit_draft(draft_of(product_with(undefined),'fr','unit'),'precaution','개봉 후 즉시 섭취');
 assert.match(note_issue_text(row(draft),{status:'failed',message:'AI 번역에 실패했어요.',asked:'a',got:null,at:t0}),/다시 벗어나면 다시 시도/);
 assert.doesNotMatch(note_issue_text(row(draft),{status:'not_approved',message:'미승인',asked:'a',got:null,at:t0}),/다시 시도/);
 const ws=src_file('components/label_workspace.tsx');
 assert.ok(ws.includes('note_can_retry(known,now_ms())')&&!/setInterval|setTimeout\([^)]*request_note/.test(ws),'자동 반복 호출 없음(입력창 이탈 이벤트에서만)');
});

// ───── 3. 오래된 응답이 현재·초기화된 초안을 덮지 않음 ─────
test('오래된 응답: 지워진(다시 채우기·초기화) 초안을 다시 만들지 않고, 다른 제품·국가·포장 초안과 원문이 바뀐 줄은 건드리지 않는다',()=>{
 const text='개봉 후 즉시 섭취';
 const good_res=(c)=>validate_ai_response(build_note_request(c,text),raw(c==='fr'?'Consommer immédiatement après ouverture.':'Consume immediately after opening.',{back_ko:text}),'m').texts[0];
 for(const c of countries)for(const pack of packs){
  const p=product_with(undefined),key=draft_key(p,c,pack),typed=edit_draft(draft_of(p,c,pack),'precaution',text);
  const mine=good_res(c);assert.equal(mine.conflict,false,mine.note);
  const other_pack=draft_key(p,c,pack==='unit'?'outer':'unit'),other_country=draft_key(p,c==='fr'?'sg':'fr',pack),other_product=draft_key(map_product(validate_product({...demo_json(),code:'p-other',item_id:'item-other'})),c,pack);
  const previous={[key]:typed,[other_pack]:edit_draft(draft_of(p,c,pack==='unit'?'outer':'unit'),'precaution',text)};
  const applied=apply_note_to_drafts(previous,key,mine,'m');
  assert.equal(row(applied[key]).ai.source_text,text,'해당 키 초안에 적용');assert.equal(applied[other_pack],previous[other_pack],'다른 포장 초안은 그대로');
  // 새 값으로 다시 채우기·초기화로 초안이 지워진 뒤 늦은 응답
  const cleared={...previous};delete cleared[key];assert.equal(apply_note_to_drafts(cleared,key,mine,'m'),cleared,'지워진 초안을 다시 만들지 않음');assert.equal(Object.hasOwn(apply_note_to_drafts(cleared,key,mine,'m'),key),false);
  // 다른 제품·국가의 키에는 적용되지 않음(키가 다르면 초안이 없어 무변화)
  assert.equal(apply_note_to_drafts(previous,other_country,mine,'m'),previous);assert.equal(apply_note_to_drafts(previous,other_product,mine,'m'),previous);
  assert.equal(new Set([key,other_pack,other_country,other_product]).size,4,'제품·국가·포장별 초안 키는 서로 다름');
  // 원문이 바뀐 줄, 이미 번역된 줄, 직접 확정한 줄
  const edited={...previous,[key]:edit_draft(typed,'precaution',text+' 합니다')};assert.equal(apply_note_to_drafts(edited,key,mine,'m'),edited);
  const done=apply_note_to_drafts(previous,key,mine,'m');assert.equal(apply_note_to_drafts(done,key,mine,'m'),done);
  const final={...previous,[key]:edit_note_final(typed,'Texte final')};assert.equal(apply_note_to_drafts(final,key,mine,'m'),final);
  assert.equal(apply_note_to_drafts(previous,key,undefined,'m'),previous);
 }
 const ws=src_file('components/label_workspace.tsx');
 assert.ok(ws.includes('apply_note_to_drafts(previous,k,entry.text')&&ws.includes('!drafts[key]'),'화면은 같은 키의 초안이 있을 때만 요청·적용');
 assert.ok(ws.slice(ws.indexOf('function refill()'),ws.indexOf('function select_product')).includes('delete next[key]'),'다시 채우기는 초안을 지움(위 검증이 부활을 막음)');
});

// ───── 4. PDF(인쇄 복사본): 미번역 주의 문구는 정상 번역문처럼 출력되지 않음 ─────
test('미번역 판정: 직접 입력 원문·제품 관리 원문(번역 대기)은 미번역, 번역된 줄·직접 확정한 줄·빈 줄은 아님',()=>{
 for(const c of countries)for(const pack of packs){
  const p=product_with('개봉 후 즉시 섭취');
  const prod=row(draft_of(p,c,pack));assert.equal(note_untranslated(prod),true,`${c} ${pack} 제품 관리 원문 번역 대기`);
  const manual=edit_draft(draft_of(p,c,pack),'precaution','가열 시 화상 주의');assert.equal(note_untranslated(row(manual)),true);
  const final=edit_note_final(draft_of(p,c,pack),'Attention aux brûlures');assert.equal(note_untranslated(row(final)),false);
  const cleared=edit_draft(draft_of(p,c,pack),'precaution','');assert.equal(note_untranslated(row(cleared)),false);
 }
 assert.equal(note_untranslated(undefined),false);
});
test('인쇄 복사본: 미번역 주의 문구에는 "[번역 필요 · 미번역 원문]"을 앞에 붙이고 원문은 지우지 않으며, 번역된 문구에는 붙이지 않는다',()=>{
 const make=marked=>{const prepended=[],removed=[];const el={prepend:x=>prepended.push(x.textContent),removeAttribute:n=>removed.push(n)};
  const copy={querySelectorAll:sel=>({forEach:f=>{if(sel==='[data-label-untranslated]'&&marked)f(el);}}),querySelector:()=>null,children:[]};return {copy,prepended,removed};};
 const run=(c)=>{globalThis.document={createElement:()=>({style:{},append(){},remove(){}}),head:{append(){}},body:{append(){}},title:'t'};globalThis.window={print(){},addEventListener(){},removeEventListener(){}};
  const r=print_label({cloneNode:()=>c.copy},{product_name:'x',country:'fr',pack:'unit',area:null,now:new Date('2026-12-07T00:00:00Z')});delete globalThis.document;delete globalThis.window;return r;};
 const a=make(true);assert.equal(run(a).ok,true);assert.deepEqual(a.prepended,['[번역 필요 · 미번역 원문] ']);assert.deepEqual(a.removed,['data-label-untranslated']);
 const b=make(false);run(b);assert.deepEqual(b.prepended,[]);
 const sheet=src_file('components/label_sheet.tsx');assert.ok(sheet.includes("'data-label-untranslated': ''")&&sheet.includes('untranslated={row_untranslated(row, country_code)}'));   // 12/8: 모든 번역 대상 줄이 같은 판정으로 표식을 붙임
 assert.ok(src_file('services/label_export.ts').includes("[data-label-untranslated]")&&src_file('services/label_export.ts').includes('[번역 필요 · 미번역 원문] '));
});

// ───── 5. 제품 관리 주의 문구(product.caution_en) 연동 준비 — 모의 API ─────
test('필드가 없는 제품 관리 응답(현재)과 확인 전 값: 초안에 채우지 않고 AI 요청·승인 해시도 이전과 같다(FR·SG)',()=>{
 for(const c of countries){
  const none=product_with(undefined),unc=product_with('개봉 후 즉시 섭취','needs_check'),miss=product_with('개봉 후 즉시 섭취','missing'),hold=product_with('개봉 후 즉시 섭취','on_hold');
  for(const p of [none,unc,miss,hold])for(const pack of packs){assert.equal(row(draft_of(p,c,pack)).text,'',`${c} ${pack} 채우지 않음`);assert.equal(row(draft_of(p,c,pack)).source_fill,undefined);}
  const base=JSON.stringify(build_ai_request(none,c));
  for(const p of [unc,miss,hold])assert.equal(JSON.stringify(build_ai_request(p,c)),base,'확인 전 값은 요청에 영향 없음');
  assert.equal(build_ai_request(none,c).texts.some(t=>t.id==='precaution'),false);
 }
});
test('확인된 제품 관리 주의 문구: 번역 대기 원문으로 채우고(FR·SG·개별포장·외박스), AI 요청에 포함되며 요청 해시가 달라져 기존 승인으로는 전송되지 않는다',()=>{
 const none=product_with(undefined),p=product_with('개봉 후 즉시 섭취, 가열 시 화상 주의');
 for(const c of countries){
  const req=build_ai_request(p,c);const t=req.texts.find(x=>x.id==='precaution');
  assert.deepEqual(t,{id:'precaution',source:'개봉 후 즉시 섭취, 가열 시 화상 주의',source_lang:'ko'});
  assert.notEqual(ai_request_hash(req),ai_request_hash(build_ai_request(none,c)),'요청이 달라져 해시가 달라짐');
  const approved={code:'p-demo',name_ko:'데모',requests:{[c]:ai_request_hash(build_ai_request(none,c))},max_calls:{[c]:1}};
  assert.equal(check_ai_access({code:'p-demo',name_ko:'데모'},[approved],false,build_ai_request(none,c)).ok,true,'이전 승인은 이전 요청에는 유효');
  assert.equal(check_ai_access({code:'p-demo',name_ko:'데모'},[approved],false,req).ok,false,'확인된 주의 문구가 생기면 다시 승인해야 함');
  for(const pack of packs){const r=row(draft_of(p,c,pack));assert.equal(r.text,'개봉 후 즉시 섭취, 가열 시 화상 주의');assert.equal(r.status,'pending');assert.deepEqual(r.source_fill,{field:'product.caution_en',language:'ko',translate:true});}
 }
});
test('SG에서 영어로 확실히 보이는 제품 관리 주의 문구는 번역·전송 없이 그대로, FR이거나 영어가 불확실하면 번역 대기',()=>{
 const en=product_with('Handle with care. Keep away from children.'),unsure=product_with('Hot');
 const sg=row(draft_of(en,'sg','unit'));assert.equal(sg.status,'candidate');assert.equal(sg.text,'Handle with care. Keep away from children.');assert.equal(sg.source_fill.translate,false);
 assert.equal(build_ai_request(en,'sg').texts.some(t=>t.id==='precaution'),false,'이미 영어면 보내지 않음');
 const fr=row(draft_of(en,'fr','unit'));assert.equal(fr.status,'pending');assert.equal(fr.source_fill.translate,true);
 assert.deepEqual(build_ai_request(en,'fr').texts.find(t=>t.id==='precaution'),{id:'precaution',source:'Handle with care. Keep away from children.',source_lang:'en'});
 assert.equal(row(draft_of(unsure,'sg','unit')).status,'pending','영어 여부가 불확실하면 번역 대기');assert.ok(build_ai_request(unsure,'sg').texts.some(t=>t.id==='precaution'));
});
test('제품 관리 주의 문구 번역: 검증 통과면 번역 적용(원문·역번역 보존), 충돌이면 원문 보존·번역 필요 유지, 영어 그대로 반환(FR)은 확인 필요(FR·SG)',()=>{
 const p=product_with('개봉 후 즉시 섭취, 가열 시 화상 주의');
 const good={fr:'Consommer immédiatement après ouverture. Attention aux brûlures lors du chauffage.',sg:'Consume immediately after opening. Beware of burns when heating.'};
 for(const c of countries)for(const pack of packs){
  const ok=result_of(p,c,raw(good[c],{back_ko:'개봉 후 즉시 섭취, 가열 시 화상 주의'}));
  const applied=row(apply_ai_result(p,draft_of(p,c,pack),ok));
  assert.equal(applied.text,good[c]);assert.equal(applied.ai.source_text,'개봉 후 즉시 섭취, 가열 시 화상 주의');assert.equal(applied.ai.back_ko,'개봉 후 즉시 섭취, 가열 시 화상 주의');assert.equal(applied.status,'candidate');assert.equal(note_untranslated(applied),false);
  const bad=result_of(p,c,raw(c==='fr'?'Consommer immédiatement.':'Consume immediately.'));   // 화상 주의 표현 누락
  const kept=row(apply_ai_result(p,draft_of(p,c,pack),bad));assert.equal(kept.text,'개봉 후 즉시 섭취, 가열 시 화상 주의','충돌이면 원문 보존');assert.equal(kept.status,'pending');assert.equal(note_untranslated(kept),true);
 }
 const english=product_with('Handle with care');
 const same=result_of(english,'fr',raw('Handle with care'));assert.equal(same.texts[0].conflict,true,'FR에서 영어 그대로 반환은 번역 성공이 아님');
 assert.equal(row(apply_ai_result(english,draft_of(english,'fr','unit'),same)).text,'Handle with care');assert.equal(row(apply_ai_result(english,draft_of(english,'fr','unit'),same)).status,'pending');
});
test('우선순위: 라벨 탭에서 직접 입력·수정한 문구가 제품 관리 문구보다 항상 우선하고, 제품 관리 번역 결과·재생성이 직접 입력을 덮지 않는다',()=>{
 const p=product_with('개봉 후 즉시 섭취');
 for(const c of countries)for(const pack of packs){
  const manual=edit_draft(draft_of(p,c,pack),'precaution','가열 시 화상 주의');
  const ok=result_of(p,c,raw(c==='fr'?'Consommer immédiatement après ouverture.':'Consume immediately after opening.'));
  const after=row(apply_ai_result(p,manual,ok));assert.equal(after.text,'가열 시 화상 주의','제품 관리 번역이 직접 입력을 덮지 않음');assert.equal(after.status,'edited');assert.equal(note_needs_translation(after),true,'직접 입력은 별도 번역 경로');
  assert.equal(row(fill_from_product(p,manual)).text,'가열 시 화상 주의','다시 채워도 직접 입력 유지');
 }
});
test('확인 전 제품 관리 주의 문구는 검토 결과 참고로만 안내하고(라벨에 넣지 않음), 필드가 없거나 확인됐으면 안내하지 않는다',()=>{
 const call=(caution_unconfirmed)=>label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],caution_unconfirmed,pack:'unit'});
 const note=call('확인 필요').notes.find(n=>n.id==='caution_unconfirmed');assert.ok(note&&/확인되지 않아 라벨에 넣지 않았어요/.test(note.title)&&note.title.includes('확인 필요'));
 assert.equal(call(null).notes.some(n=>n.id==='caution_unconfirmed'),false);assert.equal(call(undefined).notes.some(n=>n.id==='caution_unconfirmed'),false);
 assert.equal(call('확인 필요').action.length,0,'조치 필요가 아닌 참고');
 const ws=src_file('components/label_workspace.tsx');assert.ok(ws.includes("f.key==='product.caution_en'")&&ws.includes('caution_unconfirmed'));
});
test('보안·범위: 제품 관리 주의 문구는 기존 제품 원자료 요청 경로(승인 해시)로만 전송되고 새 경로·승인 우회가 없으며, 영문 입력을 강제하지 않는다',()=>{
 const route=src_file('../../app/api/labels/translate/route.ts');assert.ok(route.includes('check_ai_access')&&route.includes('build_ai_request'),'기존 경로가 승인 해시 확인');
 const fill=src_file('services/source_fill.ts');assert.ok(fill.includes("'product.caution_en'")&&fill.includes('입력 언어는 강제하지 않는다'));
 assert.ok(!/legal_approval\s*[:=]\s*true|print_ready\s*[:=]\s*true/.test(fill+src_file('services/precaution_note.ts')));
 // 제품 관리(팀원) 코드는 읽기만 했다: 라벨 폴더 밖 파일을 가져오지 않는다
 for(const f of ['services/source_fill.ts','services/precaution_note.ts'])assert.ok(!/from '(\.\.\/){2,}/.test(src_file(f)),f);
});
