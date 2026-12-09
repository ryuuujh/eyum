// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr39_recheck_test.mts
// #39 7차 재확인 1~5: 검토자 시험(qa_*.mts)에 더해, 고친 쪽의 정상 경로와 대조 사례를 확인한다. 데이터는 모두 가상 값
import assert from 'node:assert/strict';
import test from 'node:test';
import { grid_from_csv, match_product, parse_pi, pi_price_check_after, pi_price_plan } from '@/features/export_documents/pi_import';
import { fresh_doc } from '@/features/export_documents/defaults';
import { normalize_doc } from '@/features/export_documents/storage';
import { fta_decision } from '@/features/export_documents/fta_origin';
import { cipl_blockers, doc_origin, form_data, fta_on_for, fta_scope, fta_scope_changed, origin_all_foreign, origin_en, origin_unknown, output_blockers, product_lines, weight_mismatch } from '@/features/export_documents/calc';
import { stale_pending } from '@/features/export_documents/origin_statement';
import { is_korea_origin } from '@/features/export_documents/fta_origin';
import { origin_country, origin_kind } from '@/features/export_documents/calc';
import { free_origin_items, origin_undecided, cipl_issues } from '@/features/export_documents/calc';
import { build_lanes, build_declaration, lane_origin } from '@/features/export_declaration/rules';

// ---------- 1. PI 반영: 새 단가가 0개면 통화·단가 유지 ----------
const pi_product = (code: string, name_en: string) => ({ code, name_ko: name_en, name_en, net_content: 180, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null,
  units_per_ctn: 10, ctn_net_kg: 2, ctn_gross_kg: 3, ctn_size_cm: null, unit_gross_g: null, origin_country: null, origin_pending: null, pending_fields: [] });
const pi_products = [pi_product('fake', 'Fake Product'), pi_product('other', 'Other Snack')] as never[];

function plan_of(head: string, lines: string[], opt: { qty_only?: boolean; cur_switch?: boolean; basis?: 'unit' | 'box' | null } = {}) {
  const csv = ['PROFORMA INVOICE', 'Buyer,Example SARL', 'Currency,EUR', head, ...lines].join('\n');
  const x = parse_pi(grid_from_csv(csv), 'fr');
  const rows = x.items.map((it) => ({ ...it, code: match_product(it.name, pi_products as never), on: true }));
  return pi_price_plan(rows, pi_products as never, null, opt.basis ?? null, 'USD', opt.cur_switch ?? true, opt.qty_only ?? false);
}
const brief = (p: ReturnType<typeof plan_of>) => ({ switch_to: p.switch_to, ci_cur: p.ci_cur, totals: p.totals.map((t) => [t.code, t.pack, t.price, t.price_unresolved]) });

test('1: 단가 칸이 계산값 없는 수식이면 통화를 바꾸지 않고 수량만, 그 품목에만 확인 필요', () => {
  const p = plan_of('No.,Description,Quantity,Unit,Unit Price,Amount', ['1,Fake Product 180g,2,CTN,=6*2,']);
  assert.deepEqual(brief(p), { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, true]] });
  assert.equal(p.no_new_price, true);
  assert.ok(p.totals[0].notes.some((n) => /수식/.test(n)), p.totals[0].notes.join(' / '));
  assert.ok(p.totals[0].notes.some((n) => /CI 통화 USD·지금 단가 유지/.test(n)));
  // 반영하면: 단가 null(지금 값 유지) + 확인 필요 켬
  assert.equal(pi_price_check_after(null, true, true), true);
});

test('1 대조: 2 CTN × EUR 12, 단가 기준·금액이 모두 비면 통화 유지', () => {
  assert.deepEqual(brief(plan_of('No.,Description,Quantity,Unit,Price,Amount', ['1,Fake Product 180g,2,CTN,12,'])),
    { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, true]] });
});

test('1 대조: 20 EA × EUR 2인데 줄 합계 EUR 80이면 불일치라 통화 유지', () => {
  assert.deepEqual(brief(plan_of('No.,Description,Quantity,Unit,Unit Price,Amount', ['1,Fake Product 180g,20,EA,2,80'])),
    { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, true]] });
});

test('1 대조: 같은 제품에 TBD와 숫자 단가가 함께 있으면 통화 유지', () => {
  assert.deepEqual(brief(plan_of('No.,Description,Quantity,Unit,Unit Price,Amount', ['1,Fake Product 180g,10,EA,TBD,', '2,Fake Product 180g,10,EA,2,20'])),
    { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, true]] });
});

test('1 대조: 같은 제품에 TBD와 빈 칸만 있으면 새 단가 정보가 없어 확인 필요를 새로 붙이지 않음', () => {
  const p = plan_of('No.,Description,Quantity,Unit,Unit Price,Amount', ['1,Fake Product 180g,10,EA,TBD,', '2,Fake Product 180g,10,EA,,']);
  assert.deepEqual(brief(p), { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, false]] });
  assert.equal(pi_price_check_after(null, false, true), true);    // 기존 표시 유지
  assert.equal(pi_price_check_after(null, false, undefined), false);
});

test('1 정상: 2 CTN × EUR 12/CTN이 명시되면 EUR로 바꾸고 개당 1.20', () => {
  const p = plan_of('No.,Description,Quantity,Unit,Price/CTN,Amount', ['1,Fake Product 180g,2,CTN,12,24']);
  assert.equal(p.switch_to, 'EUR');
  assert.equal(p.ci_cur, 'EUR');
  assert.deepEqual(p.totals.map((t) => [t.pack, Number(t.price!.toFixed(10)), t.price_unresolved]), [[20, 1.2, false]]);
});

test('1: 한 품목이라도 새 단가가 있으면 통화를 바꾸고, 못 읽은 품목은 확인 필요', () => {
  const p = plan_of('No.,Description,Quantity,Unit,Price/CTN,Amount', ['1,Fake Product 180g,2,CTN,12,24', '2,Other Snack 180g,1,CTN,=6*2,']);
  assert.equal(p.switch_to, 'EUR');
  assert.deepEqual(p.totals.map((t) => [t.code, t.price == null, t.price_unresolved]), [['fake', false, false], ['other', true, true]]);
});

test('1: 수량만 반영·통화 바꾸기 끔은 예전대로 단가·통화 유지, 확인 필요 없음', () => {
  for (const opt of [{ qty_only: true }, { cur_switch: false }]) {
    const p = plan_of('No.,Description,Quantity,Unit,Price/CTN,Amount', ['1,Fake Product 180g,2,CTN,12,24'], opt);
    assert.deepEqual(brief(p), { switch_to: null, ci_cur: 'USD', totals: [['fake', 20, null, false]] });
    assert.equal(p.keep_price, true);
  }
});

// ---------- 2·3. FTA 문안 범위, Country of Origin ----------
const product = (code: string, origin: string | null) => ({ code, name_ko: code, name_en: code, net_content: 100, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null,
  units_per_ctn: 10, ctn_net_kg: 2, ctn_gross_kg: 3, ctn_size_cm: null, unit_gross_g: null, origin_country: origin, origin_pending: null }) as never;
const shipper = { name: 'Example Foods', reg: 'TEST REG', addr: 'Example address', attn: 'Example exporter', tel: '000000000', email: 'example@example.invalid' };
function build(doc: ReturnType<typeof fresh_doc>, products: never[], country = 'fr') {
  doc.shipper = { ...shipper };
  const lines = product_lines(products, doc);
  const pick = fta_decision(country, lines.reduce((a, l) => a + l.amt, 0), 'EUR', null, origin_unknown(lines, []),
    { on_for: fta_on_for(doc, lines, []), scope_changed: fta_scope_changed(doc, lines, []), all_foreign: origin_all_foreign(lines, []) });
  return { lines, pick, data: form_data(doc, country, lines, [], pick) };
}
/** 화면에서 체크 칸을 켠 것과 같게: 협정 이름 + 지금 범위 저장 */
function turn_on(doc: ReturnType<typeof fresh_doc>, products: never[]) {
  const lines = product_lines(products, doc);
  doc.fta_decl_for = '한-EU FTA';
  doc.fta_decl_scope = fta_scope(lines, []);
}

test('2: 켤 때 범위를 저장하면 다시 열어도 문안 유지, 수량·단가만 바뀌어도 유지', () => {
  const A = product('A', '대한민국');
  const doc = fresh_doc(); doc.items = { A: { ctn: 1, price: 10 } } as never;
  turn_on(doc, [A]);
  const reopened = normalize_doc(structuredClone(doc));
  assert.equal(reopened.fta_decl_scope, doc.fta_decl_scope);
  assert.ok(build(reopened, [A]).data.origin_decl);
  reopened.items.A = { ctn: 3, price: 12 } as never;
  assert.ok(build(reopened, [A]).data.origin_decl);
});

test('2: 켠 뒤 품목 추가·원산지 변경이면 문안 없음 + 다시 확인 안내, 다시 켜면 들어감', () => {
  const A = product('A', '대한민국');
  const doc = fresh_doc(); doc.items = { A: { ctn: 1, price: 10 } } as never;
  turn_on(doc, [A]);
  doc.items.B = { ctn: 2, price: 5 } as never;
  const B = product('B', '대한민국');
  const added = build(doc, [A, B]);
  assert.equal(added.data.origin_decl, undefined);
  assert.equal(added.pick?.add, false);
  assert.equal(added.pick?.can_on, true);
  assert.equal(added.pick?.check, true);
  assert.match(added.pick!.note, /품목이나 원산지가 바뀌었습니다/);
  turn_on(doc, [A, B]);
  assert.ok(build(doc, [A, B]).data.origin_decl);
  // 원산지만 바뀜
  const changed = build(doc, [A, product('B', '태국')]);
  assert.equal(changed.data.origin_decl, undefined);
  assert.match(changed.pick!.note, /품목이나 원산지가 바뀌었습니다/);
});

test('2: 범위 없이 협정 이름만 있는 저장본은 다시 확인 (normalize_doc)', () => {
  const doc = normalize_doc({ ...fresh_doc(), items: { A: { ctn: 1, price: 10 } }, fta_decl_for: '한-EU FTA' } as never);
  assert.equal(doc.fta_decl_scope, null);
  assert.equal(build(doc, [product('A', '대한민국')]).data.origin_decl, undefined);
  assert.equal(normalize_doc({ fta_decl_scope: 'x' } as never).fta_decl_scope, null);   // 끈 송장의 범위 값은 버림
});

test('3: 원산지 영문 표기', () => {
  assert.equal(origin_en('China'), 'CHINA');
  assert.equal(origin_en('중국'), 'CHINA');
  assert.equal(origin_en('중국산'), 'CHINA');
  assert.equal(origin_en('태국'), 'THAILAND');
  assert.equal(origin_en('Made in Vietnam'), 'VIETNAM');
  assert.equal(origin_en('국산'), 'KOREA');
  assert.equal(origin_en('Narnia'), 'NARNIA');
});

test('3: Country of Origin은 품목 원산지에 따라 (한국만·확인 전은 KOREA, 외국산이 있으면 확인된 나라를 모두)', () => {
  const doc = fresh_doc(); doc.items = { A: { ctn: 1, price: 10 }, B: { ctn: 1, price: 10 } } as never;
  const lines = (a: string | null, b: string | null) => product_lines([product('A', a), product('B', b)], doc);
  assert.equal(doc_origin(doc, lines('대한민국', '국산'), []), 'KOREA');
  assert.equal(doc_origin(doc, lines('대한민국', null), []), 'KOREA');
  assert.equal(doc_origin(doc, lines('China', '중국'), []), 'CHINA');
  assert.equal(doc_origin(doc, lines('대한민국', '태국'), []), 'KOREA, THAILAND');
  // 원산지 없는 품목은 KOREA로 채우지 않는다 (61b0e0a 재확인 ①)
  assert.equal(doc_origin(doc, lines(null, '태국'), []), 'THAILAND');
  // 수량 0인 품목은 보지 않음
  doc.items.B = { ctn: 0, price: 10 } as never;
  assert.equal(doc_origin(doc, lines('대한민국', '태국'), []), 'KOREA');
});

test('3: 한국·태국 섞인 송장 CI·PL 비고와 안내, 저장은 막지 않음', () => {
  const doc = fresh_doc(); doc.items = { A: { ctn: 1, price: 10 }, B: { ctn: 1, price: 10 } } as never;
  const { data, lines } = build(doc, [product('A', '대한민국'), product('B', '태국')]);
  assert.match(data.remark, /COUNTRY OF ORIGIN: KOREA, THAILAND\n/);
  assert.match(data.pl_remark, /COUNTRY OF ORIGIN: KOREA, THAILAND\n/);
  assert.equal(data.origin, 'KOREA, THAILAND');
  assert.deepEqual(cipl_blockers(doc, lines, [], { failed_products: [], accessories_available: true, products: [], accessories: [], country: 'fr' }), []);
});

// ---------- 4. 저장한 확인서 다시 열기 ----------
test('4: 저장 뒤 확인 전으로 바뀐 원재료만 고른다 (같은 id 또는 같은 이름, 이미 표시된 줄·없는 원재료는 뺌)', () => {
  const doc_rows = [{ id: 'i1', name: '콩', origin: '한국산' }, { id: 'x', name: '설탕', origin: '태국산' }, { id: 'i3', name: '소금', origin: '국산', pending: '확인 필요' }];
  const base_rows = [
    { id: 'i1', name: '콩', origin: '한국산', pending: '확인 필요' },
    { id: 'i2', name: '설탕', origin: '태국산', pending: '보류' },
    { id: 'i3', name: '소금', origin: '국산', pending: '확인 필요' },
    { id: 'i4', name: '물엿', origin: '국산', pending: '확인 필요' },
  ];
  assert.deepEqual(stale_pending(doc_rows, base_rows).map((r) => r.name), ['콩', '설탕']);
  assert.deepEqual(stale_pending(doc_rows, base_rows.map((r) => ({ ...r, pending: undefined }))), []);
});

// ---------- 5. 총중량 < 순중량 ----------
test('5: 제품 덜 찬 박스 줄까지 보고 출력을 막는다, 정상 값은 막지 않음', () => {
  assert.equal(weight_mismatch({ nw: 1.25, gw: 1 }), true);
  assert.equal(weight_mismatch({ nw: 1.25, gw: 1.32 }), false);
  assert.equal(weight_mismatch({ nw: 0, gw: 0 }), false);
  assert.equal(weight_mismatch({ nw: 5, gw: 6, part_nw: 1, part_gw: 0.9 }), true);
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.items = { A: { pack: 15, price: 1 } } as never;
  const bad = { ...(product('A', '대한민국') as object), ctn_net_kg: 3, ctn_gross_kg: 2.5 } as never;
  assert.ok(output_blockers(doc, product_lines([bad], doc), [], 'fr').some((x) => /A: 총중량 < 순중량/.test(x)));
  assert.ok(!output_blockers(doc, product_lines([product('A', '대한민국')], doc), [], 'fr').some((x) => /총중량 < 순중량/.test(x)));
});

// ---------- 61b0e0a 재확인 ①~④ ----------

const pending_product = (code: string, value: string) => ({ ...(product(code, null) as object), origin_pending: '확인 필요', _raw: value }) as never;

test('①: 외국산 + 원산지 값이 확인 전인 품목 → 출력 막힘, 외국산 + 원산지 미입력 → 빼고 안내만', () => {
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.items = { A: { ctn: 1, price: 5 }, B: { ctn: 1, price: 5 } } as never;
  const p1 = [product('A', 'China'), pending_product('B', 'Vietnam')];
  const l1 = product_lines(p1, doc);
  assert.deepEqual(origin_undecided(l1, []), { pending: ['B(확인 필요)'], missing: [] });
  assert.ok(output_blockers(doc, l1, [], 'fr').some((x) => /Country of Origin 결정 불가/.test(x) && /B\(확인 필요\)/.test(x)));
  assert.equal(form_data(doc, 'fr', l1, []).remark.includes('KOREA'), false);
  const p2 = [product('A', 'China'), product('B', null)];
  const l2 = product_lines(p2, doc);
  assert.deepEqual(origin_undecided(l2, []), { pending: [], missing: ['B'] });
  assert.ok(!output_blockers(doc, l2, [], 'fr').some((x) => /Country of Origin/.test(x)));
  assert.ok(cipl_issues(doc, 'fr', l2, []).some((x) => /원산지가 입력되지 않은 품목\(B\)/.test(x)));
  assert.match(form_data(doc, 'fr', l2, []).remark, /COUNTRY OF ORIGIN: CHINA\n/);
  // 한국산 + 확인 전은 예전대로 KOREA 고정, 막지 않음
  const l3 = product_lines([product('A', '대한민국'), pending_product('B', 'Vietnam')], doc);
  assert.deepEqual(origin_undecided(l3, []), { pending: [], missing: [] });
});

test('②: 수출신고 란 원산지국가는 란 품목 원산지 (중국 CN, 한국 KR, 섞이거나 확인 전이면 확인 대상)', () => {
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.inv_no = 'INV-1';
  doc.items = { A: { ctn: 1, price: 5 }, B: { ctn: 1, price: 5 } } as never;
  const lane = (ps: never[]) => build_lanes(product_lines(ps, doc), [])[0];
  const one = (ps: never[]) => { const x = lane_origin(lane(ps), doc) as { kind: string; code?: string; name?: string; text?: string }; return x; };
  // 같은 HS라 한 란으로 묶인다
  assert.deepEqual(((x) => [x.kind, x.code, x.name])(one([product('A', 'China'), product('B', '중국산')])), ['code', 'CN', '중국']);
  assert.deepEqual(((x) => [x.kind, x.code])(one([product('A', '대한민국'), product('B', null)])), ['code', 'KR']);
  assert.equal(one([product('A', '대한민국'), product('B', 'China')]).kind, 'fix');
  assert.match(one([product('A', 'China'), pending_product('B', 'Vietnam')]).text!, /원산지 확인 필요: B 100G\(확인 필요\)/i);
  assert.equal(one([product('A', 'Narnia'), product('B', 'Narnia')]).kind, 'fix');
  const decl = build_declaration({ doc, country: 'fr', lines: product_lines([product('A', '대한민국'), product('B', 'China')], doc), acc: [], cipl_blocked: false });
  assert.ok(decl.gaps.lan.some((x) => /^1란 원산지국가/.test(x)));
  const ok = build_declaration({ doc, country: 'fr', lines: product_lines([product('A', 'China'), product('B', 'China')], doc), acc: [], cipl_blocked: false });
  assert.ok(!ok.gaps.lan.some((x) => /원산지/.test(x)));
});

test('③: 가액을 모르는 무상 원산지 품목이 있으면 EU·영국·튀르키예 문안 보류, EFTA·비원산지 무상은 해당 없음', () => {
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.currency = 'EUR';
  doc.items = { A: { ctn: 1, price: 590 }, S: { ctn: 1, price: 0 } } as never;
  const kr = [product('A', '대한민국'), product('S', '대한민국')];
  const lines = product_lines(kr, doc);
  assert.deepEqual(free_origin_items(lines, []), ['S']);
  const pick = (country: string, ls = lines) => fta_decision(country, ls.reduce((a, l) => a + l.amt, 0), 'EUR', null, origin_unknown(ls, []),
    { on: true, all_foreign: origin_all_foreign(ls, []), free_origin: free_origin_items(ls, []) })!;
  const fr = pick('fr');
  assert.deepEqual([fr.add, fr.can_on, fr.check], [false, false, true]);
  assert.match(fr.note, /무상\(F\.O\.C\) 원산지 품목\(S\)의 물품가액을 알 수 없어/);
  assert.equal(form_data(doc, 'fr', lines, [], fr).origin_decl, undefined);
  assert.equal(pick('gb').add, false);
  assert.equal(pick('ch').add, true);    // EFTA는 금액 기준 없음
  // 무상 품목이 비원산지(중국산)면 원산지 물품가액에 들지 않아 보류하지 않는다
  const mixed = product_lines([product('A', '대한민국'), product('S', 'China')], doc);
  assert.deepEqual(free_origin_items(mixed, []), []);
  assert.equal(pick('fr', mixed).add, true);
  // 무상이 없으면 그대로
  doc.items.S = { ctn: 1, price: 5 } as never;
  assert.deepEqual(free_origin_items(product_lines(kr, doc), []), []);
});

test('④: 총중량 0kg도 비교 (총중량 등록값이 없는 줄은 중량 미등록으로만)', () => {
  assert.equal(weight_mismatch({ nw: 0.01, gw: 0 }), true);
  assert.equal(weight_mismatch({ nw: 1, gw: 1.2, part_nw: 0.01, part_gw: 0 }), true);
  assert.equal(weight_mismatch({ nw: 0, gw: 0 }), false);
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.items = { A: { pack: 10, price: 1 } } as never;
  const no_gross = { ...(product('A', '대한민국') as object), ctn_gross_kg: null } as never;
  const out = output_blockers(doc, product_lines([no_gross], doc), [], 'fr');
  assert.ok(out.some((x) => /박스 중량 미등록/.test(x)));
  assert.ok(!out.some((x) => /총중량 < 순중량/.test(x)));
});

test('PI 문구: 다른 통화 단가로 통화를 바꾸면 TBD 품목 안내가 "지금 단가 유지"가 아니라 비워짐', () => {
  const p = plan_of('No.,Description,Quantity,Unit,Price/CTN,Amount', ['1,Fake Product 180g,2,CTN,12,24', '2,Other Snack 180g,1,CTN,TBD,']);
  assert.equal(p.switch_to, 'EUR');
  const other = p.totals.find((t) => t.code === 'other')!;
  assert.equal(other.price, null);
  assert.ok(!other.notes.some((n) => /지금 단가 유지/.test(n)), other.notes.join(' / '));
  assert.ok(other.notes.some((n) => /EUR로 바꾸며 지금 단가 비워짐/.test(n)));
});

// ---------- 5029ef8 후속 ①② ----------
test('후속 ①: 한국 이름·코드 표기는 모두 한국, 다른 말이 섞이면 아님', () => {
  for (const v of ['Korea (KR)', '대한민국(KR)', 'KR - Korea', 'Republic of Korea (KOR)', 'Korea, Republic of', 'South Korea', 'R.O.Korea', '한국산', 'Made in Korea'])
    assert.equal(is_korea_origin(v), true, v);
  for (const v of ['North Korea', 'Korea (CN)', 'China (KR)', 'Japan', 'EU']) assert.equal(is_korea_origin(v), false, v);
});

test('후속 ①: 괄호 코드가 붙은 국가, 이름과 코드가 다르면 정할 수 없음', () => {
  assert.equal(origin_country('Vietnam (VN)')?.code, 'vn');
  assert.equal(origin_country('중국(CN)')?.code, 'cn');
  assert.equal(origin_country('Korea (KR)')?.code, 'kr');
  assert.equal(origin_country('China (VN)'), null);
  assert.deepEqual(['대한민국', 'Korea (KR)', 'China', 'Vietnam (VN)', 'EU', 'Narnia', '', null].map(origin_kind),
    ['korea', 'korea', 'foreign', 'foreign', 'unclear', 'unclear', 'none', 'none']);
});

test('후속 ①: 국가를 정할 수 없는 원산지 값은 비원산지로 보지 않고 문안을 넣지 않음 (확인 요청)', () => {
  const doc = fresh_doc(); doc.shipper = { ...shipper }; doc.currency = 'EUR';
  doc.items = { A: { ctn: 1, price: 10 }, B: { ctn: 1, price: 10 } } as never;
  const lines = product_lines([product('A', '대한민국'), product('B', 'EU')], doc);
  assert.deepEqual(origin_unknown(lines, []), ['B(국가 확인 불가: "EU")']);
  assert.equal(origin_all_foreign(product_lines([product('A', 'China'), product('B', 'EU')], doc), []), false);
  const d = fta_decision('fr', 20, 'EUR', null, origin_unknown(lines, []), { on: true })!;
  assert.deepEqual([d.add, d.can_on, d.check], [false, false, true]);
  assert.match(d.note, /국가 확인 불가/);
  // Korea (KR) 무상 샘플은 한국 원산지 무상 품목으로 잡혀 문안 보류
  doc.items.B = { ctn: 1, price: 0 } as never;
  assert.deepEqual(free_origin_items(product_lines([product('A', '대한민국'), product('B', 'Korea (KR)')], doc), []), ['B']);
});

test('후속 ②: 외국산이 있는 송장의 원산지 모르는 란은 확인 대상, 한국산 확정 란은 KR, 외국산 없는 송장은 예전대로 KR', () => {
  const doc = fresh_doc(); doc.shipper = { ...shipper };
  doc.items = { A: { ctn: 1, price: 5 }, B: { ctn: 1, price: 5 } } as never;
  const hs = (p: never, h: string) => ({ ...(p as object), hsk10: h, hs6: h.slice(0, 6) }) as never;
  const lanes = (ps: never[]) => build_lanes(product_lines(ps, doc), []).map((l) => lane_origin(l, doc) as { kind: string; code?: string });
  assert.deepEqual(lanes([product('A', 'China'), hs(product('B', null), '2103909090')]).map((c) => c.kind === 'code' ? c.code : c.kind), ['CN', 'fix']);
  assert.deepEqual(lanes([product('A', 'China'), hs(product('B', '대한민국'), '2103909090')]).map((c) => c.kind === 'code' ? c.code : c.kind), ['CN', 'KR']);
  assert.deepEqual(lanes([product('A', '대한민국'), hs(product('B', null), '2103909090')]).map((c) => c.kind === 'code' ? c.code : c.kind), ['KR', 'KR']);
  // 수량 0인 외국산 품목은 송장에 없는 것으로 본다
  doc.items.A = { ctn: 0, price: 5 } as never;
  assert.deepEqual(lanes([product('A', 'China'), hs(product('B', null), '2103909090')]).map((c) => c.kind === 'code' ? c.code : c.kind)[1], 'KR');
});
