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

// 원료명·원산지와 제품 전체 알레르기 목록은 유지하고 원료별 연결만 맞바꾼다.
function sample(version, swap = false, change = () => {}) {
  const raw = demo_product().source;
  raw.label_source_revision = version.repeat(32);
  const [component] = raw.components;
  raw.components = [component];
  raw.fields = raw.fields.filter(f => f.scope !== 'component' || f.component === component.name);
  component.ingredients = component.ingredients.slice(0, 2).map((item, index) => ({
    ...item, name: '가상혼합' + index, name_en: null, origin: null, children: [],
    allergen_status: 'confirmed', allergens: [(swap ? 1 - index : index) ? '우유' : '대두'],
  }));
  const cross = raw.fields.find(f => f.field === 'cross_contact');
  Object.assign(cross, { raw: null, status: 'not_applicable', usable: true });
  change(component.ingredients, cross);
  Object.assign(raw.fields.find(f => f.field === 'ingredients'), {
    raw: component.ingredients.map(i => i.name), status: 'confirmed', usable: true,
  });
  raw.summary = { ...raw.summary, total: raw.fields.length, usable: raw.fields.filter(f => f.usable).length,
    needs_check: raw.fields.filter(f => f.status === 'needs_check').length,
    missing: raw.fields.filter(f => ['missing', 'on_hold'].includes(f.status)).length };
  return map_product(validate_product(raw));
}

const ingredients = draft => draft.rows.find(row => row.key === 'ingredients');
const conflicts = result => result.conflicts.map(row => row.key);
for (const country of ['sg', 'fr']) for (const pack of ['unit', 'outer']) {
  const prefix = country + ' ' + pack + ' 원재료 ';
  const pure = p => fill_from_product(p, generate_draft(p, country, pack));
  const translated = p => apply_ai_result(p, pure(p), { country, model: 'test', texts: [], components: [{
    ref: 'idx:0', name_text: 'Mix', name_back_ko: '배합', complete: true,
    ingredients: p.components[0].ingredients.map((i, index) => ({
      source: i.name, path: String(index + 1), name_text: ['Alpha', 'Beta'][index],
      back_ko: i.name, groups: [], uncertain: false, conflict: false,
    })),
  }] });
  const refresh = (original, current, next, auto = pure(next)) =>
    reconcile_source(original, current, pure(next), auto, undefined);
  function reopen(product, original, draft) {
    const saved = make_saved_draft(original, ctx(product, country, pack).output(draft), new Date());
    return restore_draft(saved, draft.key, draft.source_signature, saved.current.evidence_revision).saved;
  }

  test(prefix + '구형 저장본은 교환된 연결을 감지하고 기존 번역·강조를 재사용하지 않는다', () => {
    const first = sample('a'), next = sample('b', true);
    const old = translated(first);
    assert.equal(ingredients(pure(first)).text, ingredients(pure(next)).text);
    assert.match(ingredients(old).text, country === 'sg' ? /Alpha \(soybean\).*Beta \(milk\)/ : /Alpha \(soja\).*Beta \(lait\)/);
    delete ingredients(old).ingredient_source_key;
    const saved = reopen(first, old, old);
    const result = refresh(saved.original, saved.current.draft, next);
    assert.ok(result.followed.some(row => row.key === 'ingredients'));
    assert.deepEqual(ingredients(result.draft), ingredients(pure(next)));
    assert.equal(ingredients(result.draft).source_fill.translate, true);
    const again = reopen(next, result.original, result.draft);
    assert.deepEqual(ingredients(again.current.draft), ingredients(pure(next)));
  });

  test(prefix + '번역이 있으면 새 경로의 문구·조각·강조를 함께 저장한다', () => {
    const old = translated(sample('a')), next = sample('b', true), fresh = translated(next);
    const result = refresh(old, old, next, fresh);
    const row = ingredients(reopen(next, result.original, result.draft).current.draft);
    assert.match(row.text, country === 'sg' ? /Alpha \(milk\).*Beta \(soybean\)/ : /Alpha \(lait\).*Beta \(soja\)/);
    assert.equal(row.parts_for, row.text);
    if (country === 'fr') assert.deepEqual(row.emphasis.map(e => row.text.slice(e.start, e.end)), ['lait', 'soja']);
    assert.deepEqual(row, ingredients(fresh));
  });

  test(prefix + '직접 수정한 줄의 충돌만 개별 해제하고 다음 교환도 감지한다', () => {
    const original = translated(sample('a')), next = sample('b', true);
    const edited = edit_draft(edit_draft(original, 'ingredients', 'manual'), 'allergens', 'other');
    const result = refresh(original, edited, next);
    assert.deepEqual(conflicts(result), ['ingredients', 'allergens']);
    assert.equal(ingredients(result.draft).text, 'manual');
    const accepted = accept_source_row(original, result, 'ingredients');
    const revised = edit_draft(edited, 'ingredients', 'checked');
    assert.deepEqual(conflicts(refresh(accepted, revised, next)), ['allergens']);
    const restored = restored_entry(edited, accepted, 'ingredients', { pinned: true, carry_edited: false });
    assert.deepEqual(ingredients(restored), ingredients(pure(next)));
    assert.deepEqual(conflicts(refresh(accepted, restored, next)), ['allergens']);
    assert.ok(conflicts(refresh(accepted, revised, sample('c'))).includes('ingredients'));
  });

  test(prefix + '하위 원료별 등록과 확인 상태가 바뀌면 재확인한다', () => {
    const nested = (version, patch) => sample(version, false, ([item]) => {
      item.children = [{ ...item, name: '하위 원료', ...patch }];
    });
    const original = pure(nested('a'));
    const edited = edit_draft(original, 'ingredients', 'manual');
    for (const patch of [{ allergens: ['우유'] }, { allergen_status: 'needs_check' }]) {
      assert.deepEqual(conflicts(refresh(original, edited, nested('b', patch))), ['ingredients']);
    }
  });

  test(prefix + '일부만 등록된 영문명은 해당 이름을 사용하는 SG 원재료 줄에서만 재확인한다', () => {
    const first = sample('a'), next = sample('b', false, ([item]) => { item.name_en = 'New name'; });
    const original = translated(first);
    assert.equal(ingredients(pure(first)).text, ingredients(pure(next)).text);
    const result = refresh(original, edit_draft(original, 'ingredients', 'manual'), next);
    assert.deepEqual(conflicts(result), country === 'sg' ? ['ingredients'] : []);
  });

  test(prefix + '버전·교차접촉 변경은 수기 문구 보존, 구형 원자료 손상은 재확인', () => {
    const original = translated(sample('a'));
    delete ingredients(original).ingredient_source_key;
    const edited = edit_draft(original, 'ingredients', 'manual');
    const cross = sample('b', false, (_, f) => Object.assign(f, { status: 'confirmed', raw: '밀' }));
    for (const next of [sample('b'), cross]) {
      const result = refresh(original, edited, next);
      assert.deepEqual(conflicts(result), []);
      assert.equal(ingredients(result.draft).text, 'manual');
    }
    original.source_signature = 'invalid';
    assert.deepEqual(conflicts(refresh(original, edited, sample('b'))), ['ingredients']);
  });

  test(prefix + '다른 줄 수정 후 도착한 번역과 원본이 재조회 후에도 짝을 이룬다', () => {
    const first = sample('a'), next = sample('b');
    const late = edit_draft(translated(first), 'precaution', 'manual');
    const result = refresh(pure(first), late, next, translated(next));
    assert.deepEqual(result.followed, []);
    const saved = reopen(next, result.original, result.draft);
    assert.equal(ingredients(saved.original).text, ingredients(late).text);
  });
}
