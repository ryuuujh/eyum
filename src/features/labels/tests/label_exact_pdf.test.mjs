// STEP 1-1: 실규격 PDF(검토본) — 면적 검증·넘침/글꼴/가독성 차단·인쇄 CSS 구조·복사본 정리. 실제 PDF 파일 검증은 STEP 1-2(여기는 데이터·구조 검증).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_exact_area,check_exact_fit,exact_print_css,exact_box_rules,clean_exact_copy,bold_texts,mm_to_px,technical_min_x_height_mm,watermark_text} from '../services/label_exact_pdf.ts';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {fill_from_product} from '../services/source_fill.ts';
import {product_label_area} from '../services/label_output.ts';
import {restored_area} from '../services/workspace_state.ts';

const product=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const src=f=>readFileSync(new URL(`../${f}`,import.meta.url),'utf8');
const good=(over={})=>({area:{width_mm:90,height_mm:60},fonts_ready:true,box_px:{w:mm_to_px(90),h:mm_to_px(59.7)},content_px:{scroll_w:mm_to_px(90),scroll_h:mm_to_px(50),right:mm_to_px(88),bottom:mm_to_px(50)},text:[{font_px:9.3,x_height_mm:1.2},{font_px:13,x_height_mm:1.7}],watermark_fits:true,...over});

test('면적 검증: 입력한 값만 인정, 빈값·숫자 아님·0 이하·한도 초과는 차단',()=>{
 assert.deepEqual(validate_exact_area('90','60'),{ok:true,area:{width_mm:90,height_mm:60}});
 assert.deepEqual(validate_exact_area(' 123.5 ','40'),{ok:true,area:{width_mm:123.5,height_mm:40}});
 for(const [w,h] of [['','60'],['90',''],['  ',' '],[undefined,'60'],[null,null],['abc','60'],['90','6o'],['0','60'],['-5','60'],['90','0'],['5081','60'],['NaN','60'],['Infinity','60']]){const r=validate_exact_area(w,h);assert.equal(r.ok,false,`${w}/${h}`);assert.ok(r.reason.length>0);}
});
test('저장본의 빈 부착 면적은 제품 기본값으로 대체되지 않고 실규격 출력이 차단됨',()=>{
 const p=product(),basic=product_label_area(p,'unit');
 const saved_blank=restored_area(basic,{w:'',h:''});
 assert.deepEqual(saved_blank,{w:'',h:''});
 assert.equal(validate_exact_area(saved_blank.w,saved_blank.h).ok,false);
 // 값이 있었다면 저장 당시 입력값 그대로 적용
 const saved=restored_area(basic,{w:'95',h:'61'});assert.deepEqual(validate_exact_area(saved.w,saved.h),{ok:true,area:{width_mm:95,height_mm:61}});
});
test('출력 전 검증: 통과·가로/세로 넘침·글꼴 미로딩·글자 높이 미달·워터마크 불가는 각각 사유와 함께 차단',()=>{
 assert.deepEqual(check_exact_fit(good()),{ok:true,reasons:[],min_x_height_mm:1.2});   // 12/10: 최소 x-height 필드 추가(판정·사유 동일)
 assert.match(check_exact_fit(good({content_px:{scroll_w:mm_to_px(95),scroll_h:100,right:100,bottom:100}})).reasons.join(),/가로.*90mm/);
 assert.match(check_exact_fit(good({content_px:{scroll_w:100,scroll_h:mm_to_px(70),right:100,bottom:100}})).reasons.join(),/세로.*60mm.*부착 면적과 표시 구성/);assert.ok(!check_exact_fit(good({content_px:{scroll_w:100,scroll_h:mm_to_px(70),right:100,bottom:100}})).reasons.join().includes("문구를 줄이세요"));
 assert.match(check_exact_fit(good({content_px:{scroll_w:100,scroll_h:100,right:mm_to_px(91),bottom:mm_to_px(61)}})).reasons.join(),/가로[\s\S]*세로/,'글자 위치 기준 넘침도 감지');
 assert.match(check_exact_fit(good({fonts_ready:false})).reasons.join(),/글꼴/);
 const small=check_exact_fit(good({text:[{font_px:9,x_height_mm:0.5}]}));
 assert.equal(small.ok,false);assert.match(small.reasons.join(),/기술적 가독성 하한.*법령 기준 아님/);
 const nan=check_exact_fit(good({text:[{font_px:9,x_height_mm:Number.NaN}]}));assert.equal(nan.ok,false,'측정 실패(NaN)는 통과시키지 않음');assert.match(nan.reasons.join(),/측정 실패/);
 assert.equal(check_exact_fit(good({text:[]})).ok,false,'측정할 글자가 없어도 통과시키지 않음');
 assert.equal(check_exact_fit(good({text:[{font_px:9,x_height_mm:0}]})).ok,false);
 assert.match(check_exact_fit(good({watermark_fits:false})).reasons.join(),/워터마크/);
 assert.equal(check_exact_fit(good({content_px:{scroll_w:mm_to_px(90)+0.4,scroll_h:100,right:0,bottom:0}})).ok,true,'0.5px 이내 반올림 오차는 허용');
 assert.equal(technical_min_x_height_mm,0.9);
});
test('인쇄 CSS에 잘림(overflow:hidden) 없음: 단일 페이지를 잘라서 맞추지 않음',()=>{assert.ok(!/overflow:hidden/.test(exact_print_css({width_mm:90,height_mm:60},18)));assert.ok(!/overflow:hidden/.test(exact_box_rules('#x',{width_mm:90,height_mm:60},18)));assert.ok(!/50%|\* ?0\.5/.test(src('services/label_exact_pdf.ts').replace(/\/\/.*$/gm,'').split('x_px')[1]?.slice(0,200)??''),'x-height를 font-size 비율로 추정하지 않음');});
test('실규격 인쇄 CSS: 페이지 크기 = 입력 면적(여백 0, A4 아님), 단일 상자·넘침 시 추가 페이지 없음, 확대·축소·A4 대체 없음',()=>{
 const css=exact_print_css({width_mm:90,height_mm:60},18);
 assert.match(css,/@page\{size:90mm 60mm;margin:0\}/);
 assert.ok(!/A4|a4/.test(css),'A4 배치 없음');
 assert.ok(!/scale\(|zoom|transform:\s*scale/.test(css.replace(/rotate\(-30deg\)/,'')),'자동 축소·강제 스케일링 없음');
 assert.match(css,/body>\*:not\(#label_exact_box\)\{display:none!important\}/,'라벨 상자 외 모든 화면 요소 숨김');
 assert.match(css,/width:90mm;height:59\.7mm/,'상자 = 면적(아래 여유 0.3mm만)');
 assert.match(css,/break-inside:avoid/);
 const other=exact_print_css({width_mm:150,height_mm:100.5},20);assert.match(other,/size:150mm 100\.5mm/);
});
test('글자 크기는 물리 단위만(pt·mm) — rem·px·vw 및 브라우저 확대·축소·화면 크기와 무관, 기존 Pretendard 재사용',()=>{
 const rules=exact_box_rules('#x',{width_mm:90,height_mm:60},18);
 for(const m of rules.matchAll(/font-size:([^;}]+)/g))assert.match(m[1],/^(\d+(\.\d+)?pt|\d+(\.\d+)?mm!important|inherit!important)$/,m[1]);
 assert.ok(!/\d(vw|vh|rem|em)\b/.test(rules.replace(/letter-spacing:[^;]+;/,'')));
 assert.match(rules,/font-family:"Pretendard"/);
 assert.ok(!/@font-face/.test(rules),'새 글꼴 설치·정의 없음');
});
test('워터마크: 비스듬(-30도)·반투명·DRAFT - NOT FOR USE, 면적을 차지하지 않는 겹침, 인쇄 색 유지',()=>{
 assert.equal(watermark_text,'DRAFT - NOT FOR USE');
 const rules=exact_box_rules('#x',{width_mm:90,height_mm:60},18);
 assert.match(rules,/\.exact_watermark\{position:absolute;left:0;top:0;width:100%;height:100%/);
 assert.match(rules,/rotate\(-30deg\)/);assert.match(rules,/rgba\(200,30,30,\.22\)/);
 assert.match(rules,/print-color-adjust:exact/);
 assert.match(rules,/pointer-events:none/);
});
// 최소 가짜 DOM: clean_exact_copy가 쓰는 cloneNode·querySelectorAll·removeAttribute·remove만 흉내
function fake(){
 const make=(tag,attrs={},children=[])=>{const el={tag,attrs:{...attrs},children,removed:false,
  removeAttribute(n){delete this.attrs[n];},remove(){this.removed=true;},
  cloneNode(){return make(tag,this.attrs,children.map(c=>c.cloneNode()));},
  all(){return [this,...children.flatMap(c=>c.all())];},
  querySelectorAll(sel){return this.all().filter(e=>e!==this&&!e.removed&&sel.split(',').some(s=>{s=s.trim();if(s==='button'||s==='input'||s==='textarea'||s==='select')return e.tag===s;const m=/^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(s);return m&&(m[2]===undefined?m[1] in e.attrs:e.attrs[m[1]]===m[2]);})).map(e=>({...e,el:e,removeAttribute:n=>e.removeAttribute(n),remove:()=>e.remove()}));}};return el;};
 return make;
}
test('인쇄 복사본: 법령 팝업 클릭 속성·툴팁(역번역)·검토용 표시·버튼 제거, 알레르기 굵게와 문구는 유지, 원본 불변',()=>{
 const make=fake();
 const strong=make('strong',{'data-law-trigger':'',role:'button',tabindex:'0','aria-expanded':'false'});
 const bold=make('strong',{});
 const sheet=make('div',{'data-label-sheet':''},[strong,bold,make('span',{role:'tooltip',lang:'ko'}),make('span',{lang:'ko'}),make('button'),make('textarea')]);
 const copy=clean_exact_copy(sheet);
 const left=copy.all().filter(e=>e!==copy&&!e.removed);
 assert.ok(left.some(e=>e===bold||e.tag==='strong'),'굵게 요소 유지');
 assert.deepEqual(Object.keys(left.find(e=>e.tag==='strong'&&!('data-law-trigger' in e.attrs)).attrs),[],'클릭 속성 제거');
 assert.ok(!left.some(e=>e.tag==='button'||e.tag==='textarea'||e.attrs.role==='tooltip'||e.attrs.lang==='ko'));
 assert.ok('data-law-trigger' in strong.attrs&&!sheet.children.some(c=>c.removed),'원본은 그대로');
});
for(const c of ['fr','sg'])for(const k of ['unit','outer'])test(`${c} ${k}: 면적 적용·알레르기 강조·수동 수정 보존·제한 유지(구조 검증)`,()=>{
 const p=product(),draft=fill_from_product(p,generate_draft(p,c,k));
 const area={width_mm:k==='unit'?90:150,height_mm:k==='unit'?60:100};
 const css=exact_print_css(area,16);
 assert.ok(css.includes(`size:${area.width_mm}mm ${area.height_mm}mm`));
 // 강조: 굵게 위치는 구조화 데이터(emphasis)로만 — 같은 문구라도 위치가 다르면 다른 글자가 굵어짐
 const text='Poudre de soja, Sucre';const i=text.indexOf('soja');
 assert.deepEqual(bold_texts(text,[{start:i,end:i+4}]),['soja']);
 assert.deepEqual(bold_texts(text,undefined),[]);
 // 수동 수정값은 그대로 출력 문구가 됨(출력은 화면 문구를 복사하므로 draft 행 문구가 기준)
 const edited=edit_draft(draft,'precaution','Tenir au sec');
 assert.equal(edited.rows.find(r=>r.key==='precaution').text,'Tenir au sec');
 assert.equal(edited.rows.find(r=>r.key==='precaution').status,'edited');
});
test('연결·제한: 메뉴 6종(A·B·A+B × A4 검토용·실규격, 엑셀 없음), 기존 A4 출력 유지, 실규격 면적은 입력칸 값만 사용(제품 기본값·출력 치수로 대신하지 않음), 승인 제한 불변',()=>{
 const header=src('components/label_header.tsx');
 for(const label of ['>전체 내보내기<','>제품 정보만<','>영양 정보만<'])assert.ok(header.includes(label),label);assert.ok(!header.includes('검토용')&&!header.includes('실규격)<'),'12/9: A4 검토용 메뉴 제거·실규격 표시 제거');
 assert.ok(!/>\s*(엑셀|Excel)/.test(header),'엑셀 메뉴 복원 안 함');
 const ws=src('components/label_workspace.tsx');
 assert.ok(ws.includes('validate_exact_area(input.w,input.h)')&&ws.includes("part==='all'?area_input:{...(area_input.parts?.[part]??{w:'',h:''}),compact:area_input.compact}"),'제품 기본값·출력 치수로 대신하지 않음');
 assert.ok(!ws.includes('print_label(source,{...meta,part})')&&!ws.includes('download_label_xlsx'),'12/9: A4 검토용 출력 제거·엑셀 없음');
 const exact=src('services/label_exact_pdf.ts');
 assert.ok(!/legal_approval\s*[:=]\s*true|print_ready\s*[:=]\s*true/.test(exact));
 assert.ok(!/(from|import)\s*\(?\s*['"](?!\.\/)[^'"]+['"]/.test(exact.replace(/\/\/.*$/gm,'')),'외부 라이브러리 추가 없음');
});
test('연속 출력·취소 대비: 직전 출력 정리 함수와 사전 정리가 있고, 문서 제목은 처음 값으로 복원(STEP 1-2 보완)',()=>{
 const code=src('services/label_exact_pdf.ts');
 assert.ok(code.includes('pending_cleanup?.()'),'새 출력 전에 직전 출력 정리');
 assert.ok(code.includes("window.addEventListener('afterprint', done)")&&code.includes('document.title = old_title'));
 for(const id of ['label_exact_box','label_exact_probe','label_exact_style','label_exact_probe_style'])assert.ok(code.includes(`'${id}'`),id);
 assert.ok(!code.includes('문구를 줄이세요'),'필수 정보 삭제를 유도하는 안내 없음');
});
test('글꼴 확인은 실제로 불러온 Pretendard 글꼴 파일 존재도 확인한다(document.fonts.check만으로 판단하지 않음, STEP 1-3)',()=>{
 const code=src('services/label_exact_pdf.ts');
 assert.ok(code.includes("f.family.replace(/[\"']/g, '') === 'Pretendard'")&&code.includes("f.status === 'loaded'"),'등록·로딩된 글꼴 확인');
 assert.ok(code.includes('글리프 지원까지 보증하지는 않는다'),'한계를 주석으로 명시');
});
