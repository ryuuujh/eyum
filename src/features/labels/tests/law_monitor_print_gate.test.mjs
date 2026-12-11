// 12/10 법령 변경 후보 감지(Flask V3F2 이식)·승인 단계·실제 부착용 출력 판정. 네트워크·DB 없이 모의 조회기·메모리 저장소로 검증한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error -- 확장자 명시
import { check_sources, memory_law_store, law_status, resolve_candidate, mark_rules_applied, approve_version, law_sources, day_ms, eu_latest_version, sso_asat_version, parse_feed_items } from '../services/law_monitor.ts';
// @ts-expect-error -- 확장자 명시
import { actual_print_gate, legal_font_check } from '../services/actual_print_gate.ts';
// @ts-expect-error -- 확장자 명시
import { is_actual_print } from '../services/label_exact_pdf.ts';

const T0 = new Date('2026-12-10T00:00:00Z');
const later = (ms) => new Date(T0.getTime() + ms);
const RULES = 'rules-r1';

// 모의 공식 응답
const sparql = (...dates) => JSON.stringify({ results: { bindings: dates.map(d => ({ celex: { value: `02011R1169-${d}` } })) } });
const empty_sparql = JSON.stringify({ results: { bindings: [] } });
const rss = (...items) => `<?xml version="1.0"?><rss><channel>${items.map(([id, title]) => `<item><title>${title}</title><guid>${id}</guid><description>x</description></item>`).join('')}</channel></rss>`;
const sso = (d) => `<html><body>Food Regulations 1973 Current version as at ${d}</body></html>`;
const fr_json = (...ids) => JSON.stringify({ results: [{ titles: ids.map(([id, title]) => ({ cid: id, title })), sections: [] }] });
function world(over = {}) {
  const state = { eu: sparql('20180101', '20250401'), lot: empty_sparql, fr: fr_json(['JORFTEXT1', 'Arrêté relatif à l’étiquetage des denrées alimentaires']), sfa: [rss(['a', 'Food labelling update']), rss(['b', 'Newsroom item']), rss(['c', 'Alert'])], sso: sso('13 Feb 2026'), ...over };
  let calls = 0;
  const f = async (url, source) => {
    calls++;
    const forced = state.fail?.[source.id]; if (forced) return forced;
    if (source.kind === 'eu_celex') return { ok: true, status: 200, text: source.celex_prefix === '02011R1169' ? state.eu : state.lot };
    if (source.kind === 'fr_search') return { ok: true, status: 200, text: state.fr };
    if (source.kind === 'sso_asat') return { ok: true, status: 200, text: state.sso };
    return { ok: true, status: 200, text: state.sfa[source.fetch_urls.indexOf(url)] };
  };
  f.calls = () => calls; f.state = state; return f;
}
const ids = (s) => law_sources.filter(x => x.countries.includes(s)).map(x => x.id);
async function approve_all(store, country, now, rules = RULES) { for (const id of ids(country)) assert.equal(await approve_version(store, id, '검토자', rules, now), true, id); }
const status = (store, country, now, rules = RULES) => law_status(country, store.all(), now, { current_rules_revision: rules });

test('최신 버전 탐색: 고정 URL 없이 SPARQL 결과에서 최신 통합본 날짜 선택, 통합본이 없으면 base', () => {
  assert.equal(eu_latest_version(sparql('20180101', '20250401', '20131206'), '02011R1169'), '2025-04-01');
  assert.equal(eu_latest_version(sparql('20990230'), '02011R1169'), 'base', '잘못된 날짜 무시');
  assert.equal(eu_latest_version(empty_sparql, '02011L0091'), 'base');
  assert.equal(eu_latest_version('<html>오류</html>', '02011R1169'), null, '구조 오류는 실패');
  assert.equal(sso_asat_version(sso('1 Mar 2026')), '2026-03-01');
  assert.equal(sso_asat_version('<html>홈페이지</html>'), null);
  assert.equal(parse_feed_items('<html/>'), null);
  assert.ok(!law_sources.some(s => s.fetch_urls.some(u => /\/eli\/reg\/2011\/1169\/\d{4}/.test(u))), '고정 통합본 URL 사용 안 함');
});

test('최초 조회만으로는 승인되지 않는다(first_seen ≠ 최신성 승인)', async () => {
  const store = memory_law_store();
  const out = await check_sources(world(), store, T0);
  assert.ok(out.every(o => o.status === 'first_seen'));
  for (const c of ['fr', 'sg']) { const st = status(store, c, later(1000)); assert.equal(st.fresh, false); assert.ok(st.blockers.some(b => b.includes('검토 완료된 법령 버전 없음')), c); }
});

for (const country of ['fr', 'sg']) {
  test(`${country} 단계 분리: 변경 후보 → 확인 → (규칙 변경 시) 규칙 반영 → 승인 후에만 fresh`, async () => {
    const store = memory_law_store();
    await check_sources(world(), store, T0);
    await approve_all(store, country, later(10));
    assert.equal(status(store, country, later(20)).fresh, true);
    const w = world(country === 'fr' ? { eu: sparql('20180101', '20250401', '20261101') } : { sso: sso('1 Dec 2026') });
    const changed = (await check_sources(w, store, later(day_ms + 100))).filter(o => o.status === 'changed');
    assert.equal(changed.length, 1);
    const id = changed[0].source_id, now = later(day_ms + 200);
    let st = status(store, country, now); assert.equal(st.fresh, false); assert.equal(st.candidates[0].stage, '미검토'); assert.ok(st.candidates[0].url.startsWith('https://'));
    assert.equal(await approve_version(store, id, '검토자', RULES, now), false, '확인 전 승인 불가');
    assert.equal(await resolve_candidate(store, id, ' ', 'rule_change_needed', now), false, '검토자 필수');
    assert.equal(await resolve_candidate(store, id, '검토자', 'rule_change_needed', now), true);
    st = status(store, country, now); assert.equal(st.fresh, false); assert.equal(st.candidates[0].stage, '규칙 미반영');
    assert.equal(await approve_version(store, id, '검토자', RULES, now), false, '규칙 미반영 상태 승인 불가');
    assert.equal(await approve_version(store, id, '검토자', 'rules-r2', now), false, '반영 기록 없이 새 규칙 버전만으로 승인 불가');
    assert.equal(await mark_rules_applied(store, id, 'rules-r2', now), true);
    assert.equal(status(store, country, now, 'rules-r2').fresh, false, '아직 승인 전(승인 버전 불일치)');
    assert.equal(await approve_version(store, id, '검토자', 'rules-r2', now), true);
    // 다른 출처는 이전 규칙 버전으로 승인됨 → 현재 규칙 버전 불일치로 계속 차단
    assert.ok(status(store, country, now, 'rules-r2').blockers.some(b => b.includes('규칙 버전 불일치')));
    for (const other of ids(country).filter(x => x !== id)) await approve_version(store, other, '검토자', 'rules-r2', now);
    assert.equal(status(store, country, now, 'rules-r2').fresh, true);
  });
}

test('규칙 변경 불필요로 확인해도 승인 전까지 막히고, 승인하면 풀린다', async () => {
  const store = memory_law_store(); await check_sources(world(), store, T0); await approve_all(store, 'sg', later(10));
  await check_sources(world({ sso: sso('1 Dec 2026') }), store, later(day_ms + 1));
  const now = later(day_ms + 2);
  assert.equal(await resolve_candidate(store, 'sg_sso_food_regulations', '검토자', 'no_rule_change', now), true);
  assert.ok(status(store, 'sg', now).blockers.some(b => b.includes('승인 버전')));
  assert.equal(await approve_version(store, 'sg_sso_food_regulations', '검토자', RULES, now), true);
  assert.equal(status(store, 'sg', now).fresh, true);
});

test('단순 홈페이지·무관 항목 변화는 변경 후보가 아님(버전 키 기준)', async () => {
  const store = memory_law_store(); await check_sources(world(), store, T0);
  const w = world({ sfa: [rss(['a', 'Food labelling update'], ['n1', 'New hawker centre opening']), rss(['b', 'Newsroom item'], ['n2', 'Annual report']), rss(['c', 'Alert'])], sso: `<html>${sso('13 Feb 2026')}<p>홈페이지 새 배너 문구</p></html>`, fr: fr_json(['JORFTEXT1', 'Arrêté relatif à l’étiquetage des denrées alimentaires'], ['JORFTEXT9', 'Décret sur les transports']) });
  const out = await check_sources(w, store, later(day_ms + 1));
  assert.ok(out.every(o => o.status === 'unchanged'), JSON.stringify(out));
  // 표시 관련 새 공지는 후보
  const w2 = world({ sfa: [rss(['a', 'Food labelling update'], ['n3', 'Labelling requirements amended']), rss(['b', 'Newsroom item']), rss(['c', 'Alert'])] });
  assert.deepEqual((await check_sources(w2, store, later(2 * day_ms + 1))).filter(o => o.status === 'changed').map(o => o.source_id), ['sg_sfa_rss']);
});

test('버전 표시를 못 읽거나 차단되면 실패 처리 · 승인 불가 · 호출 제한 유지', async () => {
  const store = memory_law_store();
  const w = world({ sso: '<html>홈페이지만</html>', fail: { eu_1169_2011: { ok: false, status: 429, error: 'rate', retry_after_ms: 2 * day_ms }, fr_legifrance: { ok: false, status: 403, error: 'x' } } });
  const out = await check_sources(w, store, T0);
  assert.equal(out.find(o => o.source_id === 'sg_sso_food_regulations').status, 'failed');
  assert.ok(out.find(o => o.source_id === 'eu_1169_2011').detail.includes('HTTP 429'));
  assert.equal(await approve_version(store, 'sg_sso_food_regulations', '검토자', RULES, later(5)), false, '버전 없음 승인 불가');
  const n = w.calls();
  assert.ok((await check_sources(w, store, later(3600 * 1000))).every(o => o.status === 'skipped'));
  assert.equal(w.calls(), n, '제한 안에서는 호출 안 함');
  const after = await check_sources(w, store, later(day_ms + 5));
  assert.equal(after.find(o => o.source_id === 'eu_1169_2011').status, 'skipped', '429 Retry-After(2일) 준수');
});

// ── 실제 부착용 출력 판정 ──
const approved_status = async (country, rules = RULES) => { const store = memory_law_store(); await check_sources(world(), store, T0); await approve_all(store, country, later(10), rules); return status(store, country, later(20), rules); };
const ready = async (country, over = {}) => ({ country, law: await approved_status(country), content_blockers: [], dimensions_confirmed: true, fit_ok: true, min_x_height_mm: 1.3, largest_surface_cm2: null, part: 'all', split: null, reviewer: '확인자', legal_check_confirmed: true, ...over });

for (const country of ['fr', 'sg']) {
  test(`${country} 실제 부착용: 승인된 법령 버전·모든 조건 충족 시에만 허용`, async () => {
    const g = actual_print_gate(await ready(country));
    assert.deepEqual([g.allowed, g.blockers], [true, []]);
    assert.equal(is_actual_print(g), true);
  });
  test(`${country} 실제 부착용: 조건 하나라도 빠지면 차단`, async () => {
    const cases = {
      '법령 기록 없음': { law: null }, '번역·필수 정보 미완료': { content_blockers: ['미확인 표시 문구 존재'] }, '치수 미확인': { dimensions_confirmed: false },
      '실규격 측정 미통과': { fit_ok: false }, '실규격 측정 미실시': { fit_ok: null }, '담당자 없음': { reviewer: ' ' }, '법령 확인 미완료': { legal_check_confirmed: false },
    };
    for (const [name, over] of Object.entries(cases)) { const g = actual_print_gate(await ready(country, over)); assert.equal(g.allowed, false, name); assert.equal(is_actual_print(g), false, name); }
    // 조회만 성공하고 승인 없는 상태 · 규칙 버전이 달라진 상태
    const store = memory_law_store(); await check_sources(world(), store, T0);
    assert.equal(actual_print_gate(await ready(country, { law: status(store, country, later(10)) })).allowed, false);
    assert.equal(actual_print_gate(await ready(country, { law: status(store, country, later(10), 'rules-r9') })).allowed, false);
    assert.equal(actual_print_gate(await ready(country, { law: await approved_status(country, 'old-rules') })).allowed, true, '승인 시 규칙 버전은 status 계산 기준으로 일치');
    const mismatch = (() => { const s = memory_law_store(); return s; })();
    await check_sources(world(), mismatch, T0); await approve_all(mismatch, country, later(10), 'old-rules');
    assert.equal(status(mismatch, country, later(20), RULES).fresh, false, '승인 시 규칙 버전 ≠ 현재 규칙 버전');
  });
}

test('글자 크기: FR 일반 1.2 mm, 확인된 소형(<80 cm²)만 0.9 mm · SG는 법정 기준 없이 자체 목표만 구분', async () => {
  assert.equal(legal_font_check('fr', 1.19, null).ok, false);
  assert.equal(legal_font_check('fr', 1.2, null).ok, true);
  assert.equal(legal_font_check('fr', 0.95, null).ok, false, '소형 면적 미확인이면 일반 기준');
  assert.equal(legal_font_check('fr', 0.95, 60).ok, true, '소형 확인 시 0.9 mm');
  assert.equal(legal_font_check('fr', 0.85, 60).ok, false);
  assert.equal(legal_font_check('fr', 1.0, 80).ok, false, '80 cm² 이상은 일반 기준');
  assert.equal(legal_font_check('fr', null, null).ok, false, '측정값 없으면 차단');
  const sg = legal_font_check('sg', 1.0, null);
  assert.deepEqual([sg.applies, sg.ok, sg.required_mm], [false, true, null]);
  assert.ok(sg.note.includes('법정 기준 아님'));
  const g = actual_print_gate(await ready('sg', { min_x_height_mm: 1.0 }));
  assert.equal(g.allowed, true, 'SG 자체 목표 미달은 차단 사유 아님');
  assert.ok(g.notes.length === 1);
  assert.equal(actual_print_gate(await ready('fr', { min_x_height_mm: 1.0 })).allowed, false);
});

test('분리 출력(A·B): 기존 포장 포함 전체 필수 표시사항 확인 없으면 차단, A+B 합본은 불필요', async () => {
  for (const part of ['info', 'nutrition']) {
    assert.equal(actual_print_gate(await ready('sg', { part })).allowed, false);
    assert.equal(actual_print_gate(await ready('sg', { part, split: { same_pack: true, covers_all_mandatory: false, name_and_quantity_same_view: true } })).allowed, false);
    assert.equal(actual_print_gate(await ready('sg', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: false } })).allowed, true, 'SG는 동일 시야 요건 확인을 요구하지 않음');
    assert.equal(actual_print_gate(await ready('fr', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: false } })).allowed, false, 'FR은 식품명·내용량 동일 시야 확인 필요');
    assert.equal(actual_print_gate(await ready('fr', { part, split: { same_pack: true, covers_all_mandatory: true, name_and_quantity_same_view: true } })).allowed, true);
  }
  assert.equal(actual_print_gate(await ready('fr', { part: 'all' })).allowed, true);
});

test('기본 호출(gate 없음)·거짓 객체는 워터마크 유지, 화면은 gate를 넘기지 않음', () => {
  assert.equal(is_actual_print(undefined), false);
  assert.equal(is_actual_print({ allowed: true, blockers: ['x'] }), false);
  assert.equal(is_actual_print({ allowed: false, blockers: [] }), false);
  const src = fs.readFileSync(new URL('../services/label_exact_pdf.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("export const watermark_text = 'DRAFT - NOT FOR USE'") && src.includes('if (!actual) box.append(watermark)'));
  const caller = fs.readFileSync(new URL('../components/label_workspace.tsx', import.meta.url), 'utf8');
  assert.ok(!/print_label_exact\([^)]*gate/.test(caller));
});

// ── 12/10 후속: 후보별 직접 링크·조항 비교·실제 부착용 연결 순서·조회 경로 ──
// @ts-expect-error -- 확장자 명시
import { compare_sections, relevant_items_of } from '../services/law_monitor.ts';
test('변경 후보는 새로 나타난 표시 관련 항목의 공식 직접 링크를 보존한다(SFA RSS)', async () => {
  const feed = (...items) => `<?xml version="1.0"?><rss><channel>${items.map(([id, title, link]) => `<item><title>${title}</title><guid>${id}</guid><link>${link}</link></item>`).join('')}</channel></rss>`;
  const store = memory_law_store();
  const mk = (...items) => { const f = async (url, s) => ({ ok: true, status: 200, text: s.kind === 'sfa_rss' ? (url.endsWith('circulars') ? feed(...items) : feed()) : '' }); return f; };
  const only = law_sources.filter(s => s.id === 'sg_sfa_rss');
  await check_sources(mk(['a', 'Labelling guide', 'https://www.sfa.gov.sg/a']), store, T0, { sources: only });
  const out = await check_sources(mk(['a', 'Labelling guide', 'https://www.sfa.gov.sg/a'], ['b', 'Labelling amendment notice', 'https://www.sfa.gov.sg/b']), store, later(day_ms + 1), { sources: only });
  assert.equal(out[0].status, 'changed');
  const st = law_status('sg', store.all(), later(day_ms + 2), { current_rules_revision: RULES, sources: only });
  assert.deepEqual(st.candidates[0].links, [{ title: 'Labelling amendment notice', url: 'https://www.sfa.gov.sg/b' }]);
  assert.deepEqual(relevant_items_of(only[0], [feed(['x', 'Other news', 'https://x'])]), []);
});
test('조항별 비교: added·removed·changed 구분, 공백·대소문자 차이는 변경 아님(개정 확정 아님)', () => {
  const r = compare_sections({ '5': 'Name of  food', '6': 'Old', '7': 'Gone', '9': 'Food' }, { '5': 'Name offood', '6': 'New', '8': 'Added', '9': 'food' });   // 12/10: Flask 규칙(공백 모두 제거·대소문자 구분)에 맞춰 기대값 갱신
  assert.deepEqual(r.changes.map(c => `${c.id}:${c.status}`).sort(), ['6:changed', '7:removed', '8:added', '9:changed']);
  assert.equal(r.unchanged, 1);
});
test('실제 부착용 연결: 인쇄 호출 전에 같은 복사본 측정값으로 판정하고, 불허면 인쇄 창을 열지 않는다', () => {
  const src = fs.readFileSync(new URL('../services/label_exact_pdf.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function print_label_exact'));
  assert.ok(fn.indexOf('actual_request.evaluate') > 0 && fn.indexOf('actual_request.evaluate') < fn.indexOf('window.print()'));
  assert.ok(fn.includes('if (!is_actual_print(gate)) return { ok: false, reason: `실제 부착용 출력 차단'));
  assert.ok(fn.indexOf('check_exact_fit(') < fn.indexOf('actual_request.evaluate'), '측정 통과 후 판정');
  assert.ok(!fn.slice(0, fn.indexOf('actual_request.evaluate')).includes('window.print()'));
});
test('법령 조회 라우트: 환경변수는 존재 여부만 보고 값은 쓰지 않으며 DB를 쓰지 않는다', () => {
  const route = fs.readFileSync(new URL('../../../app/api/labels/law_check/route.ts', import.meta.url), 'utf8');
  assert.ok(!/supabase|\.insert\(|\.upsert\(|createClient/i.test(route));
  const uses = route.match(/process\.env\.[A-Z_]+/g) ?? [];
  assert.deepEqual([...new Set(uses)].sort(), ['process.env.LABELS_LAW_CHECK_ENABLED', 'process.env.LEGIFRANCE_CLIENT_ID', 'process.env.LEGIFRANCE_CLIENT_SECRET']);   // 12/10: 켜짐 플래그 추가(값은 true 비교만)
  assert.ok(/!process\.env\.LEGIFRANCE_CLIENT_ID \|\| !process\.env\.LEGIFRANCE_CLIENT_SECRET/.test(route) && !/Authorization|client_secret/.test(route));
});

// ── 12/10: SSO 수동 확보 PDF 비교(접근 차단 우회 없음) · 법령 상태 문구 ──
// @ts-expect-error -- 확장자 명시
import { import_sso_manual, split_sso_regulations } from '../services/law_monitor.ts';
// @ts-expect-error -- 확장자 명시
import { source_line, summary_text, version_text } from '../services/law_view.ts';
const sso_text = (over = {}) => {
  const lines = ['Food Regulations 1973', 'Arrangement of Regulations'];
  for (let i = 1; i <= 60; i++) lines.push(`${i}. Regulation ${i} text ${over[i] ?? 'original'}`);
  lines.push('FIRST SCHEDULE', '1. Schedule item that must be ignored');
  return lines.join('\n');
};
test('SSO 수동 본문: 조항 분리(순서 증가·부속서 제외), 기준 저장 → 변경 없음 → 조항 변경 후보(직접 링크, 확정 아님)', async () => {
  const sections = split_sso_regulations(sso_text());
  assert.equal(Object.keys(sections).length, 60);
  assert.ok(!sections.REG_1.includes('Schedule item'));
  const store = memory_law_store(), id = 'sg_sso_food_regulations';
  assert.equal((await import_sso_manual(store, id, sso_text(), '2024-05-31', T0)).status, 'baseline');
  assert.equal((await import_sso_manual(store, id, sso_text(), '2024-05-31', later(10))).status, 'unchanged');
  const r = await import_sso_manual(store, id, sso_text({ 5: 'amended', 7: 'amended too' }), '2026-11-24', later(20));
  assert.equal(r.status, 'changed');
  assert.deepEqual(r.changes.map(c => c.id).sort(), ['REG_5', 'REG_7']);
  const st = law_status('sg', store.all(), later(30), { current_rules_revision: RULES, sources: law_sources.filter(s => s.id === id) });
  assert.equal(st.fresh, false);
  assert.equal(st.candidates[0].links.length, 2);
  assert.ok(st.candidates[0].links[0].url.startsWith('https://sso.agc.gov.sg/'));
  assert.equal((await import_sso_manual(store, id, 'short text', '2026-11-24', later(40))).status, 'invalid', '구조를 못 읽으면 거부');
  assert.equal((await import_sso_manual(store, id, sso_text(), '2026/11/24', later(40))).status, 'invalid', '기준일 형식 확인');
});
test('법령 상태 문구: 확인일·버전·변경 여부를 보여 주고 조회 실패와 변경 없음을 구분한다(해시 노출 없음)', () => {
  const row = (over) => ({ id: 'x', label: 'L', url: 'https://x', kind: 'eu_celex', version_key: '2025-04-01', item_count: 0, checked_at: '2026-12-10T01:00:00Z', approved: false, error: null, state: 'unchanged', ...over });
  assert.equal(source_line(row({})).text, '최신 통합본 2025-04-01 · 2026-12-10 확인 · 변경 없음 · 미승인');
  assert.equal(source_line(row({ state: 'first_seen' })).text.includes('최초 확인(비교 이력 없음)'), true);
  const failed = source_line(row({ state: 'failed', error: '조회 차단(HTTP 403)', version_key: null }));
  assert.ok(failed.text.includes('조회 실패') && failed.text.includes('변경 여부 알 수 없음') && !failed.text.includes('변경 없음') && failed.level === 'warn');
  const sfa = source_line(row({ kind: 'sfa_rss', version_key: '4d5a6bdcd8165038', item_count: 3 }));
  assert.ok(sfa.text.includes('표시 관련 공지 3건') && !sfa.text.includes('4d5a'));
  assert.equal(version_text(row({ version_key: 'base' })), '통합본 없음(공포 원문 기준)');
  assert.equal(summary_text(null, true, null), '조회 중');
  assert.equal(summary_text(null, false, '로그인 필요'), '로그인 필요');
  assert.ok(summary_text({ sources: [row({}), row({ state: 'failed', error: 'x' })], candidates: [] }, false, null).includes('조회 실패 1건'));
  assert.ok(!summary_text({ sources: [row({ state: 'failed', error: 'x' })], candidates: [] }, false, null).includes('변경 후보 없음'));
});
test('법령 조회 라우트: 로그인·팀원 확인 후에만 조회하고 같은 국가 동시 요청은 한 번의 조회를 공유한다', () => {
  const route = fs.readFileSync(new URL('../../../app/api/labels/law_check/route.ts', import.meta.url), 'utf8');
  assert.ok(route.indexOf('require_product_reader()') > 0 && route.indexOf('require_product_reader()') < route.indexOf('refresh(country)'));
  assert.ok(route.includes('inflight') && route.includes('서버를 다시 시작하거나'));
});

// ── 12/10: 팀 협의 전 법령 조회 보류(기본 꺼짐, 구현 코드는 보존) ──
// @ts-expect-error -- 확장자 명시
import { law_check_enabled } from '../services/law_view.ts';
test('법령 조회는 기본 꺼짐: 화면은 조회하지 않고 공식 링크만, 서버 라우트는 인증·외부 호출 전에 503', () => {
  assert.equal(law_check_enabled({}), false);
  assert.equal(law_check_enabled({ NEXT_PUBLIC_LABELS_LAW_CHECK: 'false' }), false);
  assert.equal(law_check_enabled({ NEXT_PUBLIC_LABELS_LAW_CHECK: 'true' }), true);
  const ui = fs.readFileSync(new URL('../components/review_result.tsx', import.meta.url), 'utf8');
  assert.ok(ui.indexOf('if (!law_check_enabled()) return;') > 0 && ui.indexOf('if (!law_check_enabled()) return;') < ui.indexOf('fetch(`/api/labels/law_check'));
  const route = fs.readFileSync(new URL('../../../app/api/labels/law_check/route.ts', import.meta.url), 'utf8');
  const disabled = route.indexOf("process.env.LABELS_LAW_CHECK_ENABLED !== 'true'");
  assert.ok(disabled > 0 && disabled < route.indexOf('require_product_reader()') && disabled < route.indexOf('refresh(country)'));
  // 구현 코드는 보존
  assert.ok(fs.existsSync(new URL('../services/law_monitor.ts', import.meta.url)) && route.includes('check_sources'));
  const env_example = fs.existsSync(new URL('../../../../.env.example', import.meta.url)) ? fs.readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8') : '';
  assert.ok(!/LABELS_LAW_CHECK/.test(env_example), '켜짐 값을 예시 파일에 넣지 않음');
});
