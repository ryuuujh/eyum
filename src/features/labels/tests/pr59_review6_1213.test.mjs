// 2026-12-13 PR #59 6차 검토 반영.
//  ① 목록(SPARQL)에서 판본 변경(B → C)을 확인했는데 새 판 본문과 원법 본문 요청이 모두 실패해도 판본 변경 알림은 남긴다(발췌·요약만 생략).
//     예전에는 "읽기 실패" 알림만 남고 기록은 B 그대로여서, 다음 확인 전에 목록이 B로 돌아오면 C 변경이 끝내 알림으로 남지 않았다.
//  파생: 받은 본문에서 조·부속서를 찾지 못한 경우, 첫 실행, 다른 법령에 미치는 영향, 본문 없는 기록 다음의 비교(발췌는 붙는데 요약이 어긋나지 않게), 저장 충돌 뒤 재비교.
// 모의 문서·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { law_watch_save_conflict } from '../services/law_watch_notices.ts';
import { run_law_watch_job, rebase_run } from '../server/law_watch_job.ts';
import { run_fr_law_watch } from '../server/law_watch_fr_core.ts';
import { compare_fr_snapshot, fr_watch_sources, cellar_url, with_changed_parts, body_missing_note } from '../services/law_watch_fr.ts';

const hash = t => createHash('sha256').update(t).digest('hex');
const DAY = 24 * 60 * 60_000;
const T0 = new Date('2026-11-01T00:00:00Z'), T1 = new Date(T0.getTime() + 31 * DAY), T2 = new Date(T1.getTime() + DAY);
const acts = fr_watch_sources.filter(s => s.kind === 'eu_act');
const eu = acts.find(s => s.celex === '32011R1169') ?? acts[0], other = acts.find(s => s.id !== eu.id);
const consolidated = (a, ymd) => `0${a.celex.slice(1)}-${ymd}`;
const V = { B: consolidated(eu, '20260101'), C: consolidated(eu, '20270101'), D: consolidated(eu, '20280101') };
const X = { 1: consolidated(other, '20250101'), 2: consolidated(other, '20260601') };
const body = t => `<div id="art_9"><p>Article 9</p><p>Les mentions obligatoires ${t}.</p></div><div id="art_10"><p>Article 10</p><p>Sans changement.</p></div>`;
const sparql = pairs => ({ results: { bindings: pairs.map(([a, celex]) => ({ base: { value: a.celex }, celex: { value: celex } })) } });
const parts_of = t => ({ art_9: hash(`Article 9 Les mentions obligatoires ${t}.`), art_10: hash('Article 10 Sans changement.') });
const fail = () => { throw new Error('요청 실패 503'); };
const snap = (version, text, more = {}) => ({ source_id: eu.id, checked_at: T0.toISOString(), version, parts: text === null ? {} : parts_of(text), items: [], ...more });
// 새 판 C 본문과 원법 본문은 실패, 이전 판 B 본문은 정상
const both_fail = calls => async url => { calls?.push(url); if (url === cellar_url(V.C) || url === cellar_url(eu.celex)) fail(); return body(url === cellar_url(V.B) ? 'b' : 'x'); };
const run = (prev, list, fetch_text, sources = [eu], now = T1) => run_fr_law_watch(prev, { fetch_json: async () => sparql(list), fetch_text, hash, now: () => now }, sources);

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
const seed = (store, version, text) => store.snapshots.set(eu.id, { source_id: eu.id, country_code: 'FR', snapshot: snap(version, text), checked_at: T0.toISOString(), attempted_at: T0.toISOString(), revision: 1 });
const job = (store, list, fetch_text, now, asked) => ({ load_states: store.load, save_run: store.save, hash, now: () => now, check_sg: async prev => ({ snapshots: prev, changes: [] }),
  check_fr: prev => run(prev, list, fetch_text, [eu], now), ask_review: async input => { asked?.push(input); return { raw: {}, model: 'm' }; } });

// ───── ① 두 본문 요청이 모두 실패 ─────
test('① 재현 → 수정: B → C에서 새 판·원법 본문이 모두 실패해도 판본 변경 알림을 남긴다(읽기 실패 알림만 남지 않음) · 발췌·바뀐 곳은 없음', async () => {
  const calls = [];
  const out = await run({ [eu.id]: snap(V.B, 'b') }, [[eu, V.C]], both_fail(calls));
  assert.ok(calls.includes(cellar_url(V.C)) && calls.includes(cellar_url(eu.celex)), '두 본문을 모두 요청했고 모두 실패');
  assert.deepEqual(out.changes.map(c => c.kind), ['new_version'], '판본 변경 알림 한 건(예전: unreadable 한 건)');
  const c = out.changes[0];
  assert.match(c.summary, /새 통합본 2027-01-01\(이전 2026-01-01\)/); assert.ok(c.summary.includes(body_missing_note));
  assert.equal(c.excerpts, undefined); assert.deepEqual(c.sections, []);
  assert.ok(c.fingerprint.includes(V.C) && c.fingerprint.includes(V.B));
  assert.deepEqual(out.snapshots[eu.id], { source_id: eu.id, checked_at: T1.toISOString(), version: V.C, parts: {}, items: [], body_missing: true }, '기록은 새 판 C(본문 없음 표시)');
  assert.ok(!calls.includes(cellar_url(V.B)), '발췌를 만들지 않으므로 이전 판 본문은 받지 않는다');
});

test('① 검토의 순서 그대로: C 변경 알림을 남긴 뒤 다음 확인 전에 목록이 B로 돌아와도 C 알림은 남아 있고, 되돌아간 것도 알린다', async () => {
  const store = fake_store(), asked = [];
  seed(store, V.B, 'b');
  const first = await run_law_watch_job(job(store, [[eu, V.C]], both_fail(), T1, asked), { force: true });
  assert.deepEqual([first.ran, first.new_notices, first.failed, first.reviewed], [true, 1, 0, 0], '판본 변경 1건 · 읽기 실패 0건 · AI 정리 없음');
  assert.equal(asked.length, 0);
  assert.equal(store.notices[0].kind, 'new_version'); assert.match(store.notices[0].message, /새 통합본 2027-01-01/); assert.equal(store.notices[0].review, null, '발췌·요약 없음');
  assert.equal(store.snapshots.get(eu.id).snapshot.version, V.C);
  // 다음 확인: 목록이 B로 돌아옴(본문은 이제 정상)
  const back = await run_law_watch_job(job(store, [[eu, V.B]], async url => body(url === cellar_url(V.B) ? 'b' : url === cellar_url(V.C) ? 'c' : 'orig'), T2, asked), { force: true });
  assert.equal(back.new_notices, 1, 'C → B도 새 알림');
  assert.deepEqual(store.notices.map(n => /새 통합본 (\d{4})/.exec(n.message)[1]), ['2027', '2026'], 'C 변경 알림이 누락되지 않았다');
  assert.equal(store.snapshots.get(eu.id).snapshot.version, V.B); assert.equal(store.snapshots.get(eu.id).snapshot.body_missing, undefined);
});

test('① 같은 알림을 반복하지 않는다: 다음 확인에서 C가 그대로면(본문이 이제 받아져도) 알림 없음', async () => {
  const store = fake_store();
  seed(store, V.B, 'b');
  await run_law_watch_job(job(store, [[eu, V.C]], both_fail(), T1), { force: true });
  const calls = [];
  const next = await run_law_watch_job(job(store, [[eu, V.C]], async url => { calls.push(url); return body('c'); }, T2), { force: true });
  assert.deepEqual([next.ran, next.new_notices, next.changes, next.failed], [true, 0, 0, 0]);
  assert.deepEqual(calls, [], '판이 그대로면 본문을 받지 않는다');
  assert.equal(store.notices.length, 1);
});

test('① 받은 본문에서 조·부속서를 찾지 못한 경우도 같다: 판본 변경은 알리고 발췌는 없다', async () => {
  const out = await run({ [eu.id]: snap(V.B, 'b') }, [[eu, V.C]], async () => '<html><body>maintenance</body></html>');
  assert.deepEqual(out.changes.map(c => [c.kind, c.excerpts, c.sections]), [['new_version', undefined, []]]);
  assert.equal(out.snapshots[eu.id].version, V.C); assert.equal(out.snapshots[eu.id].body_missing, true);
});

test('① 다른 법령에는 영향이 없다: 한 법령의 두 본문이 실패해도 다른 법령은 발췌까지 정상', async () => {
  const prev = { [eu.id]: snap(V.B, 'b'), [other.id]: { ...snap(X[1], 'x1'), source_id: other.id } };
  const out = await run(prev, [[eu, V.C], [other, X[2]]], async url => { if (url === cellar_url(V.C) || url === cellar_url(eu.celex)) fail(); return body(url === cellar_url(X[2]) ? 'x2' : 'x1'); }, [eu, other]);
  const mine = out.changes.find(c => c.source_id === eu.id), theirs = out.changes.find(c => c.source_id === other.id);
  assert.equal(out.changes.length, 2);
  assert.equal(mine.excerpts, undefined); assert.ok(mine.summary.includes(body_missing_note));
  assert.deepEqual(theirs.sections, ['제9조']); assert.match(theirs.excerpts[0].after, /obligatoires x2/); assert.ok(!theirs.summary.includes(body_missing_note));
  assert.equal(out.snapshots[other.id].body_missing, undefined);
});

test('① 목록 요청 자체가 실패하면 전처럼 읽기 실패만(판본을 모르므로 변경을 지어내지 않는다) · 기록은 그대로', async () => {
  const prev = { [eu.id]: snap(V.B, 'b') };
  const out = await run_fr_law_watch(prev, { fetch_json: async () => fail(), fetch_text: async () => body('c'), hash, now: () => T1 }, [eu]);
  assert.deepEqual(out.changes.map(c => c.kind), ['unreadable']);
  assert.deepEqual(out.snapshots[eu.id], prev[eu.id]);
});

// ───── 첫 실행 ─────
test('첫 실행(기준 없음): 최신 판이 대조 판과 다르면 본문이 모두 실패해도 불일치를 알린다 · 같으면 알릴 변경이 없어 전처럼 읽기 실패(다음 실행이 다시 받음)', async () => {
  const differ = await run({}, [[eu, V.C]], both_fail(), [{ ...eu, baseline: V.B }]);
  assert.deepEqual(differ.changes.map(c => [c.kind, c.excerpts, c.sections]), [['baseline_mismatch', undefined, []]]);
  assert.equal(differ.snapshots[eu.id].version, V.C); assert.equal(differ.snapshots[eu.id].body_missing, true);
  const same = await run({}, [[eu, V.C]], both_fail(), [{ ...eu, baseline: V.C }]);
  assert.deepEqual(same.changes.map(c => c.kind), ['unreadable']);
  assert.equal(same.snapshots[eu.id], undefined, '기록을 남기지 않아 다음 실행이 본문을 다시 받는다');
});

// ───── 본문 없는 기록 다음의 비교 ─────
test('본문 없는 기록(C) 다음에 D가 나오고 두 판 본문을 받으면: 발췌와 함께 바뀐 곳·요약도 맞게 적는다(발췌는 붙는데 요약이 "특정하지 못함"으로 어긋나지 않음)', async () => {
  const prev = { [eu.id]: snap(V.C, null, { body_missing: true }) };
  const out = await run(prev, [[eu, V.D]], async url => body(url === cellar_url(V.D) ? 'd' : url === cellar_url(V.C) ? 'c' : 'orig'), [eu], T2);
  const c = out.changes[0];
  assert.match(c.excerpts[0].before, /obligatoires c/); assert.match(c.excerpts[0].after, /obligatoires d/);
  assert.deepEqual(c.sections, ['제9조']);
  assert.match(c.summary, /바뀐 곳: 제9조/); assert.ok(!c.summary.includes(body_missing_note));
  assert.equal(out.snapshots[eu.id].body_missing, undefined);
});

test('본문 없는 기록(C) 다음에 D가 나왔는데 이전 판 C 본문을 여전히 받지 못하면: 발췌 없이 "특정하지 못함" 그대로', async () => {
  const prev = { [eu.id]: snap(V.C, null, { body_missing: true }) };
  const out = await run(prev, [[eu, V.D]], async url => { if (url === cellar_url(V.C)) fail(); return body('d'); }, [eu], T2);
  const c = out.changes[0];
  assert.equal(c.excerpts, undefined); assert.deepEqual(c.sections, []); assert.ok(c.summary.includes(body_missing_note));
  assert.deepEqual(out.snapshots[eu.id].parts, parts_of('d'), '새 판 본문은 받았으므로 기록에는 D 본문 지문');
});

test('with_changed_parts: 본문 없이 적은 판본 변경에만 바뀐 곳·요약을 채운다 · 이미 바뀐 곳이 있거나 다른 종류는 그대로', () => {
  const [missing] = compare_fr_snapshot(eu, snap(V.B, 'b'), snap(V.C, null, { body_missing: true }));
  const key = missing.fingerprint;
  with_changed_parts(missing, ['제9조', '부속서 II']);
  assert.deepEqual(missing.sections, ['제9조', '부속서 II']); assert.match(missing.summary, /바뀐 곳: 제9조, 부속서 II · 라벨 규칙 반영 여부 확인$/);
  assert.equal(missing.fingerprint, key, '알림 키의 판본 부분은 그대로');
  const [none] = compare_fr_snapshot(eu, snap(V.B, 'b'), snap(V.C, null, { body_missing: true }));
  assert.match(with_changed_parts(none, []).summary, /조항 본문은 그대로\(서식·주석만\)/);
  const [exact] = compare_fr_snapshot(eu, snap(V.B, 'b'), snap(V.C, 'c'));
  const before = { ...exact };
  assert.deepEqual(with_changed_parts(exact, ['부속서 X']), before, '본문으로 비교한 알림은 고치지 않는다');
  const other_kind = { kind: 'article_changed', sections: [], summary: `x ${body_missing_note}` };
  assert.deepEqual(with_changed_parts(other_kind, ['a']), { kind: 'article_changed', sections: [], summary: `x ${body_missing_note}` });
});

// ───── 저장 충돌 뒤 재비교 ─────
const row = (snapshot, when, revision) => ({ source_id: eu.id, country_code: 'FR', snapshot: { ...snapshot, checked_at: when.toISOString() }, checked_at: when.toISOString(), attempted_at: when.toISOString(), ...(revision ? { revision } : {}) });
test('저장 충돌 뒤 재비교: 본문 없이 본 C가 더 늦은 관측이면 최신 기준(B)과 다시 비교해 판본 변경 알림과 기준 C를 남긴다', () => {
  const mine = [row(snap(V.C, null, { body_missing: true }), T2)], latest = [row(snap(V.B, 'b'), T1, 2)];
  const [first] = compare_fr_snapshot(eu, snap(V.B, 'b'), mine[0].snapshot);
  const out = rebase_run(mine, latest, [{ country: 'FR', change: first }]);
  assert.deepEqual(out.changes.map(c => [c.change.kind, c.change.sections, c.change.excerpts]), [['new_version', [], undefined]]);
  assert.ok(out.changes[0].change.summary.includes(body_missing_note));
  assert.equal(out.rows[0].snapshot.version, V.C);
  assert.deepEqual(out.refetch.map(r => [r.old_celex, r.new_celex]), [[V.B, V.C]], '그 쌍의 발췌를 다시 받아 본다(받지 못하면 발췌 없이 알림)');
});

test('저장 충돌 뒤 재비교: 처음 비교에서 두 판 본문으로 채운 바뀐 곳·요약·발췌는 같은 쌍이면 그대로 쓴다', () => {
  const mine = [row(snap(V.D, 'd'), T2)], latest = [row(snap(V.C, null, { body_missing: true }), T0, 2)];
  const [first] = compare_fr_snapshot(eu, latest[0].snapshot, mine[0].snapshot);
  first.excerpts = [{ part: 'art_9', name: '제9조', before: 'c', after: 'd', cut_start: false, cut_end: false }];
  with_changed_parts(first, ['제9조']);
  const out = rebase_run(mine, latest, [{ country: 'FR', change: first }]);
  const again = out.changes[0].change;
  assert.deepEqual(again.excerpts, first.excerpts); assert.deepEqual(again.sections, ['제9조']);
  assert.equal(again.summary, first.summary); assert.ok(!again.summary.includes(body_missing_note));
  assert.deepEqual(out.refetch, []);
});

test('저장 충돌 뒤 재비교(작업 전체): 다시 받은 발췌가 있으면 바뀐 곳·요약도 맞춘다 · 받지 못하면 "특정하지 못함"으로 알린다', async () => {
  for (const ok of [true, false]) {
    const store = fake_store();
    seed(store, V.B, 'b');
    let release; const gate = new Promise(r => { release = r; });
    // 느린 실행: 목록에서 C를 봤고 두 본문은 실패. 저장 전에 다른 실행이 B 그대로(변경 없음)를 먼저 저장한다(더 이른 관측).
    const slow_deps = { ...job(store, [[eu, V.C]], both_fail(), T2), check_sg: async prev => { await gate; return { snapshots: prev, changes: [] }; },
      act_excerpts: async () => ok ? { changed: ['제9조'], list: [{ part: 'art_9', name: '제9조', before: 'b', after: 'c', cut_start: false, cut_end: false }] } : null };
    const slow = run_law_watch_job(slow_deps, { force: true });
    await new Promise(r => setImmediate(r));
    await run_law_watch_job(job(store, [[eu, V.B]], async () => body('b'), T1), { force: true });
    release();
    const late = await slow;
    assert.deepEqual([late.ran, late.rebased, late.new_notices], [true, true, 1]);
    const n = store.notices.at(-1);
    assert.equal(store.snapshots.get(eu.id).snapshot.version, V.C);
    if (ok) { assert.match(n.message, /바뀐 곳: 제9조/); assert.ok(!n.message.includes(body_missing_note)); assert.equal(n.review.excerpts.length, 1); }
    else { assert.ok(n.message.includes(body_missing_note)); assert.equal(n.review, null); }
  }
});
