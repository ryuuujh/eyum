// 싱가포르 SFA 공식 출처 재확인 알림(GET /api/regulations/notices)과 규제 탭 ‘재확인할 SFA 공식 자료’ 목록 시험.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_source_notices_test.mts
// - 날짜·건수를 고정하는 시나리오는 확인일을 고정한 가상 출처로 본다(7개 항목 → 6개 자료, 2026-12-05 확인).
//   → 89일째 2027-03-04, 90일째 2027-03-05, 91일째 2027-03-06 (본사 서울 날짜).
// - 운영 규칙 데이터(sg_rules.ts)와 실제 GET 라우트 시험은 현재 checked_on에서 기한을 계산한다.
//   담당자가 원문을 다시 읽고 checked_on을 정상적으로 갱신해도 그대로 통과해야 한다.
// - HOME의 읽음 기억 키는 notices_card.tsx와 같게 ‘탭:알림 id:감지 시각’으로 흉내 낸다(실제 HOME 화면은 격리 브라우저로 따로 확인).
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { list_sg_source_notices, sfa_documents, sfa_recheck_days, sg_recheck_documents, sg_recheck_href } from '../src/features/regulations/sg_source_notices.ts';
import { SgRecheckList } from '../src/features/regulations/sg_recheck_list.tsx';
import { sg_rules, sg_sources } from '../src/features/regulations/sg_rules.ts';
import type { RuleSource } from '../src/features/regulations/sg_rules.ts';

type List = ReturnType<typeof list_sg_source_notices>;
type Sources = Record<string, RuleSource>;
const kst = (text: string) => new Date(`${text}+09:00`);
const add_days = (date_key: string, days: number) => {
  const date = new Date(`${date_key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const start_of = (date_key: string) => kst(`${date_key}T00:00:00`);
const end_of = (date_key: string) => kst(`${date_key}T23:59:59`);
const id_and_time = (list: List) => list.notices.map(({ id, detected_at }) => ({ id, detected_at }));
// HOME notices_card.tsx: done_key = `${source.tab}:${id}:${detected_at}` ([확인]·[지우기]가 이 키를 브라우저에 기억)
const home_key = (notice: { id: string; detected_at: string }) => `regulations:${notice.id}:${notice.detected_at}`;
const home_unread = (list: List, read: Set<string>) => list.notices.filter((n) => n.state === 'unread' && !read.has(home_key(n))).length;
const render_list = (due_on: string, now: Date, sources?: Sources) => renderToStaticMarkup(createElement(SgRecheckList, { due_on, now, sources }));
const list_links = (html: string) => [...html.matchAll(/<li[^>]*><a href="([^"]+)" target="_blank" rel="noopener noreferrer">([^<]+)<\/a>/g)].map((m) => ({ url: m[1].replaceAll('&amp;', '&'), name: m[2].replaceAll('&amp;', '&') }));

// ── 가상 출처 ──
const fixed_checked_on = '2026-12-05';
const day89_end = end_of('2027-03-04');
const day90 = start_of('2027-03-05');
const day91 = kst('2027-03-06T15:30:00');
const v_url = {
  classification: 'https://www.sfa.gov.sg/test-only/classification',
  eggs: 'https://www.sfa.gov.sg/test-only/import-eggs',
  codes: 'https://www.sfa.gov.sg/test-only/product-codes.pdf',
  accreditation: 'https://www.sfa.gov.sg/test-only/accreditation',
  countries: 'https://www.sfa.gov.sg/test-only/approved-countries',
  overview: 'https://www.sfa.gov.sg/test-only/import-overview',
};
const v_name = {
  classification: '가상 · 일반 식품 분류(FAQ·분류표)',
  eggs: '가상 · 가공란 수입 요건',
  codes: '가상 · 제품 코드표',
  accreditation: '가상 · 해외 시설 승인',
  countries: '가상 · 승인 수출국 목록',
  overview: '가상 · 수입 절차',
};
const virtual_source = (id: string, url: string, title: string, checked_on = fixed_checked_on, document?: string): RuleSource =>
  ({ id, title, url, section: '가상 절', quote: [], checked_on, ...(document ? { document } : {}) });
function fixture(): Sources {
  return {
    v_class_faq: virtual_source('v_class_faq', v_url.classification, '가상 · 분류 FAQ', fixed_checked_on, v_name.classification),
    v_class_table: virtual_source('v_class_table', v_url.classification, '가상 · 분류표', fixed_checked_on, v_name.classification),
    v_eggs: virtual_source('v_eggs', v_url.eggs, v_name.eggs),
    v_codes: virtual_source('v_codes', `${v_url.codes}#page=32`, v_name.codes),
    v_accreditation: virtual_source('v_accreditation', v_url.accreditation, v_name.accreditation),
    v_countries: virtual_source('v_countries', v_url.countries, v_name.countries),
    v_overview: virtual_source('v_overview', v_url.overview, v_name.overview),
  };
}
const open_url = { ...v_url, codes: `${v_url.codes}#page=32` }; // 자료명을 누르면 여는 주소(첫 출처 항목의 원래 주소)
// 두 가상 규칙이 같은 출처를 함께 참조한다(운영 데이터의 두 규칙과 같은 형태)
const virtual_rules = [
  { id: 'v_rule_a', sources: ['v_class_faq', 'v_class_table', 'v_accreditation'] },
  { id: 'v_rule_b', sources: ['v_class_table', 'v_eggs', 'v_accreditation', 'v_countries', 'v_overview', 'v_codes'] },
];
const recheck = (sources: Sources, ids: string[], on: string) => {
  const next = structuredClone(sources);
  for (const id of ids) next[id].checked_on = on;
  return next;
};
const all_ids = Object.keys(fixture());
const quoted_names = (message: string) => [...message.matchAll(/‘([^’]+)’/g)].map((m) => m[1]);

test('가상 출처: 89일째까지 0건, 서울 90일째 0시부터 자료 6건이 HOME 한 줄(알림 1건)로 나오고 설명에 중복 없는 자료명 6개', () => {
  const sources = fixture();
  for (const now of [kst('2026-12-05T09:00:00'), start_of('2027-03-04'), day89_end, new Date('2027-03-04T14:59:59Z')]) {
    // 마지막 항목: 서울 3/5 0시 1초 전 = UTC 3/4 14:59:59. UTC 날짜로 세면 안 된다
    assert.deepEqual(list_sg_source_notices({ now, sources }), { available: true, unresolved: 0, notices: [] });
  }
  const at90 = list_sg_source_notices({ now: day90, sources });
  assert.equal(at90.unresolved, 1); // HOME에 반환한 알림 수
  assert.equal(at90.notices.length, 1);
  const [notice] = at90.notices;
  assert.equal(notice.id, 'sg_sfa_recheck:2027-03-05');
  assert.equal(notice.detected_at, '2027-03-04T15:00:00.000Z'); // 서울 3/5 0시 → HOME 카드 날짜 03/05
  assert.equal(notice.source_tab, '식품 규제');
  assert.equal(notice.category, 'SFA 출처 6건 재확인'); // HOME 기본 카드: 식품 규제 · SFA 출처 6건 재확인 · 03/05
  assert.equal(notice.state, 'unread');
  assert.equal(notice.link, '/regulations?country=sg&recheck=2027-03-05');
  assert.equal(notice.documents.length, 6);
  const names = quoted_names(notice.message);
  assert.equal(names.length, 6);
  assert.equal(new Set(names).size, 6);
  assert.deepEqual([...names].sort(), Object.values(v_name).sort());
  assert.ok(notice.message.startsWith('재확인 예정일 2027-03-05 · 남은 자료 6건:'));
  assert.ok(notice.message.includes('담당자가 원문을 다시 확인하면 해당 자료는 목록에서 제외됩니다.'));
  assert.ok(notice.message.includes(`${sfa_recheck_days}일마다 다시 확인하는 팀 내부 주기`));
  // 법령 변경 감지·내부 작업 표현을 쓰지 않는다
  for (const text of [notice.title, notice.category, notice.message]) {
    assert.ok(!/변경|개정|감지|규칙 데이터|확인일을 갱신|checked_on|sg_rules/.test(text), text);
  }
});

test('가상 출처: 90일째와 91일째(다른 시각) 조회의 알림 ID·감지 시각·응답이 같다', () => {
  const sources = fixture();
  const at90 = list_sg_source_notices({ now: day90, sources });
  assert.deepEqual(id_and_time(list_sg_source_notices({ now: day91, sources })), id_and_time(at90));
  assert.deepEqual(list_sg_source_notices({ now: end_of('2027-03-05'), sources }), at90);
  assert.deepEqual(list_sg_source_notices({ now: day91, sources }), at90);
});

test('가상 출처: 같은 원문을 두 규칙·두 절이 참조해도 자료 1건, #page가 달라도 같은 자료', () => {
  const sources = fixture();
  const shared = virtual_rules[0].sources.filter((id) => virtual_rules[1].sources.includes(id));
  assert.deepEqual(shared.sort(), ['v_accreditation', 'v_class_table']);
  const docs = list_sg_source_notices({ now: day90, sources }).notices[0].documents;
  assert.equal(new Set(docs.map((d) => d.name)).size, 6);
  for (const id of new Set(virtual_rules.flatMap((rule) => rule.sources))) {
    assert.equal(docs.filter((d) => d.source_ids.includes(id)).length, 1, id);
  }
  assert.deepEqual(docs.find((d) => d.name === v_name.classification)?.source_ids, ['v_class_faq', 'v_class_table']);
  const pdf = fixture();
  pdf.v_codes_p10 = virtual_source('v_codes_p10', `${v_url.codes}#page=10`, '가상 · 제품 코드표 10쪽');
  const with_pdf = list_sg_source_notices({ now: day90, sources: pdf }).notices[0];
  assert.equal(with_pdf.category, 'SFA 출처 6건 재확인');
  assert.deepEqual(with_pdf.documents.find((d) => d.name === v_name.codes)?.source_ids, ['v_codes', 'v_codes_p10']);
});

test('가상 출처 핵심 시나리오: HOME에서 6건 알림 확인(읽음) → 가공란만 재확인 → 같은 줄이 5건, 읽음 유지, 양쪽에서 가공란만 빠짐', () => {
  const sources = fixture();
  // ① HOME에서 6건짜리 알림을 [확인] → 읽음 키 기억
  const before = list_sg_source_notices({ now: day90, sources });
  assert.equal(before.notices[0].category, 'SFA 출처 6건 재확인');
  const read = new Set<string>();
  assert.equal(home_unread(before, read), 1);
  read.add(home_key(before.notices[0]));
  assert.equal(home_unread(before, read), 0);
  // ② 가공란 자료 하나만 원문 재확인(확인일 갱신)
  const rechecked = recheck(sources, ['v_eggs'], '2027-03-05');
  // ③ 다시 조회·새로고침(다른 시각) → 같은 줄(ID·감지 시각 그대로)이 5건, 읽음 유지
  for (const now of [day91, kst('2027-03-07T08:00:00')]) {
    const after = list_sg_source_notices({ now, sources: rechecked });
    assert.equal(after.unresolved, 1);
    assert.equal(after.notices.length, 1);
    const [line] = after.notices;
    assert.equal(line.id, before.notices[0].id);
    assert.equal(line.detected_at, before.notices[0].detected_at);
    assert.equal(line.link, before.notices[0].link);
    assert.equal(line.category, 'SFA 출처 5건 재확인');
    // ④ 안 읽은 알림 수가 다시 늘지 않는다
    assert.equal(home_unread(after, read), 0);
    // HOME 설명에서 가공란만 빠진다
    const names = quoted_names(line.message);
    assert.deepEqual([...names].sort(), Object.values(v_name).filter((n) => n !== v_name.eggs).sort());
    assert.ok(line.message.includes('남은 자료 5건'));
    // 규제 탭 원문 목록도 같은 5개·같은 순서, 링크는 각 원문 주소
    const docs = sg_recheck_documents(line.due_on, { now, sources: rechecked });
    assert.deepEqual(docs, line.documents);
    const links = list_links(render_list(line.due_on, now, rechecked));
    assert.deepEqual(links.map((l) => l.name), names);
    const expected_url = Object.fromEntries(Object.entries(v_name).map(([key, name]) => [name, open_url[key as keyof typeof open_url]]));
    for (const link of links) assert.equal(link.url, expected_url[link.name], link.name);
    assert.ok(!links.some((l) => l.url === v_url.eggs));
  }
});

test('가상 출처: 마지막 자료까지 재확인하면 묶음이 사라지고 예전 링크는 ‘재확인할 자료가 없습니다’, 다음 예정일은 새 알림', () => {
  const sources = fixture();
  const old = list_sg_source_notices({ now: day90, sources }).notices[0];
  // 3/5 가공란, 3/10 나머지 5건 재확인
  const step1 = recheck(sources, ['v_eggs'], '2027-03-05');
  const step2 = recheck(step1, all_ids.filter((id) => id !== 'v_eggs'), '2027-03-10');
  const now = kst('2027-03-10T12:00:00');
  assert.deepEqual(list_sg_source_notices({ now, sources: step2 }), { available: true, unresolved: 0, notices: [] });
  assert.deepEqual(sg_recheck_documents(old.due_on, { now, sources: step2 }), []);
  const empty_html = render_list(old.due_on, now, step2);
  assert.ok(empty_html.includes('이 날짜에 재확인할 자료가 없습니다.'));
  assert.equal(list_links(empty_html).length, 0);
  // 새 기준: 가공란 예정일 2027-06-03(89일째 6/2까지 없음), 나머지 2027-06-08 → 각각 새 ID
  assert.equal(list_sg_source_notices({ now: end_of('2027-06-02'), sources: step2 }).notices.length, 0);
  const egg_again = list_sg_source_notices({ now: start_of('2027-06-03'), sources: step2 });
  assert.deepEqual(egg_again.notices.map((n) => [n.id, n.category, n.detected_at]), [['sg_sfa_recheck:2027-06-03', 'SFA 출처 1건 재확인', '2027-06-02T15:00:00.000Z']]);
  assert.notEqual(egg_again.notices[0].id, old.id);
  assert.notEqual(home_key(egg_again.notices[0]), home_key(old)); // HOME에서는 새 안 읽음 알림
  // 날짜가 아니거나 예정일 전인 주소도 빈 목록
  assert.deepEqual(sg_recheck_documents('2027-06-08', { now: start_of('2027-06-03'), sources: step2 }), []);
  assert.deepEqual(sg_recheck_documents('not-a-date', { now, sources: step2 }), []);
  assert.ok(render_list('<script>', now, step2).includes('이 날짜에 재확인할 자료가 없습니다.'));
});

test('가상 출처: 예정일이 다른 자료가 함께 남아 있으면 날짜별 두 줄, 각 줄의 링크는 자기 날짜 자료만', () => {
  // 가공란·승인 수출국 목록은 12/1 확인(예정일 3/1), 나머지는 12/5 확인(예정일 3/5)
  const sources = recheck(fixture(), ['v_eggs', 'v_countries'], '2026-12-01');
  assert.equal(list_sg_source_notices({ now: end_of('2027-02-28'), sources }).notices.length, 0);
  const on_0301 = list_sg_source_notices({ now: start_of('2027-03-01'), sources });
  assert.deepEqual(on_0301.notices.map((n) => n.category), ['SFA 출처 2건 재확인']);
  const now = day90;
  const list = list_sg_source_notices({ now, sources });
  assert.equal(list.unresolved, 2);
  assert.deepEqual(list.notices.map((n) => [n.id, n.category, n.link]), [
    ['sg_sfa_recheck:2027-03-01', 'SFA 출처 2건 재확인', sg_recheck_href('2027-03-01')],
    ['sg_sfa_recheck:2027-03-05', 'SFA 출처 4건 재확인', sg_recheck_href('2027-03-05')],
  ]);
  // 3/1 줄이 3/5가 되어도 ID·감지 시각 그대로
  assert.deepEqual(id_and_time(on_0301)[0], id_and_time(list)[0]);
  const by_date = {
    '2027-03-01': [v_name.eggs, v_name.countries],
    '2027-03-05': [v_name.classification, v_name.codes, v_name.accreditation, v_name.overview],
  };
  for (const notice of list.notices) {
    const expected = by_date[notice.due_on as keyof typeof by_date].sort();
    assert.deepEqual(quoted_names(notice.message).sort(), expected);
    const params = new URL(notice.link, 'http://localhost').searchParams;
    assert.equal(params.get('country'), 'sg');
    const links = list_links(render_list(params.get('recheck')!, now, sources));
    assert.deepEqual(links.map((l) => l.name).sort(), expected);
  }
});

test('가상 출처: 한 원문의 한 절만 다시 읽으면 자료가 남고, 조회는 확인일을 바꾸지 않는다', () => {
  const sources = fixture();
  const partial = recheck(sources, ['v_class_faq'], '2027-03-05');
  assert.equal(list_sg_source_notices({ now: day91, sources: partial }).notices[0].category, 'SFA 출처 6건 재확인');
  const both = recheck(partial, ['v_class_table'], '2027-03-05');
  assert.equal(list_sg_source_notices({ now: day91, sources: both }).notices[0].category, 'SFA 출처 5건 재확인');

  const snapshot = structuredClone(sources);
  list_sg_source_notices({ now: day91, sources });
  sg_recheck_documents('2027-03-05', { now: day91, sources });
  render_list('2027-03-05', day91, sources);
  assert.deepEqual(sources, snapshot);
  const real_snapshot = structuredClone(sg_sources);
  list_sg_source_notices();
  list_sg_source_notices({ now: day91 });
  assert.deepEqual(sg_sources, real_snapshot);
});

test('가상 출처: 싱가포르 SFA 이외 출처와 확인일 없는 출처는 섞이지 않고 날짜를 지어내지 않는다', () => {
  const base = (id: string, url: string, checked_on = '2026-01-01') => virtual_source(id, url, `시험 출처 ${id}`, checked_on);
  const sources: Sources = {
    customs: base('customs', 'https://www.customs.gov.sg/doing-business/'),
    france: base('france', 'https://www.douane.gouv.fr/services-en-ligne/'),
    eu: base('eu', 'https://food.ec.europa.eu/horizontal-topics/'),
    look_alike: base('look_alike', 'https://sfa.gov.sg.example.com/page'),
    look_alike2: base('look_alike2', 'https://notsfa.gov.sg/page'),
    plain_http: base('plain_http', 'http://www.sfa.gov.sg/page'),
    other_agency: base('other_agency', 'https://ask.gov.sg/muis/questions/example'),
    other_path: base('other_path', 'https://ask.gov.sg/sfa/topics/example'),
    ask_look_alike: base('ask_look_alike', 'https://ask.gov.sg.example.com/sfa/questions/example'),
    bad_url: base('bad_url', 'sfa.gov.sg/page'),
    no_date: base('no_date', 'https://www.sfa.gov.sg/a', ''),
    bad_date: base('bad_date', 'https://www.sfa.gov.sg/b', '2026-02-30'),
    // checked_on 칸 자체가 없는 출처(기본값이 끼지 않게 직접 만든다)
    missing_date: { id: 'missing_date', title: '시험 출처', url: 'https://www.sfa.gov.sg/c', section: '', quote: [] } as unknown as RuleSource,
    sfa_sub: base('sfa_sub', 'https://go.sfa.gov.sg/x'),
    sfa_ask: base('sfa_ask', 'https://ask.gov.sg/sfa/questions/example'),
  };
  const list = list_sg_source_notices({ now: day90, sources });
  assert.equal(list.notices.length, 1);
  assert.deepEqual(list.notices[0].documents.flatMap(d => d.source_ids).sort(), ['sfa_ask', 'sfa_sub']);
  assert.equal(list.notices[0].documents[0].last_checked_on, '2026-01-01');
  assert.equal(list.notices[0].detected_at, '2026-03-31T15:00:00.000Z');
  assert.deepEqual(list_sg_source_notices({ now: day90, sources: {} }), { available: true, unresolved: 0, notices: [] });
});

test('규제 탭 페이지: 싱가포르 + recheck 주소만 공식 자료 목록을 보이고 제품 검토는 띄우지 않는다', async () => {
  const { default: RegulationsPage } = await import('../src/app/regulations/page.tsx');
  const child = async (query: Record<string, unknown>) => {
    const element = (await RegulationsPage({ searchParams: Promise.resolve(query) as never })) as ReactElement<{ children: ReactElement<{ due_on?: string }> }>;
    assert.ok(isValidElement(element));
    return element.props.children;
  };
  const sg = await child({ country: 'sg', recheck: '2027-03-05' });
  assert.equal(sg.type, SgRecheckList);
  assert.equal(sg.props.due_on, '2027-03-05');
  for (const query of [{ country: 'sg' }, { country: 'fr', recheck: '2027-03-05' }, { recheck: '2027-03-05' }, { country: 'sg', recheck: ['a', 'b'] }]) {
    const other = await child(query);
    assert.notEqual(other.type, SgRecheckList, JSON.stringify(query));
    assert.equal((other.type as { name?: string }).name, 'SelectedProducts', JSON.stringify(query));
  }
});

// ── 운영 규칙 데이터: 규칙 수·확인일을 고정하지 않고 현재 값에서 기한을 계산한다 ──
function real_plan() {
  const docs = sfa_documents();
  const dues = [...new Set(docs.map((d) => d.due_on))].sort();
  return { docs, dues, first_due: dues[0], last_due: dues[dues.length - 1] };
}

test('운영 규칙 데이터: 현재 확인일 기준으로 예정일별 묶음·고정 ID·중복 없는 자료명·SFA 원문만', () => {
  const { docs, dues, first_due, last_due } = real_plan();
  assert.ok(docs.length > 0, 'SFA 공식 출처가 하나 이상 있어야 한다');
  for (const rule of sg_rules) for (const id of rule.sources) assert.ok(sg_sources[id], `${rule.id} → ${id}`);
  assert.equal(new Set(docs.map((d) => d.name)).size, docs.length, '자료명이 겹치면 HOME 설명에서 구별할 수 없다');

  assert.equal(list_sg_source_notices({ now: end_of(add_days(first_due, -1)) }).notices.length, 0);
  assert.ok(list_sg_source_notices({ now: start_of(first_due) }).notices.length > 0);
  const all = list_sg_source_notices({ now: start_of(last_due) });
  assert.equal(all.unresolved, dues.length);
  assert.deepEqual(all.notices.map((n) => n.due_on), dues);
  assert.equal(all.notices.reduce((sum, n) => sum + n.documents.length, 0), docs.length);
  assert.deepEqual(list_sg_source_notices({ now: end_of(add_days(last_due, 1)) }), all);
  for (const notice of all.notices) {
    assert.equal(notice.id, `sg_sfa_recheck:${notice.due_on}`);
    assert.equal(notice.category, `SFA 출처 ${notice.documents.length}건 재확인`);
    assert.deepEqual(quoted_names(notice.message), notice.documents.map((d) => d.name));
    for (const doc of notice.documents) assert.match(doc.url, /^https:\/\/(?:www\.sfa\.gov\.sg\/|ask\.gov\.sg\/sfa\/questions\/[a-z0-9]+$)/);
  }
  const notice_documents = all.notices.flatMap((notice) => notice.documents);
  for (const id of ['sfa_prepacked_labelling', 'sfa_permit_codes']) {
    assert.equal(notice_documents.filter(doc => doc.source_ids.includes(id)).length, 1, id);
  }
  for (const id of new Set(sg_rules.flatMap((rule) => rule.sources))) {
    const hostname = new URL(sg_sources[id].url).hostname;
    const is_sfa = hostname === 'sfa.gov.sg' || hostname.endsWith('.sfa.gov.sg');
    const matches = notice_documents.filter((document) => document.source_ids.includes(id));
    assert.equal(matches.length, is_sfa ? 1 : 0, id);
  }
});

test('운영 규칙 데이터: 가공란 자료만 재확인하면 그 자료만 빠지고 다른 묶음·같은 묶음의 ID·감지 시각은 그대로다', () => {
  const { last_due } = real_plan();
  const egg = sg_sources.sfa_import_eggs;
  assert.ok(egg, '가공란 수입 요건 출처(sfa_import_eggs)');
  const now = start_of(last_due);
  const before = list_sg_source_notices({ now });
  const egg_notice = before.notices.find((n) => n.documents.some((d) => d.source_ids.includes('sfa_import_eggs')))!;
  const egg_doc = egg_notice.documents.find((d) => d.source_ids.includes('sfa_import_eggs'))!;
  const read = new Set(before.notices.map(home_key)); // HOME에서 모두 [확인]

  const after = list_sg_source_notices({ now: end_of(add_days(last_due, 1)), sources: recheck(sg_sources, egg_doc.source_ids, last_due) });
  assert.equal(home_unread(after, read), 0);
  for (const notice of before.notices) {
    const same = after.notices.find((n) => n.id === notice.id);
    const expected = notice.documents.filter((d) => d.url !== egg_doc.url);
    if (!expected.length) { assert.equal(same, undefined); continue; }
    assert.ok(same, notice.id);
    assert.equal(same.detected_at, notice.detected_at);
    assert.deepEqual(same.documents, expected);
    assert.equal(same.category, `SFA 출처 ${expected.length}건 재확인`);
    assert.ok(!same.message.includes(`‘${egg_doc.name}’`));
  }
});

test('실제 GET 라우트 응답: 첫 기한 전날 빈 목록, 기한일부터 예정일별 알림, 다음 날에도 같은 응답', async (t) => {
  const { GET, dynamic } = await import('../src/app/api/regulations/notices/route.ts');
  assert.equal(dynamic, 'force-dynamic');
  const { dues, first_due, last_due } = real_plan();
  t.after(() => mock.timers.reset());

  mock.timers.enable({ apis: ['Date'], now: end_of(add_days(first_due, -1)).getTime() });
  assert.deepEqual(await (await GET()).json(), { available: true, unresolved: 0, notices: [] });

  mock.timers.setTime(start_of(first_due).getTime());
  assert.deepEqual(await (await GET()).json(), JSON.parse(JSON.stringify(list_sg_source_notices({ now: start_of(first_due) }))));

  mock.timers.setTime(start_of(last_due).getTime());
  const response = await GET();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.available, true);
  assert.equal(body.unresolved, dues.length);
  assert.equal(body.notices.length, dues.length);
  for (const notice of body.notices) {
    for (const key of ['id', 'source_tab', 'title', 'message', 'detected_at', 'state', 'link', 'category', 'kind']) assert.equal(typeof notice[key], 'string', key);
    assert.ok(!Number.isNaN(Date.parse(notice.detected_at)));
    assert.equal(notice.link, `/regulations?country=sg&recheck=${notice.due_on}`);
  }
  mock.timers.setTime(kst(`${add_days(last_due, 1)}T15:30:00`).getTime());
  assert.deepEqual(await (await GET()).json(), body);
});

// ── PR #45 검토(2026-12-08) 넓힌 입력 ──
test('주소 모양만 다른 같은 원문(www 유무·끝 /·user@·utm_ 꼬리·#쪽·앞뒤 공백·대문자 호스트)은 자료 1건, 여는 주소에 user@·utm_ 없음', () => {
  const base = 'https://www.sfa.gov.sg/test-only/same-doc';
  const variants = [base, `${base}/`, 'https://sfa.gov.sg/test-only/same-doc', `${base}?utm_source=kakao&utm_medium=chat`, 'https://user@www.sfa.gov.sg/test-only/same-doc', `${base}#page=3`, `  ${base}  `, 'HTTPS://WWW.SFA.GOV.SG/test-only/same-doc'];
  const sources: Sources = Object.fromEntries(variants.map((url, i) => [`v${i}`, virtual_source(`v${i}`, url, `가상 · 같은 자료 ${i}`)]));
  const list = list_sg_source_notices({ now: day90, sources });
  assert.equal(list.notices.length, 1);
  assert.equal(list.notices[0].category, 'SFA 출처 1건 재확인');
  assert.equal(list.notices[0].documents.length, 1);
  assert.equal(list.notices[0].documents[0].source_ids.length, variants.length);
  const html = render_list('2027-03-05', day90, sources);
  assert.equal(list_links(html).length, 1);
  assert.ok(!html.includes('user@') && !html.includes('utm_'), html);
});

test('추적 꼬리가 아닌 ?값이 다르면 다른 문서로 본다(같은 PDF의 다른 판 등)', () => {
  const sources: Sources = {
    a: virtual_source('a', 'https://www.sfa.gov.sg/test-only/doc?id=1', '가상 · 문서 1'),
    b: virtual_source('b', 'https://www.sfa.gov.sg/test-only/doc?id=2', '가상 · 문서 2'),
    c: virtual_source('c', 'https://www.sfa.gov.sg/test-only/doc?id=1&utm_campaign=x', '가상 · 문서 1 다른 링크'),
  };
  const docs = list_sg_source_notices({ now: day90, sources }).notices[0].documents;
  assert.equal(docs.length, 2);
  assert.deepEqual(docs.map((d) => d.source_ids.length).sort(), [1, 2]);
});

test('운영 규칙 데이터: 확인일이 오늘(서울)보다 늦은 출처가 없다(오타면 알림이 그만큼 늦어진다)', () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  for (const source of Object.values(sg_sources)) assert.ok(source.checked_on <= today, `${source.id} checked_on ${source.checked_on} > ${today}`);
});

test('규제 탭 목록: 날짜가 아닌 recheck 값은 화면에 그대로 보이지 않는다', () => {
  for (const bad of ['garbage<b>x</b>', '2027-02-30', '2027-3-5']) {
    const html = render_list(bad, day90, fixture());
    assert.ok(!html.includes('garbage') && !html.includes('2027-02-30') && !html.includes('2027-3-5'), html);
    assert.ok(html.includes('재확인 예정일을 알 수 없는 주소입니다'));
    assert.ok(html.includes('이 날짜에 재확인할 자료가 없습니다.'));
  }
});
