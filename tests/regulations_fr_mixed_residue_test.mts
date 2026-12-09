import assert from 'node:assert/strict';
import test from 'node:test';
import { fr_comp_finding } from '../src/features/regulations/eu_composite.ts';
import { apply_choice } from '../src/features/regulations/review_input.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { read_product, type Answers } from '../src/features/regulations/screening.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import type { SharedField } from '../src/features/products/share.ts';

type Ingredient = { name: string; children?: Ingredient[] };
function ingredient_part(id: string, ingredients: Ingredient[], confirmed = true) {
  const fields = ['animal_ingredient', 'ingredients'].map((field) => ({
    key: `component.${id}.${field}`, scope: 'component', component_id: id, component: id, field,
    value: field === 'animal_ingredient' ? '있음' : ingredients.map((item) => item.name).join(', '),
    status: field === 'ingredients' && !confirmed ? 'missing' : 'confirmed',
    usable: field !== 'ingredients' || confirmed, status_label: confirmed ? '확인됨' : '미확인',
  }) as SharedField);
  return { component: { id, name: id, amount: 1, unit: 'g', quantity: 1, ingredients }, fields };
}
function product_of(...parts: ReturnType<typeof ingredient_part>[]) {
  return read_product({ code: 'test-gel-composition', name_ko: '시험 상온 젤리', components: parts.map((part) => part.component), fields: parts.flatMap((part) => part.fields) });
}

const gel = ingredient_part('gel', [{ name: '돼지 젤라틴' }]);
const milk = ingredient_part('milk', [{ name: '배합 분말', children: [{ name: '탈지분유' }] }]);
const answers: Answers = { fr_processed_gel: 'yes', fr_processed_milk: 'yes', fr_packaging: 'yes', fr_plant: 'yes', fr_character: 'yes',
  fr_temp: 'no', fr_cn: 'yes', fr_cn_exists: 'yes', fr_eu_purpose: 'yes', fr_first_entry: 'yes', fr_clearance: 'yes',
  fr_meat: 'managed', fr_minor: 'no', fr_bone: 'no', fr_capsule: 'no' };
const texts = { fr_cn_code: '17049065', fr_cn_basis: '2026년 CN 1704호와 가상 원료 명세서 대조' };

test('젤라틴·탈지분유를 함께 배합하면 사적증명서와 유제품의 잔류물질 확인이 모두 남는다', () => {
  const mixed = product_of(gel, milk);
  const finding = fr_comp_finding(mixed, answers, texts);
  assert.equal(finding.units[0].certificate, '사적증명서');
  assert.match(finding.documents.find((d) => d.id === 'comp_residue')?.name ?? '', /유제품/);
  assert.ok(!review_questions(mixed, 'fr', answers).some((q) => q.id === 'fr_residue'), '확인된 유제품은 다시 묻지 않음');
  const ruminant = fr_comp_finding(mixed, { ...answers, fr_bone: 'yes' }, texts);
  assert.ok(ruminant.documents.some((d) => d.id === 'comp_tse'));
  assert.match(ruminant.documents.find((d) => d.id === 'comp_residue')?.name ?? '', /유제품/);
  const stale = { ...answers, fr_minor: 'yes', fr_capsule: 'yes', fr_residue: 'no' } as Answers;
  const revised = fr_comp_finding(mixed, stale, texts);
  assert.equal(revised.units[0].certificate, '사적증명서');
  assert.match(revised.documents.find((d) => d.id === 'comp_residue')?.name ?? '', /유제품/);
  assert.ok(review_questions(mixed, 'fr', stale).every((q) => !['fr_minor', 'fr_capsule', 'fr_residue'].includes(q.id)));
});

test('직접 원료를 모를 때 증명서는 유지하고 원료 확인을 남긴다. 확인한 답만 잔류물질 서류에 반영한다', () => {
  const unconfirmed = product_of(gel, ingredient_part('milk', [{ name: '탈지분유' }], false));
  assert.ok(review_questions(unconfirmed, 'fr', answers).some((q) => q.id === 'fr_residue'));
  const initial = fr_comp_finding(unconfirmed, answers, texts);
  assert.equal(initial.units[0].certificate, '사적증명서');
  assert.ok(initial.needs.includes('fr_residue'));
  for (const a of [answers, { ...answers, fr_residue: 'unknown' } as Answers]) {
    const current = fr_comp_finding(unconfirmed, a, texts);
    assert.ok(current.follow_ups.some((t) => /잔류물질/.test(t.action) && /확인/.test(t.action)));
    assert.ok(!current.documents.some((d) => d.id === 'comp_residue'), '미확인 원료를 유제품으로 확정하지 않음');
  }
  const declared = fr_comp_finding(unconfirmed, { ...answers, fr_residue: 'yes' }, texts);
  assert.match(declared.documents.find((d) => d.id === 'comp_residue')?.name ?? '', /유제품/);
  const only_gel = fr_comp_finding(product_of(gel), { ...answers, fr_residue: 'no' }, texts);
  assert.equal(only_gel.units[0].certificate, '사적증명서');
  assert.ok(!only_gel.documents.some((d) => d.id === 'comp_residue'));
  assert.ok(!only_gel.follow_ups.some((t) => /잔류물질/.test(t.action)));
  for (const [parent, choice] of [['fr_processed_gel', 'no'], ['fr_meat', 'no'], ['fr_minor', 'yes'], ['fr_bone', 'yes'], ['fr_capsule', 'yes']] as const) {
    const changed = apply_choice({ answers: { ...answers, fr_residue: 'no' }, texts }, parent, choice);
    assert.equal(changed.answers.fr_residue, undefined, parent);
  }
  const draft = encode_draft(unconfirmed, 'fr', { answers: { ...answers, fr_residue: 'no' }, texts });
  assert.ok(draft.answers.some((entry) => entry.q === 'fr_residue'));
  const stored = [{ country: 'fr' as const, draft, updated_at: '2026-12-07T01:00:00Z' }];
  assert.equal(restore_drafts(unconfirmed, stored).input.answers.fr_residue, 'no');
  assert.equal(restore_drafts(product_of(gel, milk), stored).input.answers.fr_residue, undefined, '원료 정보 변경 후 재확인');
  assert.ok(!encode_draft(unconfirmed, 'sg', { answers: { ...answers, fr_residue: 'no' }, texts }).answers.some((entry) => entry.q === 'fr_residue'));
});

test('같은 라인 우유 주의 문구와 별도 봉지의 분유는 젤라틴 봉지의 직접 배합으로 보지 않는다', () => {
  const gel_warning = ingredient_part('gel', [{ name: '젤라틴 (같은 라인에서 우유 사용)' }]);
  const separate = product_of(gel_warning, milk);
  const per_bag: Answers = { ...answers, fr_packaging: 'no', fr_plant_milk: 'no', fr_plant_gel: 'yes', fr_character_gel: 'yes',
    fr_temp_gel: 'no', fr_cn_gel: 'yes', fr_cn_exists_gel: 'yes', fr_meat_gel: 'managed', fr_minor_gel: 'no', fr_bone_gel: 'no', fr_capsule_gel: 'no' };
  const bag_texts = { fr_cn_code_gel: texts.fr_cn_code, fr_cn_basis_gel: texts.fr_cn_basis };
  const q = review_questions(separate, 'fr', per_bag).find((q) => q.id === 'fr_residue_gel');
  assert.ok(q);
  const bag = fr_comp_finding(separate, { ...per_bag, fr_residue_gel: 'no' }, bag_texts);
  assert.ok(!bag.documents.some((d) => d.id === 'comp_residue'));
  const draft = encode_draft(separate, 'fr', { answers: { ...per_bag, fr_residue_gel: 'no' }, texts: bag_texts });
  const reversed = product_of(milk, gel_warning);
  const restored = restore_drafts(reversed, [{ country: 'fr', draft, updated_at: '2026-12-07T01:00:00Z' }]);
  assert.equal(restored.input.answers.fr_residue_gel, 'no');
  assert.equal(restored.input.answers.fr_residue_milk, undefined);
});
