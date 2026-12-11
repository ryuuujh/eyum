// 규제 화면 2안 회귀 시험 1: ‘검토 제품’ 드롭다운에는 제품 관리에서 ‘수출할 제품’으로 체크한 제품만. 0개·1개·여러 개·동명 제품.
//   - 목록: 실제 제품 목록 함수(list_shared_products, /api/products?selected=1이 부르는 함수)를 계정 연결 없는 예시 데이터 경로로 부른다.
//     A·B만 체크하고 C는 체크하지 않은 가상 제품을 예시 데이터에 더해 본다(실제 Supabase 경로는 격리 브라우저에서 모의 DB로 확인).
//   - 화면: 규제 화면(RegulationsWorkspace)을 그 목록으로 서버 렌더링해 드롭다운 항목·안내·단계 탭을 읽는다.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_screen_product_list_test.mts
/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
const S: any = await import('../src/features/products/sample.ts');
const { list_shared_products } = await import('../src/features/products/share.ts');
const { RegulationsWorkspace } = await import('../src/features/regulations/selected_products.tsx');

const sg = { code: 'sg', name: '싱가포르' };
const account = { mode: 'signed_out', key: 'signed_out' };
function render(list: any) {
  return renderToStaticMarkup(createElement(RegulationsWorkspace as any, { list, retry: () => {}, country: sg, account }));
}
const options = (html: string) => [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((match) => ({ value: match[1], label: match[2] }));

test('제품 관리에서 A·B만 체크하고 C는 체크하지 않으면 목록과 드롭다운에는 A·B만', async () => {
  const base = S.sample_products[0];
  const added = [
    { ...base, id: 'v-a', code: 'V-A-001', name_ko: '가상 제품 A', export_selected: true },
    { ...base, id: 'v-b', code: 'V-B-002', name_ko: '가상 제품 B', export_selected: true },
    { ...base, id: 'v-c', code: 'V-C-003', name_ko: '가상 제품 C', export_selected: false },
  ];
  S.sample_products.push(...added);
  try {
    const selected = (await list_shared_products({ selected: true })).filter((item: any) => item.code.startsWith('V-'));
    assert.deepEqual(selected.map((item: any) => item.code), ['V-A-001', 'V-B-002']);
    const all = (await list_shared_products()).filter((item: any) => item.code.startsWith('V-'));
    assert.deepEqual(all.map((item: any) => item.code), ['V-A-001', 'V-B-002', 'V-C-003'], '체크와 무관한 전체 목록에는 C도 있다(비교)');
    const html = render({ status: 'ready', products: selected });
    assert.deepEqual(options(html).map((item) => item.label), ['가상 제품 A', '가상 제품 B']);
    assert.match(html, /<select id="review_product"[^>]*>/);
    assert.ok(!html.includes('가상 제품 C'));
    assert.match(html, /검토 제품/);
    assert.match(html, /검토 결과 보관함/);
    // 여러 개면 첫 제품을 연다. 단계 탭 세 개가 항상 보인다.
    assert.match(html, /<option value="V-A-001" selected="">/);
    for (const name of ['HS 코드', '제품 특성', '체크리스트']) assert.match(html, new RegExp(`role="tab"[^>]*>.*?${name}`));
    assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
    assert.ok(!html.includes('수출 경로'), '규제 화면에 수출 경로를 따로 표시하지 않는다(공통 헤더의 국가 선택 사용)');
  } finally {
    S.sample_products.splice(S.sample_products.length - added.length, added.length);
  }
});

test('선택 0개: 드롭다운은 비활성, 제품 관리 안내를 유지한다', () => {
  const html = render({ status: 'ready', products: [] });
  assert.match(html, /<select id="review_product" disabled="">/);
  assert.match(html, /검토할 제품이 선택되지 않았어요/);
  assert.match(html, /제품 관리에서 선택하기/);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 0, '검토할 제품이 없으면 단계 탭도 없다');
});

test('선택 1개: 그 제품이 자동 선택된다', () => {
  const html = render({ status: 'ready', products: [{ code: 'V-A-001', name_ko: '가상 제품 A' }] });
  assert.deepEqual(options(html), [{ value: 'V-A-001', label: '가상 제품 A' }]);
  assert.match(html, /<option value="V-A-001" selected="">/);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
});

test('동명 제품은 드롭다운 항목에 제품코드를 붙여 구별한다', () => {
  const html = render({ status: 'ready', products: [
    { code: 'V-S-001', name_ko: '가상 매운 떡볶이' }, { code: 'V-S-002', name_ko: '가상 매운 떡볶이' }, { code: 'V-T-003', name_ko: '가상 국물 떡볶이' },
  ] });
  assert.deepEqual(options(html).map((item) => item.label), ['가상 매운 떡볶이 · 제품코드 V-S-001', '가상 매운 떡볶이 · 제품코드 V-S-002', '가상 국물 떡볶이']);
});
