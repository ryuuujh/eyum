// 12/8 STEP 4: 면적 입력 키(국가 포함)와 HOME 이어서 하기 연결 점검. 모의 환경 검증(브라우저 실제 흐름은 별도 확인).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {area_key_of,restored_area} from '../services/workspace_state.ts';
const src=f=>readFileSync(new URL(f,import.meta.url),'utf8').replace(/\/\/.*$/gm,'');
test('면적 키: 같은 제품이라도 국가(FR·SG)·포장(개별·외박스)이 다르면 모두 다른 키, 국가 대소문자는 같은 키',()=>{
 const keys=['fr','sg'].flatMap(c=>['unit','outer'].map(k=>area_key_of('p1',c,k)));
 assert.equal(new Set(keys).size,4);
 assert.equal(area_key_of('p1','SG','unit'),area_key_of('p1','sg','unit'));
 assert.notEqual(area_key_of('p1','sg','unit'),area_key_of('p2','sg','unit'));
 assert.equal(area_key_of('a,b','fr','unit').includes('a,b'),true,'제품 코드 구분자 충돌 없음(JSON 배열)');
 assert.notEqual(area_key_of('p1,fr','sg','unit'),area_key_of('p1','fr,sg','unit'));
});
test('저장된 면적 복원: A·B·A+B 값 그대로, 예전 저장본(면적 입력 없음)은 치수에서, 둘 다 없으면 빈 칸',()=>{
 const full={w:'130',h:'190',parts:{info:{w:'130',h:'150'},nutrition:{w:'90',h:'70'}}};
 assert.deepEqual(restored_area(null,full),full);
 assert.deepEqual(restored_area({width_mm:100,height_mm:120},undefined),{w:'100',h:'120'});
 assert.deepEqual(restored_area(null,undefined),{w:'',h:''});
 assert.deepEqual(restored_area(null,{w:'1',h:'2'}),{w:'1',h:'2'},'parts 없는 저장본에 parts를 만들어 넣지 않음');
});
test('연결: 라벨 화면이 area_key_of를 쓰고, 페이지가 국가 대소문자·work 키를 안전하게 넘기며, 화면은 URL의 작업 키를 저장소에서만 연다',()=>{
 const ws=src('../components/label_workspace.tsx'),page=src('../../../app/labels/page.tsx');
 assert.ok(ws.includes('area_key_of(selected.source.code,country_code,pack)'));
 assert.ok(page.includes('toLowerCase()')&&page.includes('query.work.length <= 600')&&page.includes('work_key={work_key}'));
 assert.ok(ws.includes('run_open_temp(')&&src('../services/save_session.ts').includes('open_temp_by_key(a.work_key)'),'URL 작업 키는 저장소(계정 범위)에서 임시저장을 찾아 연다(12/8 추가 보완: 화면은 보호 함수 run_open_temp를 거쳐 저장소의 open_temp_by_key만 호출)');
 const home=src('../home_work_items.ts');
 assert.ok(home.includes('encodeURIComponent')&&home.includes('/labels?country='));
});
