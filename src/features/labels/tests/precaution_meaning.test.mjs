// 12/8 발견 사항 05·25·26: 주의 문구 번역 필요 오분류(영어 원문)·부정/금지·조건부 금지·함유 vs 혼입 가능 의미 검증.
// 모의 AI 응답과 순수 함수만 사용한다(실제 OpenAI 호출·외부 전송·공유 DB 접근 없음). 키워드 기반 검사는 의미 보존을 보증하지 않는다(규칙에 걸리지 않은 오역은 사람이 확인).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_note_request,meaning_problems,saved_ai_issues} from '../services/ai_translation.ts';
import {precaution_problems,clearly_english} from '../services/ai_checks.ts';
import {note_needs_translation,note_untranslated,apply_note_translation,edit_note_typed,edit_note_final} from '../services/precaution_note.ts';
import {label_review_result} from '../services/review_display.ts';
import {create_translate_core} from '../server/ai_translate_core.ts';
const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const label=g=>g;
const raw=(text,back_ko='',over={})=>({texts:[{id:'precaution',text,back_ko,uncertain:false,note:'',...over}],components:[]});
const base=(c,pack='unit')=>fill_from_product(product(),generate_draft(product(),c,pack));
const row=d=>d.rows.find(r=>r.key==='precaution');
const text_result=out=>out.result.texts.find(t=>t.id==='precaution');
// 번역 검증 문제 목록(검증 전체: 숫자·부정·온도 + 주의 문구 전용)
const issues=(source,target,lang,back_ko)=>[...meaning_problems(source,target,lang),...precaution_problems(source,target,label,lang,back_ko)];

// ───── 25: 부정·금지 ─────
const NEG=[
 ['가열하지 마세요','Heat.','en',true],['가열하지 마세요','Chauffer.','fr',true],['가열 금물','Heat.','en',true],['가열 금지','Heat.','en',true],
 ['가열하지 마세요','Do not heat.','en',false],['가열하지 마세요','Ne pas chauffer.','fr',false],['가열 금물','Do not heat.','en',false],['가열 금지','Ne pas chauffer.','fr',false],
 ['가열하지 마십시오','Heat.','en',true],['섭취하지 마세요','Consume.','en',true],['재냉동하지 마세요','Refreeze.','en',true],['재냉동하지 마세요','Do not refreeze.','en',false],['재냉동하지 마세요','Ne pas recongeler.','fr',false],
 ['사용하면 안 됩니다','Use.','en',true],['사용하면 안 됩니다','Must not be used.','en',false],['가열하지 않는다','Heat.','en',true],['가열하지 않는다','Never heat.','en',false],
 ['냉장 보관하세요','Keep refrigerated.','en',false],['냉장 보관하세요','Conserver au réfrigérateur.','fr',false],['개봉 후 즉시 섭취','Consume immediately after opening.','en',false],
 // 복수 문장: 금지 대상이 바뀌거나 사라짐
 ['가열하지 마세요. 냉장 보관하세요.','Heat. Do not refrigerate.','en',true],['가열하지 마세요. 냉장 보관하세요.','Do not heat. Keep refrigerated.','en',false],
 // 조건부 금지: 조건이 삭제됨
 ['포장이 손상된 경우 섭취하지 마세요.','Do not consume.','en',true],['포장이 손상된 경우 섭취하지 마세요.','Do not consume if the package is damaged.','en',false],
 ['포장이 손상된 경우 섭취하지 마세요.','Ne pas consommer.','fr',true],['포장이 손상된 경우 섭취하지 마세요.',"Ne pas consommer si l'emballage est endommagé.",'fr',false],
 // 영어 원문의 금지 표현이 프랑스어 번역에서 사라짐
 ['Do not freeze.','Congeler.','fr',true],['Do not freeze.','Ne pas congeler.','fr',false],['No refreezing.','Recongeler.','fr',true],['No refreezing.','Ne pas recongeler.','fr',false],
 ['Never microwave.','Chauffer au micro-ondes.','fr',true],['Never microwave.','Ne jamais chauffer au micro-ondes.','fr',false],
 ['Do not consume if the package is damaged.','Ne pas consommer.','fr',true],['Do not consume if the package is damaged.',"Ne pas consommer si l'emballage est endommagé.",'fr',false],
 ['Do not consume if the package is damaged.','Consume if the package is damaged.','en',true],
 // 기존 동작 유지
 ['사용 후 재냉동 금지','Refreeze after use.','en',true],['사용 후 재냉동 금지','Do not refreeze after use.','en',false],
];
test('25 부정·금지: 한국어·영어 금지 표현이 번역에서 사라지면 차단하고, 올바른 번역·긍정 문구는 통과(복수 문장·조건부 금지 포함)',()=>{
 const wrong=[];for(const [s,t,lang,blocked] of NEG){const p=issues(s,t,lang);if((p.length>0)!==blocked)wrong.push(`${s} → ${t} (${lang}) ${blocked?'차단되어야 함':'통과해야 함'}: ${p.join(' | ')}`);}
 assert.deepEqual(wrong,[]);
});

// ───── 26: 함유 vs 혼입 가능(성분별) ─────
const CLAIM=[
 // 유정현 재현 사례 A·B
 ['May contain milk.','Contient du lait.','fr',true],['May contain milk.','Peut contenir du lait.','fr',false],
 ['May contain milk.','Contains milk.','en',true],['May contain milk.','May contain milk.','en',false],
 ['우유 혼입 가능','Contains milk.','en',true],['우유 혼입 가능','Contient du lait.','fr',true],['우유 혼입 가능','May contain milk.','en',false],['우유 혼입 가능','Peut contenir du lait.','fr',false],
 ['우유 함유','May contain milk.','en',true],['우유 함유','Peut contenir du lait.','fr',true],['우유 함유','Contains milk.','en',false],['우유 함유','Contient du lait.','fr',false],
 ['Contains milk.','Peut contenir du lait.','fr',true],['Contains milk.','Contient du lait.','fr',false],['우유가 들어 있을 수 있음','Contient du lait.','fr',true],['우유가 들어 있을 수 있음','Peut contenir du lait.','fr',false],
 // traces는 그 단어만으로 혼입 가능이 아님
 ['May contain traces of milk.','Peut contenir des traces de lait.','fr',false],['May contain traces of milk.','Contient des traces de lait.','fr',true],
 ['Contains traces of milk.','Contient des traces de lait.','fr',false],['Contains traces of milk.','Peut contenir des traces de lait.','fr',true],['Contains traces of milk.','May contain traces of milk.','en',true],
 ['Possible traces of milk.','Présence éventuelle de traces de lait.','fr',false],['Possible traces of milk.','Contient des traces de lait.','fr',true],
 // 시설 기반 표현은 단순 혼입 가능과 무조건 같지 않다
 ['Manufactured in a facility that also processes milk.',"Fabriqué dans un établissement qui utilise également du lait.",'fr',false],
 ['우유를 사용하는 시설에서 제조','Manufactured in a facility that also processes milk.','en',false],['우유를 사용하는 시설에서 제조','May contain milk.','en',true],['우유를 사용하는 시설에서 제조','Contains milk.','en',true],
 // 복수 알레르기: 성분별 의미가 서로 바뀜
 ['Contains milk. May contain peanuts.','Contient du lait. Peut contenir des arachides.','fr',false],['Contains milk. May contain peanuts.','Peut contenir du lait. Contient des arachides.','fr',true],
 ['Contains milk and may contain peanuts.','Contient du lait et peut contenir des arachides.','fr',false],['Contains milk and may contain peanuts.','Peut contenir du lait et contient des arachides.','fr',true],
 ['우유 함유, 땅콩 혼입 가능','Contains milk. May contain peanuts.','en',false],['우유 함유, 땅콩 혼입 가능','May contain milk. Contains peanuts.','en',true],
 // 비함유 표현은 함유로 분류하지 않는다
 ['Contains no milk.','Ne contient pas de lait.','fr',false],['Contains no milk.','Contient du lait.','fr',true],['Does not contain milk.','Sans lait.','fr',false],['Contains milk.','Ne contient pas de lait.','fr',true],
 ['우유 불포함','Contains no milk.','en',false],['우유 불포함','Contains milk.','en',true],
 // 알레르기 이름이 나와도 함유 표시가 아닌 문장은 영향 없음
 ['우유 알레르기가 있으면 섭취하지 마세요.','Do not consume if you are allergic to milk.','en',false],
];
test('26 함유 vs 혼입 가능: 성분별로 의미 변경(함유↔혼입 가능↔비함유↔시설)을 차단하고, 같은 의미의 정상 번역은 통과',()=>{
 const wrong=[];for(const [s,t,lang,blocked] of CLAIM){const p=issues(s,t,lang);if((p.length>0)!==blocked)wrong.push(`${s} → ${t} (${lang}) ${blocked?'차단되어야 함':'통과해야 함'}: ${p.join(' | ')}`);}
 assert.deepEqual(wrong,[]);
});
test('26 역번역은 보조 확인일 뿐: 역번역이 정상처럼 보이거나 uncertain=false여도 원문·번역문이 어긋나면 차단, 정상 번역의 역번역은 비교 대상이 아님',()=>{
 assert.ok(issues('May contain milk.','Contient du lait.','fr','우유가 들어 있을 수 있습니다').length>0,'역번역이 정상처럼 보여도 차단');
 assert.ok(issues('May contain milk.','Contient du lait.','fr','우유 함유').length>0);
 assert.deepEqual(issues('May contain milk.','Peut contenir du lait.','fr','우유가 들어 있을 수 있습니다'),[],'정상 번역·정상 역번역');
 assert.deepEqual(issues('May contain milk.','Peut contenir du lait.','fr',''),[],'역번역이 비어 있어도 직접 비교로 판단');
 assert.ok(issues('May contain milk.','Peut contenir du lait.','fr','우유 함유').some(m=>m.includes('역번역')),'역번역이 원문과 어긋나면 보조 확인으로 알림');
});
test('실제 코드 경로(모의 AI 응답 → 검증 → 라벨 초안 적용): 유정현 사례 A는 반영되지 않고 B는 반영된다(FR·SG, 개별포장·외박스)',async()=>{
 for(const pack of ['unit','outer']){
  const draft=edit_draft(base('fr',pack),'precaution','May contain milk.');
  const run=async(text,back_ko)=>{const core=create_translate_core({model:'mock-model',call_model:async()=>raw(text,back_ko)});return text_result(await core.translate(build_note_request('fr','May contain milk.'),'t'));};
  const a=await run('Contient du lait.','우유 함유');assert.equal(a.uncertain,true);assert.equal(a.conflict,true);
  assert.equal(apply_note_translation(draft,a,'m'),draft,'잘못된 번역은 확정 반영하지 않고 원문 보존');assert.equal(row(draft).text,'May contain milk.');assert.equal(note_needs_translation(row(draft)),true,'번역 필요 유지');
  const b=await run('Peut contenir du lait.','우유가 들어 있을 수 있습니다');assert.equal(b.conflict,false,b.note);
  const done=apply_note_translation(draft,b,'m');assert.equal(row(done).text,'Peut contenir du lait.');assert.equal(row(done).ai.source_text,'May contain milk.');assert.deepEqual(saved_ai_issues(done),[]);
 }
 // 한국어 금지 문구 → 금지가 사라진 번역(FR·SG)
 for(const [c,bad,good] of [['fr','Chauffer.','Ne pas chauffer.'],['sg','Heat.','Do not heat.']]){
  const d=edit_draft(base(c),'precaution','가열하지 마세요');
  const run=async text=>text_result(await create_translate_core({model:'m',call_model:async()=>raw(text,'가열하지 마세요')}).translate(build_note_request(c,'가열하지 마세요'),'t'));
  const w=await run(bad);assert.equal(w.conflict,true);assert.equal(apply_note_translation(d,w,'m'),d);
  const o=await run(good);assert.equal(o.conflict,false,o.note);assert.equal(row(apply_note_translation(d,o,'m')).text,good);
 }
});

// ───── 05: 이미 영어인 주의 문구 ─────
test('05 clearly_english: 명확한 영어만 true, 한국어·혼합·프랑스어·다른 로마자 언어·짧은 문구·숫자는 보수적으로 false',()=>{
 for(const t of ['Do not consume if the package is damaged.','Do not use if the seal is broken.','This product is not suitable for children under 3 years.','Keep in a cool and dry place and do not freeze.'])assert.equal(clearly_english(t),true,t);
 for(const t of ['','12345','!!!','Handle with care','Keep refrigerated','Do not',
  '개봉 후 즉시 섭취','Do not heat 가열하지 마세요','Do not consume if the package is damaged. 개봉 후 섭취',
  "Ne pas consommer si l'emballage est endommagé.",'Ne pas utiliser si le sceau est brisé et ne pas congeler',
  'No consumir si el envase está dañado y con el sello roto','Nicht verwenden wenn die Verpackung beschädigt ist und nicht einfrieren','Non consumare se la confezione è danneggiata per il bambino',
  'Do not consume if the package is damaged café','Do not consume si the package is damaged'])assert.equal(clearly_english(t),false,t);
});
test('05 SG 영어 주의 문구: 원문 그대로 사용하고 번역 필요·미번역 표시·불필요한 AI 요청·검토 항목을 만들지 않는다. 다른 번역 필요 항목은 유지',()=>{
 const text='Do not consume if the package is damaged.';
 const none=edit_note_typed(base('sg'),'');   // 입력 없음 기준선
 const en=edit_note_typed(base('sg'),text),ko=edit_note_typed(base('sg'),'개봉 후 즉시 섭취');
 assert.equal(row(en).text,text,'원문 그대로');assert.equal(row(en).status,'edited','사용자 입력 표시 유지');assert.equal(row(en).source_fill?.translate,false);
 assert.equal(note_needs_translation(row(en)),false,'번역 불필요(AI 요청 조건 불충족)');assert.equal(note_untranslated(row(en)),false,'미번역 표시 없음');
 const res=d=>label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:d.rows,held_reasons:[],all_rows:d.rows,pack:'unit'});
 const lines=d=>res(d).action.find(a=>a.id==='translate')?.lines??[];
 assert.ok(!lines(en).some(l=>l.includes('주의 문구')),'번역 필요 목록에 주의 문구 없음');
 assert.equal(lines(en).length,lines(none).length,'다른 항목의 번역 필요 상태는 그대로');
 assert.ok(lines(ko).some(l=>l.includes('주의 문구')),'한국어 문구는 번역 필요 유지');assert.equal(note_needs_translation(row(ko)),true);assert.equal(note_untranslated(row(ko)),true);
 assert.deepEqual(saved_ai_issues(en),[],'저장본 재검증에 새 문제 없음');
 // 영어 판정은 문구의 안전성·법령 적합성을 확인한 것이 아니다 → 직접 입력(edited) 줄로 남고 안내 문구를 가진다
 assert.match(row(en).reason,/확인/);
});
test('05 보수적 처리: SG라도 한글 포함·한영 혼합·다른 언어·짧은 문구는 번역 필요 유지. FR 라벨의 영어 문구는 번역 필요 유지',()=>{
 for(const t of ['가열하지 마세요','Do not heat 가열하지 마세요',"Ne pas consommer si l'emballage est endommagé.",'No consumir si el envase está dañado','Handle with care','12345'])
  assert.equal(note_needs_translation(row(edit_note_typed(base('sg'),t))),true,`sg: ${t}`);
 for(const pack of ['unit','outer']){
  const fr=edit_note_typed(base('fr',pack),'Do not consume if the package is damaged.');
  assert.equal(note_needs_translation(row(fr)),true,`fr ${pack}: 프랑스어 번역이 필요한 영어 문구`);assert.equal(note_untranslated(row(fr)),true);
  assert.equal(build_note_request('fr','Do not consume if the package is damaged.').target_lang,'fr','FR 번역 요청 경로 유지');
  const sg=edit_note_typed(base('sg',pack),'Do not consume if the package is damaged.');assert.equal(note_needs_translation(row(sg)),false,`sg ${pack}`);
 }
 // 영어로 쓰다 한국어로 바꾸면 다시 번역 필요, 미리보기 팝업에서 확정한 줄은 기존 그대로
 const back=edit_note_typed(edit_note_typed(base('sg'),'Do not consume if the package is damaged.'),'소비 전 확인');assert.equal(note_needs_translation(row(back)),true);
 assert.equal(note_needs_translation(row(edit_note_final(base('sg'),'Keep dry'))),false);
});
test('05 화면 연결: 직접 입력(edit_row)이 edit_note_typed를 거치고, 번역 요청은 번역 필요 줄에서만 보낸다',()=>{
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("edit_note_typed(previous[key]??base,value)"),'입력창 경로');
 assert.ok(ws.includes('!note_needs_translation(precaution_row))return;'),'번역 필요가 아니면 AI 요청 없음');
});
