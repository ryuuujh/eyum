// 2026-12-13 PR #59 7차 검토 반영.
//  ① 최신 통합본 목록(SPARQL)에서 법령 줄이 빠지면 판본 변경으로 보지 않는다 — 지난 기록에 판이 있었는데 이번 목록에 없으면 "읽기 실패", 기록 유지.
//     예전에는 판이 null(원문)이 되면서 원법 본문을 받아 "새 통합본 원문 · 바뀐 곳: …" 알림과 원법 문구 발췌가 남았고, 다음 실행에 목록이 돌아오면 같은 알림이 한 번 더 생겼다.
//     검토 요청 테스트: 한 줄 누락 · 빈 목록 · 다음 실행 정상 복귀(알림 0건).
//  같은 문제("이번 응답에 없다"를 "없어졌다"로 봄)를 다른 출처에서도 찾아 함께 막았다: 소비법 목차의 제2절이 통째로 빠짐 · 조항 응답에 본문 없음 ·
//     SG 의견 수렴 페이지에서 개정안 목록을 하나도 찾지 못함 · 페이지 갱신 날짜를 찾지 못함.
// 모의 문서·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { law_watch_save_conflict } from '../services/law_watch_notices.ts';
import { run_law_watch_job } from '../server/law_watch_job.ts';
import { run_fr_law_watch, sparql_missing_note, sparql_empty_note } from '../server/law_watch_fr_core.ts';
import { run_law_watch } from '../server/law_watch_core.ts';
import { fr_watch_sources, cellar_url, legifrance_article_key } from '../services/law_watch_fr.ts';

const hash = t => createHash('sha256').update(t).digest('hex');
const DAY = 24 * 60 * 60_000;
const T0 = new Date('2026-11-01T00:00:00Z'), T1 = new Date(T0.getTime() + 31 * DAY), T2 = new Date(T1.getTime() + DAY), T3 = new Date(T2.getTime() + DAY);
const acts = fr_watch_sources.filter(s => s.kind === 'eu_act');
const eu = acts.find(s => s.celex === '32011R1169'), other = acts.find(s => s.celex === '32008R1333'), bare = acts.find(s => s.baseline === null);
const consolidated = (a, ymd) => `0${a.celex.slice(1)}-${ymd}`;
const V = { B: consolidated(eu, '20260101'), C: consolidated(eu, '20270101') };
const body = t => `<div id="art_9"><p>Article 9</p><p>Les mentions obligatoires ${t}.</p></div><div id="art_10"><p>Article 10</p><p>Sans changement.</p></div>`;
const parts_of = t => ({ art_9: hash(`Article 9 Les mentions obligatoires ${t}.`), art_10: hash('Article 10 Sans changement.') });
// 목록 응답: [법령, 판] 쌍마다 한 줄. 판이 null이면 그 법령 줄이 없다(= 응답에서 빠짐)
const sparql = pairs => ({ results: { bindings: pairs.filter(([, v]) => v !== null).map(([a, celex]) => ({ base: { value: a.celex }, celex: { value: celex } })) } });
const snap = (a, version, text = 'x', at = T0) => ({ source_id: a.id, checked_at: at.toISOString(), version, parts: parts_of(text), items: [] });
const run = (prev, list, { sources = acts, now = T1, calls = [], html = () => body('orig') } = {}) =>
  run_fr_law_watch(prev, { fetch_json: async () => sparql(list), fetch_text: async url => { calls.push(url); return html(url); }, hash, now: () => now }, sources);
const kinds = changes => changes.map(c => c.kind);

// ───── ① 검토 요청: 한 줄 누락 ─────
test('① 재현 → 수정: 지난 기록이 B인 법령의 줄만 목록에서 빠지면 "읽기 실패"만 남기고 기록은 B 그대로 — 판본 변경 알림·원법 본문 요청·발췌 없음', async () => {
  const prev = { [eu.id]: snap(eu, V.B, 'b'), [other.id]: snap(other, other.baseline) };
  const calls = [];
  const out = await run(prev, [[eu, null], [other, other.baseline]], { sources: [eu, other], calls });
  assert.deepEqual(out.changes.map(c => [c.source_id, c.kind]), [[eu.id, 'unreadable']], '예전: new_version("새 통합본 원문 · 바뀐 곳: 제9조")와 원법 문구 발췌');
  const c = out.changes[0];
  assert.ok(c.summary.includes(sparql_missing_note(V.B)), c.summary);
  assert.equal(c.excerpts, undefined); assert.deepEqual(c.sections, []);
  assert.deepEqual(out.snapshots[eu.id], prev[eu.id], '기록은 판·본문 지문·확인 시각까지 그대로');
  assert.deepEqual(calls, [], '원법 본문을 받지 않는다');
  // 같은 실행의 다른 법령은 정상(그대로 · 확인 시각만 새로)
  assert.deepEqual(out.snapshots[other.id], { ...prev[other.id], checked_at: T1.toISOString() });
});

// 가짜 저장소(같은 (출처, 종류, change_key) 알림은 한 번만)
function fake_store() {
  const snapshots = new Map(), notices = [];
  return {
    snapshots, notices,
    load: async () => [...snapshots.values()].map(r => ({ ...r })),
    save: async (states, rows) => {
      if (states.some(s => (snapshots.get(s.source_id)?.revision ?? 0) !== (s.base_revision ?? -1))) return law_watch_save_conflict;
      let added = 0;
      for (const n of rows) if (!notices.some(x => x.source_id === n.source_id && x.kind === n.kind && x.change_key === n.change_key)) { notices.push(n); added += 1; }
      for (const { base_revision, ...s } of states) snapshots.set(s.source_id, { ...s, revision: base_revision + 1 });
      return added;
    },
  };
}
const seed = (store, list) => { for (const [a, version, text] of list) store.snapshots.set(a.id, { source_id: a.id, country_code: 'FR', snapshot: snap(a, version, text), checked_at: T0.toISOString(), attempted_at: T0.toISOString(), revision: 1 }); };
const job = (store, list, now, sources, asked = [], calls = []) => ({ load_states: store.load, save_run: store.save, hash, now: () => now, check_sg: async prev => ({ snapshots: prev, changes: [] }),
  check_fr: prev => run(prev, list, { sources, now, calls, html: url => body(url === cellar_url(V.C) ? 'c' : url === cellar_url(V.B) ? 'b' : 'orig') }), ask_review: async input => { asked.push(input); return { raw: {}, model: 'm' }; } });

test('① 검토의 순서 그대로: 한 줄 누락(읽기 실패) → 다음 실행에 목록이 B로 돌아오면 알림 0건 · 그 뒤 실제로 C가 나오면 B → C 알림 한 건', async () => {
  const store = fake_store(), asked = [], calls = [];
  seed(store, [[eu, V.B, 'b']]);
  const miss = await run_law_watch_job(job(store, [[eu, null]], T1, [eu], asked, calls), { force: true });
  assert.deepEqual([miss.ran, miss.checked, miss.failed, miss.reviewed], [true, 0, 1, 0]);
  assert.deepEqual(store.notices.map(n => n.kind), ['unreadable'], '판본 변경 알림 없음');
  assert.equal(store.notices[0].review, null); assert.equal(asked.length, 0, 'AI 정리 요청 없음'); assert.deepEqual(calls, []);
  const kept = store.snapshots.get(eu.id);
  assert.equal(kept.snapshot.version, V.B); assert.deepEqual(kept.snapshot.parts, parts_of('b'));
  assert.equal(Date.parse(kept.checked_at), T0.getTime(), '마지막 성공 시각도 그대로(다음 실행이 다시 본다)');
  // 다음 실행: 목록 정상 복귀
  const back = await run_law_watch_job(job(store, [[eu, V.B]], T2, [eu], asked, calls), { force: true });
  assert.deepEqual([back.ran, back.checked, back.failed, back.changes, back.new_notices], [true, 1, 0, 0, 0], '정상 복귀 — 알림 0건(예전: 같은 판본 변경 알림이 한 번 더)');
  assert.deepEqual(store.notices.map(n => n.kind), ['unreadable']); assert.deepEqual(calls, []);
  // 실제 개정은 놓치지 않는다
  const real = await run_law_watch_job(job(store, [[eu, V.C]], T3, [eu], asked, calls), { force: true });
  assert.equal(real.new_notices, 1);
  assert.match(store.notices.at(-1).message, /새 통합본 2027-01-01\(이전 2026-01-01\) · 바뀐 곳: 제9조/);
  assert.match(store.notices.at(-1).review.excerpts[0].before, /obligatoires b/); assert.match(store.notices.at(-1).review.excerpts[0].after, /obligatoires c/);
});

// ───── ① 검토 요청: 빈 목록 ─────
const all_prev = () => Object.fromEntries(acts.map(a => [a.id, snap(a, a.baseline)]));
test('① 빈 목록: EU 법령 모두 "읽기 실패"만 — 판본 변경 알림 0건 · 본문 요청 0번 · 기록 그대로', async () => {
  const prev = all_prev(), calls = [];
  const out = await run(prev, [], { calls });
  assert.equal(acts.length, 8);
  assert.deepEqual(kinds(out.changes), Array(acts.length).fill('unreadable'), '예전: 통합본이 있던 법령마다 "새 통합본 원문" 알림');
  assert.ok(out.changes.every(c => c.summary.includes(sparql_empty_note)));
  assert.deepEqual(out.snapshots, prev);
  assert.deepEqual(calls, []);
});

test('① 빈 목록 → 다음 실행 정상 복귀: 알림 0건(작업 전체)', async () => {
  const store = fake_store();
  seed(store, acts.map(a => [a, a.baseline, 'x']));
  const empty = await run_law_watch_job(job(store, [], T1, acts), { force: true });
  assert.deepEqual([empty.checked, empty.failed], [0, acts.length]);
  assert.ok(store.notices.every(n => n.kind === 'unreadable')); assert.equal(store.notices.length, acts.length);
  assert.deepEqual(acts.map(a => store.snapshots.get(a.id).snapshot.version), acts.map(a => a.baseline));
  assert.ok(acts.every(a => Date.parse(store.snapshots.get(a.id).checked_at) === T0.getTime()), '마지막 성공 시각 그대로');
  const back = await run_law_watch_job(job(store, acts.map(a => [a, a.baseline]), T2, acts), { force: true });
  assert.deepEqual([back.checked, back.failed, back.changes, back.new_notices], [acts.length, 0, 0, 0]);
  assert.equal(store.notices.length, acts.length, '새 알림 없음');
});

test('① 첫 실행(기록 없음)에서도 같다: 대조 판이 있는 법령이 목록에 없으면 읽기 실패·기록 없음 — "최신 통합본 원문" 불일치 알림을 만들지 않는다', async () => {
  const one = await run({}, [[eu, null], [other, other.baseline]], { sources: [eu, other] });
  assert.deepEqual(one.changes.map(c => [c.source_id, c.kind]), [[eu.id, 'unreadable']]); assert.ok(one.changes[0].summary.includes(sparql_missing_note(eu.baseline)), one.changes[0].summary);
  assert.equal(one.snapshots[eu.id], undefined, '기록을 남기지 않아 다음 실행이 다시 본다');
  assert.equal(one.snapshots[other.id].version, other.baseline, '다른 법령은 기준이 남는다');
  // 보는 법령이 하나뿐인데 그 줄이 없으면 빈 목록과 같다
  const only = await run({}, [[eu, null]], { sources: [eu] });
  assert.deepEqual(kinds(only.changes), ['unreadable']); assert.ok(only.changes[0].summary.includes(sparql_empty_note)); assert.deepEqual(only.snapshots, {});
  const empty = await run({}, []);
  assert.deepEqual(kinds(empty.changes), Array(acts.length).fill('unreadable')); assert.deepEqual(empty.snapshots, {});
});

// ───── 판이 원래 없는 법령·실제 변경은 전과 같다 ─────
test('통합본이 원래 없는 법령(2011/91)은 목록에 없어도 정상: 다른 법령 줄이 있으면 그대로 · 기록 유지가 아니라 확인 시각 갱신', async () => {
  const prev = { [bare.id]: snap(bare, null), [eu.id]: snap(eu, V.B, 'b') };
  const calls = [];
  const out = await run(prev, [[eu, V.B]], { sources: [bare, eu], calls });
  assert.deepEqual(out.changes, []); assert.deepEqual(calls, []);
  assert.equal(out.snapshots[bare.id].checked_at, T1.toISOString()); assert.equal(out.snapshots[bare.id].version, null);
  // 첫 실행도 전과 같다(원문 본문을 받아 기준을 남김, 알림 없음)
  const first = await run({}, [[eu, eu.baseline]], { sources: [bare, eu] });
  assert.deepEqual(first.changes, []); assert.equal(first.snapshots[bare.id].version, null); assert.ok(Object.keys(first.snapshots[bare.id].parts).length > 0);
});

test('실제 변경은 그대로 알린다: 통합본이 없던 법령에 첫 통합본 · 이전 판으로 되돌아간 목록(C → B) · 한 줄 누락과 다른 법령의 실제 변경이 같은 실행에 있을 때', async () => {
  const first_cons = consolidated(bare, '20270301');
  const got = await run({ [bare.id]: snap(bare, null) }, [[bare, first_cons]], { sources: [bare] });
  assert.deepEqual(kinds(got.changes), ['new_version']); assert.match(got.changes[0].summary, /새 통합본 2027-03-01\(이전 원문\)/);
  const back = await run({ [eu.id]: snap(eu, V.C, 'c') }, [[eu, V.B]], { sources: [eu], html: url => body(url === cellar_url(V.B) ? 'b' : 'c') });
  assert.deepEqual(kinds(back.changes), ['new_version']); assert.match(back.changes[0].summary, /새 통합본 2026-01-01\(이전 2027-01-01\)/);
  // eu 줄은 빠지고 other는 새 판
  const X2 = consolidated(other, '20270601');
  const prev = { [eu.id]: snap(eu, V.B, 'b'), [other.id]: snap(other, other.baseline, 'x1') };
  const mixed = await run(prev, [[eu, null], [other, X2]], { sources: [eu, other], html: url => body(url === cellar_url(X2) ? 'x2' : 'x1') });
  assert.deepEqual(mixed.changes.map(c => [c.source_id, c.kind]), [[eu.id, 'unreadable'], [other.id, 'new_version']]);
  assert.deepEqual(mixed.snapshots[eu.id], prev[eu.id]); assert.equal(mixed.snapshots[other.id].version, X2);
});

test('목록 줄의 판 값이 형식에 맞지 않으면 그 줄은 없는 것과 같다 → 지난 기록이 있으면 읽기 실패', async () => {
  const prev = { [eu.id]: snap(eu, V.B, 'b'), [other.id]: snap(other, other.baseline) };
  const out = await run_fr_law_watch(prev, { fetch_json: async () => ({ results: { bindings: [{ base: { value: eu.celex }, celex: { value: 'unknown' } }, { base: { value: other.celex }, celex: { value: other.baseline } }] } }),
    fetch_text: async () => body('orig'), hash, now: () => T1 }, [eu, other]);
  assert.deepEqual(out.changes.map(c => [c.source_id, c.kind]), [[eu.id, 'unreadable']]); assert.deepEqual(out.snapshots[eu.id], prev[eu.id]);
});

// ───── 같은 문제: 소비법(Légifrance) ─────
const lf_source = fr_watch_sources.filter(s => s.kind === 'legifrance');
const toc = (arts = [['R412-4', 'A4'], ['R412-7', 'A7']]) => ({ sections: [{ id: 'LEGISCTA000032807810', title: 'Chapitre II', sections: [
  { id: 'LEGISCTA000032807816', title: 'Section 2', sections: [{ id: 'S1', articles: arts.map(([num, id]) => ({ num, id, etat: 'VIGUEUR' })) }] },
  { id: 'LEGISCTA000032807860', title: 'Section 4', articles: [{ num: 'R412-18', id: 'A18', etat: 'VIGUEUR' }] }] }] });
const nums = { A4: 'R412-4', A7: 'R412-7', A18: 'R412-18' };
const article = (id, texte = `<p>texte ${nums[id]}</p>`) => ({ article: { id, num: nums[id], etat: 'VIGUEUR', dateDebut: Date.UTC(2016, 6, 1), ...(texte === null ? {} : { texte }) } });
const lf_run = (prev, { arts, no_text = [], now = T1 } = {}) => run_fr_law_watch(prev, { fetch_json: async () => sparql([]), fetch_text: async () => '', hash, now: () => now,
  legifrance: async (path, b) => path.endsWith('tableMatieres') ? toc(arts) : article(b.id, no_text.includes(b.id) ? null : undefined) }, lf_source);

test('같은 문제(소비법): 목차에서 제2절 조항이 통째로 빠지면 "삭제·폐지" 알림이 아니라 읽기 실패 · 기록 유지 → 다음 실행 정상 복귀 알림 0건', async () => {
  const base = (await lf_run({}, { now: T0 })).snapshots;
  assert.deepEqual(Object.keys(base.fr_consumer_code.parts).sort(), ['R412-18', 'R412-4', 'R412-7']);
  const cut = await lf_run(base, { arts: [] });
  assert.deepEqual(kinds(cut.changes), ['unreadable'], '예전: R412-4(삭제·폐지), R412-7(삭제·폐지)');
  assert.match(cut.changes[0].summary, /제2절에 조항이 하나도 없음/);
  assert.deepEqual(cut.snapshots, base);
  assert.deepEqual((await lf_run(cut.snapshots, { now: T2 })).changes, [], '예전: R412-4(새 조항), R412-7(새 조항)');
  // 일부 조항만 빠진 것은 실제 폐지일 수 있어 전처럼 알린다
  const one = await lf_run(base, { arts: [['R412-4', 'A4']] });
  assert.deepEqual(one.changes.map(c => [c.kind, c.sections]), [['article_changed', ['R412-7(삭제·폐지)']]]);
});

test('같은 문제(소비법): 조항 응답에 본문이 없으면 "조항 변경(본문이 빈 글로)" 알림이 아니라 읽기 실패 · 기록 유지 → 다음 실행 알림 0건', async () => {
  const base = (await lf_run({}, { now: T0 })).snapshots;
  const cut = await lf_run(base, { no_text: ['A7'] });
  assert.deepEqual(kinds(cut.changes), ['unreadable']); assert.match(cut.changes[0].summary, /조항 응답에 본문이 없음\(R412-7\)/);
  assert.deepEqual(cut.snapshots, base);
  assert.deepEqual((await lf_run(cut.snapshots, { now: T2 })).changes, []);
  assert.throws(() => legifrance_article_key({ article: { id: 'A7', num: 'R412-7', etat: 'VIGUEUR', dateDebut: 0, texte: '<p> </p>' } }), /본문이 없음/);
  assert.equal(legifrance_article_key(article('A7')).text, 'texte R412-7');
});

// ───── 같은 문제: SG 의견 수렴 페이지 ─────
const PAGE = 'https://www.sfa.gov.sg/regulatory-standards-frameworks-guidelines/food-labelling-packaging-guidelines/labelling-requirements-for-food';
const guide_page = `<span>Last Updated 11 Nov 2026</span><a href="/api/assets/g1">A Guide to Food Labelling and Advertisements</a><a href="/api/assets/b1">Briefing Deck for Amendments to Labelling Requirements</a>`;
const consult_page = (items, date = '12 Nov 2026') => `${date ? `<span>Last Updated <!-- -->${date}</span>` : ''}${items.map(i => `<li><a href="/x">${i}</a></li>`).join('')}`;
const sg_run = (prev, consult, now = T1) => run_law_watch(prev, { fetch_text: async url => (url === PAGE ? guide_page : consult), fetch_bytes: async url => new TextEncoder().encode(url),
  extract_pages: async bytes => [`1 A Guide Amendments in Nov 2025 ${new TextDecoder().decode(bytes)}`, 'page 2'], hash, now: () => now });
const A = 'Food Regulations regarding a', B = 'Food (Amendment) Regulations 2027 (Labelling)';

test('같은 문제(SG): 지난 기록에 개정안이 있었는데 이번 페이지에서 하나도 찾지 못하면 읽기 실패 · 기록 유지 → 다음 실행에 목록이 돌아와도 알림 0건', async () => {
  const base = (await sg_run({}, consult_page([A, B]), T0)).snapshots;
  assert.deepEqual(base.sfa_consultation.items, [B, A].sort());
  const cut = await sg_run(base, consult_page([]));
  assert.deepEqual(cut.changes.map(c => [c.source_id, c.kind]), [['sfa_consultation', 'unreadable']]);
  assert.match(cut.changes[0].summary, /개정안 목록을 찾지 못함/);
  assert.deepEqual(cut.snapshots.sfa_consultation, base.sfa_consultation, '기록 그대로(예전: 빈 목록이 기준으로 저장됨)');
  assert.deepEqual((await sg_run(cut.snapshots, consult_page([A, B]), T2)).changes, [], '예전: "새 식품규정 개정안 2건"');
  // 원래 목록이 비어 있던 페이지는 전과 같다(첫 실행·그대로 모두 알림 없음), 일부만 내려간 것도 그대로 받는다
  const none = (await sg_run({}, consult_page([]), T0)).snapshots;
  assert.deepEqual((await sg_run(none, consult_page([]))).changes, []);
  const fewer = await sg_run(base, consult_page([A]));
  assert.deepEqual(fewer.changes, []); assert.deepEqual(fewer.snapshots.sfa_consultation.items, [A]);
  // 새 개정안은 전처럼 알린다
  assert.deepEqual((await sg_run(fewer.snapshots, consult_page([A, B]), T2)).changes.map(c => [c.kind, c.sections]), [['new_items', [B]]]);
});

test('같은 문제(SG): 페이지 갱신 날짜를 이번에 찾지 못하면 지난 날짜를 유지한다 → 다음 실행에 같은 날짜가 다시 보여도 "페이지 갱신(이전 없음)" 알림 없음', async () => {
  const base = (await sg_run({}, consult_page([A]), T0)).snapshots;
  assert.equal(base.sfa_consultation.page_updated, '2026-11-12');
  const cut = await sg_run(base, consult_page([A], null));
  assert.deepEqual(cut.changes, []);
  assert.equal(cut.snapshots.sfa_consultation.page_updated, '2026-11-12', '예전: null로 저장');
  assert.deepEqual((await sg_run(cut.snapshots, consult_page([A]), T2)).changes, [], '예전: "페이지 갱신 2026-11-12(이전 없음)"');
  // 날짜가 실제로 바뀌면 전처럼 알린다
  assert.deepEqual(kinds((await sg_run(cut.snapshots, consult_page([A], '2 Mar 2027'), T2)).changes), ['page_updated']);
});
