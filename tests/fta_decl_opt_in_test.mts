// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/fta_decl_opt_in_test.mts
// #39 6차 리뷰 C2: FTA 원산지신고 문안은 기본으로 끄고 담당자가 켤 때만 넣는다. 품목이 모두 비원산지면 켜도 넣지 않는다
import assert from 'node:assert/strict';
import test from 'node:test';
import * as calc from '@/features/export_documents/calc';
import { fresh_doc } from '@/features/export_documents/defaults';
import { normalize_doc } from '@/features/export_documents/storage';
import { fta_decision } from '@/features/export_documents/fta_origin';

const prod = (code: string, origin: string | null) => ({ code, name_ko: code, name_en: code, net_content: 1, net_unit: 'g', hs6: '190590', hsk10: '1905909090', hs_pending: null,
  units_per_ctn: 10, ctn_net_kg: 2, ctn_gross_kg: 3, ctn_size_cm: null, unit_gross_g: null, origin_country: origin, origin_pending: null });
const run = (origins: (string | null)[], on: boolean) => {
  const d = fresh_doc();
  d.items = Object.fromEntries(origins.map((_, i) => [`p${i}`, { ctn: 1, price: 10 }])) as never;
  const lines = calc.product_lines(origins.map((o, i) => prod(`p${i}`, o)) as never, d);
  const fta = fta_decision('fr', 20, 'EUR', null, calc.origin_unknown(lines, []), { on, all_foreign: calc.origin_all_foreign(lines, []) });
  return { fta: fta!, D: calc.form_data(d, 'fr', lines, [], fta) };
};

test('새 송장·예전 저장본은 문안 끔', () => {
  assert.equal(fresh_doc().fta_decl_for, null);
  assert.equal(normalize_doc({ inv_no: 'old' } as never).fta_decl_for, null);
});

test('제조국이 확인된 한국산이어도 기본(끔)은 문안 없음, 켤 수 있다고 안내', () => {
  const { fta, D } = run(['대한민국'], false);
  assert.equal(fta.add, false);
  assert.equal(fta.can_on, true);
  assert.match(fta.note, /\[원산지신고 문안 넣기\]/);
  assert.equal(D.origin_decl, undefined);
  assert.ok(!D.ci.some((x) => /Non-originating/.test(x.desc)));
});

test('켜면 문안 + 한국 외 품목에만 Non-originating', () => {
  const { fta, D } = run(['대한민국', 'China'], true);
  assert.equal(fta.add, true);
  assert.ok(D.origin_decl);
  assert.deepEqual(D.ci.map((x) => /Non-originating/.test(x.desc)), [false, true]);
});

test('모든 품목이 비원산지(China)면 켜도 문안 없음·표시 없음·켜기 숨김', () => {
  for (const on of [false, true]) {
    const { fta, D } = run(['China', '중국'], on);
    assert.equal(fta.add, false);
    assert.equal(fta.can_on, false);
    assert.match(fta.note, /모든 품목의 원산지가 한국이 아니라/);
    assert.equal(D.origin_decl, undefined);
    assert.ok(!D.ci.some((x) => /Non-originating/.test(x.desc)));
  }
});

test('원산지 빈 품목이 있으면 켜도 문안 없음 (기존 규칙 유지)', () => {
  const { fta } = run(['대한민국', null], true);
  assert.equal(fta.add, false);
  assert.equal(fta.can_on, false);
  assert.match(fta.note, /원산지를 확인하지 않은 품목/);
});

test('6,000유로 초과는 켜도 문안 없음, 켜기 숨김', () => {
  const fta = fta_decision('fr', 7000, 'EUR', null, [], { on: true })!;
  assert.equal(fta.add, false);
  assert.equal(fta.can_on, false);
});

test('origin_all_foreign: 품목 없음·한국 섞임은 false', () => {
  assert.equal(calc.origin_all_foreign([], []), false);
});

test('#39 7차 리뷰 ②: 프랑스(한-EU)에서 켠 뒤 스위스(한-EFTA)로 바꾸면 꺼지고 다시 확인 안내, 같은 협정(독일)은 유지', () => {
  const fr = fta_decision('fr', 20, 'EUR', null, [], { on_for: '한-EU FTA' })!;
  assert.equal(fr.add, true);
  const de = fta_decision('de', 20, 'EUR', null, [], { on_for: '한-EU FTA' })!;
  assert.equal(de.add, true);
  const ch = fta_decision('ch', 20, 'EUR', null, [], { on_for: '한-EU FTA' })!;
  assert.equal(ch.add, false);
  assert.equal(ch.can_on, true);
  assert.equal(ch.check, true);
  assert.match(ch.note, /협정이 달라졌습니다 \(한-EU FTA에서 켰음\)/);
  const gb = fta_decision('gb', 20, 'EUR', null, [], { on_for: '한-EU FTA' })!;
  assert.equal(gb.add, false);
  assert.equal(fta_decision('ch', 20, 'EUR', null, [], { on_for: '한-EFTA FTA' })!.add, true);
  assert.equal(fta_decision('ch', 20, 'EUR', null, [], { on_for: null })!.check, false);
});
