import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fr_ids, fr_route } from '../src/features/regulations/eu_composite.ts';
import { QuestionCard, question_finding } from '../src/features/regulations/regulation_review.tsx';
import { question_title } from '../src/features/regulations/question_title.ts';
import { encode_draft, restore_drafts } from '../src/features/regulations/review_draft.ts';
import { build_snapshot } from '../src/features/regulations/review_snapshot.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { countries, virtual_product } from './screen_sim_helpers.mts';

test('예전 입국지 초안을 복원하면 질문 선택창·체크리스트·새 이력이 같은 입국지를 사용한다', () => {
  const fr = countries.fr;
  const product = virtual_product('fr-entry-demo', '시험 제품', []);
  const blank = encode_draft(product, 'fr', {
    answers: { fr_eu_purpose: 'yes', fr_first_entry: 'no', fr_clearance: 'yes' }, texts: {},
  });
  for (const [old, selected, first_code, route_label] of [
    ['네덜란드', 'nl', 'nl', '네덜란드'], ['nl', 'nl', 'nl', '네덜란드'],
    [' NETHERLANDS ', 'nl', 'nl', '네덜란드'], ['아일랜드', 'ie', 'ie', '아일랜드'],
    ['북아일랜드', 'xi', null, '북아일랜드'], ['Northern Ireland', 'xi', null, '북아일랜드'],
    ['check', 'check', null, '별도 확인'], ['네덜란드(로테르담)', '', null, '미정'],
    ['프랑스', '', null, '미정'], ['', '', null, '미정'],
  ] as const) {
    const draft = { ...blank, texts: [{ q: fr_ids.first_entry_state, value: old }] };
    const { input } = restore_drafts(product, [{ country: 'fr', draft, updated_at: '2026-12-07T00:00:00Z' }]);
    const { answers, texts } = input;
    const question = review_questions(product, 'fr', answers).find((q) => q.id === fr_ids.first_entry)!;
    const html = renderToStaticMarkup(createElement(QuestionCard, {
      question, position: '', view: question_title(question, input, null, null, product), answer: answers[question.id], texts,
      finding: question_finding(fr, product, answers, texts), last: false, guide: false, waiting_next: false,
      set_input() {}, previous() {}, next() {}, status: null,
    }));
    assert.doesNotMatch(html, /basic_docs_(toggle|preview)|기본 서류 먼저 보기|미리보기 닫기/);
    assert.equal(html.match(/<option value="([^"]*)" selected=""/)?.[1], selected, old);
    const route = fr_route(answers, texts);
    assert.equal(route.first_code, first_code, old);
    assert.ok(route.first_name.includes(route_label), old);
    const snapshot = build_snapshot(fr, product, answers, texts);
    const ens = snapshot.groups.flatMap((group) => group.rows).find((row) => row.id === 'ens')!;
    assert.ok(ens.reason.includes(route_label), old);
    const saved = snapshot.answers.find((item) => item.label === question.label)!;
    const option = question.inputs![0].choices!.find((choice) => choice.value === selected)!;
    assert.deepEqual(saved.inputs, selected ? [{ label: '최초 입국 회원국', value: option.label }] : [], old);
  }
});
