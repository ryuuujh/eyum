// 2026-12-12 유정현 안내 3·4번 확인
//  3. HOME 알림이 /api/labels/notices를 부름 → 주소가 없어 콘솔 404. 저장 위치가 정해지기 전까지 "연결 전"(available=false) 응답만 준다(HOME은 404와 같게 '연결 전').
//     → 2026-12-12 §104에서 DB 알림 연결(설정·표가 없으면 여전히 "연결 전").
//  4. HOME 탭 메모 창 기본 국가는 탭 주소의 ?country= 값 → 라벨 탭 국가 선택은 공용 CountrySelect가 ?country=로 바꾸고, 라벨 페이지는 그 값을 읽는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

const root=new URL('../../../../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');

// 2026-12-12 §104: "연결 전" 응답 대신 DB 알림(label_law_notices)을 돌려준다. 자세한 시험은 law_watch_store_1212.test.mjs.
test('3: /api/labels/notices 가 있고, DB 설정·표가 없으면 "연결 전"(available=false) · 팀원 확인은 제품 관리 알림과 같은 함수',()=>{
 const p='src/app/api/labels/notices/route.ts';
 assert.ok(existsSync(new URL(p,root)));
 const s=read(p);
 assert.match(s,/export async function GET\(/);
 assert.match(s,/const empty = \{ available: false, unresolved: 0, notices: \[\] \}/);
 assert.match(s,/'Cache-Control': 'no-store'/);
 assert.match(s,/team_reader_check\(await request_access_token\(\)\)/);
 assert.match(read('src/features/labels/server/law_watch_store.ts'),/if \(!db\) return \{ available: false, unresolved: 0, notices: \[\] \}/);
 assert.match(read('src/features/home/notices_card.tsx'),/if \(body\.available === false\) return null;/,'HOME은 available=false를 연결 전으로 봄');
});

test('4: 라벨 탭 주소에 ?country= 가 붙음(공용 국가 선택이 주소를 바꾸고 라벨 페이지가 읽음)',()=>{
 assert.match(read('src/components/country_select.tsx'),/query\.set\("country", code\)/);
 assert.match(read('src/app/labels/page.tsx'),/country\?: string \| string\[\]/);
});
