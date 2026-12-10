// 12/3 PM 요청: 라벨 내보내기(엑셀) 내용. 파일 생성(exceljs·브라우저 다운로드)은 브라우저에서 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validate_product} from '../adapters/product_validator.ts';
import {map_product} from '../adapters/product_mapper.ts';
import {generate_draft,edit_draft} from '../services/label_generator.ts';
import {review_nutrition} from '../services/nutrition_review.ts';
import {review_nutrition_label} from '../services/nutrition_label.ts';
import {label_sheet_rows,export_file_name,status_name} from '../services/label_export.ts';
const p=()=>map_product(validate_product(JSON.parse(readFileSync(new URL('./demo_product_response.json',import.meta.url),'utf8'))));
const meta={product_name:'데모 컵 떡볶이',country:'sg',pack:'unit',area:{width_mm:90,height_mm:60},now:new Date(2026,11,3,15,7)};

test('엑셀 내용: 기본 정보·줄별 문구·상태·영양표, 검토용 표시',()=>{
 const product=p(),draft=edit_draft(generate_draft(product,'sg','unit'),'precaution','Keep away'),nutrition=review_nutrition_label(review_nutrition(product),'sg','unit');
 const d=label_sheet_rows(draft.rows,nutrition,meta);
 assert.deepEqual(d.info.map(r=>r[0]),['제품','수출국','포장','라벨 부착 면적','내보낸 시각','비고']);
 assert.equal(d.info[3][1],'90 × 60 mm');assert.equal(d.info[4][1],'2026-12-03 15:07');assert.match(d.info[5][1],/검토용 초안/);
 assert.equal(d.lines.length,draft.rows.length);
 const prec=d.lines.find(l=>l[1]==='주의 문구');assert.deepEqual(prec.slice(3),['Keep away','','번역 필요']);   // 12/8(번역 2차): 직접 입력했지만 아직 번역되지 않은(영어로 확신할 수 없는 짧은 문구) 주의 문구는 미리보기·PDF 표식과 같은 판정으로 "번역 필요"(이전: "직접 수정"으로 판정 불일치)
 const lot=d.lines.find(l=>l[1]==='LOT');assert.equal(lot[5],'미입력');
 const nut=d.lines.find(l=>l[1]==='영양성분');assert.equal(nut[3],'아래 영양표');
 assert.equal(d.nutrition_rows.length,nutrition.rows.length);assert.match(d.nutrition_title,/검토용/);
});
test('영양표가 없으면 영양 줄은 미입력',()=>{
 const d=label_sheet_rows(generate_draft(p(),'fr','outer').rows,null,{...meta,country:'fr',pack:'outer',area:null});
 assert.equal(d.nutrition_title,null);assert.equal(d.info[3][1],'미입력');
 assert.equal(d.lines.find(l=>l[1]==='영양성분')[5],'미입력');
});
test('파일 이름: 제품·수출국·포장·날짜, 파일명에 못 쓰는 문자·공백은 _',()=>{
 assert.equal(export_file_name({...meta,product_name:'컵/떡볶이 1'},'xlsx'),'라벨_컵_떡볶이_1_싱가포르_개별포장_20261203.xlsx');
});
test('상태 이름은 필수 문구 배지와 같음',()=>{
 const rows=generate_draft(p(),'sg','unit').rows;
 assert.equal(status_name({...rows[0],status:'edited'}),'직접 수정');
 assert.equal(status_name({...rows[0],status:'pending',source_fill:{field:'x',language:'ko',translate:true}}),'번역 필요');
 assert.equal(status_name({...rows[0],status:'pending'}),'확인 필요');
 assert.equal(status_name({...rows[0],status:'candidate'}),'자동 생성');
});
