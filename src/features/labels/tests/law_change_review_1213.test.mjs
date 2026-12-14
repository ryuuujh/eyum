// 2026-12-13 최유진(feature_spec §124): 근거 자료가 바뀌면 이전·이후 원문 발췌와 AI 정리(검증 후)를 알림에 붙이고, 라벨 탭에서 보고 [확인 완료]한다.
// 실제 요청·AI 호출 없이 가짜 응답으로 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { excerpt_pair, excerpt_max_chars, review_targets, cited_parts, act_number, pick_excerpts, verify_law_review, home_message, read_notice_review, law_review_request, law_review_schema } from '../services/law_change_review.ts';
import { fr_watch_sources, compare_fr_snapshot, act_parts } from '../services/law_watch_fr.ts';
import { law_watch_sources, compare_snapshot } from '../services/law_watch.ts';
import { run_fr_law_watch } from '../server/law_watch_fr_core.ts';
import { run_law_watch_job, law_review_max_calls } from '../server/law_watch_job.ts';
import { home_notices } from '../services/law_watch_notices.ts';
import { output_checks } from '../services/output_checks.ts';
import { sg_claim_ids } from '../services/sg_nutrients.ts';

const root = new URL('../../../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('발췌: 같은 앞뒤를 덜고 바뀐 곳과 문맥만 · 같으면 null · 새로 생긴 곳 · 길이 상한', () => {
  const pad = 'mot '.repeat(200);
  const e = excerpt_pair(`${pad}la date de durabilité minimale ${pad}`, `${pad}la date limite de consommation ${pad}`, 'art_24', '제24조');
  assert.ok(e.cut_start && e.cut_end, '앞뒤 잘림 표시');
  assert.match(e.before, /durabilité minimale/); assert.match(e.after, /limite de consommation/);
  assert.ok(e.before.length < 700, '문맥만 남김');
  assert.equal(excerpt_pair('a  b', 'a b', 'x', 'x'), null, '공백만 다르면 같음');
  const added = excerpt_pair('', 'nouvel article', 'R412-11', '소비법 R412-11');
  assert.deepEqual([added.before, added.after], ['', 'nouvel article']);
  const long = excerpt_pair('', 'x'.repeat(5000), 'p1', '1쪽');
  assert.equal(long.after.length, excerpt_max_chars); assert.equal(long.cut_end, true);
});

test('[확인] 목록과 근거 조항: 나라별 전체 · 법령 번호별 인용 조·부속서 · 소비법 조항 · 인용한 곳 먼저', () => {
  const fr = review_targets('fr'), sg = review_targets('sg');
  assert.ok(fr.some(t => t.id === 'fr_quid') && fr.some(t => t.id === 'fr_quick_frozen') && fr.some(t => t.id === 'na_storage'), '조건부 확인 포함');
  assert.ok(sg.some(t => t.id === 'sg_nip_not_required') && !sg.some(t => t.id.startsWith('fr_')));
  const c = cited_parts(fr);
  for (const p of ['art_9', 'art_18', 'art_21', 'art_26', 'anx_II', 'anx_VII', 'anx_X']) assert.ok(c.acts.get('1169/2011').has(p), p);
  assert.ok(c.acts.get('1333/2008').has('anx_V'));
  assert.ok(c.acts.get('2018/775').has('art_2'));
  assert.ok(c.codes.has('R412-9'));
  assert.equal(act_number(fr_watch_sources[0].label), '1169/2011');
  assert.equal(act_number('EU 급속냉동식품 지침 89/108/EEC'), '89/108');
  const ex = ['art_1', 'art_5', 'art_9', 'anx_II'].map(p => ({ part: p, name: p, before: 'a', after: 'b', cut_start: false, cut_end: false }));
  assert.deepEqual(pick_excerpts(ex, new Set(['art_9', 'anx_II'])).map(e => e.part), ['art_9', 'anx_II', 'art_1', 'art_5']);
});

const input = {
  country: 'FR', source_label: 'EU 식품정보제공규정 1169/2011', change_summary: '새 통합본',
  excerpts: [{ part: 'art_24', name: '제24조', before: 'la date limite de consommation', after: 'la date limite de consommation est indiquée. Applicable à partir du 1er mars 2027 (2027-03-01).', cut_start: false, cut_end: false }],
  checks: review_targets('fr'),
};
const raw = (over = {}) => ({
  summary_ko: 'DLC 표시 문장이 늘었다. 시행일이 정해졌다.', applies: 'yes', applies_reason_ko: '혜윰 냉동 떡은 DLC 대상일 수 있음',
  effective_date: '2027-03-01', effective_quote: 'Applicable à partir du 1er mars 2027 (2027-03-01).',
  changes: [{ part: 'art_24', before_quote: 'la date limite de consommation', after_quote: 'la date limite de consommation est indiquée.', meaning_ko: '표시 방법 추가' }],
  affected_checks: [{ id: 'fr_date_dlc', reason_ko: 'DLC 선택 확인', proposal_ko: '문구 갱신' }],
  other_impact_ko: null, ...over,
});
const meta = { model: 'm', created_at: '2026-12-13T00:00:00.000Z' };

test('AI 답 검증: 맞는 답은 그대로 · 원문에 없는 인용은 인용 확인 실패 · 없는 [확인] id 제외 · 날짜 문장이 없으면 시행일 제외 · 형식이 틀리면 null', () => {
  const ok = verify_law_review(raw(), input, meta);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.changes[0].quote_ok, true);
  assert.deepEqual(ok.affected.map(a => [a.id, a.title]), [['fr_date_dlc', '프랑스 기한 종류(DDM·DLC) 선택']], '제목은 AI가 아니라 확인 목록에서');
  assert.equal(ok.effective_date, '2027-03-01');
  const bad = verify_law_review(raw({
    changes: [{ part: 'art_24', before_quote: 'texte inventé', after_quote: 'la date limite', meaning_ko: 'x' }, { part: 'art_99', before_quote: '', after_quote: 'x', meaning_ko: 'y' }],
    affected_checks: [{ id: 'made_up', reason_ko: '', proposal_ko: '' }, { id: 'fr_date_dlc', reason_ko: 'a', proposal_ko: 'b' }, { id: 'fr_date_dlc', reason_ko: 'a', proposal_ko: 'b' }],
    effective_quote: 'Applicable dès 2027',
  }), input, meta);
  assert.deepEqual(bad.changes.map(c => c.quote_ok), [false, false]);
  assert.equal(bad.affected.length, 1, '없는 id·중복 제외');
  assert.equal(bad.effective_date, null);
  assert.equal(bad.problems.length, 4);
  assert.ok(bad.problems.some(p => /시행일 제외/.test(p)) && bad.problems.some(p => /없는 \[확인\] id/.test(p)));
  assert.equal(verify_law_review({ summary_ko: 1 }, input, meta), null);
  assert.equal(verify_law_review(raw({ effective_date: '1 mars 2027' }), input, meta).effective_date, null, '날짜 모양이 다르면 제외');
});

test('AI 입력: 발췌·[확인] 목록·제품 종류 설명뿐(주소·제품 자료 없음) · 응답 형식', () => {
  const body = JSON.parse(law_review_request(input));
  assert.deepEqual(Object.keys(body).sort(), ['automatic_summary', 'checks', 'country', 'excerpts', 'product_profile', 'source']);
  assert.ok(!JSON.stringify(body).includes('https://'));
  assert.ok(law_review_schema.safeParse(raw()).success);
});

test('HOME 한 줄: AI 정리가 있으면 요약 첫 문장 · 해당 여부 · [확인] 영향 줄 수 · 없으면 자동 확인 문구 그대로', () => {
  const ai = verify_law_review(raw(), input, meta);
  assert.equal(home_message('기계 문구', { excerpts: input.excerpts, ai, ai_error: null }), 'DLC 표시 문장이 늘었다. · 혜윰 제품 해당 · [확인] 1줄 영향 · 라벨 탭에서 자세히');
  assert.equal(home_message('기계 문구', { excerpts: input.excerpts, ai: null, ai_error: 'x' }), '기계 문구');
  assert.equal(home_message('기계 문구', null), '기계 문구');
  const list = home_notices([{ id: '1', country_code: 'FR', source_id: 'eu_1169', kind: 'new_version', change_key: 'k', title: 't', message: '기계 문구', url: null, detected_at: '2026-12-13', resolved_at: null, review: { excerpts: [], ai, ai_error: null } }], false);
  assert.match(list.notices[0].message, /\[확인\] 1줄 영향/);
  assert.equal(read_notice_review({ excerpts: 'x' }), null, '손상된 값은 버림');
  assert.equal(read_notice_review({ excerpts: [], ai: { summary_ko: 1 } }).ai, null);
});

test('조 나누기: 태그 조각(id=…·<div class=…)이 본문에 남지 않음 — 형식만 다른 두 판이 같은 본문으로 나옴', () => {
  const a = act_parts('<div class="eli-subdivision" id="art_1"><p>Article 1</p><p>Objet</p></div><div class="eli-subdivision" id="art_2"><p>Article 2</p></div>');
  const b = act_parts('<section id="art_1"><span>Article 1</span> <span>Objet</span></section><section id="art_2"><span>Article 2</span></section>');
  assert.deepEqual(a, { art_1: 'Article 1 Objet', art_2: 'Article 2' });
  assert.deepEqual(a, b);
});

// ───── 자동 확인에서 발췌 만들기 ─────
const acts = fr_watch_sources.filter(s => s.kind === 'eu_act');
const latest_json = (over = {}) => ({ results: { bindings: acts.filter(a => (over[a.celex] ?? a.baseline) !== null).map(a => ({ base: { value: a.celex }, latest: { value: over[a.celex] ?? a.baseline } })) } });
const act_html = (body = {}) => `<html><div id="art_1">Article 1 ${body.art_1 ?? 'objet'}</div><div id="art_9">Article 9 ${body.art_9 ?? 'mentions obligatoires'}</div><div id="art_50">Article 50 ${body.art_50 ?? 'entrée en vigueur'}</div><div id="anx_II">ANNEXE II ${body.anx_II ?? 'allergènes'}</div></html>`;
const toc = { sections: [{ sections: [{ id: 'LEGISCTA000032807816', articles: [{ num: 'R412-7', id: 'A7', etat: 'VIGUEUR' }] }, { articles: [{ num: 'R412-18', id: 'A18', etat: 'VIGUEUR' }] }] }] };
function fake({ latest = {}, html = {}, fail = [], texts = {} } = {}) {
  const calls = [];
  return { calls, deps: {
    fetch_json: async () => latest_json(latest),
    fetch_text: async url => { calls.push(url); if (fail.includes(url)) throw new Error('요청 실패 404'); if (url.includes('food.ec.europa.eu')) return '<main><a href="https://eur-lex.europa.eu/a">A</a></main>'; return html[url] ?? act_html(); },
    legifrance: async (path, body) => path.endsWith('tableMatieres') ? toc : ({ article: { id: body.id, num: body.id === 'A7' ? 'R412-7' : 'R412-18', etat: 'VIGUEUR', dateDebut: Date.UTC(2016, 6, 1), texte: texts[body.id] ?? `texte ${body.id}` } }),
    hash: t => `h:${t}`,
    now: () => new Date('2026-12-13T00:00:00Z'),
  } };
}
const cel = c => `https://publications.europa.eu/resource/celex/${c}`;

test('법령 변경 검토 요청에 유기농·LOT·상반되는 영양표 선택 등 조건부 확인을 나라별로 한 번씩 포함한다', () => {
  for (const country of ['fr', 'sg']) {
    const checks = JSON.parse(law_review_request({ ...input, country: country.toUpperCase(), checks: review_targets(country) })).checks;
    const ids = new Set(checks.map(c => c.id));
    assert.equal(ids.size, checks.length);
    assert.ok(ids.has('organic_terms'), country);
    for (const id of ['sg_lot_printed', 'sg_date_mark', 'sg_date_standard', 'sg_nip_not_required', ...sg_claim_ids]) {
      assert.equal(ids.has(id), country === 'sg', id);
    }
    for (const pack of ['unit', 'outer']) for (const required of [true, false]) {
      const available = output_checks(country, pack, {
        organic: true, sg_lot_empty: true, frozen: true, gluten_free_claim: true,
        storage_conditional: true, empty_conditional: ['storage', 'instructions'],
        sg_nutrition_held: true, sg_nip_duty_yes: required, sg_nip_duty_none: !required,
      });
      for (const check of available) {
        const entry = checks.find(c => c.id === check.id);
        assert.ok(entry?.basis.includes(check.basis), `${country}/${pack}/${check.id}`);
        if (check.group === 'sg_nutrients' || check.group === 'sg_date_size') assert.ok(entry?.title.includes(check.label),check.id);
        assert.deepEqual(Object.keys(entry).sort(), ['basis', 'id', 'title']);
      }
    }
  }
  assert.ok(cited_parts(review_targets('fr')).acts.get('2018/848')?.has('art_30'));
});

test('EU 유기농법 첫 기준과 이후 판을 독립적으로 관리하고 변경 시 제30조를 먼저 발췌한다', async () => {
  const source_id = 'eu_2018_848', baseline = '02018R0848-20250325', next = '02018R0848-20270101';
  const body = version => [1, 2, 3, 4, 5, 6, 30].map(n => `<div id="art_${n}">Article ${n} ${version}</div>`).join('');
  const first = await run_fr_law_watch({}, fake({ html: { [cel(baseline)]: body('a') } }).deps);
  assert.equal(first.snapshots[source_id]?.version, baseline);
  assert.deepEqual(first.changes, []);
  const f = fake({ latest: { '32018R0848': next }, html: { [cel(next)]: body('b'), [cel(baseline)]: body('a') } });
  const second = await run_fr_law_watch(first.snapshots, f.deps);
  assert.deepEqual(second.changes.map(c => [c.source_id, c.kind]), [[source_id, 'new_version']]);
  assert.equal(second.changes[0].excerpts[0].part, 'art_30');
  assert.equal(second.snapshots.eu_2018_775.version, first.snapshots.eu_2018_775.version);
});

test('EU 법령 새 통합본: 이전 판 본문을 받아 바뀐 조·부속서 발췌 · [확인] 근거가 인용한 곳 먼저 · 이전 판을 못 받으면 발췌 없이 알림', async () => {
  const first = await run_fr_law_watch({}, fake().deps);
  const NEW = '02011R1169-20270115';
  const f = fake({ latest: { '32011R1169': NEW }, html: { [cel(NEW)]: act_html({ art_1: 'objet modifié', art_9: 'mentions obligatoires et QR', anx_II: 'allergènes, dont sarrasin' }) } });
  const r = await run_fr_law_watch(first.snapshots, f.deps);
  const c = r.changes.find(x => x.source_id === 'eu_1169');
  assert.equal(c.kind, 'new_version');
  assert.ok(f.calls.includes(cel('02011R1169-20250401')), '이전 판(지난 기록의 판) 본문을 받음');
  assert.deepEqual(c.excerpts.map(e => e.part), ['art_9', 'anx_II', 'art_1'], '근거가 인용한 제9조·부속서 II 먼저');
  assert.match(c.excerpts[1].after, /sarrasin/); assert.doesNotMatch(c.excerpts[1].before, /sarrasin/);
  assert.equal(r.snapshots.eu_1169.texts, undefined, 'EU 법령 본문은 기록에 남기지 않음(Cellar에서 다시 받음)');
  const g = fake({ latest: { '32011R1169': NEW }, html: { [cel(NEW)]: act_html({ art_9: 'nouveau' }) }, fail: [cel('02011R1169-20250401')] });
  const r2 = await run_fr_law_watch(first.snapshots, g.deps);
  const c2 = r2.changes.find(x => x.source_id === 'eu_1169');
  assert.equal(c2.kind, 'new_version'); assert.equal(c2.excerpts, undefined);
});

test('EU 법령 첫 실행 기준 판 불일치: 기준 판 본문과 비교해 바뀐 곳 이름·발췌', async () => {
  const NEW = '02018R0775-20270101';
  const f = fake({ latest: { '32018R0775': NEW }, html: { [cel(NEW)]: act_html({ art_50: 'entrée en vigueur 2027' }) } });
  const r = await run_fr_law_watch({}, f.deps);
  const c = r.changes.find(x => x.source_id === 'eu_2018_775');
  assert.equal(c.kind, 'baseline_mismatch');
  assert.ok(f.calls.includes(cel('02018R0775-20190609')), '라벨 규칙 대조 판 본문');
  assert.deepEqual(c.sections, ['제50조']);
  assert.match(c.excerpts[0].after, /2027/);
});

test('소비법: 조항 본문을 기록에 남기고 다음 변경 때 이전·이후 발췌 · 본문 없는 예전 기록은 발췌 안 함', async () => {
  const first = await run_fr_law_watch({}, fake().deps);
  assert.deepEqual(first.snapshots.fr_consumer_code.texts, { 'R412-7': 'texte A7', 'R412-18': 'texte A18' });
  const r = await run_fr_law_watch(first.snapshots, fake({ texts: { A7: 'texte A7 en langue française' } }).deps);
  const c = r.changes.find(x => x.source_id === 'fr_consumer_code');
  assert.deepEqual(c.excerpts.map(e => [e.part, e.before, e.after]), [['R412-7', 'texte A7', 'texte A7 en langue française']]);
  const old = { ...first.snapshots.fr_consumer_code }; delete old.texts;
  const src = fr_watch_sources.find(s => s.id === 'fr_consumer_code');
  const changed = compare_fr_snapshot(src, old, r.snapshots.fr_consumer_code);
  assert.equal(changed[0].kind, 'article_changed'); assert.equal(changed[0].excerpts, undefined);
});

test('SFA PDF: 쪽 본문이 기록에 있으면 바뀐 쪽 발췌(절 이름 포함)', () => {
  const src = law_watch_sources.find(s => s.id === 'sfa_label_guide');
  const snap = (texts, amendment = '2025-11') => ({ source_id: src.id, checked_at: 'x', page_updated: null, pdf_url: 'https://www.sfa.gov.sg/a.pdf', amendment, page_hashes: texts.map(t => `h:${t}`), sections: [{ title: 'Date Marking', page: 2 }], items: [], page_texts: texts });
  const out = compare_snapshot(src, snap(['cover', 'use by date']), snap(['cover', 'use by date or expiry date'], '2027-01'));
  assert.equal(out[0].kind, 'amendment');
  assert.deepEqual(out[0].excerpts.map(e => [e.part, e.name, e.after]), [['p2', '2쪽 (Date Marking)', 'use by date or expiry date']]);
  const legacy = snap(['cover', 'use by date']); delete legacy.page_texts;
  assert.equal(compare_snapshot(src, legacy, snap(['cover', 'changed']))[0].excerpts, undefined);
});

// ───── 실행 순서: AI 정리 ─────
const excerpt = { part: 'art_9', name: '제9조', before: 'a', after: 'b', cut_start: false, cut_end: false };
function job_deps({ fr_changes = [], ask } = {}) {
  const log = { notices: [], asked: [] };
  return { log, deps: {
    load_states: async () => [],
    save_run: async (states, rows) => { log.notices.push(...rows); return rows.length; },   // 2026-12-13: 비교 기준·알림 한 번에 저장
    check_sg: async () => ({ snapshots: {}, changes: [] }),
    check_fr: async () => ({ snapshots: {}, changes: fr_changes }),
    hash: t => `h${t.length}`,
    ask_review: ask && (async inp => { log.asked.push(inp); return ask(inp); }),
    now: () => new Date('2026-12-13T00:00:00Z'),
  } };
}
const change = (i, ex = [excerpt]) => ({ source_id: 'eu_1169', label: 'EU 식품정보제공규정 1169/2011', kind: 'new_version', summary: `새 통합본 ${i}`, sections: ['제9조'], url: 'https://eur-lex.europa.eu/x', ...(ex ? { excerpts: ex } : {}) });

test('실행: 발췌가 있는 알림만 AI 정리 · 검증한 답만 붙임 · 실패해도 알림·발췌는 남김 · 실행당 상한 · AI 없으면 발췌만', async () => {
  const good = { summary_ko: '바뀜.', applies: 'unclear', applies_reason_ko: 'r', effective_date: null, effective_quote: null, changes: [{ part: 'art_9', before_quote: 'a', after_quote: 'b', meaning_ko: 'm' }], affected_checks: [], other_impact_ko: null };
  const a = job_deps({ fr_changes: [change(1), change(2, null)], ask: () => ({ raw: good, model: 'm' }) });
  const r = await run_law_watch_job(a.deps, { force: true });
  assert.equal(r.reviewed, 1); assert.equal(a.log.asked.length, 1);
  assert.equal(a.log.asked[0].country, 'FR'); assert.ok(a.log.asked[0].checks.some(c => c.id === 'fr_quid'));
  assert.equal(a.log.notices[0].review.ai.summary_ko, '바뀜.');
  assert.equal(a.log.notices[1].review, null, '발췌 없는 알림은 정리 없음');

  const b = job_deps({ fr_changes: [change(1)], ask: () => { throw new Error('timeout'); } });
  await run_law_watch_job(b.deps, { force: true });
  assert.equal(b.log.notices[0].review.ai, null); assert.match(b.log.notices[0].review.ai_error, /AI 정리 실패\(timeout\)/);
  assert.deepEqual(b.log.notices[0].review.excerpts, [excerpt]);

  const c = job_deps({ fr_changes: [change(1)], ask: () => ({ raw: { nope: 1 }, model: 'm' }) });
  await run_law_watch_job(c.deps, { force: true });
  assert.match(c.log.notices[0].review.ai_error, /형식/);

  const many = job_deps({ fr_changes: Array.from({ length: law_review_max_calls + 2 }, (_, i) => change(i)), ask: () => ({ raw: good, model: 'm' }) });
  await run_law_watch_job(many.deps, { force: true });
  assert.equal(many.log.asked.length, law_review_max_calls);
  assert.match(many.log.notices.at(-1).review.ai_error, /상한/);

  const none = job_deps({ fr_changes: [change(1)] });
  await run_law_watch_job(none.deps, { force: true });
  assert.deepEqual(none.log.notices[0].review, { excerpts: [excerpt], ai: null, ai_error: null });
});

test('서버·주소·화면: AI는 서버에서 store:false · 제품 자료 없음 · 알림 상세는 팀원만 · [확인 완료]는 규칙을 바꾸지 않음 · review 열', () => {
  const srv = read('src/features/labels/server/law_review_server.ts');
  assert.match(srv, /import 'server-only'/); assert.match(srv, /store: false/); assert.match(srv, /maxRetries: 0/);
  assert.match(srv, /LABELS_OPENAI_API_KEY/);
  const store = read('src/features/labels/server/law_watch_store.ts');
  assert.match(store, /ask_review: law_review_asker\(\)/);
  assert.match(store, /\.eq\('id', id\)\.is\('resolved_at', null\)/, '처리 안 된 알림만 처리');
  const route = read('src/app/api/labels/law_notices/route.ts');
  assert.match(route, /team_reader_check/); assert.match(route, /editor_label/);
  assert.match(route, /country !== 'FR' && country !== 'SG'/);
  const panel = read('src/features/labels/components/law_notice_panel.tsx');
  assert.match(panel, /AI 정리 · 아래 원문 발췌와 출처 원문으로 대조해 확인/);
  assert.match(panel, /라벨 규칙은 자동으로 바뀌지 않음/);
  assert.match(panel, /확인 완료/);
  assert.match(read('src/features/labels/components/label_workspace.tsx'), /<LawNoticePanel country=\{country_code\}\/>/);
  const sql = read('supabase/migrations/20261213000600_label_law_watch.sql');
  assert.match(sql, /review\s+jsonb null/);
});
