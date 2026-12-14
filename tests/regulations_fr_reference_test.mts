import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { bundled_fr_reference, parse_fr_reference } from '../src/features/regulations/fr_reference.ts';
import { question_finding, question_guide } from '../src/features/regulations/regulation_review.tsx';
import { build_snapshot, parse_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { virtual_product } from './screen_sim_helpers.mts';

const france = { code: 'fr', name: '프랑스' } as const;
const product = virtual_product('fr-db-reference', '시험 냉장 제품', [
  { id: 'rice', name: '쌀', animal: '없음' },
  { id: 'cheese', name: '치즈', animal: '있음' },
]);
const answers = {
  fr_processed_cheese: 'yes', fr_packaging: 'yes', fr_plant: 'yes', fr_character: 'yes', fr_temp: 'yes',
  fr_eu_purpose: 'yes', fr_first_entry: 'yes', fr_clearance: 'yes', fr_cn_exists: 'yes', fr_cn: 'yes',
} as const;
const texts = { fr_cn_code: '19021100', fr_cn_basis: '시험 근거' };

test('프랑스 DB 시드 판본이 CN 전체 목록·제20조·면제 후보·공식 출처·설명과 일치한다', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261211000300_regulation_fr_reference.sql', import.meta.url), 'utf8');
  const payload = sql.split('$fr_reference$')[1];
  assert.deepEqual(parse_fr_reference(JSON.parse(payload)), bundled_fr_reference);
});

test('CN 누락·중복과 불완전한 규칙 출처를 판정 전에 거절한다', () => {
  const missing = structuredClone(bundled_fr_reference);
  delete missing.codes['1902'];
  assert.throws(() => parse_fr_reference(missing));
  const duplicate = structuredClone(bundled_fr_reference);
  duplicate.codes['1902'] += ' 1100';
  assert.throws(() => parse_fr_reference(duplicate));
  const { eu_composite_qna, ...remaining } = bundled_fr_reference.sources;
  assert.ok(eu_composite_qna);
  assert.throws(() => parse_fr_reference({ ...bundled_fr_reference, sources: remaining }));
});

test('DB의 CN·제20조 및 근거 변경은 새 판정과 저장에 반영되고 기존 이력은 보존된다', () => {
  const original = build_snapshot(france, product, answers, texts);
  const saved = JSON.stringify(original);
  const source = structuredClone(bundled_fr_reference);
  const comp = (snapshot: typeof original) => snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'eu_comp')!;
  assert.equal(comp(original).status, '필수');
  source.sources.eu_composite_source.name = '새 판본 · 복합식품';
  source.sources.eu_composite_source.checked_on = '2026-12-11';
  source.sources.taric.name = '새 판본 · 분류';
  source.why.purpose = '새 판본 · 판매와 경유 구분';
  source.answer_guide.purpose.reason = '새 판본 · 운송 목적 확인';
  source.codes['1902'] = source.codes['1902'].replace('1100', '1199');
  let live = { ...product, fr_reference: parse_fr_reference(source) };
  const updated = build_snapshot(france, live, answers, texts);
  assert.equal(comp(updated).status, '판정 대기');
  assert.deepEqual(comp(updated).source, source.sources.eu_composite_source);
  assert.deepEqual(updated.classification_source, source.sources.taric);
  const question = review_questions(live, 'fr', answers).find((item) => item.id === 'fr_eu_purpose')!;
  const guide = question_guide({ ...question_finding(france, live, answers, texts), question });
  assert.equal(guide.reason, source.answer_guide.purpose.reason);
  assert.match(renderToStaticMarkup(guide.details), /새 판본 · 판매와 경유 구분/);

  source.codes['1902'] = bundled_fr_reference.codes['1902'];
  source.art20_cn.headings = source.art20_cn.headings.filter((heading) => heading !== '1902');
  live = { ...product, fr_reference: parse_fr_reference(source) };
  assert.equal(comp(build_snapshot(france, live, answers, texts)).status, '판정 대기');
  assert.equal(JSON.stringify(parse_snapshot(JSON.parse(saved))), saved);
});
