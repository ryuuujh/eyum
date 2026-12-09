import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { countries } from '../src/lib/workspace_navigation.ts';
import { empty_input } from '../src/features/regulations/review_input.ts';
import { question_title } from '../src/features/regulations/question_title.ts';
import { next_from_hs, next_question, start_flow } from '../src/features/regulations/review_flow.ts';
import { review_questions } from '../src/features/regulations/sfa_meat_fat.ts';
import { sg_hs_view } from '../src/features/regulations/sg_hs_view.ts';
import { resolve_pick } from '../src/features/regulations/sg_next_question.ts';
import { sg_pick_store } from '../src/features/regulations/sg_pick_store.ts';
import { build_fact_sheet, default_pick, only_heating_question, open_facts } from '../src/features/regulations/sg_rule_engine.ts';
import { sg_facts, sg_heating_purpose } from '../src/features/regulations/sg_rules.ts';
import { virtual_product } from './screen_sim_helpers.mts';

// 서버 렌더에서는 effect가 실행되지 않는다. 질문 요청 훅에서만 effect를 즉시 실행해
// 실제 제품 화면이 넘기는 enabled 값, 요청 보관소·모델의 호출 횟수를 함께 확인한다.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './use_sg_pick' && context.parentURL?.endsWith('/regulation_review.tsx')) {
      const source = `
        export function useSgPick(store, key, sheet, enabled) {
          if (enabled) store.need(key, sheet);
          return store.state(key);
        }`;
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
    return next(specifier, context);
  },
});
const { RegulationReview } = await import('../src/features/regulations/regulation_review.tsx');
hook.deregister();

function product(animal: '없음' | null, rice: boolean) {
  const p = virtual_product('P', '가상 제품', [{ id: 'r', name: '구성품', animal }]);
  p.parts[0].food_type_kr = rice ? '떡류' : null;
  return p;
}

test('가열 목적만 남으면 질문 요청·모델 호출 0회, ①→②에서 검토된 질문을 바로 열고 답하면 ③', async () => {
  const p = product('없음', true);
  const sheet = build_fact_sheet(p, {});
  const env = { key: 'mock', model: 'mock' };
  let requests = 0;
  let model_calls = 0;
  const model = async () => { model_calls++; return default_pick(sheet); };
  const picks = sg_pick_store(async (current) => {
    requests++;
    return resolve_pick(current, env, model);
  });
  const render = (item: typeof p) => renderToStaticMarkup(createElement(RegulationReview, {
    country: countries.find((c) => c.code === 'sg')!, product: item, active: true, reload_detail() {},
    sg_view: sg_hs_view(null, 'loading'), retry_hs() {}, picks, account: { mode: 'unconfigured', key: 'test' },
    entry: null, register: () => () => {}, report() {}, user_step() {}, user_edit() {},
  }));

  render(p);
  assert.equal(requests, 0);
  assert.ok(only_heating_question(open_facts(sheet)));
  const direct = await resolve_pick(sheet, env, model);
  assert.ok(direct.status === 'ok' && direct.by === 'default' && !direct.fallback);
  assert.equal(direct.pick.fact_id, sg_heating_purpose);
  assert.equal(model_calls, 0);
  const questions = review_questions(p, 'sg', {});
  const first = next_from_hs(start_flow, questions, sg_heating_purpose).flow;
  assert.equal(first.view, 'traits');
  assert.equal(first.current, sg_heating_purpose);
  const view = question_title(questions[0], empty_input, null, first.current, p);
  assert.equal(view.title, sg_facts[sg_heating_purpose].default_question);
  assert.equal(view.notice, null);
  assert.equal(next_question(first, questions, {}), null);
  assert.equal(next_question(first, questions, { [sg_heating_purpose]: 'unknown' })?.flow.view, 'result');

  // 가열 외 질문이 하나뿐인 경우와 여러 사실 중 골라야 하는 경우는 기존 선택 경로다.
  render(product(null, false));
  render(product(null, true));
  assert.equal(requests, 2);
  assert.equal(model_calls, 2);
  picks.close();
});
