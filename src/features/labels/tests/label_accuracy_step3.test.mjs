// 2026-12-10 최유진: 라벨 정확도 3단계 — 실제 부착용 PDF 출력 경로와 담당자 공식 원문 확인 기록(자동 법령 조회 대체).
// 순수 함수(law_confirm·actual_print_gate)와 화면 연결(소스 검사)만 본다. 실제 인쇄 창·팀 DB는 쓰지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rules_baseline,law_confirm_valid_days,law_confirm_sources,law_confirm_status,new_law_confirm,read_law_confirms,write_law_confirm,local_date} from '../services/law_confirm.ts';
import {actual_print_gate,actual_print_preview} from '../services/actual_print_gate.ts';

const src=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
const now=new Date('2026-12-10T03:00:00Z');
const days=n=>new Date(now.getTime()+n*24*60*60*1000);
const fake_storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),m};};

test('법령 확인 기록: 없으면 막고, 담당자 이름·기준·30일 안이면 유효', ()=>{
  assert.deepEqual(law_confirm_status(null,'fr',now).blockers,['담당자 공식 원문 확인 기록 없음']);
  const r=new_law_confirm('fr','  담당자  ',now);
  assert.equal(r.by,'담당자'); assert.equal(r.baseline,rules_baseline.id);
  const s=law_confirm_status(r,'fr',now);
  assert.equal(s.fresh,true); assert.deepEqual(s.blockers,[]); assert.equal(s.expires,local_date(days(law_confirm_valid_days)));
  assert.equal(law_confirm_status(r,'fr',days(law_confirm_valid_days-1)).fresh,true);
});

test('법령 확인 기록: 30일 경과·규칙 기준 변경·미래 날짜·다른 나라·빈 이름은 무효', ()=>{
  const r=new_law_confirm('sg','담당자',now);
  assert.match(law_confirm_status(r,'sg',days(law_confirm_valid_days)).blockers.join(),/30일 경과/);
  assert.match(law_confirm_status({...r,baseline:'labels-rules-old'},'sg',now).blockers.join(),/규칙 기준이 바뀌어/);
  assert.match(law_confirm_status(r,'sg',days(-1)).blockers.join(),/현재보다 뒤/);
  assert.equal(law_confirm_status(r,'fr',now).fresh,false,'싱가포르 기록으로 프랑스를 풀지 않는다');
  assert.equal(law_confirm_status({...r,by:' '},'sg',now).fresh,false);
  assert.equal(law_confirm_status({...r,at:'날짜 아님'},'sg',now).fresh,false);
});

test('법령 확인 기록 저장: 나라별 하나, 깨진 값·형식 다른 값은 버린다', ()=>{
  const st=fake_storage();
  assert.deepEqual(read_law_confirms(st),{});
  write_law_confirm(st,new_law_confirm('fr','가',now));
  const both=write_law_confirm(st,new_law_confirm('sg','나',now));
  assert.deepEqual(Object.keys(both).sort(),['fr','sg']);
  assert.equal(read_law_confirms(st).sg.by,'나');
  st.setItem('eyum_labels_law_confirm_v1','{깨짐'); assert.deepEqual(read_law_confirms(st),{});
  st.setItem('eyum_labels_law_confirm_v1',JSON.stringify({fr:{country:'sg',by:'x',at:now.toISOString(),baseline:rules_baseline.id}})); assert.deepEqual(read_law_confirms(st),{},'나라가 다른 기록');
  assert.deepEqual(read_law_confirms(null),{});
});

test('공식 원문 목록: 두 나라 모두 https 공식 출처와 확인 방법', ()=>{
  for(const c of ['fr','sg']){assert.ok(law_confirm_sources[c].length>=2,c);for(const s of law_confirm_sources[c])assert.ok(s.url.startsWith('https://')&&s.how&&s.baseline,s.label);}
  assert.ok(law_confirm_sources.fr.some(s=>s.url.includes('32011R1169'))&&law_confirm_sources.sg.some(s=>s.url.includes('SFA1973-RG1')));
});

test('공식 원문 목록: 코드가 인용하는 법령·고시·가이드가 모두 있고 화면 key(label)가 겹치지 않음', ()=>{
  const fr=law_confirm_sources.fr.map(s=>s.label+' '+s.url).join('\n'), sg=law_confirm_sources.sg.map(s=>s.label+' '+s.url).join('\n');
  for(const k of ['32011R1169','32011L0091','31989L0108','32008R1333','32006R1924','52017XC1213(01)','R412-'])assert.ok(fr.includes(k),k);
  assert.ok(!fr.includes('L541-9-3'),'2026-12-11: Triman(환경법)은 라벨에서 확인하지 않아 목록에서 뺌');
  for(const k of ['SFA1973-RG1','sfa.gov.sg','hpb.gov.sg'])assert.ok(sg.includes(k),k);
  for(const c of ['fr','sg']){const labels=law_confirm_sources[c].map(s=>s.label);assert.equal(new Set(labels).size,labels.length,c);}
});

const ready=(country,over={})=>({country,signed_in:true,content_blockers:[],dimensions_confirmed:true,fit_ok:true,min_x_height_mm:1.3,largest_surface_cm2:null,part:'all',split:null,reviewer:'담당자',legal_check_confirmed:true,...over});

test('실제 부착용 판정: 내용·치수·실측·글자 크기·담당자·문구 대조가 모두 있어야 허용(2026-12-11 법령 확인 기록은 조건에서 뺌)', ()=>{
  for(const c of ['fr','sg'])assert.equal(actual_print_gate(ready(c)).allowed,true,c);
  const cases=[
    [{signed_in:false},/로그인 필요/],
    [{content_blockers:['라벨 필수 사항 미입력 1개: 로트 번호']},/로트 번호/],
    [{dimensions_confirmed:false},/부착 치수/],
    [{fit_ok:false},/실규격 측정 미통과/],
    [{min_x_height_mm:1.1},/법정 기준 1.2mm 미만/],
    [{reviewer:' '},/확인 담당자/],
    [{legal_check_confirmed:false},/담당자 법령 확인 미완료/],
  ];
  for(const [over,re] of cases){const g=actual_print_gate(ready('fr',over));assert.equal(g.allowed,false,String(re));assert.match(g.blockers.join(' / '),re);}
  assert.equal(actual_print_gate(ready('fr',{min_x_height_mm:0.95,largest_surface_cm2:79})).allowed,true,'최대 면 80cm² 미만 확인 시 0.9mm');
  assert.equal(actual_print_gate(ready('sg',{min_x_height_mm:1.0})).allowed,true,'SG는 법정 최소 글자 높이 없음(참고만)');
});

test('실제 부착용 분리 출력: 같은 포장·전체 필수 표시 확인, 프랑스는 식품명·순내용량 같은 시야(제13조 제5항)까지', ()=>{
  const all={same_pack:true,covers_all_mandatory:true,name_and_quantity_same_view:true};
  assert.equal(actual_print_gate(ready('fr',{part:'info',split:all})).allowed,true);
  assert.match(actual_print_gate(ready('fr',{part:'info',split:{...all,name_and_quantity_same_view:false}})).blockers.join(),/제13조 제5항\)/);
  assert.ok(!actual_print_gate(ready('fr',{part:'info',split:{...all,name_and_quantity_same_view:false}})).blockers.join().includes('원문 대조 전'),'원문 확인 완료 후 문구');
  assert.equal(actual_print_gate(ready('sg',{part:'nutrition',split:{...all,name_and_quantity_same_view:false}})).allowed,true);
  assert.equal(actual_print_gate(ready('sg',{part:'nutrition',split:{...all,covers_all_mandatory:false}})).allowed,false);
});

test('실제 부착용 미리 판정: 측정·담당자 확인 전에 이미 막는 사유만 보인다', ()=>{
  const base={country:'fr',signed_in:true,content_blockers:['번역되지 않은 문구 1개: 보관 방법'],dimensions_confirmed:false,largest_surface_cm2:null,part:'info'};
  const pre=actual_print_preview(base);
  assert.ok(!pre.some(b=>b.includes('법령'))&&pre.some(b=>b.includes('보관 방법'))&&pre.some(b=>b.includes('부착 치수')));
  assert.ok(!pre.some(b=>/측정|담당자 기록|법령 확인 미완료|분리 부착/.test(b)),'측정·담당자·분리 확인은 출력 시점에 본다');
  assert.deepEqual(actual_print_preview({...base,content_blockers:[],dimensions_confirmed:true}),[]);
});

test('화면 연결: 실제 부착용 메뉴 → 출력 확인 칸 → 실측 판정, 검토 결과 머리 줄(2026-12-11 법령 확인 기록 삭제)', ()=>{
  const head=src('components/label_header.tsx');
  for(const p of ['all','info','nutrition'])assert.ok(head.includes(`on_pdf_actual('${p}')`),p);
  // 2026-12-11: 실제 부착용만 남겨 메뉴 이름에서 "실제 부착용"을 뺐다.
  for(const l of ['>전체 내보내기<','>제품 정보만<','>영양 정보만<'])assert.ok(head.includes(l),l);
  assert.ok(!head.includes('>실제 부착용 PDF')&&!head.includes('on_pdf_exact'),'정보용 PDF 메뉴 없음');
  const ws=src('components/label_workspace.tsx');
  assert.ok(ws.includes('legal_check_confirmed:c.content')&&ws.includes('reviewer:by')&&ws.includes('fit_ok:measured.fit_ok,min_x_height_mm:measured.min_x_height_mm'));
  assert.ok(ws.includes("const ready=!pre.length&&Boolean(actual_by.trim())&&c.content"),'담당자 이름과 문구 대조 확인 전에는 출력 버튼이 꺼진다');
  assert.ok(ws.includes('content_blockers=[...final_gate.map('),'내용 사유는 최종 저장 차단 사유와 같다');
  assert.ok(ws.includes('actual_open.key===key'),'다른 출력 대상(제품·수출국·포장)으로 바뀌면 확인 칸을 보이지 않는다');
  assert.ok(!/localStorage/.test(ws.replace(/\/\/.*$/gm,'')),'브라우저 저장소는 서비스(law_confirm)에서만');
  // 2026-12-13: 라벨 검토 결과 상자를 지웠다. PDF 출력 보류 사유는 출력 창(actual_preview)에서 본다.
  assert.ok(!ws.includes('<ReviewResult')&&ws.includes('pre=actual_preview(part)'),'검토 결과 상자 삭제 · PDF 출력 보류 사유는 출력 창에 유지');
  assert.ok(!ws.includes('law_repo')&&!ws.includes('law_load')&&!ws.includes('on_law_confirm'),'법령 확인 기록 불러오기·기록 삭제');
  assert.ok(src('services/label_exact_pdf.ts').includes('if (!actual) box.append(watermark)'),'워터마크는 실제 부착용 판정을 통과한 경우에만 빠진다');
});

import {pending_places} from '../services/label_exact_pdf.ts';
test('실제 부착용: 시트에 남은 "확인 필요" 자리표시·미번역 표식이 있으면 항목명을 모아 막는다', ()=>{
  const el=(attrs,line)=>({hasAttribute:a=>attrs.includes(a),closest:()=>line});
  const p=text=>({textContent:text,querySelector:()=>null});
  const tr={textContent:'Fibres[À vérifier]',querySelector:()=>({textContent:'Fibres'})};
  const copy={querySelectorAll:()=>[el(['data-label-pending'],p('Directions: [Confirmation required]')),el(['data-label-pending'],tr),el(['data-label-pending'],tr),el(['data-label-untranslated'],p('Storage: [번역 필요 · 미번역 원문] 냉동')),el(['data-label-review-note'],p('Precaution: [번역 필요 · 미번역 원문] 주의'))]};
  assert.deepEqual(pending_places(copy),['Directions','Fibres','Storage(미번역)','Precaution(미번역)'],'mark_untranslated 뒤 남는 안내 표식도 막음');
  assert.deepEqual(pending_places({querySelectorAll:()=>[]}),[]);
  const pdf=src('services/label_exact_pdf.ts'),fn=pdf.slice(pdf.indexOf('export async function print_label_exact'));
  assert.ok(fn.indexOf('pending_places(copy)')>0&&fn.indexOf('pending_places(copy)')<fn.indexOf('actual_request.evaluate')&&fn.indexOf('pending_places(copy)')<fn.indexOf('window.print()'),'판정·인쇄 전에 막는다');
  const sheet=src('components/label_sheet.tsx');
  assert.ok(sheet.includes("'data-label-pending': ''")&&sheet.includes('<span data-label-pending="">{placeholder}</span>'),'빈 줄·빈 영양 수치 자리표시에 표식');
});

import {placeholder_rows} from '../services/actual_print_gate.ts';
test('실제 부착용 미리 판정: 시트에서 자리표시로 그려질 빈 줄(제조원·수출자·조건부 항목·빈 영양 수치)을 모은다', ()=>{
  const rows=[{key:'product_name',text:'X',label_ko:'제품명'},{key:'manufacturer',text:'',label_ko:'제조원'},{key:'directions',text:' ',label_ko:'조리 방법'},
    {key:'precaution',text:'',label_ko:'주의 문구'},{key:'allergens',text:'',status:'candidate',label_ko:'알레르기'},{key:'nutrition',text:'',label_ko:'영양성분'}];
  // 2026-12-13: 제조원은 선택 항목(빈 줄은 빠짐, 자리표시 아님)
  assert.deepEqual(placeholder_rows(rows,{rows:[{ko:'열량',value:'1 kJ'},{ko:'식이섬유',value:null}]}),['조리 방법','영양성분(식이섬유)']);
  assert.deepEqual(placeholder_rows(rows,null),['조리 방법','영양성분'],'영양표가 없으면 영양 줄 자체가 자리표시');
  assert.deepEqual(placeholder_rows(rows.filter(r=>r.key!=='manufacturer'&&r.key!=='directions'),{rows:[{ko:'열량',value:'1 kJ'}]}),[]);
  assert.ok(src('components/label_workspace.tsx').includes('placeholder_rows(export_rows,nutrition,country_code)'),'시트와 같은 줄·같은 영양 모델·같은 나라 규칙');
  // 2026-12-13: 알레르기 줄은 원재료 칸 안에 이어 붙고(빈 확인 완료 줄은 안 보임, 미확인 빈 줄은 자리표시) — placeholder_rows와 같은 규칙
  assert.ok(src('components/label_sheet.tsx').includes("!(optional_row_keys.includes(row.key) && !row.text.trim()) && !(row.key === 'allergens' && (Boolean(ingredients_row) || (row.status === 'candidate' && !row.text.trim())))"),'시트의 숨김 규칙과 같음');
  assert.ok(src('components/label_sheet.tsx').includes("ingredients_row && allergens_row?.text.trim() ? allergens_row : null"),'원재료 칸 끝에는 내용 있는 혼입 가능 문구만(2026-12-13: 빈 알레르기 줄 자리표시 없음)');
  const with_ing=[{key:'ingredients',text:'Riz',label_ko:'원재료'},{key:'allergens',text:'',status:'pending',label_ko:'알레르기'}];
  assert.deepEqual(placeholder_rows(with_ing,null,'fr'),[],'FR: 원재료 줄이 있으면 빈 알레르기 줄은 자리표시가 아님');
  assert.deepEqual(placeholder_rows(with_ing.slice(1),null,'fr'),['알레르기'],'FR: 원재료 줄이 없을 때는 예전과 같음');
  assert.deepEqual(placeholder_rows(with_ing,null,'sg'),['알레르기'],'SG: 별도 알레르기 줄 유지(2026-12-13 담당자 결정) → 빈 미확인 줄은 자리표시');
  assert.ok(src('components/label_sheet.tsx').includes("const ingredients_row = country_code === 'fr' ?"),'시트도 FR만 원재료 칸 안에 합침');
});
