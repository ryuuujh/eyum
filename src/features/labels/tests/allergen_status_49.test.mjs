// 12/9 채주현 신규 API 합의(원재료별 allergen_status) 선반영 검증 — 발견 사항 49 추가 구현.
// 합의: 값은 confirmed(알레르기 등록 또는 없음 확인) · not_applicable · needs_check · missing. 의심 해제는 confirmed 또는 not_applicable 뿐이고,
// 칸이 없거나 그 밖의 값이면 지금처럼 의심을 유지한다(등록 allergens가 있어도 풀지 않는다). 구성품 교차접촉 "해당 없음"과는 별개.
// 모의 제품 응답만 사용한다. ★ 실제 제품 API에 신규 필드가 도착했는지·실제 AI·DB·브라우저·PDF는 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft} from '../services/label_generator.ts';
import {source_signature} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {allergen_summary} from '../services/ai_translation.ts';
import {allergen_status_of,allergen_status_clears} from '../services/allergen_review.ts';
import {final_save_blockers,registered_allergen_omissions} from '../services/final_save_gate.ts';
import {label_review_result} from '../services/review_display.ts';
const base=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resum=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const ing=(name,en,allergens=[],children=[],status)=>{const o={name,name_en:en,origin:'국산',is_organic:false,is_additive:false,additive_function:null,ins_no:null,allergens,labeled_pct:null,pct_basis:null,children};if(status!==undefined)o.allergen_status=status;return o;};
const mk=mut=>{const r=base();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});mut?.(r);return map_product(validate_product(resum(r)));};
const solo=(ings,extra)=>mk(r=>{r.components[0].ingredients=ings;r.components.slice(1).forEach(c=>{c.ingredients=[];});extra?.(r);});
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];
const one=(shrimp_status,allergens=[],extra)=>solo([ing('건새우','Dried shrimp',allergens,[],shrimp_status)],extra);
const unresolved=(p,c='sg')=>allergen_summary(p,c,null).unresolved;
const fresh=(p,c,k='unit')=>fill_from_product(p,generate_draft(p,c,k));
const gate=(p,c,text)=>{
 const s=allergen_summary(p,c,null);
 const rows=fresh(p,c).rows.map(r=>r.key==='allergens'?{...r,text,status:'edited',source_fill:undefined,ai:undefined}:r.key==='precaution'?{...r,text:'',status:'pending',source_fill:undefined}:{...r,text:r.text||'x',status:'edited',source_fill:undefined,ai:undefined});
 const rr=label_review_result({evidence:null,review:null,missing_inputs:[],missing_fields:[],rows,all_rows:rows,held_reasons:[],allergen_issues:[...s.issues,...s.suspicions],pack:'unit'});
 return final_save_blockers({missing_inputs:[],result:rr,allergen_suspicions:s.unresolved,allergen_omissions:registered_allergen_omissions(s.direct,text,g=>g)});
};

test('allergen_status 판정: 4가지 값만 인정하고 누락·null은 기존 동작, 그 밖의 값은 안전하게 미확인(조회 실패 아님)',()=>{
 assert.equal(allergen_status_of({}),null);assert.equal(allergen_status_of({allergen_status:null}),null);
 for(const v of ['confirmed','not_applicable','needs_check','missing'])assert.equal(allergen_status_of({allergen_status:v}),v);
 for(const v of ['CONFIRMED','done','',0,true,{},[]])assert.equal(allergen_status_of({allergen_status:v}),'unsupported');
 assert.deepEqual(['confirmed','not_applicable','needs_check','missing',undefined,null,'x'].map(v=>allergen_status_clears({allergen_status:v})),[true,true,false,false,false,false,false]);
 // 미지원 값 하나가 제품 조회(검증기)를 실패시키지 않는다
 for(const v of ['weird',123,null,{a:1}])assert.doesNotThrow(()=>one(v));
});
test('confirmed / not_applicable이면 해당 원재료의 의심이 풀린다(등록 알레르기 유무와 무관, FR·SG)',()=>{
 for(const c of ['fr','sg']){
  assert.equal(unresolved(one('confirmed',[]),c).length,0,`${c} confirmed + 등록 없음(없음 확인)`);
  assert.equal(unresolved(one('confirmed',['갑각류']),c).length,0,`${c} confirmed + 등록 있음`);
  assert.equal(unresolved(one('not_applicable',[]),c).length,0,`${c} not_applicable`);
  assert.equal(allergen_summary(one('confirmed',[]),c,null).suspicions.length,0,'화면 의심도 함께 사라짐');
 }
});
test('needs_check·missing·미지원 값은 의심을 풀지 않고, 등록 알레르기가 있어도 명시적 미확인 상태를 우회하지 않는다',()=>{
 for(const c of ['fr','sg'])for(const st of ['needs_check','missing','weird',123,{x:1}]){
  assert.equal(unresolved(one(st,[]),c).length,1,`${c} ${JSON.stringify(st)} 등록 없음`);
  assert.equal(unresolved(one(st,['갑각류']),c).length,1,`${c} ${JSON.stringify(st)} 등록 있음에도 유지`);
 }
});
test('필드 누락·null이면 등록 알레르기가 있어도 의심을 유지한다(합의: 칸이 없으면 지금처럼 유지) — 기존 API·저장본은 조회·복원이 실패하지 않을 뿐 의심은 풀리지 않는다',()=>{
 for(const c of ['fr','sg'])for(const st of [undefined,null]){
  assert.equal(unresolved(one(st,[]),c).length,1,'등록 없음');
  assert.equal(unresolved(one(st,['갑각류']),c).length,1,'등록 있음에도 유지');
  assert.ok(allergen_summary(one(st,['갑각류']),c,null).direct.some(g=>g.group==='crustacean'),'등록 알레르기 사실은 삭제하지 않음');
 }
});
test('상태는 원재료 단위다: 부모 confirmed여도 자식 missing이면 유지, 부모 상태를 자식에게 적용하지 않음, 같은 구성품 다른 원재료에도 적용하지 않음',()=>{
 const pc=solo([ing('복합양념','Seasoning',[],[ing('건새우','Dried shrimp',[],[],'missing')],'confirmed')]);
 assert.ok(unresolved(pc).some(x=>x.includes('건새우')),'부모 confirmed / 자식 missing');
 const pc2=solo([ing('복합양념','Seasoning',[],[ing('건새우','Dried shrimp')],'confirmed')]);
 assert.ok(unresolved(pc2).some(x=>x.includes('건새우')),'부모 confirmed / 자식 필드 누락');
 const cp=solo([ing('복합양념','Seasoning',[],[ing('건새우','Dried shrimp',[],[],'not_applicable')],'needs_check')]);
 assert.equal(unresolved(cp).length,0,'자식 not_applicable은 자식만 해소(부모 상태와 무관)');
 const sib=solo([ing('건새우','Dried shrimp',[],[],'confirmed'),ing('새우젓','Salted shrimp',[],[],'needs_check'),ing('건어묵','Dried fish cake')]);
 const u=unresolved(sib);assert.ok(!u.some(x=>x.includes('건새우')));assert.ok(u.some(x=>x.includes('새우젓'))&&u.some(x=>x.includes('건어묵')),u.join('|'));
 // 다른 구성품에도 적용하지 않는다
 const other=mk(r=>{r.components[0].ingredients=[ing('건새우','Dried shrimp',[],[],'confirmed')];r.components[1].ingredients=[ing('건새우','Dried shrimp')];});
 assert.equal(unresolved(other).length,1);assert.ok(unresolved(other)[0].includes(other.components[1].name));
});
test('구성품 교차접촉 not_applicable은 원재료 상태와 별개라 의심을 풀지 않는다',()=>{
 const p=one(undefined,[],r=>{const f=r.fields.find(x=>x.key.endsWith('.cross_contact')&&x.key.includes(r.components[0].name));if(f)Object.assign(f,{raw:null,value:null,status:'not_applicable',status_label:'해당 없음',usable:true});});
 assert.equal(p.components[0].cross_contact?.status,'not_applicable');
 assert.equal(unresolved(p).length,1);
});
test('모순되는 상태와 등록값은 삭제·무시하지 않고 확인 필요로 알린다(등록 알레르기는 직접 함유에 그대로 남는다)',()=>{
 for(const c of ['fr','sg']){
  const na=allergen_summary(one('not_applicable',['갑각류']),c,null);
  assert.ok(na.direct.some(g=>g.group==='crustacean'&&g.sources.length===1),'등록값 유지');
  assert.ok(na.issues.some(x=>x.includes('불일치')),na.issues.join('|'));
  assert.equal(na.unresolved.length,0,'합의대로 not_applicable은 의심 해제(등록값은 별도 확인 문구로 알림)');
  const nc=allergen_summary(one('needs_check',['갑각류']),c,null);
  assert.ok(nc.direct.some(g=>g.group==='crustacean'));assert.ok(nc.issues.some(x=>x.includes('확정 불가')));
  const un=allergen_summary(one('weird',['갑각류']),c,null);assert.ok(un.issues.some(x=>x.includes('알 수 없는 값')));
 }
});
test('confirmed여도 등록 알레르기가 라벨에서 빠지면 기존 누락 차단이 작동한다(FR·SG × 개별포장·외박스)',()=>{
 for(const [c,k] of COMBOS){
  const p=one('confirmed',['갑각류']);
  const omitted=gate(p,c,c==='fr'?'Contient : sésame.':'No allergens.');
  assert.ok(omitted.some(b=>b.id==='allergen_omitted'),`${c}/${k} 누락 차단`);
  assert.ok(!omitted.some(b=>b.id==='allergen_suspected'),'의심은 해소됨');
  const ok=gate(p,c,c==='fr'?'Contient : crustacés, sésame.':'Contains crustacean.');
  assert.ok(!ok.some(b=>b.id==='allergen_omitted'),`${c}/${k} 표시하면 통과: ${JSON.stringify(ok.map(b=>b.id))}`);
 }
});
test('미해결 의심은 최종 저장만 막고 임시저장은 막지 않는다 / 해소되면 차단 없음(FR·SG × 개별포장·외박스)',()=>{
 for(const [c] of COMBOS){
  assert.ok(gate(one('needs_check',[]),c,'May contain shrimp.').some(b=>b.id==='allergen_suspected'));
  assert.ok(!gate(one('confirmed',[]),c,'May contain shrimp.').some(b=>b.id==='allergen_suspected'));
 }
 const ws=readFileSync(new URL('../components/label_workspace.tsx',import.meta.url),'utf8');
 assert.ok(/disabled=\{!can_save\|\|!output\|\|blocked\|\|stale\|\|source_conflicts\.length>0\}/.test(ws),'임시저장 버튼은 최종 차단과 무관(12/9 52: 원자료 변경 충돌 줄 확인 전에는 저장 자체를 막음)');
 assert.ok(/disabled=\{!can_save\|\|!output\|\|blocked\|\|stale\|\|source_conflicts\.length>0\|\|final_blocked\}/.test(ws),'최종 저장만 final_blocked 적용');
});
test('구성품 원재료 미확인은 allergen_status 의심 해제와 별도 원자료 검증이다: 합의대로 confirmed면 의심은 풀리고, 구성품 미확인은 기존 "원재료 확인 필요"로 따로 막힌다. 확인 상태가 바뀌면 재평가된다',()=>{
 const make=(st)=>solo([ing('건새우','Dried shrimp',[],[],'confirmed')],r=>{const f=r.fields.find(x=>x.key.endsWith('.ingredients')&&x.key.includes(r.components[0].name));Object.assign(f,{status:st,status_label:st==='confirmed'?'확인됨':'확인 필요',usable:st==='confirmed'});});
 const bad=make('needs_check'),good=make('confirmed');
 assert.equal(bad.components[0].ingredients_confirmed,false);assert.equal(good.components[0].ingredients_confirmed,true);
 assert.equal(unresolved(bad).length,0,'allergen_status만으로 판정(추가 조건 없음)');
 assert.ok(bad.review_reasons.includes(`${bad.components[0].name}: 원재료 확인 필요`),'구성품 미확인은 별도 검증으로 남는다');
 assert.ok(!good.review_reasons.includes(`${good.components[0].name}: 원재료 확인 필요`));
 // 상태가 바뀌면 재평가: needs_check → confirmed
 assert.equal(unresolved(one('needs_check')).length,1);assert.equal(unresolved(one('confirmed')).length,0);
});
test('원자료 변경 감지: 원재료 allergen_status가 바뀌면 source_signature가 달라진다(직접 고친 초안 보호)',()=>{
 const a=one('needs_check'),b=one('confirmed'),c=one(undefined),d=one(undefined);
 assert.notEqual(source_signature(a),source_signature(b));assert.notEqual(source_signature(c),source_signature(a));assert.equal(source_signature(c),source_signature(d));
 // 필드가 없던 기존 응답의 서명은 기존 방식 그대로(필드를 만들어 넣지 않음)
 assert.ok(!JSON.stringify(c.source.components[0].ingredients).includes('allergen_status'));
});
test('화면 의심과 최종 저장 차단은 개수뿐 아니라 구성품·원재료 경로·분류 단위로 일치한다(FR·SG, AI 후보·등록이 있어도)',()=>{
 for(const c of ['fr','sg']){
  const p=solo([ing('건어묵','Dried fish cake',['어류'],[],undefined),ing('복합','Mix',[],[ing('건새우','Dried shrimp',['갑각류'],[],null)],'needs_check'),ing('새우젓','Salted shrimp',[],[],'confirmed')]);
  const s=allergen_summary(p,c,null);
  assert.deepEqual([...s.suspicions].sort(),[...s.unresolved].sort(),'같은 목록');
  assert.equal(s.unresolved.length,2);assert.ok(s.unresolved.some(x=>x.includes('건어묵'))&&s.unresolved.some(x=>x.includes('건새우')));assert.ok(!s.unresolved.some(x=>x.includes('새우젓')));
  assert.ok(s.unresolved.every(x=>x.includes(p.components[0].name)),'구성품 이름 포함');
 }
});
