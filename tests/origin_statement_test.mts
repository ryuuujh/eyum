// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/origin_statement_test.mts
// 원재료 원산지 확인서 (export_documents/origin_statement.ts): 제품 정보 원재료 → 확인서 줄, 인쇄 전 확인
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Ingredient, ProductComponent } from '@/features/products/types';
import { blank_issuer, korean_date, origin_rows, pending_rows, origin_statement_href, product_title, rows_signature, statement_missing, today_iso } from '@/features/export_documents/origin_statement';

const ing = (id: string, component_id: string, seq: number, name: string, origin: string | null, parent_id: string | null = null): Ingredient => ({
  id, component_id, parent_id, seq, name, name_en: null, origin, is_organic: false, is_additive: false, additive_function: null, ins_no: null, allergens: [], labeled_pct: null, pct_basis: null,
});
const comp = (id: string, sort_order: number) => ({ component: { id } as ProductComponent['component'], sort_order });

test('구성품 순서 → 원재료 표시 순서, 하위 원료는 "원료 ○○ 원산지", 같은 원재료·원산지는 한 줄', () => {
  const comps = [comp('sauce', 2), comp('cake', 1)];
  const list = [
    ing('s3', 'sauce', 3, '소금', '국산'), ing('s1', 'sauce', 1, '토마토가루', '스페인산'), ing('s2', 'sauce', 2, '사탕수수당', '아르헨티나산'),
    ing('c1', 'cake', 1, '떡', '국내 생산품 사용'), ing('c1a', 'cake', 1, '쌀', '미국산', 'c1'), ing('c2', 'cake', 2, '소금', '국산'),
    ing('c3', 'cake', 3, '정제수', null),
  ];
  assert.deepEqual(origin_rows(comps, list).map((r) => [r.name, r.origin]), [
    ['떡', '국내 생산품 사용 / 원료 쌀 원산지: 미국산'],
    ['소금', '국산'],
    ['정제수', ''],
    ['토마토가루', '스페인산'],
    ['사탕수수당', '아르헨티나산'],
  ]);
});

test('위 원재료 원산지가 없으면 하위 원료 원산지만, 하위 원료 원산지도 없으면 빈칸', () => {
  const list = [ing('a', 'x', 1, '떡', null), ing('a1', 'x', 1, '쌀', '미국산', 'a'), ing('b', 'x', 2, '양념', null), ing('b1', 'x', 1, '고춧가루', null, 'b')];
  assert.deepEqual(origin_rows([comp('x', 1)], list).map((r) => r.origin), ['원료 쌀 원산지: 미국산', '']);
});

test('같은 이름이라도 원산지가 다르면 따로', () => {
  const list = [ing('a', 'x', 1, '소금', '국산'), ing('b', 'y', 1, '소금', '호주산')];
  assert.equal(origin_rows([comp('x', 1), comp('y', 2)], list).length, 2);
});

test('상품명·날짜·주소', () => {
  assert.equal(product_title('컵또떡', 'Cup-Totteok'), '컵또떡(Cup-Totteok)');
  assert.equal(product_title('컵또떡', null), '컵또떡');
  assert.equal(product_title('컵또떡', '  '), '컵또떡');
  assert.equal(korean_date('2026-04-10'), '2026년 4월 10일');
  assert.equal(korean_date(''), '');
  assert.equal(today_iso(new Date(2026, 11, 9, 23, 59)), '2026-12-09');
  assert.equal(origin_statement_href('P 01'), '/export_documents/origin_statement/P%2001');
  assert.equal(rows_signature([{ name: '소금', origin: '국산' }]), '소금:국산');
});

test('발급자 기본값: 상호만 혜윰, 나머지는 코드에 넣지 않음', () => {
  assert.deepEqual(blank_issuer(), { company: '혜윰', ceo: '', reg: '', addr: '', tel: '', email: '' });
});

test('인쇄 전 확인: 발급자·상품명·제품유형·발급일·원산지 빈칸', () => {
  const issuer = { ...blank_issuer(), ceo: '대표', reg: '000-00-00000', addr: '주소', tel: '000', email: 'a@b.c' };
  const empty = { company: '', ceo: '', reg: '', addr: '', tel: '', email: '' };
  const rows = [{ id: '1', name: '소금', origin: '국산' }];
  assert.deepEqual(statement_missing(issuer, '상품', '즉석조리식품', rows, '2026-12-09'), []);
  assert.deepEqual(statement_missing(empty, '', '', [], ''), [
    '발급자 업체명', '발급자 대표자', '발급자 사업자등록번호', '발급자 주소', '발급자 연락처', '발급자 이메일', '상품명', '제품유형', '발급일', '원재료 원산지 확인 내역 (1줄 이상)',
  ]);
  // 완전히 빈 줄은 무시, 원산지만 빈 줄·이름만 빈 줄은 막음
  const mixed = [...rows, { id: '2', name: '', origin: '' }, { id: '3', name: '정제수', origin: '' }, { id: '4', name: '', origin: '국산' }];
  assert.deepEqual(statement_missing(issuer, '상품', '즉석조리식품', mixed, '2026-12-09'), ['정제수 원산지', '원재료 이름 (원산지 "국산" 줄)']);
});

test('#39 6차 리뷰 D: 확인 전 구성품 원재료는 줄에 상태 표시, 확인된 구성품에도 같은 줄이 있으면 확인된 쪽', () => {
  const list = [ing('a', 'x', 1, '소금', '국산'), ing('b', 'y', 1, '건대파', '대만산'), ing('c', 'y', 2, '소금', '국산')];
  const rows = origin_rows([comp('x', 1), comp('y', 2)], list, new Map([['y', '확인 필요']]));
  assert.deepEqual(rows.map((r) => [r.name, r.pending ?? null]), [['소금', null], ['건대파', '확인 필요']]);
  const rows2 = origin_rows([comp('y', 1), comp('x', 2)], list, new Map([['y', '확인 필요']]));
  assert.deepEqual(rows2.map((r) => [r.name, r.pending ?? null]), [['건대파', '확인 필요'], ['소금', null]]);
  assert.deepEqual(pending_rows(rows).map((r) => r.name), ['건대파']);
  assert.notEqual(rows_signature(rows), rows_signature(rows.map((r) => ({ name: r.name, origin: r.origin }))));
});
