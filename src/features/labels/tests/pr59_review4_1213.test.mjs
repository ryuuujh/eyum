// 2026-12-13 PR #59 4차 검토 반영.
//  ① 동시에 돈 두 실행 중 실제로 더 늦게 받은 자료가 비교 기준에 남는다. 예전 checked_at은 실행을 시작한 시각이라,
//     먼저 시작한 실행이 C를 나중에 받아도 "먼저 읽음"으로 보여 B가 기준에 남았고, 다음 확인에서 C 알림이 한 번 더 나갔다.
//  ② 저장 충돌 뒤 재비교에서 EU 법령의 원문 발췌와 검증된 AI 요약을 보존한다. 판본 쌍이 처음 비교와 같으면 그대로 다시 쓰고,
//     달라졌으면 그 쌍의 발췌를 새로 받아 쓴다.
// 모의 문서·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음). 실제 PostgreSQL 확인은 db_draft/law_watch_save_pg_check.mjs(수동 실행)로 따로 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { watch_source_ids, law_watch_save_conflict } from '../services/law_watch_notices.ts';
import { run_law_watch_job, rebase_run } from '../server/law_watch_job.ts';
import { run_law_watch } from '../server/law_watch_core.ts';
import { run_fr_law_watch, eu_act_excerpts } from '../server/law_watch_fr_core.ts';
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';
import { compare_fr_snapshot, fr_watch_sources, cellar_url } from '../services/law_watch_fr.ts';

const hash = t => createHash('sha256').update(t).digest('hex');
const MIN = 60_000, DAY = 24 * 60 * MIN;
const T0 = new Date('2026-11-01T00:00:00Z'), T1 = new Date(T0.getTime() + 31 * DAY);
const at = (base, ms) => new Date(base.getTime() + ms);
const sg_pdf = law_watch_sources.find(s => s.kind === 'pdf'), sg_page = law_watch_sources.find(s => s.kind === 'page');
const eu = fr_watch_sources.find(s => s.kind === 'eu_act'), ec = fr_watch_sources.find(s => s.kind === 'ec_guidance');
const V = { A: '02011R1169-20250101', B: '02011R1169-20260101', C: '02011R1169-20270101' };

function fake_store() {
  const snapshots = new Map(), notices = [];
  const store = {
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
  return store;
}
// 발췌 한 건(EU 제9조): 실제 확인 실행(law_watch_fr_core)이 이전 판 본문을 받아 붙이는 것과 같은 모양
const excerpt = (from, to) => ({ part: 'art_9', name: '제9조', before: `mention obligatoire ${from}`, after: `mention obligatoire ${to}`, cut_start: false, cut_end: false });
// 내용(A·B·C)을 본 실행. started = 실행을 시작한 시각(작업의 now), received = 자료를 다 받은 시각(snapshot.checked_at).
//  바뀌는 곳: SG 안내서 2쪽과 EU 1169/2011 통합본(제9조). EU 변경에는 실제 실행처럼 이전 판 → 새 판 발췌를 붙인다.
function deps_for(store, content, { started, received = started, wait, ask, act_excerpts } = {}) {
  const t = received.toISOString();
  const others = ids => Object.fromEntries(ids.map(id => [id, { source_id: id, checked_at: t, page_updated: null, pdf_url: null, amendment: null, page_hashes: [], sections: [], items: [], version: 'v', parts: {} }]));
  const asked = [], refetched = [];
  return {
    asked, refetched,
    load_states: store.load, save_run: store.save,
    check_sg: async prev => {
      if (wait) await wait;
      const next = { source_id: sg_pdf.id, checked_at: t, page_updated: null, pdf_url: 'https://www.sfa.gov.sg/a.pdf', amendment: '2025-11', page_hashes: ['cover', `p2-${content}`], sections: [], items: [] };
      return { snapshots: { ...others(watch_source_ids.SG), [sg_pdf.id]: next }, changes: compare_snapshot(sg_pdf, prev[sg_pdf.id] ?? null, next) };
    },
    check_fr: async prev => {
      const before = prev[eu.id];
      const next = { source_id: eu.id, checked_at: t, version: V[content], parts: { art_9: `h9-${content}`, art_10: 'h10' }, items: [] };
      // 첫 실행의 baseline_mismatch는 이 시험에서 보지 않는다(기준만 남김)
      const found = before ? compare_fr_snapshot(eu, before, next) : [];
      const from = Object.keys(V).find(k => V[k] === before?.version);
      for (const c of found) c.excerpts = [excerpt(from, content)];
      return { snapshots: { ...others(watch_source_ids.FR), [eu.id]: next }, changes: found };
    },
    hash, now: () => started,
    ...(ask ? { ask_review: async input => { asked.push(input); return ask(input); } } : {}),
    ...(act_excerpts ? { act_excerpts: async (...args) => { refetched.push(args); return act_excerpts(...args); } } : {}),
  };
}
// 기준 A를 저장한 뒤, 느린 실행(loser)이 기준을 읽고 멈춘 사이 빠른 실행(winner)이 먼저 저장하고, 그 뒤 느린 실행이 저장을 시도한다.
async function race({ winner, loser }) {
  const store = fake_store();
  await run_law_watch_job(deps_for(store, 'A', { started: T0 }));
  let release; const wait = new Promise(r => { release = r; });
  const loser_deps = deps_for(store, loser.content, { ...loser, wait });
  const slow = run_law_watch_job(loser_deps, { force: true });
  await new Promise(r => setImmediate(r));
  const fast = await run_law_watch_job(deps_for(store, winner.content, winner), { force: true });
  const before = store.notices.length;
  release();
  return { store, fast, slow: await slow, added: store.notices.slice(before), loser_deps };
}
const p2 = store => store.snapshots.get(sg_pdf.id).snapshot.page_hashes[1];
const eu_version = store => store.snapshots.get(eu.id).snapshot.version;
const bad_ai = () => ({ raw: { nope: 1 }, model: 'm' });   // 형식이 다른 답 → 정리는 붙지 않고 호출 수만 센다

// ───── ① 받은 시각 ─────
test('① 확인 실행: checked_at은 실행을 시작한 시각이 아니라 그 출처의 자료를 다 받은 시각이다(SG·FR)', async () => {
  // 시계: 부를 때마다 1분씩 간다. 자료 요청마다 시계를 10분씩 민다(받는 데 걸린 시간).
  let clock = T1.getTime();
  const now = () => new Date(clock += MIN);
  const slow_fetch = async body => { clock += 10 * MIN; return body; };
  const started = clock;
  const sg = await run_law_watch({}, { fetch_text: () => slow_fetch('<a>Food Regulations regarding labelling of prepacked food x</a>'), fetch_bytes: async () => new Uint8Array(), extract_pages: async () => [], hash, now }, [sg_page, { ...sg_page, id: 'second', page_url: `${sg_page.page_url}?2` }]);
  const first = Date.parse(sg.snapshots[sg_page.id].checked_at), second = Date.parse(sg.snapshots.second.checked_at);
  assert.ok(first >= started + 10 * MIN, 'SG: 받은 뒤의 시각(예전에는 시작 시각 + 1분)');
  assert.ok(second >= first + 10 * MIN, 'SG: 나중에 받은 출처가 더 늦은 시각');
  clock = T1.getTime();
  const fr = await run_fr_law_watch({}, { fetch_text: () => slow_fetch('<main><a href="https://eur-lex.europa.eu/legal-content/x">Notice</a></main>'), fetch_json: async () => ({}), hash, now }, [ec]);
  assert.ok(Date.parse(fr.snapshots[ec.id].checked_at) >= T1.getTime() + 10 * MIN, 'FR: 받은 뒤의 시각');
  // EU 법령: 통합본이 그대로여도(본문을 받지 않음) 최신 통합본 목록을 받은 뒤의 시각
  clock = T1.getTime();
  const sparql = { results: { bindings: [{ base: { value: eu.celex }, celex: { value: V.A } }] } };
  const prev = { [eu.id]: { source_id: eu.id, checked_at: T0.toISOString(), version: V.A, parts: { art_9: 'x' }, items: [] } };
  const same = await run_fr_law_watch(prev, { fetch_text: async () => { throw new Error('본문은 받지 않아야 함'); }, fetch_json: () => slow_fetch(sparql), hash, now }, [eu]);
  assert.deepEqual(same.changes, []);
  assert.ok(Date.parse(same.snapshots[eu.id].checked_at) >= T1.getTime() + 10 * MIN, 'EU: 목록을 받은 뒤의 시각');
});

test('① 재현 → 수정: 먼저 시작한 실행이 C를 나중에 받으면(늦게 시작한 실행은 B를 먼저 받아 먼저 저장) 비교 기준은 C · 다음 확인에서 C가 그대로면 알림 없음', async () => {
  const early_start = at(T1, 0), late_start = at(T1, 1 * MIN), b_received = at(T1, 5 * MIN), c_received = at(T1, 10 * MIN);
  // 재현(예전 방식: checked_at = 시작 시각) — 먼저 시작한 실행의 C가 "먼저 읽음"으로 보여 기준에 B가 남고, 다음 확인에서 C 알림이 또 나간다
  const old = await race({ winner: { content: 'B', started: late_start, received: late_start }, loser: { content: 'C', started: early_start, received: early_start } });
  assert.equal(p2(old.store), 'p2-B', '재현: 실제로는 더 늦게 받은 C가 기준에 남지 않음');
  const old_next = await run_law_watch_job(deps_for(old.store, 'C', { started: at(T1, 31 * DAY) }));
  assert.equal(old_next.new_notices, 2, '재현: 다음 확인에서 C 알림이 한 번 더(SG·EU)');
  // 수정(checked_at = 받은 시각)
  const { store, fast, slow } = await race({ winner: { content: 'B', started: late_start, received: b_received }, loser: { content: 'C', started: early_start, received: c_received } });
  assert.equal(fast.new_notices, 2, '먼저 저장한 실행: A→B'); assert.deepEqual([slow.ran, slow.rebased, slow.new_notices], [true, true, 2], '뒤늦은 실행: B→C');
  assert.equal(p2(store), 'p2-C'); assert.equal(eu_version(store), V.C, '실제로 더 늦게 받은 C가 비교 기준');
  assert.equal(store.snapshots.get(sg_pdf.id).checked_at, c_received.toISOString());
  const next = await run_law_watch_job(deps_for(store, 'C', { started: at(T1, 31 * DAY) }));
  assert.deepEqual([next.ran, next.new_notices, next.changes], [true, 0, 0], '다음 확인: C 그대로 → 변경·알림 없음');
  assert.equal(store.notices.length, 4, '알림은 A→B 2건 + B→C 2건뿐');
  assert.equal(new Set(store.notices.map(n => `${n.source_id}|${n.kind}|${n.change_key}`)).size, 4);
});

test('① 반대 순서: 먼저 시작한 실행이 먼저 받았고(B) 늦게 저장하면 기준은 더 늦게 받은 C 그대로 · 다음 확인에서 C가 그대로면 알림 없음', async () => {
  const { store, slow } = await race({ winner: { content: 'C', started: at(T1, MIN), received: at(T1, 10 * MIN) }, loser: { content: 'B', started: at(T1, 0), received: at(T1, 5 * MIN) } });
  assert.deepEqual([slow.ran, slow.rebased, slow.new_notices], [true, true, 2], '먼저 있었던 변경 A→B는 알림으로');
  assert.equal(p2(store), 'p2-C'); assert.equal(eu_version(store), V.C);
  const next = await run_law_watch_job(deps_for(store, 'C', { started: at(T1, 31 * DAY) }));
  assert.equal(next.new_notices, 0); assert.equal(store.notices.length, 4);
});

// ───── ② EU 법령 발췌·요약 보존 ─────
test('② 재현 → 수정: 재비교한 판본 쌍이 처음 비교와 같으면(최신 기준이 여전히 A판) 처음 확보한 발췌와 AI 정리를 그대로 쓴다', async () => {
  // 먼저 저장한 실행은 변경 없는 A를 일찍 받았고, 뒤늦은 실행은 B를 더 늦게 받았다 → 최신 기준(A판) → B판을 다시 비교한다
  const { store, slow, added, loser_deps } = await race({
    winner: { content: 'A', started: at(T1, MIN), received: at(T1, 2 * MIN) },
    loser: { content: 'B', started: at(T1, 0), received: at(T1, 10 * MIN), ask: bad_ai, act_excerpts: async () => { throw new Error('같은 판본 쌍이면 다시 받지 않아야 함'); } } });
  assert.deepEqual([slow.ran, slow.rebased], [true, true]);
  const notice = added.find(n => n.source_id === eu.id);
  assert.equal(notice.kind, 'new_version');
  assert.deepEqual(notice.review.excerpts, [excerpt('A', 'B')], '발췌 보존(예전에는 review가 null)');
  assert.equal(notice.review.ai_error, 'AI 답 형식이 달라 정리를 쓰지 않음', '처음 받은 AI 결과를 그대로');
  assert.equal(loser_deps.asked.length, 1, 'AI는 처음 한 번만'); assert.equal(slow.reviewed, 1);
  assert.equal(loser_deps.refetched.length, 0, '본문을 다시 받지 않음');
  assert.equal(eu_version(store), V.B);
  // rebase_run만 봐도: 비교 함수는 EU 발췌를 만들지 못하므로 처음 변경에서 가져온다
  const latest = await fake_latest('A', at(T1, 2 * MIN)), mine = [state_row('B', at(T1, 10 * MIN))];
  const original = [{ country: 'FR', change: { ...compare_fr_snapshot(eu, snap('A', T0), snap('B', at(T1, 10 * MIN)))[0], excerpts: [excerpt('A', 'B')] } }];
  const out = rebase_run(mine, latest, original);
  assert.deepEqual(out.changes[0].change.excerpts, [excerpt('A', 'B')]); assert.deepEqual(out.refetch, []);
  assert.deepEqual(rebase_run(mine, latest, []).changes[0].change.excerpts, undefined, '재현: 처음 변경을 넘기지 않으면 발췌 없음');
});

test('② 판본 쌍이 달라졌으면(최신 기준이 B판) 처음 발췌(A→C)를 쓰지 않고 새 쌍(B→C)의 발췌를 받아 쓴다 · AI 정리도 새 발췌로', async () => {
  const { slow, added, loser_deps } = await race({
    winner: { content: 'B', started: at(T1, MIN), received: at(T1, 2 * MIN) },
    loser: { content: 'C', started: at(T1, 0), received: at(T1, 10 * MIN), ask: bad_ai, act_excerpts: async (id, from, to) => ({ changed: ['제9조'], list: [{ ...excerpt('B', 'C'), name: `제9조 ${from}→${to}` }] }) } });
  assert.deepEqual([slow.ran, slow.rebased], [true, true]);
  assert.deepEqual(loser_deps.refetched, [[eu.id, V.B, V.C]], '이전 판 = 최신 기준의 판(B), 새 판 = 이 실행이 받은 판(C)');
  const notice = added.find(n => n.source_id === eu.id);
  assert.equal(notice.review.excerpts[0].before, 'mention obligatoire B', '새 비교(B→C)에 맞는 발췌 — A→C 발췌가 아님');
  assert.equal(notice.review.excerpts[0].name, `제9조 ${V.B}→${V.C}`);
  assert.match(notice.message, /이전 2026-01-01/, '알림 문구도 B판 기준');
  assert.equal(loser_deps.asked.length, 2, '발췌가 달라 AI 정리를 새로 받음(처음 A→C 1번 + B→C 1번)');
  assert.deepEqual(loser_deps.asked[1].excerpts[0].before, 'mention obligatoire B');
});

test('② 새 쌍의 발췌를 받지 못하면(연결 없음·실패) 틀린 발췌를 붙이지 않고 발췌 없이 알린다', async () => {
  for (const act_excerpts of [undefined, async () => { throw new Error('연결 끊김'); }, async () => null]) {
    const { slow, added } = await race({
      winner: { content: 'B', started: at(T1, MIN), received: at(T1, 2 * MIN) },
      loser: { content: 'C', started: at(T1, 0), received: at(T1, 10 * MIN), act_excerpts } });
    assert.deepEqual([slow.ran, slow.rebased, slow.new_notices], [true, true, 2]);
    assert.equal(added.find(n => n.source_id === eu.id).review, null, 'A→C 발췌를 B→C 알림에 붙이지 않음');
  }
});

test('② 뒤늦은 실행이 먼저 받은 경우: 처음 찾은 변경을 그대로 알리므로 발췌·AI 정리도 그대로', async () => {
  const { added, loser_deps } = await race({
    winner: { content: 'A', started: at(T1, MIN), received: at(T1, 10 * MIN) },
    loser: { content: 'B', started: at(T1, 0), received: at(T1, 2 * MIN), ask: bad_ai, act_excerpts: async () => { throw new Error('받지 않아야 함'); } } });
  assert.deepEqual(added.find(n => n.source_id === eu.id).review.excerpts, [excerpt('A', 'B')]);
  assert.equal(loser_deps.asked.length, 1); assert.equal(loser_deps.refetched.length, 0);
});

test('② EU 첫 실행(기준 없음)의 통합본 불일치도 같은 쌍이면 발췌와 바뀐 곳 이름을 보존한다', () => {
  const mine = [state_row('B', at(T1, 10 * MIN))];
  const first = { ...compare_fr_snapshot(eu, null, snap('B', at(T1, 10 * MIN)))[0], excerpts: [excerpt('대조 판', 'B')], sections: ['제9조'] };
  assert.equal(first.kind, 'baseline_mismatch');
  const empty = [{ source_id: eu.id, country_code: 'FR', snapshot: null, checked_at: null, attempted_at: T1.toISOString(), revision: 1 }];
  const out = rebase_run(mine, empty, [{ country: 'FR', change: first }]);
  assert.deepEqual(out.changes[0].change.excerpts, first.excerpts); assert.deepEqual(out.changes[0].change.sections, ['제9조']); assert.deepEqual(out.refetch, []);
  // 처음 변경이 없으면 대조 판 → 새 판 쌍을 새로 받게 넘긴다
  assert.deepEqual(rebase_run(mine, empty, []).refetch.map(r => [r.source_id, r.old_celex, r.new_celex]), [[eu.id, eu.baseline ?? eu.celex, V.B]]);
});

test('② eu_act_excerpts: 두 판 본문을 받아 바뀐 조의 이전·이후 발췌를 만든다 · 같은 판·목록에 없는 출처는 null', async () => {
  const html = t => `<div id="art_9"><p>Article 9</p><p>Les mentions obligatoires ${t}.</p></div><div id="art_10"><p>Article 10</p><p>Sans changement.</p></div>`;
  const calls = [];
  const deps = { fetch_text: async url => { calls.push(url); return html(url === cellar_url(V.B) ? 'version B' : 'version C'); }, hash };
  const got = await eu_act_excerpts(eu.id, V.B, V.C, deps);
  assert.deepEqual(calls.sort(), [cellar_url(V.B), cellar_url(V.C)].sort());
  assert.deepEqual(got.changed, ['제9조']);
  assert.equal(got.list.length, 1); assert.match(got.list[0].before, /version B/); assert.match(got.list[0].after, /version C/);
  assert.equal(await eu_act_excerpts(eu.id, V.B, V.B, deps), null);
  assert.equal(await eu_act_excerpts('unknown', V.B, V.C, deps), null);
  assert.equal(await eu_act_excerpts(ec.id, V.B, V.C, deps), null, 'EU 법령만');
});

function snap(content, when) { return { source_id: eu.id, checked_at: when.toISOString(), version: V[content], parts: { art_9: `h9-${content}`, art_10: 'h10' }, items: [] }; }
function state_row(content, when) { return { source_id: eu.id, country_code: 'FR', snapshot: snap(content, when), checked_at: when.toISOString(), attempted_at: when.toISOString() }; }
async function fake_latest(content, when) { return [{ ...state_row(content, when), revision: 2 }]; }
