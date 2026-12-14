// R1~R3: 화면 표시용 요약이 검토 데이터·법령 근거·출력 모델을 바꾸지 않고 정확히 계산되는지 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {review_ingredients} from '../services/ingredient_review.ts';
import {review_allergens} from '../services/allergen_review.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {review_regulations} from '../services/regulatory_review.ts';
import {summarize_review} from '../services/draft_review.ts';
import {regulatory_evidence} from '../services/regulatory_evidence.ts';
import {build_output,review_production,attach_production} from '../services/label_output.ts';
import {empty_production} from '../services/workspace_state.ts';
import {summarize_checks,display_review_groups,production_summary,check_status_labels,label_review_result,evidence_header,source_key,base_url,clause_summaries,production_area,condense_reasons,production_input_errors} from '../services/review_display.ts';
import {regulation_sources} from '../services/regulatory_review.ts';
import {fill_from_product} from '../services/source_fill.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const entry=(value,confirmed=true)=>({value,confirmed});
const ctx=(p,c,k)=>{const regulations=review_regulations(p,c,k),nutrition=review_nutrition_label(review_nutrition(p),c,k),evidence=regulatory_evidence(c,regulations),review=summarize_review(p,c,k,{ingredients:review_ingredients(p),allergens:review_allergens(p,c),nutrition,regulations});return {regulations,nutrition,evidence,review};};
const rank=s=>['input_needed','review','input_present'].indexOf(s);
const edit_draft_rows=p=>edit_draft(generate_draft(p,'sg','unit'),'precaution','Keep away').rows;

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 규제 검토 상태별 집계와 정렬`,()=>{
 const p=product(),{evidence}=ctx(p,c,k),before=structuredClone(evidence),s=summarize_checks(evidence);
 assert.equal(s.total,14);assert.equal(s.counts.input_needed+s.counts.review+s.counts.input_present,14);
 assert.equal(s.sorted.length,14);assert.deepEqual(new Set(s.sorted.map(x=>x.id)),new Set(evidence.checks.map(x=>x.id)));
 for(let i=1;i<s.sorted.length;i++){const a=s.sorted[i-1],b=s.sorted[i];assert.ok(rank(a.status)<=rank(b.status));if(a.status===b.status)assert.ok(evidence.checks.indexOf(a)<evidence.checks.indexOf(b));}
 // 근거·공식 출처를 포함한 원본 데이터는 바뀌지 않는다.
 assert.deepEqual(evidence,before);
 for(const x of s.sorted)assert.ok(check_status_labels[x.status]);
});

for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 검토 사항 화면 중복만 제거하고 출력 데이터 유지`,()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,c,k),before=structuredClone(review);
 const v=display_review_groups(review,evidence);
 assert.equal(v.moved,1);assert.ok(!v.groups.some(g=>g.id==='regulations'));
 assert.deepEqual(v.groups.map(g=>g.id),review.groups.filter(g=>g.id!=='regulations').map(g=>g.id));
 assert.deepEqual(review,before);
 // PDF·출력 모델에는 국가별 표시 조건 그룹이 그대로 남는다.
 const o=build_output(p,generate_draft(p,c,k),review,nutrition,evidence);
 assert.ok(o.review.groups.some(g=>g.id==='regulations'&&g.reasons.length>0));
});
test('생산분 입력 후 갱신된 근거도 같은 기준으로 집계·중복 제거',()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,'fr','unit');
 const input={...empty_production(p,'fr','unit'),output_checks:{fr_date_ddm:true},batch_id:'B',export_id:'E',manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01'),date_type:'best_before',lot:entry('L-1'),local_parties:[{country:'FR',name:entry('Importer'),address:entry('Paris'),role:'importer'}]};
 const pr=review_production(p,'fr','unit',input),o=build_output(p,attach_production(generate_draft(p,'fr','unit'),pr),review,nutrition,evidence,pr);
 const s=summarize_checks(o.evidence);assert.equal(s.total,14);
 for(const id of ['A06','A09','A10'])assert.equal(o.evidence.checks.find(x=>x.id===id).status,'review');
 const v=display_review_groups(o.review,o.evidence);assert.equal(v.moved,1);assert.ok(v.groups.some(g=>g.id==='production'));
});
test('패널에 없는 문장이 섞인 그룹은 숨기지 않음',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','unit'),tampered=structuredClone(review);
 tampered.groups.find(g=>g.id==='regulations').reasons.push('패널에 없는 별도 경고');
 assert.equal(display_review_groups(tampered,evidence).moved,0);
 assert.equal(display_review_groups(review,null).moved,review.groups.find(g=>g.id==='regulations').reasons.length===0?1:0);
});

test('생산분 요약: 미입력·확인 전·확인됨과 사업자 수',()=>{
 const p=product(),e=empty_production(p,'fr','unit'),before=structuredClone(e);
 assert.deepEqual(production_summary(e),['제조일 미입력','실제 기한 미입력','LOT 미입력','현지 사업자 0명','제조원 미입력']);
 assert.deepEqual(e,before);
 const i={...e,manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-01-01',false),lot:entry('L-1'),local_parties:[{country:'FR',name:entry('A'),address:entry('B'),role:'importer'},{country:'DE',name:entry('C'),address:entry('D'),role:'food_business_operator'}],exporter:{country:'KR',name:entry('X'),address:entry('Y')}};
 const s=production_summary(i);
 assert.ok(s.includes('제조일 확인됨'));assert.ok(s.includes('실제 기한 확인 전'));assert.ok(s.includes('LOT 확인됨'));assert.ok(s.includes('현지 사업자 1명'),'2026-12-11: 한 곳만 사용');assert.ok(s.includes('제조원 입력됨'),'2026-12-13: [제조원 (선택)]');
 const legacy={...e,importer:{country:'FR',name:entry('A'),address:entry('B')},operator:{country:'FR',name:entry('A'),address:entry('B'),role:'importer'}};
 assert.ok(production_summary(legacy).includes('현지 사업자 2명'));
 const pr=review_production(p,'fr','unit',{...i,batch_id:'B',export_id:'E'});
 assert.ok(production_summary(i,pr).some(x=>x===`검토 사항 ${pr.reasons.length}건`));
});

// 12/3 박진혁(최유진 PM 2차 의견): 라벨 검토 결과 — 기본 화면은 조치 필요(실제 원인)만, 나머지는 상세 검토 하나. 검토 데이터·근거는 그대로.
const base_input=(evidence,review,extra={})=>({evidence,review,missing_inputs:[],missing_fields:[],rows:[],held_reasons:[],...extra});
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k} 라벨 검토 결과: 규제 점검 전 항목을 상태 그대로 상세에, 근거 데이터 불변`,()=>{
 const p=product(),{evidence,review}=ctx(p,c,k),before=[structuredClone(evidence),structuredClone(review)];
 const rows=fill_from_product(p,generate_draft(p,c,k)).rows;
 const r=label_review_result(base_input(evidence,review,{rows,missing_inputs:['제조일','로트 번호','현지 사업자'],missing_fields:[{key:'a',label:'영문명',component:null,status_label:'미확인'}],held_reasons:['영양 보류 사유']}));
 assert.deepEqual([structuredClone(evidence),structuredClone(review)],before,'검토 데이터·근거 불변');
 // 상세: 규제 점검 14개가 빠짐없이 한 번씩, 상태는 원래 값 그대로(숨겨도 검증 완료로 바꾸지 않음)
 assert.equal(r.checks.length,evidence.checks.length);assert.equal(r.total_checks,evidence.checks.length);
 assert.deepEqual(r.checks.map(x=>[x.id,x.status]).sort(),evidence.checks.map(x=>[x.id,x.status]).sort());
 // 조치 필요: 규제 점검 줄(일반 법령 조건)은 없고 구체적 원인만, 빨간 칸(라벨 필수 사항 미입력)은 반복하지 않음
 assert.ok(!r.action.some(a=>a.id==='inputs'||a.id.startsWith('check_')));
 assert.ok(!r.action.flatMap(a=>a.lines).some(l=>l==='제조일'||l==='로트 번호'||l==='현지 사업자'));
 assert.equal(r.action[0].link,'products');assert.ok(r.action.some(a=>a.id==='nutrition_held'));
 // 보류된 줄은 주의 문구(선택)를 빼고 번역·문구 확인·제품 수치 중 한 곳에 빠짐없이 한 번씩, 생산분 줄은 빨간 칸으로 대신
 const form=new Set(['production_date','expiry_date','lot','origin','manufacturer','exporter','importer','operator','nutrition']);
 const pending=rows.filter(x=>x.status==='pending'&&x.key!=='precaution'&&!form.has(x.key));
 // 제품 수치는 같은 사유끼리 이름을 묶으므로 줄 안의 이름 수로 센다(빠짐·중복 없이 정확히 같은 수).
 const names=a=>a.id==='product_values'?a.lines.flatMap(l=>l.split(' — ')[0].split(', ')):a.lines;
 // 12/4: 조건부 항목(비어 있는 외박스 보관·조리, 조리)은 참고로, 제품 관리 API 미연동 수치는 연동 대기로 분리 — 합치면 이전과 같은 수
 const listed=r.action.filter(a=>['translate','pending','product_values'].includes(a.id)).reduce((n,a)=>n+names(a).length,0);
 const side=(r.notes.find(n=>n.id==='conditional')?.lines.length??0)+(r.linkage[0]?.lines.length??0);
 assert.equal(listed+side,pending.length);
 assert.ok(!(r.action.find(a=>a.id==='pending')?.lines??[]).some(l=>l.startsWith('주의 문구')),'주의 문구는 강제하지 않음');
 const tr=r.action.find(a=>a.id==='translate');if(tr)assert.ok(tr.lines.every(l=>/\(제품 관리 (한국어|영문) 원문\)$/.test(l)),'번역 필요는 원문 종류와 함께');
 // 상세 영역별 사유: 규제 점검 문장·조치 필요 문장과 겹치지 않고 서로 중복 없음, 알레르기 묶음은 알레르기 상세로 대신
 const lines=new Set(evidence.checks.flatMap(x=>[`${x.topic}: ${x.reason} (${x.reference})`,x.reason]));
 const reasons=r.groups.flatMap(g=>g.reasons);
 assert.ok(reasons.every(x=>!lines.has(x)));assert.equal(new Set(reasons).size,reasons.length);
 assert.ok(!r.groups.some(g=>g.id==='allergens'||g.id==='regulations'));
 // 공통 법령: 같은 조항 요약은 한 번만, 점검 항목과의 연결(used_by)은 유지
 const cl=r.clauses;assert.equal(new Set(cl.map(x=>x.key)).size,cl.length);
 for(const x of evidence.checks)for(const s of x.sources)assert.ok(cl.some(e=>e.ref===s.ref&&e.summary===s.summary_ko&&e.used_by.includes(x.id)),'항목별 근거 연결 유지');
 const h=r.header.sources;assert.equal(h.length,new Set(evidence.checks.flatMap(x=>x.sources.map(source_key))).size);
 assert.equal(h[0].law,c==='fr'?'Regulation (EU) No 1169/2011':'Food Regulations');assert.equal(h[0].checked_at,null);assert.equal(h[0].latest_verified,false);
 assert.ok(!h[0].url.includes('#'));assert.equal(h[0].url===base_url(regulation_sources[c]),c==='fr');
 assert.equal(r.header.shared_note,'2026-12-14 원문 일부 대조 · 담당자 최신성 확인 및 제품별 검토 필요');
});
test('싱가포르 Regulation 5 같은 반복 조항 요약은 한 번만, 다른 판본·요약은 합치지 않음',()=>{
 const p=product(),{evidence}=ctx(p,'sg','unit');
 const reg5=clause_summaries(evidence.checks).filter(x=>x.ref==='Regulation 5');
 assert.equal(reg5.length,1);assert.ok(reg5[0].used_by.length>1);
 const e=structuredClone(evidence),one=e.checks.find(x=>x.sources.some(s=>s.ref==='Regulation 5'));
 one.sources=one.sources.map(s=>s.ref==='Regulation 5'?{...s,version:'2027-01-01'}:s);
 assert.equal(clause_summaries(e.checks).filter(x=>x.ref==='Regulation 5').length,2,'판본이 다르면 따로');
});
test('라벨 필수 사항: 빨간 칸과 같은 원인은 숨기고, 빨간 칸으로 드러나지 않는 입력 오류는 조치 필요에 표시',()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,'sg','unit');
 const party=(country)=>({role:'importer',name:entry('SG Foods'),address:entry('1 Road'),country});
 const make=(extra)=>{const input={...empty_production(p,'sg','unit'),output_checks:{fr_date_ddm:true},batch_id:'B',export_id:'E',date_type:'use_by',...extra};const pr=review_production(p,'sg','unit',input);return build_output(p,attach_production(generate_draft(p,'sg','unit'),pr),review,nutrition,evidence,pr);};
 // 1) 아무것도 입력 안 함: 생산분 사유는 모두 빨간 칸과 같은 원인 → 조치 필요에 없음
 const o1=make({});
 const r1=label_review_result(base_input(o1.evidence,o1.review,{missing_inputs:['제조일','로트 번호','현지 사업자']}));
 assert.ok(!r1.action.some(a=>a.id==='input_errors'));
 assert.ok(!r1.groups.flatMap(g=>g.reasons).some(x=>production_area(x)!=='other'),'상세에서도 빨간 칸과 같은 사유 반복 없음');
 // 2) 다 채웠지만 사업자 소재국이 대상국이 아님(빨간 칸 없음) → 조치 필요에 표시
 const o2=make({manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-10-31'),lot:entry('L1'),local_parties:[party('KR')]});
 const r2=label_review_result(base_input(o2.evidence,o2.review));
 const err=r2.action.find(a=>a.id==='input_errors');assert.ok(err&&err.lines.some(l=>/현지 사업자|수입자|책임사업자/.test(l)));
 // 3) 날짜 순서 오류(기한이 제조일보다 빠름) → 조치 필요
 const o3=make({manufactured_at:entry('2026-11-01'),expiry_at:entry('2026-10-01'),lot:entry('L1'),local_parties:[party('SG')]});
 const r3=label_review_result(base_input(o3.evidence,o3.review));
 assert.ok(r3.action.find(a=>a.id==='input_errors').lines.some(l=>/날짜 순서|기한/.test(l)));
 // 4) 제조원(2026-12-13: 예전 수출자 칸)은 선택: 입력하지 않았으면 표시하지 않고, 입력했는데 라벨에 쓸 수 없으면 표시
 assert.ok(!r3.action.find(a=>a.id==='input_errors').lines.some(l=>/수출자|제조원/.test(l)));
 const o4=make({manufactured_at:entry('2026-11-01'),expiry_at:entry('2026-10-01'),lot:entry('L1'),local_parties:[party('SG')],exporter:{country:'KR',name:entry('Hyeum'),address:entry('')}});
 const r4=label_review_result(base_input(o4.evidence,o4.review,{exporter_entered:true}));
 assert.ok(r4.action.find(a=>a.id==='input_errors').lines.some(l=>/제조원/.test(l)));
});
test('직접 수정한 문구는 참고(조치 아님)로, 없으면 표시 안 함',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','unit');
 const r=label_review_result(base_input(evidence,review,{rows:edit_draft_rows(p)}));
 assert.deepEqual(r.notes.find(a=>a.id==='edited').lines,['주의 문구']);
 assert.ok(!r.action.some(a=>a.id==='edited'),'일반 확인 권고는 조치 필요가 아님');
 assert.ok(!label_review_result(base_input(evidence,review,{rows:generate_draft(p,'sg','unit').rows})).notes.some(a=>a.id==='edited'));
});
test('조치할 것이 없으면 조치 필요가 비고, 근거가 없으면 점검 0개',()=>{
 const r=label_review_result(base_input(null,null));
 assert.deepEqual([r.action.length,r.checks.length,r.groups.length,r.clauses.length,r.total_checks],[0,0,0,0,0]);
});
test('출처·판본·최신성이 하나라도 다르면 공통 묶음을 나누고, 재확인 안내가 다르면 공통 안내 없음',()=>{
 const p=product(),{evidence}=ctx(p,'fr','unit'),e=structuredClone(evidence);
 const one=e.checks.find(x=>x.sources.length);one.sources[0]={...one.sources[0],version:'2026-01-01'};
 e.checks[0].note='다른 안내';
 const h=evidence_header(e.checks);
 assert.equal(h.sources.length,evidence_header(evidence.checks).sources.length+1);assert.equal(h.shared_note,null);
});
test('같은 사유 묶기: "대상: 사유"는 사유별로 모으고 문장은 빠뜨리지 않음',()=>{
 const input=['1.1 쌀: 등록 영문 명칭 없음','등록 순서 확인 필요','1.2 소금: 등록 영문 명칭 없음','2.1 설탕: 첨가물 기능 미확인','1.3 주정: 등록 영문 명칭 없음'];
 assert.deepEqual(condense_reasons(input),['등록 영문 명칭 없음 3개: 1.1 쌀, 1.2 소금, 1.3 주정','등록 순서 확인 필요','2.1 설탕: 첨가물 기능 미확인']);
 assert.deepEqual(condense_reasons([]),[]);
});
// 12/3 박진혁: [저장] 제한과 라벨 검토 결과 "라벨 필수 사항 확인 필요"가 같은 입력 오류 기준을 쓴다.
test('저장 제한 기준: 빈칸과 같은 원인은 제외, 날짜 순서·사업자 소재국 오류는 포함, 수출자는 입력했을 때만',()=>{
 const p=product(),{nutrition,evidence,review}=ctx(p,'sg','unit');
 const party=(country)=>({role:'importer',name:entry('SG Foods'),address:entry('1 Road'),country});
 const reasons=(extra)=>{const input={...empty_production(p,'sg','unit'),output_checks:{fr_date_ddm:true},batch_id:'B',export_id:'E',date_type:'use_by',...extra};const pr=review_production(p,'sg','unit',input);return build_output(p,attach_production(generate_draft(p,'sg','unit'),pr),review,nutrition,evidence,pr).review.groups.find(g=>g.id==='production').reasons;};
 assert.deepEqual(production_input_errors(['제조일','로트 번호','현지 사업자'],reasons({})),[],'빈칸뿐이면 입력 오류 없음(빨간 칸이 저장을 막음)');
 const ok=reasons({manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-10-31'),lot:entry('L1'),local_parties:[party('SG')]});
 assert.deepEqual(production_input_errors([],ok),[],'올바른 입력이면 오류 없음(수출자 미입력은 선택)');
 const half=reasons({manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-10-31'),lot:entry('L1'),local_parties:[party('SG')],exporter:{country:'KR',name:entry('Hyeum'),address:entry('')}});
 assert.ok(production_input_errors([],half,true).some(r=>/제조원/.test(r)),'제조원을 입력했는데 쓸 수 없으면 오류(2026-12-13: 예전 수출자 칸)');
 assert.ok(!production_input_errors([],half,false).some(r=>/제조원/.test(r)));
 assert.ok(production_input_errors([],reasons({manufactured_at:entry('2026-11-01'),expiry_at:entry('2026-10-01'),lot:entry('L1'),local_parties:[party('SG')]})).some(r=>/날짜 순서|기한/.test(r)));
 assert.ok(production_input_errors([],reasons({manufactured_at:entry('2026-11-01'),expiry_at:entry('2027-10-31'),lot:entry('L1'),local_parties:[party('KR')]})).some(r=>/현지 사업자|수입자|책임사업자/.test(r)));
 // 라벨 검토 결과도 같은 목록
 const o=reasons({manufactured_at:entry('2026-11-01'),expiry_at:entry('2026-10-01'),lot:entry('L1'),local_parties:[party('SG')]});
 const r=label_review_result(base_input(evidence,{...review,groups:[...review.groups,{id:'production',title:'생산분·책임사업자',rows:[],reasons:o}]}));
 assert.deepEqual(r.action.find(a=>a.id==='input_errors').lines,production_input_errors([],o));
});

// ───── 12/4 최유진 PM 요청: 검토 결과 간소화 ─────
test('조치 필요 집계는 경고 종류 수가 아니라 실제 조치 항목 수의 합',()=>{
 const p=product(),{evidence,review}=ctx(p,'fr','unit');
 const rows=fill_from_product(p,generate_draft(p,'fr','unit')).rows;
 const r=label_review_result(base_input(evidence,review,{rows,missing_fields:[{key:'a',label:'영문명',component:null,status_label:'미확인'},{key:'b',label:'보관',component:null,status_label:'미확인'}],held_reasons:['영양 보류 사유'],pack:'unit'}));
 assert.equal(r.action_count,r.action.reduce((n,a)=>n+a.count,0));
 assert.ok(r.action_count>r.action.length,'항목이 여러 개인 종류가 있으면 종류 수보다 큼');
 assert.equal(r.action.find(a=>a.id==='product_fields').count,2);
 assert.ok(r.action.every(a=>Number.isInteger(a.count)&&a.count>0));
});
test('외박스: 개별포장 기준 보관·조리 미입력은 조건부 참고, 제품 관리 API 미연동 수치는 연동 대기(사용자 조치 아님)',()=>{
 const p=product(),{evidence,review}=ctx(p,'sg','outer');
 const rows=fill_from_product(p,generate_draft(p,'sg','outer')).rows;
 const r=label_review_result(base_input(evidence,review,{rows,pack:'outer'}));
 const cond=r.notes.find(n=>n.id==='conditional');
 assert.ok(cond&&cond.lines.includes('보관 방법')&&cond.lines.includes('조리 방법'));
 assert.ok(!r.action.flatMap(a=>a.lines).some(l=>/^(보관 방법|조리 방법)/.test(l)),'조건 미확인 항목은 필수 조치가 아님');
 // 수치: 이 가상 제품 응답에는 export 필드가 없으므로 연동 대기로만 보이고 제품 수치 확인 필요(사용자 조치)에는 없다
 assert.ok(r.linkage.length===1&&/연동 대기/.test(r.linkage[0].title));
 assert.ok(r.linkage[0].lines.length>0);
 assert.ok(!r.action.some(a=>a.id==='product_values'&&a.lines.some(l=>l.includes('반영 대기'))));
 // 개별포장에서는 조리만 조건부(보관은 그대로 조치)
 const u=fill_from_product(p,generate_draft(p,'sg','unit')).rows.map(x=>x.key==='storage'?{...x,status:'pending',text:''}:x);
 const ru=label_review_result(base_input(ctx(p,'sg','unit').evidence,ctx(p,'sg','unit').review,{rows:u,pack:'unit'}));
 assert.ok(ru.action.find(a=>a.id==='pending')?.lines.some(l=>l.startsWith('보관 방법')));
});
test('직접 입력한 제조원 외국어 명칭은 참고로만 남고 공식 명칭 확인 전임을 밝힘, 번역 필요에서는 빠짐',()=>{
 const p=product(),{evidence,review}=ctx(p,'fr','unit');
 const base=fill_from_product(p,generate_draft(p,'fr','unit'));
 const before=label_review_result(base_input(evidence,review,{rows:[],all_rows:base.rows,pack:'unit'}));
 const had=before.action.find(a=>a.id==='translate');
 const edited=edit_draft(base,'manufacturer','Fabricant Démo SARL');
 const after=label_review_result(base_input(evidence,review,{rows:[],all_rows:edited.rows,pack:'unit'}));
 assert.ok(!(after.action.find(a=>a.id==='translate')?.lines??[]).some(l=>l.startsWith('제조원')));
 if(had&&had.lines.some(l=>l.startsWith('제조원')))assert.ok(true);
 assert.ok(after.notes.find(n=>n.id==='edited').lines.some(l=>/제조원.*공식 명칭 확인 전/.test(l)));
 assert.ok(!after.action.some(a=>/공식 명칭 확인 완료|검증 완료/.test(a.title)));
});
