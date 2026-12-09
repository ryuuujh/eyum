import assert from 'node:assert/strict';
import test from 'node:test';
import { history_print_html } from '../src/features/regulations/history_print.ts';
import { fr_mixed_snapshot } from './history_print_fixtures.mts';
import { export_cells, saved, text_of } from './history_print_helpers.mts';

const cargo_owner = '화물 책임 사업자(현지 수입자·통관 대리인)';
const mixed_owner = '수출자·생산국 관할 당국·' + cargo_owner;
const old_owner = '수출자·생산국 관할 당국·현지 수입자·' + cargo_owner + '·통관 대리인';

test('프랑스 COMP 혼합 판정은 개별 서류의 책임 관계를 보존하고 행 담당자는 한 번씩 집계한다', () => {
  const row = fr_mixed_snapshot().groups.flatMap((group) => group.rows).find((row) => row.id === 'eu_comp')!;
  assert.equal(row.owner, mixed_owner);
  assert.equal(row.documents?.find((doc) => doc.id === 'comp_chedp_fr')?.owner, cargo_owner);
  assert.equal(row.documents?.find((doc) => doc.id === 'comp_certificate')?.owner, '생산국 관할 당국 서명 · 수출자 신청');
});

test('예전 COMP 이력도 공유용 PDF에 수입자와 통관 대리인을 한 번씩 표시한다', async () => {
  const snapshot = fr_mixed_snapshot();
  snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'eu_comp')!.owner = old_owner;
  const [record] = await saved([{ snapshot, title: '예전 프랑스 혼합 이력' }]);
  const html = history_print_html(record.summary, record.snapshot);
  const check = text_of(html.match(/<li data-export-check="eu_comp\|상온 치즈 분말 봉지">([^]*?)<\/li>/)?.[1] ?? '');
  assert.ok(check.includes(mixed_owner), check);
  for (const name of ['현지 수입자', '통관 대리인']) assert.equal(check.split(name).length - 1, 1, name);
  assert.equal(export_cells(html, 'data-export-doc', 'eu_comp:comp_chedp_fr')[1], cargo_owner);
  assert.equal(record.snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'eu_comp')!.owner, old_owner);
});
