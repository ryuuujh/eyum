// 2026-12-12 최유진(§104): 라벨 근거 자료 자동 확인 결과·변경 알림의 팀 DB 저장과 HOME 알림 연결.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { watch_due, previous_snapshots, state_rows, notice_rows, home_notices, watch_source_ids, law_watch_retry_hours } from '../services/law_watch_notices.ts';
import { run_law_watch_job } from '../server/law_watch_job.ts';
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';
import { compare_fr_snapshot, fr_watch_sources } from '../services/law_watch_fr.ts';

const root = new URL('../../../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const NOW = new Date('2026-12-13T00:00:00Z');
const ago = (h) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const all_ids = [...watch_source_ids.SG.map(id => ['SG', id]), ...watch_source_ids.FR.map(id => ['FR', id])];
const rows_at = (checked_h, attempted_h = checked_h) => all_ids.map(([c, id]) => ({ source_id: id, country_code: c, snapshot: { source_id: id, checked_at: ago(checked_h) }, checked_at: ago(checked_h), attempted_at: ago(attempted_h) }));

test('출처 13개(SG 3 · FR 10)', () => {
  assert.equal(watch_source_ids.SG.length, 3); assert.equal(watch_source_ids.FR.length, 10);
});

test('확인할 때: 기록 없음 · 30일 지남이면 확인, 실패한 출처는 20시간 뒤에 다시', () => {
  assert.equal(watch_due([], NOW), true, '첫 실행');
  assert.equal(watch_due(rows_at(24 * 10), NOW), false, '10일 전 확인 → 아직');
  assert.equal(watch_due(rows_at(24 * 30), NOW), true, '30일 지남');
  const failed = rows_at(24 * 40, 3);
  assert.equal(watch_due(failed, NOW), false, '3시간 전에 시도했으면 쉼');
  assert.equal(watch_due(rows_at(24 * 40, law_watch_retry_hours), NOW), true, '20시간 지나면 다시');
  const never = rows_at(24); never[0] = { ...never[0], snapshot: null, checked_at: null, attempted_at: ago(21) };
  assert.equal(watch_due(never, NOW), true, '한 번도 못 읽은 출처');
  assert.equal(watch_due(rows_at(24).slice(1), NOW), true, '행이 없는 출처');
  assert.equal(watch_due(rows_at(24).filter(row => row.source_id !== 'eu_2018_848'), NOW), true, '기존 출처만 확인했다면 유기농 규정도 확인');
});

test('지난 결과: 나라별 · 읽은 적 없는 출처와 목록에 없는 출처는 뺌', () => {
  const rows = rows_at(24); rows[0] = { ...rows[0], snapshot: null, checked_at: null };
  rows.push({ source_id: 'old_source', country_code: 'FR', snapshot: { x: 1 }, checked_at: ago(1), attempted_at: ago(1) });
  const sg = previous_snapshots(rows, 'SG'), fr = previous_snapshots(rows, 'FR');
  assert.deepEqual(Object.keys(sg).sort(), watch_source_ids.SG.slice(1).sort());
  assert.equal(Object.keys(fr).length, watch_source_ids.FR.length); assert.ok(!('old_source' in fr));
});

test('저장 행: 실패한 출처는 지난 성공 시각 유지, 못 읽은 출처는 null, 시도 시각은 모두 지금', () => {
  const rows = state_rows('SG', { sfa_label_guide: { source_id: 'sfa_label_guide', checked_at: ago(24 * 40) }, sfa_briefing: { source_id: 'sfa_briefing', checked_at: NOW.toISOString() } }, NOW);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].checked_at, ago(24 * 40)); assert.equal(rows[1].checked_at, NOW.toISOString());
  assert.equal(rows[2].snapshot, null); assert.equal(rows[2].checked_at, null);
  assert.ok(rows.every(r => r.attempted_at === NOW.toISOString() && r.country_code === 'SG'));
});

test('알림 행: 읽기 실패는 같은 달 한 번, 변경은 내용 지문 · 제목·주소 정리', () => {
  const hash = t => `h:${t.length}:${t.slice(0, 12)}`;
  const rows = notice_rows('FR', [
    { source_id: 'eu_1169', label: 'EU 1169/2011', kind: 'new_version', summary: '새 통합본 2027-01-01', sections: ['제9조', '부속서 III'], url: 'https://eur-lex.europa.eu/x' },
    { source_id: 'fr_consumer_code', label: '소비법', kind: 'unreadable', summary: 'Légifrance API 키 없음', sections: [], url: '' },
  ], NOW, hash);
  assert.equal(rows[0].change_key, hash('new_version|새 통합본 2027-01-01|제9조|부속서 III|'), '2026-12-13: 끝에 바뀐 뒤 내용 지문(fingerprint, 없으면 빈 글자)');
  assert.equal(rows[0].title, '프랑스 · EU 1169/2011');
  assert.equal(rows[0].message, '새 통합본 2027-01-01 · 제9조 · 부속서 III');
  assert.equal(rows[1].change_key, 'unreadable:2026-12'); assert.equal(rows[1].url, null);
  const dup = notice_rows('FR', [{ source_id: 'fr_consumer_code', label: '소비법', kind: 'article_changed', summary: '조항 변경 1건: R412-9(시행 2016-07-01)', sections: ['R412-9(시행 2016-07-01)'], url: '' }], NOW, hash)[0];
  assert.equal(dup.message, '조항 변경 1건: R412-9(시행 2016-07-01)', '요약에 있는 항목은 다시 안 붙임');
  const long = notice_rows('SG', [{ source_id: 'sfa_briefing', label: 'x', kind: 'pdf_changed', summary: 'a'.repeat(5000), sections: [], url: 'http://insecure' }], NOW, hash)[0];
  assert.equal(long.message.length, 4000); assert.equal(long.url, null, 'https만');
});

test('HOME 알림 모양: 최근순 · 처리 안 된 것만(all이면 처리한 것까지 30개) · 라벨 탭 나라 주소 · 분류', () => {
  const rec = (id, at, resolved = null, kind = 'new_version', c = 'FR') => ({ id, country_code: c, source_id: 'eu_1169', kind, change_key: id, title: `t${id}`, message: 'm', url: null, detected_at: at, resolved_at: resolved });
  const list = [rec('a', ago(5)), rec('b', ago(1), ago(0.5)), rec('c', ago(2), null, 'unreadable', 'SG')];
  const open = home_notices(list, false);
  assert.equal(open.available, true); assert.equal(open.unresolved, 2);
  assert.deepEqual(open.notices.map(n => n.id), ['c', 'a']);
  assert.deepEqual(open.notices[0], { id: 'c', source_tab: 'labels', title: 'tc', message: 'm', detected_at: ago(2), state: 'unread', link: '/labels?country=SG', category: '라벨 근거 자동 확인 실패', kind: 'unreadable' });
  assert.equal(open.notices[1].category, '라벨 근거 자료 변경');
  const all = home_notices(list, true);
  assert.deepEqual(all.notices.map(n => [n.id, n.state]), [['b', 'resolved'], ['c', 'unread'], ['a', 'unread']]);
  assert.equal(home_notices(Array.from({ length: 40 }, (_, i) => rec(String(i), ago(i))), true).notices.length, 30);
});

// 가짜 DB·확인 함수
function fake_deps({ states = [], sg, fr, now = NOW } = {}) {
  const log = { saved: null, notices: [], sg_prev: null, fr_prev: null };
  const deps = {
    load_states: async () => states,
    // 2026-12-13(유정현 검토 ②): 비교 기준과 알림을 save_run 한 번으로 저장한다.
    save_run: async (states, rows) => { log.saved = states; log.notices = rows; log.save_calls = (log.save_calls ?? 0) + 1; return rows.length; },
    check_sg: async prev => { log.sg_prev = prev; if (sg instanceof Error) throw sg; return sg ?? { snapshots: Object.fromEntries(watch_source_ids.SG.map(id => [id, { source_id: id, checked_at: now.toISOString() }])), changes: [] }; },
    check_fr: async prev => { log.fr_prev = prev; if (fr instanceof Error) throw fr; return fr ?? { snapshots: Object.fromEntries(watch_source_ids.FR.map(id => [id, { source_id: id, checked_at: now.toISOString() }])), changes: [] }; },
    hash: t => `h${t.length}`,
    now: () => now,
  };
  return { deps, log };
}

test('실행: 때가 아니면 확인 안 함(force면 함)', async () => {
  const { deps, log } = fake_deps({ states: rows_at(24) });
  assert.deepEqual(await run_law_watch_job(deps), { ran: false, reason: 'not_due' });
  assert.equal(log.saved, null);
  const r = await run_law_watch_job(deps, { force: true });
  assert.equal(r.ran, true); assert.equal(log.saved.length, all_ids.length);
});

test('실행: 첫 실행은 전체 출처 저장 · 알림 없음', async () => {
  const { deps, log } = fake_deps();
  assert.deepEqual(await run_law_watch_job(deps), { ran: true, checked: all_ids.length, failed: 0, changes: 0, new_notices: 0, reviewed: 0 });
  assert.deepEqual(log.sg_prev, {}); assert.equal(log.saved.length, all_ids.length); assert.equal(log.notices.length, 0);
});

test('실행: 바뀐 점은 알림으로, 지난 결과는 나라별로 넘김', async () => {
  const states = rows_at(24 * 31);
  const fr = { snapshots: Object.fromEntries(watch_source_ids.FR.map(id => [id, { source_id: id, checked_at: NOW.toISOString() }])), changes: [{ source_id: 'fr_consumer_code', label: '소비법', kind: 'article_changed', summary: '조항 변경 1건: R412-9', sections: [], url: 'https://www.legifrance.gouv.fr/x' }] };
  const { deps, log } = fake_deps({ states, fr });
  const r = await run_law_watch_job(deps);
  assert.equal(r.changes, 1); assert.equal(r.new_notices, 1);
  assert.equal(log.notices[0].country_code, 'FR'); assert.equal(log.notices[0].kind, 'article_changed');
  assert.equal(Object.keys(log.fr_prev).length, watch_source_ids.FR.length); assert.equal(Object.keys(log.sg_prev).length, 3);
});

test('실행: 한 나라 전체가 실패해도 다른 나라는 저장 · 실패 나라는 지난 결과 유지 + 실패 알림', async () => {
  const states = rows_at(24 * 31);
  const { deps, log } = fake_deps({ states, sg: new Error('SFA 연결 끊김') });
  const r = await run_law_watch_job(deps);
  assert.equal(r.failed, 1); assert.equal(r.checked, watch_source_ids.FR.length);
  const sg_rows = log.saved.filter(x => x.country_code === 'SG');
  assert.ok(sg_rows.every(x => x.checked_at === ago(24 * 31)), 'SG 지난 성공 시각 유지');
  assert.equal(log.notices[0].kind, 'unreadable'); assert.match(log.notices[0].message, /SFA 연결 끊김/);
  assert.equal(log.notices[0].title, '싱가포르 · 근거 자료 전체');
});

test('마이그레이션: 표 2개 · RLS · 공개 키·로그인 계정 권한 없음(서버 키만) · 같은 변경은 한 번 · 적용 안 함 표기', () => {
  const sql = read('supabase/migrations/20261213000600_label_law_watch.sql');
  assert.match(sql, /create table if not exists public\.label_law_watch_snapshots/);
  assert.match(sql, /create table if not exists public\.label_law_notices/);
  assert.match(sql, /unique \(source_id, kind, change_key\)/);
  for (const t of ['label_law_watch_snapshots', 'label_law_notices']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security;`));
    assert.match(sql, new RegExp(`revoke all on public\\.${t} from public, anon, authenticated, service_role;`), 'service_role 기본 권한도 먼저 회수(2026-12-13 ④)');
    assert.match(sql, new RegExp(`grant select, insert, update on public\\.${t} to service_role;`));
  }
  assert.doesNotMatch(sql, /to (anon|authenticated)\b/, '공개 키·로그인 계정에 권한을 주지 않음');
  assert.doesNotMatch(sql, /create policy/);
  assert.match(sql, /어떤 환경에도 적용하지 않았다/);
  assert.match(sql, /유정현 검토 후 적용/);
});

test('실행 주소: 비밀값(16자 이상) 없으면 503 · 다르면 401 · 시간 일정 비교 · GET=POST · 건수만 응답', () => {
  const s = read('src/app/api/labels/law_watch/route.ts');
  assert.match(s, /process\.env\.LABEL_LAW_WATCH_SECRET/);
  assert.match(s, /secret\.length < 16\) return null/);
  assert.match(s, /timingSafeEqual\(digest\(given\), digest\(secret\)\)/);
  assert.match(s, /status: 503/); assert.match(s, /status: 401/);
  assert.match(s, /export const POST = handle;/); assert.match(s, /export const GET = handle;/);
  assert.match(s, /export const maxDuration = 300;/);
  assert.doesNotMatch(s, /NEXT_PUBLIC_LABEL/);
});

test('DB 연결: server-only · 서버 키(PRODUCT_WRITE_SERVICE_KEY) · 표가 없으면 연결 전 · 알림 주소는 팀원 확인', () => {
  const store = read('src/features/labels/server/law_watch_store.ts');
  assert.match(store, /^import 'server-only';/m);
  assert.match(store, /process\.env\.PRODUCT_WRITE_SERVICE_KEY/);
  assert.match(store, /code === '42P01' \|\| e\?\.code === 'PGRST205'/);
  assert.match(store, /db\.rpc\('label_law_watch_save', \{ p_states: states, p_notices: notices \}\)/, '비교 기준·알림 한 번에 저장(2026-12-13 ②)');
  assert.match(store, /code === 'PGRST202' \|\| e\?\.code === '42883'/, '저장 함수가 없으면 연결 전');
  assert.doesNotMatch(store, /from\('label_law_watch_snapshots'\)\.upsert|from\('label_law_notices'\)\s*\.upsert/, '따로 저장하던 경로 없음');
  const job = read('src/features/labels/server/law_watch_job.ts');
  assert.doesNotMatch(job, /process\.env|^import 'server-only'/m, '실행 순서는 주입만');
  const route = read('src/app/api/labels/notices/route.ts');
  assert.match(route, /status: 401/); assert.match(route, /status: 403/);
});

// ───── 2026-12-13 유정현 검토 반영(①~⑤) ─────
test('① 마이그레이션 번호: 20261213000600(2026-12-13 유정현 확정 — 000300은 제품 관리 쪽과 겹침) · 예전 번호 파일 없음', () => {
  const files = readdirSync(new URL('supabase/migrations/', root));
  assert.ok(files.includes('20261213000600_label_law_watch.sql'));
  assert.ok(!files.includes('20261212000100_label_law_watch.sql'));
  assert.ok(!files.includes('20261213000300_label_law_watch.sql'), '예전 번호(000300) 파일 없음');
  assert.equal(files.filter(f => f.startsWith('20261213000600_')).length, 1, '같은 번호 파일 하나');
});

test('② 비교 기준과 알림은 save_run 한 번으로 함께 저장 · 저장이 실패하면 다음 실행이 같은 변경을 다시 찾음', async () => {
  const states = rows_at(24 * 31);
  const fr = { snapshots: Object.fromEntries(watch_source_ids.FR.map(id => [id, { source_id: id, checked_at: NOW.toISOString() }])), changes: [{ source_id: 'fr_consumer_code', label: '소비법', kind: 'article_changed', summary: '조항 변경 1건: R412-9', sections: [], url: '', fingerprint: 'R412-9:x|2026-12-01|VIGUEUR|h2' }] };
  const { deps, log } = fake_deps({ states, fr });
  await run_law_watch_job(deps);
  assert.equal(log.save_calls, 1, '한 번에 저장'); assert.equal(log.saved.length, all_ids.length); assert.equal(log.notices.length, 1);
  // 저장 실패 → 예외가 그대로 올라가고(일부만 저장되는 경로 없음), 비교 기준이 그대로라 다음 실행이 같은 변경을 다시 알린다.
  let stored = states;
  const failing = { ...deps, load_states: async () => stored, save_run: async () => { throw new Error('label_law_watch_save'); } };
  await assert.rejects(run_law_watch_job(failing), /label_law_watch_save/);
  const again = fake_deps({ states: stored, fr });
  await run_law_watch_job(again.deps);
  assert.equal(again.log.notices.length, 1, '다음 실행에서 같은 변경 알림');
  const sql = read('supabase/migrations/20261213000600_label_law_watch.sql');
  assert.match(sql, /create or replace function public\.label_law_watch_save\(p_states jsonb, p_notices jsonb\)/);
  assert.match(sql, /on conflict \(source_id, kind, change_key\) do nothing/);
  assert.match(sql, /on conflict \(source_id\) do update/);
  assert.match(sql, /security invoker/);
  const job = read('src/features/labels/server/law_watch_job.ts');
  assert.doesNotMatch(job, /save_states|insert_notices/);
});

test('③ 같은 쪽·조항이 연속으로 바뀌어도 바뀐 뒤 내용이 다르면 알림 키가 다름(SG PDF 쪽·FR 조항·EU 통합본)', () => {
  const hash = t => t;
  const key = c => notice_rows('SG', [c], NOW, hash)[0].change_key;
  const base = { source_id: 'sfa_label_guide', label: 'SFA', kind: 'pdf_changed', summary: '본문 변경(개정 이력 그대로) · 바뀐 쪽: 12', sections: ['Date Marking'], url: '' };
  assert.notEqual(key({ ...base, fingerprint: '12:aaa' }), key({ ...base, fingerprint: '12:bbb' }));
  assert.equal(key({ ...base, fingerprint: '12:aaa' }), key({ ...base, fingerprint: '12:aaa' }), '같은 내용은 같은 키(중복 방지 유지)');
  // 실제 비교 함수가 fingerprint를 채우는지
  const sg_src = law_watch_sources.find(s => s.kind === 'pdf');
  const snap = (hashes, amendment = '2024-08') => ({ source_id: sg_src.id, checked_at: NOW.toISOString(), page_updated: null, pdf_url: 'https://x/a.pdf', amendment, page_hashes: hashes, sections: [] });
  const first = compare_snapshot(sg_src, snap(['c', 'p2a']), snap(['c', 'p2b']))[0];
  const second = compare_snapshot(sg_src, snap(['c', 'p2b']), snap(['c', 'p2c']))[0];
  assert.equal(first.kind, 'pdf_changed'); assert.equal(first.summary, second.summary, '요약은 같음');
  assert.notEqual(notice_rows('SG', [first], NOW, hash)[0].change_key, notice_rows('SG', [second], NOW, hash)[0].change_key);
  const fr_src = fr_watch_sources.find(s => s.kind === 'legifrance');
  const fsnap = v => ({ source_id: fr_src.id, checked_at: NOW.toISOString(), version: null, parts: { 'R412-9': v }, items: [] });
  const a = compare_fr_snapshot(fr_src, fsnap('id1|2026-12-01|VIGUEUR|h1'), fsnap('id2|2026-12-01|VIGUEUR|h2'))[0];
  const b = compare_fr_snapshot(fr_src, fsnap('id2|2026-12-01|VIGUEUR|h2'), fsnap('id3|2026-12-01|VIGUEUR|h3'))[0];
  assert.equal(a.summary, b.summary, '같은 조항·같은 시행일이면 요약이 같음');
  assert.notEqual(notice_rows('FR', [a], NOW, hash)[0].change_key, notice_rows('FR', [b], NOW, hash)[0].change_key);
  const eu = fr_watch_sources.find(s => s.kind === 'eu_act');
  const esnap = (version, art) => ({ source_id: eu.id, checked_at: NOW.toISOString(), version, parts: { art_9: art }, items: [] });
  assert.match(compare_fr_snapshot(eu, esnap('v1', 'x'), esnap('v2', 'y'))[0].fingerprint, /^v2\|art_9:y\|이전 [^|]+\|v1\|art_9:x$/, "2026-12-13 재검토 ①: 바뀌기 전 기준(이전 확인 시각·판·조 지문)도 들어감");
});

test('④ 두 표 모두 service_role 권한을 먼저 회수한 뒤 조회·추가·수정만 부여 · 저장 함수 실행은 service_role만', () => {
  const sql = read('supabase/migrations/20261213000600_label_law_watch.sql');
  for (const t of ['label_law_watch_snapshots', 'label_law_notices']) {
    const revoke = sql.indexOf(`revoke all on public.${t} from public, anon, authenticated, service_role;`);
    const grant = sql.indexOf(`grant select, insert, update on public.${t} to service_role;`);
    assert.ok(revoke > 0 && grant > revoke, `${t}: 회수 뒤 부여`);
  }
  assert.ok(sql.indexOf('revoke all on function public.label_law_watch_save(jsonb, jsonb) from public, anon, authenticated, service_role;') < sql.indexOf('grant execute on function public.label_law_watch_save(jsonb, jsonb) to service_role;'));
  assert.doesNotMatch(sql, /grant [^;]*(delete|truncate)/i, '삭제·비우기 권한 없음');
});

test('⑤ 적용 보류한 수동 법령 확인 SQL은 자동 적용 대상(supabase/migrations/)에 없음 · 라벨 db_draft에 보류 표기', () => {
  const files = readdirSync(new URL('supabase/migrations/', root));
  assert.ok(!files.some(f => f.includes('label_law_confirms')));
  const held = read('src/features/labels/db_draft/label_law_confirms.sql');
  assert.match(held, /적용 보류/); assert.match(held, /create table if not exists public\.label_law_confirms/);
});
