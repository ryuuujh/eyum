// 2026-12-10 최유진: 라벨 정확도 2단계 — 공식 원문 대조 결과 반영.
// 근거(2026-12-10 원문 대조): 싱가포르 식품규정 SSO 현행본 5(4)(b)(v)·(vii)·8A·10(2)·10(4)·184C, EUR-Lex 1169/2011 제13조 제2·3항·제9조 제1항(l)·부속서 VII Part E, 프랑스 환경법 L541-9-3(Triman).
// 모의 제품·모의 AI 응답만 사용(실제 AI·팀 DB 미사용).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary,build_ai_request,apply_ai_result} from '../services/ai_translation.ts';
import {final_save_blockers,sg_ingredient_allergen_lines} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
import {output_checks,output_check_problems,min_x_height_mm} from '../services/output_checks.ts';
import {check_exact_fit,mm_to_px} from '../services/label_exact_pdf.ts';
import {name_variants,find_term} from '../services/allergen_terms.ts';
import {carry_production} from '../services/workspace_state.ts';
import {review_regulations} from '../services/regulatory_review.ts';
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const ing=(name,en,allergens=[],status='confirmed')=>({name,name_en:en,origin:'국산',is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children:[],allergen_status:status});
// 구성품 1개, 원재료·교차접촉(해당 없음) 확인
const one=(ings)=>{const r=base();r.components=[r.components[0]];r.fields=r.fields.filter(f=>!f.component||f.component===r.components[0].name);r.components[0].ingredients=ings;
 for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});
 const cc=r.fields.find(x=>x.key.endsWith('.cross_contact'));Object.assign(cc,{status:'not_applicable',status_label:'해당 없음',usable:true,raw:null,value:null});
 return map_product(validate_product(resum(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
// 모의 AI: 원재료 이름을 주어진 번역으로, groups는 지정한 경로만
const ai_for=(p,c,names,groups={})=>{const q=build_ai_request(p,c);return {country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:'X',back_ko:t.source,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:'Comp',name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:names[i.path]??i.name,origin_text:null,back_ko:i.name,groups:groups[i.path]??[],uncertain:false,conflict:false,note:''}))}))};};
const bold=r=>(r.emphasis??[]).map(e=>r.text.slice(e.start,e.end));

test('출력 전 확인 목록: 두 나라 복합 원재료, SG 기한 글자 크기 + 영양표 보류 시 패널 의무 여부 · Triman·80 cm² 확인 없음(2026-12-11)',()=>{
 // 2026-12-10(레퍼런스 대조): 공통 추가 항목(제품명·첨가물 문구, FR 기한 종류·QUID)은 뒤에 붙는다 → 2단계 항목만 앞부분으로 본다.
 // 2026-12-11(최유진, 담당자 요청): Triman(포장 인쇄물, 라벨에서 만들지 않음)·가장 큰 면 80 cm² 미만(혜윰 포장 해당 없음)·스티커 가림 확인을 뺐다.
 const ref=new Set(['food_name','fr_date_ddm','fr_date_dlc','fr_quid','fr_quick_frozen','additive_statements','sg_added_water','sg_ingredient_names','fr_ingredient_names','sg_drained_weight','sg_prohibited_claims','fr_prohibited_claims']);
 const ids=(c,p,h=false)=>output_checks(c,p,{sg_nutrition_held:h}).filter(x=>!ref.has(x.id)).map(x=>`${x.id}${x.required?'':'?'}`);
 // 2026-12-13: FR 주원료 원산지(제26조 제3항)·SG 과민반응 식품 표시 확인(5(4)(ea))을 더했다.
 // 2026-12-13: FR 알레르기 표시 확인(제21조)을 원재료 확인에서 알레르기 줄로 옮겼다.
 assert.deepEqual(ids('fr','unit'),['compound_ingredients','fr_allergen_emphasis','fr_primary_origin']);
 assert.deepEqual(ids('fr','outer'),['compound_ingredients','fr_allergen_emphasis','fr_primary_origin']);
 // 2026-12-12(담당자 요청): SG는 표시 의무 묶음(필수)이 늘 있고, 빼기는 "의무 없음"을 고른 뒤에만.
 assert.deepEqual(ids('sg','unit'),['compound_ingredients','sg_nip_duty_none','sg_nip_duty_yes','sg_date_mark','sg_date_standard','sg_allergen_list']);
 assert.deepEqual(ids('sg','unit',true),['compound_ingredients','sg_nip_duty_none','sg_nip_duty_yes','sg_date_mark','sg_date_standard','sg_allergen_list']);
 for(const c of ['fr','sg'])for(const p of ['unit','outer']){const all=output_checks(c,p,{sg_nutrition_held:true,frozen:true}).map(x=>x.id);for(const gone of ['fr_triman','fr_small_pack','sticker_no_cover'])assert.ok(!all.includes(gone),`${c} ${p} ${gone}`);}
 assert.ok(!output_checks('fr','unit',{sg_nutrition_held:false}).some(x=>x.basis.includes('L541-9-3')));
});
test('필수 확인을 체크하지 않으면 사유(최종 저장 차단 경로) · 모두 체크하면 없음 · 선택 항목은 사유 아님',()=>{
 const c=output_checks('fr','outer',{sg_nutrition_held:false,empty_conditional:['instructions']}).filter(x=>['compound_ingredients','food_name','na_instructions'].includes(x.id));
 assert.equal(c.find(x=>x.id==='na_instructions').required,false,'해당 없음은 선택');
 const p=output_check_problems(c,undefined);assert.equal(p.length,2);assert.ok(p.every(x=>x.startsWith('미리보기 [확인] 필요: ')&&x.includes('근거:')),p.join('|'));
 assert.deepEqual(output_check_problems(c,{compound_ingredients:true,food_name:true}),[]);
 const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],extra_input_errors:p});
 const b=final_save_blockers({missing_inputs:[],result:r});assert.ok(b.some(x=>x.id==='input_errors'&&x.lines.length===2),'라벨 필수 사항 확인 필요 → 최종 저장 차단');
});
test('글자 높이 하한: FR은 늘 1.2 mm(EU 1169/2011 제13조 제2항, 80 cm² 미만 0.9 mm 완화는 2026-12-11 뺌) · SG 0.9 mm는 법정 기준 아님',()=>{
 assert.deepEqual(min_x_height_mm('fr'),{mm:1.2,legal:true});assert.deepEqual(min_x_height_mm('sg'),{mm:0.9,legal:false});
 const fit=x=>({area:{width_mm:90,height_mm:60},fonts_ready:true,box_px:{w:mm_to_px(90),h:mm_to_px(59.7)},content_px:{scroll_w:mm_to_px(90),scroll_h:mm_to_px(50),right:mm_to_px(88),bottom:mm_to_px(50)},text:[{font_px:9,x_height_mm:x}],watermark_fits:true});
 const r=check_exact_fit(fit(1.1),min_x_height_mm('fr'));assert.equal(r.ok,false);assert.match(r.reasons.join(),/법정 하한 1.2mm.*제13조/);
 assert.equal(check_exact_fit(fit(1.1)).ok,true,'기본(기술 하한 0.9)은 그대로');
});
test('SG 원재료 목록에 복합 원재료의 알레르기 이름(식품규정 5(4)(b)(vii)) · 강조는 없음 · 이미 같은 이름(soy)이 있으면 덧붙이지 않음',()=>{
 const p=one([ing('밀가루','Wheat flour',['밀']),ing('고추장','Gochujang',['밀','대두']),ing('간장','Soy sauce',['대두','밀'])]);
 const d=apply_ai_result(p,fill_from_product(p,generate_draft(p,'sg','unit')),ai_for(p,'sg',{'1':'Wheat flour','2':'Gochujang','3':'Soy sauce'}));
 const i=row(d,'ingredients');assert.ok(i.text.includes('Gochujang (wheat, soybean)'),i.text);assert.ok(i.text.includes('Soy sauce (wheat)'),i.text);assert.ok(!i.text.includes('Wheat flour (wheat'),i.text);
 assert.deepEqual(bold(i),[],'SG는 강조 의무 없음 · 2026-12-13 담당자 결정: 원재료 줄 강조는 FR만');
 assert.deepEqual(sg_ingredient_allergen_lines(allergen_summary(p,'sg',null).direct,i,g=>g),[]);
 const edited=row(edit_draft(d,'ingredients','Ingredients: Rice cake: Rice flour, Gochujang'),'ingredients');
 const lines=sg_ingredient_allergen_lines(allergen_summary(p,'sg',null).direct,edited,g=>g);assert.equal(lines.length,2,lines.join('|'));assert.ok(lines[0].includes('5(4)(b)(vii)'));
 assert.ok(name_variants('soybean').includes('soy'));assert.deepEqual(find_term('Soy sauce','soy'),[0,3]);
});
test('FR 개별포장 영양성분표 필수: 보류 사유가 있으면 최종 저장 차단(EU 1169/2011 제9조 제1항(l))',()=>{
 const r=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[]});
 const b=final_save_blockers({missing_inputs:[],result:r,nutrition_required:['식이섬유 값 필요']});assert.ok(b.some(x=>x.id==='nutrition_required'&&x.lines[0]==='식이섬유 값 필요'));
 assert.ok(!final_save_blockers({missing_inputs:[],result:r,nutrition_required:[]}).some(x=>x.id==='nutrition_required'));
});
// 2026-12-13(담당자 결정): 공통 [확인]은 다른 포장으로 이어받는다. 포장별 확인(보관 방법 해당 없음·SG LOT 식별 표시 인쇄)만 빼고, 예전에 없앤 키(fr_triman)는 그대로 복사돼도 읽지 않는다.
test('출력 전 확인: 공통 확인은 이어받고 포장별 확인은 이어받지 않음 · SG 조항 표기는 원문 대조한 세부 번호',()=>{
 const c=carry_production({product_id:'x',country:'fr',pack:'unit',batch_id:'b',export_id:'e',manufactured_at:{value:'',confirmed:false},expiry_at:{value:'',confirmed:false},date_type:null,lot:{value:'',confirmed:false},manufacturer:null,exporter:null,importer:null,operator:null,output_checks:{fr_date_ddm:true,na_storage:true,sg_lot_printed:true}},'outer');
 assert.deepEqual(c.output_checks,{fr_date_ddm:true});assert.equal(c.pack,'outer');
 const none=carry_production({product_id:'x',country:'fr',pack:'unit',batch_id:'b',export_id:'e',manufactured_at:{value:'',confirmed:false},expiry_at:{value:'',confirmed:false},date_type:null,lot:{value:'',confirmed:false},manufacturer:null,exporter:null,importer:null,operator:null,output_checks:{na_storage:true}},'outer');
 assert.equal(none.output_checks,undefined,'포장별 확인만 있으면 확인 없음');
 const p=one([ing('밀가루','Wheat flour',['밀'])]);const refs=Object.fromEntries(review_regulations(p,'sg','unit').checks.map(x=>[x.id,x.reference]));
 assert.equal(refs.C01,'Reg. 5(4)(b)(vii), 5(4)(ea)');assert.equal(refs.A06,'Reg. 5(4)(e)');assert.equal(refs.A08,'Reg. 5(4)(e)','수입자와 원산지가 같은 5(4)(e)에 있음(원문 확인)');assert.equal(refs.A09,'Reg. 5(4)(da), 6(4)–(5)');
});
