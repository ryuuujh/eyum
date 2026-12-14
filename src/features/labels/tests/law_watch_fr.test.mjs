// 2026-12-12 최유진: FR 라벨 근거 자료 월 1회 자동 확인(services/law_watch_fr.ts · server/law_watch_fr_core.ts). 실제 요청 없이 가짜 응답으로 본다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fr_watch_sources, sparql_latest_query, parse_sparql_latest, cellar_url, act_parts, part_name, part_order, ec_guidance_items, legifrance_targets, legifrance_article_key, compare_fr_snapshot } from '../services/law_watch_fr.ts';
import { run_fr_law_watch } from '../server/law_watch_fr_core.ts';
import { law_confirm_sources } from '../services/law_confirm.ts';

const acts = fr_watch_sources.filter(s => s.kind === 'eu_act');
const latest_json = (over = {}) => ({ results: { bindings: acts.filter(a => (over[a.celex] ?? a.baseline) !== null).map(a => ({ base: { value: a.celex }, latest: { value: over[a.celex] ?? a.baseline } })) } });
const act_html = (body = {}) => `<html><div id="art_1"><p>Article 1</p><div id="art_1.tit_1">Objet</div>${body.art_1 ?? 'texte un'}</div><div id="art_9">Article 9 ${body.art_9 ?? 'mentions'}</div><div id="anx_X">ANNEXE X ${body.anx_X ?? 'dates'}</div></html>`;
const guidance_html = (extra = '') => `<header><a href="https://eur-lex.europa.eu/x">menu</a></header><main><h2>Q&amp;A</h2><a href="https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:C:2018:196:FULL">COMMISSION NOTICE on Questions and Answers</a>
  <a href="/document/download/3eb7952a_en?filename=tolerances_1212_en.pdf">Guidance document</a>${extra}</main>`;
const toc = (arts = [['R412-4', 'LEGIARTI000032807826'], ['R412-7', 'LEGIARTI000032807834']]) => ({ sections: [{ id: 'LEGISCTA000032807810', title: 'Chapitre II', sections: [
  { id: 'LEGISCTA000032807816', title: 'Section 2', sections: [{ id: 'S1', articles: arts.map(([num, id]) => ({ num, id, etat: 'VIGUEUR' })) }] },
  { id: 'LEGISCTA000032807860', title: 'Section 4', articles: [{ num: 'R412-18', id: 'LEGIARTI000042662555', etat: 'VIGUEUR' }, { num: 'R412-19', id: 'X', etat: 'VIGUEUR' }] }] }] });
const article = (id, num, text = `texte ${num}`, day = Date.UTC(2016, 6, 1)) => ({ article: { id, num, etat: 'VIGUEUR', dateDebut: day, texte: `<p>${text}</p>` } });

function fake({ latest = {}, html = {}, guidance = guidance_html(), arts, texts = {}, fail = [], legifrance = true } = {}) {
  const calls = [];
  return { calls, deps: {
    fetch_json: async () => { calls.push('sparql'); if (fail.includes('sparql')) throw new Error('요청 실패 503'); return latest_json(latest); },
    fetch_text: async (url, headers) => { calls.push(url); if (fail.includes(url)) throw new Error('요청 실패 403');
      if (url.includes('food.ec.europa.eu')) return guidance;
      assert.equal(headers?.['Accept-Language'], 'fra', 'Cellar는 프랑스어 본문');
      return html[url] ?? act_html(); },
    legifrance: legifrance ? async (path, body) => { calls.push(`lf:${path}:${body.id ?? body.textId}`);
      if (path.endsWith('tableMatieres')) return toc(arts);
      const map = { LEGIARTI000032807826: 'R412-4', LEGIARTI000032807834: 'R412-7', LEGIARTI000042662555: 'R412-18', LEGIARTI000099999999: 'R412-7', LEGIARTI000011111111: 'R412-11' };
      return article(body.id, map[body.id], texts[body.id]); } : undefined,
    hash: text => `h:${text}`,
    now: () => new Date('2026-12-12T00:00:00Z'),
  } };
}

test('대상: EU 법령 8(SPARQL·Cellar) + 집행위 안내 문서 + Légifrance 소비법 제2절·R412-18 · DGCCRF는 서버 차단이라 제외 · 기준 판본이 출처 목록과 같음', () => {
  assert.deepEqual(acts.map(a => a.celex), ['32011R1169', '31989L0108', '32008R1333', '32006R1924', '32014R0828', '32018R0775', '32011L0091', '32018R0848']);
  assert.deepEqual(fr_watch_sources.filter(s => s.kind !== 'eu_act').map(s => s.kind), ['ec_guidance', 'legifrance']);
  assert.ok(!fr_watch_sources.some(s => /dgccrf/i.test(s.url)));
  const reg = law_confirm_sources.fr.map(s => `${s.url} ${s.baseline}`).join('\n');
  for (const a of acts) {
    assert.ok(reg.includes(a.celex), a.celex);
    const d = a.baseline?.match(/-(\d{4})(\d{2})(\d{2})$/);
    if (d && a.celex !== '32014R0828') assert.ok(reg.includes(`${d[1]}-${d[2]}-${d[3]}`), `${a.celex} 기준일이 출처 목록과 같음`);
  }
});

test('유기농법 행에 다른 법령 통합본만 오면 원래 판을 유지하고 읽기 실패로 알린다', async () => {
  const first = await run_fr_law_watch({}, fake().deps);
  const mixed = fake({ latest: { '32018R0848': '02018R0775-20270101' } });
  const retry = await run_fr_law_watch(first.snapshots, mixed.deps);
  assert.deepEqual(retry.changes.map(c => [c.source_id, c.kind]), [['eu_2018_848', 'unreadable']]);
  assert.deepEqual(retry.snapshots.eu_2018_848, first.snapshots.eu_2018_848);
  assert.ok(!mixed.calls.includes(cellar_url('02018R0775-20270101')));
});

test('읽기: SPARQL 질의·결과 · Cellar 주소(괄호 인코딩) · 조·부속서 나누기(제목 칸 제외) · 안내 문서 링크 · Légifrance 목차·조항', () => {
  const q = sparql_latest_query(['32011R1169', '32018R0775']);
  assert.match(q, /VALUES \?bl \{ "32011R1169"\^\^xsd:string "32018R0775"\^\^xsd:string \}/);
  assert.match(q, /cdm:act_consolidated_based_on_resource_legal/, '통합본 관계로 바로 찾음(전체 CELEX 훑기 아님)');
  assert.ok(!/STRSTARTS/.test(q));
  assert.deepEqual(parse_sparql_latest({ results: { bindings: [{ base: { value: '32011R1169' }, celex: { value: '02011R1169-20180101' } }, { base: { value: '32011R1169' }, celex: { value: '02011R1169-20250401' } }, { base: { value: '32011R1169' }, celex: { value: 'junk' } }] } }, ['32011R1169', '32011L0091']),
    { '32011R1169': '02011R1169-20250401', '32011L0091': null }, '여러 통합본 중 최신');
  assert.throws(() => parse_sparql_latest({ oops: 1 }, ['32011R1169']), /SPARQL 응답 형식/);
  assert.equal(cellar_url('52017XC1213(01)'), 'https://publications.europa.eu/resource/celex/52017XC1213%2801%29');
  assert.deepEqual(Object.keys(act_parts(act_html())), ['art_1', 'art_9', 'anx_X']);
  assert.match(act_parts(act_html()).art_1, /Article 1 Objet texte un/);
  // 예전 형식 통합본(id 없음): "Article premier"·"Article 2"·"ANNEXE" 제목 줄로 나눈다
  const old = '<p class="title-article-norm">Article premier</p><p>objet</p><p class="title-article-norm">Article 2</p><p>définitions</p><p class="title-annex-1">ANNEXE</p><p>liste</p>';
  assert.deepEqual(Object.keys(act_parts(old)), ['art_1', 'art_2', 'anx_I']);
  assert.match(act_parts(old).art_2, /Article 2 définitions/);
  assert.deepEqual(Object.keys(act_parts('<p class="title-annex-1">ANNEXE II</p><p>x</p>')), ['anx_II']);
  assert.deepEqual([part_name('art_9'), part_name('anx_XV')], ['제9조', '부속서 XV']);
  assert.deepEqual(['anx_X', 'art_10', 'anx_IV', 'art_9', 'anx_XIV'].sort(part_order), ['art_9', 'art_10', 'anx_IV', 'anx_X', 'anx_XIV']);
  const items = ec_guidance_items(guidance_html());
  assert.equal(items.length, 2, '본문(main) 밖 메뉴 링크 제외');
  assert.ok(items.some(i => i.startsWith('Guidance document | https://food.ec.europa.eu/document/download/')));
  assert.deepEqual(legifrance_targets(toc()), [{ num: 'R412-4', id: 'LEGIARTI000032807826' }, { num: 'R412-7', id: 'LEGIARTI000032807834' }, { num: 'R412-18', id: 'LEGIARTI000042662555' }]);
  assert.throws(() => legifrance_targets({ sections: [] }), /제2절/);
  assert.deepEqual(legifrance_article_key(article('A', 'R412-7', 'en <b>langue</b> française')), { id: 'A', num: 'R412-7', date: '2016-07-01', etat: 'VIGUEUR', text: 'en langue française' });
});

test('첫 실행: 기준 판과 같으면 알림 없음 · 다르면 baseline_mismatch · SPARQL은 한 번 · 법령마다 Cellar 한 번', async () => {
  const f = fake();
  const r = await run_fr_law_watch({}, f.deps);
  assert.deepEqual(r.changes, []);
  assert.equal(f.calls.filter(c => c === 'sparql').length, 1);
  assert.equal(f.calls.filter(c => c.includes('publications.europa.eu/resource/celex/')).length, acts.length);
  assert.equal(r.snapshots.eu_1169.version, '02011R1169-20250401');
  assert.equal(r.snapshots.eu_2011_91.version, null);
  assert.ok(f.calls.includes('https://publications.europa.eu/resource/celex/32011L0091'), '통합본 없으면 원문');
  assert.deepEqual(Object.keys(r.snapshots.fr_consumer_code.parts), ['R412-4', 'R412-7', 'R412-18']);
  assert.match(r.snapshots.fr_consumer_code.parts['R412-7'], /^LEGIARTI000032807834\|2016-07-01\|VIGUEUR\|h:texte R412-7$/);
  const m = await run_fr_law_watch({}, fake({ latest: { '32018R0775': '02018R0775-20270101' } }).deps);
  assert.deepEqual(m.changes.map(c => [c.source_id, c.kind]), [['eu_2018_775', 'baseline_mismatch']]);
  assert.match(m.changes[0].summary, /최신 통합본 2027-01-01.*대조 판 2019-06-09/);
});

test('다음 실행: 통합본 그대로면 Cellar 안 받음 · 새 통합본이면 바뀐 조·부속서 이름 · 새 안내 문서 · 조항 판 변경·새 조항', async () => {
  const first = await run_fr_law_watch({}, fake().deps);
  const same = fake();
  const r0 = await run_fr_law_watch(first.snapshots, same.deps);
  assert.deepEqual(r0.changes, []);
  assert.equal(same.calls.filter(c => c.includes('/resource/celex/')).length, 0, '통합본 그대로면 본문을 다시 받지 않음');
  assert.equal(r0.snapshots.eu_1169.checked_at, '2026-12-12T00:00:00.000Z');

  const NEW = '02011R1169-20270115';
  const f = fake({ latest: { '32011R1169': NEW }, html: { [`https://publications.europa.eu/resource/celex/${NEW}`]: act_html({ art_9: 'mentions ►M9 nouvelle', anx_X: 'dates modifiées' }) },
    guidance: guidance_html('<a href="https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:52027XC0101(01)">Commission Notice on date marking</a>'),
    arts: [['R412-4', 'LEGIARTI000032807826'], ['R412-7', 'LEGIARTI000099999999'], ['R412-11', 'LEGIARTI000011111111']] });
  const r = await run_fr_law_watch(first.snapshots, f.deps);
  const by = Object.fromEntries(r.changes.map(c => [c.source_id, c]));
  assert.equal(by.eu_1169.kind, 'new_version');
  assert.deepEqual(by.eu_1169.sections, ['제9조', '부속서 X']);
  assert.match(by.eu_1169.summary, /새 통합본 2027-01-15\(이전 2025-04-01\) · 바뀐 곳: 제9조, 부속서 X/);
  assert.equal(by.ec_guidance.kind, 'new_items'); assert.deepEqual(by.ec_guidance.sections, ['Commission Notice on date marking']);
  assert.equal(by.fr_consumer_code.kind, 'article_changed');
  assert.deepEqual(by.fr_consumer_code.sections, ['R412-7(시행 2016-07-01)', 'R412-11(새 조항)']);
  assert.equal(r.changes.length, 3);
});

test('실패: SPARQL 실패는 EU 법령만 unreadable · Légifrance 키 없음·Cellar 실패는 그 출처만 · 이전 기록 유지', async () => {
  const first = await run_fr_law_watch({}, fake().deps);
  const r = await run_fr_law_watch(first.snapshots, fake({ fail: ['sparql'], legifrance: false }).deps);
  assert.deepEqual(r.changes.map(c => c.source_id).sort(), [...acts.map(a => a.id), 'fr_consumer_code'].sort());
  assert.ok(r.changes.every(c => c.kind === 'unreadable'));
  assert.match(r.changes.find(c => c.source_id === 'fr_consumer_code').summary, /Légifrance API 키 없음/);
  assert.equal(r.snapshots.eu_1169, first.snapshots.eu_1169, '이전 기록 유지');
  // 통합본 본문이 Cellar에 없으면(828/2014 실제 404) 원문 본문으로 비교
  const fb = fake({ fail: ['https://publications.europa.eu/resource/celex/02011R1169-20250401'] });
  const b = await run_fr_law_watch({}, fb.deps);
  assert.deepEqual(b.changes, []);
  assert.ok(fb.calls.includes('https://publications.europa.eu/resource/celex/32011R1169'));
  assert.equal(b.snapshots.eu_1169.version, '02011R1169-20250401');
  const c = await run_fr_law_watch({}, fake({ fail: ['https://publications.europa.eu/resource/celex/02011R1169-20250401', 'https://publications.europa.eu/resource/celex/32011R1169'] }).deps);
  assert.deepEqual(c.changes.map(x => [x.source_id, x.kind]), [['eu_1169', 'unreadable']]);
  assert.ok(c.snapshots.eu_1924);
});

test('비교: 통합본 같으면 알림 없음 · 서식만 바뀐 새 통합본은 "조항 본문 그대로"', () => {
  const s = acts[0], snap = v => ({ source_id: s.id, checked_at: '', version: v, parts: { art_9: 'a' }, items: [] });
  assert.deepEqual(compare_fr_snapshot(s, snap('A'), snap('A')), []);
  assert.match(compare_fr_snapshot(s, snap('02011R1169-20250401'), snap('02011R1169-20270101'))[0].summary, /조항 본문은 그대로/);
});

test('서버 연결: server-only · Légifrance 키는 서버 환경변수에서만 · 샌드박스 기본·운영 전환 · 토큰 저장 안 함', () => {
  const src = readFileSync(new URL('../server/law_watch_server.ts', import.meta.url), 'utf8');
  assert.match(src, /^import 'server-only';/m);
  assert.match(src, /process\.env\.LEGIFRANCE_CLIENT_ID/); assert.match(src, /process\.env\.LEGIFRANCE_CLIENT_SECRET/);
  assert.ok(!/NEXT_PUBLIC_LEGIFRANCE/.test(src), '브라우저로 내보내지 않음');
  assert.match(src, /LEGIFRANCE_API_ENV === 'production' \? piste\.production : piste\.sandbox/);
  assert.match(src, /export function check_fr_label_law_sources\(/);
  assert.ok(!/user-agent/i.test(src));
  const core = readFileSync(new URL('../server/law_watch_fr_core.ts', import.meta.url), 'utf8');
  assert.ok(!/process\.env/.test(core), '실행 부분은 키를 모름(주입)');
});
