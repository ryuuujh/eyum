// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pi_tbd_price_test.mts
// #39 7차 리뷰 ①: PI 단가가 TBD면 기본값으로 반영해도 수량만 바뀌고 기존 통화·단가·"PI 단가 확인 필요" 표시는 유지
import assert from 'node:assert/strict';
import test from 'node:test';
import { combine_pi_rows, grid_from_csv, is_tbd_price, match_product, parse_pi, pi_currency_switch, pi_keep_price, pi_price_check_after } from '@/features/export_documents/pi_import';

const product = (code: string, name_en: string) => ({ code, name_ko: name_en, name_en, net_content: 180, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null,
  units_per_ctn: 10, ctn_net_kg: 2, ctn_gross_kg: 3, ctn_size_cm: null, unit_gross_g: null, origin_country: null, origin_pending: null, pending_fields: [] });
const products = [product('a', 'Tteokbokki Cup'), product('b', 'Rice Cake Snack')] as never[];

// 머리글 통화 EUR, 단가 TBD (CI는 USD)
const csv = [
  'PROFORMA INVOICE',
  'Buyer,Example SARL',
  'No.,Description,Quantity,Unit,Unit Price (EUR),Amount (EUR)',
  '1,Tteokbokki Cup 180g,20,EA,TBD,TBD',
  '2,Rice Cake Snack 180g,30,EA,To be confirmed,',
].join('\n');

test('TBD·TBA·미정 등은 미정 표기, 숫자·무상·빈 칸은 아님', () => {
  for (const s of ['TBD', 'tbd', 'T.B.D.', 'TBA', 'TBC', 'To be confirmed', 'to be determined', '미정', '단가 미정', '추후 협의', '별도 협의']) assert.ok(is_tbd_price(s), s);
  for (const s of ['', '0', '1.50', 'FOC', 'Free', '€ 2,00', 'N.C.V']) assert.ok(!is_tbd_price(s), s);
});

test('PI 단가 모두 TBD: 통화 안 바꿈, 단가 null(지금 값 유지), 확인 필요 새로 안 붙임, 수량은 반영', () => {
  const x = parse_pi(grid_from_csv(csv), 'fr');
  const rows = x.items.map((it) => ({ ...it, code: match_product(it.name, products as never), on: true }));
  assert.deepEqual(rows.map((r) => r.code), ['a', 'b']);
  // 기본값(통화 바꾸기 켬, 수량만 끔)으로도 CI 통화 USD를 EUR로 바꾸지 않는다
  assert.equal(pi_currency_switch(rows, null, 'USD', true), null);
  const pi_price_cur = pi_currency_switch(rows, null, '', true);
  assert.equal(pi_keep_price(false, pi_price_cur, 'USD', true), false);
  const totals = combine_pi_rows(rows, products as never, null, null, 'USD');
  assert.deepEqual(totals.map((t) => [t.code, t.pack, t.ctn, t.price, t.price_unresolved]), [['a', 20, 2, null, false], ['b', 30, 3, null, false]]);
  assert.ok(totals.every((t) => t.notes.some((n) => /미정/.test(n)) && !t.notes.some((n) => /소수점/.test(n))));
});

test('반영 후 표시: 기존 "PI 단가 확인 필요"는 유지, 없으면 그대로 없음, 단가를 넣으면 끔', () => {
  assert.equal(pi_price_check_after(null, false, true), true);    // TBD·수량만: 기존 표시 유지
  assert.equal(pi_price_check_after(null, false, undefined), false);
  assert.equal(pi_price_check_after(null, true, false), true);    // 읽지 못한 단가: 표시
  assert.equal(pi_price_check_after(2.5, false, true), false);    // 단가 반영: 표시 끔
});

test('같은 제품 두 줄 중 한 줄만 TBD면 단가를 정할 수 없어 확인 필요', () => {
  const g = grid_from_csv(['No.,Description,Quantity,Unit,Unit Price (USD),Amount (USD)', '1,Tteokbokki Cup 180g,10,EA,TBD,', '2,Tteokbokki Cup 180g,10,EA,1.50,15.00'].join('\n'));
  const rows = parse_pi(g, 'fr').items.map((it) => ({ ...it, code: 'a', on: true }));
  const [t] = combine_pi_rows(rows, products as never, null, null, 'USD');
  assert.equal(t.price, null);
  assert.equal(t.price_unresolved, true);
  assert.ok(t.notes.includes('일부 행만 단가 미정, 단가 미반영'));
});
