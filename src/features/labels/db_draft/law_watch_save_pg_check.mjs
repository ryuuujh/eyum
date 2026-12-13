// 2026-12-13 PR #59 4차 검토: 라벨 근거 자료 자동 확인의 저장 함수(label_law_watch_save)를 실제 PostgreSQL에서 확인하는 수동 점검.
//  자동 시험(src/features/labels/tests)은 가짜 저장소로만 보므로, 잠금·버전 확인·-1 반환·권한을 실제 DB 엔진에서 따로 본다.
//  팀 DB·Supabase에는 접속하지 않는다. 이 PC에 임시 PostgreSQL을 띄워(임시 폴더, 127.0.0.1) 마이그레이션 파일을 그대로 적용하고, 끝나면 멈춘다.
//
// 실행(프로젝트에는 아무것도 설치하지 않는다 — 임시 폴더에 받아서 그 폴더에서 실행):
//   mkdir pg_check && cd pg_check && npm init -y && npm i embedded-postgres@17 pg
//   node <저장소>/src/features/labels/db_draft/law_watch_save_pg_check.mjs
//  (embedded-postgres는 공식 PostgreSQL 실행 파일을 내려받는 npm 묶음. Supabase와 같은 계열인 17로 맞춘다.)
//
// 보는 것:
//   1) 마이그레이션 SQL이 그대로 적용된다(표·함수·권한). Supabase의 역할(anon·authenticated·service_role)은 임시 DB에 먼저 만든다.
//   2) 저장 함수: 새 행 버전 1, 덮어쓰면 +1, 버전이 다르면 -1이고 아무것도 쓰지 않음(알림도), base_revision 없는 행도 -1, 같은 알림은 한 번만.
//   3) 실제 동시 실행(접속 두 개): 먼저 시작한 저장이 끝날 때까지 다른 저장이 기다리고(잠금), 끝난 뒤 버전을 다시 읽어 -1을 돌려준다. 행이 아직 없는 첫 실행끼리도 같다.
//   4) 앱의 실행 순서(law_watch_job.ts)를 이 DB에 연결: 저장 충돌 → 최신 기준 다시 읽기 → 재비교 → 다시 저장.
//   5) 권한: service_role만 함수 실행·표 조회, anon·authenticated는 거부.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { run_law_watch_job } from '../server/law_watch_job.ts';
import { watch_source_ids } from '../services/law_watch_notices.ts';
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';

// embedded-postgres·pg는 실행한 폴더(임시 폴더)에서 찾는다
const need = createRequire(pathToFileURL(join(process.cwd(), 'x.js')));
const EmbeddedPostgres = need('embedded-postgres').default ?? need('embedded-postgres');
const { Client } = need('pg');

const sql = readFileSync(new URL('../../../../supabase/migrations/20261213000600_label_law_watch.sql', import.meta.url), 'utf8');
const port = 54000 + Math.floor(Math.random() * 900);
const pg = new EmbeddedPostgres({ databaseDir: mkdtempSync(join(tmpdir(), 'label_law_watch_pg_')), user: 'postgres', password: 'local_only', port, persistent: false });
const connect = async () => { const c = new Client({ host: '127.0.0.1', port, user: 'postgres', password: 'local_only', database: 'postgres' }); await c.connect(); return c; };
const results = [];
const step = async (name, run) => { await run(); results.push(name); console.log(`통과: ${name}`); };
const save = (c, states, notices) => c.query('select public.label_law_watch_save($1::jsonb, $2::jsonb) as n', [JSON.stringify(states), JSON.stringify(notices)]).then(r => r.rows[0].n);
const row = (id, text, base_revision) => ({ source_id: id, country_code: 'SG', snapshot: { text }, checked_at: '2026-12-01T00:00:00.000Z', attempted_at: '2026-12-01T00:00:00.000Z', ...(base_revision === undefined ? {} : { base_revision }) });
const notice = key => ({ country_code: 'SG', source_id: 'a', kind: 'pdf_changed', change_key: key, title: 't', message: 'm', url: null, review: null });
const state = (c, id) => c.query('select snapshot, revision::int as revision from public.label_law_watch_snapshots where source_id = $1', [id]).then(r => r.rows[0] ?? null);
const notice_count = c => c.query('select count(*)::int as n from public.label_law_notices').then(r => r.rows[0].n);
const settled = (p, ms) => Promise.race([p.then(() => true), new Promise(r => setTimeout(() => r(false), ms))]);

await pg.initialise();
await pg.start();
const clients = [];
try {
  const admin = await connect(); clients.push(admin);
  const version = (await admin.query('show server_version')).rows[0].server_version;
  console.log(`PostgreSQL ${version} (임시, 127.0.0.1:${port})`);
  // Supabase와 같게: service_role은 행 수준 보안을 건너뛴다(BYPASSRLS). 두 표는 정책 없이 RLS만 켜 두므로 이 속성이 없는 역할은 권한을 받아도 쓰지 못한다.
  for (const role of ['anon', 'authenticated']) await admin.query(`create role ${role} nologin`);
  await admin.query('create role service_role nologin bypassrls');

  await step('1) 마이그레이션 SQL 그대로 적용 · 두 번 적용해도 오류 없음', async () => {
    await admin.query(sql);
    await admin.query(sql);
  });

  // 앱 서버와 같은 권한(service_role)의 접속 두 개
  const a = await connect(), b = await connect(); clients.push(a, b);
  await a.query('set role service_role'); await b.query('set role service_role');

  await step('2) 새 행 버전 1 → 덮어쓰면 2 · 알림 수를 돌려줌 · 같은 알림은 한 번만', async () => {
    assert.equal(await save(a, [row('a', 'A', 0)], []), 0);
    assert.deepEqual(await state(a, 'a'), { snapshot: { text: 'A' }, revision: 1 });
    assert.equal(await save(a, [row('a', 'B', 1)], [notice('k1')]), 1);
    assert.deepEqual(await state(a, 'a'), { snapshot: { text: 'B' }, revision: 2 });
    assert.equal(await save(a, [], [notice('k1'), notice('k2')]), 1, '비교 기준 없이 알림만(p_states = []) · k1은 이미 있어 k2만');
    assert.equal(await notice_count(a), 2);
  });

  await step('2) 버전이 다르면 -1 · 비교 기준도 알림도 쓰지 않음 · base_revision 없는 행도 -1', async () => {
    assert.equal(await save(a, [row('a', 'OLD', 1)], [notice('stale')]), -1);
    assert.equal(await save(a, [row('a', 'OLD')], [notice('stale')]), -1, 'base_revision 없음');
    assert.equal(await save(a, [row('a', 'X', 2), row('new_one', 'N', 3)], [notice('stale')]), -1, '한 행이라도 다르면 전부 안 씀');
    assert.deepEqual(await state(a, 'a'), { snapshot: { text: 'B' }, revision: 2 });
    assert.equal(await state(a, 'new_one'), null);
    assert.equal(await notice_count(a), 2);
  });

  await step('3) 실제 동시 저장(접속 두 개): 먼저 시작한 저장이 끝날 때까지 기다렸다가 버전을 다시 읽어 -1', async () => {
    await a.query('begin');
    assert.equal(await save(a, [row('a', 'C', 2)], [notice('from_a')]), 1);   // 아직 커밋 전 — 잠금을 쥐고 있음
    const waiting = save(b, [row('a', 'D', 2)], [notice('from_b')]);            // 같은 기준(버전 2)에서 출발한 다른 실행
    assert.equal(await settled(waiting, 700), false, '먼저 시작한 저장이 끝나기 전에는 기다림');
    await a.query('commit');
    assert.equal(await waiting, -1, '기다린 뒤 최신 버전(3)을 보고 거절');
    assert.deepEqual(await state(a, 'a'), { snapshot: { text: 'C' }, revision: 3 }, '늦게 끝난 저장이 최신 기준을 덮어쓰지 못함');
    assert.equal((await a.query("select count(*)::int as n from public.label_law_notices where change_key = 'from_b'")).rows[0].n, 0, '거절된 저장의 알림도 없음');
  });

  await step('3) 먼저 시작한 저장이 취소(롤백)되면 기다리던 저장이 그대로 성공', async () => {
    await a.query('begin');
    assert.equal(await save(a, [row('a', 'ROLLED', 3)], []), 0);
    const waiting = save(b, [row('a', 'E', 3)], []);
    assert.equal(await settled(waiting, 500), false);
    await a.query('rollback');
    assert.equal(await waiting, 0);
    assert.deepEqual(await state(a, 'a'), { snapshot: { text: 'E' }, revision: 4 });
  });

  await step('3) 행이 아직 없는 첫 실행 두 개가 겹쳐도 하나만 저장', async () => {
    await a.query('begin');
    assert.equal(await save(a, [row('first', 'A1', 0)], []), 0);
    const waiting = save(b, [row('first', 'B1', 0)], []);
    assert.equal(await settled(waiting, 500), false);
    await a.query('commit');
    assert.equal(await waiting, -1);
    assert.deepEqual(await state(a, 'first'), { snapshot: { text: 'A1' }, revision: 1 });
  });

  await step('4) 앱 실행 순서를 실제 DB에 연결: 저장 충돌 → 최신 기준 다시 읽기 → 재비교 → 다시 저장', async () => {
    await admin.query('truncate public.label_law_watch_snapshots, public.label_law_notices');
    const sg_pdf = law_watch_sources.find(s => s.kind === 'pdf');
    const hash = t => createHash('sha256').update(t).digest('hex');
    // PostgREST(Supabase)처럼 시각을 "…+00:00" 글자로 돌려준다
    const load = c => async () => (await c.query("select source_id, country_code, snapshot, to_json(checked_at)#>>'{}' as checked_at, to_json(attempted_at)#>>'{}' as attempted_at, revision::int as revision from public.label_law_watch_snapshots")).rows;
    let conflicts = 0;
    const deps = (c, content, received, wait) => ({
      load_states: load(c),
      save_run: async (states, notices) => { const n = await save(c, states, notices); if (n < 0) conflicts += 1; return n; },
      check_sg: async prev => {
        if (wait) await wait;
        const t = received.toISOString();
        const next = { source_id: sg_pdf.id, checked_at: t, page_updated: null, pdf_url: 'https://www.sfa.gov.sg/a.pdf', amendment: '2025-11', page_hashes: ['cover', `p2-${content}`], sections: [], items: [] };
        const others = Object.fromEntries(watch_source_ids.SG.filter(id => id !== sg_pdf.id).map(id => [id, { source_id: id, checked_at: t, page_updated: null, pdf_url: null, amendment: null, page_hashes: [], sections: [], items: [] }]));
        return { snapshots: { ...others, [sg_pdf.id]: next }, changes: compare_snapshot(sg_pdf, prev[sg_pdf.id] ?? null, next) };
      },
      check_fr: async () => ({ snapshots: Object.fromEntries(watch_source_ids.FR.map(id => [id, { source_id: id, checked_at: received.toISOString(), version: 'v', parts: {}, items: [] }])), changes: [] }),
      hash, now: () => received,
    });
    const t0 = new Date('2026-11-01T00:00:00Z'), t1 = new Date('2026-12-02T00:00:00Z');
    const first = await run_law_watch_job(deps(a, 'A', t0));
    assert.deepEqual([first.ran, first.new_notices], [true, 0]);
    // 느린 실행(접속 a): 기준 A를 읽고, C를 더 늦게 받는다. 그 사이 빠른 실행(접속 b)이 B를 받아 먼저 저장한다.
    let release; const wait = new Promise(r => { release = r; });
    const slow = run_law_watch_job(deps(a, 'C', new Date(t1.getTime() + 10 * 60_000), wait), { force: true });
    await new Promise(r => setTimeout(r, 200));
    const fast = await run_law_watch_job(deps(b, 'B', new Date(t1.getTime() + 5 * 60_000)), { force: true });
    assert.deepEqual([fast.ran, fast.new_notices], [true, 1]);
    release();
    const late = await slow;
    assert.equal(conflicts, 1, '실제 DB가 -1을 돌려줌');
    assert.deepEqual([late.ran, late.rebased, late.new_notices], [true, true, 1], '최신 기준(B)과 다시 비교해 B→C 알림 저장');
    const saved = await state(a, sg_pdf.id);
    assert.equal(saved.snapshot.page_hashes[1], 'p2-C', '더 늦게 받은 C가 비교 기준'); assert.equal(saved.revision, 3);
    assert.equal(await notice_count(a), 2, 'A→B, B→C');
    const next = await run_law_watch_job(deps(b, 'C', new Date(t1.getTime() + 31 * 24 * 3600_000)));
    assert.deepEqual([next.ran, next.new_notices], [true, 0], '다음 확인: C 그대로 → 알림 없음');
    assert.equal(await notice_count(a), 2);
  });

  await step('5) 권한: anon·authenticated는 함수 실행·표 조회 거부, service_role은 삭제 불가', async () => {
    const c = await connect(); clients.push(c);
    for (const role of ['anon', 'authenticated']) {
      await c.query(`set role ${role}`);
      await assert.rejects(save(c, [], []), /permission denied/);
      await assert.rejects(c.query('select 1 from public.label_law_notices'), /permission denied/);
      await assert.rejects(c.query('select 1 from public.label_law_watch_snapshots'), /permission denied/);
      await c.query('reset role');
    }
    await assert.rejects(a.query('delete from public.label_law_notices'), /permission denied/);
  });

  console.log(`\n모두 통과(${results.length}단계) · PostgreSQL ${version}`);
} finally {
  for (const c of clients) await c.end().catch(() => {});
  await pg.stop();
}
