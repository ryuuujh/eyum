import assert from 'node:assert/strict';
import test from 'node:test';
import { map_product } from '../adapters/product_mapper.ts';
import { validate_product } from '../adapters/product_validator.ts';
import { apply_ai_result } from '../services/ai_translation.ts';
import { make_saved_draft, restore_draft } from '../services/draft_storage.ts';
import { edit_draft, generate_draft, restored_entry } from '../services/label_generator.ts';
import { fill_from_product } from '../services/source_fill.ts';
import { accept_source_row, reconcile_source } from '../services/source_reconcile.ts';
import { ctx, demo_product } from './helpers/work_fixture.mjs';

function sample(version, change = () => {}) {
  const raw = demo_product().source;
  raw.label_source_revision = version.repeat(32);
  const cross = raw.fields.filter(f => f.field === 'cross_contact');
  for (const f of raw.fields.filter(f => ['ingredients', 'cross_contact'].includes(f.field))) {
    Object.assign(f, { status: 'confirmed', usable: true });
  }
  for (const [i, f] of cross.entries()) f.value = f.raw = ['밀', '밀, 새우', '호두'][i];
  const parent = raw.components[0].ingredients[0];
  parent.children = [{ ...parent, name: '가상 원료', allergens: ['우유'], allergen_status: 'confirmed', children: [] }];
  change({ raw, cross, child: parent.children[0] });
  raw.summary = { ...raw.summary, usable: raw.fields.filter(f => f.usable).length,
    needs_check: raw.fields.filter(f => f.status === 'needs_check').length,
    missing: raw.fields.filter(f => ['missing', 'on_hold'].includes(f.status)).length };
  return map_product(validate_product(raw));
}

const allergy = draft => draft.rows.find(r => r.key === 'allergens');
const conflicts = review => review.conflicts.map(r => r.key);
for (const country of ['sg', 'fr']) for (const pack of ['unit', 'outer']) {
  const prefix = country + ' ' + pack + ' ';
  const pure = p => fill_from_product(p, generate_draft(p, country, pack));
  // 알레르기 줄에만 번역 응답을 적용해 다른 줄의 미번역 상태와 분리한다.
  function translated(p, components = []) {
    const draft = pure(p);
    const ai = { country, components, model: 'test' };
    const [row] = apply_ai_result(p, { ...draft, rows: [allergy(draft)] }, ai).rows;
    return { ...draft, rows: draft.rows.map(r => r.key === 'allergens' ? row : r) };
  }
  const refresh = (original, draft, next) => reconcile_source(original, draft, pure(next), translated(next), undefined);

  test(prefix + '버전만 변하면 AI 번역을 수정한 문구를 보존하고 임시저장·재개 가능', () => {
    const first = sample('a'), next = sample('b');
    const original = translated(first);
    assert.notEqual(allergy(original).ai.source_text, allergy(pure(next)).text);
    const edited = edit_draft(original, 'allergens', allergy(original).text + '!');
    const result = refresh(original, edited, next);
    assert.deepEqual(conflicts(result), []);
    assert.equal(allergy(result.draft).text, allergy(edited).text);
    assert.equal(result.draft.source_signature, pure(next).source_signature);
    const saved = make_saved_draft(result.original, ctx(next, country, pack).output(result.draft), new Date());
    const reopened = restore_draft(saved, edited.key, pure(next).source_signature, saved.current.evidence_revision);
    assert.equal(allergy(reopened.saved.current.draft).text, allergy(edited).text);
    assert.equal(reopened.source_changed, false);
  });

  test(prefix + '이전 저장본도 AI 없이 재조회하고, 원문이 손상되면 안전하게 재확인', () => {
    const original = translated(sample('a')), next = pure(sample('b'));
    delete allergy(original).allergen_source_key;
    const edited = edit_draft(original, 'allergens', 'manual');
    const review = () => reconcile_source(original, edited, next, next, undefined);
    assert.deepEqual(conflicts(review()), []);
    original.source_signature = edited.source_signature = 'invalid';
    assert.deepEqual(conflicts(review()), ['allergens']);
  });

  test(prefix + '시설 문장 번역이 늦어도 저장 쌍을 유지하고 혼합 목록의 변경은 잡아낸다', () => {
    const source = '우유를 사용하는 시설에서 제조합니다.';
    const text = country === 'sg' ? 'Made in a facility handling milk.' : 'Fabriqué dans un atelier utilisant du lait.';
    const ai = [{ ref: 'idx:0', ingredients: [], cross: { source, text, kind: 'facility', groups: ['milk'] } }];
    const facility = ({ cross }) => { cross[0].value = cross[0].raw = source; };
    const first = sample('a', facility), next = sample('b', facility);
    const original = pure(first), late = translated(first, ai);
    assert.notEqual(allergy(original).text, allergy(late).text);
    const draft = edit_draft(late, 'precaution', 'manual');
    const result = reconcile_source(original, draft, pure(next), translated(next, ai), undefined);
    assert.deepEqual(result.followed, []);
    assert.deepEqual(conflicts(result), []);
    assert.equal(allergy(result.original).text, allergy(late).text);
    make_saved_draft(result.original, ctx(next, country, pack).output(result.draft), new Date());

    const manual = edit_draft(late, 'allergens', 'manual');
    assert.deepEqual(conflicts(refresh(late, manual, next)), []);
    const changed = sample('c', args => {
      facility(args);
      args.cross[1].value = args.cross[1].raw = '밀, 게';
    });
    assert.deepEqual(conflicts(refresh(late, manual, changed)), ['allergens']);
  });

  test(prefix + '구성품별 교차접촉이 바뀌면 합친 문구가 같아도 재확인하고 해당 줄만 해제', () => {
    const original = translated(sample('a'));
    const draft = edit_draft(edit_draft(original, 'allergens', 'manual'), 'ingredients', 'custom');
    const next = sample('b', ({ cross, raw }) => {
      cross[0].value = cross[0].raw = '밀, 새우';
      raw.components[0].ingredients[0].origin = '가상국';
    });
    assert.equal(allergy(original).text, allergy(translated(next)).text);
    const review = refresh(original, draft, next);
    assert.deepEqual(conflicts(review), ['ingredients', 'allergens']);
    const accepted = accept_source_row(original, review, 'allergens');
    const edited = edit_draft(draft, 'allergens', 'rechecked');
    assert.deepEqual(conflicts(refresh(accepted, edited, next)), ['ingredients']);
    const restored = restored_entry(draft, accepted, 'allergens', { pinned: true, carry_edited: false });
    assert.deepEqual(conflicts(refresh(accepted, restored, next)), ['ingredients']);
    assert.equal(allergy(restored).text, allergy(translated(next)).text);
    assert.ok(conflicts(refresh(accepted, edited, sample('c'))).includes('allergens'));
  });

  test(prefix + '하위 원료 함유 정보와 확인 상태, 교차접촉 상태 변경은 각각 충돌', () => {
    const original = pure(sample('a'));
    const edited = edit_draft(original, 'allergens', 'manual');
    for (const change of [
      ({ child }) => { child.allergens = ['달걀']; },
      ({ child }) => { child.allergen_status = 'needs_check'; },
      ({ cross }) => { cross[0].status = 'needs_check'; cross[0].usable = false; },
    ]) {
      const next = sample('b', change);
      assert.ok(conflicts(refresh(original, edited, next)).includes('allergens'));
      const followed = refresh(original, original, next);
      assert.ok(followed.followed.some(r => r.key === 'allergens'));
      assert.deepEqual(allergy(followed.draft), allergy(translated(next)));
    }
  });
}
