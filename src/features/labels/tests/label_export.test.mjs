// 12/3 PM 요청: 라벨 내보내기. 2026-12-10 최유진(4단계): 엑셀·상태 이름 코드를 지워 PDF 파일 이름 검사만 남겼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {export_file_name} from '../services/label_export.ts';
const meta={product_name:'데모 컵 떡볶이',country:'sg',pack:'unit',area:{width_mm:90,height_mm:60},now:new Date(2026,11,3,15,7)};

test('파일 이름: 제품·수출국·포장·날짜, 파일명에 못 쓰는 문자·공백은 _',()=>{
 assert.equal(export_file_name({...meta,product_name:'컵/떡볶이 1'},'pdf'),'라벨_컵_떡볶이_1_싱가포르_개별포장_20261203.pdf');
 assert.equal(export_file_name({...meta,country:'fr',pack:'outer',part:'nutrition'},'pdf'),'라벨_데모_컵_떡볶이_프랑스_외박스_B_영양정보_20261203.pdf');
});
