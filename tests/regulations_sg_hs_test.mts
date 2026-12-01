// 싱가포르 HS 카드: 로컬 ‘HS codes only’ 자료 후보 조회 시험
// node --import ./tests/ts_resolve_hook.mjs --test tests/regulations_sg_hs_test.mts
// 실제 로컬 자료(private_data/sg_hs/sg_hs_codes.json)가 없으면 그 시험만 건너뛴다.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SG_HS_FILE, find_sg_candidates, lookup_sg_hs, parse_sg_hs_data } from '../src/features/regulations/sg_hs_lookup.ts';
import { sg_hs_view } from '../src/features/regulations/sg_hs_view.ts';
import { read_product } from '../src/features/regulations/screening.ts';

const stcced_190190 = ['19019011', '19019019', '19019020', '19019031', '19019032', '19019039', '19019041', '19019049', '19019091', '19019099'];
const meta = { source_name: '시험 자료', source_url: 'https://example.invalid/', file_name: 'test.xls', sha256: 'x', checked_on: '2026-12-01' };

function product(hs: Record<string, unknown>, code = 'test-hs-190190') {
  return read_product({ code, name_ko: '시험 입력', components: [], fields: [
    { key: 'export.hs6', value: null, raw: null, status: 'missing', status_label: '미확인', usable: false, wait_label: null, ...hs } as never,
  ] });
}

test('확인된 190190을 가진 시험 입력: 실제 로컬 자료에서 후보 10개', { skip: !existsSync(SG_HS_FILE) && '로컬 자료 없음' }, async () => {
  const hs6 = product({ value: '1901.90', raw: '190190', status: 'confirmed', status_label: '확인됨', usable: true }).hs6;
  assert.equal(hs6, '190190');
  const lookup = await lookup_sg_hs(hs6!);
  assert.equal(lookup.status, 'ok');
  const view = sg_hs_view(hs6, lookup);
  assert.equal(view.kind, 'list');
  assert.equal(view.title, '후보 10개');
  if (view.kind !== 'list') return;
  assert.deepEqual(view.candidates.map((row) => row.code), stcced_190190);
  assert.ok(view.candidates.every((row) => row.unit === 'KGM' && row.description.length > 0));
  assert.equal(view.source.checked_on, '2026-12-01');
  assert.match(view.source.url, /^https:\/\/hscodechecker\.gobusiness\.gov\.sg\//);
});

test('HS 미등록인 테스트 떡볶이 형태의 입력은 조회 대기', () => {
  const hs6 = product({}, 'demo-tteokbokki').hs6;
  assert.equal(hs6, null);
  const view = sg_hs_view(hs6, 'loading');
  assert.equal(view.kind, 'waiting');
  assert.equal(view.title, '조회 대기');
});

test('파일을 읽을 수 없으면 후보 0개와 구분한다', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sg_hs_'));
  const missing = await lookup_sg_hs('190190', path.join(dir, 'none.json'));
  assert.deepEqual(missing, { status: 'unavailable', reason: 'file_missing' });
  const broken = path.join(dir, 'broken.json');
  await writeFile(broken, '{"rows": [');
  assert.deepEqual(await lookup_sg_hs('190190', broken), { status: 'unavailable', reason: 'file_invalid' });
  const missing_view = sg_hs_view('190190', missing);
  assert.equal(missing_view.kind, 'unavailable');
  assert.notEqual(missing_view.title, '후보 0개');

  const empty_view = sg_hs_view('999999', find_sg_candidates({ ...meta, row_count: 1, rows: [{ code: '19019099', description: 'X', unit: 'KGM' }] }, '999999'));
  assert.equal(empty_view.kind, 'empty');
  assert.equal(empty_view.title, '후보 0개');
  assert.equal(sg_hs_view('190190', 'request_failed').kind, 'request_failed');
});

test('자료 형식 검사: 8자리 코드·행 수·확인일이 맞아야 한다', () => {
  const row = { code: '19019099', description: 'X', unit: 'KGM' };
  assert.ok(parse_sg_hs_data({ ...meta, row_count: 1, rows: [row] }));
  assert.equal(parse_sg_hs_data({ ...meta, row_count: 2, rows: [row] }), null);
  assert.equal(parse_sg_hs_data({ ...meta, row_count: 1, rows: [{ ...row, code: '1901.90.99' }] }), null);
  assert.equal(parse_sg_hs_data({ ...meta, checked_on: '', row_count: 1, rows: [row] }), null);
});
