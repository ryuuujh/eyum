// 2026-12-13 PR #59 재검토 반영.
//  ① 법령 내용이 A → B → C → B로 바뀌면 마지막 B(예전 내용으로 되돌아감)도 새 변경 알림으로 남는다.
//  ② 법령 확인 두 개가 동시에 돌면, 늦게 끝난 실행은 먼저 저장된 최신 비교 기준을 덮어쓰지 못한다(저장 시점에 비교 기준 버전을 다시 확인).
//  ③ SG 영양정보 표시가 필수인데 단백질 하나만 비어도 필수 영양정보 차단 사유가 채워져 최종 저장과 실제 부착용 PDF 출력이 막힌다.
// 모의 문서·모의 제품·가짜 저장소만 쓴다(실제 DB·AI·외부 사이트 호출 없음).
//  DB 함수 label_law_watch_save는 이 시험에서 실제로 실행하지 못한다 — 같은 규칙의 가짜 저장소(fake_store)로 흐름을 보고, SQL은 문구로만 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { notice_rows, watch_source_ids, with_base_revision, law_watch_save_conflict } from '../services/law_watch_notices.ts';
import { run_law_watch_job } from '../server/law_watch_job.ts';
import { compare_snapshot, law_watch_sources } from '../services/law_watch.ts';
import { compare_fr_snapshot, fr_watch_sources } from '../services/law_watch_fr.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { map_product } from '../adapters/product_mapper.ts';
import { review_nutrition } from '../services/nutrition_review.ts';
import { review_nutrition_label } from '../services/nutrition_label.ts';
import { output_checks, output_check_problems, pick_output_check, sg_nip_required_reasons, sg_nip_duty_none_only } from '../services/output_checks.ts';
import { final_save_blockers, sg_nutrition_required_basis } from '../services/final_save_gate.ts';
import { actual_print_gate, placeholder_rows } from '../services/actual_print_gate.ts';

const root = new URL('../../../../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const hash = t => createHash('sha256').update(t).digest('hex');
const T = n => new Date(Date.UTC(2026, 11, 13) + n * 31 * 24 * 3600_000);   // n번째 월간 확인 시각

// DB 함수 label_law_watch_save와 같은 규칙의 가짜 저장소: 버전 확인 → (같으면) 알림은 (출처, 종류, 키)당 한 번, 비교 기준은 덮어쓰며 버전 +1.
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
const sg_pdf = law_watch_sources.find(s => s.kind === 'pdf');
const sg_page = law_watch_sources.find(s => s.kind === 'page');
const fr_code = fr_watch_sources.find(s => s.kind === 'legifrance');
const eu_act = fr_watch_sources.find(s => s.kind === 'eu_act');
const ec = fr_watch_sources.find(s => s.kind === 'ec_guidance');
const pdf_snap = (page2, at, over = {}) => ({ source_id: sg_pdf.id, checked_at: at, page_updated: null, pdf_url: 'https://www.sfa.gov.sg/a.pdf', amendment: '2025-11', page_hashes: ['cover', page2], sections: [], items: [], ...over });
// 내용 이름(A·B·C) → 그 내용의 모든 출처 결과. 바뀌는 곳은 SG 안내서 2쪽과 FR 소비법 R412-9 한 조항.
function deps_for(store, content, now, { sg_wait, fr_fail } = {}) {
  const others = (ids, at) => Object.fromEntries(ids.map(id => [id, { source_id: id, checked_at: at, page_updated: null, pdf_url: null, amendment: null, page_hashes: [], sections: [], items: [], version: 'v', parts: {} }]));
  return {
    load_states: store.load,
    save_run: store.save,
    check_sg: async prev => {
      if (sg_wait) await sg_wait;
      const at = now.toISOString(), next = pdf_snap(`p2-${content}`, at);
      return { snapshots: { ...others(watch_source_ids.SG, at), [sg_pdf.id]: next }, changes: compare_snapshot(sg_pdf, prev[sg_pdf.id] ?? null, next) };
    },
    check_fr: async prev => {
      if (fr_fail) throw new Error('연결 끊김');
      const at = now.toISOString(), next = { source_id: fr_code.id, checked_at: at, version: null, parts: { 'R412-9': `id-${content}|2026-12-01|VIGUEUR|h-${content}` }, items: [] };
      // 이 시험은 소비법 한 출처만 비교한다(EU 법령의 첫 실행 baseline_mismatch 알림은 다른 시험이 본다).
      return { snapshots: { ...others(watch_source_ids.FR, at), [fr_code.id]: next }, changes: compare_fr_snapshot(fr_code, prev[fr_code.id] ?? null, next) };
    },
    hash, now: () => now,
  };
}

// ───── ① A → B → C → B ─────
test('① 재현: 바뀐 뒤 내용만으로 만든 키는 A→B와 C→B가 같아 마지막 B 알림이 DB에서 중복으로 버려졌다', () => {
  const old_key = c => hash(`${c.kind}|${c.summary}|${c.sections.join('|')}|${c.fingerprint.split('|이전 ')[0]}`);   // 예전 지문 = 바뀐 뒤 내용까지만
  const a_b = compare_snapshot(sg_pdf, pdf_snap('A', 't0'), pdf_snap('B', 't1'))[0], c_b = compare_snapshot(sg_pdf, pdf_snap('C', 't2'), pdf_snap('B', 't3'))[0];
  assert.equal(old_key(a_b), old_key(c_b), '예전 키는 같음(알림 누락의 원인)');
  assert.notEqual(notice_rows('SG', [a_b], T(0), hash)[0].change_key, notice_rows('SG', [c_b], T(0), hash)[0].change_key, '지금 키는 다름');
});

test('① 모든 출처 종류: A→B, B→C, C→B의 알림 키가 서로 다르다(확인 시각이 모두 같아도 이전 내용으로 구분)', () => {
  const same_at = '2026-12-13T00:00:00.000Z';
  const keys = (country, compare, snap) => ['AB', 'BC', 'CB'].map(([p, n]) => { const c = compare(snap(p), snap(n)); assert.equal(c.length, 1, `${p}→${n} 변경 1건`); return notice_rows(country, c, T(0), hash)[0].change_key; });
  const cases = {
    'SG PDF 본문': keys('SG', (p, n) => compare_snapshot(sg_pdf, p, n), x => pdf_snap(x, same_at)),
    'SG PDF 개정 이력': keys('SG', (p, n) => compare_snapshot(sg_pdf, p, n), x => pdf_snap(x, same_at, { amendment: { A: '2025-07', B: '2025-11', C: '2026-03' }[x] })),
    'SG PDF 주소만': keys('SG', (p, n) => compare_snapshot(sg_pdf, p, n), x => pdf_snap('same', same_at, { pdf_url: `https://www.sfa.gov.sg/${x}.pdf` })),
    'SG 페이지 갱신일': keys('SG', (p, n) => compare_snapshot(sg_page, p, n), x => ({ source_id: sg_page.id, checked_at: same_at, page_updated: { A: '2026-01-01', B: '2026-02-01', C: '2026-03-01' }[x], pdf_url: null, amendment: null, page_hashes: [], sections: [], items: ['Food Regulations x'] })),
    'FR 소비법 조항': keys('FR', (p, n) => compare_fr_snapshot(fr_code, p, n), x => ({ source_id: fr_code.id, checked_at: same_at, version: null, parts: { 'R412-9': `id${x}|2026-12-01|VIGUEUR|h${x}` }, items: [] })),
    'EU 통합본': keys('FR', (p, n) => compare_fr_snapshot(eu_act, p, n), x => ({ source_id: eu_act.id, checked_at: same_at, version: `0${x}`, parts: { art_9: `h${x}` }, items: [] })),
  };
  for (const [name, k] of Object.entries(cases)) assert.equal(new Set(k).size, 3, `${name}: 세 변경의 키가 모두 달라야 함`);
});

test('① 목록형 출처(SG 개정안·EU 안내 문서): 항목이 사라졌다 다시 나타나도 새 알림(이전 확인 시각이 다름)', () => {
  const page = (items, at) => ({ source_id: sg_page.id, checked_at: at, page_updated: null, pdf_url: null, amendment: null, page_hashes: [], sections: [], items });
  const first = compare_snapshot(sg_page, page(['X'], 't0'), page(['X', 'Y'], 't1'))[0];
  assert.deepEqual(compare_snapshot(sg_page, page(['X', 'Y'], 't1'), page(['X'], 't2')), [], '사라진 항목은 알리지 않음(예전과 같음)');
  const again = compare_snapshot(sg_page, page(['X'], 't2'), page(['X', 'Y'], 't3'))[0];
  assert.notEqual(notice_rows('SG', [first], T(0), hash)[0].change_key, notice_rows('SG', [again], T(0), hash)[0].change_key);
  const g = (items, at) => ({ source_id: ec.id, checked_at: at, version: null, parts: {}, items });
  const g1 = compare_fr_snapshot(ec, g(['a | https://x/a'], 't0'), g(['a | https://x/a', 'b | https://x/b'], 't1'))[0];
  const g2 = compare_fr_snapshot(ec, g(['a | https://x/a'], 't2'), g(['a | https://x/a', 'b | https://x/b'], 't3'))[0];
  assert.notEqual(notice_rows('FR', [g1], T(0), hash)[0].change_key, notice_rows('FR', [g2], T(0), hash)[0].change_key);
});

test('① 같은 기준에서 같은 변경을 두 번 보면 키가 같다(중복 방지 유지) · 읽기 실패는 예전처럼 같은 달 한 번', () => {
  const one = () => notice_rows('SG', compare_snapshot(sg_pdf, pdf_snap('A', 't0'), pdf_snap('B', 't1')), T(0), hash)[0].change_key;
  assert.equal(one(), one());
  // 새 결과의 확인 시각(실행 시각)은 키에 들어가지 않는다: 같은 기준·같은 변경을 다른 시각에 본 두 실행은 같은 키
  const later = notice_rows('SG', compare_snapshot(sg_pdf, pdf_snap('A', 't0'), pdf_snap('B', 't9')), T(0), hash)[0].change_key;
  assert.equal(later, one());
  const fail = { source_id: sg_pdf.id, label: 'x', kind: 'unreadable', summary: 's', sections: [], url: '' };
  assert.equal(notice_rows('SG', [fail], T(0), hash)[0].change_key, 'unreadable:2026-12');
});

test('① 끝까지: 월간 실행 다섯 번(A·B·C·B·A·B)에 변경 알림이 빠짐없이 남는다(SG·FR 각 5건)', async () => {
  const store = fake_store();
  const results = [];
  for (const [i, content] of ['A', 'B', 'C', 'B', 'A', 'B'].entries()) results.push(await run_law_watch_job(deps_for(store, content, T(i))));
  assert.deepEqual(results.map(r => r.new_notices), [0, 2, 2, 2, 2, 2], '첫 실행은 기준만, 그 뒤 실행마다 SG·FR 알림 1건씩 — 되돌아간 B·A도 새 알림');
  assert.equal(store.notices.filter(n => n.country_code === 'SG').length, 5);
  assert.equal(store.notices.filter(n => n.country_code === 'FR').length, 5);
  assert.equal(new Set(store.notices.map(n => `${n.source_id}|${n.kind}|${n.change_key}`)).size, 10, '키가 모두 다름');
  assert.equal(store.snapshots.get(sg_pdf.id).snapshot.page_hashes[1], 'p2-B', '비교 기준은 마지막 내용');
  assert.equal(store.snapshots.get(sg_pdf.id).revision, 6, '저장할 때마다 버전 +1');
});

// ───── ② 동시에 돈 두 실행 ─────
test('② 저장할 행에 읽었던 버전을 붙인다 · 없던 행과 버전을 모르는 행은 0', () => {
  const row = (id, extra = {}) => ({ source_id: id, country_code: 'SG', snapshot: null, checked_at: null, attempted_at: 't', ...extra });
  const out = with_base_revision([row('a', { revision: 99 }), row('b'), row('c'), row('d')], [row('a', { revision: 3 }), row('b', { revision: 1 }), row('d', { revision: '2' })]);
  assert.deepEqual(out.map(r => [r.source_id, r.base_revision]), [['a', 3], ['b', 1], ['c', 0], ['d', 0]]);
  assert.ok(out.every(r => !('revision' in r)), '저장할 행에는 revision을 보내지 않음(DB가 올림)');
});

test('② 재현 → 수정: 늦게 끝난 실행은 먼저 저장된 최신 비교 기준을 덮어쓰지 못한다(3차 검토: 자기만 본 변경의 알림은 남긴다)', async () => {
  const store = fake_store();
  await run_law_watch_job(deps_for(store, 'A', T(0)));
  // 느린 실행: 기준 A를 읽고, 사이트에서 예전 내용 B를 읽은 채 멈춰 있다
  let release; const wait = new Promise(r => { release = r; });
  const slow = run_law_watch_job(deps_for(store, 'B', T(1), { sg_wait: wait }), { force: true });
  await new Promise(r => setImmediate(r));
  // 빠른 실행: 같은 기준 A를 읽고 최신 내용 C를 먼저 저장한다
  const fast = await run_law_watch_job(deps_for(store, 'C', new Date(T(1).getTime() + 60_000)), { force: true });
  assert.equal(fast.ran, true); assert.equal(fast.new_notices, 2);
  const after_fast = JSON.stringify([...store.snapshots.values()]), notices_after_fast = store.notices.length;
  release();
  // 2026-12-13 3차 검토: 느린 실행(먼저 읽음)이 본 A→B는 실제로 있었던 변경이라 알림으로 남긴다. 비교 기준은 더 늦게 읽은 C 그대로.
  assert.deepEqual(await slow, { ran: true, checked: watch_source_ids.SG.length + watch_source_ids.FR.length, failed: 0, changes: 2, new_notices: 2, reviewed: 0, rebased: true });
  assert.equal(JSON.stringify([...store.snapshots.values()]), after_fast, '먼저 저장된 비교 기준 그대로(과거 값으로 돌아가지 않음)');
  assert.equal(store.snapshots.get(sg_pdf.id).snapshot.page_hashes[1], 'p2-C');
  assert.equal(store.notices.length, notices_after_fast + 2, '느린 실행만 본 변경(A→B) 알림이 더해짐');
  // 다음 실행은 먼저 저장된 기준(C)과 비교한다 → 그 사이 바뀐 내용을 놓치지 않는다
  const next = await run_law_watch_job(deps_for(store, 'B', T(2)));
  assert.equal(next.ran, true); assert.equal(next.new_notices, 2, 'C→B 알림');
});

test('② 한 나라 전체가 실패한 느린 실행도 예전 기록을 다시 쓰지 못한다(실패한 나라는 읽었던 기록을 그대로 저장하려 함)', async () => {
  const store = fake_store();
  await run_law_watch_job(deps_for(store, 'A', T(0)));
  let release; const wait = new Promise(r => { release = r; });
  const slow = run_law_watch_job(deps_for(store, 'A', T(1), { sg_wait: wait, fr_fail: true }), { force: true });
  await new Promise(r => setImmediate(r));
  await run_law_watch_job(deps_for(store, 'B', new Date(T(1).getTime() + 60_000)), { force: true });
  release();
  assert.deepEqual(await slow, { ran: false, reason: 'superseded' });
  assert.match(store.snapshots.get(fr_code.id).snapshot.parts['R412-9'], /^id-B\|/, 'FR 비교 기준은 최신(B) 그대로 — 예전에는 A로 돌아갔다');
  assert.ok(!store.notices.some(n => n.kind === 'unreadable'), '버려진 실행의 실패 알림 없음');
});

test('② 첫 실행 두 개가 겹쳐도(행이 아직 없음) 하나만 저장된다 · 겹치지 않은 실행은 예전처럼 저장된다', async () => {
  const store = fake_store();
  let release; const wait = new Promise(r => { release = r; });
  const slow = run_law_watch_job(deps_for(store, 'A', T(0), { sg_wait: wait }));
  await new Promise(r => setImmediate(r));
  const fast = await run_law_watch_job(deps_for(store, 'B', T(0)));
  release();
  assert.equal(fast.ran, true);
  assert.deepEqual(await slow, { ran: false, reason: 'superseded' });
  assert.equal(store.snapshots.get(sg_pdf.id).snapshot.page_hashes[1], 'p2-B');
  assert.ok([...store.snapshots.values()].every(r => r.revision === 1));
  const again = await run_law_watch_job(deps_for(store, 'B', T(1)));
  assert.deepEqual([again.ran, again.new_notices], [true, 0]);
  assert.ok([...store.snapshots.values()].every(r => r.revision === 2));
});

test('② DB 함수·저장소(문구 확인): 저장을 한 줄로 세우고 버전이 다르면 아무것도 쓰기 전에 -1, 덮어쓸 때 버전 +1', () => {
  const sql = read('supabase/migrations/20261213000600_label_law_watch.sql');
  assert.match(sql, /revision\s+bigint not null default 1 check \(revision >= 1\)/);
  const fn = sql.slice(sql.indexOf('create or replace function public.label_law_watch_save'), sql.indexOf('$$;'));
  const lock = fn.indexOf("perform pg_advisory_xact_lock(hashtextextended('public.label_law_watch_save', 0));");
  const check = fn.indexOf('where coalesce(cur.revision, 0) is distinct from coalesce(s.base_revision, -1);');
  const stop = fn.indexOf('return -1;'), notice = fn.indexOf('insert into public.label_law_notices'), snap = fn.indexOf('insert into public.label_law_watch_snapshots');
  assert.ok(lock > 0 && check > lock && stop > check && notice > stop && snap > notice, '잠금 → 버전 확인 → (다르면 -1) → 알림 → 비교 기준 순서');
  assert.match(fn, /left join public\.label_law_watch_snapshots cur on cur\.source_id = s\.source_id/);
  assert.match(fn, /revision = public\.label_law_watch_snapshots\.revision \+ 1;/);
  assert.match(sql, /어떤 환경에도 적용하지 않았다/);
  const store = read('src/features/labels/server/law_watch_store.ts');
  assert.match(store, /select\('source_id, country_code, snapshot, checked_at, attempted_at, revision'\)/, '버전도 읽음');
  assert.match(store, /return typeof data === 'number' \? data : 0;/, '-1을 그대로 돌려줌');
  const job = read('src/features/labels/server/law_watch_job.ts');
  assert.match(job, /deps\.save_run\(with_base_revision\(rows, states\), notices\)/);
  assert.match(job, /if \(new_notices > law_watch_save_conflict\) return \{ ran: true, /, '충돌(-1)이 아니면 끝 · 충돌이면 재비교(pr59_review3_1213)');
});

// ───── ③ SG 영양정보 필수 + 단백질만 비어 있음 ─────
const raw = () => JSON.parse(readFileSync(new URL('./demo_product_response.json', import.meta.url), 'utf8'));
// 수치가 모두 나오는 모의 제품(findings_correction_37_36_35_22_08.test.mjs의 complete와 같은 구성)
function complete() {
  const p = map_product(validate_product(raw())); p.components = p.components.slice(0, 1);
  const c = p.components[0]; c.amount = 50; c.quantity = 2; c.unit = 'g'; c.nutrition.basis = '100g'; c.nutrition_source_confirmed = true;
  c.nutrition.values.kcal = 200; c.nutrition.values.sodium_mg = 400; c.nutrition.values.sugar_g = 0; c.nutrition.values.fiber_g = 0;
  p.net_content.confirmed = { value: 100, unit: 'g' }; p.source.nutrition.heldReasons = []; p.source.nutrition.total = { ...c.nutrition.values };
  p.source.nutrition.per100g = { ...c.nutrition.values }; p.source.nutrition.totalWeightG = 100; p.source.nutrition.eu = { kj: 837, salt_g: 1 };
  return p;
}
const without = key => { const p = complete(); for (const v of [p.components[0].nutrition.values, p.source.nutrition.total, p.source.nutrition.per100g]) v[key] = null; return p; };
const label = (p, country = 'sg', pack = 'unit') => review_nutrition_label(review_nutrition(p), country, pack);
const ok_result = { action: [], allergen_held: false };
const duty_yes = pick_output_check(output_checks('sg', 'unit', { sg_nutrition_held: true }), {}, 'sg_nip_duty_yes', true);

test('③ 기준: 수치가 모두 나오는 제품은 필수 영양정보 차단 사유가 없다(SG·FR)', () => {
  for (const c of ['sg', 'fr']) { const n = label(complete(), c); assert.deepEqual(n.label_held_reasons, [], c); assert.ok(n.rows.every(r => r.value !== null), c); }
});

test('③ 재현 → 수정: 단백질 하나만 비면 "미확인 영양성분 존재"이면서 필수 영양정보 차단 사유도 채워진다', () => {
  const n = label(without('protein_g'));
  assert.equal(n.rows.find(r => r.key === 'protein_g').value, null);
  assert.notEqual(n.rows.find(r => r.key === 'fat_g').value, null, '다른 수치는 나옴(표 전체 보류가 아님)');
  assert.ok(n.reasons.includes('미확인 영양성분 존재')); assert.equal(n.display_ready, false);
  assert.equal(n.label_held_reasons.length, 1, '예전에는 빈 목록이었다');
  assert.match(n.label_held_reasons[0], /^필수 영양성분 값 없음\(열량·단백질\) · 제품 관리 영양자료 입력$/, '단백질이 없으면 열량도 계산할 수 없음');
});

test('③ SG 필수 4종(열량·단백질·지방·탄수화물) 중 하나라도 비면 사유가 있고, 선택 항목만 비면 없다(그 줄은 표에서 빠짐)', () => {
  for (const key of ['protein_g', 'fat_g', 'carb_g']) assert.equal(label(without(key)).label_held_reasons.length, 1, key);
  for (const key of ['cholesterol_mg', 'sat_fat_g', 'sodium_mg', 'sugar_g']) {
    const n = label(without(key));
    assert.deepEqual(n.label_held_reasons, [], `${key}: 선택 항목은 막지 않음`);
    assert.ok(!n.rows.some(r => r.key === key) && n.rows.every(r => r.value !== null), `${key} 줄은 빠지고 빈 칸 없음`);
  }
});

test('③ 최종 저장: "표시 의무 있음" + 단백질 빈 값 → nutrition_required로 막힌다(예전에는 사유가 비어 저장 가능)', () => {
  const n = label(without('protein_g'));
  const reasons = sg_nip_required_reasons(duty_yes, n.label_held_reasons);
  assert.equal(reasons.length, 1);
  assert.deepEqual(final_save_blockers({ missing_inputs: [], result: ok_result, nutrition_required: sg_nip_required_reasons(duty_yes, []) }), [], '재현: 사유가 비어 있던 예전 값으로는 차단 없음');
  const blockers = final_save_blockers({ missing_inputs: [], result: ok_result, nutrition_required: reasons, nutrition_required_basis: sg_nutrition_required_basis });
  assert.deepEqual(blockers.map(b => b.id), ['nutrition_required']);
  assert.match(blockers[0].title, /싱가포르 영양정보 패널 표시 의무 있음/); assert.match(blockers[0].lines[0], /단백질/);
  // 외박스도 같은 수치·같은 조건
  assert.equal(label(without('protein_g'), 'sg', 'outer').label_held_reasons.length, 1);
});

test('③ 실제 부착용 PDF: 같은 상태에서 차단 사유 두 가지(필수 영양정보 · 확인 필요로 인쇄될 빈 영양 수치)로 막힌다', () => {
  const n = label(without('protein_g'));
  const rows = [{ key: 'product_name', text: 'Rice cake', label_ko: '제품명' }, { key: 'nutrition', text: '', label_ko: '영양정보' }];
  const empty = placeholder_rows(rows, n, 'sg');
  assert.equal(empty.length, 1); assert.match(empty[0], /^영양정보\(.*단백질.*\)$/);
  // 화면(label_workspace content_blockers)과 같은 조립: 최종 저장 차단 제목 + 빈 줄
  const final_gate = final_save_blockers({ missing_inputs: [], result: ok_result, nutrition_required: sg_nip_required_reasons(duty_yes, n.label_held_reasons), nutrition_required_basis: sg_nutrition_required_basis });
  const content_blockers = [...final_gate.map(b => `${b.title}: ${b.lines.join(', ')}`), ...empty.map(e => `확인 필요 문구로 인쇄될 빈 줄: ${e}`)];
  const gate = actual_print_gate({ country: 'sg', signed_in: true, content_blockers, dimensions_confirmed: true, fit_ok: true, min_x_height_mm: 2, largest_surface_cm2: null, part: 'all', split: null, reviewer: '담당자', legal_check_confirmed: true });
  assert.equal(gate.allowed, false); assert.equal(gate.blockers.length, 2);
  assert.equal(actual_print_gate({ country: 'sg', signed_in: true, content_blockers: [], dimensions_confirmed: true, fit_ok: true, min_x_height_mm: 2, largest_surface_cm2: null, part: 'all', split: null, reviewer: '담당자', legal_check_confirmed: true }).allowed, true, '다른 조건은 모두 통과한 상태');
  const w = read('src/features/labels/components/label_workspace.tsx');
  assert.match(w, /const content_blockers=\[\.\.\.final_gate\.map\(/, '화면: 최종 저장 차단 사유가 실제 부착용 출력 차단에 그대로 들어감');
  assert.match(w, /placeholder_rows\(export_rows,nutrition,country_code\)/);
});

test('③ 파생: "표시 의무 없음"을 고른 제품은 빈 필수 수치가 있으면 패널 빼기 확인이 필수가 된다(빈 칸이 든 패널을 그대로 둘 수 없음)', () => {
  const n = label(without('protein_g'));
  const state = pick_output_check(output_checks('sg', 'unit', { sg_nutrition_held: true }), {}, 'sg_nip_duty_none', true);
  assert.deepEqual(sg_nip_required_reasons(state, n.label_held_reasons), [], '의무 없음: 필수 영양정보 사유로는 막지 않음');
  const checks = output_checks('sg', 'unit', { sg_nutrition_held: Boolean(n.label_held_reasons.length), sg_nip_duty_none: sg_nip_duty_none_only(state) });
  assert.equal(checks.find(c => c.id === 'sg_nip_not_required').required, true);
  assert.ok(output_check_problems(checks, state).some(p => p.includes('영양정보 패널 빼기')), '빼기를 체크하기 전에는 막힘');
  assert.ok(!output_check_problems(checks, pick_output_check(checks, state, 'sg_nip_not_required', true)).some(p => p.includes('영양정보 패널')), '빼기를 체크하면 풀림');
});

test('③ 파생: FR 개별포장(영양성분표 필수)도 필수 항목 하나만 비면 사유가 채워진다 — 같은 구멍이 FR에도 있었다', () => {
  for (const key of ['protein_g', 'fat_g', 'sat_fat_g', 'sugar_g']) {
    const n = label(without(key), 'fr');
    assert.equal(n.label_held_reasons.length, 1, key);
    assert.equal(final_save_blockers({ missing_inputs: [], result: ok_result, nutrition_required: n.label_held_reasons })[0].id, 'nutrition_required');
  }
  // 표 전체가 보류인 경우는 예전처럼 그 이유만(필수 값 없음 문구를 덧붙이지 않음)
  const held = label(without('fiber_g'), 'fr');
  assert.ok(held.label_held_reasons.some(r => r.includes('식이섬유 값 필요')) && !held.label_held_reasons.some(r => r.includes('필수 영양성분 값 없음')));
});
