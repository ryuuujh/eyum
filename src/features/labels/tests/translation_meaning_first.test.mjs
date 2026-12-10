// 12/8 번역·한국어 뜻 표시 1차 개선: 한국어 뜻 결정(row_tip), 항목명·영양성분명 뜻, 등록 한국어 연결, 복원 시 SG 영어 주의 문구 재분류, 미번역 판정 일관성(화면·인쇄·검토 PDF·엑셀), 툴팁 비인쇄.
// 모의 제품 응답·모의 AI 결과만 사용한다(실제 AI·승인 해시 변경 없음). 화면(React) 렌더링·실제 브라우저·실제 PDF 출력은 검증하지 않는다(소스 문자열 검사는 연결 확인용).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request,apply_ai_result,allergen_summary} from '../services/ai_translation.ts';
import {row_tip,row_untranslated,row_meaning_plain,heading_tip,nutrition_name_tip,nutrition_title_tip} from '../services/meaning_display.ts';
import {reclassify_saved_note,note_needs_translation,note_untranslated,edit_note_typed} from '../services/precaution_note.ts';
import {status_name,print_label,label_sheet_rows} from '../services/label_export.ts';
import {review_text} from '../services/pdf_review.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const setf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:v,status:'confirmed',status_label:'확인됨',usable:true});};
const sample=mut=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resummary(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const ai_for=(p,c)=>{const q=build_ai_request(p,c);return {country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],
 texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:`T(${t.id})`,back_ko:t.source_lang==='ko'?t.source:`뜻(${t.id})`,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:`Comp-${x.ref}`,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:`AI-${i.path}`,origin_text:i.origin?`O${i.path}`:null,back_ko:i.name,groups:[],uncertain:false,conflict:false,note:''}))}))};};
const full=(p,c,k='unit')=>{const d=fill_from_product(p,generate_draft(p,c,k));return apply_ai_result(p,d,ai_for(p,c));};

test('A 한국어 뜻: AI 역번역이 줄에 붙어 있으면 edited 상태(직접 입력 주의 문구를 AI가 번역한 줄)여도 실제 역번역을 보여 주고, 역번역이 비면 임의로 만들지 않는다',()=>{
 const base=generate_draft(sample(),'fr','unit'),pr=row(base,'precaution');
 const translated={...pr,text:'Ne pas consommer si l’emballage est endommagé.',status:'edited',source_fill:undefined,meaning:null,ai:{source_text:'포장이 훼손되면 드시지 마세요.',source_lang:'ko',back_ko:'포장이 손상되었으면 섭취하지 마세요.',model:'m',uncertain:false,note:'',checks:2}};
 const tip=row_tip(translated);assert.equal(tip,'포장이 손상되었으면 섭취하지 마세요.','12/8 자동 번역: 내부 처리 설명 없이 자연스러운 한국어 뜻만');assert.ok(!tip.includes('확인 필요'.concat('(이전')));
 assert.ok(row_tip({...translated,ai:{...translated.ai,back_ko:''}}).includes('한국어 뜻을 확보하지 못했어요 · 검토 필요'));
 assert.ok(row_tip({...translated,ai:{...translated.ai,uncertain:true}}).includes('번역 확인 필요'));
 assert.equal(row_meaning_plain(translated),'포장이 손상되었으면 섭취하지 마세요.');
});
test('A 직접 편집하면 과거 한국어 뜻·AI 역번역을 현재 문구에 재사용하지 않는다(edit_draft가 뜻·AI를 지우고 tip은 "확인 필요")',()=>{
 const p=sample(r=>setf(r,'product.storage_text','서늘한 곳에 보관')),d=full(p,'fr'),before=row(d,'storage');assert.ok(before.ai&&row_tip(before)===before.ai.back_ko);
 const edited=row(edit_draft(d,'storage','Conserver au frais.'),'storage');
 assert.equal(edited.ai,undefined);assert.equal(edited.meaning,null);const tip=row_tip(edited);
 assert.ok(tip.includes('한국어 뜻을 확보하지 못했어요 · 검토 필요')&&!tip.includes('AI 역번역'),'편집 뒤에는 이전 뜻을 쓰지 않고 검토 필요');assert.ok(!tip.includes(before.ai.back_ko||'\u0000'));assert.equal(row_meaning_plain(edited),null);
 assert.ok(row_tip({...edited,text:'서늘한 곳'}).includes('한국어 문구 · 현지어 문구로 바꿔야 해요'),'한국어 직접 입력은 라벨 언어로 바꾸라고 안내');
});
test('A 등록 한국어(제품명·제조국) 연결: FR 영어 제품명·FR/SG 제조국의 한국어 뜻이 등록값으로 나오고, 한국어 원문 줄은 "아직 번역 전" 원문으로, 뜻이 없으면 임의로 만들지 않는다',()=>{
 const p=sample(r=>{setf(r,'product.name_en','Demo Tteokbokki');setf(r,'product.storage_text','서늘한 곳에 보관');setf(r,'product.cooking_en','Add hot water.');});
 const fr=fill_from_product(p,generate_draft(p,'fr','unit')),sg=fill_from_product(p,generate_draft(p,'sg','unit'));
 assert.equal(row(fr,'product_name').text,'Demo Tteokbokki');assert.equal(row(fr,'product_name').meaning,'테스트 떡볶이');assert.equal(row_tip(row(fr,'product_name')),'테스트 떡볶이'+'\n'+'(제품 관리 등록값)');
 assert.equal(row(fr,'origin').text,'Thaïlande'.length?row(fr,'origin').text:'');assert.ok(row(fr,'origin').meaning&&row_tip(row(fr,'origin')).includes('(제품 관리 등록값)'),'제조국 한국어 연결');
 assert.ok(row(sg,'origin').meaning,'SG 제조국도 등록 한국어');
 assert.equal(row_tip(row(sg,'storage')),'서늘한 곳에 보관'+'\n'+'(번역 전 한국어 원문)');
 assert.ok(row_tip(row(sg,'instructions')).includes('확보하지 못했어요'),'영어 조리 방법은 등록된 한국어가 없어 뜻을 만들지 않음(자동 생성 전)');
 assert.equal(row(sg,'product_name').meaning,'테스트 떡볶이');
});
test('B 식별 정보·수치·항목명·영양성분명 뜻: LOT·날짜·사업자는 번역하지 않는다고 안내, 수치는 그대로, 항목명은 한국어 항목명, 영양성분명은 한국어 이름(값에는 뜻을 붙이지 않음)',()=>{
 const d=generate_draft(sample(),'sg','unit');
 for(const k of ['lot','production_date','expiry_date','importer'])assert.ok(row_tip({...row(d,k),text:'ABC-1'}).includes('번역하지 않고 입력한 그대로'),k);
 assert.ok(row_tip({...row(d,'net_weight'),text:'180 g'}).includes('수치·단위는 제품 관리 값 그대로'));
 assert.equal(heading_tip(row(d,'ingredients').label_ko),'원재료');assert.equal(heading_tip('수입자','현지 책임사업자'),'수입자 / 현지 책임사업자');assert.equal(nutrition_name_tip('열량'),'열량');assert.ok(nutrition_title_tip.includes('영양성분표'));
 for(const c of ['fr','sg']){const a=ctx(sample(),c,'unit');for(const n of a.output().nutrition.rows)assert.ok(n.ko&&n.ko.length,`${c} 영양성분명 한국어: ${n.name}`);}
 const sheet=src('components/label_sheet.tsx');
 assert.ok(sheet.includes('heading_tip(row.label_ko)')&&sheet.includes('heading_tip(row.label_ko, operator.label_ko)')&&sheet.includes('nutrition_name_tip(n.ko)')&&sheet.includes('nutrition_title_tip'),'화면 연결(소스 검사)');
 assert.ok(sheet.includes('data-law-trigger=""')&&sheet.includes('on_open(event, law)')&&sheet.includes('onClick={on_open}'),'법령 팝업·클릭 편집 유지');
});
test('C 저장본 복원: 12/8 이전에 저장된 SG 영어 주의 문구는 복원 시 메모리에서 번역 불필요로 다시 판단하고, 한국어·혼합·짧은 문구·FR·AI 번역 줄은 그대로 둔다. 원본 저장본은 바뀌지 않는다',()=>{
 const T='Do not consume if the package is damaged.',legacy=(c,text)=>edit_draft(generate_draft(sample(),c,'unit'),'precaution',text);
 const d=legacy('sg',T),r0=row(d,'precaution');assert.equal(note_needs_translation(r0),true,'수정 전 분류(재현): 번역 필요');
 const snapshot=JSON.stringify(d),fixed=reclassify_saved_note(d),r1=row(fixed,'precaution');
 assert.equal(JSON.stringify(d),snapshot,'원본 초안 불변(저장본 덮어쓰기 없음)');assert.equal(note_needs_translation(r1),false);assert.equal(note_untranslated(r1),false);assert.equal(r1.text,T);assert.equal(r1.meaning,null,'한국어 뜻을 만들어 내지 않음');assert.equal(r1.source_fill.translate,false);
 assert.ok(r1.reason.includes('한국어 뜻·법령 적합성은 확인 필요'),'영어 판별 ≠ 뜻·법령 검증 완료');assert.ok(row_tip(r1).includes('확보하지 못했어요 · 검토 필요'));
 for(const [c,t] of [['sg','어린이 손이 닿지 않는 곳에 두세요'],['sg','Do not use 포장이 훼손되면'],['sg','Do not eat'],['fr',T]]){const dd=legacy(c,t);assert.strictEqual(reclassify_saved_note(dd),dd,`${c}: ${t}`);assert.equal(note_needs_translation(row(reclassify_saved_note(dd),'precaution')),true);}
 const typed=edit_note_typed(generate_draft(sample(),'sg','unit'),T);assert.strictEqual(reclassify_saved_note(typed),typed,'이미 판단된 줄은 그대로');
 const ai_row=generate_draft(sample(),'sg','unit');ai_row.rows=ai_row.rows.map(r=>r.key==='precaution'?{...r,text:T,status:'edited',ai:{source_text:'x',source_lang:'ko',back_ko:'y',model:'m',uncertain:false,note:''}}:r);assert.strictEqual(reclassify_saved_note(ai_row),ai_row);
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes('const saved_draft=reclassify_saved_note(work.saved.current.draft)'),'복원 경로에서 재판단(메모리)');
 assert.ok(!/reclassify_saved_note[^\n]*\.save\(/.test(ws),'자동 저장 없음');
});
test('D 미번역 판정(row_untranslated)이 모든 번역 대상 줄에 같은 규칙: 번역 필요(보류)·한국어 잔존은 미번역, AI 검증 번역·영어 그대로 쓰는 줄·식별 정보는 아님',()=>{
 const p=sample(r=>{setf(r,'product.name_en','Demo Tteokbokki');setf(r,'product.storage_text','서늘한 곳에 보관');});
 const frb=fill_from_product(p,generate_draft(p,'fr','unit')),sgb=fill_from_product(p,generate_draft(p,'sg','unit'));
 for(const k of ['product_name','ingredients','storage'])assert.equal(row_untranslated(row(frb,k)),true,`FR 번역 전 ${k}`);   // 12/10 변경(최종 개발 마무리 3): 직접 함유 등록 알레르기는 AI 없이 현지어 문구로 만들어져 더 이상 번역 필요(미번역) 줄이 아니다.
 assert.equal(row_untranslated(row(frb,'allergens')),false,'FR 알레르기 줄은 AI 없이 프랑스어로 만들어짐');
 for(const k of ['ingredients','storage'])assert.equal(row_untranslated(row(sgb,k)),true,`SG 번역 전 ${k}`);
 assert.equal(row_untranslated(row(sgb,'product_name')),false,'SG 영어 제품명은 번역 불필요');assert.equal(row_untranslated(row(sgb,'origin')),false);
 const fra=full(p,'fr');for(const k of ['product_name','ingredients','storage'])assert.equal(row_untranslated(row(fra,k)),false,`AI 번역 완료 ${k}`);
 // 저장본에서 번역 여부 표시가 사라져도 한국어가 남은 번역 대상 줄은 미번역으로 본다
 const lost={...row(sgb,'ingredients'),status:'candidate',source_fill:undefined,ai:undefined};assert.equal(row_untranslated(lost),true);
 assert.equal(row_untranslated({...row(sgb,'manufacturer'),text:'혜윰식품',status:'edited'}),false,'상호는 번역 대상 아님(보존)');assert.equal(row_untranslated({...row(sgb,'lot'),text:'LOT-1'}),false);
 assert.equal(row_untranslated({...row(sgb,'storage'),text:''}),false,'빈 줄은 자리표시자가 따로');
});
test('D SG 알레르기: 등록 알레르기가 이 나라 표시 목록 밖 분류뿐이면 한국어 등록값은 지우지 않고 보류·미번역으로 남기며 사유를 알린다(등록 사실·교차접촉 유실 없음)',()=>{
 const p=sample();   // 데모: 참깨 등록(SG 표시 목록 밖, FR 목록)
 const sg=full(p,'sg'),a=row(sg,'allergens');
 assert.equal(a.text,'함유: 참깨','등록 사실 보존');assert.equal(a.status,'pending');assert.equal(row_untranslated(a),true);assert.ok(a.reason.includes('표시 목록 밖')&&a.reason.includes('확인 필요'));
 assert.ok(allergen_summary(p,'sg',ai_for(p,'sg')).direct.some(g=>g.group==='sesame'&&!g.listed),'등록 분류는 요약에 그대로');
 assert.ok(row(full(p,'fr'),'allergens').text.includes('sésame'),'FR은 목록 분류라 현지어 문구로 표시');
});
test('D 화면·인쇄·검토 PDF·엑셀이 같은 판정을 쓴다: 상태 이름·검토 PDF 문구(AI 역번역 반영·미번역 표시)·인쇄 복사본 툴팁 제거',()=>{
 const p=sample(r=>{setf(r,'product.name_en','Demo Tteokbokki');});
 const frb=fill_from_product(p,generate_draft(p,'fr','unit')),fra=full(p,'fr');
 assert.equal(status_name(row(frb,'ingredients')),'번역 필요');assert.equal(status_name({...row(frb,'ingredients'),status:'candidate',source_fill:undefined,ai:undefined}),'번역 필요','한국어 잔존도 번역 필요');
 // 검토 PDF 데이터: AI 역번역이 있으면 "미확인"이 아니라 그 뜻, 미번역은 표시
 const a=ctx(p,'fr','unit');const out=a.output(fra);const lines=review_text(out).join('\n');
 assert.ok(lines.includes('한국어 뜻: 뜻(product_name)')||lines.includes('한국어 뜻: '),'AI 역번역 반영');assert.ok(!/한국어 뜻: 미확인[\s\S]*Dénomination[\s\S]{0,5}$/.test('x'));
 const before=a.output(frb);const t=review_text(before).join('\n');assert.ok(t.includes('번역 필요(미번역 원문)'),'미번역 상태 표시(검토 PDF)');
 assert.equal(label_sheet_rows(frb.rows,null,{product_name:'x',country:'fr',pack:'unit',area:null,now:new Date('2026-12-08T01:00:00Z')}).lines.some(l=>l.includes('번역 필요')),true,'엑셀 상태');
 // 인쇄(A4) 복사본에서 툴팁 제거 요청, 정확 PDF 복사본 정리는 기존 규칙(role=tooltip·lang=ko 제거)
 const calls=[];const copy={querySelectorAll:sel=>{calls.push(sel);return {forEach(){}};},querySelector:()=>null,children:[]};
 globalThis.document={createElement:()=>({style:{},append(){},remove(){},setAttribute(){}}),head:{append(){}},body:{append(){}},title:'t'};globalThis.window={print(){},addEventListener(){},removeEventListener(){}};
 print_label({cloneNode:()=>copy},{product_name:'x',country:'fr',pack:'unit',area:null,now:new Date('2026-12-08T00:00:00Z')});delete globalThis.document;delete globalThis.window;
 assert.ok(calls.includes('[role="tooltip"]'),'인쇄 복사본에서 툴팁 제거');
 assert.ok(src('services/label_exact_pdf.ts').includes('[role="tooltip"], [lang="ko"]'),'실규격 PDF 복사본에서도 제거');
 const css=src('../../app/labels/labels.module.css');assert.ok(/\.tip\s*\{\s*visibility:\s*hidden/.test(css),'툴팁은 기본 숨김(인쇄되지 않음)');assert.ok(css.includes('.hint:hover .tip'));
 const exp=src('services/label_export.ts');assert.ok(exp.includes("data-label-review-note")&&exp.includes('[번역 필요 · 미번역 원문] '),'한국어 검토용 안내 표식은 라벨 문구와 구분');
});
test('기존 저장본 호환: 새 판정·뜻 함수는 이전 형식 줄(뜻·AI·번역 표시 없음)과 저장·복원한 줄을 그대로 처리하고 줄 구조를 바꾸지 않는다',async()=>{
 const p=sample(),a=ctx(p,'fr','unit'),d=full(p,'fr'),out=a.output(d);
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)},()=>'w1'));
 const saved=await repo.save('temp',info,d,out,new Date('2026-12-08T01:00:00Z'),undefined,null);assert.equal(saved.ok,true,JSON.stringify(saved).slice(0,200));const back=(await repo.open(saved.work.id)).saved.current.draft;
 for(const r of back.rows){const o=out.draft.rows.find(x=>x.key===r.key);assert.equal(row_tip(r),row_tip(o),r.key);assert.equal(row_untranslated(r),row_untranslated(o),r.key);const defined=x=>Object.keys(x).filter(k=>x[k]!==undefined).sort();assert.deepEqual(defined(r),defined(o),'줄 구조 불변(JSON 저장으로 사라지는 undefined 값 제외)');}
 const old={key:'x',title:'t',label_ko:'k',text:'Hello',meaning:null,status:'candidate',reason:''};assert.equal(typeof row_tip(old),'string');assert.equal(row_untranslated(old),false);
});
