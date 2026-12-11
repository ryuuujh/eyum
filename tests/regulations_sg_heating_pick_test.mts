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
import { create_draft_saver } from '../src/features/regulations/draft_saver.ts';
import type { DraftPayload } from '../src/features/regulations/review_draft.ts';
import { supabase_review_store } from '../src/features/regulations/storage.ts';
import type { ReviewAccount } from '../src/features/regulations/use_review_account.ts';
import { memory_server } from './ready_sim_helpers.mts';

// 초안을 복원하고 ②에 진입한 가상 화면에서 실제 질문·대기 문구, 요청 보관소와 모델 호출 횟수를 확인한다.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react' && context.parentURL?.endsWith('/regulation_review.tsx')) {
      // 서버 렌더에서는 초안 조회 effect가 돌지 않는다. 로그인을 검증했고 빈 초안을 복원한 상태를 넣는다.
      const url = JSON.stringify(next(specifier, context).url);
      const source = `export * from ${url};
        import React from ${url};
        export function useState(initial) {
          return React.useState(() => {
            const value = typeof initial === 'function' ? initial() : initial;
            return value?.status === 'loading' ? {status:'ready', resumed:{}, recheck:{}} : value;
          });
        }`;
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
    if (specifier === './review_flow' && context.parentURL?.endsWith('/regulation_review.tsx')) {
      // SSR에서도 사용자가 ② 탭에 들어왔을 때 그려지는 실제 질문·대기 문구를 확인한다.
      const url = new URL('../src/features/regulations/review_flow.ts', import.meta.url).href;
      const source = `export * from ${JSON.stringify(url)};
        export const start_flow = { reached: 'traits', view: 'traits', current: null, index: 0 };`;
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) };
    }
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

test('싱가포르 ②는 검증된 로그인에서만 AI를 요청하고, 비로그인·가열 단독은 검토된 질문으로 바로 진행한다', async () => {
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
  const render = (item: typeof p, account: ReviewAccount = { mode: 'unconfigured', key: 'test' }, country: 'sg' | 'fr' = 'sg') => renderToStaticMarkup(createElement(RegulationReview, {
    country: countries.find((c) => c.code === country)!, product: item, active: true, reload_detail() {},
    sg_view: sg_hs_view(null, 'loading'), retry_hs() {}, picks, account,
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

  // 비로그인 계정은 가열 외의 질문이 하나 또는 여럿이어도 즉시 검토된 첫 문구를 쓴다.
  for (const mode of ['signed_out', 'unconfigured', 'error'] as const) {
    for (const rice of [false, true]) {
      const item = product(null, rice);
      const html = render(item, { mode, key: mode });
      assert.ok(html.includes(review_questions(item, 'sg', {})[0].title));
      assert.doesNotMatch(html, /data-question-waiting|AI가 다음 질문을 고르지 못해/);
    }
  }
  assert.equal(requests, 0);
  assert.equal(model_calls, 0);
  const user = 'viewer';
  const ready: ReviewAccount = { mode: 'ready', key: user, user_id: user,
    store: supabase_review_store(memory_server().client_for(user), user), saver: create_draft_saver<DraftPayload>() };
  render(p, ready);
  render(product(null, true), ready, 'fr');
  assert.equal(requests, 0, '로그인해도 가열 목적 단독·프랑스는 AI를 요청하지 않는다');
  render(product(null, false), ready);
  render(product(null, true), ready);
  assert.equal(requests, 2, '로그인한 싱가포르 검토는 다른 열린 사실이 있으면 질문을 요청한다');
  assert.equal(model_calls, 2);
  picks.close();
});
