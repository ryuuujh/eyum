// PR #48 재현. PR 폴더에서 node --no-warnings --import ./tests/ts_resolve_hook.mjs --test <이 파일 경로>
import assert from 'node:assert/strict';
import test from 'node:test';
import { fresh_doc } from '@/features/export_documents/defaults';
import { fta_decision } from '@/features/export_documents/fta_origin';
import { product_lines, origin_unknown, origin_all_foreign, fta_scope, fta_on_for, form_data } from '@/features/export_documents/calc';
import { build_lanes, lane_origin } from '@/features/export_declaration/rules';
import { parse_pi, pi_same_value } from '@/features/export_documents/pi_import';

const header = ['Description', 'Qty (PCS)', 'Unit Price (USD)'];

test('같은 PI에서 열 제목이 반복되면 뒤쪽 품목과 전체 합계까지 읽는다', () => {
  const grid = [header, ['Rice Cake','10','2'], [], header, ['Noodles','8','3'], ['TOTAL','','44']];
  const result = parse_pi(grid, 'fr');
  assert.deepEqual({ names: result.items.map(item => item.name), total: result.total?.amount ?? null },
    { names: ['Rice Cake','Noodles'], total: 44 });
});

test('프랑스행 PI의 프랑스 번호와 같은 뒷자리를 가진 스위스 번호를 구별한다', () => {
  const grid = [['Buyer','Test Company'], ['Phone','+33 2 25 55 01 20'], [], header, ['Rice Cake','10','2']];
  const result = parse_pi(grid, 'fr');
  assert.equal(pi_same_value('buyer.phone', '+41 22 555 01 20', result.buyer.phone, 'fr'), false);
});

test('전각 괄호의 한국산 원산지는 수출신고서와 CI 품목에 일관되게 표시한다', () => {
  const product = (code, hsk10, origin_country) => ({
    code, name_ko: code, name_en: code, net_content: 100, net_unit: 'g', hs6: hsk10.slice(0,6), hsk10,
    hs_pending: null, units_per_ctn: 10, ctn_net_kg: 1, ctn_gross_kg: 2, ctn_size_cm: null,
    unit_gross_g: null, origin_country, origin_pending: null,
  });
  const products = [product('Sample A','1905909090','대한민국'), product('Sample B','2103909090','Korea（KR）')];
  const doc = fresh_doc();
  doc.dest_country = 'fr';
  doc.items = Object.fromEntries(products.map(p => [p.code, { ctn: 1, price: 8 }]));
  const lines = product_lines(products, doc);
  doc.fta_decl_for = '한-EU FTA';
  doc.fta_decl_scope = fta_scope(lines, []);
  const decision = fta_decision('fr', 160, 'EUR', null, origin_unknown(lines, []), {
    on_for: fta_on_for(doc, lines, []), all_foreign: origin_all_foreign(lines, []),
  });
  const result = form_data(doc, 'fr', lines, [], decision);
  assert.equal(result.origin, 'KOREA');
  assert.equal(lane_origin(build_lanes(lines, [])[1], doc).code, 'KR');
  assert.ok(result.origin_decl);
  assert.doesNotMatch(result.ci[1].desc, /Non-originating/);
});
