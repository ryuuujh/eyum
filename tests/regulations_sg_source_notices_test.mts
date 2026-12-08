// 싱가포르 SFA 공식 출처 재확인 알림(GET /api/regulations/notices) 시험.
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_source_notices_test.mts
// - 89·90·91일 경계, 중복 제거, 확인일 갱신은 확인일을 2026-12-05로 고정한 가상 출처로 검증한다.
//   → 89일째 2027-03-04, 90일째 2027-03-05, 91일째 2027-03-06 (본사 서울 날짜).
// - 운영 규칙 데이터(sg_rules.ts)와 실제 GET 라우트 시험은 규칙 수·확인일을 고정하지 않고 현재 데이터에서 기한을 계산한다.
//   담당자가 원문을 다시 읽고 checked_on을 정상적으로 갱신해도 그대로 통과해야 한다.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { list_sg_source_notices, sfa_recheck_days } from '../src/features/regulations/sg_source_notices.ts';
import { sg_rules, sg_sources } from '../src/features/regulations/sg_rules.ts';
import type { RuleSource } from '../src/features/regulations/sg_rules.ts';

type List = ReturnType<typeof list_sg_source_notices>;
const kst = (text: string) => new Date(`${text}+09:00`);
const add_days = (date_key: string, days: number) => {
  const date = new Date(`${date_key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const start_of = (date_key: string) => kst(`${date_key}T00:00:00`);
const end_of = (date_key: string) => kst(`${date_key}T23:59:59`);
const id_and_time = (list: List) => list.notices.map(({ id, detected_at }) => ({ id, detected_at }));
const doc_url = (url: string) => url.split('#')[0];

// ── 가상 출처: 7개 항목 → 6개 자료(같은 페이지의 두 절, #page가 붙은 PDF 포함), 모두 2026-12-05 확인 ──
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
function virtual_source(id: string, url: string, title: string, checked_on = fixed_checked_on): RuleSource {
  return { id, title, url, section: '가상 절', quote: [], checked_on };
}
function fixture(): Record<string, RuleSource> {
  return {
    v_class_faq: virtual_source('v_class_faq', v_url.classification, '가상 · 분류 FAQ'),
    v_class_table: virtual_source('v_class_table', v_url.classification, '가상 · 분류표'),
    v_eggs: virtual_source('v_eggs', v_url.eggs, '가상 · 가공란 수입 요건'),
    v_codes: virtual_source('v_codes', `${v_url.codes}#page=32`, '가상 · 제품 코드표'),
    v_accreditation: virtual_source('v_accreditation', v_url.accreditation, '가상 · 해외 시설 승인'),
    v_countries: virtual_source('v_countries', v_url.countries, '가상 · 승인 수출국 목록'),
    v_overview: virtual_source('v_overview', v_url.overview, '가상 · 수입 절차'),
  };
}
// 두 가상 규칙이 같은 출처를 함께 참조한다(운영 데이터의 두 규칙과 같은 형태)
const virtual_rules = [
  { id: 'v_rule_a', sources: ['v_class_faq', 'v_class_table', 'v_accreditation'] },
  { id: 'v_rule_b', sources: ['v_class_table', 'v_eggs', 'v_accreditation', 'v_countries', 'v_overview', 'v_codes'] },
];
const by_url = (list: List, url: string) => list.notices.find((n) => n.url === url);

test('가상 출처: 89일째(마지막 초까지)는 0건, 정확히 90일째 0시부터 알림이 나온다', () => {
  const sources = fixture();
  for (const now of [kst('2026-12-05T09:00:00'), start_of('2027-03-04'), day89_end, new Date('2027-03-04T14:59:59Z')]) {
    // 마지막 항목: 서울 3/5 0시 1초 전 = UTC 3/4 14:59:59. UTC 날짜로 세면 안 된다
    assert.deepEqual(list_sg_source_notices({ now, sources }), { available: true, unresolved: 0, notices: [] });
  }
  const at90 = list_sg_source_notices({ now: day90, sources });
  assert.equal(at90.notices.length, 6);
  assert.equal(at90.unresolved, 6);
  for (const notice of at90.notices) {
    assert.equal(notice.last_checked_on, fixed_checked_on);
    assert.equal(notice.due_on, '2027-03-05');
    assert.equal(notice.detected_at, '2027-03-04T15:00:00.000Z');
    assert.equal(notice.state, 'unread');
    assert.equal(notice.link, '/regulations?country=sg');
    assert.equal(notice.source_tab, '식품 규제');
    assert.equal(notice.category, 'SFA 출처 재확인');
    assert.ok(notice.message.includes('다시 확인할 시점'));
    // 법령이 바뀌었다는 뜻을 담지 않는다
    assert.ok(!/변경|개정|바뀌었습니다/.test(notice.title + notice.category + notice.message));
    assert.ok(notice.message.includes('바뀌었다는 뜻은 아닙니다'));
  }
});

test('가상 출처: 90일째와 91일째(다른 시각) 조회의 알림 ID·감지 시각이 같다', () => {
  const sources = fixture();
  const at90 = list_sg_source_notices({ now: day90, sources });
  assert.deepEqual(id_and_time(list_sg_source_notices({ now: day91, sources })), id_and_time(at90));
  assert.deepEqual(id_and_time(list_sg_source_notices({ now: end_of('2027-03-05'), sources })), id_and_time(at90));
  assert.deepEqual(list_sg_source_notices({ now: day91, sources }), at90);
});

test('가상 출처: 같은 출처를 두 규칙이 참조해도, 같은 자료를 두 출처 항목이 가리켜도 한 건이다', () => {
  const sources = fixture();
  const shared = virtual_rules[0].sources.filter((id) => virtual_rules[1].sources.includes(id));
  assert.deepEqual(shared.sort(), ['v_accreditation', 'v_class_table']);
  const list = list_sg_source_notices({ now: day90, sources });
  assert.equal(new Set(list.notices.map((n) => n.id)).size, list.notices.length);
  assert.equal(new Set(list.notices.map((n) => n.url)).size, list.notices.length);
  for (const id of new Set(virtual_rules.flatMap((rule) => rule.sources))) {
    assert.equal(list.notices.filter((n) => n.source_ids.includes(id)).length, 1, id);
  }
  // 같은 페이지의 두 절은 한 건
  assert.deepEqual(by_url(list, v_url.classification)?.source_ids, ['v_class_faq', 'v_class_table']);
  // PDF의 #page가 달라도 같은 자료
  const pdf = fixture();
  pdf.v_codes_p10 = virtual_source('v_codes_p10', `${v_url.codes}#page=10`, '가상 · 제품 코드표 10쪽');
  const with_pdf = list_sg_source_notices({ now: day90, sources: pdf });
  assert.equal(with_pdf.notices.length, 6);
  assert.deepEqual(by_url(with_pdf, v_url.codes)?.source_ids, ['v_codes', 'v_codes_p10']);
});

test('가상 출처: 6건 중 가공란 자료만 재확인하면 그 건만 빠지고 나머지 5건의 ID·감지 시각은 그대로다', () => {
  const sources = fixture();
  const before = list_sg_source_notices({ now: day90, sources });
  const old_egg = by_url(before, v_url.eggs)!;
  assert.ok(old_egg);

  const rechecked = fixture();
  rechecked.v_eggs.checked_on = '2027-03-05';
  const after = list_sg_source_notices({ now: day91, sources: rechecked });
  assert.equal(after.notices.length, 5);
  assert.equal(after.unresolved, 5);
  assert.equal(by_url(after, v_url.eggs), undefined);
  assert.ok(!after.notices.some((n) => n.id === old_egg.id));
  assert.deepEqual(id_and_time(after), id_and_time(before).filter((item) => item.id !== old_egg.id));
  // 나머지 5건은 응답 내용 전체가 그대로
  assert.deepEqual(after.notices, before.notices.filter((n) => n.id !== old_egg.id));

  // 가공란 자료의 새 기준: 89일째(2027-06-02) 없음, 90일째(2027-06-03) 새 ID·감지 시각으로 다시 나옴
  assert.equal(by_url(list_sg_source_notices({ now: end_of('2027-06-02'), sources: rechecked }), v_url.eggs), undefined);
  const renewed = by_url(list_sg_source_notices({ now: start_of('2027-06-03'), sources: rechecked }), v_url.eggs)!;
  assert.notEqual(renewed.id, old_egg.id);
  assert.equal(renewed.id.split(':')[1], old_egg.id.split(':')[1]); // 같은 자료 키, 새 확인일
  assert.equal(renewed.last_checked_on, '2027-03-05');
  assert.equal(renewed.detected_at, '2027-06-02T15:00:00.000Z');
});

test('가상 출처: 같은 페이지의 한 절만 다시 읽으면 기존 건이 남고, 조회는 확인일을 바꾸지 않는다', () => {
  const sources = fixture();
  const old_notice = by_url(list_sg_source_notices({ now: day90, sources }), v_url.classification)!;
  const partial = fixture();
  partial.v_class_faq.checked_on = '2027-03-05';
  assert.deepEqual(by_url(list_sg_source_notices({ now: day91, sources: partial }), v_url.classification), old_notice);
  partial.v_class_table.checked_on = '2027-03-05';
  assert.equal(by_url(list_sg_source_notices({ now: day91, sources: partial }), v_url.classification), undefined);

  const snapshot = structuredClone(sources);
  list_sg_source_notices({ now: day91, sources });
  list_sg_source_notices({ sources });
  assert.deepEqual(sources, snapshot);
  const real_snapshot = structuredClone(sg_sources);
  list_sg_source_notices();
  list_sg_source_notices({ now: day91 });
  assert.deepEqual(sg_sources, real_snapshot);
});

test('가상 출처: 싱가포르 SFA 이외 출처와 확인일 없는 출처는 섞이지 않고 날짜를 지어내지 않는다', () => {
  const base = (id: string, url: string, checked_on = '2026-01-01') => virtual_source(id, url, '시험 출처', checked_on);
  const sources: Record<string, RuleSource> = {
    customs: base('customs', 'https://www.customs.gov.sg/doing-business/'),
    france: base('france', 'https://www.douane.gouv.fr/services-en-ligne/'),
    eu: base('eu', 'https://food.ec.europa.eu/horizontal-topics/'),
    look_alike: base('look_alike', 'https://sfa.gov.sg.example.com/page'),
    look_alike2: base('look_alike2', 'https://notsfa.gov.sg/page'),
    plain_http: base('plain_http', 'http://www.sfa.gov.sg/page'),
    bad_url: base('bad_url', 'sfa.gov.sg/page'),
    no_date: base('no_date', 'https://www.sfa.gov.sg/a', ''),
    bad_date: base('bad_date', 'https://www.sfa.gov.sg/b', '2026-02-30'),
    // checked_on 칸 자체가 없는 출처(기본값이 끼지 않게 직접 만든다)
    missing_date: { id: 'missing_date', title: '시험 출처', url: 'https://www.sfa.gov.sg/c', section: '', quote: [] } as unknown as RuleSource,
    sfa_sub: base('sfa_sub', 'https://go.sfa.gov.sg/x'),
  };
  const list = list_sg_source_notices({ now: day90, sources });
  assert.deepEqual(list.notices.map((n) => n.source_ids), [['sfa_sub']]);
  assert.equal(list.notices[0].last_checked_on, '2026-01-01');
  assert.equal(list.notices[0].detected_at, '2026-03-31T15:00:00.000Z');
  assert.deepEqual(list_sg_source_notices({ now: day90, sources: {} }), { available: true, unresolved: 0, notices: [] });
});

// ── 운영 규칙 데이터: 규칙 수·확인일을 고정하지 않고 현재 값에서 기한을 계산한다 ──
const is_sfa = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && (hostname === 'sfa.gov.sg' || hostname.endsWith('.sfa.gov.sg'));
  } catch {
    return false;
  }
};
function real_documents() {
  const docs = new Map<string, RuleSource[]>();
  for (const source of Object.values(sg_sources)) {
    if (!is_sfa(source.url) || !/^\d{4}-\d{2}-\d{2}$/.test(source.checked_on ?? '')) continue;
    const url = doc_url(source.url);
    docs.set(url, [...(docs.get(url) ?? []), source]);
  }
  const due = (group: RuleSource[]) => add_days(group.map((s) => s.checked_on).sort()[0], sfa_recheck_days);
  const dues = [...docs.values()].map(due).sort();
  return { docs, first_due: dues[0], last_due: dues[dues.length - 1] };
}

test('운영 규칙 데이터: 현재 확인일 기준으로 경계·고정 ID·중복 없음·SFA 출처만', () => {
  const { docs, first_due, last_due } = real_documents();
  assert.ok(docs.size > 0, 'SFA 공식 출처가 하나 이상 있어야 한다');
  // 규칙이 참조하는 출처 ID는 모두 규칙 데이터에 있다
  for (const rule of sg_rules) for (const id of rule.sources) assert.ok(sg_sources[id], `${rule.id} → ${id}`);

  assert.equal(list_sg_source_notices({ now: end_of(add_days(first_due, -1)) }).notices.length, 0);
  assert.ok(list_sg_source_notices({ now: start_of(first_due) }).notices.length > 0);
  const all = list_sg_source_notices({ now: start_of(last_due) });
  assert.equal(all.notices.length, docs.size);
  assert.deepEqual(list_sg_source_notices({ now: end_of(add_days(last_due, 1)) }), all);
  assert.equal(new Set(all.notices.map((n) => n.id)).size, all.notices.length);
  // 여러 규칙이 함께 참조하는 출처도 한 건에만 들어간다
  for (const id of new Set(sg_rules.flatMap((rule) => rule.sources))) {
    if (!is_sfa(sg_sources[id].url)) continue;
    assert.equal(all.notices.filter((n) => n.source_ids.includes(id)).length, 1, id);
  }
  assert.ok(all.notices.every((n) => is_sfa(n.url) && docs.has(n.url)));
});

test('운영 규칙 데이터: 가공란 자료만 재확인하면 그 건만 빠지고 나머지 ID·감지 시각은 그대로다', () => {
  const { docs, last_due } = real_documents();
  const egg = sg_sources.sfa_import_eggs;
  assert.ok(egg && is_sfa(egg.url), '가공란 수입 요건 출처(sfa_import_eggs)');
  const egg_url = doc_url(egg.url);
  const now = start_of(last_due);
  const before = list_sg_source_notices({ now });
  assert.equal(before.notices.length, docs.size);
  const old_egg = by_url(before, egg_url)!;
  assert.ok(old_egg);

  // 같은 가공란 자료를 가리키는 항목을 모두 오늘(last_due)로 갱신 = 원문을 다시 읽음
  const rechecked = structuredClone(sg_sources);
  for (const source of docs.get(egg_url)!) rechecked[source.id].checked_on = last_due;
  const after = list_sg_source_notices({ now: end_of(add_days(last_due, 1)), sources: rechecked });
  assert.equal(after.notices.length, docs.size - 1);
  assert.equal(by_url(after, egg_url), undefined);
  assert.deepEqual(id_and_time(after), id_and_time(before).filter((item) => item.id !== old_egg.id));
  assert.deepEqual(after.notices, before.notices.filter((n) => n.id !== old_egg.id));
});

test('실제 GET 라우트 응답: 첫 기한 전날 빈 목록, 기한일부터 재확인 건, 다음 날에도 같은 응답', async (t) => {
  const { GET, dynamic } = await import('../src/app/api/regulations/notices/route.ts');
  assert.equal(dynamic, 'force-dynamic');
  const { docs, first_due, last_due } = real_documents();
  t.after(() => mock.timers.reset());

  mock.timers.enable({ apis: ['Date'], now: end_of(add_days(first_due, -1)).getTime() });
  assert.deepEqual(await GET().json(), { available: true, unresolved: 0, notices: [] });

  mock.timers.setTime(start_of(first_due).getTime());
  const first = await GET().json();
  assert.ok(first.notices.length > 0);
  assert.deepEqual(first, JSON.parse(JSON.stringify(list_sg_source_notices({ now: start_of(first_due) }))));

  mock.timers.setTime(start_of(last_due).getTime());
  const response = GET();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.available, true);
  assert.equal(body.unresolved, docs.size);
  assert.equal(body.notices.length, docs.size);
  for (const notice of body.notices) {
    for (const key of ['id', 'source_tab', 'title', 'message', 'detected_at', 'state', 'link', 'category', 'kind']) assert.equal(typeof notice[key], 'string', key);
    assert.ok(!Number.isNaN(Date.parse(notice.detected_at)));
    assert.ok(notice.link.startsWith('/') && !notice.link.startsWith('//'));
  }
  mock.timers.setTime(kst(`${add_days(last_due, 1)}T15:30:00`).getTime());
  assert.deepEqual(await GET().json(), body);
});
