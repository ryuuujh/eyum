// 2026-12-13 PR #59 5차 검토 반영.
//  ① EU 통합본의 관측 시각 = 최신 통합본 목록(SPARQL) 응답을 받은 시각. 예전에는 법령마다 본문까지 받은 뒤의 시각이라, 목록에서 B를 먼저 봤어도
//     다른 법령의 본문 요청이 늦어지면 B에 뒤늦은 시각이 붙어, 그사이 다른 실행이 저장한 C를 B가 덮어썼다. (같은 문제: SG 페이지 → PDF, 소비법 목차 → 조항)
//  ② 요청한 EU 판본 본문을 받지 못하면(404) 변경 알림만 남긴다. 예전에는 대신 받은 원법 본문이 새 판의 "변경 후" 발췌로 들어갔다.
// 모의 문서·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { law_watch_save_conflict } from '../services/law_watch_notices.ts';
import { run_law_watch_job } from '../server/law_watch_job.ts';
import { run_law_watch } from '../server/law_watch_core.ts';
import { run_fr_law_watch, eu_act_excerpts } from '../server/law_watch_fr_core.ts';
import { law_watch_sources } from '../services/law_watch.ts';
import { compare_fr_snapshot, fr_watch_sources, cellar_url } from '../services/law_watch_fr.ts';

const hash = t => createHash('sha256').update(t).digest('hex');
const MIN = 60_000, DAY = 24 * 60 * MIN;
const T0 = new Date('2026-11-01T00:00:00Z'), T1 = new Date(T0.getTime() + 31 * DAY);
const iso = ms => new Date(T1.getTime() + ms).toISOString();
const acts = fr_watch_sources.filter(s => s.kind === 'eu_act');
const eu = acts.find(s => s.celex === '32011R1169') ?? acts[0], other = acts.find(s => s.id !== eu.id);
const consolidated = (a, ymd) => `0${a.celex.slice(1)}-${ymd}`;
const V = { A: consolidated(eu, '20250101'), B: consolidated(eu, '20260101'), C: consolidated(eu, '20270101') };
const X = { 1: consolidated(other, '20250101'), 2: consolidated(other, '20260601') };
const body = t => `<div id="art_9"><p>Article 9</p><p>Les mentions obligatoires ${t}.</p></div><div id="art_10"><p>Article 10</p><p>Sans changement.</p></div>`;
const sparql = pairs => ({ results: { bindings: pairs.map(([a, celex]) => ({ base: { value: a.celex }, celex: { value: celex } })) } });
const parts_of = t => ({ art_9: hash(`Article 9 Les mentions obligatoires ${t}.`), art_10: hash('Article 10 Sans changement.') });
const not_found = () => { throw new Error('요청 실패 404'); };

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
const seed = (store, a, version, text) => store.snapshots.set(a.id, { source_id: a.id, country_code: 'FR', snapshot: { source_id: a.id, checked_at: T0.toISOString(), version, parts: parts_of(text), items: [] }, checked_at: T0.toISOString(), attempted_at: T0.toISOString(), revision: 1 });

// ───── ① 관측 시각 ─────
test('① 확인 실행: EU 법령의 checked_at은 목록(SPARQL) 응답을 받은 시각 — 앞 법령의 본문이 늦게 와도 뒤 법령에 뒤늦은 시각이 붙지 않는다', async () => {
  let clock = 0;
  const now = () => new Date(T1.getTime() + clock);
  const prev = {
    [other.id]: { source_id: other.id, checked_at: T0.toISOString(), version: X[1], parts: parts_of('x1'), items: [] },
    [eu.id]: { source_id: eu.id, checked_at: T0.toISOString(), version: V.A, parts: parts_of('a'), items: [] },
  };
  const run = await run_fr_law_watch(prev, {
    fetch_json: async () => { clock = 5 * MIN; return sparql([[other, X[2]], [eu, V.B]]); },
    // 앞 법령(other)의 새 판 본문이 15분 늦게 온다
    fetch_text: async url => { if (url === cellar_url(X[2])) clock = 20 * MIN; return body(url === cellar_url(X[2]) ? 'x2' : url === cellar_url(X[1]) ? 'x1' : url === cellar_url(V.B) ? 'b' : 'a'); },
    hash, now,
  }, [other, eu]);
  assert.equal(run.snapshots[eu.id].version, V.B);
  assert.equal(run.snapshots[eu.id].checked_at, iso(5 * MIN), 'B를 본 시각 = 목록을 받은 시각(예전: 앞 법령 본문을 기다린 뒤인 20분)');
  assert.equal(run.snapshots[other.id].checked_at, iso(5 * MIN), '본문이 늦게 온 법령도 목록을 받은 시각');
  assert.deepEqual(run.changes.map(c => [c.source_id, c.kind]), [[other.id, 'new_version'], [eu.id, 'new_version']]);
  // 통합본이 그대로인 법령도 같은 시각
  clock = 0;
  const same = await run_fr_law_watch(prev, { fetch_json: async () => { clock = 5 * MIN; return sparql([[other, X[2]], [eu, V.A]]); }, fetch_text: async url => { clock = 20 * MIN; return body(url === cellar_url(X[2]) ? 'x2' : 'x1'); }, hash, now }, [other, eu]);
  assert.equal(same.snapshots[eu.id].checked_at, iso(5 * MIN));
});

test('① 재현 → 수정: 목록에서 B를 먼저 받은 실행이 다른 법령 본문을 기다리는 사이 다른 실행이 C를 저장해도, 뒤늦게 저장하는 B가 C를 덮어쓰지 않는다', async () => {
  const store = fake_store();
  seed(store, other, X[1], 'x1'); seed(store, eu, V.A, 'a');
  let clock = 0;
  const now = () => new Date(T1.getTime() + clock);
  const text_of = url => body(url === cellar_url(X[2]) ? 'x2' : url === cellar_url(X[1]) ? 'x1' : url === cellar_url(V.A) ? 'a' : url === cellar_url(V.B) ? 'b' : url === cellar_url(V.C) ? 'c' : 'orig');
  const job = fr_deps => ({ load_states: store.load, save_run: store.save, hash, now, check_sg: async prev => ({ snapshots: prev, changes: [] }), check_fr: prev => run_fr_law_watch(prev, { ...fr_deps, hash, now }, [other, eu]) });
  // 느린 실행: 5분에 목록(other 새 판, eu = B)을 받고, other 본문이 늦게 온다
  let release; const gate = new Promise(r => { release = r; });
  const slow = run_law_watch_job(job({
    fetch_json: async () => { clock = 5 * MIN; return sparql([[other, X[2]], [eu, V.B]]); },
    fetch_text: async url => { if (url === cellar_url(X[2])) await gate; return text_of(url); },
  }), { force: true });
  for (let i = 0; i < 20; i += 1) await new Promise(r => setImmediate(r));
  // 빠른 실행: 8분에 목록(eu = C)을 받아 먼저 저장한다
  const fast = await run_law_watch_job(job({ fetch_json: async () => { clock = 8 * MIN; return sparql([[other, X[2]], [eu, V.C]]); }, fetch_text: async url => text_of(url) }), { force: true });
  assert.equal(fast.new_notices, 2, '먼저 저장한 실행: other 새 판, eu A→C');
  assert.equal(store.snapshots.get(eu.id).snapshot.version, V.C);
  // 20분에야 느린 실행의 본문이 온다 → 저장 충돌 → 재비교
  clock = 20 * MIN; release();
  const late = await slow;
  assert.equal(store.snapshots.get(eu.id).snapshot.version, V.C, '더 늦게 관측된 C가 비교 기준에 남는다(예전: B가 20분 시각으로 덮어씀)');
  assert.equal(store.snapshots.get(eu.id).checked_at, iso(8 * MIN));
  assert.deepEqual([late.ran, late.rebased, late.new_notices], [true, true, 1], '느린 실행만 본 변경 A→B는 알림으로 남는다(other 새 판은 같은 알림이라 한 번만)');
  const b_notice = store.notices.find(n => n.source_id === eu.id && n.message.includes('새 통합본 2026-01-01'));
  assert.ok(b_notice, 'A→B 알림'); assert.match(b_notice.review.excerpts[0].after, /obligatoires b/, 'B 알림의 발췌는 B 본문');
  // 다음 확인에서 C가 그대로면 알림 없음(예전: 기준이 B라 B→C 알림이 한 번 더)
  clock = 31 * DAY;
  const next = await run_law_watch_job(job({ fetch_json: async () => sparql([[other, X[2]], [eu, V.C]]), fetch_text: async url => text_of(url) }), { force: true });
  assert.deepEqual([next.ran, next.new_notices, next.changes], [true, 0, 0]);
  assert.equal(store.notices.length, 3);
});

test('① SG도 같다: checked_at은 출처 페이지를 받은 시각 — PDF 내려받기가 늦어져도 뒤늦은 시각이 붙지 않는다', async () => {
  const pdf = law_watch_sources.find(s => s.kind === 'pdf');
  let clock = 0;
  const now = () => new Date(T1.getTime() + clock);
  const run = await run_law_watch({}, {
    fetch_text: async () => { clock = 5 * MIN; return '<a href="/api/assets/a1">guide</a>'; },
    fetch_bytes: async () => { clock = 20 * MIN; return new Uint8Array(); },
    extract_pages: async () => ['CONTENTS 1. A', 'page two'],
    hash, now,
  }, [{ ...pdf, link_label: /guide/ }]);
  assert.deepEqual(run.changes.filter(c => c.kind === 'unreadable'), []);
  assert.equal(run.snapshots[pdf.id].checked_at, iso(5 * MIN), '페이지를 받은 시각(예전: PDF까지 받은 뒤인 20분)');
});

// ───── ② 요청한 판본을 받지 못함 ─────
const prev_b = () => ({ [eu.id]: { source_id: eu.id, checked_at: T0.toISOString(), version: V.B, parts: parts_of('b'), items: [] } });
// C 본문만 404, 원법(통합 전) 본문과 이전 판 B 본문은 정상 응답
const c_missing = calls => async url => { calls?.push(url); if (url === cellar_url(V.C)) not_found(); return body(url === cellar_url(V.B) ? 'b' : 'original act'); };

test('② 재현 → 수정: B → C에서 C 본문이 404이고 원법 본문은 정상이면, 변경 알림만 남기고 발췌·바뀐 곳은 붙이지 않는다', async () => {
  const calls = [];
  const run = await run_fr_law_watch(prev_b(), { fetch_json: async () => sparql([[eu, V.C]]), fetch_text: c_missing(calls), hash, now: () => T1 }, [eu]);
  assert.ok(calls.includes(cellar_url(eu.celex)), '원법 본문은 정상 응답(받음)');
  assert.equal(run.changes.length, 1);
  const c = run.changes[0];
  assert.equal(c.kind, 'new_version'); assert.match(c.summary, /새 통합본 2027-01-01\(이전 2026-01-01\)/);
  assert.equal(c.excerpts, undefined, '원법 본문을 C의 "변경 후" 발췌로 쓰지 않는다(예전: after에 original act)');
  assert.deepEqual(c.sections, [], '원법 본문과의 차이를 "바뀐 곳"으로 적지 않는다');
  assert.match(c.summary, /판본 본문을 받지 못해 바뀐 곳을 특정하지 못함/);
  assert.equal(run.snapshots[eu.id].version, V.C, '비교 기준은 C(다음 확인에서 같은 알림을 반복하지 않음)');
  assert.equal(run.snapshots[eu.id].body_missing, true);
  assert.ok(!calls.includes(cellar_url(V.B)), '발췌를 만들지 않으므로 이전 판 본문도 받지 않는다');
});

test('② 작업 전체: C 본문이 404면 알림에 발췌·AI 정리가 없고 AI도 부르지 않는다 · 다음 확인에서 C가 그대로면 알림 없음', async () => {
  const store = fake_store();
  seed(store, eu, V.B, 'b');
  const asked = [];
  const deps = { load_states: store.load, save_run: store.save, hash, now: () => T1, check_sg: async prev => ({ snapshots: prev, changes: [] }),
    check_fr: prev => run_fr_law_watch(prev, { fetch_json: async () => sparql([[eu, V.C]]), fetch_text: c_missing(), hash, now: () => T1 }, [eu]),
    ask_review: async input => { asked.push(input); return { raw: {}, model: 'm' }; } };
  const first = await run_law_watch_job(deps, { force: true });
  assert.deepEqual([first.new_notices, first.reviewed], [1, 0]);
  assert.equal(asked.length, 0, 'AI 정리를 요청하지 않음');
  assert.ok(!store.notices[0].review, '발췌·요약 없음');
  assert.match(store.notices[0].message, /새 통합본 2027-01-01/);
  const again = await run_law_watch_job(deps, { force: true });
  assert.deepEqual([again.new_notices, again.changes], [0, 0]);
});

test('② 정상 응답이면 전처럼 발췌를 붙인다(C 본문을 받음)', async () => {
  const run = await run_fr_law_watch(prev_b(), { fetch_json: async () => sparql([[eu, V.C]]), fetch_text: async url => body(url === cellar_url(V.C) ? 'c' : url === cellar_url(V.B) ? 'b' : 'original act'), hash, now: () => T1 }, [eu]);
  const c = run.changes[0];
  assert.deepEqual(c.sections, ['제9조']);
  assert.match(c.excerpts[0].before, /obligatoires b/); assert.match(c.excerpts[0].after, /obligatoires c/);
  assert.equal(run.snapshots[eu.id].body_missing, undefined);
});

test('② 첫 실행(기준 없음)에서 최신 판 본문이 404여도 원법 본문으로 발췌·바뀐 곳을 만들지 않는다', async () => {
  const run = await run_fr_law_watch({}, { fetch_json: async () => sparql([[eu, V.C]]), fetch_text: c_missing(), hash, now: () => T1 }, [{ ...eu, baseline: V.B }]);
  assert.deepEqual(run.changes.map(c => [c.kind, c.excerpts, c.sections]), [['baseline_mismatch', undefined, []]]);
  assert.equal(run.snapshots[eu.id].body_missing, true);
});

test('② 본문을 받지 못했던 기록과의 다음 비교도 바뀐 곳을 적지 않는다 · 두 판 모두 받은 비교는 전과 같다', () => {
  const missing = { source_id: eu.id, checked_at: T0.toISOString(), version: V.B, parts: parts_of('original act'), items: [], body_missing: true };
  const next = { source_id: eu.id, checked_at: T1.toISOString(), version: V.C, parts: parts_of('c'), items: [] };
  const [c] = compare_fr_snapshot(eu, missing, next);
  assert.deepEqual(c.sections, []); assert.match(c.summary, /바뀐 곳을 특정하지 못함/);
  assert.ok(c.fingerprint.includes(V.C) && c.fingerprint.includes(V.B), '알림 키에는 두 판이 들어간다');
  const [ok] = compare_fr_snapshot(eu, { ...missing, body_missing: undefined, parts: parts_of('b') }, next);
  assert.deepEqual(ok.sections, ['제9조']); assert.match(ok.summary, /바뀐 곳: 제9조/);
});

test('② eu_act_excerpts(저장 충돌 뒤 재비교용): 요청한 새 판 본문이 404면 원법 본문이 정상이어도 null', async () => {
  const calls = [];
  assert.equal(await eu_act_excerpts(eu.id, V.B, V.C, { fetch_text: c_missing(calls), hash }), null);
  assert.ok(!calls.includes(cellar_url(eu.celex)), '원법 본문으로 대신하지 않는다');
  // 이전 판 본문을 받지 못하면 전처럼 실패(작업이 발췌 없이 알림)
  await assert.rejects(eu_act_excerpts(eu.id, V.B, V.C, { fetch_text: async url => { if (url === cellar_url(V.B)) not_found(); return body('c'); }, hash }));
  // 통합본이 없는 법령의 "새 판"은 원법 그 자체 — 그대로 받는다
  const got = await eu_act_excerpts(eu.id, V.B, eu.celex, { fetch_text: async url => body(url === cellar_url(V.B) ? 'b' : 'original act'), hash });
  assert.match(got.list[0].after, /original act/);
});
