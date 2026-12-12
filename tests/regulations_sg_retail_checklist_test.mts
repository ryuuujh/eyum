import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChecklistResult } from '../src/features/regulations/checklist_result.tsx';
import { history_print_html } from '../src/features/regulations/history_print.ts';
import { SavedResult } from '../src/features/regulations/review_history.tsx';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { bundled_sg_reference } from '../src/features/regulations/sg_rules.ts';
import { snapshot_rule_checked_on } from '../src/features/regulations/snapshot_rule_dates.ts';
import { saved, text_of } from './history_print_helpers.mts';
import { countries, virtual_product } from './screen_sim_helpers.mts';

const product = virtual_product('test-retail/a&b', '가상 포장 식품', [{ id: 'p1', name: '시험 원료', animal: '없음' }]);
const label_id = 'sg_retail_label';
const label_name = '싱가포르 판매용 영문 라벨 확인';
const hs_code = /(?:HS\s*8자리|8자리\s*HS)/i;
const sfa_code = /SFA(?:의|가 부여한)?\s*(?:제품|품목)\s*코드/i;

function current_snapshot(country: keyof typeof countries) {
  return build_snapshot(countries[country], product, {}, {}, undefined, undefined, ['ccp']);
}

test('싱가포르 사전포장 판매용 영문 라벨 확인은 별도 준비 업무이며 프랑스 검토에는 붙지 않는다', () => {
  const rows = current_snapshot('sg').groups.flatMap((group) => group.rows);
  const label = rows.find((row) => row.id === label_id);
  assert.ok(label);
  assert.equal(label.status, '필수');
  assert.equal(label.ready, false);
  assert.match(label.name, new RegExp(label_name));
  const label_copy = [label.reason, ...(label.follow_ups ?? []).map((task) => task.action)].join(' ');
  for (const item of [/사전\s*포장/, /원재료/, /원산지/, /로트/, /수입자/, /주소/]) assert.match(label_copy, item);
  assert.ok([label.source, ...(label.more_sources ?? [])].some((source) => source.url.includes('cmvhqfpqc01dj2w01vrhm0yrr')));
  const fr = current_snapshot('fr');
  assert.ok(fr.groups.every((group) => group.rows.every((row) => row.id !== label_id && row.id !== 'ccp')));
});

test('싱가포르 CCP 한 행에 신고 전 HS·SFA 제품코드 확인을 안내하고 기존 CCP 체크를 보존한다', () => {
  const rows = current_snapshot('sg').groups.flatMap((group) => group.rows);
  const permits = rows.filter((row) => row.id === 'ccp');
  assert.equal(permits.length, 1);
  const [permit] = permits;
  assert.equal(permit.status, '필수');
  assert.equal(permit.ready, true);
  assert.match(permit.owner, /수입자.*신고\s*대리인/);
  const permit_copy = [permit.name, permit.reason, ...(permit.follow_ups ?? []).map((task) => task.action)].join(' ');
  for (const term of [hs_code, sfa_code, /후보/, /TradeNet/i]) assert.match(permit_copy, term);
  assert.ok([permit.source, ...(permit.more_sources ?? [])].some((source) => source.url.includes('cmh4kri1e00dq13ynx750yi7g')));
});

test('PDF 머리말은 새 SFA 자료의 확인일만 공식 일자에 추가하고 시연용 수입허가 안내 일자는 제외한다', () => {
  const reference = structuredClone(bundled_sg_reference);
  const guide_day = '2011-05-13';
  const code_day = '2013-08-19';
  const label_day = '2014-10-09';
  reference.guides.permit.checked_on = guide_day;
  reference.sources.sfa_permit_codes.checked_on = code_day;
  reference.sources.sfa_prepacked_labelling.checked_on = label_day;
  const snapshot = build_snapshot(countries.sg, { ...product, sg_reference: reference }, {}, {});
  const printed_days = snapshot_rule_checked_on(snapshot).split(' · ');
  assert.ok(printed_days.includes(code_day));
  assert.ok(printed_days.includes(label_day));
  assert.ok(!printed_days.includes(guide_day));
});

test('③ 현재 검토는 라벨링 화면으로 이어지고, 저장한 두 이력은 상세와 PDF에서 각각 저장 당시 행과 문구를 쓴다', async () => {
  const snapshot = current_snapshot('sg');
  const props = {
    country: countries.sg, product, answers: {}, texts: {}, filter: '전체' as const, set_filter() {}, actions: null,
    ready: [], set_ready() {}, children: null,
  };
  const markup = renderToStaticMarkup(createElement(ChecklistResult, props));
  const label_links = [...markup.matchAll(/href="(\/labels\?[^"]*)"/g)].map((match) => new URL(match[1].replaceAll('&amp;', '&'), 'http://localhost'));
  assert.equal(label_links.length, 1);
  assert.equal(label_links[0].searchParams.get('country'), 'sg');
  assert.equal(label_links[0].searchParams.get('product'), product.code);
  assert.match(text_of(markup), new RegExp(label_name));

  const legacy = structuredClone(snapshot);
  legacy.groups = legacy.groups.map((group) => ({ ...group, rows: group.rows.filter((row) => row.id !== label_id).map((row) =>
    row.id === 'ccp' ? { id: 'ccp', name: '수입허가 (CCP)', status: '필수', owner: '현지 수입자·신고대리인', timing: '선적별',
      reason: '저장 당시 수입허가 신청 안내', source: bundled_sg_reference.guides.permit, ready: true } : row) }));
  legacy.tasks = [];
  const [new_record, old_record] = await saved([{ snapshot, title: '이번 검토' }, { snapshot: legacy, title: '이전 검토' }]);
  for (const [record, has_new_rows] of [[new_record, true], [old_record, false]] as const) {
    const detail = renderToStaticMarkup(createElement(SavedResult, { snapshot: record.snapshot, filter: '전체', set_filter() {} }));
    const pdf = history_print_html(record.summary, record.snapshot);
    for (const html of [detail, pdf]) {
      const text = text_of(html);
      assert.equal(text.includes(label_name), has_new_rows);
      assert.equal(sfa_code.test(text), has_new_rows);
      if (has_new_rows) assert.match(text, hs_code);
      assert.match(text, /수입허가/);
    }
    if (!has_new_rows) assert.match(text_of(detail), /저장 당시 수입허가 신청 안내/);
  }
});
