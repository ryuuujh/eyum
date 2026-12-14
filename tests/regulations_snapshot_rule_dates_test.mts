import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { snapshot_rule_checked_on } from '../src/features/regulations/snapshot_rule_dates.ts';
import { fr_mixed_snapshot, sg_ready_snapshot } from './history_print_fixtures.mts';
import { saved } from './history_print_helpers.mts';

const official_rows = (snapshot: ReviewSnapshot) => snapshot.groups.flatMap((group) => group.rows).filter((row) => row.official);

test('같은 제품의 예전 이력과 새 이력은 각각 저장한 공식 출처 확인일만 표시한다', async () => {
  const old = sg_ready_snapshot('A');
  for (const row of official_rows(old)) {
    row.source = { ...row.source, checked_on: '2020-02-29' };
    row.more_sources = row.more_sources?.map((source) => ({ ...source, checked_on: '2020-02-29' }));
  }
  const recent = structuredClone(old);
  official_rows(recent)[0].source.checked_on = '2024-10-01';
  const [a, b] = await saved([{ snapshot: old, title: '초안' }, { snapshot: recent, title: '재검토' }]);
  assert.equal(snapshot_rule_checked_on(a.snapshot), '2020-02-29');
  assert.equal(snapshot_rule_checked_on(b.snapshot), '2020-02-29 · 2024-10-01');
});

test('프랑스 이력의 추가 출처도 읽고 잘못된 날짜나 일부 미기록을 구분한다', () => {
  const snapshot = fr_mixed_snapshot();
  for (const row of official_rows(snapshot)) {
    row.source = { ...row.source, checked_on: '2025-02-30' };
    row.more_sources = [
      { ...row.source, checked_on: '2024-01-05' },
      { ...row.source, checked_on: '2023-12-01' },
      { ...row.source, checked_on: '2024-01-05' },
    ];
  }
  assert.equal(snapshot_rule_checked_on(snapshot), '2023-12-01 · 2024-01-05 · 일부 미기록');
});

test('확인일이 없는 예전 이력에는 시연 행과 분류 자료에 날짜가 있어도 기록 없음으로 표시한다', () => {
  const snapshot = fr_mixed_snapshot();
  for (const row of official_rows(snapshot)) {
    Reflect.deleteProperty(row, 'source');
    delete row.more_sources;
  }
  assert.equal(snapshot_rule_checked_on(snapshot), '기록 없음');
  for (const row of official_rows(snapshot)) delete row.official;
  assert.equal(snapshot_rule_checked_on(snapshot), '기록 없음');
});
