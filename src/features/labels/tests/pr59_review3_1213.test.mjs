// 2026-12-13 PR #59 3차 검토 반영.
//  두 실행이 같은 기준 A를 읽은 뒤, 변경 없는 A를 본 실행이 먼저 저장하면 변경된 B를 본 실행은 저장 충돌로 끝나면서 B 알림까지 버려졌다.
//  다음 날 예약 실행은 건너뛰고(방금 확인함), 다음 정기 확인 전에 원문이 A로 돌아오면 B 알림은 끝내 남지 않았다.
//  → 저장 충돌이 나면 최신 기준을 다시 읽고, 뒤늦은 실행이 읽은 내용을 재비교해 알림을 남긴다(사이트는 다시 읽지 않는다).
// 실행 순서 조합(누가 먼저 읽었는지 × 각자 무엇을 봤는지)을 모두 본다. 모의 문서·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { watch_source_ids, law_watch_save_conflict, watch_due } from '../services/law_watch_notices.ts';
import { run_law_watch_job, rebase_run, law_watch_conflict_retries } from '../server/law_watch_job.ts';
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';
import { compare_fr_snapshot, fr_watch_sources } from '../services/law_watch_fr.ts';

const hash = t => createHash('sha256').update(t).digest('hex');
const DAY = 24 * 3600_000, MIN = 60_000;
const T0 = new Date('2026-11-01T00:00:00Z'), T1 = new Date(T0.getTime() + 31 * DAY);
const at = (base, ms) => new Date(base.getTime() + ms);
const sg_pdf = law_watch_sources.find(s => s.kind === 'pdf'), fr_code = fr_watch_sources.find(s => s.kind === 'legifrance');

// DB 함수 label_law_watch_save와 같은 규칙의 가짜 저장소(pr59_review2_1213과 같음). before_save = 저장 직전에 끼어드는 다른 실행(시험용).
function fake_store() {
  const snapshots = new Map(), notices = [];
  const store = {
    snapshots, notices, saves: 0, conflicts: 0, before_save: null,
    load: async () => [...snapshots.values()].map(r => ({ ...r })),
    save: async (states, rows) => {
      if (store.before_save) { const hook = store.before_save; store.before_save = null; await hook(); }
      if (states.some(s => (snapshots.get(s.source_id)?.revision ?? 0) !== (s.base_revision ?? -1))) { store.conflicts += 1; return law_watch_save_conflict; }
      let added = 0;
      for (const n of rows) if (!notices.some(x => x.source_id === n.source_id && x.kind === n.kind && x.change_key === n.change_key)) { notices.push(n); added += 1; }
      for (const { base_revision, ...s } of states) snapshots.set(s.source_id, { ...s, revision: base_revision + 1 });
      store.saves += 1;
      return added;
    },
  };
  return store;
}
// 내용 이름(A·B·C) → 그 내용의 모든 출처 결과. 바뀌는 곳은 SG 안내서 2쪽과 FR 소비법 R412-9 한 조항(본문 포함 → 이전·이후 발췌가 생김).
function deps_for(store, content, now, { wait, fr_fail, sg_null, ask } = {}) {
  const others = (ids, t) => Object.fromEntries(ids.map(id => [id, { source_id: id, checked_at: t, page_updated: null, pdf_url: null, amendment: null, page_hashes: [], sections: [], items: [], version: 'v', parts: {} }]));
  const asked = [];
  const deps = {
    asked,
    load_states: store.load, save_run: store.save,
    check_sg: async prev => {
      if (wait) await wait;
      const t = now.toISOString(), next = { source_id: sg_pdf.id, checked_at: t, page_updated: null, pdf_url: 'https://www.sfa.gov.sg/a.pdf', amendment: '2025-11', page_hashes: ['cover', `p2-${content}`], sections: [], items: [] };
      const snapshots = { ...others(watch_source_ids.SG, t), [sg_pdf.id]: next };
      if (sg_null) { delete snapshots[sg_pdf.id]; return { snapshots, changes: [{ source_id: sg_pdf.id, label: 'x', kind: 'unreadable', summary: '읽기 실패', sections: [], url: '' }] }; }
      return { snapshots, changes: compare_snapshot(sg_pdf, prev[sg_pdf.id] ?? null, next) };
    },
    check_fr: async prev => {
      if (fr_fail) throw new Error('연결 끊김');
      const t = now.toISOString(), next = { source_id: fr_code.id, checked_at: t, version: null, parts: { 'R412-9': `id-${content}|2026-12-01|VIGUEUR|h-${content}` }, items: [], texts: { 'R412-9': `Les denrées alimentaires préemballées portent la mention ${content} sur l'étiquetage.` } };
      return { snapshots: { ...others(watch_source_ids.FR, t), [fr_code.id]: next }, changes: compare_fr_snapshot(fr_code, prev[fr_code.id] ?? null, next) };
    },
    hash, now: () => now,
    ...(ask ? { ask_review: async input => { asked.push(input); return ask(input); } } : {}),
  };
  return deps;
}
// 기준 A를 저장한 뒤, 느린 실행(loser)이 기준을 읽고 멈춘 사이 빠른 실행(winner)이 먼저 저장한다. 그 뒤 느린 실행이 저장을 시도한다.
async function race({ winner, loser, winner_at, loser_at, loser_opts = {}, winner_opts = {} }) {
  const store = fake_store();
  await run_law_watch_job(deps_for(store, 'A', T0));
  let release; const wait = new Promise(r => { release = r; });
  const loser_deps = deps_for(store, loser, loser_at, { ...loser_opts, wait });
  const slow = run_law_watch_job(loser_deps, { force: true });
  await new Promise(r => setImmediate(r));
  const fast = await run_law_watch_job(deps_for(store, winner, winner_at, winner_opts), { force: true });
  const before = store.notices.length;
  release();
  return { store, fast, slow: await slow, added: store.notices.slice(before), loser_deps };
}
const p2 = store => store.snapshots.get(sg_pdf.id).snapshot.page_hashes[1];
const r412 = store => store.snapshots.get(fr_code.id).snapshot.parts['R412-9'].split('|')[0];
const EARLY = at(T1, 0), LATE = at(T1, 2 * MIN);

// ───── 검토자가 재현한 순서 ─────
test('재현 → 수정: 변경 없는 A를 본 실행이 먼저 저장해도, 뒤늦게 저장하는 실행이 본 B 알림은 남는다 · 원문이 A로 돌아와도 남아 있다', async () => {
  const { store, fast, slow, added } = await race({ winner: 'A', loser: 'B', winner_at: LATE, loser_at: EARLY });
  assert.deepEqual([fast.ran, fast.new_notices], [true, 0], '먼저 저장한 실행: 변경 없음');
  assert.equal(slow.ran, true); assert.equal(slow.rebased, true); assert.equal(slow.new_notices, 2, 'SG·FR의 A→B 알림');
  assert.deepEqual(added.map(n => n.country_code).sort(), ['FR', 'SG']);
  assert.equal(p2(store), 'p2-A', '비교 기준은 더 늦게 읽은 A 그대로');
  // 다음 날 예약 실행은 건너뛴다(방금 확인함) — 그래도 알림은 이미 남아 있다
  assert.equal(watch_due(await store.load(), at(T1, DAY)), false);
  // 다음 정기 확인 때 원문이 A로 돌아와 있어도(변경 없음) B 알림은 그대로
  const next = await run_law_watch_job(deps_for(store, 'A', at(T1, 31 * DAY)));
  assert.deepEqual([next.ran, next.new_notices], [true, 0]);
  assert.equal(store.notices.length, 2, 'B 알림 2건이 남아 있음(예전에는 0건)');
});

test('같은 순서인데 뒤늦게 저장하는 실행이 더 늦게 읽었으면: B 알림을 남기고 비교 기준도 B로 · 원문이 A로 돌아오면 다음 확인이 그것도 알린다', async () => {
  const { store, slow } = await race({ winner: 'A', loser: 'B', winner_at: EARLY, loser_at: LATE });
  assert.deepEqual([slow.ran, slow.rebased, slow.new_notices], [true, true, 2]);
  assert.equal(p2(store), 'p2-B'); assert.equal(r412(store), 'id-B');
  assert.equal(store.snapshots.get(sg_pdf.id).revision, 3, '기준 A(1) → 먼저 저장(2) → 재비교 저장(3)');
  const back = await run_law_watch_job(deps_for(store, 'A', at(T1, 31 * DAY)));
  assert.equal(back.new_notices, 2, 'B→A 알림');
  const same = await race({ winner: 'A', loser: 'B', winner_at: EARLY, loser_at: LATE });
  const stay = await run_law_watch_job(deps_for(same.store, 'B', at(T1, 31 * DAY)));
  assert.equal(stay.new_notices, 0, '원문이 B 그대로면 다시 알리지 않음');
});

// ───── 실행 순서 조합: 변경을 빠뜨리지도, 같은 변경을 두 번 알리지도 않는다 ─────
test('조합표: (먼저 저장한 실행이 본 내용 × 뒤늦은 실행이 본 내용 × 누가 먼저 읽었나) → 남는 알림 수와 비교 기준', async () => {
  // [먼저 저장, 뒤늦게 저장, 뒤늦은 쪽이 더 늦게 읽음?, 뒤늦은 실행 결과, 전체 알림 수(SG+FR), 남는 기준]
  const table = [
    ['A', 'A', false, 'superseded', 0, 'A'],
    ['A', 'A', true, 'superseded', 0, 'A'],
    ['A', 'B', false, 'rebased', 2, 'A'],   // 검토자 재현
    ['A', 'B', true, 'rebased', 2, 'B'],
    ['B', 'A', false, 'superseded', 2, 'B'],   // 뒤늦은 실행은 변경을 보지 못함(먼저 읽음) → 더할 것 없음
    ['B', 'A', true, 'rebased', 4, 'A'],       // 뒤늦은 실행이 더 늦게 읽었는데 A → 그 사이 되돌아감(B→A)도 알림
    ['B', 'B', false, 'rebased', 2, 'B'],      // 같은 변경: 알림 키가 같아 한 번만(새 알림 0)
    ['B', 'B', true, 'superseded', 2, 'B'],
    ['C', 'B', false, 'rebased', 4, 'C'],      // A→B(먼저 있었던 변경)와 A→C 모두
    ['C', 'B', true, 'rebased', 4, 'B'],       // A→C와 C→B 모두
  ];
  for (const [winner, loser, loser_later, outcome, total, baseline] of table) {
    const name = `${winner}/${loser}/${loser_later ? '뒤늦은 쪽이 늦게 읽음' : '뒤늦은 쪽이 먼저 읽음'}`;
    const { store, slow } = await race({ winner, loser, winner_at: loser_later ? EARLY : LATE, loser_at: loser_later ? LATE : EARLY });
    assert.equal(slow.ran ? (slow.rebased ? 'rebased' : 'saved') : slow.reason, outcome, name);
    assert.equal(store.notices.length, total, `${name}: 알림 수`);
    assert.equal(p2(store), `p2-${baseline}`, `${name}: SG 기준`); assert.equal(r412(store), `id-${baseline}`, `${name}: FR 기준`);
    assert.equal(new Set(store.notices.map(n => `${n.source_id}|${n.kind}|${n.change_key}`)).size, store.notices.length, `${name}: 같은 알림이 두 번 없음`);
    // 뒤늦은 실행이 본 내용이 기준 A와 다르면, 그 내용으로 바뀐 알림이 반드시 하나는 있다
    if (loser !== 'A') assert.ok(store.notices.some(n => n.source_id === fr_code.id && n.review?.excerpts.some(e => e.after.includes(`mention ${loser} `))), `${name}: ${loser}로 바뀐 알림 있음`);
  }
});

test('뒤늦은 실행에서 읽기에 실패한 출처는 다시 쓰지 않고 실패 알림도 남기지 않는다 · 읽은 출처의 변경만 남긴다', async () => {
  const { store, slow, added } = await race({ winner: 'A', loser: 'B', winner_at: EARLY, loser_at: LATE, loser_opts: { fr_fail: true } });
  assert.deepEqual([slow.ran, slow.rebased, slow.new_notices, slow.failed], [true, true, 1, 1]);
  assert.deepEqual(added.map(n => [n.country_code, n.kind]), [['SG', 'pdf_changed']]);
  assert.equal(r412(store), 'id-A', 'FR 기준은 먼저 저장한 실행의 것 그대로'); assert.equal(p2(store), 'p2-B');
  assert.equal(store.snapshots.get(fr_code.id).revision, 2, 'FR 행은 재비교 저장이 건드리지 않음');
});

test('먼저 저장한 실행이 읽지 못한 출처(기준 없음)는 뒤늦은 실행이 읽은 내용으로 채운다', async () => {
  const store = fake_store();
  let release; const wait = new Promise(r => { release = r; });
  const slow = run_law_watch_job(deps_for(store, 'B', EARLY, { wait }));
  await new Promise(r => setImmediate(r));
  await run_law_watch_job(deps_for(store, 'A', LATE, { sg_null: true }));
  assert.equal(store.snapshots.get(sg_pdf.id).snapshot, null);
  release();
  const r = await slow;
  assert.deepEqual([r.ran, r.rebased], [true, true]);
  assert.equal(p2(store), 'p2-B', '비어 있던 기준을 채움'); assert.equal(r412(store), 'id-A', '기준이 있던 출처는 더 늦게 읽은 쪽 그대로');
});

test('재비교해 저장하는 사이 또 다른 실행이 끼어들면 한 번 더 재비교한다 · 계속 충돌하면 조용히 버리지 않고 오류', async () => {
  const store = fake_store();
  await run_law_watch_job(deps_for(store, 'A', T0));
  let release; const wait = new Promise(r => { release = r; });
  const slow = run_law_watch_job(deps_for(store, 'B', at(T1, 5 * MIN), { wait }), { force: true });
  await new Promise(r => setImmediate(r));
  await run_law_watch_job(deps_for(store, 'A', at(T1, MIN)), { force: true });
  // 느린 실행의 첫 저장(충돌)은 그대로 두고, 재비교 저장 직전에 세 번째 실행이 끼어들어 먼저 저장한다
  const third = () => run_law_watch_job(deps_for(store, 'A', at(T1, 2 * MIN)), { force: true });
  store.before_save = async () => { store.before_save = async () => { await third(); }; };
  release();
  const r = await slow;
  assert.deepEqual([r.ran, r.rebased, r.new_notices], [true, true, 2]);
  assert.equal(p2(store), 'p2-B'); assert.ok(store.conflicts >= 2, '충돌 두 번(처음 + 끼어든 뒤)');
  // 항상 충돌하는 저장소: 정해진 횟수만큼 다시 해 보고 오류로 끝난다(알림을 버리고 정상 종료하지 않음)
  const stuck = fake_store();
  await run_law_watch_job(deps_for(stuck, 'A', T0));
  let saves = 0;
  const deps = { ...deps_for(stuck, 'B', T1), save_run: async () => { saves += 1; return law_watch_save_conflict; } };
  await assert.rejects(run_law_watch_job(deps), /label_law_watch_conflict/);
  assert.equal(saves, 1 + law_watch_conflict_retries);
});

test('재비교 때 AI 정리를 다시 부르지 않는다(같은 발췌) · 다른 발췌가 생기면 그때만 부른다', async () => {
  const ask = () => ({ raw: { nope: 1 }, model: 'm' });   // 형식이 다른 답 → 정리는 붙지 않고 호출 수만 센다
  const older = await race({ winner: 'A', loser: 'B', winner_at: LATE, loser_at: EARLY, loser_opts: { ask } });
  assert.equal(older.loser_deps.asked.length, 1, 'FR 발췌 1건에 한 번'); assert.equal(older.slow.reviewed, 1);
  assert.equal(older.added.find(n => n.country_code === 'FR').review.ai_error, 'AI 답 형식이 달라 정리를 쓰지 않음', '처음 받은 결과를 그대로 저장');
  const newer = await race({ winner: 'C', loser: 'B', winner_at: EARLY, loser_at: LATE, loser_opts: { ask } });
  assert.equal(newer.loser_deps.asked.length, 2, 'A→B(처음)와 C→B(재비교)는 발췌가 달라 각각'); assert.equal(newer.slow.reviewed, 2);
  assert.ok(newer.added.find(n => n.country_code === 'FR').review.excerpts[0].before.includes('mention C '));
});

test('rebase_run: 읽은 출처가 없거나 내용이 같으면 빈 결과 · 목록에 없는 출처는 건너뜀', () => {
  assert.deepEqual(rebase_run([], [], []), { rows: [], changes: [], refetch: [] });
  const row = (id, country, snapshot, t) => ({ source_id: id, country_code: country, snapshot, checked_at: t, attempted_at: t, revision: 1 });
  const snap = (x, t) => ({ source_id: sg_pdf.id, checked_at: t, page_updated: null, pdf_url: 'https://x/a.pdf', amendment: null, page_hashes: [x], sections: [], items: [] });
  assert.deepEqual(rebase_run([row(sg_pdf.id, 'SG', snap('a', 't2'), '2026-12-02T00:00:00Z')], [row(sg_pdf.id, 'SG', snap('a', 't1'), '2026-12-01T00:00:00Z')], []), { rows: [], changes: [], refetch: [] });
  assert.deepEqual(rebase_run([row('old_source', 'SG', snap('b', 't2'), '2026-12-02T00:00:00Z')], [row('old_source', 'SG', snap('a', 't1'), '2026-12-01T00:00:00Z')], []), { rows: [], changes: [], refetch: [] });
  const out = rebase_run([row(sg_pdf.id, 'SG', snap('b', 't2'), '2026-12-02T00:00:00Z')], [row(sg_pdf.id, 'SG', snap('a', 't1'), '2026-12-01T00:00:00Z')], []);
  assert.equal(out.rows.length, 1); assert.equal(out.changes[0].change.kind, 'pdf_changed'); assert.ok(!('revision' in out.rows[0]));
});

test('소스 확인: 충돌 뒤 최신 기준을 다시 읽고 재비교해 최신 버전 위에 저장 · 실행 주소는 결과를 그대로 응답', () => {
  const job = readFileSync(new URL('../server/law_watch_job.ts', import.meta.url), 'utf8');
  const loop = job.slice(job.indexOf('for (let attempt = 0; attempt < law_watch_conflict_retries'));
  assert.match(loop, /const latest = await deps\.load_states\(\);/);
  assert.match(loop, /rebase_run\(fresh, latest, /);
  assert.match(loop, /deps\.save_run\(with_base_revision\(again\.rows, latest\), again_notices\)/);
  assert.match(loop, /throw new Error\('label_law_watch_conflict'\)/);
  assert.doesNotMatch(loop, /deps\.check_sg|deps\.check_fr/, '사이트를 다시 읽지 않음');
});
