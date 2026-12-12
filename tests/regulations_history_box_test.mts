// 검토 결과 보관함(2026-12-10) 검색·국가 필터·정렬·건수(history_box.ts). 화면(review_history.tsx)이 같은 함수를 쓴다.
// 같은 날 저장한 A·B(싱가포르), 다른 국가(프랑스) 이력, 제목 칸 이전 이력(title 없음 → 기본 제목 ‘제품명 · 수출국명 · 저장일’).
import test from 'node:test';
import assert from 'node:assert/strict';
import { box_default, box_empty, box_filtered, box_items, box_texts, type BoxFilter } from '../src/features/regulations/history_box.ts';
import { title_of } from '../src/features/regulations/result_title.ts';
import type { ResultSummary } from '../src/features/regulations/storage.ts';

const row = (id: string, title: string | null, product_name: string, country: 'sg' | 'fr', saved_at: string, pending_count = 0): ResultSummary =>
  ({ id, owner_id: 'user-a', title, product_name, product_code: `p_${id}`, country, saved_at, pending_count });
// 서버 목록 순서(저장 일시 최신순)
const server: ResultSummary[] = [
  row('fr1', '파리 박람회 제출본', '매운 떡볶이 소스', 'fr', '2026-12-10T06:30:00.000Z', 2),
  row('b', '같은 날 B 검토', '유자차', 'sg', '2026-12-10T05:00:00.000Z', 1),
  row('a', '같은 날 A 검토', '김치 볶음밥', 'sg', '2026-12-10T01:00:00.000Z'),
  row('old', null, '유자 드레싱', 'sg', '2026-12-08T03:00:00.000Z', 3),
  row('fr0', null, '김치 볶음밥', 'fr', '2026-12-01T03:00:00.000Z'),
];
const ids = (filter: Partial<BoxFilter>) => box_items(server, { ...box_default, ...filter }).map((item) => item.id);

test('기본(모든 국가·최신순·검색어 없음)은 서버 목록 그대로, 건수는 ‘전체 5건’', () => {
  assert.deepEqual(box_default, { query: '', country: '', sort: 'new' });
  assert.deepEqual(ids({}), ['fr1', 'b', 'a', 'old', 'fr0']);
  assert.equal(box_filtered(box_default), false);
  assert.equal(box_texts.count(5, 5, false), '전체 5건');
});

test('정렬 양방향: 같은 날 A·B는 저장 시각 순서대로(최신순 B→A, 오래된순 A→B)', () => {
  assert.deepEqual(ids({ sort: 'new' }), ['fr1', 'b', 'a', 'old', 'fr0']);
  assert.deepEqual(ids({ sort: 'old' }), ['fr0', 'old', 'a', 'b', 'fr1']);
  assert.deepEqual(ids({ country: 'sg', sort: 'old' }), ['old', 'a', 'b']);
});

test('저장 일시가 완전히 같으면 서버 순서(최신순), 오래된순은 그 반대', () => {
  const same = [row('x', 'X', '가', 'sg', '2026-12-10T01:00:00.000Z'), row('y', 'Y', '나', 'sg', '2026-12-10T01:00:00.000Z')];
  assert.deepEqual(box_items(same, box_default).map((item) => item.id), ['x', 'y']);
  assert.deepEqual(box_items(same, { ...box_default, sort: 'old' }).map((item) => item.id), ['y', 'x']);
});

test('국가 필터: 싱가포르 3건, 프랑스 2건', () => {
  assert.deepEqual(ids({ country: 'sg' }), ['b', 'a', 'old']);
  assert.deepEqual(ids({ country: 'fr' }), ['fr1', 'fr0']);
  assert.equal(box_filtered({ ...box_default, country: 'fr' }), true);
});

test('검색: 직접 붙인 제목·기본 제목·제품명, 대소문자·공백 무시', () => {
  assert.deepEqual(ids({ query: '같은 날' }), ['b', 'a'], '직접 붙인 제목');
  assert.deepEqual(ids({ query: '  같은   날 a ' }), ['a'], '공백·대소문자');
  assert.deepEqual(ids({ query: '김치' }), ['a', 'fr0'], '제품명(제목에 없어도)');
  assert.equal(title_of(server[3]), '유자 드레싱 · 싱가포르 · 2026-12-08');
  assert.deepEqual(ids({ query: '2026-12-08' }), ['old'], '기본 제목(제목 칸 이전 이력)의 저장일');
  assert.deepEqual(ids({ query: '유자' }), ['b', 'old'], '제품명 유자차·유자 드레싱');
});

test('검색과 국가 필터를 함께 적용하고 정렬도 지킨다. 건수 안내', () => {
  assert.deepEqual(ids({ query: '김치', country: 'sg' }), ['a']);
  assert.deepEqual(ids({ query: '김치', country: 'fr' }), ['fr0']);
  assert.deepEqual(ids({ query: '유자', country: 'sg', sort: 'old' }), ['old', 'b']);
  assert.equal(box_texts.count(2, 5, true), '검색 결과 2건 (전체 5건)');
});

test('빈 안내 구분: 저장한 검토가 없음 / 검색 조건에 맞는 결과가 없음', () => {
  assert.deepEqual(box_empty(0, 0), { kind: 'empty', text: box_texts.empty });
  assert.equal(box_texts.empty.startsWith('아직 저장한 검토 결과가 없어요.'), true);
  assert.equal(ids({ query: '없는 제품', country: 'fr' }).length, 0);
  assert.deepEqual(box_empty(5, 0), { kind: 'no_match', text: '검색 조건에 맞는 결과가 없어요.' });
  assert.equal(box_empty(5, 2), null);
});

test('삭제 뒤 같은 조건으로 다시 계산: 지운 이력만 빠지고 건수가 줄어든다', () => {
  const filter: BoxFilter = { query: '같은 날', country: 'sg', sort: 'old' };
  assert.deepEqual(box_items(server, filter).map((item) => item.id), ['a', 'b']);
  const after = server.filter((item) => item.id !== 'a');
  assert.deepEqual(box_items(after, filter).map((item) => item.id), ['b']);
  assert.equal(box_texts.count(box_items(after, filter).length, after.length, box_filtered(filter)), '검색 결과 1건 (전체 4건)');
});
