// 12/10 유정현 PR #40 검토표(b441002) 1~5·7번 재현·수정 회귀 테스트. 6번(FR 열량 환산)·8번(교차접촉 시설 문구)은 협의 사항이라 변경하지 않았다.
// 모의 제품·모의 AI 응답·모의 DB만 사용. ★ 실제 AI·운영 DB·브라우저는 검증하지 않았다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_note_request,build_ai_request,validate_ai_response,meaning_problems} from '../services/ai_translation.ts';
import {edit_note_typed,apply_note_translation} from '../services/precaution_note.ts';
import {is_unknown_value,country_code_exact} from '../services/ai_checks.ts';
import {initial_production,ensure_ids,snapshot_on_switch,carry_production} from '../services/workspace_state.ts';
import {lot_omission_problem} from '../services/label_output.ts';
import {create_home_bridge} from '../home_work_items.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {summary_of} from '../services/work_repository.ts';
import {shared_link_of} from '../services/save_session.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info,demo_product} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const sql=readFileSync(new URL('../../../../supabase/migrations/20261209000300_label_works_team_share.sql',import.meta.url),'utf8');
function product(settings={}){
 const d=JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
 d.components=[d.components[0]];d.fields=d.fields.filter(f=>!f.component||f.component===d.components[0].name);
 const o=d.components[0].ingredients[0];d.components[0].ingredients=[{...o,name:'쌀',name_en:'Rice',allergens:[],allergen_status:'confirmed',children:[]}];
 const set=(key,value)=>{let f=d.fields.find(x=>x.key===key);if(!f){f={key,scope:'product',component:null,field:key.split('.').pop(),label:key};d.fields.push(f);}Object.assign(f,{raw:value,value,status:'confirmed',status_label:'확인됨',usable:true});};
 set('component.'+d.components[0].name+'.ingredients','쌀');
 for(const [k,v] of Object.entries(settings))set(k,v);
 d.summary={...d.summary,total:d.fields.length,usable:d.fields.filter(f=>f.usable).length,needs_check:d.fields.filter(f=>f.status==='needs_check').length,missing:d.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};
 return map_product(validate_product(d));
}
const fill=(p,c='sg')=>fill_from_product(p,generate_draft(p,c,'unit'));
const row=(d,k)=>d.rows.find(r=>r.key===k);

// ───── 1. 금지한 동작이 뒤바뀐 번역 ─────
const original='Do not eat the oxygen absorber; remove it. Keep the pouch closed.';
const proper='Ne mangez pas l’absorbeur d’oxygène ; retirez-le. Gardez le sachet fermé.';
const reversed='Mangez l’absorbeur d’oxygène ; ne le retirez pas. Gardez le sachet fermé.';
const applied=(target,back)=>{const v=validate_ai_response(build_note_request('fr',original),{texts:[{id:'precaution',text:target,back_ko:back,uncertain:false,note:''}],components:[]},'offline');
 return {v,result:row(apply_note_translation(edit_note_typed(fill(product(),'fr'),original),v.texts[0],'offline'),'precaution')};};
test('1 FR 주의 문구: 금지한 동작이 뒤바뀐 번역은 경고·원문 보존, 정상 번역은 통과하고 초안에 적용된다',()=>{
 const bad=applied(reversed,'탈산소제를 먹고 빼지 마세요. 봉투는 닫아 두세요.');
 assert.ok(bad.v.texts[0].conflict&&bad.v.problems.length>0,'경고');assert.notEqual(bad.result.text,reversed,'초안에 반대 문구를 적용하지 않음');
 const ok=applied(proper,'탈산소제를 먹지 말고 빼세요. 봉투는 닫아 두세요.');
 assert.equal(ok.v.texts[0].conflict,false);assert.equal(ok.result.text,proper);
});
test('1 절 순서가 바뀐 정상 번역은 금지 동작이 같으면 통과, 동작을 특정할 수 없으면 차단(기존 안전장치 유지: 부정 누락·추가·문장 간 이동)',()=>{
 const src_en='Consume immediately after opening. Do not eat the oxygen absorber packed with the rice cakes; remove it before cooking.';
 assert.deepEqual(meaning_problems(src_en,'Consommer immédiatement après ouverture. Retirer l’absorbeur d’oxygène avant la cuisson ; ne pas le manger.','fr'),[],'동작 일치(먹다)');
 assert.ok(meaning_problems('Do not frobnicate it; remove it.','Frobniquez ; ne le retirez pas.','fr').length>0,'사전에 없는 동작이 섞이면 차단');
 assert.ok(meaning_problems('Do not open.','Ouvrir.','fr').some(x=>x.includes('부정')));
 assert.ok(meaning_problems('Open and heat.','Ouvrir et ne pas chauffer.','fr').some(x=>x.includes('부정')));
 assert.ok(meaning_problems('열지 마세요. 가열하세요.','Ouvrir. Ne pas chauffer.','fr').some(x=>x.includes('절별')));
});
// ───── 2. 실제 지시 문장은 지우지 않는다 ─────
test('2 단독 상태값("미확인"·"공급사 미확인")만 거르고, "미확인"이 들어간 실제 지시 문장은 남겨 번역 요청에 넣는다(SG·FR)',()=>{
 for(const v of ['미확인','모름','공급사 미확인','확인 중','불명 상태','Unknown'])assert.equal(is_unknown_value(v),true,v);
 const sentence='알레르기 성분이 미확인된 경우 섭취하지 마세요.';assert.equal(is_unknown_value(sentence),false);
 for(const c of ['sg','fr']){
  const p=product({'product.caution_en':sentence});
  assert.ok(row(fill(p,c),'precaution').text.includes(sentence)||build_ai_request(p,c).texts.some(t=>t.id==='precaution'&&t.source===sentence),c);
  assert.ok(build_ai_request(p,c).texts.some(t=>t.id==='precaution'&&t.source===sentence),`${c} 번역 요청에 포함`);
  assert.ok(!build_ai_request(product({'product.caution_en':'미확인'}),c).texts.some(t=>t.id==='precaution'),'상태값만 있으면 요청에 없음');
 }
});
// ───── 3. 완제품 제조국: 이름 전체가 맞을 때만 치환 ─────
test('3 완제품 제조국: North Korea·French Polynesia·American Samoa 등은 다른 나라로 바꾸지 않고 원문 보존·확인 요청, 정상 이름은 그대로 현지어로 바뀐다',()=>{
 for(const bad of ['North Korea',"Democratic People's Republic of Korea",'French Polynesia','American Samoa','중국산 아님']){
  for(const c of ['sg','fr']){const o=row(fill(product({'product.finished_country':bad}),c),'origin');assert.equal(o.status,'pending',`${bad} ${c}`);assert.equal(o.text,bad);assert.equal(o.source_fill.translate,true);}
 }
 for(const [v,fr,sg] of [['Republic of Korea','Corée du Sud','Republic of Korea'],['the United States of America','États-Unis','United States'],['대한민국','Corée du Sud','Republic of Korea'],['France','France','France']]){
  assert.equal(row(fill(product({'product.finished_country':v}),'fr'),'origin').text,fr,v);assert.equal(row(fill(product({'product.finished_country':v}),'sg'),'origin').text,sg,v);
 }
 assert.equal(country_code_exact('North Korea'),null);assert.equal(country_code_exact('Korea'),'KR');
});
// ───── 4. 포장별 LOT 실물 확인 ─────
test('4 SG: 개별포장의 "LOT 식별 표시 인쇄" 확인은 외박스로 이어받지 않고 새로 받는다(생산분·날짜는 이어받음)',()=>{
 const product0={source:{item_id:'fixture'},date_type:'소비기한'};
 const unit={...ensure_ids(initial_production(product0,'sg','unit'),s=>s+'-fixture'),output_checks:{sg_lot_printed:true}};
 const outer=snapshot_on_switch({unit},{},'unit','outer','outer').outer;
 // 2026-12-13: 확인 위치가 라벨 LOT 줄 [확인](output_checks.sg_lot_printed)으로 바뀌었고, 포장별 확인(pack_specific_checks)이라 여전히 이어받지 않는다.
 assert.equal(outer.output_checks?.sg_lot_printed,undefined);assert.equal(outer.batch_id,unit.batch_id,'생산분 식별자는 이어받음');assert.equal(carry_production(unit,'outer').output_checks?.sg_lot_printed,undefined);
 assert.equal(lot_omission_problem(product0,'sg',unit,'2026-12-10'),null);
 assert.ok(lot_omission_problem(product0,'sg',outer,'2026-12-10'),'외박스는 별도 확인 전까지 경고');
 assert.equal(lot_omission_problem(product0,'sg',{...outer,output_checks:{sg_lot_printed:true}},'2026-12-10'),null,'외박스에서 직접 확인하면 해소');
});
// ───── 5. 팀원에서 해제된 계정의 기존 공유 결과 ─────
test('5 SQL·모의 DB: 임시저장은 본인 규칙, 결과 저장본은 작성자 본인도 "현재 팀원"일 때만 조회·삭제(팀원 해제 후 접근 불가), 팀원끼리 다른 작성자의 결과 수정·삭제는 유지',async()=>{
 assert.ok(sql.includes("using (owner_id = auth.uid() and state = 'temp')")&&!/for select[^;]*using \(owner_id = auth\.uid\(\)\);/.test(sql)&&!/for delete[^;]*using \(owner_id = auth\.uid\(\)\);/.test(sql));
 const db=create_fake_db(),author=supabase_work_repository(db.client('author'),'author'),mate=supabase_work_repository(db.client('mate'),'mate');
 const a=ctx(demo_product(),'sg','unit'),out=t=>a.output(edit_draft(a.original,'precaution',t)),now=new Date('2026-12-10T01:00:00Z'),fin={...info,reviewer:'T'};
 const f=await author.save('final',fin,a.original,out('shared'),now,undefined,null),t=await author.save('temp',info,a.original,out('mine'),now,undefined,null);
 assert.ok(f.ok&&t.ok);
 db.set_non_member('author');   // 팀원에서 해제
 const list=await author.list();assert.deepEqual(list.map(w=>w.state),['temp'],'해제된 작성자는 자기 결과 저장본도 못 봄 · 임시저장은 개인 규칙대로 봄');
 await assert.rejects(author.open(f.work.id),/찾을 수 없습니다/);assert.equal(await author.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:1}),false);assert.equal(db.label_works.some(w=>w.id===f.work.id),true,'지워지지 않음');
 assert.ok(await author.open(t.work.id),'본인 임시저장은 열림');
 // 현재 팀원끼리는 다른 작성자의 결과를 수정·삭제할 수 있다(합의 유지)
 const shared=await mate.open(f.work.id);const u=await mate.save('final',fin,a.original,out('edited'),now,undefined,null,shared_link_of(shared));assert.ok(u.ok);assert.equal(u.work.id,f.work.id);
 assert.equal(await mate.remove(f.work.id,{key:f.work.saved.key,state:'final',revision:2}),true);
});
// ───── 7. HOME 임시저장 목록 ─────
test('7 HOME: 결과 저장본을 수정해도 내 임시저장은 DB에 남으므로 HOME 임시저장 목록에서 빠지지 않는다(새 결과 저장은 기존대로 뺌)',async()=>{
 const db=create_fake_db(),author=supabase_work_repository(db.client('author'),'author'),client=db.client('editor'),editor=supabase_work_repository(client,'editor');
 const a=ctx(demo_product(),'sg','unit'),out=t=>a.output(edit_draft(a.original,'precaution',t)),now=new Date('2026-12-10T01:00:00Z'),fin={...info,reviewer:'T'};
 const prior=await author.save('final',fin,a.original,out('Original'),now,undefined,null),temp=await editor.save('temp',info,a.original,out('Pending'),now,undefined,null);
 const bridge=create_home_bridge({is_browser:()=>true,db_configured:()=>true,local_items:()=>[],get_client:async()=>client,list_in_progress:()=>editor.list_in_progress()});
 assert.equal((await bridge.refresh()).length,1);
 const shared=await editor.open(prior.work.id),res=await editor.save('final',fin,a.original,out('Revised'),now,undefined,null,shared_link_of(shared));assert.ok(res.ok);
 // 화면(label_workspace)은 결과 저장본 수정이면 bridge.saved를 부르지 않는다(소스 검사) → 목록 유지
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes("if(account.mode==='db'&&!updates_shared){try{home_work_saved("));
 assert.equal(bridge.list().length,1,'목록 유지');assert.equal((await bridge.refresh()).length,1,'재조회와 일치');assert.equal((await editor.open_temp_by_key(a.original.key)).id,temp.work.id,'DB 임시저장 유실 없음');
 // 화면이 호출했더라도 결과 저장본 수정(revision 2 이상)은 HOME 임시저장 목록을 바꾸지 않는다(검토표 재현 스크립트와 같은 호출)
 bridge.saved('editor',summary_of(res.work));assert.equal(bridge.list().length,1);
 // 새 결과 저장(revision 1)은 임시저장이 정리되므로 HOME에서 뺀다
 bridge.saved('editor',summary_of({...res.work,id:'new-final',revision:1}));assert.equal(bridge.list().length,0);
});

// 12/10 라벨 검토 결과 문구: 문제·조치 중심 개조식. 법령 근거는 짧게 별도 표기하고 국가 구분은 유지한다.
import { lot_omission_problem as lot_problem_ko } from '../services/label_output.ts';
test('라벨 검토 결과 LOT 사유: 개조식 + 국가별 법령 근거, 분류(lot)는 유지', async () => {
  const { production_area } = await import('../services/review_display.ts');
  for (const [c, basis] of [['fr', '프랑스 Directive 2011/91/EU'], ['sg', '싱가포르 식품규정']]) {
    const p = lot_problem_ko({ fields: [] }, c, { lot_enabled: false }, '2026-12-10');
    assert.ok(p, c + ' 사유 없음');
    assert.ok(p.startsWith('LOT 번호 미입력: '), p);
    assert.ok(p.includes(basis), p);
    assert.equal(production_area(p), 'lot');
  }
});

// 12/10 실제 팀 제품 검증: 직접 함유와 교차접촉의 같은 알레르기 중복은 참고로만 알리고 자동 변경하지 않는다.
// @ts-expect-error -- 확장자 명시
import { duplicate_cross_groups } from '../services/ai_translation.ts';
test('직접 함유·교차접촉 같은 알레르기(대두) 중복: 참고 목록만 만들고 원본은 바꾸지 않는다', () => {
  const summary = { direct: [{ group: 'soy', listed: true, sources: [] }], cross: [{ ref: 'c1', component: 'A', kind: 'may_contain', groups: ['soy', 'gluten'], text: null, source: '대두, 밀' }] };
  const before = JSON.stringify(summary);
  assert.deepEqual(duplicate_cross_groups(summary), ['soy']);
  assert.equal(JSON.stringify(summary), before, '입력 변경 없음');
  assert.deepEqual(duplicate_cross_groups({ direct: [], cross: summary.cross }), []);
  assert.deepEqual(duplicate_cross_groups({ direct: summary.direct, cross: [] }), []);
});
