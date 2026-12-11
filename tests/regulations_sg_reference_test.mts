import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bundled_sg_reference } from '../src/features/regulations/sg_rules.ts';
import { parse_sg_reference } from '../src/features/regulations/sg_reference_server.ts';
import { lookup_sg_hs_database } from '../src/features/regulations/sg_hs_lookup.ts';
import { build_fact_sheet, default_pick, parse_fact_sheet, pick_input } from '../src/features/regulations/sg_rule_engine.ts';
import { read_product } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { list_sg_source_notices } from '../src/features/regulations/sg_source_notices.ts';
import { GET as notices } from '../src/app/api/regulations/notices/route.ts';
import { GET as candidates } from '../src/app/api/regulations/sg_hs_candidates/route.ts';
import { NextRequest } from 'next/server.js';

const sg = { code: 'sg', name: '싱가포르' } as const;

test('DB seed retains reviewed SG rules, sources, facts and links; invalid contracts fail closed', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261211000400_regulation_sg_reference.sql', import.meta.url), 'utf8');
  const original = parse_sg_reference(JSON.parse(sql.split('$sg_rules$')[1]));
  assert.equal(original.commercial_checks, undefined);
  const update = readFileSync(new URL('../supabase/migrations/20261211000600_regulation_sg_commercial_checks.sql', import.meta.url), 'utf8');
  const change = JSON.parse(update.split('$sg_changes$')[1]);
  const migrated = { ...original, ...change, sources: { ...original.sources, ...change.sources } };
  assert.deepEqual(parse_sg_reference(migrated), bundled_sg_reference);
  assert.throws(() => parse_sg_reference({ ...migrated, commercial_checks: undefined }));
  const missing_source = structuredClone(migrated);
  delete missing_source.sources.sfa_prepacked_labelling;
  assert.throws(() => parse_sg_reference(missing_source));
  const broken = structuredClone(bundled_sg_reference);
  delete broken.sources.sfa_classification_faq;
  assert.throws(() => parse_sg_reference(broken));
  const cycle = structuredClone(bundled_sg_reference);
  cycle.facts.meat_or_animal_fat.requires = { fact: 'meat_or_animal_fat', value: 'yes' };
  assert.throws(() => parse_sg_reference(cycle));
});

test('loaded SG reference drives questions, official source, owner, guide, and stored review independently of the seed', () => {
  const db = structuredClone(bundled_sg_reference);
  db.version = 'test-revision';
  db.facts.sg_heating_purpose.default_question = '시험 DB의 가열 질문인가요?';
  db.rules.find(rule => rule.id === 'sg_rte_heating')!.documents[0].owner = '시험 담당자';
  db.sources.sg_food_reg_35.section = 'DB revision section';
  db.guides.classification.name = '시험 분류 안내';
  db.sources.sfa_import_eggs.checked_on = '2050-01-01';
  const reference = parse_sg_reference(db);
  const product = { ...read_product({ code: 'T', name_ko: '시험', fields: [],
    components: [{ id: 'A', name: '시험', amount: 1, unit: 'g', quantity: 1, ingredients: [] }] }), sg_reference: reference };
  product.parts[0].food_type_kr = '떡류';
  product.parts[0].animal = 'no';
  const question = review_questions(product, 'sg', {}).find(q => q.id === 'sg_heating_purpose');
  assert.equal(question?.title, db.facts.sg_heating_purpose.default_question);
  const sheet = build_fact_sheet(product, {});
  assert.equal(default_pick(sheet)?.question, question?.title);
  assert.match(pick_input(sheet), /DB revision section/);
  // A browser can send only its anonymous fact sheet, never choose the server's reference.
  const parsed = parse_fact_sheet({ ...sheet, sg_reference: bundled_sg_reference }, reference)!;
  assert.equal(parsed.sg_reference, reference);
  const snapshot = build_snapshot(sg, product, { sg_heating_purpose: 'no' }, {});
  const heating = snapshot.groups.flatMap(group => group.rows).find(row => row.id === 'sg_rte_heating')!;
  assert.equal(heating.rule?.data_version, db.version);
  assert.equal(heating.source.section, db.sources.sg_food_reg_35.section);
  assert.equal(heating.documents?.[0].owner, '시험 담당자');
  assert.equal(snapshot.classification_source.name, db.guides.classification.name);
  const notices = list_sg_source_notices({ sources: reference.sources, now: new Date('2030-01-01') });
  assert.ok(notices.notices.length);
  assert.ok(notices.notices.flatMap(n => n.documents).every(doc => !doc.source_ids.includes('sfa_import_eggs')));
});

test('private HS prefix uses a single catalogue revision, empty versus unavailable, and source metadata', async () => {
  const version = 'b'.repeat(64);
  const meta = { source_name: 'Test source', file_name: 'test.xls', source_url: 'https://example.invalid', checked_on: '2026-12-01',
    version, row_count: 1, prefixes: { '111111': 1 } };
  const row = { code: '11111101', description: 'Synthetic description', unit: 'KGM' };
  const data = new Map<string, unknown>([['hs:metadata', meta], [`hs:${version}:111111`, [row]]]);
  const read = async (key: string) => data.get(key) ?? null;
  const result = await lookup_sg_hs_database('111111', read);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.candidates, [row]);
  assert.equal(result.file_name, 'test.xls');
  const empty = await lookup_sg_hs_database('222222', read);
  assert.equal(empty.status, 'ok');
  assert.deepEqual(empty.candidates, []);
  data.delete(`hs:${version}:111111`);
  await assert.rejects(lookup_sg_hs_database('111111', read));
  data.set('hs:metadata', { ...meta, prefixes: {} });
  await assert.rejects(lookup_sg_hs_database('111111', read));
  data.delete('hs:metadata');
  await assert.rejects(lookup_sg_hs_database('222222', read));
});

test('configured routes use database notices, report missing rules and require a team login before reading HS rows', async t => {
  const settings = { NEXT_PUBLIC_SUPABASE_URL: 'https://team.example.invalid',
    PRODUCT_WRITE_SERVICE_KEY: 'test-service', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test-public' };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  const reference = structuredClone(bundled_sg_reference);
  for (const source of Object.values(reference.sources)) source.checked_on = '2001-01-01';
  let row: { payload: typeof reference } | null = { payload: reference };
  const calls = t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.hostname, 'team.example.invalid');
    if (url.searchParams.get('reference_key') === 'eq.confirmed_changes') return Response.json([]);
    assert.equal(url.searchParams.get('reference_key'), 'eq.rules');
    return Response.json(row === null ? [] : [row]);
  });
  const res = await notices();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.notices.some((notice: { due_on: string }) => notice.due_on === '2001-04-01'));
  row = null;
  const missing = await notices();
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).available, false);
  const before = calls.mock.callCount();
  const forbidden = await candidates(new NextRequest('http://localhost/api/regulations/sg_hs_candidates?hs6=111111'));
  assert.equal(forbidden.status, 401);
  assert.equal(calls.mock.callCount(), before);
});
