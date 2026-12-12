// 2026-12-12 최유진: 라벨 근거 자료 월 1회 자동 확인(services/law_watch.ts · server/law_watch_core.ts). 실제 요청 없이 가짜 문서로 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { law_watch_sources, law_watch_interval_days, law_watch_due, page_last_updated, find_pdf_link, latest_amendment, contents_sections, section_for_page, consultation_items, compare_snapshot } from '../services/law_watch.ts';
import { run_law_watch } from '../server/law_watch_core.ts';

const PAGE = 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food';
const CONSULT = 'https://www.sfa.gov.sg/public-consultation/proposed-amendments-to-legislation';
const guide_page = (guide = '6d49f810', brief = '6a989757', date = '11 Nov 2026') =>
  `<p>Last Updated <!-- -->${date}</p><p>Please refer to <a target="_blank" href="/api/assets/${guide}" aria-label="A Guide to Food Labelling-and Advertisements">A Guide to Food Labelling and Advertisements</a></p>` +
  `<a href="/api/assets/${brief}" aria-label="Labelling Amendments to the Food Regulations">Briefing Deck for Amendments to Labelling Requirements for Prepacked Food</a>`;
const consult_page = (items, date = '12 Nov 2026') => `<span>Last Updated <!-- -->${date}</span>${items.map(i => `<li><a href="/x">${i}</a></li>`).join('')}`;
const cover = (last = 'November 2025') => `1 A Guide to Food Labelling and Advertisements First published Feb 2010. Amendments in Oct 2011, Jul 2015, Nov 2024, July 2025, ${last}`;
const contents = '2 CONTENTS Introduction..................... 3 Overview ........ 4 (A) General Labelling Requirements ........ 7 1. Name or description of food ....... 8 2. Statement of ingredients ....... 10 (C) Additional Labelling Requirements ..... 40 5. Nutrition labelling ...... 50';
const guide_pdf = (last, body) => [cover(last), contents, 'intro', ...Array.from({ length: 52 }, (_, i) => body?.[i + 4] ?? `page ${i + 4}`)];

function fake({ pages = {}, pdfs = {}, fail = [] } = {}) {
  const calls = [];
  return { calls, deps: {
    fetch_text: async url => { calls.push(url); if (fail.includes(url)) throw new Error('요청 실패 403'); return pages[url]; },
    fetch_bytes: async url => { calls.push(url); if (fail.includes(url)) throw new Error('요청 실패 404'); return new TextEncoder().encode(url); },
    extract_pages: async bytes => pdfs[new TextDecoder().decode(bytes)],
    hash: text => `h:${text}`,
    now: () => new Date('2026-12-12T00:00:00Z'),
  } };
}

test('대상: SG SFA 자료 3개(안내서·브리핑 PDF, 개정안 의견 수렴) · SSO는 자동 요청을 막아 대상 아님 · 주기 30일', () => {
  assert.deepEqual(law_watch_sources.map(s => [s.id, s.kind, s.page_url]), [['sfa_label_guide', 'pdf', PAGE], ['sfa_briefing', 'pdf', PAGE], ['sfa_consultation', 'page', CONSULT]]);
  assert.ok(law_watch_sources.every(s => s.country === 'sg' && !s.page_url.includes('sso.agc.gov.sg')));
  assert.equal(law_watch_interval_days, 30);
  assert.equal(law_watch_due(null), true);
  assert.equal(law_watch_due('2026-11-13T00:00:00Z', new Date('2026-12-12T00:00:00Z')), false);
  assert.equal(law_watch_due('2026-11-12T00:00:00Z', new Date('2026-12-12T00:00:00Z')), true);
});

test('문서 읽기: Last Updated 날짜 · PDF 링크(aria-label·글자) · 표지 개정 이력 마지막 항목 · 목차 절 번호', () => {
  assert.equal(page_last_updated(guide_page()), '2026-11-11');
  assert.equal(page_last_updated('Last Updated \\",\\"3 Feb 2027'), '2027-02-03');
  assert.equal(page_last_updated('<p>no date</p>'), null);
  const [g, b] = law_watch_sources;
  assert.equal(find_pdf_link(guide_page(), PAGE, g.link_label), 'https://www.sfa.gov.sg/api/assets/6d49f810');
  assert.equal(find_pdf_link(guide_page(), PAGE, b.link_label), 'https://www.sfa.gov.sg/api/assets/6a989757');
  assert.equal(find_pdf_link('<a href="/other.pdf">A Guide to Food Labelling</a>', PAGE, g.link_label), null, '/api/assets/ PDF만');
  assert.equal(latest_amendment(cover()), '2025-11');
  assert.equal(latest_amendment(cover('Mar 2027')), '2027-03');
  assert.equal(latest_amendment('First published Feb 2010.'), null, '개정 이력 없으면 null(발행일은 개정 아님)');
  const s = contents_sections(contents);
  assert.deepEqual(s.map(x => [x.title, x.page]), [['Introduction', 3], ['Overview', 4], ['(A) General Labelling Requirements', 7], ['(A)1 Name or description of food', 8], ['(A)2 Statement of ingredients', 10], ['(C) Additional Labelling Requirements', 40], ['(C)5 Nutrition labelling', 50]]);
  assert.equal(section_for_page(s, 12), '(A)2 Statement of ingredients');
  assert.equal(section_for_page(s, 51), '(C)5 Nutrition labelling');
  assert.equal(section_for_page(s, 1), null);
  assert.deepEqual(consultation_items(consult_page(['Food Regulations regarding general labelling requirements for prepacked food products', 'Food (Amendment No. Y) Regulations 2023 (Non-RTE Micro Standards)&nbsp;', 'food (amendment no. y) regulations 2023 (non-rte micro standards)'])),
    ['Food (Amendment No. Y) Regulations 2023 (Non-RTE Micro Standards)', 'Food Regulations regarding general labelling requirements for prepacked food products']);
});

test('첫 실행: 기준만 남기고 알림 없음 · 같은 페이지는 한 번만 받음', async () => {
  const { deps, calls } = fake({ pages: { [PAGE]: guide_page(), [CONSULT]: consult_page(['Food Regulations regarding x']) },
    pdfs: { 'https://www.sfa.gov.sg/api/assets/6d49f810': guide_pdf(), 'https://www.sfa.gov.sg/api/assets/6a989757': ['brief 1', 'brief 2'] } });
  const run = await run_law_watch({}, deps);
  assert.deepEqual(run.changes, []);
  assert.equal(calls.filter(u => u === PAGE).length, 1);
  const g = run.snapshots.sfa_label_guide;
  assert.equal(g.amendment, '2025-11'); assert.equal(g.page_updated, '2026-11-11'); assert.equal(g.page_hashes.length, 55); assert.equal(g.sections.length, 7);
  assert.equal(g.checked_at, '2026-12-12T00:00:00.000Z');
  assert.deepEqual(run.snapshots.sfa_consultation.items, ['Food Regulations regarding x']);
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(run.snapshots))), JSON.stringify(run.snapshots), 'DB에 JSON 그대로 저장 가능');
});

test('안내서 개정: 새 개정 이력 + 바뀐 쪽을 목차 절 이름으로 · 개정 이력 없이 본문만 바뀜 · 주소만 바뀜 · 그대로면 알림 없음', async () => {
  const pdfs = { 'https://www.sfa.gov.sg/api/assets/6d49f810': guide_pdf(), 'https://www.sfa.gov.sg/api/assets/6a989757': ['brief'] };
  const pages = { [PAGE]: guide_page(), [CONSULT]: consult_page([]) };
  const base = (await run_law_watch({}, fake({ pages, pdfs }).deps)).snapshots;
  assert.deepEqual((await run_law_watch(base, fake({ pages, pdfs }).deps)).changes, [], '그대로');

  const amended = { ...pdfs, 'https://www.sfa.gov.sg/api/assets/new1': guide_pdf('Mar 2027', { 12: 'ingredients changed', 51: 'nutrition changed' }) };
  const c1 = (await run_law_watch(base, fake({ pages: { ...pages, [PAGE]: guide_page('new1') }, pdfs: amended }).deps)).changes;
  assert.equal(c1.length, 1);
  assert.equal(c1[0].kind, 'amendment');
  assert.deepEqual(c1[0].sections, ['(A)2 Statement of ingredients', '(C)5 Nutrition labelling']);
  assert.match(c1[0].summary, /^개정 이력 새 항목 2027-03\(이전 2025-11\) · 바뀐 쪽: 1, 12, 51 · /);
  assert.equal(c1[0].url, 'https://www.sfa.gov.sg/api/assets/new1');

  const edited = { ...pdfs, 'https://www.sfa.gov.sg/api/assets/6d49f810': guide_pdf(undefined, { 30: 'origin changed' }) };
  const c2 = (await run_law_watch(base, fake({ pages, pdfs: edited }).deps)).changes;
  assert.deepEqual(c2.map(c => c.kind), ['pdf_changed']);
  assert.match(c2[0].summary, /^본문 변경\(개정 이력 그대로\) · 바뀐 쪽: 30 /);

  const moved = { ...pdfs, 'https://www.sfa.gov.sg/api/assets/new2': pdfs['https://www.sfa.gov.sg/api/assets/6d49f810'] };
  const c3 = (await run_law_watch(base, fake({ pages: { ...pages, [PAGE]: guide_page('new2') }, pdfs: moved }).deps)).changes;
  assert.deepEqual(c3.map(c => c.kind), ['pdf_moved']);
  assert.match(c3[0].summary, /라벨 탭 출처 링크\(basis_links\.ts·law_confirm\.ts\) 갱신 필요/);
});

test('의견 수렴 페이지: 새 개정안 제목 알림 · 제목 그대로 날짜만 바뀌면 페이지 갱신 알림', async () => {
  const pdfs = { 'https://www.sfa.gov.sg/api/assets/6d49f810': guide_pdf(), 'https://www.sfa.gov.sg/api/assets/6a989757': ['brief'] };
  const pages = { [PAGE]: guide_page(), [CONSULT]: consult_page(['Food Regulations regarding a']) };
  const base = (await run_law_watch({}, fake({ pages, pdfs }).deps)).snapshots;
  const c1 = (await run_law_watch(base, fake({ pages: { ...pages, [CONSULT]: consult_page(['Food Regulations regarding a', 'Food (Amendment) Regulations 2027 (Labelling)'], '2 Mar 2027') }, pdfs }).deps)).changes;
  assert.deepEqual(c1.map(c => [c.kind, c.sections]), [['new_items', ['Food (Amendment) Regulations 2027 (Labelling)']]]);
  const c2 = (await run_law_watch(base, fake({ pages: { ...pages, [CONSULT]: consult_page(['Food Regulations regarding a'], '2 Mar 2027') }, pdfs }).deps)).changes;
  assert.deepEqual(c2.map(c => c.kind), ['page_updated']);
  assert.match(c2[0].summary, /^페이지 갱신 2027-03-02\(이전 2026-11-12\)/);
});

test('실패: 요청 실패·PDF 링크 없음은 그 출처만 unreadable, 이전 기록 유지, 나머지 출처는 계속', async () => {
  const pdfs = { 'https://www.sfa.gov.sg/api/assets/6d49f810': guide_pdf(), 'https://www.sfa.gov.sg/api/assets/6a989757': ['brief'] };
  const pages = { [PAGE]: guide_page(), [CONSULT]: consult_page(['Food Regulations regarding a']) };
  const base = (await run_law_watch({}, fake({ pages, pdfs }).deps)).snapshots;
  const r = await run_law_watch(base, fake({ pages: { ...pages, [PAGE]: '<p>Last Updated 1 Jan 2027</p>' }, pdfs, fail: [CONSULT] }).deps);
  assert.deepEqual(r.changes.map(c => c.kind), ['unreadable', 'unreadable', 'unreadable']);
  assert.match(r.changes[0].summary, /PDF 링크를 찾지 못함/);
  assert.match(r.changes[2].summary, /요청 실패 403/);
  assert.equal(r.snapshots.sfa_label_guide, base.sfa_label_guide, '실패한 출처는 이전 기록 그대로');
  assert.equal(compare_snapshot(law_watch_sources[2], null, base.sfa_consultation).length, 0);
});

test('서버 연결: server-only · 일반 요청(브라우저 흉내 없음) · unpdf 쪽별 글자 · SHA-256 · DB 저장 파일(law_watch_store.ts)만 부름(2026-12-12 §104)', () => {
  const src = readFileSync(new URL('../server/law_watch_server.ts', import.meta.url), 'utf8');
  assert.match(src, /^import 'server-only';/m);
  assert.ok(!/user-agent/i.test(src), 'User-Agent를 바꾸지 않는다');
  assert.match(src, /mergePages: false/);
  assert.match(src, /createHash\('sha256'\)/);
  const root = new URL('../../../', import.meta.url);
  const users = readdirSync(root, { recursive: true }).filter(f => /\.(ts|tsx)$/.test(f) && !/law_watch_(fr_)?(server|core)\.ts$/.test(f))
    .filter(f => readFileSync(new URL(f, root), 'utf8').includes('law_watch_server'));
  assert.deepEqual(users.map(f => f.replaceAll('\\', '/')), ['features/labels/server/law_watch_store.ts'], '실행은 DB 저장 파일을 거쳐서만');
});
