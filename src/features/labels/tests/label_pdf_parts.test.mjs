// 12/7 기업 답변: PDF를 A(제품 정보)·B(영양정보)·A+B로 선택. 실제 AI·공유 DB 접근 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {split_sheet_copy,print_label,export_file_name,part_file_suffix} from '../services/label_export.ts';
const src=file=>readFileSync(new URL(`../${file}`,import.meta.url),'utf8');
// 간단한 가짜 DOM: 시트(copy) 아래에 제품 줄들과 영양정보 덩어리
function sheet(with_nutrition=true){
 const copy={children:[]};
 const node=(name,part)=>{const n={name,part,remove(){const i=copy.children.indexOf(n);if(i>=0)copy.children.splice(i,1);}};return n;};
 const rows=['제품명','원재료','알레르기','제조원'].map(n=>node(n));
 const nut=with_nutrition?node('영양정보','nutrition'):null;
 copy.children.push(...rows,...(nut?[nut]:[]));
 copy.querySelector=sel=>sel==='[data-label-part="nutrition"]'?nut:null;
 return {copy,names:()=>copy.children.map(c=>c.name)};
}
test('A+B(전체): 아무것도 빼지 않음',()=>{
 const s=sheet();
 assert.deepEqual(split_sheet_copy(s.copy,'all'),{ok:true});
 assert.deepEqual(s.names(),['제품명','원재료','알레르기','제조원','영양정보']);
});
test('A(제품 정보): 영양정보 덩어리만 빼고 나머지 줄은 그대로',()=>{
 const s=sheet();
 assert.deepEqual(split_sheet_copy(s.copy,'info'),{ok:true});
 assert.deepEqual(s.names(),['제품명','원재료','알레르기','제조원']);
});
test('B(영양정보): 영양정보 덩어리만 남김. 영양정보가 없으면 만들지 않고 사유를 돌려줌',()=>{
 const s=sheet();
 assert.deepEqual(split_sheet_copy(s.copy,'nutrition'),{ok:true});
 assert.deepEqual(s.names(),['영양정보']);
 const none=sheet(false);
 const r=split_sheet_copy(none.copy,'nutrition');
 assert.equal(r.ok,false);assert.match(r.reason,/영양정보/);
 assert.deepEqual(none.names(),['제품명','원재료','알레르기','제조원'],'실패해도 내용을 건드리지 않음');
 assert.deepEqual(split_sheet_copy(none.copy,'info'),{ok:true},'영양정보 없는 A는 전체와 같음');
});
test('파일 이름: A·B는 접미사, A+B는 기존 이름 그대로',()=>{
 const meta={product_name:'떡볶이',country:'fr',pack:'unit',area:null,now:new Date('2026-12-07T01:00:00')};
 const all=export_file_name(meta,'pdf');
 assert.ok(!all.includes('_A_')&&!all.includes('_B_'));
 assert.equal(export_file_name({...meta,part:'all'},'pdf'),all);
 assert.ok(export_file_name({...meta,part:'info'},'pdf').includes('_A_제품정보_'));
 assert.ok(export_file_name({...meta,part:'nutrition'},'pdf').includes('_B_영양정보_'));
 assert.deepEqual(part_file_suffix,{all:'',info:'_A_제품정보',nutrition:'_B_영양정보'});
});
test('print_label: B 요청인데 영양정보가 없으면 인쇄 창을 열지 않고 사유 반환, 임시 요소를 남기지 않음',()=>{
 const none=sheet(false);
 const source={cloneNode:()=>none.copy};
 let printed=0;const appended=[];
 globalThis.document={createElement:()=>({style:{},append(){},remove(){}}),head:{append:x=>appended.push(x)},body:{append:x=>appended.push(x)},title:'t'};
 globalThis.window={print(){printed++;},addEventListener(){},removeEventListener(){}};
 const r=print_label(source,{product_name:'x',country:'fr',pack:'unit',area:null,now:new Date(),part:'nutrition'});
 assert.equal(r.ok,false);assert.equal(printed,0);assert.equal(appended.length,0);
 delete globalThis.document;delete globalThis.window;
});
test('화면 연결: 시트 영양정보에 표시, 메뉴 A+B·A·B(엑셀 없음), 상태 안내',()=>{
 assert.ok(src('components/label_sheet.tsx').includes('data-label-part="nutrition"'));
 const head=src('components/label_header.tsx');
 for(const t of ["on_pdf_exact('all')","on_pdf_exact('info')","on_pdf_exact('nutrition')",'>PDF A+B<','>PDF A (제품 정보)<','>PDF B (영양정보)<'])assert.ok(head.includes(t),t);assert.ok(!head.includes("on_pdf('")&&!head.includes('검토용'),'12/9: A4 검토용 메뉴 3종 제거');
 assert.ok(!/>\s*엑셀/.test(head)&&!head.includes('on_excel'),'엑셀 메뉴 없음(12/7 제거)');
 const ws=src('components/label_workspace.tsx');
 assert.ok(!ws.includes('print_label(source,{...meta,part})')&&!ws.includes('download_label_xlsx')&&!ws.includes('export_excel'),'12/9: A4 검토용 출력 연결 제거·워크스페이스에서 엑셀 연결 없음');
});
