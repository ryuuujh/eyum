import test from 'node:test';
import assert from 'node:assert/strict';
import { demo_product } from './helpers/work_fixture.mjs';
import { generate_draft } from '../services/label_generator.ts';
import { fill_from_product } from '../services/source_fill.ts';
import {
  allergen_meaning_ko, allergen_source_ko, allergen_summary, apply_ai_result, build_allergen_line,
} from '../services/ai_translation.ts';
import { cross_contact_omission_lines } from '../services/final_save_gate.ts';

function sample(...lists) {
  const p = demo_product();
  p.components = lists.map((raw, index) => ({
    ...p.components[index], id: String(index), ingredients_confirmed: true,
    ingredients: [{ name: '우유', allergens: ['우유'], allergen_status: 'confirmed', children: [] }],
    cross_contact: { raw, value: raw, usable: true, status: 'confirmed' },
  }));
  return p;
}

for (const country of ['sg', 'fr']) {
  const sg = country === 'sg';
  const prefix = sg ? 'Contains: milk.\nMay contain: ' : 'Peut contenir : ';
  const direct_ko = sg ? '함유: 우유 / ' : '';
  for (const pack of ['unit', 'outer']) {
    test(country + ' ' + pack + ' 구성품 목록은 최초 등장 순서로 합치고 원문과 누락 검사는 보존한다', () => {
      const p = sample('우유, 밀, 새우', '게, wheat, milk, 보리', '새우, 밀');
      const draft = fill_from_product(p, generate_draft(p, country, pack));
      const row = draft.rows.find(r => r.key === 'allergens');
      const expected = prefix + (sg ? 'wheat, shrimp, crab, barley.' : 'blé, crevette, crabe, orge.');
      assert.equal(row.text, expected);
      const [translated] = apply_ai_result(p, { ...draft, rows: [row] }, { country, components: [] }).rows;
      assert.equal(translated.text, expected);
      assert.equal(translated.ai.back_ko, direct_ko + '혼입 가능: 밀, 새우, 게, 보리');
      assert.equal(translated.ai.source_text, '함유: 우유 / 교차접촉: 우유, 밀, 새우 / 게, wheat, milk, 보리 / 새우, 밀');

      const summary = allergen_summary(p, country, null);
      const original = structuredClone(summary.cross);
      assert.equal(build_allergen_line(country, summary), expected);
      assert.equal(allergen_source_ko(summary), translated.ai.source_text);
      assert.equal(allergen_meaning_ko(country, summary), translated.ai.back_ko);
      assert.deepEqual(summary.cross, original);
      assert.deepEqual(summary.cross.map(c => c.items.length), [2, 3, 2]);
      assert.deepEqual(cross_contact_omission_lines(summary, expected, country), []);
      const removed = expected.replace(sg ? 'wheat, ' : 'blé, ', '');
      assert.equal(cross_contact_omission_lines(summary, removed, country).length, 1);
      const edited = { ...row, status: 'edited', text: 'Manual' };
      assert.deepEqual(apply_ai_result(p, { ...draft, rows: [edited] }, { country, components: [] }).rows, [edited]);
    });
  }

  test(country + ' 시설 문장과 번역 충돌 원문은 목록과 섞지 않는다', () => {
    const source = '호두를 사용하는 시설에서 제조합니다.';
    const text = sg ? 'Made in a facility that handles walnuts.' : 'Fabriqué dans un atelier utilisant des noix.';
    const p = sample(source, '호두', '아몬드, 호두');
    const cross = { source, text, kind: 'facility', groups: ['tree_nut'] };
    const summarize = c => allergen_summary(p, country, { components: [{ ref: 'id:0', ingredients: [], cross: c }] });
    const summary = summarize(cross);
    const list = sg ? 'May contain: walnut, almond.' : 'Peut contenir : noix, amande.';
    assert.equal(build_allergen_line(country, summary), (sg ? 'Contains: milk.\n' : '') + text + '\n' + list);
    assert.equal(allergen_meaning_ko(country, summary), direct_ko + source + ' / 혼입 가능: 호두, 아몬드');
    const blocked = summarize({ ...cross, conflict: true, note: '시험' });
    assert.ok(blocked.issues.length > 0);
    assert.equal(build_allergen_line(country, blocked), (sg ? 'Contains: milk.\n' : '') + source + '\n' + list);
  });

  test(country + ' 국가별 제외 항목과 직접 함유로 모두 비워진 목록은 공백 줄을 만들지 않는다', () => {
    const p = sample('우유', '우유, 참깨', '참깨, 우유');
    const summary = allergen_summary(p, country, null);
    assert.equal(build_allergen_line(country, summary), sg ? 'Contains: milk.' : 'Peut contenir : sésame.');
    assert.equal(allergen_meaning_ko(country, summary), sg ? '함유: 우유' : '혼입 가능: 참깨');
  });
}
