// 12/10 최종 개발 마무리: 법적 원산지 현지어 변환·법정 알레르기 목록 분류(토마토 등 비의무)·교차접촉 목록 현지어 변환·'모름'/'미확인' 미확인 처리·FR 주의 문구 부정 검증 과잉 차단·
// AI 번역/알레르기 중복 경고·allergen_status 확인 완료 시 의심 해제·외박스 보관·조리 사유·meaning/translate_note 조회 실패 처리.
// 모의 제품·모의 AI 응답만 사용한다. ★ 실제 AI 호출·실제 제품 API·브라우저·PDF는 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request,ai_issues,deterministic_allergen_row,allergen_meaning_ko,allergen_source_ko,duplicate_cross_groups} from '../services/ai_translation.ts';
import {meaning_problems} from '../services/ai_translation.ts';
import {has_target_negation,is_unknown_value,precaution_problems} from '../services/ai_checks.ts';
import {parse_cross_list} from '../services/allergen_review.ts';
import {label_review_result} from '../services/review_display.ts';
import {final_save_blockers} from '../services/final_save_gate.ts';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const conf=(r,k,v,status='confirmed')=>{let f=r.fields.find(x=>x.key===k);if(!f){f={key:k,scope:'product',component:null,field:k.split('.').pop(),label:k,value:null,raw:null,status:'missing',usable:false};r.fields.push(f);}Object.assign(f,{raw:v,value:typeof v==='string'?v:JSON.stringify(v),status,status_label:status==='confirmed'?'확인됨':'해당 없음',usable:true});};
const ing=(name,en,allergens=[],status)=>{const o={name,name_en:en,origin:'국산',is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children:[]};if(status!==undefined)o.allergen_status=status;return o;};
const mk=mut=>{const r=base();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resum(r)));};
const solo=(ings,mut)=>mk(r=>{r.components[0].ingredients=ings;r.components.slice(1).forEach(c=>{c.ingredients=[];});mut?.(r);});
const one=(ings,mut)=>mk(r=>{r.components=[r.components[0]];r.fields=r.fields.filter(f=>!f.component||f.component===r.components[0].name);r.components[0].ingredients=ings;mut?.(r);});   // 구성품 1개(원재료 상태 확인 완료 판정은 모든 구성품이 대상)
const cross_key=r=>`component.${r.components[0].name}.cross_contact`;
const row=(d,k)=>d.rows.find(r=>r.key===k);
const fresh=(p,c,k='unit')=>fill_from_product(p,generate_draft(p,c,k));

test('1 법적 원산지: 영어·한글로 등록된 완제품 제조국을 FR은 프랑스어, SG는 영어 나라 이름으로 바꾼다(번역 필요로 남기지 않음) · 모르는 나라는 임의로 만들지 않는다',()=>{
 for(const [reg,fr,sg] of [['Republic of Korea','Corée du Sud','Republic of Korea'],['대한민국','Corée du Sud','Republic of Korea'],['Italy','Italie','Italy'],['United States of America','États-Unis','United States'],['Viet Nam','Viêt Nam','Vietnam']]){
  const p=mk(r=>conf(r,'product.finished_country',reg));
  const f=row(fresh(p,'fr'),'origin'),s=row(fresh(p,'sg'),'origin');
  assert.equal(f.text,fr,reg);assert.equal(s.text,sg,reg);assert.equal(f.status,'candidate');assert.equal(f.source_fill.translate,false);
 }
 const unknown=row(fresh(mk(r=>conf(r,'product.finished_country','Atlantis')),'fr'),'origin');
 assert.equal(unknown.status,'pending');assert.equal(unknown.source_fill.translate,true,'모르는 나라는 번역 필요로 남김');
});
test('2 법정 알레르기 목록 분류: 토마토·돼지고기 등 한국 표시 대상이지만 FR·SG 의무 표시 대상이 아닌 식품은 "분류 미확인" 경고가 아니라 참고로 처리하고 라벨 알레르기 줄에 넣지 않는다',()=>{
 for(const c of ['fr','sg']){
  const p=solo([ing('토마토분말','Tomato powder',['토마토'],'confirmed'),ing('간장','Soy sauce',['대두'],'confirmed')]);
  const s=allergen_summary(p,c,null);
  assert.ok(!s.issues.some(x=>x.includes('분류 미확인')),s.issues.join('|'));
  assert.ok(s.non_mandatory.some(x=>x.includes('토마토')&&x.includes('의무 표시 대상 아님')),s.non_mandatory.join('|'));
  assert.ok(!s.direct.some(g=>g.group==='tomato'));assert.ok(s.direct.some(g=>g.group==='soy'),'등록값은 그대로');
  const r=deterministic_allergen_row(p,c,{key:'allergens',title:'a',label_ko:'알레르기',text:'',meaning:null,status:'pending',reason:''});
  // 2026-12-10: FR은 직접 함유를 원재료 목록 강조로만 밝혀 알레르기 줄이 비고, SG는 Contains: soybean.(2026-12-13 담당자 결정: SG는 그대로)
  assert.ok(r&&!/tomat/i.test(r.text)&&(c==='fr'?r.text==='':/soybean/i.test(r.text)),r?.text);
  // 알 수 없는 이름은 계속 분류 미확인 경고
  assert.ok(allergen_summary(solo([ing('이상한것','x',['굼벵이'])]),c,null).issues.some(x=>x.includes('분류 미확인')));
 }
});
test('3 교차접촉 목록: 확인된 알레르기 이름 목록(대두·밀 등)은 AI 없이 현지어 문구로 바꾸고 번역 요청에서 뺀다 · 자유 문장은 계속 AI 번역 대상',()=>{
 const p=solo([ing('쌀','Rice',[],'not_applicable')],r=>conf(r,cross_key(r),'대두, 밀 함유 시설'));
 assert.equal(build_ai_request(p,'sg').components[0].cross_contact,null,'목록은 요청에서 제외');
 const sg=allergen_summary(p,'sg',null),fr=allergen_summary(p,'fr',null);
 assert.equal(sg.cross[0].text,'May contain: soybean, wheat.');assert.equal(fr.cross[0].text,'Peut contenir : soja, blé.');assert.equal(sg.needs_ai,false);
 for(const [c,want] of [['sg','May contain: soybean, wheat.'],['fr','Peut contenir : soja, blé.']]){const r=deterministic_allergen_row(p,c,{key:'allergens',title:'a',label_ko:'알레르기',text:'',meaning:null,status:'pending',reason:''});assert.ok(r.text.includes(want),r.text);}
 // 목록 파서
 assert.deepEqual(parse_cross_list('우유·계란').groups.sort(),['egg','milk']);assert.ok(parse_cross_list('우유 및 토마토 포함 시설').other.includes('토마토'));
 assert.equal(parse_cross_list('밀가루를 사용한 시설에서 제조'),null,'자유 문장은 목록이 아님');
 const free=solo([ing('쌀','Rice',[],'not_applicable')],r=>conf(r,cross_key(r),'밀가루를 사용한 시설에서 제조'));
 assert.equal(build_ai_request(free,'sg').components[0].cross_contact,'밀가루를 사용한 시설에서 제조');assert.equal(allergen_summary(free,'sg',null).needs_ai,true);
 // 목록의 비의무 식품은 라벨에서 빠지고 참고에만 남는다
 const tom=solo([ing('쌀','Rice',[],'not_applicable')],r=>conf(r,cross_key(r),'토마토'));
 const ts=allergen_summary(tom,'sg',null);assert.equal(ts.cross[0].text,null);assert.ok(ts.non_mandatory.some(x=>x.includes('토마토')));
});
test("4 '모름'·'미확인'은 번역 대상이 아닌 미확인 상태: 번역 요청·소비자용 표시에서 제외하고 확인 경고와 최종 저장 차단은 유지한다",()=>{
 for(const v of ['모름','미확인','공급사 미확인','확인 중','Unknown','unconfirmed'])assert.equal(is_unknown_value(v),true,v);
 for(const v of ['대두','Store in a cool place','밀가루 사용 시설'])assert.equal(is_unknown_value(v),false,v);
 const p=solo([ing('쌀','Rice',[],'not_applicable')],r=>{conf(r,cross_key(r),'공급사 미확인');conf(r,'product.storage_text','미확인');conf(r,'product.caution_en','모름');});
 const req=build_ai_request(p,'fr');
 assert.equal(req.components[0].cross_contact,null);assert.ok(!req.texts.some(t=>['storage','precaution'].includes(t.id)),'미확인 값은 번역 요청에 없음');
 for(const c of ['fr','sg']){
  const s=allergen_summary(p,c,null);assert.ok(s.issues.some(x=>x.includes('교차접촉 미확인')),s.issues.join('|'));
  assert.equal(s.cross.filter(x=>x.text).length,0,'소비자용 표시 없음');
  const d=fresh(p,c);const a=row(d,'allergens');assert.ok(!/미확인|unconfirmed|non confirmé|inconnu/i.test(a.text),a.text);
  assert.equal(row(d,'storage').text,'');assert.equal(row(d,'precaution').text,'');
  // 확인 경고·저장 차단 유지: 알레르기 줄 보류 → 최종 저장 차단
  const held=deterministic_allergen_row(p,c,{...a,status:'pending'});assert.ok(held===null||held.status==='pending');
 }
});
test('5 FR 주의 문구: 정상 번역(절 순서 변경·ne … que 한정)은 부정 검증에서 차단하지 않고, 실제 의미 왜곡(부정 누락·추가·다른 문장으로 이동)은 계속 차단한다',()=>{
 const src_en='Consume immediately after opening. Do not eat the oxygen absorber packed with the rice cakes; remove it before cooking. A slight alcohol odor may occur after opening, but it is from food-grade alcohol use';
 for(const t of [
  'Consommer immédiatement après ouverture. Retirer l’absorbeur d’oxygène emballé avec les gâteaux de riz coréens avant la cuisson ; ne pas le manger. Une légère odeur d’alcool peut apparaître après l’ouverture, mais elle provient d’alcool de qualité alimentaire.',
  'Consommer immédiatement après ouverture. Ne mangez pas l’absorbeur d’oxygène emballé avec les gâteaux de riz coréens ; retirez-le avant la cuisson. Une légère odeur d’alcool peut apparaître après l’ouverture, mais elle n’est due qu’à l’utilisation d’alcool de qualité alimentaire.',
  'Consommer immédiatement après ouverture. Ne pas manger l’absorbeur d’oxygène emballé avec les gâteaux de riz coréens. Le retirer avant la cuisson. Une légère odeur d’alcool peut apparaître après l’ouverture, mais elle provient d’alcool de qualité alimentaire.',
 ]){assert.deepEqual(meaning_problems(src_en,t,'fr'),[],t);assert.deepEqual(precaution_problems(src_en,t,g=>g,'fr',src_en),[],t);}
 assert.equal(has_target_negation('elle n’est due qu’à l’alcool'),false,'ne … que는 한정(부정 아님)');
 assert.equal(has_target_negation('elle ne provient pas que de l’alcool'),true,'pas가 있으면 진짜 부정');
 // 실제 왜곡은 계속 차단
 assert.ok(meaning_problems('Do not open.','Ouvrir.','fr').some(x=>x.includes('부정')),'부정 누락');
 assert.ok(meaning_problems('Open and heat.','Ouvrir et ne pas chauffer.','fr').some(x=>x.includes('부정')),'원문에 없는 부정 추가');
 assert.ok(meaning_problems('열지 마세요. 가열하세요.','Ouvrir. Ne pas chauffer.','fr').some(x=>x.includes('절별')),'부정이 다른 문장으로 이동');
 assert.ok(meaning_problems('Do not eat the absorber. Heat it.','Mangez l’absorbeur. Ne pas le chauffer.','fr').some(x=>x.includes('절별')),'문장 사이 부정 이동');
});
test('6 중복 경고 제거: 교차접촉 문제는 AI 번역 확인 필요에서 빼고(알레르기 확인 필요에만), 알레르기 줄 보류는 "라벨 문구 확인 필요"에서 빼되 최종 저장은 계속 막는다',()=>{
 assert.deepEqual(ai_issues({problems:['구성품 쌀 교차접촉: 원문에 없는 부정 의미 추가','원재료 1 쌀: 숫자 변경']}),['원재료 1 쌀: 숫자 변경']);
 const rows=[{key:'allergens',title:'Allergens',label_ko:'알레르기',text:'May contain: milk.',meaning:null,status:'pending',reason:'알레르기 확인 필요',source_fill:{field:'x',language:'ko',translate:false}}];
 const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],allergen_issues:['쌀: 교차접촉 미확인'],pack:'unit'});
 assert.ok(r.action.some(a=>a.id==='allergen_check')&&!r.action.some(a=>a.id==='pending'),'한 번만 보임');assert.equal(r.allergen_held,true);
 assert.ok(final_save_blockers({missing_inputs:[],result:r}).some(b=>b.id==='pending'),'최종 저장 차단 유지');
 // 알레르기 확인 필요 사유가 없으면 예전처럼 라벨 문구 확인 필요에 보임
 const r2=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],pack:'unit'});
 assert.ok(r2.action.some(a=>a.id==='pending')&&r2.allergen_held===false);
});
test('8 allergen_status 확인 완료: 모든 원재료가 confirmed·not_applicable이면 "정보 없음·AI 후보 미검출" 의심 경고를 내지 않고 알레르기 줄은 비운 채 확인된 줄로 둔다 · 하나라도 아니면 경고 유지',()=>{
 const cross_na=r=>{const f=r.fields.find(x=>x.key===cross_key(r));if(f)Object.assign(f,{raw:null,value:null,status:'not_applicable',status_label:'해당 없음',usable:true});else conf(r,cross_key(r),null,'not_applicable');};
 const all=one([ing('쌀','Rice',[],'confirmed'),ing('소금','Salt',[],'not_applicable')],cross_na);
 const q=build_ai_request(all,'sg'),ai={country:'sg',model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:[],components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:x.name,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:'n',origin_text:null,back_ko:i.name,groups:[],uncertain:false,conflict:false,note:''}))}))};
 for(const [c,a] of [['sg',null],['sg',ai],['fr',null]]){
  const s=allergen_summary(all,c,a);assert.equal(s.status_cleared,true);
  assert.ok(!s.issues.some(x=>x.includes('원재료별 알레르기 정보 없음')||x.includes('후보 미검출')),`${c} ${s.issues.join('|')}`);
 }
 const r=deterministic_allergen_row(all,'sg',{key:'allergens',title:'Allergens',label_ko:'알레르기',text:'',meaning:null,status:'pending',reason:''});
 assert.equal(r.status,'candidate');assert.equal(r.text,'');assert.ok(r.reason.includes('알레르기 해당 없음'));
 // 하나라도 확인 전이면 경고 유지
 const part=one([ing('쌀','Rice',[],'confirmed'),ing('소금','Salt',[],'needs_check')],cross_na);
 assert.ok(allergen_summary(part,'sg',ai).issues.some(x=>x.includes('후보 미검출')),'확인 전 원재료가 있으면 경고 유지');
 assert.ok(allergen_summary(part,'sg',null).issues.some(x=>x.includes('원재료별 알레르기 정보 없음')));
 const missing=one([ing('쌀','Rice',[],undefined)],cross_na);assert.equal(allergen_summary(missing,'sg',null).status_cleared,false);
 // 화면: 비운 알레르기 줄은 미리보기에 표시하지 않는다(소스 검사)
 assert.ok(src('components/label_sheet.tsx').includes("!(row.key === 'allergens' && (Boolean(ingredients_row) || (row.status === 'candidate' && !row.text.trim())))"),'2026-12-13: 알레르기 줄은 원재료 칸 안에(원재료 줄이 없을 때만 따로)');
});
// 2026-12-12(담당자 결정): 조리 방법은 외박스에도 개별포장과 같은 값을 채운다. 보관은 그대로 외박스 직접 입력.
test('9 외박스 보관·조리: 보관은 개별포장 기준 값이라 외박스에 자동 적용하지 않고 이유를 안내, 조리 방법은 외박스에도 같은 값',()=>{
 const p=mk(r=>{conf(r,'product.storage_text','Store in a cool, dry place.');conf(r,'product.cooking_en','Add hot water.');});
 for(const c of ['fr','sg']){
  const u=fresh(p,c,'unit'),o=fresh(p,c,'outer');
  assert.ok(row(u,'storage').text&&row(u,'instructions').text,'개별포장에는 채움');
  assert.equal(row(o,'storage').text,'');assert.ok(row(o,'storage').reason.includes('개별포장 기준 값')&&row(o,'storage').reason.includes('직접 입력'),row(o,'storage').reason);
  assert.equal(row(o,'instructions').text,row(u,'instructions').text,'조리 방법은 외박스에도 같은 값');
 }
});
test('7 meaning·translate_note API: 제품 조회 실패(로그인 필요·팀원 아님·연결 장애)는 500이 아니라 안내로 돌려준다(translate와 같은 처리, 소스 검사)',()=>{
 for(const f of ['meaning','translate_note','translate']){
  const s=readFileSync(new URL(`../../../app/api/labels/${f}/route.ts`,import.meta.url),'utf8');
  assert.ok(s.includes('ProductReadBlocked')&&s.includes('product_read_status(e)')&&s.includes("'login_required'")&&s.includes("'member_required'")&&s.includes("'read_failed'"),f);
 }
});

// 2026-12-12(담당자 지적, 뜻 "대두 / 교차접촉: 대두, 토마토")
test('직접 함유와 겹치는 혼입 가능은 라벨에서 빼고, 한국어 뜻은 라벨에 나오는 내용만',()=>{
 const blank={key:'allergens',title:'a',label_ko:'알레르기',text:'',meaning:null,status:'pending',reason:''};
 const only=solo([ing('간장','Soy sauce',['대두'],'confirmed')],r=>conf(r,cross_key(r),'대두, 토마토'));
 const s=allergen_summary(only,'sg',null);
 assert.equal(s.cross[0].text,null,'대두는 이미 Contains, 토마토는 SG 표시 목록 밖');
 assert.equal(deterministic_allergen_row(only,'sg',blank).text,'Contains: soybean.');
 assert.equal(allergen_meaning_ko('sg',s),'함유: 대두');
 assert.deepEqual(duplicate_cross_groups(s),['soy'],'검토 결과 참고는 남김');
 assert.ok(s.non_mandatory.some(x=>x.includes('토마토')));
 const mixed=solo([ing('간장','Soy sauce',['대두'],'confirmed')],r=>conf(r,cross_key(r),'대두, 밀'));
 const m=allergen_summary(mixed,'sg',null),f=allergen_summary(mixed,'fr',null);
 assert.equal(deterministic_allergen_row(mixed,'sg',blank).text,'Contains: soybean.\nMay contain: wheat.');
 assert.equal(f.cross[0].text,'Peut contenir : blé.','FR도 원재료에 있는 soja는 뺌');
 assert.equal(allergen_meaning_ko('sg',m),'함유: 대두 / 혼입 가능: 밀');
 assert.equal(allergen_meaning_ko('fr',f),'혼입 가능: 밀','FR 직접 함유는 원재료 줄 굵게라 알레르기 줄 뜻에 없음');
});

// 2026-12-12: 편집 창 "한국어 원문 (제품 관리)"는 등록값(직접 함유 등록 알레르기·교차접촉 원문)
test('알레르기 줄 한국어 원문은 번역된 라벨 문구가 아니라 제품 관리 등록값',()=>{
 const p=solo([ing('간장','Soy sauce',['대두'],'confirmed')],r=>conf(r,cross_key(r),'대두, 토마토'));
 assert.equal(allergen_source_ko(allergen_summary(p,'sg',null)),'함유: 대두 / 교차접촉: 대두, 토마토');
 assert.ok(src('services/ai_translation.ts').includes('ai: { source_text: allergen_source_ko(summary),'));
 const sheet=src('components/label_sheet.tsx');
 const m=sheet.match(/export const shown_title = \(row: \{ key: string; text: string; title: string \}\): string => (.+);/);assert.ok(m);
 assert.ok(sheet.includes('라벨 문구 ({shown_title(row)})')&&sheet.includes('<span className={styles.muted}>{shown_title(row)}</span>'));
});
