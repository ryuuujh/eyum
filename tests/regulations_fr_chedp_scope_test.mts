import assert from 'node:assert/strict';
import test from 'node:test';
import { current_evidence, type EvidenceFile } from '../src/features/regulations/evidence.ts';
import { prune_for, ready_items, toggle_ready, type ReadyKeys } from '../src/features/regulations/ready_checks.ts';
import type { ReviewInput } from '../src/features/regulations/review_input.ts';
import { build_snapshot, parse_snapshot, type ReviewSnapshot } from '../src/features/regulations/review_snapshot.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import { memory_server, countries } from './ready_sim_helpers.mts';
import { virtual_product } from './screen_sim_helpers.mts';

const product = virtual_product('test-chedp', '가상 두 봉지 세트', [
  { id: 'a', name: 'A소스', animal: '있음' }, { id: 'b', name: 'B소스', animal: '있음' },
]);
const fr = countries.fr;

function bag_input(target: 'a' | 'b', entry: 'fr' | 'nl' = 'fr'): ReviewInput {
  return {
    answers: {
      fr_eu_purpose: 'yes', fr_first_entry: entry === 'fr' ? 'yes' : 'no', fr_clearance: 'yes',
      fr_processed_a: target === 'a' ? 'yes' : 'no', fr_processed_b: target === 'b' ? 'yes' : 'no',
      fr_packaging: 'no', [`fr_plant_${target}`]: 'yes', [`fr_character_${target}`]: 'yes',
      [`fr_temp_${target}`]: 'yes', [`fr_cn_${target}`]: 'yes', [`fr_cn_exists_${target}`]: 'yes',
    },
    texts: { fr_first_entry_state: entry === 'nl' ? 'nl' : '',
      [`fr_cn_code_${target}`]: '19019099', [`fr_cn_basis_${target}`]: '가상 TARIC 조회와 제20조 목록 대조' },
  };
}

function snapshot(input: ReviewInput, ready: ReadyKeys = [], files: EvidenceFile[] = []) {
  return build_snapshot(fr, product, input.answers, input.texts, undefined, undefined, ready,
    current_evidence(files, product.code, 'fr'));
}

function row(result: ReviewSnapshot, id: string) {
  const match = result.groups.flatMap((group) => group.rows).find((item) => item.id === id);
  assert.ok(match, id);
  return match;
}

test('같은 입국지에서 CHED-P 대상 A봉지 → B봉지로 바꿔 저장하면 두 이력의 준비 상태·첨부가 분리되고 CI는 유지된다', async () => {
  const store = supabase_review_store(memory_server().client_for('user-a'), 'user-a');
  const a = bag_input('a');
  const before = snapshot(a);
  const chedp = ready_items(row(before, 'eu_comp')).find((item) => item.key === 'eu_comp:comp_chedp_fr')!;
  const ci = ready_items(row(before, 'ci'))[0];
  const ready = toggle_ready(toggle_ready([], ci.entry, true), chedp.entry, true);
  for (const [item, name] of [[chedp, 'CHEDP-A.pdf'], [ci, 'CI.pdf']] as const) {
    await store.upload_evidence({ id: crypto.randomUUID(), product_code: product.code, country: 'fr', doc_key: item.key,
      entry: item.entry, file: new File(['가상 파일'], name, { type: 'application/pdf' }), file_name: name, mime_type: 'application/pdf' });
  }
  const files = await store.list_evidence(product.code);
  const saved_a = await store.save_result(crypto.randomUUID(), snapshot(a, ready, files));
  const b = bag_input('b');
  const kept = prune_for('fr', product, b.answers, b.texts, ready);
  const saved_b = await store.save_result(crypto.randomUUID(), snapshot(b, kept, files));
  const chedp_file = files.find((f) => f.file_name === 'CHEDP-A.pdf')!;
  const ci_file = files.find((f) => f.file_name === 'CI.pdf')!;

  for (const [saved, name, checked, file_id] of [
    [saved_a, 'A소스 봉지', true, chedp_file.id], [saved_b, 'B소스 봉지', false, undefined],
  ] as const) {
    const result = parse_snapshot((await store.get_result(saved.id))?.snapshot);
    assert.ok(result);
    const doc = row(result, 'eu_comp').documents!.find((d) => d.id === 'comp_chedp_fr')!;
    assert.ok(doc.name.includes(name));
    assert.deepEqual([doc.ready, doc.evidence?.id], [checked, file_id], name);
    const common = row(result, 'ci');
    assert.deepEqual([common.ready, common.evidence?.id], [true, ci_file.id]);
  }
  const nl = row(snapshot(bag_input('a', 'nl'), ready, files), 'eu_comp').documents!.find((doc) => doc.id === 'comp_chedp_nl')!;
  assert.deepEqual([nl.ready, nl.evidence], [false, undefined], '대상은 같아도 입국지가 바뀜');

  function land_entry(input: ReviewInput) {
    const answers = { ...input.answers, fr_eu_purpose: 'no', fr_transit_mode: 'yes' } as const;
    const eu_comp = row(snapshot({ answers, texts: input.texts }), 'eu_comp');
    return ready_items(eu_comp).find((item) => item.key === 'eu_comp:transit_bcp_fr')!.entry;
  }
  assert.notEqual(land_entry(a), land_entry(b), '육상 경유용 CHED-P도 대상 봉지가 바뀌면 다른 기록');
});

test('프랑스·네덜란드 첫 입국 후 프랑스 판매와 제3국행 육상 경유·환적은 서로의 실행 업무를 표시하지 않는다', () => {
  const sale_notice = /TRACES로 CHED-P 1부를 작성해 화물 도착 전에 사전통지/;
  const sealed_transit = /출국 BCP까지 봉인 상태로 이동/;
  const tranship_check = /환적 BCP 관할기관에.*확인하세요/;
  const actions = (input: ReviewInput) => row(snapshot(input), 'eu_comp').follow_ups!.map((task) => task.action).join('\n');
  for (const entry of ['fr', 'nl'] as const) {
    const sale = actions(bag_input('a', entry));
    assert.match(sale, entry === 'fr' ? /프랑스 입국 BCP에 TRACES/ : /네덜란드 입국 BCP에 TRACES/);
    assert.match(sale, sale_notice);
    assert.doesNotMatch(sale, sealed_transit);
    assert.doesNotMatch(sale, tranship_check);
  }
  const { answers, texts } = bag_input('a', 'nl');
  const transit = { ...answers, fr_eu_purpose: 'no' as const };
  const land = actions({ answers: { ...transit, fr_transit_mode: 'yes' }, texts });
  assert.match(land, /육상 경유: 네덜란드 입국 BCP/);
  assert.match(land, sealed_transit);
  assert.doesNotMatch(land, sale_notice);
  const tranship = actions({ answers: { ...transit, fr_transit_mode: 'no' }, texts });
  assert.match(tranship, tranship_check);
  assert.doesNotMatch(tranship, sealed_transit);
  assert.doesNotMatch(tranship, sale_notice);
});
