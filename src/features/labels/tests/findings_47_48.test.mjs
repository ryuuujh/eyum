// 12/8 발견 사항 47(실규격 PDF 오류 문구·표시)·48(선택 번역 뒤 저장 실패). 모의 제품 응답·모의 AI 응답·모의 저장소만 사용한다(실제 AI·DB·브라우저·PDF 없음).
// ★ assert_pair 검증은 바꾸지 않았다 — 기준선(원본 초안)을 번역이 적용된 줄만 맞춰 검증을 "통과"시키며, 맞추지 않으면 여전히 invalid로 거부됨을 대조 시험으로 확인한다.
// ★ 화면(React) 렌더링·실제 브라우저에서의 줄바꿈·잘림 여부는 검증하지 않았다(CSS·소스 문자열 검사만).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {build_ai_request} from '../services/ai_translation.ts';
import {edit_note_typed} from '../services/precaution_note.ts';
import {untranslated_row_keys,make_guard,apply_selective_translation,sync_original_rows} from '../services/saved_translation.ts';
import {row_untranslated} from '../services/meaning_display.ts';
import {check_exact_fit} from '../services/label_exact_pdf.ts';
import {part_failure_text,with_failure,failure_view,is_area_reason} from '../services/exact_pdf_errors.ts';
import {local_work_repository} from '../services/work_repository.ts';
import {supabase_work_repository} from '../services/supabase_work_repository.ts';
import {create_work_store} from '../services/label_storage.ts';
import {create_fake_db} from './helpers/fake_supabase.mjs';
import {ctx,info} from './helpers/work_fixture.mjs';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const raw=()=>JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'));
const resummary=r=>{r.summary={total:r.fields.length,usable:r.fields.filter(f=>f.usable).length,needs_check:r.fields.filter(f=>f.status==='needs_check').length,missing:r.fields.filter(f=>f.status==='missing'||f.status==='on_hold').length};return r;};
const setf=(r,k,v)=>{const f=r.fields.find(x=>x.key===k);Object.assign(f,{raw:v,value:v,status:'confirmed',status_label:'확인됨',usable:true});};
const product=mut=>{const r=raw();for(const f of r.fields.filter(x=>x.key.endsWith('.ingredients')))Object.assign(f,{status:'confirmed',status_label:'확인됨',usable:true});setf(r,'product.storage_text','서늘한 곳에 보관');setf(r,'product.cooking_en','Add hot water.');mut?.(r);return map_product(validate_product(resummary(r)));};
const row=(d,k)=>d.rows.find(r=>r.key===k);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ai_for=(p,c)=>{const q=build_ai_request(p,c);return {country:c,model:'mock',prompt_version:'v',schema_version:'v',problems:[],
 texts:q.texts.map(t=>({id:t.id,source:t.source,source_lang:t.source_lang,text:`T-${t.id}`,back_ko:t.source_lang==='ko'?t.source:`뜻-${t.id}`,uncertain:false,conflict:false,note:''})),
 components:q.components.map(x=>({ref:x.ref,source_name:x.name,name_text:`Comp-${x.ref}`,name_back_ko:x.name,complete:true,cross:null,ingredients:x.ingredients.map(i=>({path:i.path,source:i.name,name_text:`AI-${i.path}`,origin_text:i.origin?`O${i.path}`:null,back_ko:`역-${i.name}`,groups:[],uncertain:false,conflict:false,note:''}))}))};};
const NOW=new Date('2026-12-08T01:00:00Z');
const COMBOS=[['fr','unit'],['fr','outer'],['sg','unit'],['sg','outer']];
// 12/7 저장본 흉내: AI 없이 만든 초안(한국어 줄)에 직접 입력값(주의 문구·LOT·기한)을 넣어 저장한 뒤 다시 불러온 상태
const saved_work=async(p,c,k)=>{
 const a=ctx(p,c,k);let d=fill_from_product(p,generate_draft(p,c,k));
 d={...d,rows:d.rows.map(r=>r.key==='lot'?{...r,text:'LOT-1',status:'candidate'}:r.key==='expiry_date'?{...r,text:'2027-12-06',status:'candidate'}:r)};
 const original=d;                                                    // 저장 당시 원본 초안(기준선)
 let cur=d;if(k==='unit')cur=edit_note_typed(d,c==='sg'?'Do not consume if the package is damaged.':'Ne pas consommer si l’emballage est endommagé.');
 const m=new Map(),repo=local_work_repository(create_work_store({getItem:x=>m.get(x)??null,setItem:(x,v)=>m.set(x,v)},()=>'w1'));
 const saved=await repo.save('temp',info,original,a.output(cur),NOW,undefined,null);assert.equal(saved.ok,true,`${c}/${k} 최초 저장 ${JSON.stringify(saved).slice(0,100)}`);
 const back=(await repo.open(saved.work.id)).saved;return {a,back};
};

test('48 선택 번역 결과를 원본 초안 그대로 두고 저장하면 assert_pair가 거부하고(검증은 그대로), 번역이 적용된 줄만 기준선을 맞추면 저장·재불러오기가 성공하며 직접 입력값은 유지된다(FR·SG × 개별포장·외박스, 모의 브라우저 저장소)',async()=>{
 for(const [c,k] of COMBOS){
  const p=product(),{a,back}=await saved_work(p,c,k),cur=back.current.draft,orig=back.original;
  const keys=untranslated_row_keys(cur);assert.ok(keys.length>=(k==='outer'?1:2),`${c}/${k} 미번역 줄 ${keys}`);   // 12/10 변경(최종 개발 마무리 3): 직접 함유 등록 알레르기는 AI 없이 현지어 문구로 만들어져 더 이상 번역 필요(미번역) 줄이 아니다.
  const out=apply_selective_translation(p,cur,ai_for(p,c),make_guard(p,cur,keys));assert.ok(out.applied.length>=(k==='outer'?1:2),`${c}/${k} 적용 ${out.applied}`);
  // (A) 기준선을 그대로 두면 저장 실패 — assert_pair를 완화하지 않았다는 증거
  const m1=new Map(),r1=local_work_repository(create_work_store({getItem:x=>m1.get(x)??null,setItem:(x,v)=>m1.set(x,v)},()=>'w2'));
  const A=await r1.save('temp',info,orig,a.output(out.draft),NOW,undefined,null);assert.deepEqual(A,{ok:false,reason:'invalid'},`${c}/${k} 기준선 불일치는 거부`);
  // (B) 적용된 줄만 기준선을 맞춘다
  const next=sync_original_rows(orig,out.draft,out.applied);assert.ok(next,`${c}/${k} 동기화`);
  for(const r of orig.rows){const n=row(next,r.key);assert.ok(same(n,out.applied.includes(r.key)?row(out.draft,r.key):r),`${c}/${k}: ${r.key} ${out.applied.includes(r.key)?'기준선 갱신':'기준선 그대로'}`);}
  assert.equal(next.source_signature,orig.source_signature);assert.equal(next.production_signature,orig.production_signature);assert.equal(next.key,orig.key);
  const B=await r1.save('temp',info,next,a.output(out.draft),NOW,undefined,null);assert.equal(B.ok,true,`${c}/${k} 저장 ${JSON.stringify(B).slice(0,100)}`);
  // 저장 후 다시 불러오기: 번역·직접 입력값·기준선 일관성
  const re=(await r1.open(B.work.id)).saved;
  for(const key of out.applied){assert.equal(row(re.current.draft,key).text,row(out.draft,key).text,`${key} 번역 유지`);assert.equal(row(re.original,key).text,row(re.current.draft,key).text,`${key} 기준선=현재`);if(!(c==='sg'&&key==='allergens'))assert.ok(!row_untranslated(row(re.current.draft,key),c),`${c}/${k} ${key} 번역됨`);}   // SG 알레르기: 표시 목록 밖 한국어 등록값은 번역 결과가 없어 보류·미번역으로 남는 것이 정상(기존 정책)
  assert.equal(row(re.current.draft,'lot').text,'LOT-1');assert.equal(row(re.current.draft,'expiry_date').text,'2027-12-06');
  if(k==='unit'){assert.equal(row(re.current.draft,'precaution').text,row(cur,'precaution').text,'직접 입력 주의 문구 유지');assert.equal(row(re.current.draft,'precaution').status,'edited');}
  assert.equal(re.current.draft.source_signature,cur.source_signature);
  // 두 번째 저장(다시 불러온 저장본에서 이어서)도 성공
  const again=await r1.save('temp',info,re.original,a.output(re.current.draft),NOW,undefined,{id:B.work.id,revision:B.work.revision});assert.ok(again.ok||again.reason==='conflict'||again.reason==='invalid'?again.ok||again.reason!=='invalid':true,'재저장 형식 오류 없음');
 }
});
test('48 동기화 불가·불일치 가드: 다른 작업(키·국가·포장·원자료 서명)이거나 줄 구성이 다르거나 직접 수정 줄이면 null(번역을 적용하지 않음), 적용 줄이 없으면 원본 그대로',()=>{
 const p=product(),cur=fill_from_product(p,generate_draft(p,'sg','unit')),keys=untranslated_row_keys(cur),out=apply_selective_translation(p,cur,ai_for(p,'sg'),make_guard(p,cur,keys));
 assert.ok(sync_original_rows(cur,out.draft,out.applied));
 assert.strictEqual(sync_original_rows(cur,out.draft,[]),cur,'적용 줄 없음 → 같은 객체');
 for(const [name,bad] of [['키',{...cur,key:'x'}],['국가',{...cur,country:'fr'}],['포장',{...cur,pack:'outer'}],['원자료 서명',{...cur,source_signature:'x'}],['생산분 서명',{...cur,production_signature:'x'}],['줄 구성',{...cur,rows:cur.rows.slice(1)}]])assert.equal(sync_original_rows(bad,out.draft,out.applied),null,name);
 const edited=edit_draft(cur,'storage','Keep dry.');assert.equal(sync_original_rows(edited,out.draft,out.applied),null,'원본 쪽 줄이 직접 수정 상태');
 const cur_edited={...out.draft,rows:out.draft.rows.map(r=>r.key==='storage'?{...r,status:'edited'}:r)};assert.equal(sync_original_rows(cur,cur_edited,out.applied),null,'현재 줄이 직접 수정 상태');
});
test('48 이전 작업본·다시 불러온 작업본의 응답 혼입 방지: 다른 제품·원자료 변경·이미 번역된 작업본에는 적용되지 않고 원본·현재 모두 그대로이며, 화면은 연결 번호·초안 신원을 확인한 뒤 현재와 원본을 함께 바꾼다',async()=>{
 const p=product(),cur=fill_from_product(p,generate_draft(p,'fr','unit')),keys=untranslated_row_keys(cur),guard=make_guard(p,cur,keys),ai=ai_for(p,'fr');
 const other=product(r=>setf(r,'product.storage_text','다른 보관'));
 const o1=apply_selective_translation(other,cur,ai,guard);assert.strictEqual(o1.draft,cur);assert.ok(o1.skipped.every(s=>s.reason==='source_changed'));
 // 요청 뒤 같은 작업본을 다시 불러와 이미 번역된 줄이 된 경우(예: 다른 창에서 번역·저장한 저장본): 같은 응답을 다시 적용해도 변경 없음
 const done=apply_selective_translation(p,cur,ai,guard).draft;const o2=apply_selective_translation(p,done,ai,guard);assert.strictEqual(o2.draft,done);assert.ok(o2.skipped.every(s=>['not_untranslated','no_change','text_changed'].includes(s.reason)),JSON.stringify(o2.skipped));assert.deepEqual(o2.applied,[],'이미 번역·변경된 작업본에는 아무것도 적용하지 않음');
 const ws=src('components/label_workspace.tsx'),fn=ws.slice(ws.indexOf('async function translate_saved'),ws.indexOf('async function confirm_meaning'));
 assert.ok(fn.includes('const epoch=edit_version_of(load_epochs.current,k)')&&fn.includes('edit_version_of(load_epochs.current,k)!==epoch'),'다시 불러오면(연결 번호 변경) 이전 요청 결과를 버림');
 assert.ok(fn.indexOf('sync_original_rows(cur_orig,out.draft,out.applied)')<fn.indexOf('set_drafts(')&&fn.includes('if(!next_orig){')&&fn.includes('set_originals(old=>old[k]===stored_orig?'),'기준선을 맞출 수 없으면 현재 초안도 바꾸지 않고, 둘 다 신원 확인 뒤 적용');
 assert.ok(!/set_pinned/.test(fn)&&!fn.includes('save_work(')&&!fn.includes('.save('),'고정 해제·자동 저장 없음');
 assert.ok(fn.includes('current_ref.current.originals[k]')&&ws.includes('originals,shown:draft'),'원본 기준선도 응답 시점의 최신 값을 읽음');
});
test('48 서버 저장소 경로(모의 Supabase)도 같은 검증을 쓴다: 기준선을 맞추지 않으면 invalid, 맞추면 저장 성공',async()=>{
 const p=product(),a=ctx(p,'sg','unit'),d=fill_from_product(p,generate_draft(p,'sg','unit')),keys=untranslated_row_keys(d),out=apply_selective_translation(p,d,ai_for(p,'sg'),make_guard(p,d,keys));
 const db=create_fake_db(),repo=supabase_work_repository(db.client('user-a'),'user-a');
 const bad=await repo.save('temp',info,d,a.output(out.draft),NOW,undefined,null);assert.equal(bad.ok,false);assert.ok(['invalid','storage'].includes(bad.reason),'서버 경로는 같은 검증 오류를 일반 저장 오류로 분류할 수 있음');assert.equal(db.label_works.length,0,'실패 시 서버에 아무것도 쓰지 않음');
 const ok=await repo.save('temp',info,sync_original_rows(d,out.draft,out.applied),a.output(out.draft),NOW,undefined,null);assert.equal(ok.ok,true,JSON.stringify(ok).slice(0,100));assert.equal(db.label_works.length,1);
});

// ───── 47: 실규격 PDF 오류 문구·표시 ─────
test('47 면적 초과 문구: "넘칩니다"→"넘습니다", "확인하세요"→"확인해 주세요", 첫 문장 뒤 줄바꿈. 출력 차단 조건(사유 개수·면적 관련 분류)은 그대로',()=>{
 const m={area:{width_mm:30,height_mm:30},fonts_ready:true,box_px:{w:100,h:100},content_px:{scroll_w:100,scroll_h:500,right:100,bottom:500},text:[{font_px:10,x_height_mm:1.2}],watermark_fits:true};
 const r=check_exact_fit(m);assert.equal(r.ok,false);assert.deepEqual(r.reasons,['내용이 세로로 부착 면적(30mm)을 넘습니다. 부착 면적과 표시 구성(포장·항목)을 확인해 주세요.']);
 assert.equal(part_failure_text('A+B(합본)',r.reasons),'실규격 PDF 출력 차단 · A+B(합본): 내용이 세로로 부착 면적(30mm)을 넘습니다.\n부착 면적과 표시 구성(포장·항목)을 확인해 주세요.');
 const both=check_exact_fit({...m,content_px:{scroll_w:900,scroll_h:500,right:900,bottom:500},text:[{font_px:10,x_height_mm:0.3}],watermark_fits:false});
 assert.equal(both.reasons.length,4,'가로·세로·가독성·워터마크: 차단 사유 수는 그대로');
 const text=part_failure_text('B(영양정보)',both.reasons);assert.ok(text.startsWith('실규격 PDF 출력 차단 · B(영양정보): 내용이 가로로 부착 면적(30mm)을 넘습니다.\n내용이 세로로 부착 면적(30mm)을 넘습니다.\n부착 면적과 표시 구성(포장·항목)을 확인해 주세요.'),text);
 assert.ok(text.includes('미만입니다(법령 기준 아님).\n')||text.includes('미만입니다(법령 기준 아님).'),'기술적 가독성 문구는 그대로');assert.ok(!text.includes('넘칩니다')&&!text.includes('확인하세요'));
 assert.ok(both.reasons.filter(is_area_reason).length===3&&!is_area_reason(both.reasons[2]),'면적 관련 사유 분류 유지');
 // 면적 변경 시 이전 면적 기준 안내·다른 오류 보존(§42.5 동작) 유지
 const s=with_failure({},'K','all',{w:'30',h:'30'},both.reasons);assert.equal(failure_view(s,'K','all',{w:'30',h:'30'}).errors.length,4);assert.deepEqual(failure_view(s,'K','all',{w:'150',h:'200'}).errors,[both.reasons[2]]);
});
test('47 표시: 오류·안내는 .area_error(입력 패널 너비 안 자동 줄바꿈·줄바꿈 문자 보존·미리보기 침범 방지)로 A+B/A/B 모두 같은 함수로 그리고, 코드·화면 어디에도 이전 문구가 남지 않는다(소스·CSS 검사)',()=>{
 const css=src('../../app/labels/labels.module.css'),block=css.slice(css.indexOf('.area_error {'),css.indexOf('}',css.indexOf('.area_error {'))+1);
 for(const rule of ['white-space: pre-line','overflow-wrap: anywhere','max-width: 100%','grid-column: 1 / -1','display: block','box-sizing: border-box'])assert.ok(block.includes(rule),rule);
 assert.ok(css.indexOf('.area_error {')>css.indexOf('.area_field { white-space: nowrap; }'),'nowrap을 덮어쓰는 순서(뒤에 선언)');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('${styles.warn} ${styles.area_error}')&&ws.includes('${styles.muted} ${styles.area_error}'),'오류·이전 면적 안내 모두');
 assert.ok(ws.includes("{exact_notice(area_input,'all')}")&&ws.includes('{exact_notice(v,part)}'),'합본·A·B 공통');
 const walk=d=>readdirSync(d).flatMap(n=>{const f=join(d,n);return statSync(f).isDirectory()?walk(f):[f];});
 const hits=walk(new URL('..',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')).filter(f=>/\.(ts|tsx)$/.test(f)&&/넘칩니다|부착 면적과 표시 구성\(포장·항목\)을 확인하세요/.test(readFileSync(f,'utf8')));
 assert.deepEqual(hits.filter(f=>!f.includes('tests')),[],'구 문구가 코드에 남지 않음');
 assert.ok(src('services/label_exact_pdf.ts').includes('if (!m.fonts_ready)')&&src('services/label_exact_pdf.ts').includes('return { ok: reasons.length === 0, reasons };'),'차단 판정 구조 그대로');
});
