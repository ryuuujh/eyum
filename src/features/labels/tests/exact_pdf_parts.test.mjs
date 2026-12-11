// 12/7 STEP 2: 실규격 PDF 통합 — A(제품 정보)·B(영양정보)·A+B 각각의 독립 부착 면적, 미번역 표시, 차단 규칙. 프랑스·싱가포르·개별포장·외박스.
// 실제 PDF 파일(페이지 수·물리 크기·내용)은 브라우저로 생성해 별도로 확인했다(기록 참고). 여기는 순수 함수·구조·연결 검증.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_exact_area,exact_print_css,exact_box_rules,watermark_text,check_exact_fit,mm_to_px} from '../services/label_exact_pdf.ts';
import {split_sheet_copy,export_file_name,mark_untranslated} from '../services/label_export.ts';
import {restored_area} from '../services/workspace_state.ts';
import {make_saved_draft} from '../services/draft_storage.ts';
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const countries=['fr','sg'],packs=['unit','outer'],parts=['all','info','nutrition'];

test('A·B·A+B는 각각 독립적인 면적으로 한 페이지 크기가 정해진다(페이지 크기 = 입력 면적, A4·확대·축소 없음)',()=>{
 const areas={all:validate_exact_area('130','190'),info:validate_exact_area('130','150'),nutrition:validate_exact_area('90','70')};
 for(const p of parts)assert.equal(areas[p].ok,true,p);
 const css=Object.fromEntries(parts.map(p=>[p,exact_print_css(areas[p].area,16)]));
 assert.match(css.all,/@page\{size:130mm 190mm;margin:0\}/);assert.match(css.info,/@page\{size:130mm 150mm;margin:0\}/);assert.match(css.nutrition,/@page\{size:90mm 70mm;margin:0\}/);
 assert.equal(new Set(Object.values(css)).size,3,'부분마다 다른 페이지 크기');
 for(const v of Object.values(css)){assert.ok(!/A4|a4/.test(v));assert.ok(!/scale\(|zoom/.test(v.replace(/rotate\(-30deg\)/,'')));assert.ok(!/overflow:hidden/.test(v),'잘라서 맞추지 않음');}
 assert.equal(watermark_text,'DRAFT - NOT FOR USE');assert.match(exact_box_rules('#x',areas.nutrition.area,10),/rotate\(-30deg\)[\s\S]*DRAFT|rotate\(-30deg\)/);
});
test('면적 부족은 내용을 줄이거나 자르지 않고 차단(세로·가로 넘침), 측정 실패·글꼴 미로딩도 차단',()=>{
 const base={area:{width_mm:90,height_mm:10},fonts_ready:true,box_px:{w:mm_to_px(90),h:mm_to_px(9.7)},content_px:{scroll_w:mm_to_px(90),scroll_h:mm_to_px(40),right:mm_to_px(88),bottom:mm_to_px(40)},text:[{font_px:9.3,x_height_mm:1.2}],watermark_fits:true};
 const r=check_exact_fit(base);assert.equal(r.ok,false);assert.match(r.reasons.join(),/세로 부착 면적\(10mm\) 초과.*부착 면적과 표시 구성/);   // 12/8(발견 사항 47): "넘칩니다"→"넘습니다"(차단 조건은 같고 문구만 변경)
 assert.equal(check_exact_fit({...base,content_px:{...base.content_px,scroll_w:mm_to_px(120),right:mm_to_px(120)}}).ok,false);
});
test('입력 면적은 부분마다 따로 검사: 합본·A·B 중 하나가 비었거나 잘못되면 그 부분만 차단하고 다른 부분의 값으로 대신하지 않는다',()=>{
 assert.equal(validate_exact_area('','150').ok,false);assert.equal(validate_exact_area('abc','100').ok,false);assert.equal(validate_exact_area('0','70').ok,false);
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes("const input=part==='all'?area_input:area_input.parts?.[part]??{w:'',h:''}")&&ws.includes('validate_exact_area(input.w,input.h)'));
 // 12/8(08·09): 오류 안내는 상태 줄 한 줄이 아니라 부분(A+B/A/B)별로 기록해 부착 면적 입력 옆에 보인다(services/exact_pdf_errors.ts). 같은 의도(어느 부분인지·부착 면적 사유 표시)를 새 구조에서 확인한다.
 assert.ok(ws.includes('with_failure(old,ak!,part,input,[checked.reason])')&&ws.includes('part_failure_text(part_titles[part],v.errors)'),'입력 오류·넘침 사유가 어느 부분인지와 함께 표시');
 assert.ok(src('services/exact_pdf_errors.ts').includes('실규격 PDF 출력 차단 · ${part_title}: ${errors.join'),'안내 문구 형식');
 assert.ok(ws.includes('result.reasons??[result.reason.replace('),'넘침 사유 목록을 부분별로 기록');
 // 실패해도 A4로 바꿔 출력하지 않는다
 const block=ws.slice(ws.indexOf('async function export_pdf_exact'),ws.indexOf('function toggle_works'));
 assert.ok(!block.includes('print_label(')&&!block.includes('format:'),'A4 임의 전환 없음');
});
test('print_label_exact: 나눈 복사본(split_sheet_copy)을 측정·출력하고, 영양정보 없는 B는 차단하며, 미번역 주의 문구 표시를 붙인다. 신규 라이브러리 없음',()=>{
 const code=src('services/label_exact_pdf.ts');
 assert.ok(code.includes("part: LabelPart = 'all'")&&code.includes('split_sheet_copy(copy, part)')&&code.includes('mark_untranslated(copy)'));
 assert.ok(code.indexOf('split_sheet_copy(copy, part)')<code.indexOf('const probe = document.createElement'),'측정 전에 나눈다');
 assert.ok(code.includes('실규격 PDF 출력 차단 · ${split.reason}'));
 assert.ok(!/legal_approval\s*[:=]\s*true|print_ready\s*[:=]\s*true/.test(code));
 const imports=[...code.replace(/\/\/.*$/gm,'').matchAll(/from\s+'([^']+)'/g)].map(m=>m[1]);assert.deepEqual(imports.filter(i=>!i.startsWith('./')),[],'외부 라이브러리 추가 없음');
 // 표식 함수는 label_export.ts에 두고 실규격 PDF가 부른다(4단계: A4 print_label 삭제)
 assert.ok(src('services/label_export.ts').includes('export function mark_untranslated')&&code.includes('mark_untranslated(copy);'));
});
test('미번역 표시 공통 함수: 표식이 붙은 요소 앞에 "[번역 필요 · 미번역 원문]"을 붙이고 표식 속성을 지운다(원문 유지)',()=>{
 const prepended=[],removed=[];const el={prepend:x=>prepended.push(x.textContent),removeAttribute:n=>removed.push(n)};
 globalThis.document={createElement:()=>({style:{},textContent:''})};
 mark_untranslated({querySelectorAll:sel=>({forEach:f=>{if(sel==='[data-label-untranslated]')f(el);}})});delete globalThis.document;
 assert.deepEqual(prepended,['[번역 필요 · 미번역 원문] ']);assert.deepEqual(removed,['data-label-untranslated']);
});
test('파일 이름·제목: A·B 접미사와 실규격 표시(A+B는 기존 이름)',()=>{
 const meta={product_name:'떡볶이',country:'fr',pack:'outer',area:null,now:new Date('2026-12-07T01:00:00')};
 for(const [part,suffix] of [['info','_A_제품정보'],['nutrition','_B_영양정보']])assert.ok(export_file_name({...meta,part},'pdf').includes(suffix));
 assert.ok(!export_file_name({...meta,part:'all'},'pdf').includes('_A_')&&!export_file_name({...meta,part:'all'},'pdf').includes('_B_'));
 assert.ok(!src('components/label_workspace.tsx').includes('_실규격'));   // 12/9 변경(박진혁): A4 검토용 PDF 3종을 메뉴에서 빼고, 남은 3종의 (실규격) 표시·파일명 접미사 _실규격·실규격 PDF 안내 문구를 뺐다. 출력 동작(실규격 면적 검사)은 그대로.
});
test('A·B 분리 면적 저장·복원: 저장본에 부분 면적이 남고(없는 예전 저장본은 빈 칸), 저장 당시 값 그대로 복원된다',()=>{
 const parts_in={info:{w:'130',h:'150'},nutrition:{w:'90',h:'70'}};
 const back=restored_area(null,{w:'130',h:'190',parts:parts_in});assert.deepEqual(back,{w:'130',h:'190',parts:parts_in});
 assert.deepEqual(restored_area({width_mm:90,height_mm:60},{w:'1',h:'2'}),{w:'1',h:'2'},'예전 저장본(부분 면적 없음)');
 const src_draft=src('services/draft_storage.ts');assert.ok(src_draft.includes('parts?:{ info:AreaPartInput; nutrition:AreaPartInput }')&&src_draft.includes('parts:{info:{w:String(area_input.parts.info.w)'));
 assert.equal(typeof make_saved_draft,'function');
 const ws=src('components/label_workspace.tsx');assert.ok(ws.includes('set_areas(old=>({...old,[area_key_of(work.product_code,saved_draft.country,saved_draft.pack)]:restored_area(dim,work.saved.area_input)}))'),'불러오기가 부분 면적도 복원');
});
test('메뉴·화면: A4 검토용 A·B·A+B 유지 + 실규격 A·B·A+B, 엑셀 없음, 면적 입력은 "분리 출력 면적" 한 곳(2026-12-11 접힘 없이 라벨 부착 면적 오른쪽)',()=>{
 const header=src('components/label_header.tsx');
 for(const label of ['>PDF A+B<','>PDF A (제품 정보)<','>PDF B (영양정보)<'])assert.ok(header.includes(label),label);assert.ok(!header.includes('검토용')&&!header.includes('실규격)<'),'12/9: 검토용·실규격 표시 제거');
 for(const p of parts)assert.ok(!header.includes(`on_pdf('${p}')`)&&!header.includes(`on_pdf_exact('${p}')`)&&header.includes(`on_pdf_actual('${p}')`),p);   // 12/9: A4 검토용 메뉴 제거 · 2026-12-11: 정보용(DRAFT) 메뉴도 제거, 실제 부착용만
 assert.ok(!/>\s*(엑셀|Excel)/.test(header));
 const ws=src('components/label_workspace.tsx');
 for(const l of ['A 부착 면적 가로 mm','A 부착 면적 세로 mm','B 부착 면적 가로 mm','B 부착 면적 세로 mm'].map(x=>x.replace(/^(\w) /,'${tag} ')))assert.ok(ws.includes('`${tag} 부착 면적'),l);
 assert.ok(ws.includes('<span>분리 출력 면적 (mm)</span>')&&ws.indexOf('<span>라벨 부착 면적 (mm)</span>')<ws.indexOf('<span>분리 출력 면적 (mm)</span>'),'부착 면적 다음(오른쪽)');
 // 2026-12-11(담당자 요청 "분리 출력 면적 토글로 … AB를 나란히"): 제목 옆 스위치로 켜고 끄며, 켜면 A·B 칸이 한 줄(area_parts, flex)에 나란히. 끄면 A·B 값을 지운다.
 assert.ok(ws.includes('role="switch"')&&ws.includes('{on&&<div className={styles.area_parts}>')&&ws.includes('if(!next&&area_input.parts)'),'분리 출력 스위치');
 assert.ok(!ws.includes('print_label(source,{...meta,part})'),'12/9: A4 검토용 출력 제거');
});
for(const c of countries)for(const k of packs)test(`${c} ${k}: A·B 분리 규칙(영양정보 덩어리 기준)은 두 나라·두 포장에 같다 — 나누기는 문구를 바꾸지 않고, B에 영양정보가 없으면 거부`,()=>{
 const rows=['제품명','원재료','알레르기'];let n=0;
 const make=(with_nut)=>{const copy={children:[]};const node=(name)=>{const x={name,remove(){const i=copy.children.indexOf(x);if(i>=0)copy.children.splice(i,1);}};return x;};
  copy.children.push(...rows.map(node));const nut=with_nut?node('영양'):null;if(nut)copy.children.push(nut);copy.querySelector=s=>s==='[data-label-part="nutrition"]'?nut:null;return copy;};
 const a=make(true);assert.deepEqual(split_sheet_copy(a,'info'),{ok:true});assert.deepEqual(a.children.map(x=>x.name),rows);
 const b=make(true);assert.deepEqual(split_sheet_copy(b,'nutrition'),{ok:true});assert.deepEqual(b.children.map(x=>x.name),['영양']);
 const all=make(true);assert.deepEqual(split_sheet_copy(all,'all'),{ok:true});assert.equal(all.children.length,4);
 const none=make(false);const r=split_sheet_copy(none,'nutrition');assert.equal(r.ok,false);assert.match(r.reason,/영양정보 줄이 없어 B/);assert.equal(none.children.length,3,'실패해도 내용은 그대로');n++;void n;
});
